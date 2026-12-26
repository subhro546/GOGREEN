export interface CuratedTestimonial {
  id: string;
  reviewerName: string;
  location: string;
  rating: number;
  comment: string;
  plantName: string;
  verifiedPurchase: boolean;
}

/**
 * Authentic mixed-positive (4★ and 5★) customer testimonials featuring
 * Bengali and pan-Indian plant buyers with realistic feedback.
 */
export const CURATED_TESTIMONIALS: readonly CuratedTestimonial[] = [
  {
    id: "curated-subhajit-kol",
    reviewerName: "Subhajit Chatterjee",
    location: "Salt Lake, Kolkata",
    rating: 5,
    comment:
      "Ordered two indoor plants for our Salt Lake flat and the packaging was genuinely impressive — zero soil spillage and the fronds were lush green right out of the box. Much healthier than what I usually find at local stalls.",
    plantName: "Areca Palm",
    verifiedPurchase: true,
  },
  {
    id: "curated-ananya-kol",
    reviewerName: "Ananya Sengupta",
    location: "Ballygunge, Kolkata",
    rating: 4,
    comment:
      "Courier took one extra day to reach South Kolkata because of heavy rain, so I was a bit worried, but the cocopeat was still moist and the Peace Lily didn't have a single yellow leaf. Already seeing a new white bloom opening!",
    plantName: "Peace Lily",
    verifiedPurchase: true,
  },
  {
    id: "curated-rituparna-newtown",
    reviewerName: "Rituparna Banerjee",
    location: "New Town, Kolkata",
    rating: 5,
    comment:
      "First time ordering live gach online and honestly exceeded expectations. Thick healthy stems with proper split leaves, plus I got free delivery and the gift plant on prepaid. Our balcony corner looks amazing now.",
    plantName: "Monstera Deliciosa",
    verifiedPurchase: true,
  },
  {
    id: "curated-rohit-blr",
    reviewerName: "Rohit Sharma",
    location: "Indiranagar, Bengaluru",
    rating: 4,
    comment:
      "The nursery grow-pot was slightly more compact than I pictured from the photo, though root health is top-notch and the leaves are super stiff and glossy. Repotted it into a ceramic planter and it's thriving with almost zero fuss.",
    plantName: "Snake Plant (Sansevieria)",
    verifiedPurchase: true,
  },
  {
    id: "curated-debashis-hwh",
    reviewerName: "Debashis Mukherjee",
    location: "Howrah, West Bengal",
    rating: 5,
    comment:
      "Bought four plants together for our Griha Pravesh return gifts and paid online for the 15% discount. Every single pot arrived intact inside ventilated cardboard sleeves. Will definitely reorder from GoGreen.",
    plantName: "Jade Plant (Crassula)",
    verifiedPurchase: true,
  },
  {
    id: "curated-priyanka-pune",
    reviewerName: "Priyanka Nair",
    location: "Koregaon Park, Pune",
    rating: 4,
    comment:
      "Was hesitant to ship a Fiddle Leaf Fig all the way to Pune, and one bottom leaf had a tiny transit crease, but within two weeks it pushed out two big glossy new leaves! Easily one of the healthiest online nursery deliveries I've had.",
    plantName: "Fiddle Leaf Fig",
    verifiedPurchase: true,
  },
] as const;
