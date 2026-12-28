"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const BackgroundGrainient = dynamic(() => import("./BackgroundGrainient"), {
  ssr: false,
});

const WhatsAppWidget = dynamic(() => import("./WhatsAppWidget"), {
  ssr: false,
});

export default function DeferredGlobalWidgets() {
  const [ready, setReady] = useState(false);
  const [enableGrainient, setEnableGrainient] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const activate = () => {
      if (cancelled) return;
      setReady(true);
      const isDesktop = window.innerWidth >= 768;
      const prefersReducedMotion =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (isDesktop && !prefersReducedMotion) {
        setEnableGrainient(true);
      }
    };

    const onInteract = () => {
      activate();
      cleanupListeners();
    };

    const cleanupListeners = () => {
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("scroll", onInteract);
      window.removeEventListener("keydown", onInteract);
    };

    window.addEventListener("pointerdown", onInteract, { passive: true, once: true });
    window.addEventListener("scroll", onInteract, { passive: true, once: true });
    window.addEventListener("keydown", onInteract, { passive: true, once: true });

    const timer = setTimeout(() => {
      activate();
      cleanupListeners();
    }, 4500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cleanupListeners();
    };
  }, []);

  if (!ready) return null;

  return (
    <>
      {enableGrainient && <BackgroundGrainient />}
      <WhatsAppWidget />
    </>
  );
}
