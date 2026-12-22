"use client";

import { usePathname } from "next/navigation";
import { PROMOTIONAL_ANNOUNCEMENTS } from "../src/lib/announcements";

function AnnouncementGroup({ isDuplicate = false }: { isDuplicate?: boolean }) {
  const repeatedItems = [...PROMOTIONAL_ANNOUNCEMENTS, ...PROMOTIONAL_ANNOUNCEMENTS];
  return (
    <div
      className={`flex items-center shrink-0 ${isDuplicate ? "ticker-duplicate" : ""}`}
      aria-hidden={isDuplicate ? "true" : undefined}
    >
      {repeatedItems.map((item, idx) => (
        <span
          key={`${isDuplicate ? "dup" : "main"}-${item.id}-${idx}`}
          className="inline-flex items-center gap-2 px-5 sm:px-8 text-[11px] sm:text-xs font-semibold tracking-wide whitespace-nowrap"
        >
          <span aria-hidden="true" className="text-xs sm:text-sm leading-none">
            {item.icon}
          </span>
          <span>{item.text}</span>
          <span aria-hidden="true" className="ml-4 sm:ml-6 text-brand/40 dark:text-emerald-400/40 select-none">
            •
          </span>
        </span>
      ))}
    </div>
  );
}

export default function AnnouncementTicker() {
  const pathname = usePathname();
  if (pathname?.startsWith("/order-confirmation")) return null;

  return (
    <div
      role="region"
      aria-label="Promotional Offers"
      className="ticker-wrapper relative z-50 w-full min-h-[32px] bg-[#e8f5e9] dark:bg-[#07160c] text-[#144419] dark:text-emerald-200 border-b border-[#2e7d32]/15 dark:border-emerald-900/50 overflow-hidden flex items-center select-none"
    >
      <div className="ticker-track py-1.5">
        <AnnouncementGroup />
        <AnnouncementGroup isDuplicate />
      </div>
    </div>
  );
}
