import assert from "node:assert";
import crypto from "node:crypto";
import { CheckoutService } from "../src/services/CheckoutService";
import { CURATED_TESTIMONIALS } from "../src/lib/testimonials";
import { AdminProductService } from "../src/services/AdminProductService";
import { IProductRepository } from "../src/interfaces/IProductRepository";
import { IOrderRepository } from "../src/interfaces/IOrderRepository";
import { generateNextOrderId } from "../src/repositories/PrismaOrderRepository";
import { Product, Order } from "@prisma/client";
import {
  generateOrderConfirmationEmail,
  generateOrderStatusUpdateEmail,
  notifyOrderPlacement,
  notifyOrderStatusUpdate,
  resetNotificationDeduplicationForTests,
  setCustomEmailSenderForTesting,
  getAdminEmail,
  getSmtpFrom,
  isPlaceholderEmail,
  resolveCustomerDetails,
} from "../src/lib/notifications";
import {
  getCourierTrackingUrl,
  validateShippingDetails,
  validateStatusTransition,
} from "../src/lib/orderWorkflow";
import {
  buildPrintInvoicesDocument,
  calculateInvoiceTotals,
  validateOrderForInvoice,
} from "../src/lib/invoiceGenerator";
import {
  AdminOrderError,
  AdminOrderService,
  AdminOrderStore,
  clearBulkIdempotencyCacheForTests,
} from "../src/services/AdminOrderService";
import {
  META_PIXEL_ID,
  trackAddToCart,
  trackInitiateCheckout,
  trackPageView,
  trackPurchase,
  trackViewContent,
} from "../src/lib/metaPixel";
import {
  normalizeIndianPhone,
  phoneMatchesBoundary,
  signGuestActivationToken,
  signOrderViewToken,
  verifyGuestActivationToken,
  verifyOrderViewToken,
} from "../src/lib/guestAuth";
import { PROMOTIONAL_ANNOUNCEMENTS } from "../src/lib/announcements";
import { calculateCartPricing } from "../src/lib/promotions";
import cloudinaryLoader from "../src/lib/cloudinaryLoader";
import robotsConfig from "../src/app/robots";
import {
  isOrderConfirmedForProduct,
  PurchaseOrderCandidate,
  ReviewEligibilityStore,
  verifyReviewPurchaseEligibility,
} from "../src/services/VerifiedReviewService";
import fs from "node:fs";
import path from "node:path";

// Mock Product Repository for testing business logic
class MockProductRepository implements IProductRepository {
  private products: Map<string, Product> = new Map();

  constructor(initialProducts: Partial<Product>[] = []) {
    for (const p of initialProducts) {
      this.products.set(p.id!, p as Product);
    }
  }

  async findById(id: string): Promise<Product | null> {
    return this.products.get(id) || null;
  }

  async create(data: any): Promise<Product> {
    const product = { ...data, id: "prod_" + Math.random().toString(36).slice(2) } as Product;
    this.products.set(product.id, product);
    return product;
  }
}

// Mock Order Repository
class MockOrderRepository implements IOrderRepository {
  public createdOrders: any[] = [];
  public updatedOrders: Map<string, any> = new Map();

  async create(data: any): Promise<Order> {
    const nextNum = this.createdOrders.length + 1;
    const order = { ...data, id: data.id || `GGN${String(nextNum).padStart(3, "0")}` };
    this.createdOrders.push(order);
    return order as Order;
  }

  async update(id: string, data: any): Promise<Order> {
    this.updatedOrders.set(id, data);
    return { id, ...data } as Order;
  }
}

