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

  useEffect(() => {
    let cancelled = false;
    const activate = () => {
      if (!cancelled) setReady(true);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === "function") {
      const idleId = win.requestIdleCallback(activate, { timeout: 1200 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }

    const timer = setTimeout(activate, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!ready) return null;

  return (
    <>
      <BackgroundGrainient />
      <WhatsAppWidget />
    </>
  );
}
