export interface PromotionalAnnouncement {
  id: string;
  icon: string;
  text: string;
}

export const PROMOTIONAL_ANNOUNCEMENTS: readonly PromotionalAnnouncement[] = [
  {
    id: "free-delivery",
    icon: "🚚",
    text: "FREE DELIVERY on orders above ₹399.",
  },
  {
    id: "free-plant",
    icon: "🪴",
    text: "Get ONE FREE PLANT on orders above ₹999.",
  },
  {
    id: "discount-15",
    icon: "🌿",
    text: "GET 15% OFF on orders above ₹1,500.",
  },
] as const;
