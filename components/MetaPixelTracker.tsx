"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { trackPageView, trackViewContent } from "../src/lib/metaPixel";

/**
 * Tracks client-side App Router navigation as Meta Pixel PageView events.
 * Skips the initial mount because the base code in <head> already fires PageView on SSR load.
 */
export function MetaPixelRouteTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isInitialMount = useRef(true);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    trackPageView();
  }, [pathname, searchParams]);

  return null;
}

/**
 * Fires Meta Pixel ViewContent when viewing a product detail page.
 */
export function MetaPixelProductView({
  id,
  name,
  category,
  price,
}: {
  id: string;
  name: string;
  category: string;
  price: number;
}) {
  useEffect(() => {
    trackViewContent({ id, name, category, price });
  }, [id, name, category, price]);

  return null;
}
