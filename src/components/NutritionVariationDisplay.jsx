import React from "react";
import {
  MEAL_VARIATIONS,
  PROTEIN_TIERS,
  formatNutritionValue,
} from "../lib/nutrition";

export function NutritionVariationDisplay({
  mealName,
  availableTiers = PROTEIN_TIERS,
  selectedTier = 40,
  onSelectTier,
  selectedVariation = "original",
  onSelectVariation,
  nutrition = null,
  language = "ID",
  hasInteracted = false,
  holidayTheme = false,
}) {
  const isIndonesian = language === "ID";
  const nutritionLocale = isIndonesian ? "id-ID" : "en-US";
  const activeVariationMeta =
    MEAL_VARIATIONS.find((v) => v.key === selectedVariation) ||
    MEAL_VARIATIONS[0];
  const isPending = nutrition === null;

  const activeAccentBg = holidayTheme
    ? "bg-[#254435] text-[#FFF9EE]"
    : "bg-[#1E1E1E] text-white";
  const activeChipBg = holidayTheme
    ? "border-[#254435] bg-[#254435] text-[#FFF9EE]"
    : "border-[#1E1E1E] bg-[#1E1E1E] text-white";
  const inactiveHover = holidayTheme
    ? "hover:bg-[#E7ECE2]"
    : "hover:bg-[#E1ECD3]";
  const labelTextClass = holidayTheme ? "text-[#254435]" : "text-[#6B7860]";
  const specBoxBg = holidayTheme ? "bg-[#FAF7EE]" : "bg-[#FEFDF9]";
  const specBorder = holidayTheme ? "border-[#254435]" : "border-[#1E1E1E]";

  return (
    <div className="flex flex-1 flex-col">
      {/* 1. Protein Tier Selector (25g - 100g) */}
      <fieldset className="mt-4">
        <legend
          className={`font-mono text-[10px] font-black uppercase tracking-wide sm:text-[11px] ${labelTextClass}`}
        >
          {isIndonesian ? "Pilih kategori protein" : "Choose protein tier"}
        </legend>
        <div
          className={`mt-1.5 grid grid-cols-5 border-2 ${specBorder}`}
          role="radiogroup"
          aria-label={`${isIndonesian ? "Kategori protein" : "Protein tier"}: ${mealName}`}
        >
          {availableTiers.map((tier) => {
            const isSelected = selectedTier === tier;
            return (
              <button
                key={tier}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onSelectTier?.(tier)}
                className={`cpl-tier-option min-h-10 border-r px-1 font-mono text-[11px] font-black transition-colors last:border-r-0 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-inset sm:min-h-11 sm:text-xs ${specBorder} ${
                  isSelected
                    ? activeAccentBg
                    : `bg-white text-[#1E1E1E] ${inactiveHover}`
                }`}
              >
                {tier}g
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 2. Meal Variation Selector (Original, No Veg, No Carbs, No Egg, Carb Swap) */}
      <fieldset className="mt-3">
        <legend
          className={`font-mono text-[10px] font-black uppercase tracking-wide sm:text-[11px] ${labelTextClass}`}
        >
          {isIndonesian ? "Pilih variasi menu" : "Meal variation"}
        </legend>
        <div
          className="mt-1.5 flex flex-wrap gap-1.5"
          role="radiogroup"
          aria-label={`${isIndonesian ? "Variasi menu" : "Meal variation"}: ${mealName}`}
        >
          {MEAL_VARIATIONS.map((variation) => {
            const isSelected = selectedVariation === variation.key;
            return (
              <button
                key={variation.key}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onSelectVariation?.(variation.key)}
                className={`min-h-8 border px-2.5 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-offset-1 ${
                  isSelected
                    ? activeChipBg
                    : `border-[#1E1E1E]/35 bg-white text-[#1E1E1E] ${inactiveHover}`
                }`}
              >
                {variation.labelEN}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 3. Lab Nutrition Specs Box (All 7 Parameters) */}
      <div className="mt-auto pt-4">
        <div
          key={`${selectedTier}-${selectedVariation}`}
          className={`border-2 ${specBorder} ${specBoxBg} p-3 space-y-2 ${hasInteracted ? "cpl-nutrition-feedback" : ""}`}
        >
          <p className="sr-only" role="status">
            {mealName}: {selectedTier}g, {activeVariationMeta.labelEN}
            {isPending
              ? isIndonesian
                ? " — data nutrisi belum tersedia"
                : " — nutrition data pending"
              : ""}
          </p>

          {/* Header row: Specs title + Active Tier & Variation + Calories */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E1E1E]/20 pb-2">
            <div>
              <span
                className={`block font-mono text-[10px] font-black uppercase tracking-wide ${labelTextClass}`}
              >
                LAB NUTRITION SPECS
              </span>
              <span className="font-mono text-[9px] font-bold uppercase text-[#1E1E1E]/60">
                {selectedTier}g · {activeVariationMeta.labelEN}
              </span>
            </div>
            <div className="text-right font-display tabular-nums">
              <span className="block font-mono text-[8px] font-bold uppercase tracking-wider text-[#555555]">
                {isIndonesian ? "KALORI" : "CALORIES"}
              </span>
              <strong className="text-sm font-black text-[#1E1E1E]">
                {isPending
                  ? "—"
                  : `${formatNutritionValue(nutrition.kcal, nutritionLocale)} kcal`}
              </strong>
            </div>
          </div>

          {isPending ? (
            <>
              {/* Keep 7-parameter structure visible with em-dashes — never fabricate values */}
              <div className="grid grid-cols-2 min-[375px]:grid-cols-4 gap-1 text-center font-display tabular-nums opacity-65">
                {["PROTEIN", "CARBS", "FAT", "FIBER"].map((label) => (
                  <div
                    key={label}
                    className="border border-[#1E1E1E]/30 bg-white/80 p-1"
                  >
                    <div className="text-[9px] font-sans font-bold uppercase text-[#555555]">
                      {label}
                    </div>
                    <div className="mt-0.5 text-xs font-black text-[#1E1E1E]/50">
                      —
                    </div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] tabular-nums opacity-65">
                {["SODIUM", "POTASSIUM"].map((label) => (
                  <div
                    key={label}
                    className="flex items-center justify-between border border-[#1E1E1E]/25 bg-white/80 px-2 py-1"
                  >
                    <span className="font-bold text-gray-500">{label}</span>
                    <span className="font-extrabold text-[#1E1E1E]/50">—</span>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border border-dashed border-[#1E1E1E]/35 bg-white px-2.5 py-2">
                <p className="text-[10px] font-medium leading-4 text-[#1E1E1E]/75">
                  {isIndonesian
                    ? `Data lab untuk variasi ${activeVariationMeta.labelEN} (${selectedTier}g) belum tersedia.`
                    : `Lab nutrition data for ${activeVariationMeta.labelEN} (${selectedTier}g) is pending verification.`}
                </p>
                {selectedVariation !== "original" && onSelectVariation && (
                  <button
                    type="button"
                    onClick={() => onSelectVariation("original")}
                    className={`shrink-0 font-mono text-[9px] font-black uppercase underline underline-offset-2 ${labelTextClass} hover:text-[#1E1E1E]`}
                  >
                    {isIndonesian ? "Lihat Original" : "View Original"}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {/* 4-Column Macros Grid */}
              <div className="grid grid-cols-2 min-[375px]:grid-cols-4 gap-1 text-center font-display tabular-nums">
                <div className="border border-[#1E1E1E] bg-white p-1">
                  <div className="text-[9px] font-sans font-bold uppercase text-[#555555]">
                    PROTEIN
                  </div>
                  <div
                    className={`mt-0.5 text-xs font-black ${labelTextClass}`}
                  >
                    {formatNutritionValue(nutrition.protein, nutritionLocale)}g
                  </div>
                </div>
                <div className="border border-[#1E1E1E] bg-white p-1">
                  <div className="text-[9px] font-sans font-bold uppercase text-[#555555]">
                    CARBS
                  </div>
                  <div className="mt-0.5 text-xs font-black text-[#1E1E1E]">
                    {formatNutritionValue(nutrition.carbs, nutritionLocale)}g
                  </div>
                </div>
                <div className="border border-[#1E1E1E] bg-white p-1">
                  <div className="text-[9px] font-sans font-bold uppercase text-[#555555]">
                    FAT
                  </div>
                  <div className="mt-0.5 text-xs font-black text-[#1E1E1E]">
                    {formatNutritionValue(nutrition.fat, nutritionLocale)}g
                  </div>
                </div>
                <div className="border border-[#1E1E1E] bg-white p-1">
                  <div className="text-[9px] font-sans font-bold uppercase text-[#555555]">
                    FIBER
                  </div>
                  <div className="mt-0.5 text-xs font-black text-[#1E1E1E]">
                    {formatNutritionValue(nutrition.fiber, nutritionLocale)}g
                  </div>
                </div>
              </div>

              {/* 2-Column Micros Grid */}
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border border-[#1E1E1E]/40 bg-white px-2 py-1.5">
                  <span className="font-bold text-gray-500">SODIUM</span>
                  <span className="font-extrabold text-[#1E1E1E]">
                    {formatNutritionValue(nutrition.sodium, nutritionLocale)}mg
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border border-[#1E1E1E]/40 bg-white px-2 py-1.5">
                  <span className="font-bold text-gray-500">POTASSIUM</span>
                  <span className="font-extrabold text-[#1E1E1E]">
                    {formatNutritionValue(nutrition.potassium, nutritionLocale)}mg
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
