"use client";

import { useState } from "react";
import {
  FaChevronDown,
  FaChevronUp,
  FaLeaf,
  FaExclamationTriangle,
  FaListUl,
  FaShippingFast,
} from "react-icons/fa";

export default function ProductAccordions() {
  const [openSection, setOpenSection] = useState<string | null>("specs");

  const toggleSection = (section: string) => {
    setOpenSection(openSection === section ? null : section);
  };

  return (
    <div className="mt-8 border-t border-brand/10 dark:border-gray-800 pt-6 space-y-3">
      {/* ── 1. SPECIFICATION ── */}
      <div className="border border-brand/10 dark:border-gray-800 rounded-2xl overflow-hidden bg-white dark:bg-[#121c16]">
        <button
          type="button"
          onClick={() => toggleSection("specs")}
          aria-expanded={openSection === "specs"}
          className="flex justify-between items-center w-full text-left p-4 focus:outline-none hover:bg-blue-50/40 dark:hover:bg-white/5 transition-colors"
        >
          <div className="flex items-center gap-2.5 font-bold text-gray-900 dark:text-white text-sm sm:text-base">
            <FaListUl className="text-blue-600 dark:text-blue-400" size={15} />
            <span>Specification</span>
          </div>
          <span className="text-gray-400">
            {openSection === "specs" ? <FaChevronUp size={12} /> : <FaChevronDown size={12} />}
          </span>
        </button>
        {openSection === "specs" && (
          <div className="px-4 pb-4 text-gray-600 dark:text-gray-300 text-xs sm:text-sm leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-3 space-y-2">
            <p>
              Nursery-grown healthy live plant supplied in a standard breathable nursery pot with aerated organic potting mix.
            </p>
          </div>
        )}
      </div>

      {/* ── 2. DELIVERY AND RETURN ── */}
      <div className="border border-brand/10 dark:border-gray-800 rounded-2xl overflow-hidden bg-white dark:bg-[#121c16]">
        <button
          type="button"
          onClick={() => toggleSection("delivery")}
          aria-expanded={openSection === "delivery"}
          className="flex justify-between items-center w-full text-left p-4 focus:outline-none hover:bg-teal-50/40 dark:hover:bg-white/5 transition-colors"
        >
          <div className="flex items-center gap-2.5 font-bold text-gray-900 dark:text-white text-sm sm:text-base">
            <FaShippingFast className="text-teal-600 dark:text-teal-400" size={15} />
            <span>Delivery and Return</span>
          </div>
          <span className="text-gray-400">
            {openSection === "delivery" ? <FaChevronUp size={12} /> : <FaChevronDown size={12} />}
          </span>
        </button>
        {openSection === "delivery" && (
          <div className="px-4 pb-4 text-gray-600 dark:text-gray-300 text-xs sm:text-sm leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-3">
            <p>
              Free delivery on orders of ₹399 or more. Packaged safely in ventilated botanical protective cartons with 48-hour transit damage replacement coverage.
            </p>
          </div>
        )}
      </div>

      {/* ── 3. PLANT CARE ── */}
      <div className="border border-brand/10 dark:border-gray-800 rounded-2xl overflow-hidden bg-white dark:bg-[#121c16]">
        <button
          type="button"
          onClick={() => toggleSection("care")}
          aria-expanded={openSection === "care"}
          className="flex justify-between items-center w-full text-left p-4 focus:outline-none hover:bg-emerald-50/40 dark:hover:bg-white/5 transition-colors"
        >
          <div className="flex items-center gap-2.5 font-bold text-gray-900 dark:text-white text-sm sm:text-base">
            <FaLeaf className="text-emerald-600 dark:text-emerald-400" size={15} />
            <span>Plant Care</span>
          </div>
          <span className="text-gray-400">
            {openSection === "care" ? <FaChevronUp size={12} /> : <FaChevronDown size={12} />}
          </span>
        </button>
        {openSection === "care" && (
          <div className="px-4 pb-4 text-gray-600 dark:text-gray-300 text-xs sm:text-sm leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-3 space-y-2">
            <p>
              <strong>Light:</strong> Place in bright, indirect sunlight or filtered light. Avoid scorching midday sun.
            </p>
            <p>
              <strong>Watering:</strong> Water when top 1-2 inches of soil feel dry. Ensure excess water drains freely.
            </p>
            <p>
              <strong>Soil &amp; Fertilizer:</strong> Use well-draining soil mix. Feed with organic liquid fertilizer once monthly during growing season.
            </p>
          </div>
        )}
      </div>

      {/* ── 4. DISCLAIMER ── */}
      <div className="border border-brand/10 dark:border-gray-800 rounded-2xl overflow-hidden bg-white dark:bg-[#121c16]">
        <button
          type="button"
          onClick={() => toggleSection("disclaimer")}
          aria-expanded={openSection === "disclaimer"}
          className="flex justify-between items-center w-full text-left p-4 focus:outline-none hover:bg-amber-50/40 dark:hover:bg-white/5 transition-colors"
        >
          <div className="flex items-center gap-2.5 font-bold text-gray-900 dark:text-white text-sm sm:text-base">
            <FaExclamationTriangle className="text-amber-600 dark:text-amber-400" size={15} />
            <span>Disclaimer</span>
          </div>
          <span className="text-gray-400">
            {openSection === "disclaimer" ? <FaChevronUp size={12} /> : <FaChevronDown size={12} />}
          </span>
        </button>
        {openSection === "disclaimer" && (
          <div className="px-4 pb-4 text-gray-600 dark:text-gray-300 text-xs sm:text-sm leading-relaxed border-t border-gray-100 dark:border-gray-800 pt-3 space-y-2">
            <p>
              <strong>Living Plant Variations:</strong> As plants are natural living organisms, height, branch shape, and leaf count may vary slightly from reference photos.
            </p>
            <p>
              <strong>Transit Stress:</strong> Minor transit drooping is normal. Place in indirect light and water lightly to allow acclimatization over 3-5 days.
            </p>
            <p>
              <strong>Replacements:</strong> Damaged-in-transit plants are eligible for free replacement upon sharing unboxing photos within 48 hours.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
