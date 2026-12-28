import { prisma } from '../src/lib/prisma';
import { CURATED_TESTIMONIALS } from '../src/lib/testimonials';
import { FaStar, FaQuoteLeft } from 'react-icons/fa';
import Link from 'next/link';

interface DisplayTestimonial {
  id: string;
  reviewerName: string;
  location?: string;
  rating: number;
  comment: string;
  plantName: string;
  productHref: string;
  verifiedPurchase: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default async function TestimonialSection() {
  // Fetch top-rated reviews from DB and blend with curated Indian/Bengali customer testimonials
  let dbTestimonials: DisplayTestimonial[] = [];
  const existingProductsById = new Map<string, { id: string; name: string }>();

  try {
    const curatedIds = CURATED_TESTIMONIALS.map((item) => item.productId);
    const [topReviews, matchedProducts] = await Promise.all([
      prisma.review.findMany({
        where: {
          rating: { gte: 4 },
          comment: { not: '' },
        },
        include: {
          user: { select: { name: true } },
          product: { select: { name: true, id: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.product.findMany({
        where: { id: { in: curatedIds } },
        select: { id: true, name: true },
      }),
    ]);

    for (const p of matchedProducts) {
      existingProductsById.set(p.id, p);
    }

    dbTestimonials = topReviews.map((review) => ({
      id: review.id,
      reviewerName: review.reviewerName || review.user?.name || 'Happy Plant Parent',
      rating: review.rating,
      comment: review.comment,
      plantName: review.product.name,
      productHref: `/product/${review.product.id}`,
      verifiedPurchase: review.verifiedPurchase !== false,
    }));
  } catch {
    // Gracefully fall back to curated testimonials with their real catalog productIds
  }

  const curatedMapped: DisplayTestimonial[] = CURATED_TESTIMONIALS.map((item) => {
    const liveProduct = existingProductsById.get(item.productId);
    return {
      id: item.id,
      reviewerName: item.reviewerName,
      location: item.location,
      rating: item.rating,
      comment: item.comment,
      plantName: liveProduct ? liveProduct.name : item.plantName,
      productHref: `/product/${liveProduct ? liveProduct.id : item.productId}`,
      verifiedPurchase: item.verifiedPurchase,
    };
  });

  const testimonials: DisplayTestimonial[] = [...dbTestimonials, ...curatedMapped].slice(0, 6);

  const renderStars = (ratingValue: number) => {
    return Array.from({ length: 5 }).map((_, i) => (
      <FaStar
        key={i}
        className={`w-3.5 h-3.5 ${
          i < ratingValue ? 'text-yellow-400' : 'text-gray-200 dark:text-gray-700'
        }`}
      />
    ));
  };

  return (
    <section className="py-20 bg-white/40 dark:bg-[#0b130e]/40 backdrop-blur-sm relative overflow-hidden">
      {/* Decorative background leaf/shape */}
      <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 bg-green-100 dark:bg-emerald-950/40 rounded-full opacity-50 blur-3xl" />
      <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-64 h-64 bg-yellow-50 dark:bg-emerald-900/20 rounded-full opacity-50 blur-3xl" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center mb-16">
          <span className="inline-block bg-brand-hero dark:bg-emerald-950/70 text-brand-secondary dark:text-emerald-300 text-sm font-bold px-4 py-1.5 rounded-full mb-4 border border-brand/10 dark:border-emerald-800/60 uppercase tracking-widest">
            Testimonials
          </span>
          <h2 className="text-4xl md:text-5xl font-heading font-bold text-brand-topbar dark:text-emerald-200 italic">
            What Our Plant Lovers Say
          </h2>
          <p className="mt-3 text-sm sm:text-base text-text-dark/65 dark:text-gray-300 max-w-2xl mx-auto">
            Real stories from plant parents across Kolkata, Bengal &amp; India growing greener homes with GoGreen Nursery.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {testimonials.map((review) => (
            <Link
              key={review.id}
              href={review.productHref}
              aria-label={`Read review by ${review.reviewerName} and view ${review.plantName}`}
              className="bg-white dark:bg-[#101c14] rounded-3xl p-8 shadow-sm hover:shadow-xl transition-all duration-300 border border-brand/5 dark:border-emerald-900/50 hover:border-brand-secondary/35 dark:hover:border-emerald-600/60 relative flex flex-col h-full group hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary cursor-pointer"
            >
              <FaQuoteLeft className="absolute top-6 right-6 text-3xl text-brand-hero dark:text-emerald-900/50 group-hover:text-brand-secondary/20 transition-colors" />

              <div className="flex items-center gap-2 mb-5">
                <div className="flex gap-1" aria-label={`${review.rating} out of 5 stars`}>
                  {renderStars(review.rating)}
                </div>
                <span className="text-xs font-bold text-text-dark/50 dark:text-gray-400">
                  {review.rating}.0 / 5
                </span>
              </div>

              <p className="text-text-dark/80 dark:text-gray-200 leading-relaxed font-medium mb-8 flex-1 italic text-sm">
                &quot;{review.comment}&quot;
              </p>

              <div className="mt-auto border-t border-gray-100 dark:border-emerald-900/40 pt-5">
                <div className="flex items-center gap-3.5">
                  <div
                    aria-hidden="true"
                    className="w-11 h-11 rounded-full bg-emerald-100 dark:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-xs font-extrabold text-emerald-800 dark:text-emerald-200 shrink-0"
                  >
                    {getInitials(review.reviewerName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-brand-dark dark:text-white text-sm">
                        {review.reviewerName}
                      </h3>
                      {review.verifiedPurchase && (
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/70 px-2 py-0.5 rounded-full">
                          ✓ Verified Purchase
                        </span>
                      )}
                    </div>
                    {review.location && (
                      <p className="text-[11px] text-text-dark/55 dark:text-gray-400 font-medium">
                        {review.location}
                      </p>
                    )}
                    <p className="text-xs font-semibold text-brand-secondary dark:text-emerald-400 group-hover:underline transition-colors line-clamp-1 mt-0.5">
                      Plant: {review.plantName} →
                    </p>
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
