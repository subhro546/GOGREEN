export interface PromotionalAnnouncement {
  id: string;
  icon: string;
  text: string;
}

export const PROMOTIONAL_ANNOUNCEMENTS: readonly PromotionalAnnouncement[] = [
  {
    id: "prepaid-savings",
    icon: "•",
    text: "Zero COD handling fee when you pay online via UPI or Cards.",
  },
  {
    id: "free-plant",
    icon: "•",
    text: "Get ONE FREE PLANT on Prepaid orders above ₹999.",
  },
  {
    id: "discount-15",
    icon: "•",
    text: "GET 15% OFF on Prepaid orders above ₹1,500.",
  },
] as const;
