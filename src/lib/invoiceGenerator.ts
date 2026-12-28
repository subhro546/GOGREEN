import { formatDisplayOrderId } from "./orderWorkflow";

export interface InvoiceOrderItem {
  id: string;
  price: number;
  quantity: number;
  isFreeGift?: boolean;
  product?: {
    name?: string | null;
  } | null;
}

export interface InvoiceOrderData {
  id: string;
  totalAmount: number;
  discount?: number | null;
  subtotalAmount?: number | null;
  promoDiscount?: number | null;
  couponDiscount?: number | null;
  couponCode?: string | null;
  shippingAmount?: number | null;
  shippingDiscount?: number | null;
  codFee?: number | null;
  advancePaidAmount?: number | null;
  codBalanceAmount?: number | null;
  freePlantName?: string | null;
  paymentMethod?: string | null;
  paymentStatus?: string | null;
  status: string;
  shippingAddress: string;
  razorpayOrderId?: string | null;
  shippingProvider?: string | null;
  awbNumber?: string | null;
  createdAt: string | Date;
  user?: {
    name?: string | null;
    email?: string | null;
  } | null;
  items: InvoiceOrderItem[];
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  promoDiscount: number;
  couponDiscount: number;
  couponCode: string | null;
  shippingCharges: number;
  shippingDiscount: number;
  codFee: number;
  taxAmount: number;
  finalAmount: number;
  advancePaidAmount: number;
  codBalanceAmount: number;
  isCod: boolean;
  isSplit: boolean;
  paymentMethod: string;
  paymentStatus: string;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function escapeInvoiceHtml(str: string): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function formatInvoiceDate(dateInput: Date | string): string {
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return "N/A";
  const day = date.getDate();
  const month = date.toLocaleString("en-US", { month: "short" }).toUpperCase();
  const year = date.getFullYear();
  return `${day} ${month}, ${year}`;
}

/**
 * Validates that an order has sufficient valid data to generate an accurate tax invoice.
 */
export function validateOrderForInvoice(order: InvoiceOrderData): {
  valid: boolean;
  reason?: string;
} {
  if (!order || !order.id) {
    return { valid: false, reason: "Missing order identifier" };
  }

  if (!Array.isArray(order.items) || order.items.length === 0) {
    return { valid: false, reason: "Order has no line items to invoice" };
  }

  if (typeof order.totalAmount !== "number" || Number.isNaN(order.totalAmount) || order.totalAmount < 0) {
    return { valid: false, reason: "Order has an invalid total amount" };
  }

  for (const item of order.items) {
    if (!item || typeof item.price !== "number" || Number.isNaN(item.price) || item.price < 0) {
      return { valid: false, reason: "Order contains an item with an invalid price" };
    }
    if (typeof item.quantity !== "number" || !Number.isInteger(item.quantity) || item.quantity <= 0) {
      return { valid: false, reason: "Order contains an item with an invalid quantity" };
    }
  }

  return { valid: true };
}

/**
 * Computes invoice breakdown using the exact checkout pricing logic without duplicating charges.
 */
export function calculateInvoiceTotals(order: InvoiceOrderData): InvoiceTotals {
  const methodUpper = (order.paymentMethod || "").toUpperCase();
  const isSplit = methodUpper === "SPLIT";
  const isCod =
    !isSplit &&
    (methodUpper === "COD" || Boolean(order.razorpayOrderId?.startsWith("cod_")));

  const computedSubtotal = round2(
    order.items
      .filter((item) => !item.isFreeGift)
      .reduce((sum, item) => sum + item.price * item.quantity, 0)
  );
  const subtotal =
    typeof order.subtotalAmount === "number" && order.subtotalAmount > 0
      ? round2(order.subtotalAmount)
      : computedSubtotal;

  const promoDiscount = round2(Math.max(0, order.promoDiscount || 0));
  const couponDiscount = round2(Math.max(0, order.couponDiscount || 0));
  const explicitDiscount = promoDiscount + couponDiscount;
  const discount =
    explicitDiscount > 0 ? round2(explicitDiscount) : round2(Math.max(0, order.discount || 0));

  const codFee =
    typeof order.codFee === "number" && order.codFee >= 0
      ? round2(order.codFee)
      : isCod
      ? 49
      : 0;
  const finalAmount = round2(order.totalAmount);

  const shippingDiscount = round2(Math.max(0, order.shippingDiscount || 0));
  const shippingCharges =
    typeof order.shippingAmount === "number" && order.shippingAmount >= 0
      ? round2(order.shippingAmount)
      : (() => {
          const rawShipping = finalAmount + discount - subtotal - codFee + shippingDiscount;
          return rawShipping > 0.009 ? round2(rawShipping) : 0;
        })();

  const taxAmount = 0;

  const statusUpper = (order.status || "PENDING").trim().toUpperCase();
  const paymentMethod = isSplit
    ? "Split Payment (20% Online + COD)"
    : isCod
    ? "Cash on Delivery (COD)"
    : "Prepaid Online (Razorpay)";

  const advancePaidAmount = isSplit
    ? round2(Math.max(0, order.advancePaidAmount || 0))
    : isCod
    ? 0
    : finalAmount;
  const codBalanceAmount = isSplit
    ? round2(Math.max(0, order.codBalanceAmount ?? Math.max(0, finalAmount - advancePaidAmount)))
    : isCod
    ? finalAmount
    : 0;

  let paymentStatus = "Pending";
  if (order.paymentStatus) {
    const ps = order.paymentStatus.trim().toUpperCase();
    if (ps === "PAID") {
      paymentStatus = isSplit
        ? "Paid (20% Online + COD Collected)"
        : isCod
        ? "Paid (Collected on Delivery)"
        : "Paid";
    } else if (ps === "PARTIALLY_PAID") {
      paymentStatus = `20% Paid Online (₹${advancePaidAmount.toFixed(2)}) • Balance COD: ₹${codBalanceAmount.toFixed(2)}`;
    } else if (ps === "UNPAID" || ps === "PENDING") {
      paymentStatus = isCod ? "Pending (Pay on Delivery)" : "Pending Verification";
    } else if (ps === "CANCELLED") {
      paymentStatus = isCod ? "Cancelled" : "Cancelled / Refund Initiated";
    } else {
      paymentStatus = order.paymentStatus;
    }
  } else if (statusUpper === "CANCELLED") {
    paymentStatus = isCod ? "Cancelled" : "Cancelled / Refund Initiated";
  } else if (isSplit) {
    paymentStatus =
      statusUpper === "DELIVERED"
        ? "Paid (20% Online + COD Collected)"
        : `20% Paid Online (₹${advancePaidAmount.toFixed(2)}) • Balance COD: ₹${codBalanceAmount.toFixed(2)}`;
  } else if (isCod) {
    paymentStatus = statusUpper === "DELIVERED" ? "Paid (Collected on Delivery)" : "Pending (Pay on Delivery)";
  } else {
    paymentStatus = statusUpper === "PENDING" ? "Pending Verification" : "Paid";
  }

  return {
    subtotal,
    discount,
    promoDiscount,
    couponDiscount,
    couponCode: order.couponCode || null,
    shippingCharges,
    shippingDiscount,
    codFee,
    taxAmount,
    finalAmount,
    advancePaidAmount,
    codBalanceAmount,
    isCod,
    isSplit,
    paymentMethod,
    paymentStatus,
  };
}

/**
 * Renders the HTML fragment for a single A4 invoice page.
 */
export function renderInvoicePageHtml(order: InvoiceOrderData, origin = ""): string {
  const orderIdShort = formatDisplayOrderId(order.id);
  const invoiceNumber = `GG-${orderIdShort}-INV`;
  const invoiceDate = formatInvoiceDate(order.createdAt);
  const totals = calculateInvoiceTotals(order);

  const addressLines = order.shippingAddress
    ? order.shippingAddress
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
    : [];
  const customerName = addressLines[0] || order.user?.name || "Valued Customer";
  const addressBody = addressLines.slice(1).join("\n") || "Address on file";
  const logoSrc = origin ? `${origin}/logo.png` : "/logo.png";

  const itemsHtml = order.items
    .map((item) => {
      const productName = escapeInvoiceHtml(item.product?.name || "Plant Item");
      const lineTotal = item.isFreeGift ? "0.00" : round2(item.price * item.quantity).toFixed(2);
      const giftTag = item.isFreeGift
        ? ` <span style="font-size: 9px; font-weight: bold; color: #166534; background: #dcfce7; padding: 1px 5px; border-radius: 4px; border: 1px solid #86efac;">FREE GIFT</span>`
        : "";
      return `
      <tr>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: left; vertical-align: top;">
          <strong>${productName}</strong>${giftTag}<br>
          <span style="font-size: 10px; color: #666; font-weight: bold; margin-top: 4px; display: block; font-family: monospace;">HSN: 06029090</span>
          <span style="font-size: 10px; color: #666; font-weight: bold; display: block; font-family: monospace;">SAC: 06029090</span>
        </td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: right; vertical-align: top;">₹${item.isFreeGift ? "0.00" : item.price.toFixed(2)}</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: center; vertical-align: top;">${item.quantity}</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: right; vertical-align: top;">₹${lineTotal}</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: center; vertical-align: top;">IGST</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: center; vertical-align: top;">0%</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: right; vertical-align: top;">₹0.00</td>
        <td style="padding: 9px 10px; border: 1px solid #ccc; text-align: right; vertical-align: top; font-weight: bold;">₹${lineTotal}</td>
      </tr>`;
    })
    .join("");

  return `
    <section class="invoice-page">
      <div class="invoice-container">
        <div class="title-header">Tax Invoice</div>

        <table class="header-table">
          <tr>
            <td>
              <div class="logo-text">
                <img src="${escapeInvoiceHtml(logoSrc)}" alt="GoGreen Logo" class="brand-logo" onerror="this.style.display='none'" />
                <span>GoGreen Nursery</span>
              </div>
              <div class="brand-subtext">Premium Plants &amp; Gardening Store • Kolkata</div>
            </td>
            <td style="text-align: right;">
              <div class="invoice-details">
                <table>
                  <tr>
                    <td class="label">Invoice Number:</td>
                    <td>${escapeInvoiceHtml(invoiceNumber)}</td>
                  </tr>
                  <tr>
                    <td class="label">Order ID:</td>
                    <td>#${escapeInvoiceHtml(orderIdShort)}</td>
                  </tr>
                  <tr>
                    <td class="label">Invoice Date:</td>
                    <td>${escapeInvoiceHtml(invoiceDate)}</td>
                  </tr>
                  <tr>
                    <td class="label">Payment Method:</td>
                    <td>${escapeInvoiceHtml(totals.paymentMethod)}</td>
                  </tr>
                  <tr>
                    <td class="label">Payment Status:</td>
                    <td><strong>${escapeInvoiceHtml(totals.paymentStatus)}</strong></td>
                  </tr>
                  ${
                    order.shippingProvider && order.awbNumber
                      ? `
                  <tr>
                    <td class="label">Courier / AWB:</td>
                    <td>${escapeInvoiceHtml(order.shippingProvider)} (${escapeInvoiceHtml(order.awbNumber)})</td>
                  </tr>`
                      : ""
                  }
                </table>
              </div>
            </td>
          </tr>
        </table>

        <table class="address-section">
          <tr>
            <td class="address-col" style="border-right: 1px solid #eee;">
              <div class="address-title">Sold By</div>
              <div class="address-body"><strong>Shankar kumar Das</strong>
3 kalinagar link road
Kolkata - 700066
West Bengal | IN
<strong>GSTIN: 19AFBPD8393K1Z1</strong></div>
            </td>
            <td class="address-col" style="border-right: 1px solid #eee;">
              <div class="address-title">Billing Address</div>
              <div class="address-body"><strong>${escapeInvoiceHtml(customerName)}</strong>
${escapeInvoiceHtml(addressBody)}</div>
            </td>
            <td class="address-col">
              <div class="address-title">Shipping Address</div>
              <div class="address-body"><strong>${escapeInvoiceHtml(customerName)}</strong>
${escapeInvoiceHtml(addressBody)}</div>
            </td>
          </tr>
        </table>

        <table class="items-table">
          <thead>
            <tr>
              <th rowspan="2" style="text-align: left; vertical-align: middle;">Product</th>
              <th rowspan="2" style="text-align: right; vertical-align: middle; width: 80px;">Unit Price</th>
              <th rowspan="2" style="text-align: center; vertical-align: middle; width: 42px;">Qty</th>
              <th rowspan="2" style="text-align: right; vertical-align: middle; width: 95px;">Taxable Amount</th>
              <th colspan="3" style="text-align: center; border-bottom: 1px solid #ccc; padding: 5px;">Tax</th>
              <th rowspan="2" style="text-align: right; vertical-align: middle; width: 95px;">Total</th>
            </tr>
            <tr>
              <th style="width: 50px; font-size: 11px; padding: 5px;">Name</th>
              <th style="width: 45px; font-size: 11px; padding: 5px;">Rate</th>
              <th style="width: 60px; font-size: 11px; padding: 5px;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>

        <div class="summary-container">
          <table class="summary-table">
            <tr>
              <td class="label">Sub Total:</td>
              <td class="value">₹${totals.subtotal.toFixed(2)}</td>
            </tr>
            ${
              totals.promoDiscount > 0
                ? `
            <tr>
              <td class="label">Promotional Discount (15%):</td>
              <td class="value">- ₹${totals.promoDiscount.toFixed(2)}</td>
            </tr>`
                : ""
            }
            ${
              totals.couponDiscount > 0
                ? `
            <tr>
              <td class="label">Coupon Discount${totals.couponCode ? ` (${escapeInvoiceHtml(totals.couponCode)})` : ""}:</td>
              <td class="value">- ₹${totals.couponDiscount.toFixed(2)}</td>
            </tr>`
                : totals.promoDiscount === 0 && totals.discount > 0
                ? `
            <tr>
              <td class="label">Discount:</td>
              <td class="value">- ₹${totals.discount.toFixed(2)}</td>
            </tr>`
                : ""
            }
            ${
              totals.shippingCharges > 0
                ? `
            <tr>
              <td class="label">Shipping Charges:</td>
              <td class="value">₹${totals.shippingCharges.toFixed(2)}</td>
            </tr>`
                : ""
            }
            ${
              totals.shippingDiscount > 0
                ? `
            <tr>
              <td class="label">Shipping Discount (Free Delivery):</td>
              <td class="value">- ₹${totals.shippingDiscount.toFixed(2)}</td>
            </tr>`
                : ""
            }
            ${
              totals.codFee > 0
                ? `
            <tr>
              <td class="label">Cash on Delivery Fee:</td>
              <td class="value">₹${totals.codFee.toFixed(2)}</td>
            </tr>`
                : ""
            }
            <tr>
              <td class="label">Applicable Taxes (IGST):</td>
              <td class="value">₹${totals.taxAmount.toFixed(2)}</td>
            </tr>
            <tr class="total-row">
              <td class="label">${
                totals.isSplit
                  ? "Total Order Value:"
                  : totals.isCod && order.status.toUpperCase() !== "DELIVERED"
                  ? "Amount Payable:"
                  : "Final Amount Paid:"
              }</td>
              <td class="value">₹${totals.finalAmount.toFixed(2)}</td>
            </tr>
            ${
              totals.isSplit
                ? `
            <tr>
              <td class="label" style="color: #065f46; font-weight: bold;">Paid Online (20% Advance):</td>
              <td class="value" style="color: #065f46; font-weight: bold;">₹${totals.advancePaidAmount.toFixed(2)}</td>
            </tr>
            <tr>
              <td class="label" style="color: #7c2d12; font-weight: bold;">${
                order.status.toUpperCase() === "DELIVERED"
                  ? "Collected on Delivery (COD):"
                  : "Balance to Collect on Delivery (COD):"
              }</td>
              <td class="value" style="color: #7c2d12; font-weight: bold;">₹${totals.codBalanceAmount.toFixed(2)}</td>
            </tr>`
                : ""
            }
          </table>
          <div style="clear: both;"></div>
        </div>
      </div>
    </section>
  `;
}

/**
 * Generates a print-ready A4 HTML document containing one or more invoices,
 * each starting on its own page.
 */
export function buildPrintInvoicesDocument(
  orders: InvoiceOrderData[],
  origin = ""
): { html: string; title: string } {
  const isSingle = orders.length === 1;
  const title = isSingle
    ? `Tax_Invoice_Order_${formatDisplayOrderId(orders[0].id)}`
    : `GoGreen_Bulk_Invoices_${orders.length}_Orders`;

  const pagesHtml = orders.map((order) => renderInvoicePageHtml(order, origin)).join("\n");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeInvoiceHtml(title)}</title>
    <style>
      * {
        box-sizing: border-box;
      }
      body {
        font-family: Arial, sans-serif;
        color: #000;
        margin: 0;
        padding: 0;
        font-size: 12px;
        line-height: 1.4;
        background: #fff;
      }
      .invoice-page {
        padding: 32px 36px;
        page-break-after: always;
        break-after: page;
      }
      .invoice-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .invoice-container {
        max-width: 780px;
        margin: 0 auto;
        background: #fff;
      }
      .title-header {
        text-align: center;
        font-size: 22px;
        font-weight: bold;
        border-bottom: 2px solid #000;
        padding-bottom: 8px;
        margin-bottom: 20px;
        letter-spacing: 0.5px;
      }
      .header-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 20px;
      }
      .header-table td {
        vertical-align: top;
        border: none;
        padding: 0;
      }
      .logo-text {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 24px;
        font-weight: bold;
        color: #1b4332;
        font-family: Georgia, serif;
      }
      .brand-logo {
        width: 34px;
        height: 34px;
        object-fit: contain;
      }
      .brand-subtext {
        font-size: 11px;
        color: #555;
        margin-top: 4px;
      }
      .invoice-details {
        text-align: right;
        font-size: 12px;
      }
      .invoice-details table {
        float: right;
        border-collapse: collapse;
      }
      .invoice-details td {
        padding: 2px 0;
        text-align: right;
      }
      .invoice-details td.label {
        font-weight: bold;
        padding-right: 10px;
        color: #333;
      }
      .address-section {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 22px;
        border-top: 1px solid #ccc;
        border-bottom: 1px solid #ccc;
      }
      .address-col {
        width: 33.33%;
        padding: 12px 10px;
        vertical-align: top;
      }
      .address-title {
        font-weight: bold;
        font-size: 11px;
        color: #444;
        text-transform: uppercase;
        margin-bottom: 6px;
        letter-spacing: 0.5px;
      }
      .address-body {
        font-size: 12px;
        line-height: 1.4;
        white-space: pre-wrap;
      }
      .items-table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 18px;
      }
      .items-table th {
        background: #fafafa;
        font-weight: bold;
        text-align: center;
        border: 1px solid #ccc;
        padding: 8px;
        font-size: 11.5px;
      }
      .items-table td {
        border: 1px solid #ccc;
        padding: 9px;
        font-size: 12px;
      }
      .summary-container {
        width: 100%;
        margin-top: 12px;
      }
      .summary-table {
        width: 330px;
        float: right;
        border-collapse: collapse;
        margin-bottom: 20px;
      }
      .summary-table td {
        padding: 7px 12px;
        border: 1px solid #ccc;
        font-size: 12px;
      }
      .summary-table td.label {
        text-align: right;
        font-weight: 500;
      }
      .summary-table td.value {
        text-align: right;
        font-weight: bold;
        width: 115px;
      }
      .summary-table tr.total-row td {
        background: #fafafa;
        font-size: 13.5px;
        font-weight: bold;
      }
      @media print {
        body {
          padding: 0;
        }
        .invoice-page {
          padding: 0;
        }
        .invoice-container {
          max-width: 100%;
        }
        @page {
          size: A4;
          margin: 14mm;
        }
      }
    </style>
  </head>
  <body>
    ${pagesHtml}
    <script>
      (function() {
        var printed = false;
        function triggerPrint() {
          if (printed) return;
          printed = true;
          window.focus();
          window.print();
        }
        window.onload = function() {
          setTimeout(triggerPrint, 250);
        };
        setTimeout(triggerPrint, 1200);
      })();
    </script>
  </body>
</html>`;

  return { html, title };
}
