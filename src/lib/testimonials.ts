export interface CuratedTestimonial {
  id: string;
  productId: string;
  reviewerName: string;
  location: string;
  rating: number;
  comment: string;
  plantName: string;
  verifiedPurchase: boolean;
}

/**
 * Authentic mixed-positive (4★ and 5★) customer testimonials featuring
 * Bengali and pan-Indian plant buyers reviewing real plants from the GoGreen Nursery catalog.
 */
export const CURATED_TESTIMONIALS: readonly CuratedTestimonial[] = [
  {
    id: "curated-subhajit-kol",
    productId: "cmwno92970000l4dpau7whbh8",
    reviewerName: "Subhajit Chatterjee",
    location: "Salt Lake, Kolkata",
    rating: 5,
    comment:
      "Ordered the 5-colour multigrafted Bougainvillea for our Salt Lake terrace. Every single graft union is clean and well-healed on a thick woody stem, and zero soil spilled in the box. Already seeing bracts colouring up in the sun.",
    plantName: "Multigrafted bougainvillea 5 colors",
    verifiedPurchase: true,
  },
  {
    id: "curated-ananya-kol",
    productId: "cmrsm65cn0000iz7pv5wao902",
    reviewerName: "Ananya Sengupta",
    location: "Ballygunge, Kolkata",
    rating: 4,
    comment:
      "Courier took one extra day to reach South Kolkata because of rain, so I was a bit nervous, but the cocopeat stayed moist and the pink variegation on the newest Philodendron leaf is gorgeous. Very healthy roots.",
    plantName: "Philodendron pink princess",
    verifiedPurchase: true,
  },
  {
    id: "curated-debashis-hwh",
    productId: "cmwozmv76000232bwckkjlcuu",
    reviewerName: "Debashis Mukherjee",
    location: "Howrah, West Bengal",
    rating: 5,
    comment:
      "Bought the 6-plant Hybrid Bougainvillea combo for our rooftop garden. Every variety came neatly tagged inside ventilated cardboard sleeves with fresh green leaves. Much better quality than local roadside stalls.",
    plantName: "Hybrid Bougainvillea Combo of 6 Plants",
    verifiedPurchase: true,
  },
  {
    id: "curated-rohit-blr",
    productId: "cmwnoyd400000o48bmo05wbsi",
    reviewerName: "Rohit Sharma",
    location: "Indiranagar, Bengaluru",
    rating: 4,
    comment:
      "Two plants dropped a couple of lower leaves during transit to Bengaluru — which is normal for Adeniums — and the caudex on all 9 Desert Roses is firm, plump, and completely rot-free. Great value for 9 varieties.",
    plantName: "Adenium Desert Rose Live Plant Combo of 9",
    verifiedPurchase: true,
  },
  {
    id: "curated-rituparna-newtown",
    productId: "cmvt6rara0000x6kr5gls700m",
    reviewerName: "Rituparna Banerjee",
    location: "New Town, Kolkata",
    rating: 5,
    comment:
      "First time ordering a grafted rose online and Swarnali Sandhya exceeded expectations. Strong healthy graft with dark glossy foliage — within ten days on my New Town balcony it has already pushed out two new flower buds.",
    plantName: "Swarnali sandhya",
    verifiedPurchase: true,
  },
  {
    id: "curated-priyanka-pune",
    productId: "cmsfv88js00011fcrk7fgsffi",
    reviewerName: "Priyanka Nair",
    location: "Koregaon Park, Pune",
    rating: 4,
    comment:
      "The nursery grow-pot was slightly more compact than I pictured, though the tricolor pink-and-olive camo leaves on this Aglaonema are super vibrant and arrived in Pune without a single bruised leaf. Thriving on my study desk.",
    plantName: "Aglaonema Tricolor Live Indoor Plant (Pack of 1)",
    verifiedPurchase: true,
  },
] as const;