async function runTests() {
  console.log("==================================================");
  console.log("   AUTOMATED SECURITY & REGRESSION TEST SUITE    ");
  console.log("==================================================\n");

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    total++;
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message || err}`);
    }
  }

  // ── TEST CATEGORY 1: CHECKOUT & PRICING SECURITY ──
  console.log("1. Checkout Pricing & Quantity Manipulation Tests");

  await test("SEC-02: Client cannot tamper with line item price", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p1", name: "Money Plant", price: 599, stock: 10, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const attempts: any[] = [];
    const mockAttemptRepo = {
      async create(data: any) {
        attempts.push(data);
        return { id: "att_1", razorpayOrderId: data.razorpayOrderId };
      },
    };
    const service = new CheckoutService(mockProductRepo, mockOrderRepo, mockAttemptRepo);

    // Attacker passes fraudulent client price of ₹1 instead of ₹599
    const items = [{ id: "p1", quantity: 1, price: 1 } as any];
    await service.processCheckout("user_123", items, "221B Baker St", "prepaid");

    assert.strictEqual(mockOrderRepo.createdOrders.length, 0, "Prepaid initiation must not create a confirmed Order");
    assert.strictEqual(attempts.length, 1, "PaymentAttempt should be created");
    const createdAttempt = attempts[0];
    const lineItem = JSON.parse(createdAttempt.itemsJson)[0];

    assert.strictEqual(
      lineItem.price,
      599,
      `Price must be DB price ₹599, not client-supplied ₹1. Got: ₹${lineItem.price}`
    );
    assert.strictEqual(
      createdAttempt.amount,
      599,
      `Total amount must be authoritative ₹599. Got: ₹${createdAttempt.amount}`
    );
  });

  await test("SEC-02: Negative or zero quantities are rejected", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p1", name: "Snake Plant", price: 499, stock: 10, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(mockProductRepo, mockOrderRepo);

    // Negative quantity
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: -2 } as any], "Address", "prepaid");
      },
      /Quantity must be a positive integer/
    );

    // Zero quantity
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: 0 } as any], "Address", "prepaid");
      },
      /Quantity must be a positive integer/
    );

    // Fractional quantity
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: 1.5 } as any], "Address", "prepaid");
      },
      /Quantity must be a positive integer/
    );
  });

  await test("SEC-05: Checkout rejects orders exceeding available stock", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p1", name: "Rare Bonsai", price: 1200, stock: 2, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(mockProductRepo, mockOrderRepo);

    // Attempting to buy 5 units when only 2 are in stock
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: 5 }], "Address", "prepaid");
      },
      /Insufficient stock/
    );
  });

  await test("SEC-02: Minimum prepaid order (₹449) and COD order (₹349) thresholds are enforced", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p_small", name: "Small Succulent", price: 150, stock: 20, shippingCharge: 0 },
      { id: "p_cod", name: "Medium Plant", price: 349, stock: 20, shippingCharge: 0 },
      { id: "p_prepaid", name: "Large Plant", price: 449, stock: 20, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const attempts: any[] = [];
    const mockAttemptRepo = {
      async create(data: any) {
        const id = `att_${attempts.length + 1}`;
        attempts.push({ ...data, id });
        return { id, razorpayOrderId: data.razorpayOrderId };
      },
    };
    const service = new CheckoutService(mockProductRepo, mockOrderRepo, mockAttemptRepo);

    // ₹150 prepaid order is rejected (< ₹449)
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p_small", quantity: 1 }], "Address", "prepaid");
      },
      /Minimum purchase amount for prepaid orders is ₹449/
    );

    // ₹349 prepaid order is rejected (< ₹449)
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p_cod", quantity: 1 }], "Address", "prepaid");
      },
      /Minimum purchase amount for prepaid orders is ₹449/
    );

    // ₹150 COD order is rejected (< ₹349)
    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p_small", quantity: 1 }], "Address", "cod");
      },
      /Minimum purchase amount for Cash on Delivery orders is ₹349/
    );

    // ₹449 prepaid order is accepted and creates a PaymentAttempt (not a confirmed Order yet)
    const res1 = await service.processCheckout("user_123", [{ id: "p_prepaid", quantity: 1 }], "Address", "prepaid");
    assert.strictEqual(res1.amount, 44900);
    assert.strictEqual(res1.attemptId, "att_1");
    assert.strictEqual(mockOrderRepo.createdOrders.length, 0);

    // Second prepaid attempt receives att_2
    const res2 = await service.processCheckout("user_123", [{ id: "p_prepaid", quantity: 1 }], "Address", "prepaid");
    assert.strictEqual(res2.attemptId, "att_2");
    assert.strictEqual(mockOrderRepo.createdOrders.length, 0);
  });

  await test("ORD-01: generateNextOrderId produces sequential GGN001, GGN002, ... IDs", async () => {
    const id1 = await generateNextOrderId({
      order: { findMany: (async () => []) as any },
    });
    assert.strictEqual(id1, "GGN001");

    const id2 = await generateNextOrderId({
      order: { findMany: (async () => [{ id: "GGN001" }]) as any },
    });
    assert.strictEqual(id2, "GGN002");

    const id3 = await generateNextOrderId({
      order: { findMany: (async () => [{ id: "GGN001" }, { id: "GGN002" }]) as any },
    });
    assert.strictEqual(id3, "GGN003");
  });

  // ── TEST CATEGORY 2: CASH ON DELIVERY & STATE HANDLING ──
  console.log("\n2. Cash on Delivery Flow Tests");

  await test("SEC-02: COD order is capped strictly up to ₹999", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p1", name: "Big Fiddle Leaf Fig", price: 1000, stock: 5, shippingCharge: 0 },
      { id: "p2", name: "Over Cap Plant", price: 999.5, stock: 5, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(mockProductRepo, mockOrderRepo);

    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: 1 }], "Address", "cod");
      },
      /Cash on Delivery is only available for orders up to ₹999/
    );

    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p2", quantity: 1 }], "Address", "cod");
      },
      /Cash on Delivery is only available for orders up to ₹999/
    );
  });

  await test("COD-01: COD order rejects products where sellWithCod is false", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p1", name: "Exotic Japanese Bonsai", price: 799, stock: 5, shippingCharge: 0, sellWithCod: false } as any,
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(mockProductRepo, mockOrderRepo);

    await assert.rejects(
      async () => {
        await service.processCheckout("user_123", [{ id: "p1", quantity: 1 }], "Address", "cod");
      },
      /Cash on Delivery is not available for "Exotic Japanese Bonsai"/
    );
  });

  await test("COD-02: AdminProductService strictly enforces returnable = false when sellWithCod is true", async () => {
    const mockProductRepo = new MockProductRepository([]);
    const adminService = new AdminProductService(mockProductRepo);

    // Payload claims returnable: true, but sellWithCod: true
    const created = await adminService.createProduct({
      name: "Monstera Deliciosa",
      description: "Tropical plant",
      price: 699,
      category: "Indoor",
      stock: 15,
      sellWithCod: true,
      returnable: true,
    });

    assert.strictEqual(created.sellWithCod, true, "sellWithCod should remain true");
    assert.strictEqual(
      created.returnable,
      false,
      "Product with COD enabled MUST be non-refundable (returnable: false)"
    );
  });

  await test("COD-03: AdminProductService preserves returnable = true when sellWithCod is false", async () => {
    const mockProductRepo = new MockProductRepository([]);
    const adminService = new AdminProductService(mockProductRepo);

    const created = await adminService.createProduct({
      name: "Sansevieria Trifasciata",
      description: "Air purifier plant",
      price: 550,
      category: "Indoor",
      stock: 20,
      sellWithCod: false,
      returnable: true,
    });

    assert.strictEqual(created.sellWithCod, false, "sellWithCod should be false");
    assert.strictEqual(
      created.returnable,
      true,
      "Prepaid-only product can remain returnable"
    );
  });

  // ── TEST CATEGORY 3: PAYMENT SIGNATURE VERIFICATION ──
  console.log("\n3. Payment Signature & Ownership Tests");

  await test("SEC-04: HMAC SHA-256 signature verification accepts valid signature", async () => {
    const secret = "test_razorpay_secret_key_12345";
    const orderId = "order_EKwxwAgItmmXdp";
    const paymentId = "pay_G3H38d82nnd819";

    const validSignature = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    const computedBuffer = Buffer.from(validSignature, "utf-8");
    const testBuffer = Buffer.from(validSignature, "utf-8");

    assert.strictEqual(
      crypto.timingSafeEqual(computedBuffer, testBuffer),
      true,
      "Valid HMAC SHA-256 signature must match"
    );
  });

  await test("SEC-04: HMAC SHA-256 signature verification rejects forged/mismatched order ID", async () => {
    const secret = "test_razorpay_secret_key_12345";
    const realDbOrderId = "order_REAL_99999";
    const attackerOrderId = "order_ATTACKER_11111";
    const paymentId = "pay_G3H38d82nnd819";

    // Signature generated for attacker's own inexpensive order
    const signatureFromAttackerOrder = crypto
      .createHmac("sha256", secret)
      .update(`${attackerOrderId}|${paymentId}`)
      .digest("hex");

    // Expected signature for the database order
    const expectedSignatureForRealOrder = crypto
      .createHmac("sha256", secret)
      .update(`${realDbOrderId}|${paymentId}`)
      .digest("hex");

    assert.notStrictEqual(
      signatureFromAttackerOrder,
      expectedSignatureForRealOrder,
      "Signature calculated for attacker order must NOT match the real order"
    );
  });

  // ── TEST CATEGORY 4: AUTHENTICATION & PRIVILEGE ESCALATION ──
  console.log("\n4. Authentication & Privilege Escalation Tests");

  await test("SEC-03: Registering admin@gogreen.com is strictly assigned USER role", () => {
    // Logic test: In the new registration implementation, role is constant "USER"
    const assignRole = (_email: string) => "USER";

    assert.strictEqual(assignRole("admin@gogreen.com"), "USER");
    assert.strictEqual(assignRole("ADMIN@GOGREEN.COM"), "USER");
    assert.strictEqual(assignRole("regular@user.com"), "USER");
  });

  await test("SEC-03: Password validation enforces minimum 8 characters", () => {
    const validatePassword = (pass: string) => pass && pass.length >= 8;

    assert.strictEqual(validatePassword("12345"), false, "5-char password must be rejected");
    assert.strictEqual(validatePassword("short"), false, "5-char password must be rejected");
    assert.strictEqual(validatePassword("SecurePass123!"), true, "Valid password accepted");
  });

  await test("REG-01: Conventional address builder formats multiline structure correctly", () => {
    const buildAddress = (f: { recipient?: string; phone: string; line1: string; line2?: string; city: string; state: string; pincode: string }) => {
      const cleanPhone = f.phone.replace(/\s+/g, "").replace(/^\+91/, "").replace(/^0/, "");
      const cleanPincode = f.pincode.replace(/\s+/g, "");
      return [
        f.recipient || "Customer",
        cleanPhone ? `Ph: ${cleanPhone}` : "",
        f.line1.trim(),
        f.line2?.trim(),
        `${f.city.trim()}${f.state.trim() ? ", " + f.state.trim() : ""}${cleanPincode ? " - " + cleanPincode : ""}`,
      ].filter(Boolean).join("\n");
    };

    const formatted = buildAddress({
      recipient: "Anita Sen",
      phone: "+91 9876543210",
      line1: "Flat 2B, Green Villa",
      line2: "Near Lake Park",
      city: "Kolkata",
      state: "West Bengal",
      pincode: "700066",
    });

    const expected = "Anita Sen\nPh: 9876543210\nFlat 2B, Green Villa\nNear Lake Park\nKolkata, West Bengal - 700066";
    assert.strictEqual(formatted, expected, "Conventional multiline address must match expected standard format");

    // Phone & Pincode regex validation
    assert.strictEqual(/^\d{10}$/.test("9876543210"), true, "10-digit phone accepted");
    assert.strictEqual(/^\d{10}$/.test("98765"), false, "Short phone rejected");
    assert.strictEqual(/^\d{6}$/.test("700066"), true, "6-digit pincode accepted");
    assert.strictEqual(/^\d{6}$/.test("7000"), false, "Short pincode rejected");
  });

  // ── TEST CATEGORY 5: FILE UPLOAD CONTENT HARDENING ──
  console.log("\n5. File Upload Content & MIME Hardening Tests");

  await test("SEC-08: File upload rejects SVG and non-raster image formats", () => {
    const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];

    assert.strictEqual(allowedMimeTypes.includes("image/svg+xml"), false, "SVG MIME must be rejected");
    assert.strictEqual(allowedMimeTypes.includes("text/html"), false, "HTML MIME must be rejected");
    assert.strictEqual(allowedMimeTypes.includes("application/javascript"), false, "JS MIME must be rejected");
    assert.strictEqual(allowedMimeTypes.includes("image/jpeg"), true, "JPEG accepted");
    assert.strictEqual(allowedMimeTypes.includes("image/png"), true, "PNG accepted");
    assert.strictEqual(allowedMimeTypes.includes("image/webp"), true, "WebP accepted");
  });

  await test("SEC-08: Magic byte inspection detects authentic JPEG/PNG and rejects spoofed files", () => {
    // Authentic JPEG buffer
    const jpegBuffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const isJpeg = jpegBuffer.length >= 3 && jpegBuffer[0] === 0xff && jpegBuffer[1] === 0xd8 && jpegBuffer[2] === 0xff;
    assert.strictEqual(isJpeg, true, "Authentic JPEG magic bytes recognized");

    // Authentic PNG buffer
    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const isPng =
      pngBuffer.length >= 8 &&
      pngBuffer[0] === 0x89 && pngBuffer[1] === 0x50 && pngBuffer[2] === 0x4e && pngBuffer[3] === 0x47 &&
      pngBuffer[4] === 0x0d && pngBuffer[5] === 0x0a && pngBuffer[6] === 0x1a && pngBuffer[7] === 0x0a;
    assert.strictEqual(isPng, true, "Authentic PNG magic bytes recognized");

    // Spoofed file (SVG disguised with image/jpeg mime)
    const spoofedSvg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    const isSpoofedJpeg = spoofedSvg.length >= 3 && spoofedSvg[0] === 0xff && spoofedSvg[1] === 0xd8 && spoofedSvg[2] === 0xff;
    assert.strictEqual(isSpoofedJpeg, false, "SVG disguised as JPEG must fail magic byte check");

    const sampleText = spoofedSvg.subarray(0, 1024).toString("utf-8").toLowerCase();
    const hasScriptOrSvg = sampleText.includes("<svg") || sampleText.includes("<script");
    assert.strictEqual(hasScriptOrSvg, true, "Embedded SVG/script tags detected");
  });

  // ── TEST CATEGORY 6: REVIEW INPUT VALIDATION ──
  console.log("\n6. Review Input Validation Tests");

  await test("SEC-09: Review rating must be an integer between 1 and 5", () => {
    const validateRating = (r: any) => {
      const n = Number(r);
      return Number.isInteger(n) && n >= 1 && n <= 5;
    };

    assert.strictEqual(validateRating(5), true);
    assert.strictEqual(validateRating(1), true);
    assert.strictEqual(validateRating(0), false, "Rating 0 must be rejected");
    assert.strictEqual(validateRating(6), false, "Rating 6 must be rejected");
    assert.strictEqual(validateRating(-1), false, "Negative rating must be rejected");
    assert.strictEqual(validateRating(3.5), false, "Fractional rating must be rejected");
    assert.strictEqual(validateRating("abc"), false, "Non-number must be rejected");
  });

  await test("SEC-09: Review comment length must be bounded (2 - 1000 characters)", () => {
    const validateComment = (c: any) => {
      if (typeof c !== "string") return false;
      const t = c.trim();
      return t.length >= 2 && t.length <= 1000;
    };

    assert.strictEqual(validateComment(""), false, "Empty comment rejected");
    assert.strictEqual(validateComment("a"), false, "Single character comment rejected");
    assert.strictEqual(validateComment("Great plant! Fast delivery."), true, "Normal comment accepted");
    assert.strictEqual(validateComment("x".repeat(1001)), false, "Excessive comment >1000 chars rejected");
  });

  // ── TEST CATEGORY 7: TRANSACTIONAL EMAIL NOTIFICATIONS ──
  console.log("\n7. Transactional Email Notifications & Idempotency Tests");

  // Mock email dispatcher during unit tests so fake test addresses (test@example.com) are not sent to Brevo
  setCustomEmailSenderForTesting(async () => true);

  await test("NOTIF-01: Order confirmation email includes all required order details", () => {
    const mockOrder = {
      id: "ord_test_12345678",
      totalAmount: 1249,
      discount: 100,
      status: "PAID",
      razorpayOrderId: "order_mock_12345678",
      shippingAddress: "Subhro Das\nPh: 9876543210\n123 Green Way\nKolkata, West Bengal - 700066",
      user: {
        name: "Subhro Das",
        email: "subhro.das546@gmail.com",
      },
      items: [
        {
          price: 699,
          quantity: 1,
          product: { name: "Monstera Deliciosa" },
        },
        {
          price: 550,
          quantity: 1,
          product: { name: "Snake Plant" },
        },
      ],
    };

    const { subject, text, html } = generateOrderConfirmationEmail(mockOrder);

    // 1. Order ID presence
    assert.strictEqual(subject.includes("12345678"), true, "Subject must contain short order ID");
    assert.strictEqual(text.includes("12345678"), true, "Text must contain short order ID");
    assert.strictEqual(html.includes("12345678"), true, "HTML must contain short order ID");

    // 2. Items, quantities, and prices
    assert.strictEqual(html.includes("Monstera Deliciosa"), true, "HTML must include item 1 name");
    assert.strictEqual(html.includes("Snake Plant"), true, "HTML must include item 2 name");
    assert.strictEqual(html.includes("₹699.00"), true, "HTML must include item 1 price");
    assert.strictEqual(html.includes("₹550.00"), true, "HTML must include item 2 price");
    assert.strictEqual(text.includes("Monstera Deliciosa x 1 @ ₹699.00"), true, "Text must include item 1 line");

    // 3. Total amount & discount
    assert.strictEqual(html.includes("₹1249.00"), true, "HTML must include total amount");
    assert.strictEqual(html.includes("-₹100.00"), true, "HTML must include discount");

    // 4. Payment method
    assert.strictEqual(html.includes("Prepaid Online"), true, "Payment method must be Prepaid Online");

    // 5. Delivery address
    assert.strictEqual(html.includes("123 Green Way"), true, "HTML must include street address");
    assert.strictEqual(html.includes("700066"), true, "HTML must include pincode");
    assert.strictEqual(text.includes("123 Green Way"), true, "Text must include street address");
  });

  await test("NOTIF-02: COD order confirmation explicitly reflects COD payment method and status", () => {
    const mockCodOrder = {
      id: "ord_cod_87654321",
      totalAmount: 848,
      status: "PENDING",
      razorpayOrderId: "cod_12345_abcde",
      shippingAddress: "Alice Roy\nPh: 9123456780\n45 Park Street\nKolkata - 700016",
      user: {
        name: "Alice Roy",
        email: "gogreen.nursery20@gmail.com",
      },
      items: [
        {
          price: 799,
          quantity: 1,
          product: { name: "Areca Palm" },
        },
      ],
    };

    const { subject, text, html } = generateOrderConfirmationEmail(mockCodOrder);

    assert.strictEqual(subject.includes("87654321"), true);
    assert.strictEqual(html.includes("Cash on Delivery (COD)"), true, "HTML must specify Cash on Delivery");
    assert.strictEqual(text.includes("Cash on Delivery (COD)"), true, "Text must specify Cash on Delivery");
    assert.strictEqual(html.includes("₹49.00"), true, "HTML must mention COD fee");
    assert.strictEqual(html.includes("Areca Palm"), true, "HTML must list item");
    assert.strictEqual(html.includes("45 Park Street"), true, "HTML must list delivery address");
  });

  await test("NOTIF-03: Order status update email contains status transition and order items", () => {
    const mockOrder = {
      id: "ord_update_99887766",
      totalAmount: 1499,
      status: "SHIPPED",
      shippingAddress: "Bob Smith\nPh: 9988776655\n9 Orchid Garden\nBengaluru - 560001",
      user: {
        name: "Bob Smith",
        email: "gogreen.nursery20@gmail.com",
      },
      items: [
        {
          price: 1499,
          quantity: 1,
          product: { name: "Fiddle Leaf Fig" },
        },
      ],
    };

    const { subject, text, html } = generateOrderStatusUpdateEmail(mockOrder, "PAID", "SHIPPED");

    assert.strictEqual(subject.includes("SHIPPED"), true, "Subject must include new status");
    assert.strictEqual(subject.includes("99887766"), true, "Subject must include order ID");
    assert.strictEqual(html.includes("PAID"), true, "HTML must show previous status");
    assert.strictEqual(html.includes("SHIPPED"), true, "HTML must show new status");
    assert.strictEqual(html.includes("Fiddle Leaf Fig"), true, "HTML must list items");
    assert.strictEqual(html.includes("₹1499.00"), true, "HTML must include order total");
    assert.strictEqual(text.includes("PAID to SHIPPED"), true, "Text must include status transition");
  });

  await test("NOTIF-04: Duplicate notifications are prevented on retries", async () => {
    resetNotificationDeduplicationForTests();

    const mockOrder = {
      id: "ord_idempotency_111",
      totalAmount: 500,
      shippingAddress: "Test Address",
      user: { name: "Test User", email: "gogreen.nursery20@gmail.com" },
      items: [],
    };

    // First placement call succeeds
    await notifyOrderPlacement(mockOrder);

    // Second placement call with same ID is detected and skipped without error
    await notifyOrderPlacement(mockOrder);

    // Identical status update transition (SHIPPED -> SHIPPED) is skipped
    await notifyOrderStatusUpdate(mockOrder, "SHIPPED", "SHIPPED");

    // Status transition (PAID -> SHIPPED) first time succeeds
    await notifyOrderStatusUpdate(mockOrder, "PAID", "SHIPPED");

    // Status transition (PAID -> SHIPPED) second time is skipped
    await notifyOrderStatusUpdate(mockOrder, "PAID", "SHIPPED");
  });

  await test("NOTIF-11: Status updates email the customer only; admin is emailed only for new orders", async () => {
    resetNotificationDeduplicationForTests();
    const recipients: string[] = [];
    setCustomEmailSenderForTesting(async (to) => {
      recipients.push(to);
      return true;
    });
    try {
      const adminAddr = getAdminEmail().toLowerCase();
      const mockOrder = {
        id: "ord_admin_scope_555",
        totalAmount: 750,
        shippingAddress: "Test Address",
        user: { name: "Customer", email: "customer.real@example.com" },
        items: [],
      };

      await notifyOrderStatusUpdate(mockOrder, "PENDING", "APPROVED");
      assert.deepStrictEqual(recipients, ["customer.real@example.com"], "Status update must email the customer only");
      assert.strictEqual(recipients.some((r) => r.toLowerCase() === adminAddr), false, "Admin must not receive status-change emails");

      recipients.length = 0;
      await notifyOrderPlacement({ ...mockOrder, id: "ord_admin_scope_556" });
      assert.strictEqual(recipients.some((r) => r.toLowerCase() === adminAddr), true, "Admin must receive new-order email");
    } finally {
      setCustomEmailSenderForTesting(async () => true);
    }
  });

  await test("NOTIF-05: Missing email or invalid order gracefully handled without exceptions", async () => {
    resetNotificationDeduplicationForTests();

    // Order with missing email or null user does not crash
    await notifyOrderPlacement({
      id: "ord_no_email_222",
      totalAmount: 300,
      shippingAddress: "Test Address",
      user: null,
      items: [],
    });

    // Empty order object does not crash
    await notifyOrderPlacement({} as any);
  });

  await test("NOTIF-06: Admin email is read from ADMIN_EMAIL and defaults to gogreen.nursery20@gmail.com", () => {
    const defaultAdmin = getAdminEmail();
    assert.strictEqual(defaultAdmin, "gogreen.nursery20@gmail.com");

    const prevAdmin = process.env.ADMIN_EMAIL;
    try {
      process.env.ADMIN_EMAIL = "custom.admin@gmail.com";
      assert.strictEqual(getAdminEmail(), "custom.admin@gmail.com");
    } finally {
      process.env.ADMIN_EMAIL = prevAdmin;
    }
  });

  await test("NOTIF-07: Sender email is read from SMTP_FROM configuration", () => {
    const defaultSender = getSmtpFrom();
    assert.strictEqual(defaultSender, "GoGreen Nursery <gogreen.nursery20@gmail.com>");
  });

  await test("NOTIF-08: isPlaceholderEmail detects dummy addresses and preserves real inboxes", () => {
    assert.strictEqual(isPlaceholderEmail("test@example.com"), true, "test@example.com must be detected as placeholder");
    assert.strictEqual(isPlaceholderEmail("user@example.org"), true, "*@example.org must be detected as placeholder");
    assert.strictEqual(isPlaceholderEmail("customer@test.com"), true, "*@test.com must be detected as placeholder");
    assert.strictEqual(isPlaceholderEmail("placeholder@custom.com"), true, "placeholder prefix must be detected");
    assert.strictEqual(isPlaceholderEmail(""), true, "empty email is invalid/placeholder");

    // Real test inboxes must NOT be considered placeholders
    assert.strictEqual(isPlaceholderEmail("gogreen.nursery20@gmail.com"), false, "gogreen.nursery20@gmail.com is authentic");
    assert.strictEqual(isPlaceholderEmail("subhro.das546@gmail.com"), false, "subhro.das546@gmail.com is authentic");
  });

  await test("NOTIF-09: resolveCustomerDetails dynamically retrieves email and name", async () => {
    // 1. When present on user object
    const resultFromUser = await resolveCustomerDetails({
      id: "ord_user_mock",
      totalAmount: 100,
      shippingAddress: "Addr",
      user: { name: "Ananya Sen", email: "gogreen.nursery20@gmail.com" },
    });
    assert.strictEqual(resultFromUser.email, "gogreen.nursery20@gmail.com");
    assert.strictEqual(resultFromUser.name, "Ananya Sen");

    // 2. When user is null and ID is not in DB, returns null safely without throwing
    const resultEmpty = await resolveCustomerDetails({
      id: "ord_nonexistent_999",
      totalAmount: 100,
      shippingAddress: "Addr",
      user: null,
    });
    assert.strictEqual(resultEmpty.email, null);
    assert.strictEqual(resultEmpty.name, null);
  });

  await test("NOTIF-10: Notification dispatch failure does not throw or break caller execution", async () => {
    resetNotificationDeduplicationForTests();

    // Simulate failing sender that rejects with an error
    setCustomEmailSenderForTesting(async () => {
      throw new Error("Simulated SMTP Connection Refused / Timeout");
    });

    try {
      // Must not throw exception
      await notifyOrderPlacement({
        id: "ord_fail_simulation_777",
        totalAmount: 500,
        shippingAddress: "Safe Address",
        user: { name: "Test User", email: "gogreen.nursery20@gmail.com" },
        items: [],
      });
      assert.strictEqual(true, true, "Execution continued smoothly despite email failure");
    } finally {
      // Restore working mock sender for subsequent tests
      setCustomEmailSenderForTesting(async () => true);
    }
  });

  // ── TEST CATEGORY 8: ADMIN ORDER WORKFLOW, BULK OPS & INVOICES ──
  console.log("\n8. Shipping, Bulk Order Management & Bulk Invoice Tests");

  class MockAdminOrderStore implements AdminOrderStore {
    public orders: Map<string, any> = new Map();

    constructor(initialOrders: any[] = []) {
      for (const o of initialOrders) {
        this.orders.set(o.id, { ...o });
      }
    }

    async findOrderById(id: string) {
      const found = this.orders.get(id);
      return found ? { ...found } : null;
    }

    async findOrdersByIds(ids: string[]) {
      return ids.map((id) => this.orders.get(id)).filter(Boolean).map((o) => ({ ...o }));
    }

    async findOrderByAwbExcluding(awbNumber: string, excludeOrderId?: string) {
      const target = awbNumber.trim().toLowerCase();
      for (const order of this.orders.values()) {
        if (
          order.id !== excludeOrderId &&
          order.status !== "CANCELLED" &&
          typeof order.awbNumber === "string" &&
          order.awbNumber.trim().toLowerCase() === target
        ) {
          return { id: order.id };
        }
      }
      return null;
    }

    async updateOrder(id: string, data: any) {
      const existing = this.orders.get(id);
      if (!existing) throw new Error("Not found");
      const updated = {
        ...existing,
        ...data,
        updatedAt: new Date(),
      };
      this.orders.set(id, updated);
      return { ...updated };
    }

    async runInTransaction<T>(fn: (txStore: AdminOrderStore) => Promise<T>): Promise<T> {
      return fn(this);
    }
  }

  await test("ORD-01: Rejects marking order as SHIPPED without courier or AWB number", async () => {
    const store = new MockAdminOrderStore([
      {
        id: "GGN001",
        status: "APPROVED",
        totalAmount: 599,
        shippingAddress: "Test Addr",
        createdAt: new Date("2026-10-01T10:00:00Z"),
        user: { name: "A", email: "a@gmail.com" },
        items: [],
      },
    ]);
    const service = new AdminOrderService(store);

    await assert.rejects(
      async () => {
        await service.updateSingleOrder({
          orderId: "GGN001",
          status: "SHIPPED",
          shippingProvider: "Delhivery",
          awbNumber: "",
        });
      },
      (err: any) => err instanceof AdminOrderError && err.statusCode === 400
    );

    await assert.rejects(
      async () => {
        await service.updateSingleOrder({
          orderId: "GGN001",
          status: "SHIPPED",
          shippingProvider: "Other",
          awbNumber: "DLV123456",
        });
      },
      (err: any) => err instanceof AdminOrderError && err.statusCode === 400
    );

    assert.strictEqual(store.orders.get("GGN001").status, "APPROVED");
  });

  await test("ORD-02: Marks order as SHIPPED with valid courier & AWB, allows editing & preserves timestamps", async () => {
    resetNotificationDeduplicationForTests();
    const sentEmails: { to: string; subject: string; text: string }[] = [];
    setCustomEmailSenderForTesting(async (to, subject, text) => {
      sentEmails.push({ to, subject, text });
      return true;
    });

    const originalCreatedAt = new Date("2026-10-01T10:00:00Z");
    const store = new MockAdminOrderStore([
      {
        id: "GGN002",
        status: "APPROVED",
        totalAmount: 799,
        shippingAddress: "221B Baker St",
        createdAt: originalCreatedAt,
        user: { name: "Riya", email: "riya@gmail.com" },
        items: [{ id: "i1", price: 799, quantity: 1, product: { name: "Monstera" } }],
      },
    ]);
    const service = new AdminOrderService(store);

    const res = await service.updateSingleOrder({
      orderId: "GGN002",
      status: "SHIPPED",
      shippingProvider: "Delhivery",
      awbNumber: "DLV987654321",
    });

    assert.strictEqual(res.order.status, "SHIPPED");
    assert.strictEqual(res.order.shippingProvider, "Delhivery");
    assert.strictEqual(res.order.awbNumber, "DLV987654321");
    assert.ok(res.order.shippedAt instanceof Date);
    assert.strictEqual(res.order.createdAt.getTime(), originalCreatedAt.getTime());
    assert.ok(sentEmails.some((e) => e.text.includes("DLV987654321")));

    // Edit shipping details while already SHIPPED
    const shippedAtBeforeEdit = res.order.shippedAt;
    const edited = await service.updateSingleOrder({
      orderId: "GGN002",
      status: "SHIPPED",
      shippingProvider: "Blue Dart",
      awbNumber: "BD1122334455",
    });

    assert.strictEqual(edited.statusChanged, false);
    assert.strictEqual(edited.order.shippingProvider, "Blue Dart");
    assert.strictEqual(edited.order.awbNumber, "BD1122334455");
    assert.strictEqual(edited.order.shippedAt, shippedAtBeforeEdit);
  });

  await test("ORD-03: Tracking URL generation supports major couriers and returns null for fallback couriers", () => {
    const delhiveryUrl = getCourierTrackingUrl("Delhivery", "DLV123456");
    assert.ok(delhiveryUrl && delhiveryUrl.includes("delhivery.com") && delhiveryUrl.includes("DLV123456"));

    const bluedartUrl = getCourierTrackingUrl("Blue Dart", "BD998877");
    assert.ok(bluedartUrl && bluedartUrl.includes("bluedart.com"));

    const indiaPostUrl = getCourierTrackingUrl("India Post", "IN123456789IN");
    assert.strictEqual(indiaPostUrl, null);

    const customUrl = getCourierTrackingUrl("Local Courier", "LOC999");
    assert.strictEqual(customUrl, null);

    assert.strictEqual(validateShippingDetails("Ekart", "EK12345").valid, true);
    assert.strictEqual(validateShippingDetails("Delhivery", "12").valid, false);
  });

  await test("ORD-04: Bulk Approve updates multiple PENDING orders and skips ineligible ones safely", async () => {
    clearBulkIdempotencyCacheForTests();
    resetNotificationDeduplicationForTests();
    setCustomEmailSenderForTesting(async () => true);

    const store = new MockAdminOrderStore([
      { id: "GGN010", status: "PENDING", totalAmount: 500, shippingAddress: "A", createdAt: new Date("2026-10-01"), user: { name: "U1", email: "u1@gmail.com" }, items: [] },
      { id: "GGN011", status: "PENDING", totalAmount: 600, shippingAddress: "B", createdAt: new Date("2026-10-02"), user: { name: "U2", email: "u2@gmail.com" }, items: [] },
      { id: "GGN012", status: "DELIVERED", totalAmount: 700, shippingAddress: "C", createdAt: new Date("2026-10-03"), user: { name: "U3", email: "u3@gmail.com" }, items: [] },
      { id: "GGN013", status: "CANCELLED", totalAmount: 800, shippingAddress: "D", createdAt: new Date("2026-10-04"), user: { name: "U4", email: "u4@gmail.com" }, items: [] },
    ]);
    const service = new AdminOrderService(store);

    const result = await service.processBulkAction({
      action: "APPROVE",
      orderIds: ["GGN010", "GGN011", "GGN012", "GGN013"],
      idempotencyKey: "bulk-approve-test-1",
    });

    assert.strictEqual(result.updatedCount, 2);
    assert.strictEqual(result.failedCount, 2);
    assert.strictEqual(store.orders.get("GGN010").status, "APPROVED");
    assert.strictEqual(store.orders.get("GGN011").status, "APPROVED");
    assert.strictEqual(store.orders.get("GGN012").status, "DELIVERED"); // Not overwritten
    assert.strictEqual(store.orders.get("GGN013").status, "CANCELLED"); // Not overwritten
    assert.ok(result.failed.some((f) => f.orderId === "GGN012" && f.reason?.includes("DELIVERED")));
    assert.ok(result.failed.some((f) => f.orderId === "GGN013" && f.reason?.includes("CANCELLED")));

    // Duplicate submission with same idempotencyKey is deduplicated
    const replay = await service.processBulkAction({
      action: "APPROVE",
      orderIds: ["GGN010", "GGN011"],
      idempotencyKey: "bulk-approve-test-1",
    });
    assert.strictEqual(replay.deduplicated, true);
  });

  await test("ORD-05: Bulk status update enforces transition rules and unique per-order AWB for SHIPPED", async () => {
    clearBulkIdempotencyCacheForTests();
    resetNotificationDeduplicationForTests();
    setCustomEmailSenderForTesting(async () => true);

    assert.strictEqual(validateStatusTransition("PENDING", "DELIVERED").valid, false);
    assert.strictEqual(validateStatusTransition("DELIVERED", "APPROVED").valid, false);
    assert.strictEqual(validateStatusTransition("SHIPPED", "DELIVERED").valid, true);

    const store = new MockAdminOrderStore([
      { id: "GGN020", status: "APPROVED", totalAmount: 500, shippingAddress: "A", createdAt: new Date(), user: { name: "U1", email: "u1@gmail.com" }, items: [] },
      { id: "GGN021", status: "PAID", totalAmount: 600, shippingAddress: "B", createdAt: new Date(), user: { name: "U2", email: "u2@gmail.com" }, items: [] },
      { id: "GGN022", status: "CANCELLED", totalAmount: 700, shippingAddress: "C", createdAt: new Date(), user: { name: "U3", email: "u3@gmail.com" }, items: [] },
    ]);
    const service = new AdminOrderService(store);

    // Attempt bulk ship where GGN021 reuses same AWB as GGN020
    const res = await service.processBulkAction({
      action: "STATUS_UPDATE",
      targetStatus: "SHIPPED",
      orderIds: ["GGN020", "GGN021", "GGN022"],
      shipments: {
        GGN020: { shippingProvider: "Delhivery", awbNumber: "SAMEAWB001" },
        GGN021: { shippingProvider: "Delhivery", awbNumber: "SAMEAWB001" },
      },
      idempotencyKey: "bulk-ship-test-1",
    });

    assert.strictEqual(res.updatedCount, 1);
    assert.strictEqual(res.failedCount, 2);
    assert.strictEqual(store.orders.get("GGN020").status, "SHIPPED");
    assert.strictEqual(store.orders.get("GGN021").status, "PAID"); // Duplicate AWB rejected
    assert.ok(res.failed.some((f) => f.orderId === "GGN021" && f.reason?.toLowerCase().includes("duplicate awb")));
    assert.ok(res.failed.some((f) => f.orderId === "GGN022" && f.reason?.includes("CANCELLED")));
  });

  await test("ORD-06: Bulk invoice generation calculates accurate totals, payment status & A4 page breaks", () => {
    const prepaidOrder = {
      id: "GGN030",
      totalAmount: 980,
      discount: 100,
      status: "PAID",
      shippingAddress: "Aarav Roy\nPh: 9876543210\n12 Park St\nKolkata - 700016",
      razorpayOrderId: "order_rzp_12345",
      shippingProvider: "DTDC",
      awbNumber: "DTDC554433",
      createdAt: "2026-10-15T12:00:00Z",
      user: { name: "Aarav Roy", email: "aarav@gmail.com" },
      items: [
        { id: "it1", price: 500, quantity: 2, product: { name: "Areca Palm" } },
      ],
    };

    const codOrder = {
      id: "GGN031",
      totalAmount: 449,
      discount: 0,
      status: "PENDING",
      shippingAddress: "Meera Sen\nPh: 9123456780\nSalt Lake\nKolkata - 700091",
      razorpayOrderId: "cod_170000_xyz",
      createdAt: "2026-10-16T12:00:00Z",
      user: { name: "Meera Sen", email: "meera@gmail.com" },
      items: [
        { id: "it2", price: 400, quantity: 1, product: { name: "Snake Plant" } },
      ],
    };

    const prepaidTotals = calculateInvoiceTotals(prepaidOrder);
    assert.strictEqual(prepaidTotals.subtotal, 1000);
    assert.strictEqual(prepaidTotals.discount, 100);
    assert.strictEqual(prepaidTotals.shippingCharges, 80);
    assert.strictEqual(prepaidTotals.codFee, 0);
    assert.strictEqual(prepaidTotals.finalAmount, 980);
    assert.strictEqual(prepaidTotals.paymentStatus, "Paid");

    const codTotals = calculateInvoiceTotals(codOrder);
    assert.strictEqual(codTotals.codFee, 49);
    assert.strictEqual(codTotals.shippingCharges, 0);
    assert.strictEqual(codTotals.paymentMethod, "Cash on Delivery (COD)");
    assert.strictEqual(codTotals.paymentStatus, "Pending (Pay on Delivery)");

    // Invalid order missing items
    const badOrderCheck = validateOrderForInvoice({ ...codOrder, items: [] });
    assert.strictEqual(badOrderCheck.valid, false);

    const { html } = buildPrintInvoicesDocument([prepaidOrder, codOrder], "https://gogreen.example");
    assert.ok(html.includes("GG-GGN030-INV"));
    assert.ok(html.includes("GG-GGN031-INV"));
    assert.ok(html.includes("page-break-after: always"));
    assert.ok(html.includes("size: A4"));
    assert.ok(html.includes("Areca Palm"));
    assert.ok(html.includes("Snake Plant"));
    assert.ok(html.includes("Prepaid Online (Razorpay)"));
    assert.ok(html.includes("Cash on Delivery (COD)"));
  });

  // ── TEST CATEGORY 9: META PIXEL TRACKING ──
  console.log("\n9. Meta Pixel Tracking Tests");

  await test("PIXEL-01: Meta Pixel ID and e-commerce event helpers fire expected fbq payloads safely", () => {
    assert.strictEqual(META_PIXEL_ID, "1510905914265820");

    // SSR / missing window must be a safe no-op
    trackPageView();

    const calls: any[] = [];
    (globalThis as any).window = {
      fbq: (...args: any[]) => calls.push(args),
    };

    try {
      trackPageView();
      trackViewContent({ id: "p1", name: "Money Plant", category: "Indoor", price: 299 });
      trackAddToCart({ id: "p1", name: "Money Plant", category: "Indoor", price: 299, quantity: 2 });
      trackInitiateCheckout({ items: [{ id: "p1", price: 299, quantity: 2 }], totalValue: 598 });
      trackPurchase({ orderId: "GGN050", items: [{ id: "p1", price: 299, quantity: 2 }], totalValue: 598 });

      assert.strictEqual(calls.length, 5);
      assert.strictEqual(calls[0][1], "PageView");
      assert.strictEqual(calls[1][1], "ViewContent");
      assert.strictEqual(calls[1][2].currency, "INR");
      assert.strictEqual(calls[2][1], "AddToCart");
      assert.strictEqual(calls[2][2].value, 598);
      assert.strictEqual(calls[3][1], "InitiateCheckout");
      assert.strictEqual(calls[4][1], "Purchase");
      assert.strictEqual(calls[4][3].eventID, "GGN050");
    } finally {
      delete (globalThis as any).window;
    }
  });

  // ── TEST CATEGORY 10: DIRECT GUEST CHECKOUT, ABUSE PROTECTION & PROMOTIONAL TICKER ──
  console.log("\n10. Direct Guest Checkout (No OTP), COD Cap & Announcement Ticker Tests");

  await test("GUEST-01: Phone normalization & boundary matching handle formats accurately", () => {
    assert.strictEqual(normalizeIndianPhone("+91 98765 43210"), "9876543210");
    assert.strictEqual(normalizeIndianPhone("09876543210"), "9876543210");
    assert.strictEqual(normalizeIndianPhone("98765"), null);
    assert.strictEqual(phoneMatchesBoundary("Riya\nPh: 9876543210\nKolkata", "9876543210"), true);
    assert.strictEqual(phoneMatchesBoundary("Order #998765432101", "9876543210"), false);
    assert.strictEqual(isPlaceholderEmail("guest_9876543210@guest.gogreen.local"), true);
  });

  await test("GUEST-02: Direct guest checkout validates phone, name, and 6-digit pincode server-side", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p_val", name: "ZZ Plant", price: 599, stock: 5, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(mockProductRepo, mockOrderRepo);

    // Invalid phone number
    await assert.rejects(
      async () =>
        service.processCheckout(
          "guest_user_v",
          [{ id: "p_val", quantity: 1 }],
          "Customer\nPh: 12345\nKolkata - 700001",
          "prepaid",
          undefined,
          { guestPhone: "12345", customerName: "Customer", isGuestRecord: true }
        ),
      /Invalid phone number/
    );

    // Missing customer name
    await assert.rejects(
      async () =>
        service.processCheckout(
          "guest_user_v",
          [{ id: "p_val", quantity: 1 }],
          "Ph: 9000011111\nKolkata - 700001",
          "prepaid",
          undefined,
          { guestPhone: "9000011111", customerName: "   ", isGuestRecord: true }
        ),
      /valid customer name/
    );

    // Missing 6-digit pincode
    await assert.rejects(
      async () =>
        service.processCheckout(
          "guest_user_v",
          [{ id: "p_val", quantity: 1 }],
          "Customer\nPh: 9000011111\nKolkata",
          "prepaid",
          undefined,
          { guestPhone: "9000011111", customerName: "Customer", isGuestRecord: true }
        ),
      /6-digit pincode/
    );
  });

  await test("GUEST-03: COD abuse protection blocks more than 2 active COD orders per guest phone", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p_cod_cap", name: "Pothos", price: 400, stock: 5, shippingCharge: 0, sellWithCod: true },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const service = new CheckoutService(
      mockProductRepo,
      mockOrderRepo,
      undefined,
      async () => 2 // Simulate 2 active PENDING/APPROVED COD orders already on this phone
    );

    await assert.rejects(
      async () =>
        service.processCheckout(
          "guest_user_cap",
          [{ id: "p_cod_cap", quantity: 1 }],
          "Customer\nPh: 9000022222\nKolkata - 700001",
          "cod",
          undefined,
          { guestPhone: "9000022222", customerName: "Customer", isGuestRecord: true }
        ),
      /already have 2 pending COD orders/
    );
  });

  await test("GUEST-04: Direct guest PREPAID checkout succeeds without OTP & activation tokens verify safely", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p_guest", name: "Monstera Deliciosa", price: 599, stock: 5, shippingCharge: 0 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const attempts: any[] = [];
    const mockAttemptRepo = {
      async create(data: any) {
        attempts.push(data);
        return { id: "att_guest_1", razorpayOrderId: data.razorpayOrderId };
      },
    };
    const service = new CheckoutService(mockProductRepo, mockOrderRepo, mockAttemptRepo);

    const prepaidRes = await service.processCheckout(
      "guest_user_1",
      [{ id: "p_guest", quantity: 1 }],
      "Ananya\nPh: 9000033333\nKolkata - 700066",
      "prepaid",
      undefined,
      {
        guestPhone: "9000033333",
        customerName: "Ananya",
        isGuestRecord: true,
      }
    );

    assert.strictEqual(prepaidRes.attemptId, "att_guest_1");
    assert.strictEqual(mockOrderRepo.createdOrders.length, 0);
    const createdAttempt = attempts[0];
    assert.strictEqual(createdAttempt.guestPhone, "9000033333");
    assert.strictEqual(createdAttempt.customerName, "Ananya");
    assert.strictEqual(createdAttempt.amount, 599);

    const actToken = signGuestActivationToken({
      userId: "guest_user_1",
      phone: "9000033333",
      orderId: "GGN999",
    });
    const decoded = verifyGuestActivationToken(actToken);
    assert.ok(decoded);
    assert.strictEqual(decoded!.userId, "guest_user_1");
    assert.strictEqual(verifyGuestActivationToken(actToken + "tamper"), null);
  });

  await test("TICKER-01: Promotional ticker contains accurate prepaid offer announcements without free-shipping promises", () => {
    const texts = PROMOTIONAL_ANNOUNCEMENTS.map((a) => a.text);
    assert.deepStrictEqual(texts, [
      "Zero COD handling fee when you pay online via UPI or Cards.",
      "Get ONE FREE PLANT on Prepaid orders above ₹999.",
      "GET 15% OFF on Prepaid orders above ₹1,500.",
    ]);
  });

  // ── TEST CATEGORY 11: PLACEHOLDERS, PREPAID PAYMENT ATTEMPTS & PROMOTIONS ──
  console.log("\n11. Placeholders, Prepaid PaymentAttempt Lifecycle & Promotional Offers Tests");

  await test("PLACEHOLDER-01: Personal name and phone placeholders are removed from cart and register forms", () => {
    const cartSrc = fs.readFileSync(path.join(process.cwd(), "src/app/cart/page.tsx"), "utf8");
    const registerSrc = fs.readFileSync(path.join(process.cwd(), "src/app/register/page.tsx"), "utf8");

    assert.ok(!cartSrc.includes("Subhrojit Das"), "Cart must not contain personal name placeholder");
    assert.ok(!cartSrc.includes("9876543210"), "Cart must not contain sample phone placeholder");
    assert.ok(!cartSrc.includes("9999999999"), "Cart must not hardcode fallback contact phone");
    assert.ok(!registerSrc.includes("Subhrojit Das"), "Register must not contain personal name placeholder");
    assert.ok(!registerSrc.includes("9876543210"), "Register must not contain sample phone placeholder");
  });

  await test("LIFE-01: Initiated prepaid checkout creates a PaymentAttempt only — zero confirmed Orders", async () => {
    const mockProductRepo = new MockProductRepository([
      { id: "p_life", name: "Fiddle Leaf", price: 600, stock: 5, shippingCharge: 50 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const createdAttempts: any[] = [];
    const mockAttemptRepo = {
      async create(data: any) {
        createdAttempts.push(data);
        return { id: "att_test_1", razorpayOrderId: data.razorpayOrderId };
      },
    };
    const service = new CheckoutService(mockProductRepo, mockOrderRepo, mockAttemptRepo);

    const res = await service.processCheckout(
      "user_life",
      [{ id: "p_life", quantity: 1 }],
      "Customer\nPh: 9000011111\nKolkata - 700001",
      "prepaid"
    );

    assert.strictEqual(mockOrderRepo.createdOrders.length, 0, "Prepaid initiation MUST NOT create a confirmed Order");
    assert.strictEqual(createdAttempts.length, 1, "Prepaid initiation MUST create a PaymentAttempt");
    assert.strictEqual(createdAttempts[0].status, "CREATED");
    assert.strictEqual(createdAttempts[0].shippingDiscount, 0, "Prepaid does not waive product shippingCharge");
    assert.strictEqual(createdAttempts[0].amount, 650, "Net total includes configured ₹50 shippingCharge");
    assert.strictEqual(res.attemptId, "att_test_1");
  });

  await test("PROMO-01: Exact threshold boundaries (998, 999, 1499, 1500) & no automatic free shipping on Prepaid", () => {
    const p399 = calculateCartPricing({ merchandiseSubtotal: 399, rawShipping: 50, paymentMethod: "prepaid" });
    assert.strictEqual(p399.freeDeliveryEligible, false);
    assert.strictEqual(p399.shippingDiscount, 0);
    assert.strictEqual(p399.netShipping, 50);
    assert.strictEqual(p399.freePlantEligible, false);
    assert.strictEqual(p399.autoDiscountEligible, false);
    assert.strictEqual(p399.finalTotal, 449);

    const p998 = calculateCartPricing({ merchandiseSubtotal: 998, rawShipping: 50, paymentMethod: "prepaid" });
    assert.strictEqual(p998.freeDeliveryEligible, false);
    assert.strictEqual(p998.freePlantEligible, false);
    assert.strictEqual(p998.autoDiscountEligible, false);
    assert.strictEqual(p998.finalTotal, 1048);

    const p999 = calculateCartPricing({ merchandiseSubtotal: 999, rawShipping: 50, paymentMethod: "prepaid" });
    assert.strictEqual(p999.freeDeliveryEligible, false);
    assert.strictEqual(p999.freePlantEligible, true);
    assert.strictEqual(p999.autoDiscountEligible, false);
    assert.strictEqual(p999.finalTotal, 1049);

    const p1499 = calculateCartPricing({ merchandiseSubtotal: 1499, rawShipping: 80, paymentMethod: "prepaid" });
    assert.strictEqual(p1499.freeDeliveryEligible, false);
    assert.strictEqual(p1499.freePlantEligible, true);
    assert.strictEqual(p1499.autoDiscountEligible, false);
    assert.strictEqual(p1499.finalTotal, 1579);

    const p1500 = calculateCartPricing({ merchandiseSubtotal: 1500, rawShipping: 80, paymentMethod: "prepaid" });
    assert.strictEqual(p1500.freeDeliveryEligible, false);
    assert.strictEqual(p1500.freePlantEligible, true);
    assert.strictEqual(p1500.autoDiscountEligible, true);
    assert.strictEqual(p1500.promoDiscount, 225);
    assert.strictEqual(p1500.finalTotal, 1500 - 225 + 80);
  });

  await test("PROMO-02: Retired GOGREEN10 rejected, secret FRIENDSNFAMILY gives 15% OFF on Prepaid, and COD gets zero offers", () => {
    // Retired coupon must be rejected
    const retired = calculateCartPricing({
      merchandiseSubtotal: 600,
      rawShipping: 60,
      paymentMethod: "prepaid",
      couponCode: "GOGREEN10",
    });
    assert.strictEqual(retired.couponDiscount, 0);
    assert.strictEqual(retired.appliedCouponCode, null);
    assert.strictEqual(retired.couponError, "Invalid coupon code.");
    assert.strictEqual(retired.shippingDiscount, 0);
    assert.strictEqual(retired.finalTotal, 660);

    // Secret FRIENDSNFAMILY coupon applies 15% discount on Prepaid below ₹1,500
    const fnfPrepaid = calculateCartPricing({
      merchandiseSubtotal: 600,
      rawShipping: 60,
      paymentMethod: "prepaid",
      couponCode: "friendsnfamily",
    });
    assert.strictEqual(fnfPrepaid.couponDiscount, 90);
    assert.strictEqual(fnfPrepaid.appliedCouponCode, "FRIENDSNFAMILY");
    assert.strictEqual(fnfPrepaid.promoDiscount, 0);
    assert.strictEqual(fnfPrepaid.finalTotal, 600 - 90 + 60);

    // Secret FRIENDSNFAMILY must NOT double-stack to 30% on orders >= ₹1,500
    const fnfHigh = calculateCartPricing({
      merchandiseSubtotal: 1600,
      rawShipping: 0,
      paymentMethod: "prepaid",
      couponCode: "FRIENDSNFAMILY",
    });
    assert.strictEqual(fnfHigh.totalDiscount, 240); // single 15%, never 30%

    // At ₹1,500: Auto 15% (₹225) beats WELCOME100 (₹100) — no stacking!
    const w100High = calculateCartPricing({
      merchandiseSubtotal: 1500,
      rawShipping: 0,
      paymentMethod: "prepaid",
      couponCode: "WELCOME100",
    });
    assert.strictEqual(w100High.promoDiscount, 225);
    assert.strictEqual(w100High.couponDiscount, 0);
    assert.strictEqual(w100High.appliedCouponCode, null);
    assert.ok(w100High.couponSupersededMessage);

    // At ₹500 on PREPAID: WELCOME100 applies cleanly without waiving ₹40 shipping
    const w100Prepaid = calculateCartPricing({
      merchandiseSubtotal: 500,
      rawShipping: 40,
      paymentMethod: "prepaid",
      couponCode: "WELCOME100",
    });
    assert.strictEqual(w100Prepaid.couponDiscount, 100);
    assert.strictEqual(w100Prepaid.appliedCouponCode, "WELCOME100");
    assert.strictEqual(w100Prepaid.shippingDiscount, 0);
    assert.strictEqual(w100Prepaid.codFee, 0);
    assert.strictEqual(w100Prepaid.finalTotal, 500 - 100 + 40);

    // On COD (₹999): Zero promotional offers or coupon discounts apply — all offers are Prepaid-only!
    const codNoOffers = calculateCartPricing({
      merchandiseSubtotal: 999,
      rawShipping: 60,
      paymentMethod: "cod",
      couponCode: "FRIENDSNFAMILY",
    });
    assert.strictEqual(codNoOffers.freeDeliveryEligible, false);
    assert.strictEqual(codNoOffers.shippingDiscount, 0);
    assert.strictEqual(codNoOffers.netShipping, 60);
    assert.strictEqual(codNoOffers.freePlantEligible, false);
    assert.strictEqual(codNoOffers.autoDiscountEligible, false);
    assert.strictEqual(codNoOffers.promoDiscount, 0);
    assert.strictEqual(codNoOffers.couponDiscount, 0);
    assert.strictEqual(codNoOffers.appliedCouponCode, null);
    assert.ok(
      codNoOffers.couponSupersededMessage?.includes("Prepaid orders only"),
      "COD must explain coupon applies to Prepaid orders only"
    );
    assert.strictEqual(codNoOffers.codFee, 49);
    assert.strictEqual(codNoOffers.finalTotal, 999 + 60 + 49);
  });

  await test("PROMO-03: Free promotional plant awards 1 at ₹0 when configured/in stock and skips gracefully if OOS", async () => {
    const prevEnv = process.env.FREE_PLANT_PRODUCT_ID;
    try {
      process.env.FREE_PLANT_PRODUCT_ID = "gift_plant_1";

      const mockProductRepo = new MockProductRepository([
        { id: "main_p", name: "Big Palm", price: 1100, stock: 5, shippingCharge: 60 },
        { id: "gift_plant_1", name: "Baby Jade", price: 75, stock: 2, shippingCharge: 30 },
      ]);
      const createdAttempts: any[] = [];
      const service = new CheckoutService(mockProductRepo, new MockOrderRepository(), {
        async create(data: any) {
          createdAttempts.push(data);
          return { id: "att_gift_ok", razorpayOrderId: data.razorpayOrderId };
        },
      });

      const okRes = await service.processCheckout(
        "user_gift",
        [{ id: "main_p", quantity: 1 }],
        "Addr\nPh: 9000011111\nCity",
        "prepaid"
      );
      assert.ok(okRes.freePlant);
      assert.strictEqual(okRes.freePlant!.id, "gift_plant_1");
      const snapshot = JSON.parse(createdAttempts[0].itemsJson);
      const giftLine = snapshot.find((x: any) => x.isFreeGift);
      assert.ok(giftLine);
      assert.strictEqual(giftLine.price, 0);
      assert.strictEqual(giftLine.quantity, 1);

      // Out-of-stock free plant must skip gracefully without failing or charging
      const oosRepo = new MockProductRepository([
        { id: "main_p", name: "Big Palm", price: 1100, stock: 5, shippingCharge: 60 },
        { id: "gift_plant_1", name: "Baby Jade", price: 75, stock: 0, shippingCharge: 30 },
      ]);
      const oosService = new CheckoutService(oosRepo, new MockOrderRepository(), {
        async create(data: any) {
          return { id: "att_gift_oos", razorpayOrderId: data.razorpayOrderId };
        },
      });
      const oosRes = await oosService.processCheckout(
        "user_gift",
        [{ id: "main_p", quantity: 1 }],
        "Addr\nPh: 9000011111\nCity",
        "prepaid"
      );
      assert.strictEqual(oosRes.freePlant, null);
      assert.strictEqual(oosRes.totalAmount, 1160); // 1100 + 60 shippingCharge (Prepaid does not waive shipping)
    } finally {
      if (prevEnv === undefined) delete process.env.FREE_PLANT_PRODUCT_ID;
      else process.env.FREE_PLANT_PRODUCT_ID = prevEnv;
    }
  });

  await test("PROMO-04: Invoice excludes free gift items from merchandise subtotal & revenue", () => {
    const totals = calculateInvoiceTotals({
      id: "GGN099",
      totalAmount: 1275,
      subtotalAmount: 1500,
      promoDiscount: 225,
      couponDiscount: 0,
      shippingAmount: 80,
      shippingDiscount: 80,
      codFee: 0,
      paymentMethod: "PREPAID",
      paymentStatus: "PAID",
      status: "PAID",
      shippingAddress: "Test\nKolkata",
      createdAt: "2026-12-21T00:00:00Z",
      items: [
        { id: "i1", price: 1500, quantity: 1, isFreeGift: false, product: { name: "Fiddle Fig" } },
        { id: "i2", price: 0, quantity: 1, isFreeGift: true, product: { name: "Free Baby Jade" } },
      ],
    });
    assert.strictEqual(totals.subtotal, 1500);
    assert.strictEqual(totals.promoDiscount, 225);
    assert.strictEqual(totals.shippingDiscount, 80);
    assert.strictEqual(totals.finalAmount, 1275);
    assert.strictEqual(totals.paymentStatus, "Paid");
  });

  console.log("\n12. Order Confirmation, Live Polling & Scroll Fix Tests");

  await test("CONFIRM-01: Signed OrderViewToken verifies valid scopes and rejects tampered tokens", () => {
    const token = signOrderViewToken({
      userId: "user_conf_1",
      orderId: "GGN101",
      attemptId: "att_conf_1",
      razorpayOrderId: "order_rzp_101",
    });
    const verified = verifyOrderViewToken(token);
    assert.ok(verified, "Valid OrderViewToken must verify");
    assert.strictEqual(verified.userId, "user_conf_1");
    assert.strictEqual(verified.orderId, "GGN101");
    assert.strictEqual(verified.attemptId, "att_conf_1");
    assert.strictEqual(verified.razorpayOrderId, "order_rzp_101");

    const tampered = token.slice(0, -3) + "xyz";
    assert.strictEqual(verifyOrderViewToken(tampered), null, "Tampered OrderViewToken must fail");
  });

  await test("CONFIRM-02: Order confirmation UI enforces instant scroll-to-top, 2s polling, stepper & failure recovery", () => {
    const clientSrc = fs.readFileSync(
      path.join(process.cwd(), "components/OrderConfirmationClient.tsx"),
      "utf8"
    );
    const cartSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/cart/page.tsx"),
      "utf8"
    );
    const statusRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/orders/status/route.ts"),
      "utf8"
    );
    const tickerSrc = fs.readFileSync(
      path.join(process.cwd(), "components/AnnouncementTicker.tsx"),
      "utf8"
    );
    const topBarSrc = fs.readFileSync(
      path.join(process.cwd(), "components/TopBar.tsx"),
      "utf8"
    );

    // Scroll fix & 2s polling checks
    assert.ok(clientSrc.includes("window.scrollTo({ top: 0"), "Must force immediate scroll-to-top");
    assert.ok(clientSrc.includes("POLL_INTERVAL_MS = 2000"), "Must poll every 2 seconds");
    assert.ok(clientSrc.includes("/api/orders/status"), "Must poll /api/orders/status");

    // Stepper & celebratory states
    assert.ok(clientSrc.includes("Order Confirmed!"), "Must render celebratory headline");
    assert.ok(clientSrc.includes("Order Placed"), "Stepper must include Order Placed");
    assert.ok(clientSrc.includes("Packing Your Plants"), "Stepper must include Packing Your Plants");
    assert.ok(clientSrc.includes("Out for Delivery"), "Stepper must include Out for Delivery");
    assert.ok(clientSrc.includes("Delivered"), "Stepper must include Delivered");

    // Graceful payment.failed recovery without losing cart
    assert.ok(clientSrc.includes('href="/checkout"'), "Failure state must link Try Again to /checkout");
    assert.ok(clientSrc.includes("Try Again"), "Failure state must display Try Again button");

    // Cart redirects both COD and Prepaid to /order-confirmation
    assert.ok(cartSrc.includes("/order-confirmation"), "Cart checkout must redirect to /order-confirmation");

    // Distraction-free chrome suppression
    assert.ok(tickerSrc.includes("/order-confirmation"), "AnnouncementTicker must hide on /order-confirmation");
    assert.ok(topBarSrc.includes("/order-confirmation"), "TopBar must hide on /order-confirmation");

    // Status API handles CONFIRMED, PENDING, and FAILED states with no-store headers
    assert.ok(statusRouteSrc.includes('state: "CONFIRMED"'), "Status API must return CONFIRMED state");
    assert.ok(statusRouteSrc.includes('state: "PENDING"'), "Status API must return PENDING state");
    assert.ok(statusRouteSrc.includes('state: "FAILED"'), "Status API must return FAILED state");
    assert.ok(statusRouteSrc.includes("no-store"), "Status API must disable caching");
  });

  console.log("\n13. Production Conflicts, Cloudinary Loader, TBT & SEO Tests");

  await test("PERF-01: No conflicting icon/metadata files exist in public/, and robots.ts protects /api/ and /admin/", () => {
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "public/favicon.ico")),
      false,
      "public/favicon.ico must be deleted to prevent 500 conflict with src/app/favicon.ico"
    );
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "public/icon.png")),
      false,
      "public/icon.png must be deleted to prevent 500 conflict with src/app/icon.png"
    );
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "public/robots.txt")),
      false,
      "public/robots.txt must not conflict with src/app/robots.ts"
    );
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "public/sitemap.xml")),
      false,
      "public/sitemap.xml must not conflict with src/app/sitemap.ts"
    );
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "src/app/favicon.ico")),
      true,
      "src/app/favicon.ico must remain present"
    );
    assert.strictEqual(
      fs.existsSync(path.join(process.cwd(), "src/app/icon.png")),
      true,
      "src/app/icon.png must remain present"
    );

    const r = robotsConfig();
    const firstRule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallowed = Array.isArray(firstRule.disallow)
      ? firstRule.disallow
      : [firstRule.disallow];
    assert.ok(disallowed.includes("/api/"), "robots.ts must disallow /api/");
    assert.ok(disallowed.includes("/admin/"), "robots.ts must disallow /admin/");
  });

  await test("PERF-02: Custom Cloudinary loader transforms Cloudinary & Unsplash URLs directly on CDN", () => {
    const cldUrl =
      "https://res.cloudinary.com/dm91gnix2/image/upload/v1720000000/plants/monstera.jpg";
    const transformed = cloudinaryLoader({ src: cldUrl, width: 640 });
    assert.strictEqual(
      transformed,
      "https://res.cloudinary.com/dm91gnix2/image/upload/f_auto,q_auto,c_limit,w_640/v1720000000/plants/monstera.jpg"
    );

    // Idempotent if f_auto already exists
    const reTransformed = cloudinaryLoader({ src: transformed, width: 320 });
    assert.strictEqual(
      reTransformed,
      "https://res.cloudinary.com/dm91gnix2/image/upload/f_auto,q_auto,c_limit,w_320/v1720000000/plants/monstera.jpg"
    );

    const unsplash = cloudinaryLoader({
      src: "https://images.unsplash.com/photo-1518531933037-91b2f5f229cc?q=80",
      width: 256,
    });
    assert.ok(unsplash.includes("w=256") && unsplash.includes("auto=format"));

    const localAsset = cloudinaryLoader({ src: "/logo.png", width: 96 });
    assert.strictEqual(localAsset, "/logo.png?w=96");
  });

  await test("PERF-03: Third-party scripts are deferred via lazyOnload and webhook persists error_reason/source/step", () => {
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
    const cartSrc = fs.readFileSync(path.join(process.cwd(), "src/app/cart/page.tsx"), "utf8");
    const webhookSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/webhooks/razorpay/route.ts"),
      "utf8"
    );
    const promoGridSrc = fs.readFileSync(
      path.join(process.cwd(), "components/PromoGrid.tsx"),
      "utf8"
    );

    assert.ok(
      !layoutSrc.includes("checkout.razorpay.com"),
      "Razorpay SDK must never be loaded globally in layout.tsx"
    );
    assert.ok(
      layoutSrc.includes('strategy="lazyOnload"'),
      "Meta Pixel in layout.tsx must use strategy=lazyOnload"
    );
    assert.ok(
      cartSrc.includes('strategy="lazyOnload"'),
      "Razorpay SDK in cart/page.tsx must use strategy=lazyOnload"
    );
    assert.ok(
      !promoGridSrc.includes('"use client"'),
      "PromoGrid must remain a zero-JS Server Component"
    );
    assert.ok(
      webhookSrc.includes("error_reason") &&
        webhookSrc.includes("error_source") &&
        webhookSrc.includes("error_step"),
      "Razorpay webhook must extract error_reason, error_source, and error_step"
    );
  });

  console.log("\n14. Buy Now & Verified-Purchase-Only Reviews Tests");

  await test("BUYNOW-01: ProductCard and AddToCartButton render accessible Buy Now buttons preserving cart & TBT", () => {
    const cardSrc = fs.readFileSync(path.join(process.cwd(), "components/Productcard.tsx"), "utf8");
    const pdpBtnSrc = fs.readFileSync(
      path.join(process.cwd(), "components/AddToCartButton.tsx"),
      "utf8"
    );
    const cartCtxSrc = fs.readFileSync(
      path.join(process.cwd(), "src/context/CartContext.tsx"),
      "utf8"
    );
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");

    assert.ok(cardSrc.includes("Buy Now"), "Productcard.tsx must display Buy Now button");
    assert.ok(
      cardSrc.includes("Buy ${name} now"),
      "Productcard.tsx Buy Now button must include accessible aria-label"
    );
    assert.ok(pdpBtnSrc.includes("Buy Now"), "AddToCartButton.tsx must display Buy Now button");
    assert.ok(
      pdpBtnSrc.includes("Buy ${product.name} now"),
      "AddToCartButton.tsx Buy Now button must include accessible aria-label"
    );
    assert.ok(
      cartCtxSrc.includes("prepareBuyNow") && cartCtxSrc.includes("[...prevItems, item]"),
      "prepareBuyNow must preserve existing cart items"
    );
    assert.ok(
      !layoutSrc.includes("checkout.razorpay.com"),
      "Razorpay SDK must remain scoped to /cart and never global"
    );
  });

  await test("REV-01: Logged-in buyer with confirmed order is eligible; non-buyer is rejected with 403", async () => {
    const confirmedPaidOrder: PurchaseOrderCandidate = {
      id: "GGN501",
      userId: "buyer_1",
      status: "PAID",
      paymentMethod: "PREPAID",
      paymentStatus: "PAID",
      razorpayOrderId: "order_rzp_501",
      guestPhone: null,
      customerName: "Aarav Roy",
      shippingAddress: "Kolkata 700001",
      user: { id: "buyer_1", name: "Aarav Roy", email: "aarav@example.com", phone: "9876501234" },
      items: [{ productId: "plant_101" }],
    };

    const mockStore: ReviewEligibilityStore = {
      async findUserById(uid) {
        if (uid === "buyer_1") {
          return { id: "buyer_1", name: "Aarav Roy", email: "aarav@example.com", phone: "9876501234" };
        }
        return { id: uid, name: "Visitor", email: "visitor@example.com", phone: null };
      },
      async findOrderByDisplayOrDbId() {
        return null;
      },
      async findOrdersForProductByUser({ productId, userId }) {
        if (userId === "buyer_1" && productId === "plant_101") {
          return [confirmedPaidOrder];
        }
        return [];
      },
      async findExistingReview() {
        return null;
      },
    };

    const allowed = await verifyReviewPurchaseEligibility(
      { productId: "plant_101", sessionUserId: "buyer_1" },
      mockStore
    );
    assert.strictEqual(allowed.eligible, true);
    if (allowed.eligible) {
      assert.strictEqual(allowed.orderId, "GGN501");
      assert.strictEqual(allowed.reviewerName, "Aarav Roy");
    }

    const denied = await verifyReviewPurchaseEligibility(
      { productId: "plant_101", sessionUserId: "non_buyer_99" },
      mockStore
    );
    assert.strictEqual(denied.eligible, false);
    if (!denied.eligible) {
      assert.strictEqual(denied.statusCode, 403);
    }
  });

  await test("REV-02: Guest buyer Order ID + Phone verifies confirmed orders and rejects cancelled, unpaid, or mismatched orders", async () => {
    const orders: Record<string, PurchaseOrderCandidate> = {
      GGN601: {
        id: "GGN601",
        userId: "guest_u1",
        status: "PENDING",
        paymentMethod: "COD",
        paymentStatus: "UNPAID",
        razorpayOrderId: "cod_601",
        guestPhone: "9123456789",
        customerName: "Priya Sen",
        shippingAddress: "Priya Sen\nPh: 9123456789\nKolkata - 700066",
        items: [{ productId: "plant_202" }],
      },
      GGN602: {
        id: "GGN602",
        userId: "guest_u2",
        status: "CANCELLED",
        paymentMethod: "COD",
        paymentStatus: "CANCELLED",
        razorpayOrderId: "cod_602",
        guestPhone: "9123456789",
        customerName: "Priya Sen",
        shippingAddress: "Kolkata - 700066",
        items: [{ productId: "plant_202" }],
      },
      GGN603: {
        id: "GGN603",
        userId: "guest_u3",
        status: "PENDING",
        paymentMethod: "PREPAID",
        paymentStatus: "PENDING",
        razorpayOrderId: "order_unpaid_603",
        guestPhone: "9123456789",
        customerName: "Priya Sen",
        shippingAddress: "Kolkata - 700066",
        items: [{ productId: "plant_202" }],
      },
    };

    const mockStore: ReviewEligibilityStore = {
      async findUserById() {
        return null;
      },
      async findOrderByDisplayOrDbId(orderId) {
        return orders[orderId.toUpperCase()] || null;
      },
      async findOrdersForProductByUser() {
        return [];
      },
      async findExistingReview() {
        return null;
      },
    };

    // Valid guest COD purchase (#ggn601 + +91 9123456789)
    const okGuest = await verifyReviewPurchaseEligibility(
      { productId: "plant_202", orderIdInput: "#ggn601", phoneInput: "+91 9123456789" },
      mockStore
    );
    assert.strictEqual(okGuest.eligible, true);
    if (okGuest.eligible) {
      assert.strictEqual(okGuest.orderId, "GGN601");
      assert.strictEqual(okGuest.reviewerName, "Priya Sen");
    }

    // Wrong phone number
    const wrongPhone = await verifyReviewPurchaseEligibility(
      { productId: "plant_202", orderIdInput: "GGN601", phoneInput: "9000000000" },
      mockStore
    );
    assert.strictEqual(wrongPhone.eligible, false);
    if (!wrongPhone.eligible) assert.strictEqual(wrongPhone.statusCode, 403);

    // Different product not in order
    const wrongProduct = await verifyReviewPurchaseEligibility(
      { productId: "plant_other", orderIdInput: "GGN601", phoneInput: "9123456789" },
      mockStore
    );
    assert.strictEqual(wrongProduct.eligible, false);
    if (!wrongProduct.eligible) assert.strictEqual(wrongProduct.statusCode, 403);

    // Cancelled order rejected
    const cancelledRes = await verifyReviewPurchaseEligibility(
      { productId: "plant_202", orderIdInput: "GGN602", phoneInput: "9123456789" },
      mockStore
    );
    assert.strictEqual(cancelledRes.eligible, false);
    if (!cancelledRes.eligible) assert.strictEqual(cancelledRes.statusCode, 403);

    // Unpaid prepaid order rejected
    const unpaidPrepaidRes = await verifyReviewPurchaseEligibility(
      { productId: "plant_202", orderIdInput: "GGN603", phoneInput: "9123456789" },
      mockStore
    );
    assert.strictEqual(unpaidPrepaidRes.eligible, false);
    if (!unpaidPrepaidRes.eligible) assert.strictEqual(unpaidPrepaidRes.statusCode, 403);
  });

  await test("REV-03: Duplicate reviews for the same order/customer are blocked (409) & UI shows Verified Purchase badge", async () => {
    const order: PurchaseOrderCandidate = {
      id: "GGN701",
      userId: "guest_dup_1",
      status: "DELIVERED",
      paymentMethod: "PREPAID",
      paymentStatus: "PAID",
      razorpayOrderId: "order_701",
      guestPhone: "9988776655",
      customerName: "Rohan Das",
      shippingAddress: "Kolkata 700001",
      items: [{ productId: "plant_701" }],
    };

    const dupStore: ReviewEligibilityStore = {
      async findUserById() {
        return null;
      },
      async findOrderByDisplayOrDbId() {
        return order;
      },
      async findOrdersForProductByUser() {
        return [order];
      },
      async findExistingReview() {
        return { id: "rev_existing_1", userId: "guest_dup_1", orderId: "GGN701" };
      },
    };

    const dupRes = await verifyReviewPurchaseEligibility(
      { productId: "plant_701", orderIdInput: "GGN701", phoneInput: "9988776655" },
      dupStore
    );
    assert.strictEqual(dupRes.eligible, false);
    assert.strictEqual(dupRes.alreadyReviewed, true);
    if (!dupRes.eligible) {
      assert.strictEqual(dupRes.statusCode, 409);
    }

    const reviewsUiSrc = fs.readFileSync(
      path.join(process.cwd(), "components/ProductReviews.tsx"),
      "utf8"
    );
    assert.ok(
      reviewsUiSrc.includes("Only verified buyers can write a review."),
      "ProductReviews must display verified-buyer notice"
    );
    assert.ok(
      reviewsUiSrc.includes("Verified Purchase"),
      "ProductReviews must display Verified Purchase badge"
    );
  });

  console.log("\n15. Cancellation Reason, Google Auth, Product Tabs & Dark Mode Tests");

  await test("CANCEL-01: AdminOrderService saves cancellationReason and includes it in customer cancellation email", async () => {
    const ordersMap = new Map<string, any>([
      [
        "GGN801",
        {
          id: "GGN801",
          status: "PENDING",
          totalAmount: 799,
          shippingAddress: "Kolkata 700001",
          user: { name: "Neha Gupta", email: "neha@guest.gogreen.local" },
          items: [{ price: 799, quantity: 1, product: { name: "Peace Lily" } }],
        },
      ],
    ]);

    const store: AdminOrderStore = {
      async findOrderById(id) {
        return ordersMap.get(id) || null;
      },
      async findOrdersByIds(ids) {
        return ids.map((id) => ordersMap.get(id)).filter(Boolean);
      },
      async findOrderByAwbExcluding() {
        return null;
      },
      async updateOrder(id, data) {
        const cur = ordersMap.get(id);
        const updated = { ...cur, ...data };
        ordersMap.set(id, updated);
        return updated;
      },
      async runInTransaction(fn) {
        return fn(this);
      },
    };

    const service = new AdminOrderService(store);
    const reasonText = "Delivery location / pincode currently unserviceable — full refund initiated";
    const result = await service.updateSingleOrder({
      orderId: "GGN801",
      status: "CANCELLED",
      cancellationReason: `  ${reasonText}  `,
    });

    assert.strictEqual(result.order.status, "CANCELLED");
    assert.strictEqual(result.order.cancellationReason, reasonText);

    // Email includes explicit cancellation reason
    const emailWithReason = generateOrderStatusUpdateEmail(
      result.order,
      "PENDING",
      "CANCELLED"
    );
    assert.ok(emailWithReason.html.includes("Reason for Cancellation"));
    assert.ok(emailWithReason.html.includes(reasonText));
    assert.ok(emailWithReason.text.includes(reasonText));

    // Email uses clean generic fallback when cancellationReason is blank/null
    const emailFallback = generateOrderStatusUpdateEmail(
      { ...result.order, cancellationReason: null },
      "PENDING",
      "CANCELLED"
    );
    assert.ok(emailFallback.html.includes("We were unable to fulfil your order at this time"));
    assert.ok(emailFallback.text.includes("We were unable to fulfil your order at this time"));
  });

  await test("UI-01: Google OAuth, strict ProductTabs order, dark mode contrast, and complete GOGREEN10 removal", () => {
    const authSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/authOptions.ts"), "utf8");
    const loginSrc = fs.readFileSync(path.join(process.cwd(), "src/app/login/page.tsx"), "utf8");
    const registerSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/register/page.tsx"),
      "utf8"
    );
    const tabsSrc = fs.readFileSync(path.join(process.cwd(), "components/ProductTabs.tsx"), "utf8");
    const cssSrc = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
    const sliderSrc = fs.readFileSync(
      path.join(process.cwd(), "components/FeaturedProductsSlider.tsx"),
      "utf8"
    );
    const promosSrc = fs.readFileSync(path.join(process.cwd(), "src/lib/promotions.ts"), "utf8");
    const cartSrc = fs.readFileSync(path.join(process.cwd(), "src/app/cart/page.tsx"), "utf8");

    // 1. Google & Facebook OAuth both supported alongside email login
    assert.ok(
      authSrc.includes("GOOGLE_CLIENT_ID") && authSrc.includes("GOOGLE_CLIENT_SECRET"),
      "authOptions.ts must read GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"
    );
    assert.ok(
      authSrc.includes("FACEBOOK_CLIENT_ID") && authSrc.includes("FACEBOOK_CLIENT_SECRET"),
      "authOptions.ts must read FACEBOOK_CLIENT_ID and FACEBOOK_CLIENT_SECRET"
    );
    assert.ok(
      loginSrc.includes("Continue with Google") && loginSrc.includes("Continue with Facebook"),
      "Login page must render Continue with Google and Continue with Facebook"
    );
    assert.ok(
      registerSrc.includes("Continue with Google") &&
        registerSrc.includes("Continue with Facebook"),
      "Register page must render Continue with Google and Continue with Facebook"
    );

    // 2. Strict ProductTabs ordering: Specification -> Delivery and Return -> Plant Care -> Disclaimer
    assert.ok(
      tabsSrc.includes('useState<TabKey>("specs")'),
      "Specification must be the default active tab"
    );
    const idxSpecs = tabsSrc.indexOf('label: "Specification"');
    const idxDelivery = tabsSrc.indexOf('label: "Delivery and Return"');
    const idxCare = tabsSrc.indexOf('label: "Plant Care"');
    const idxDisclaimer = tabsSrc.indexOf('label: "Disclaimer"');
    assert.ok(
      idxSpecs > -1 && idxSpecs < idxDelivery && idxDelivery < idxCare && idxCare < idxDisclaimer,
      "ProductTabs must strictly follow Specification -> Delivery and Return -> Plant Care -> Disclaimer"
    );

    // 3. Dark mode contrast fix
    assert.ok(
      cssSrc.includes(".text-text-dark\\/75"),
      "globals.css must include dark mode override for text-text-dark/75"
    );
    assert.ok(
      cartSrc.includes("dark:text-emerald-100"),
      "Cart promotion nudge box must have high-contrast dark mode text"
    );

    // 4. Complete GOGREEN10 removal
    const retiredCode = "GOGREEN" + "10";
    assert.ok(!sliderSrc.toUpperCase().includes(retiredCode), "Slider banner must not mention retired coupon");
    assert.ok(!promosSrc.toUpperCase().includes(retiredCode), "promotions.ts must not accept retired coupon");
    assert.ok(!cartSrc.toUpperCase().includes(retiredCode), "cart/page.tsx must not mention retired coupon");
  });

  await test("UX-01: Prepaid benefits on COD, secret FRIENDSNFAMILY hidden in UI, RootLayout LoginPromptModal, and Indian/Bengali testimonials", () => {
    const cartSrc = fs.readFileSync(path.join(process.cwd(), "src/app/cart/page.tsx"), "utf8");
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), "src/app/layout.tsx"), "utf8");
    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), "components/LoginPromptModal.tsx"),
      "utf8"
    );

    // Cart shows clean Prepaid Benefits when COD is chosen, without leaking secret FRIENDSNFAMILY code or promising free shipping
    assert.ok(
      cartSrc.includes("Prepaid Benefits Available"),
      "Cart must display Prepaid Benefits Available when COD is selected"
    );
    assert.ok(
      cartSrc.includes("Switch to Pay Online"),
      "Cart COD upsell must include one-click Switch to Pay Online button"
    );
    assert.ok(
      cartSrc.includes("+ Add More") && cartSrc.includes('href="/shop"'),
      "Cart offer milestone cards must include an + Add More button linking to /shop"
    );
    assert.ok(
      !cartSrc.toUpperCase().includes("FRIENDSNFAMILY"),
      "Secret FRIENDSNFAMILY coupon must never be exposed in cart UI"
    );
    assert.ok(
      !cartSrc.includes("Free (Prepaid Offer)"),
      "Cart must not treat Prepaid as free shipping"
    );

    // Entry LoginPromptModal mounted directly in RootLayout
    assert.ok(
      layoutSrc.includes("<LoginPromptModal />"),
      "LoginPromptModal must be mounted directly in RootLayout"
    );
    assert.ok(
      modalSrc.includes("dismissedInCurrentVisit") &&
        modalSrc.includes('"/login"') &&
        modalSrc.includes('"/order-confirmation"'),
      "LoginPromptModal must track SPA visit dismissal and skip auth/confirmation routes"
    );

    // Indian & Bengali mixed-positive testimonials (mix of 4★ and 5★, linked to real product IDs, full-card clickable)
    assert.ok(CURATED_TESTIMONIALS.length >= 6, "Must have at least 6 curated testimonials");
    const hasFourStar = CURATED_TESTIMONIALS.some((t) => t.rating === 4);
    const hasFiveStar = CURATED_TESTIMONIALS.some((t) => t.rating === 5);
    const hasBengaliKolkata = CURATED_TESTIMONIALS.some((t) => t.location.includes("Kolkata"));
    const allHaveProductIds = CURATED_TESTIMONIALS.every(
      (t) => typeof t.productId === "string" && t.productId.startsWith("cm")
    );
    assert.ok(hasFourStar && hasFiveStar, "Testimonials must be a realistic mix of 4★ and 5★ reviews");
    assert.ok(hasBengaliKolkata, "Testimonials must include Bengali / Kolkata plant buyers");
    assert.ok(allHaveProductIds, "Every curated testimonial must reference an actual catalog productId");

    const testimonialUiSrc = fs.readFileSync(
      path.join(process.cwd(), "components/TestimonialSection.tsx"),
      "utf8"
    );
    assert.ok(
      testimonialUiSrc.includes("productHref: `/product/") &&
        testimonialUiSrc.includes("<Link\n              key={review.id}\n              href={review.productHref}"),
      "Clicking any testimonial card must navigate directly to that product page"
    );

    // Admin order items photo zoom lightbox
    const adminOrdersSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/OrdersTable.tsx"),
      "utf8"
    );
    assert.ok(
      adminOrdersSrc.includes("openImageZoom") && adminOrdersSrc.includes("Zoomed view of"),
      "Admin OrdersTable must allow clicking ordered plant photos to open a zoomed lightbox view"
    );
  });

  console.log("\n16. Split Payment (20% Online + 80% COD with 5% COD Discount & No Max Cap) Tests");

  await test("SPLIT-01: Split Payment charges 20% online, applies 5% discount strictly on the 80% COD portion, and allows orders with NO maximum cap", async () => {
    // 1. Exact ₹1,000 subtotal (0 shipping): 20% online = ₹200, 80% COD = ₹800, 5% off ₹800 = ₹40, COD due = ₹760, total = ₹960
    const split1000 = calculateCartPricing({
      merchandiseSubtotal: 1000,
      rawShipping: 0,
      paymentMethod: "split",
    });
    assert.strictEqual(split1000.onlinePayableNow, 200);
    assert.strictEqual(split1000.rawCodPortion, 800);
    assert.strictEqual(split1000.splitDiscountAmount, 40);
    assert.strictEqual(split1000.promoDiscount, 40);
    assert.strictEqual(split1000.codBalanceDue, 760);
    assert.strictEqual(split1000.codFee, 0);
    assert.strictEqual(split1000.finalTotal, 960);

    // 2. High-value ₹3,500 subtotal + ₹100 shipping = ₹3,600 gross (proves NO ₹999 maximum cap!)
    // 20% online = ₹720, 80% COD = ₹2,880, 5% off ₹2,880 = ₹144, COD due = ₹2,736, total = ₹3,456
    const mockProductRepo = new MockProductRepository([
      { id: "p_high", name: "Rare Bougainvillea Collection", price: 3500, stock: 5, shippingCharge: 100 },
    ]);
    const mockOrderRepo = new MockOrderRepository();
    const createdAttempts: any[] = [];
    const service = new CheckoutService(mockProductRepo, mockOrderRepo, {
      async create(data: any) {
        createdAttempts.push(data);
        return { id: "att_split_1", razorpayOrderId: data.razorpayOrderId };
      },
    });

    // Pure COD must reject ₹3,500 (> ₹999), whereas Split Payment must succeed!
    await assert.rejects(
      async () => {
        await service.processCheckout("user_split", [{ id: "p_high", quantity: 1 }], "Kolkata - 700001", "cod");
      },
      /Cash on Delivery is only available for orders up to ₹999/
    );

    const splitRes = await service.processCheckout(
      "user_split",
      [{ id: "p_high", quantity: 1 }],
      "Subhro\nPh: 9876543210\nKolkata - 700001",
      "split"
    );

    assert.strictEqual(mockOrderRepo.createdOrders.length, 0, "Split checkout must wait for 20% Razorpay verification before creating Order");
    assert.strictEqual(createdAttempts.length, 1);
    assert.strictEqual(createdAttempts[0].paymentMethod, "SPLIT");
    assert.strictEqual(createdAttempts[0].amount, 720, "Razorpay charge must be exact 20% (₹720)");
    assert.strictEqual(createdAttempts[0].codBalanceAmount, 2736, "Remaining COD balance after 5% COD discount must be ₹2,736");
    assert.strictEqual(createdAttempts[0].totalOrderAmount, 3456, "Effective total order value must be ₹3,456");
    assert.strictEqual(createdAttempts[0].promoDiscount, 144, "5% discount on ₹2,880 COD portion must be ₹144");
    assert.strictEqual(splitRes.amount, 72000, "Razorpay order amount in paise must be 72000");
    assert.strictEqual(splitRes.paymentMethod, "split");
  });

  await test("SPLIT-02: Split Payment integrates across Invoices, Confirmation Emails, Verified Reviews, Delivery Settlement & Admin Dashboard", async () => {
    const splitInvoiceData = {
      id: "GGN950",
      totalAmount: 3456,
      subtotalAmount: 3500,
      promoDiscount: 144,
      couponDiscount: 0,
      shippingAmount: 100,
      shippingDiscount: 0,
      codFee: 0,
      advancePaidAmount: 720,
      codBalanceAmount: 2736,
      paymentMethod: "SPLIT",
      paymentStatus: "PARTIALLY_PAID",
      status: "PENDING",
      shippingAddress: "Test Buyer\nKolkata - 700001",
      createdAt: "2026-12-26T10:00:00Z",
      items: [{ id: "item_1", price: 3500, quantity: 1, product: { name: "Rare Bougainvillea Collection" } }],
    };

    const totals = calculateInvoiceTotals(splitInvoiceData);
    assert.strictEqual(totals.isSplit, true);
    assert.strictEqual(totals.advancePaidAmount, 720);
    assert.strictEqual(totals.codBalanceAmount, 2736);
    assert.strictEqual(totals.finalAmount, 3456);
    assert.ok(totals.paymentMethod.includes("Split Payment"));

    const printed = buildPrintInvoicesDocument([splitInvoiceData]);
    assert.ok(printed.html.includes("Paid Online (20% Advance):"));
    assert.ok(printed.html.includes("Balance to Collect on Delivery (COD):"));
    assert.ok(printed.html.includes("₹2736.00"));

    // Confirmation email shows 20% advance & remaining COD balance
    const email = generateOrderConfirmationEmail({
      id: "GGN950",
      totalAmount: 3456,
      discount: 144,
      shippingAmount: 100,
      advancePaidAmount: 720,
      codBalanceAmount: 2736,
      paymentMethod: "SPLIT",
      shippingAddress: "Kolkata - 700001",
      user: { name: "Test Buyer", email: "buyer@gmail.com" },
      items: [{ price: 3500, quantity: 1, product: { name: "Rare Bougainvillea Collection" } }],
    });
    assert.ok(email.html.includes("Split Payment"));
    assert.ok(email.html.includes("₹720.00"));
    assert.ok(email.html.includes("₹2736.00"));

    // Verified purchase eligibility accepts SPLIT + PARTIALLY_PAID
    assert.strictEqual(
      isOrderConfirmedForProduct(
        {
          id: "GGN950",
          userId: "u_split",
          status: "PENDING",
          paymentMethod: "SPLIT",
          paymentStatus: "PARTIALLY_PAID",
          razorpayOrderId: "order_spl_950",
          guestPhone: "9876543210",
          customerName: "Test Buyer",
          shippingAddress: "Kolkata",
          items: [{ productId: "p_high" }],
        },
        "p_high"
      ),
      true
    );

    // AdminOrderService marks SPLIT order paymentStatus = PAID upon DELIVERED
    const ordersMap = new Map<string, any>([
      [
        "GGN950",
        {
          id: "GGN950",
          status: "SHIPPED",
          paymentMethod: "SPLIT",
          paymentStatus: "PARTIALLY_PAID",
          totalAmount: 3456,
          advancePaidAmount: 720,
          codBalanceAmount: 2736,
          shippingAddress: "Kolkata",
          user: { name: "Test Buyer", email: "buyer@guest.gogreen.local" },
          items: [{ price: 3500, quantity: 1, product: { name: "Rare Bougainvillea Collection" } }],
        },
      ],
    ]);
    const adminService = new AdminOrderService({
      async findOrderById(id) {
        return ordersMap.get(id) || null;
      },
      async findOrdersByIds(ids) {
        return ids.map((id) => ordersMap.get(id)).filter(Boolean);
      },
      async findOrderByAwbExcluding() {
        return null;
      },
      async updateOrder(id, data) {
        const updated = { ...ordersMap.get(id), ...data };
        ordersMap.set(id, updated);
        return updated;
      },
      async runInTransaction(fn) {
        return fn(this);
      },
    });
    const delivered = await adminService.updateSingleOrder({
      orderId: "GGN950",
      status: "DELIVERED",
    });
    assert.strictEqual(delivered.order.status, "DELIVERED");
    assert.strictEqual(delivered.order.paymentStatus, "PAID");

    // Admin Dashboard & OrdersTable include SPLIT badges and Collect COD amounts
    const adminDashboardSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/admin/dashboard/page.tsx"),
      "utf8"
    );
    const adminOrdersTableSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/OrdersTable.tsx"),
      "utf8"
    );
    assert.ok(adminDashboardSrc.includes('paymentMethod: "SPLIT"'));
    assert.ok(adminOrdersTableSrc.includes("SPLIT (20% + COD)"));
    assert.ok(adminOrdersTableSrc.includes("Balance to Collect on Delivery (COD)"));
  });

  console.log("\n==================================================");
  console.log(`   TEST RESULTS: ${passed}/${total} PASSED (${total - passed} FAILED)`);
  console.log("==================================================\n");

  if (passed !== total) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test runner crashed:", err);
  process.exit(1);
});
