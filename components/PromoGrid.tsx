import Image from "next/image";
import Link from "next/link";
import { prisma } from "../src/lib/prisma";

interface Promo {
  id: number;
  title: string;
  subtitle: string;
  image: string;
  link: string;
  bgColor: string;
  titleColor: string;
  colSpan: string;
  height: string;
}

const DEFAULT_PROMOS: Promo[] = [
  {
    id: 1,
    title: "A Living Gift - Upto 30% Off",
    subtitle: "Express true emotions with a gift that grows forever.",
    image:
      "https://images.unsplash.com/photo-1616844868137-7ee9659b9903?q=80&w=800&auto=format&fit=crop",
    link: "/shop",
    bgColor: "bg-white/20",
    titleColor: "text-[#8b2323]",
    colSpan: "lg:col-span-2",
    height: "h-[300px] md:h-[350px]",
  },
  {
    id: 2,
    title: "Miniature Garden - Upto 30% Off",
    subtitle: "Enjoy a living garden even in tiny spaces.",
    image:
      "https://images.unsplash.com/photo-1485955900006-10f4d324d411?auto=format&fit=crop&w=800&q=80",
    link: "/shop?category=Indoor%20plants",
    bgColor: "bg-white/20",
    titleColor: "text-[#1c5c2d]",
    colSpan: "lg:col-span-1",
    height: "h-[220px]",
  },
  {
    id: 3,
    title: "Organic Seeds - 50% Off",
    subtitle: "Best quality seeds for organic lovers. No chemical No preservatives.",
    image:
      "https://images.unsplash.com/photo-1523348837708-15d4a09cfac2?auto=format&fit=crop&w=800&q=80",
    link: "/shop?category=Seeds",
    bgColor: "bg-white/20",
    titleColor: "text-[#8b2323]",
    colSpan: "lg:col-span-1",
    height: "h-[220px]",
  },
  {
    id: 4,
    title: "Microgreen Seeds - 50% Off",
    subtitle: "Grow own food full of nutrients, flavour, and freshness.",
    image:
      "https://images.unsplash.com/photo-1530836369250-ef72a3f5cda8?auto=format&fit=crop&w=800&q=80",
    link: "/shop?category=Seeds",
    bgColor: "bg-white/20",
    titleColor: "text-[#1c5c2d]",
    colSpan: "lg:col-span-2",
    height: "h-[300px] md:h-[350px]",
  },
  {
    id: 5,
    title: "Event Gifts - Starting ₹119",
    subtitle: "Corporate, Marriages, Conferences, Parties? You're covered.",
    image:
      "https://images.unsplash.com/photo-1512496015851-a90fb38ba796?auto=format&fit=crop&w=800&q=80",
    link: "/shop",
    bgColor: "bg-white/20",
    titleColor: "text-[#4a4a4a]",
    colSpan: "lg:col-span-1",
    height: "h-[220px]",
  },
];

