"use client";

import { useState } from "react";
import { FaCopy, FaCheck } from "react-icons/fa";

export default function CopyTrackingButton({
  awbNumber,
  className = "",
}: {
  awbNumber: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(awbNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for restricted clipboard environments
      const textarea = document.createElement("textarea");
      textarea.value = awbNumber;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy tracking number ${awbNumber}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors border ${
        copied
          ? "bg-emerald-100 text-emerald-800 border-emerald-300"
          : "bg-white text-brand-secondary border-brand/20 hover:bg-brand-hero"
      } ${className}`}
    >
      {copied ? (
        <>
          <FaCheck className="w-3 h-3" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <FaCopy className="w-3 h-3" />
          <span>Copy AWB</span>
        </>
      )}
    </button>
  );
}
