"use client";

import { useState } from "react";
import {
  FaLeaf,
  FaExclamationTriangle,
  FaListUl,
  FaShippingFast,
  FaSun,
  FaTint,
  FaThermometerHalf,
  FaSeedling,
  FaBoxOpen,
  FaShieldAlt,
  FaCheckCircle,
} from "react-icons/fa";

interface ProductTabsProps {
  product: {
    id: string;
    name: string;
    description: string;
    category: string;
    isIndoor: boolean;
    maintenance?: string | null;
    potIncluded?: string | null;
    returnable?: boolean | null;
    sellWithCod?: boolean | null;
    sku?: string | null;
    weight?: number | null;
    length?: number | null;
    width?: number | null;
    height?: number | null;
    plantHeight?: number | null;
    plantAge?: number | null;
    plantType?: string | null;
    shippingCharge?: number | null;
    mrp?: number | null;
    careDetails?: string | null;
    disclaimer?: string | null;
  };
}

type TabKey = "specs" | "delivery" | "care" | "disclaimer";

export default function ProductTabs({ product }: ProductTabsProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("specs");

  // ── CUSTOM / DEFAULT PLANT CARE ──
  const parsedCare = (() => {
    if (!product.careDetails) return {};
    try {
      return JSON.parse(product.careDetails);
    } catch {
      return { general: product.careDetails };
    }
  })();

  const care = {
    placement:
      parsedCare.placement ||
      (product.isIndoor ? "Indoor / Indirect Light" : "Outdoor / Bright Light"),
    watering: parsedCare.watering || "When top soil dries",
    maintenance: parsedCare.maintenance || product.maintenance || "Low Maintenance",
    potting: parsedCare.potting || product.potIncluded || "Pot Included",
    light:
      parsedCare.light ||
      (product.isIndoor
        ? "Place in a spot with medium to bright, indirect sunlight (e.g. near east or north-facing windows). Direct scorching midday sun can burn sensitive foliage."
        : "Enjoys ample natural light and partial to full morning sun. Ensure sheltered protection from extreme afternoon heat during peak summer months."),
    wateringSchedule:
      parsedCare.wateringSchedule ||
      "Water thoroughly only when the top 1–2 inches of soil feel dry to touch. Always allow excess water to drain out from the drainage holes. Never let roots sit in standing water.",
    temperature:
      parsedCare.temperature ||
      "Prefers a temperature range of 18°C – 30°C. Keep away from extreme drafts, cold AC vents, or hot radiators. Light misting on foliage once or twice a week keeps leaves fresh.",
    soil:
      parsedCare.soil ||
      "Use well-draining, aerated potting soil with vermicompost and coco peat. Feed with organic balanced liquid fertilizer once a month during spring and summer growing seasons.",
    tip:
      parsedCare.tip ||
      "Gently wipe leaves with a soft damp cloth every few weeks to remove dust. Clean leaves absorb light much better and produce richer chlorophyll!",
    general: parsedCare.general || null,
  };

  // ── CUSTOM / DEFAULT DISCLAIMER ──
  const parsedDisclaimer = (() => {
    if (!product.disclaimer) return {};
    try {
      return JSON.parse(product.disclaimer);
    } catch {
      return { general: product.disclaimer };
    }
  })();

  const disclaimer = {
    bannerTitle: parsedDisclaimer.bannerTitle || "Important Purchase & Product Disclaimers",
    bannerText:
      parsedDisclaimer.bannerText ||
      "Please review these standard nursery guidelines before placing your order to ensure the best possible experience.",
    variations:
      parsedDisclaimer.variations ||
      "Plants are natural living organisms. Each specimen has its own unique branch structure, foliage count, leaf size, and coloration. Catalog photographs serve as reference representations of healthy mature plants.",
    transit:
      parsedDisclaimer.transit ||
      "During courier transit in closed boxes, plants may experience temporary transport shock (slight leaf drooping or 1–2 shed bottom leaves). Place your plant in bright indirect light, water lightly, and allow 3–5 days to fully recover.",
    pot:
      parsedDisclaimer.pot ||
      `The pot provided corresponds to your selected option (${product.potIncluded || "Standard Nursery Pot"}). Decorative ceramic or fiber pots shown in styled lifestyle photos are for staging unless explicitly chosen in product specs.`,
    returns: product.sellWithCod
      ? "Due to Cash on Delivery eligibility, this product is non-returnable / non-refundable once delivered. However, plants severely damaged during transit are 100% eligible for immediate free replacement upon sharing unboxing proof within 48 hours."
      : product.returnable
      ? parsedDisclaimer.returns ||
        "This plant is returnable or replaceable within 14 days if received damaged. Please capture an unboxing video or clear photo upon arrival."
      : parsedDisclaimer.returns ||
        "Due to the perishable nature of live plants, this product is non-returnable once opened. However, plants severely damaged during transit are 100% eligible for immediate free replacement upon sharing unboxing proof within 48 hours.",
    safety:
      parsedDisclaimer.safety ||
      "Certain ornamental houseplants can cause mild stomach upset if chewed or ingested by curious cats, dogs, or small children. Please research plant toxicity if placing within reach of pets.",
    general: parsedDisclaimer.general || null,
  };

  // Strict required tab order: 1. Specification -> 2. Delivery and Return -> 3. Plant Care -> 4. Disclaimer
  const tabs: Array<{
    id: TabKey;
    label: string;
    icon: React.ReactNode;
    badge?: string;
  }> = [
    {
      id: "specs",
      label: "Specification",
      icon: <FaListUl className="shrink-0 text-blue-600 dark:text-blue-400" />,
    },
    {
      id: "delivery",
      label: "Delivery and Return",
      icon: <FaShippingFast className="shrink-0 text-teal-600 dark:text-teal-400" />,
    },
    {
      id: "care",
      label: "Plant Care",
      icon: <FaLeaf className="shrink-0 text-emerald-600 dark:text-emerald-400" />,
      badge: "Essential",
    },
    {
      id: "disclaimer",
      label: "Disclaimer",
      icon: <FaExclamationTriangle className="shrink-0 text-amber-600 dark:text-amber-400" />,
      badge: "Important",
    },
  ];

  return (
    <section className="w-full mt-10 pt-6 border-t border-brand/10 dark:border-gray-800">
      {/* ── SECTION HEADER ── */}
      <div className="mb-6">
        <span className="text-[11px] font-bold tracking-widest text-emerald-800 dark:text-emerald-300 uppercase bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 px-3 py-1 rounded-full">
          General Information
        </span>
        <h2 className="text-2xl sm:text-3xl font-heading font-bold text-gray-900 dark:text-white mt-2">
          Product Details &amp; Care Guide
        </h2>
        <p className="text-xs sm:text-sm text-gray-600 dark:text-gray-400 mt-1">
          Everything you need to know about specifications, delivery, and helping your plant thrive.
        </p>
      </div>

      {/* ── TAB NAVIGATION BAR ── */}
      <div
        className="flex border-b border-gray-200 dark:border-gray-800 gap-1.5 sm:gap-3 overflow-x-auto scrollbar-hide pb-px"
        role="tablist"
        aria-label="Product information tabs"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`product-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`product-panel-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 py-3 px-3.5 sm:px-4 font-semibold text-xs sm:text-sm whitespace-nowrap transition-all duration-200 border-b-2 -mb-px rounded-t-xl ${
                isActive
                  ? "border-emerald-700 dark:border-emerald-400 text-emerald-900 dark:text-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/50"
                  : "border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-white/5"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider hidden sm:inline-block ${
                    isActive
                      ? "bg-emerald-700 dark:bg-emerald-600 text-white"
                      : "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── TAB PANELS ── */}
      <div className="py-6 transition-all duration-300">
        {/* ── TAB 1: SPECIFICATION ── */}
        {activeTab === "specs" && (
          <div
            id="product-panel-specs"
            role="tabpanel"
            aria-labelledby="product-tab-specs"
            className="animate-in fade-in duration-300"
          >
            <div className="p-5 bg-white dark:bg-[#121c16] rounded-3xl border border-gray-100 dark:border-gray-800 shadow-xs">
              <h3 className="font-heading font-bold text-lg text-emerald-900 dark:text-emerald-300 mb-4">
                Technical Specifications
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8 text-xs sm:text-sm">
                {product.sku && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">SKU</span>
                    <span className="font-mono font-semibold text-gray-900 dark:text-gray-100">
                      {product.sku}
                    </span>
                  </div>
                )}
                {product.weight && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">Weight</span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {product.weight} kg
                    </span>
                  </div>
                )}
                {product.plantHeight && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">
                      Approx Plant Height
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {product.plantHeight} inches
                    </span>
                  </div>
                )}
                {product.plantAge && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">
                      Nursery Plant Age
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {product.plantAge} {product.plantAge === 1 ? "year" : "years"}
                    </span>
                  </div>
                )}
                {product.plantType && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">Plant Type</span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {product.plantType}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <span className="text-gray-500 dark:text-gray-400 font-normal">
                    Maintenance Level
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {product.maintenance || "Low Maintenance"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <span className="text-gray-500 dark:text-gray-400 font-normal">Pot Included</span>
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {product.potIncluded || "Pot Included"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <span className="text-gray-500 dark:text-gray-400 font-normal">
                    Placement Category
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {product.isIndoor ? "Indoor Plant" : "Outdoor Plant"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <span className="text-gray-500 dark:text-gray-400 font-normal">
                    Cash on Delivery (COD)
                  </span>
                  <span
                    className={`font-semibold ${
                      product.sellWithCod
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-gray-700 dark:text-gray-300"
                    }`}
                  >
                    {product.sellWithCod
                      ? "Available (under ₹1,000)"
                      : "Not Available (Prepaid Only)"}
                  </span>
                </div>
                <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2">
                  <span className="text-gray-500 dark:text-gray-400 font-normal">
                    Return Policy
                  </span>
                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                    {product.sellWithCod
                      ? "Non-Refundable (COD Item - Replacement Only)"
                      : product.returnable
                      ? "Returnable (14 Days)"
                      : "Non-Returnable (Replacement Only)"}
                  </span>
                </div>
                {(product.length || product.width || product.height) && (
                  <div className="flex justify-between border-b border-gray-100 dark:border-gray-800 pb-2 sm:col-span-2">
                    <span className="text-gray-500 dark:text-gray-400 font-normal">
                      Package Dimensions
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">
                      {product.length || 0} × {product.width || 0} × {product.height || 0} cm
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 2: DELIVERY AND RETURN ── */}
        {activeTab === "delivery" && (
          <div
            id="product-panel-delivery"
            role="tabpanel"
            aria-labelledby="product-tab-delivery"
            className="space-y-4 animate-in fade-in duration-300 text-xs sm:text-sm"
          >
            <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-teal-800 dark:text-teal-300">
                <FaShippingFast size={16} />
                <span>Shipping &amp; Packaging</span>
              </div>
              <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
                {product.shippingCharge != null && product.shippingCharge > 0
                  ? `Standard shipping charge of ₹${product.shippingCharge.toFixed(2)} per unit applies to this item.`
                  : "Standard delivery is included with no extra shipping charge on this item."}
              </p>
              <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
                All plants are packaged in ventilated, shock-resistant botanical cartons engineered to hold pots firmly in place and protect delicate leaves throughout transport.
              </p>
            </div>

            <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
                <FaBoxOpen size={16} />
                <span>Return &amp; Refund Policy</span>
              </div>
              <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
                {product.sellWithCod
                  ? "This product is eligible for Cash on Delivery. Per nursery guidelines, all COD items are strictly Non-Refundable / Non-Returnable once accepted. If your plant arrives damaged during transit, you are 100% covered by our free replacement guarantee upon providing unboxing proof within 48 hours."
                  : product.returnable
                  ? "Prepaid order: This plant is returnable or replaceable within 14 days if received damaged. Please capture an unboxing video or clear photo upon arrival."
                  : "Prepaid order: Due to the delicate nature of live plants, this product is non-returnable once opened, but fully covered by our free replacement guarantee within 48 hours if damaged in transit."}
              </p>
            </div>

            <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                <FaShieldAlt size={16} />
                <span>Safe Arrival Guarantee</span>
              </div>
              <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
                We stand behind our green babies. If your plant arrives broken or damaged due to courier handling, simply share unboxing photos within 48 hours and our support team will dispatch a replacement without hassle.
              </p>
            </div>
          </div>
        )}

        {/* ── TAB 3: PLANT CARE ── */}
        {activeTab === "care" && (
          <div
            id="product-panel-care"
            role="tabpanel"
            aria-labelledby="product-tab-care"
            className="space-y-6 animate-in fade-in duration-300"
          >
            {/* Quick Care Snapshot Badges */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 bg-emerald-50/80 dark:bg-emerald-950/45 rounded-2xl border border-emerald-100 dark:border-emerald-800/60 flex flex-col">
                <span className="text-[11px] uppercase font-bold text-emerald-800 dark:text-emerald-300 tracking-wider">
                  Placement
                </span>
                <span className="text-sm font-bold text-gray-900 dark:text-white mt-1">
                  {care.placement}
                </span>
              </div>
              <div className="p-3.5 bg-blue-50/80 dark:bg-blue-950/45 rounded-2xl border border-blue-100 dark:border-blue-800/60 flex flex-col">
                <span className="text-[11px] uppercase font-bold text-blue-800 dark:text-blue-300 tracking-wider">
                  Watering
                </span>
                <span className="text-sm font-bold text-gray-900 dark:text-white mt-1">
                  {care.watering}
                </span>
              </div>
              <div className="p-3.5 bg-amber-50/80 dark:bg-amber-950/45 rounded-2xl border border-amber-100 dark:border-amber-800/60 flex flex-col">
                <span className="text-[11px] uppercase font-bold text-amber-800 dark:text-amber-300 tracking-wider">
                  Maintenance
                </span>
                <span className="text-sm font-bold text-gray-900 dark:text-white mt-1">
                  {care.maintenance}
                </span>
              </div>
              <div className="p-3.5 bg-purple-50/80 dark:bg-purple-950/45 rounded-2xl border border-purple-100 dark:border-purple-800/60 flex flex-col">
                <span className="text-[11px] uppercase font-bold text-purple-800 dark:text-purple-300 tracking-wider">
                  Potting
                </span>
                <span className="text-sm font-bold text-gray-900 dark:text-white mt-1">
                  {care.potting}
                </span>
              </div>
            </div>

            {care.general && (
              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 shadow-xs">
                <h4 className="text-sm font-bold text-emerald-900 dark:text-emerald-300 mb-1">
                  Custom Plant Care Guide
                </h4>
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line leading-relaxed">
                  {care.general}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold">
                  <FaSun size={15} />
                  <span>Sunlight &amp; Light Needs</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {care.light}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold">
                  <FaTint size={15} />
                  <span>Watering Schedule</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {care.wateringSchedule}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold">
                  <FaThermometerHalf size={15} />
                  <span>Temperature &amp; Humidity</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {care.temperature}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold">
                  <FaSeedling size={15} />
                  <span>Soil &amp; Fertilizing</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {care.soil}
                </p>
              </div>
            </div>

            {care.tip && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/45 rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 flex items-start gap-3">
                <span className="text-emerald-700 dark:text-emerald-300 text-lg mt-0.5">💡</span>
                <div className="text-xs sm:text-sm">
                  <strong className="text-emerald-900 dark:text-emerald-200 block font-bold mb-0.5">
                    GoGreen Care Tip:
                  </strong>
                  <span className="text-emerald-900/85 dark:text-emerald-100/90 whitespace-pre-line">
                    {care.tip}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 4: DISCLAIMER ── */}
        {activeTab === "disclaimer" && (
          <div
            id="product-panel-disclaimer"
            role="tabpanel"
            aria-labelledby="product-tab-disclaimer"
            className="space-y-4 animate-in fade-in duration-300"
          >
            <div className="p-4 sm:p-5 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-2xl">
              <div className="flex items-center gap-2.5 text-amber-900 dark:text-amber-200 font-bold text-sm sm:text-base mb-2">
                <FaExclamationTriangle className="text-amber-600 dark:text-amber-400 shrink-0" size={16} />
                <span>{disclaimer.bannerTitle}</span>
              </div>
              <p className="text-xs sm:text-sm text-amber-900/85 dark:text-amber-100/90 leading-relaxed whitespace-pre-line">
                {disclaimer.bannerText}
              </p>
            </div>

            {disclaimer.general && (
              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-amber-200/80 dark:border-amber-800/60 shadow-xs">
                <h4 className="text-sm font-bold text-amber-900 dark:text-amber-300 mb-1">
                  Additional Notice
                </h4>
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 whitespace-pre-line leading-relaxed">
                  {disclaimer.general}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-gray-900 dark:text-white">
                  <FaLeaf size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Living Plant Natural Variations</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {disclaimer.variations}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-gray-900 dark:text-white">
                  <FaBoxOpen size={14} className="text-blue-600 dark:text-blue-400" />
                  <span>Transit Stress &amp; Acclimatization</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {disclaimer.transit}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-gray-900 dark:text-white">
                  <FaCheckCircle size={14} className="text-purple-600 dark:text-purple-400" />
                  <span>Pot &amp; Planter Specifications</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {disclaimer.pot}
                </p>
              </div>

              <div className="p-4 bg-white dark:bg-[#121c16] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-xs space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-gray-900 dark:text-white">
                  <FaShieldAlt size={14} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Returns &amp; Replacement Terms</span>
                </div>
                <p className="text-gray-600 dark:text-gray-300 leading-relaxed whitespace-pre-line">
                  {disclaimer.returns}
                </p>
              </div>
            </div>

            <div className="p-4 bg-gray-50 dark:bg-[#121c16] rounded-2xl border border-gray-200 dark:border-gray-800 text-xs sm:text-sm text-gray-600 dark:text-gray-300">
              <strong className="text-gray-900 dark:text-white font-bold block mb-1">
                🐾 Pet &amp; Household Safety:
              </strong>
              <span className="whitespace-pre-line">{disclaimer.safety}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