export default async function PromoGrid() {
  let promos: Promo[] = DEFAULT_PROMOS;
  try {
    const dbPromos = await prisma.promoBanner.findMany({
      orderBy: { id: "asc" },
    });
    if (dbPromos.length >= 5) {
      promos = dbPromos;
    }
  } catch {
    promos = DEFAULT_PROMOS;
  }

  if (promos.length < 5) return null;

  return (
    <section className="w-full py-10 sm:py-14 md:py-16 bg-transparent transition-colors duration-300">
      <div className="w-full px-4 sm:px-6 md:px-10 lg:px-14 xl:px-16">
        <div className="flex flex-col lg:flex-row gap-5 md:gap-6 w-full">
          {/* Left Column (Wide Promos) */}
          <div className="flex flex-col gap-5 md:gap-6 lg:w-[58%]">
            {[promos[0], promos[3]].map((promo) => (
              <div
                key={promo.id}
                className="group relative h-[300px] sm:h-[340px] md:h-[370px] w-full rounded-2xl sm:rounded-3xl overflow-hidden flex items-center transition-all duration-500 hover:-translate-y-1.5 shadow-md hover:shadow-2xl border border-white/50 dark:border-white/10 backdrop-blur-xl bg-white/20 dark:bg-white/[0.04]"
              >
                {promo.image && (
                  <div className="absolute inset-0 w-full h-full overflow-hidden">
                    <Image
                      src={promo.image}
                      alt={promo.title || "Promotional offer"}
                      fill
                      sizes="(max-width: 1024px) 100vw, 58vw"
                      loading="lazy"
                      className="object-cover object-center group-hover:scale-105 transition-transform duration-700 ease-out"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-white/80 via-white/40 to-white/10 dark:from-[#0b130e]/85 dark:via-[#0b130e]/45 dark:to-transparent/20 backdrop-blur-[1.5px]" />
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-br from-white/30 via-transparent to-black/10 dark:from-white/10 dark:via-transparent dark:to-black/30 pointer-events-none z-[2]" />

                <div className="relative z-10 w-full sm:w-2/3 md:w-3/5 p-6 sm:p-8 md:p-10 flex flex-col justify-center h-full">
                  <h3 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-gray-900 dark:text-white mb-2 sm:mb-3 leading-tight tracking-tight drop-shadow-sm">
                    {promo.title}
                  </h3>
                  <p className="text-gray-700 dark:text-gray-200 text-sm sm:text-base mb-5 sm:mb-6 max-w-[340px] font-medium leading-relaxed drop-shadow-sm">
                    {promo.subtitle}
                  </p>
                  <div>
                    <Link
                      href={promo.link}
                      aria-label={`Shop ${promo.title}`}
                      className="inline-flex items-center gap-2 bg-[#ff6b6b] hover:bg-[#ff5252] text-white font-bold py-2.5 px-6 rounded-xl transition-all duration-300 text-sm shadow-md hover:shadow-xl hover:scale-105 active:scale-95 backdrop-blur-md border border-white/20"
                    >
                      <span>Shop Now</span>
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-4 h-4 transition-transform group-hover:translate-x-1"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M14 5l7 7m0 0l-7 7m7-7H3"
                        />
                      </svg>
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Right Column (Stacked Promos) */}
          <div className="flex flex-col gap-5 md:gap-6 lg:w-[42%]">
            {[promos[1], promos[2], promos[4]].map((promo) => (
              <div
                key={promo.id}
                className="group relative h-[210px] sm:h-[225px] md:h-[235px] w-full rounded-2xl sm:rounded-3xl overflow-hidden flex items-center transition-all duration-500 hover:-translate-y-1.5 shadow-md hover:shadow-2xl border border-white/50 dark:border-white/10 backdrop-blur-xl bg-white/20 dark:bg-white/[0.04]"
              >
                {promo.image && (
                  <div className="absolute inset-0 w-full h-full overflow-hidden">
                    <Image
                      src={promo.image}
                      alt={promo.title || "Promotional offer"}
                      fill
                      sizes="(max-width: 1024px) 100vw, 42vw"
                      loading="lazy"
                      className="object-cover object-center group-hover:scale-105 transition-transform duration-700 ease-out"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-white/80 via-white/40 to-white/10 dark:from-[#0b130e]/85 dark:via-[#0b130e]/45 dark:to-transparent/20 backdrop-blur-[1.5px]" />
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-br from-white/30 via-transparent to-black/10 dark:from-white/10 dark:via-transparent dark:to-black/30 pointer-events-none z-[2]" />

                <div className="relative z-10 w-full sm:w-3/4 p-5 sm:p-6 md:p-7 flex flex-col justify-center h-full">
                  <h3 className="text-lg sm:text-xl md:text-2xl font-extrabold text-gray-900 dark:text-white mb-1.5 sm:mb-2 leading-tight tracking-tight drop-shadow-sm">
                    {promo.title}
                  </h3>
                  <p className="text-gray-700 dark:text-gray-200 text-xs sm:text-sm mb-3.5 sm:mb-4 max-w-[260px] font-medium leading-relaxed drop-shadow-sm">
                    {promo.subtitle}
                  </p>
                  <div>
                    <Link
                      href={promo.link}
                      aria-label={`Shop ${promo.title}`}
                      className="inline-flex items-center gap-1.5 bg-[#ff6b6b] hover:bg-[#ff5252] text-white font-bold py-1.5 sm:py-2 px-4 sm:px-5 rounded-lg sm:rounded-xl transition-all duration-300 text-xs sm:text-sm shadow-md hover:shadow-xl hover:scale-105 active:scale-95 backdrop-blur-md border border-white/20"
                    >
                      <span>Shop Now</span>
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M14 5l7 7m0 0l-7 7m7-7H3"
                        />
                      </svg>
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
