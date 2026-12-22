"use client";

import Image from "next/image";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";

export interface BannerItem {
  id: string;
  src: string;
  alt: string;
}

const BannerCarousel = ({ initialBanners }: { initialBanners?: BannerItem[] }) => {
  const [banners, setBanners] = useState<BannerItem[]>(initialBanners || []);
  const [current, setCurrent] = useState(0);
  const [loading, setLoading] = useState(!initialBanners);
  const [isHovered, setIsHovered] = useState(false);
  const [isInView, setIsInView] = useState(true);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (initialBanners) return;
    let cancelled = false;
    fetch("/api/banners")
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setBanners(data);
        }
      })
      .catch((err) => console.error("Failed to load banners:", err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialBanners]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        setIsInView(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Ensure there are at least 3 slides so prev and next always exist
  const displayBanners = useMemo(() => {
    if (banners.length === 0) return [];
    if (banners.length === 1) return banners;
    if (banners.length === 2) {
      return [
        { ...banners[0], id: `${banners[0].id}_a` },
        { ...banners[1], id: `${banners[1].id}_a` },
        { ...banners[0], id: `${banners[0].id}_b` },
        { ...banners[1], id: `${banners[1].id}_b` },
      ];
    }
    return banners;
  }, [banners]);

  const total = displayBanners.length;

  const next = useCallback(() => {
    if (total === 0) return;
    setCurrent((prev) => (prev + 1) % total);
  }, [total]);

  const prev = useCallback(() => {
    if (total === 0) return;
    setCurrent((prev) => (prev === 0 ? total - 1 : prev - 1));
  }, [total]);

  useEffect(() => {
    if (total <= 1 || isHovered || !isInView) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      next();
    }, 5000);
    return () => clearInterval(timer);
  }, [next, total, isHovered, isInView]);

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStart === null) return;
    const touchEnd = e.changedTouches[0].clientX;
    const diff = touchStart - touchEnd;
    if (diff > 50) next();
    if (diff < -50) prev();
    setTouchStart(null);
  };

  if (loading) {
    return (
      <div className="w-full h-[260px] sm:h-[380px] md:h-[460px] bg-brand-hero/40 dark:bg-[#121c16] flex items-center justify-center">
        <span className="text-text-dark/40 dark:text-gray-400 animate-pulse text-sm font-medium">
          Loading showcase...
        </span>
      </div>
    );
  }

  if (displayBanners.length === 0) return null;

  // Single banner fallback
  if (displayBanners.length === 1) {
    return (
      <section
        ref={sectionRef}
        className="w-full py-4 sm:py-8 bg-gradient-to-b from-brand-hero/30 via-white to-transparent overflow-hidden"
      >
        <div className="w-full px-4 sm:px-8 md:px-12">
          <div className="relative w-full h-[240px] sm:h-[360px] md:h-[440px] rounded-3xl overflow-hidden shadow-xl">
            <Image
              src={displayBanners[0].src}
              alt={displayBanners[0].alt || "GoGreen Nursery showcase banner"}
              fill
              sizes="(max-width: 768px) 92vw, 90vw"
              loading="lazy"
              className="object-cover"
            />
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={sectionRef}
      aria-label="GoGreen Nursery Showcase"
      className="w-full pt-6 pb-8 sm:pt-10 sm:pb-12 bg-transparent overflow-hidden"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ── FULL SCREEN 3D SLIDESHOW STAGE ── */}
      <div className="relative w-full h-[240px] sm:h-[360px] md:h-[440px] lg:h-[480px] flex items-center justify-center overflow-hidden">
        {displayBanners.map((banner, idx) => {
          let diff = (idx - current) % total;
          if (diff < -Math.floor(total / 2)) diff += total;
          if (diff > Math.floor(total / 2)) diff -= total;

          let transform = "";
          let opacity = 0;
          let filter = "none";
          let zIndex = 0;
          let cursor = "default";
          let isCenter = false;

          if (diff === 0) {
            transform = "translateX(0%) scale(1)";
            opacity = 1;
            zIndex = 20;
            isCenter = true;
          } else if (diff === -1) {
            transform = "translateX(-88%) scale(0.92)";
            opacity = 0.65;
            filter = "blur(4px)";
            zIndex = 10;
            cursor = "pointer";
          } else if (diff === 1) {
            transform = "translateX(88%) scale(0.92)";
            opacity = 0.65;
            filter = "blur(4px)";
            zIndex = 10;
            cursor = "pointer";
          } else {
            transform = `translateX(${diff > 0 ? 160 : -160}%) scale(0.8)`;
            opacity = 0;
            zIndex = 0;
          }

          return (
            <div
              key={banner.id}
              onClick={() => {
                if (diff === -1) prev();
                if (diff === 1) next();
              }}
              style={{
                transform,
                opacity,
                filter,
                zIndex,
                cursor,
              }}
              className="absolute w-[72vw] sm:w-[58vw] md:w-[54vw] h-full rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl transition-all duration-700 ease-[cubic-bezier(0.25,1,0.5,1)]"
            >
              <Image
                src={banner.src}
                alt={banner.alt || "GoGreen Nursery showcase banner"}
                fill
                sizes="(max-width: 640px) 75vw, 55vw"
                loading="lazy"
                className="object-cover select-none"
                draggable={false}
              />

              <div
                className={`absolute inset-0 transition-opacity duration-700 ${
                  isCenter
                    ? "bg-gradient-to-t from-black/40 via-transparent to-black/10"
                    : "bg-black/25"
                }`}
              />

              {isCenter && banner.alt && (
                <div className="absolute bottom-6 left-6 right-6 text-white text-shadow-sm pointer-events-none hidden sm:block">
                  <p className="text-xs font-semibold tracking-widest uppercase text-emerald-300 drop-shadow">
                    GoGreen Showcase
                  </p>
                  <h3 className="text-xl sm:text-2xl font-heading font-bold italic drop-shadow-md">
                    {banner.alt}
                  </h3>
                </div>
              )}
            </div>
          );
        })}

        {/* ── STAGE EDGE BLUR OVERLAYS ── */}
        <div className="absolute left-0 top-0 bottom-0 w-16 sm:w-24 md:w-32 lg:w-40 bg-gradient-to-r from-white via-white/85 to-transparent dark:from-[#0b130e] dark:via-[#0b130e]/85 dark:to-transparent pointer-events-none z-25" />
        <div className="absolute right-0 top-0 bottom-0 w-16 sm:w-24 md:w-32 lg:w-40 bg-gradient-to-l from-white via-white/85 to-transparent dark:from-[#0b130e] dark:via-[#0b130e]/85 dark:to-transparent pointer-events-none z-25" />

        {/* ── FLOATING NAVIGATION CHEVRONS ── */}
        <button
          type="button"
          onClick={prev}
          className="absolute left-3 sm:left-6 md:left-10 top-1/2 -translate-y-1/2 w-11 h-11 sm:w-12 sm:h-12 bg-white/90 hover:bg-white text-gray-800 dark:bg-black/75 dark:hover:bg-black/95 dark:text-gray-100 rounded-full shadow-xl dark:shadow-black/80 flex items-center justify-center transition-all hover:scale-110 active:scale-95 z-30 backdrop-blur-md border border-white/60 dark:border-white/10"
          aria-label="Previous slide"
        >
          <FaChevronLeft size={16} />
        </button>

        <button
          type="button"
          onClick={next}
          className="absolute right-3 sm:right-6 md:right-10 top-1/2 -translate-y-1/2 w-11 h-11 sm:w-12 sm:h-12 bg-white/90 hover:bg-white text-gray-800 dark:bg-black/75 dark:hover:bg-black/95 dark:text-gray-100 rounded-full shadow-xl dark:shadow-black/80 flex items-center justify-center transition-all hover:scale-110 active:scale-95 z-30 backdrop-blur-md border border-white/60 dark:border-white/10"
          aria-label="Next slide"
        >
          <FaChevronRight size={16} />
        </button>
      </div>

      {/* ── DOT INDICATORS ── */}
      <div className="flex justify-center items-center gap-2 mt-5">
        {displayBanners.map((_, idx) => (
          <button
            type="button"
            key={idx}
            onClick={() => setCurrent(idx)}
            className={`h-2 rounded-full transition-all duration-300 ${
              idx === current
                ? "bg-brand-secondary w-7"
                : "bg-gray-300 dark:bg-gray-700 w-2 hover:bg-gray-400 dark:hover:bg-gray-600"
            }`}
            aria-label={`Go to slide ${idx + 1}`}
          />
        ))}
      </div>
    </section>
  );
};

export default BannerCarousel;
