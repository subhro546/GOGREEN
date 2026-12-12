export const META_PIXEL_ID = "1619362746884537";

type FbqFn = {
  (command: "init", pixelId: string): void;
  (
    command: "track",
    eventName: string,
    params?: Record<string, unknown>,
    options?: { eventID?: string }
  ): void;
};

declare global {
  interface Window {
    fbq?: FbqFn;
  }
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function trackMetaEvent(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string }
): void {
  if (typeof window === "undefined" || typeof window.fbq !== "function") {
    return;
  }
  try {
    if (options) {
      window.fbq("track", eventName, params || {}, options);
    } else if (params) {
      window.fbq("track", eventName, params);
    } else {
      window.fbq("track", eventName);
    }
  } catch {
    // Non-fatal: analytics must never disrupt storefront UX
  }
}

export function trackPageView(): void {
  trackMetaEvent("PageView");
}

export function trackViewContent(product: {
  id: string;
  name: string;
  category: string;
  price: number;
}): void {
  trackMetaEvent("ViewContent", {
    content_ids: [product.id],
    content_name: product.name,
    content_category: product.category,
    content_type: "product",
    contents: [{ id: product.id, quantity: 1, item_price: round2(product.price) }],
    value: round2(product.price),
    currency: "INR",
  });
}

export function trackAddToCart(item: {
  id: string;
  name: string;
  category: string;
  price: number;
  quantity: number;
}): void {
  const qty = Math.max(1, item.quantity);
  trackMetaEvent("AddToCart", {
    content_ids: [item.id],
    content_name: item.name,
    content_category: item.category,
    content_type: "product",
    contents: [{ id: item.id, quantity: qty, item_price: round2(item.price) }],
    num_items: qty,
    value: round2(item.price * qty),
    currency: "INR",
  });
}

export interface PixelCheckoutItem {
  id: string;
  price: number;
  quantity: number;
}

export function trackInitiateCheckout(params: {
  items: PixelCheckoutItem[];
  totalValue: number;
}): void {
  const numItems = params.items.reduce((sum, item) => sum + item.quantity, 0);
  trackMetaEvent("InitiateCheckout", {
    content_ids: params.items.map((item) => item.id),
    content_type: "product",
    contents: params.items.map((item) => ({
      id: item.id,
      quantity: item.quantity,
      item_price: round2(item.price),
    })),
    num_items: numItems,
    value: round2(params.totalValue),
    currency: "INR",
  });
}

export function trackPurchase(params: {
  orderId?: string;
  items: PixelCheckoutItem[];
  totalValue: number;
}): void {
  const numItems = params.items.reduce((sum, item) => sum + item.quantity, 0);
  trackMetaEvent(
    "Purchase",
    {
      content_ids: params.items.map((item) => item.id),
      content_type: "product",
      contents: params.items.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        item_price: round2(item.price),
      })),
      num_items: numItems,
      value: round2(params.totalValue),
      currency: "INR",
    },
    params.orderId ? { eventID: params.orderId } : undefined
  );
}
