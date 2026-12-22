import dynamic from "next/dynamic";
import { prisma } from "../src/lib/prisma";
import type { BannerItem } from "./BannerCarousel";

const BannerCarousel = dynamic(() => import("./BannerCarousel"), {
  loading: () => (
    <div className="w-full h-[260px] sm:h-[380px] md:h-[460px] bg-brand-hero/30 dark:bg-[#121c16] rounded-3xl" />
  ),
});

const DEFAULT_BANNERS: BannerItem[] = [
  {
    id: "default_1",
    src: "https://images.unsplash.com/photo-1416879595882-3373a0480b5b?auto=format&fit=crop&w=1400&q=80",
    alt: "Beautiful indoor plants collection",
  },
  {
    id: "default_2",
    src: "https://images.unsplash.com/photo-1459411552884-841db9b3cc2a?auto=format&fit=crop&w=1400&q=80",
    alt: "Fresh green plants for your home",
  },
  {
    id: "default_3",
    src: "https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?auto=format&fit=crop&w=1400&q=80",
    alt: "Premium plant nursery",
  },
];

export default async function BannerCarouselSection() {
  let banners: BannerItem[] = DEFAULT_BANNERS;
  try {
    const dbBanners = await prisma.banner.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, src: true, alt: true },
    });
    if (dbBanners.length > 0) {
      banners = dbBanners;
    }
  } catch {
    banners = DEFAULT_BANNERS;
  }

  return <BannerCarousel initialBanners={banners} />;
}
