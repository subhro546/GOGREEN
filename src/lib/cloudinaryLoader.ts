"use client";

import type { ImageLoaderProps } from "next/image";

/**
 * Direct CDN image loader for GoGreen Nursery.
 * - Rewrites res.cloudinary.com URLs to serve directly from Cloudinary CDN with f_auto,q_auto,c_limit,w_<width>
 *   (bypasses /_next/image cold-cache proxy latency and 499 timeouts).
 * - Optimizes images.unsplash.com URLs directly via Unsplash's Imgix query parameters.
 * - Passes through local public assets cleanly.
 */
export default function cloudinaryLoader({ src, width, quality }: ImageLoaderProps): string {
  if (!src) return "/logo.png";
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;

  const w = Math.max(32, Math.round(width || 800));
  const q = quality ? String(quality) : "auto";

  // 1. Cloudinary CDN direct transformation
  if (src.includes("res.cloudinary.com") && src.includes("/upload/")) {
    const [, afterUpload = ""] = src.split("/upload/");
    // Avoid duplicating transformations if f_auto is already injected
    if (afterUpload.startsWith("f_auto")) {
      return src.replace(/w_\d+/, `w_${w}`);
    }
    const qParam = q === "auto" ? "q_auto" : `q_${q}`;
    return src.replace("/upload/", `/upload/f_auto,${qParam},c_limit,w_${w}/`);
  }

  // 2. Unsplash CDN direct sizing
  if (src.includes("images.unsplash.com")) {
    try {
      const url = new URL(src);
      url.searchParams.set("auto", "format");
      url.searchParams.set("fit", "crop");
      url.searchParams.set("w", String(w));
      url.searchParams.set("q", quality ? String(quality) : "75");
      return url.toString();
    } catch {
      return src;
    }
  }

  // 3. Local or external URLs — include width param to satisfy Next.js custom loader contract
  const separator = src.includes("?") ? "&" : "?";
  return `${src}${separator}w=${w}`;
}
