import React, { useMemo, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { SectionHeader } from "./SectionHeader";
import { NutritionVariationDisplay } from "./NutritionVariationDisplay";
import { MenuGridSkeleton } from "./ui/loading";
import { meals as legacyStaticMeals } from "../data/meals";
import { useCpl } from "../hooks/useCpl";
import { useSiteCopy } from "../hooks/useSiteCopy";
import {
  PROTEIN_TIERS,
  buildNutritionVariationsFromLegacyTiers,
} from "../lib/nutrition";
import { getHallOfPlatesNutrition } from "../lib/hallOfPlatesService";

/**
 * Fallback curated catalog used ONLY when public.hall_of_plates is not yet
 * migrated or temporarily unreachable. Preserves exact verified "original"
 * 5-tier data from src/data/meals.js with null for optional variations
 * (zero fabricated estimates).
 */
const LEGACY_FALLBACK_PLATES = legacyStaticMeals.map((meal, index) => ({
  id: meal.id,
  slug: meal.id,
  name: meal.name,
  desc_ID: meal.descriptionID,
  desc_EN: meal.description,
  badgeLabel: "",
  photoUrl: meal.photo,
  photoPath: null,
  displayOrder: index + 1,
  availableProteinTiers: meal.availableProteinTiers || PROTEIN_TIERS,
  nutritionVariations: buildNutritionVariationsFromLegacyTiers(
    meal.nutritionByTier,
  ),
}));

export function MenuArchiveSection() {
  const {
    language,
    hallOfPlatesItems,
    hallOfPlatesFromDb,
    loadingHallOfPlates,
  } = useCpl();
  const copy = useSiteCopy();
  const isIndonesian = language === "ID";

  const [selectedTiers, setSelectedTiers] = useState({});
  const [selectedVariations, setSelectedVariations] = useState({});

  const plates = useMemo(() => {
    if (hallOfPlatesFromDb) return hallOfPlatesItems;
    return LEGACY_FALLBACK_PLATES;
  }, [hallOfPlatesFromDb, hallOfPlatesItems]);

  return (
    <section
      id="menu"
      className="scroll-mt-20 border-b border-[var(--cpl-border)] bg-[var(--cpl-cream)] py-14 sm:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b-2 border-[#1E1E1E] pb-6 sm:flex-row sm:items-end sm:pb-8">
          <div className="max-w-3xl">
            <SectionHeader
              eyebrow={copy.menu.eyebrow}
              title={copy.menu.title}
              description={copy.menu.tagline}
            />
            <p className="mt-3 max-w-2xl text-xs leading-relaxed text-[var(--cpl-dark-muted)] sm:text-sm">
              {copy.menu.description}
            </p>
          </div>
          {!loadingHallOfPlates && plates.length > 0 && (
            <span className="shrink-0 font-mono text-[11px] font-bold uppercase tracking-wide text-black/55">
              {plates.length} {copy.menu.menuCount}
            </span>
          )}
        </div>

        <div className="mt-8 sm:mt-10">
          {loadingHallOfPlates ? (
            <MenuGridSkeleton className="lg:grid-cols-3" />
          ) : plates.length === 0 ? (
            <p className="border-2 border-dashed border-black/30 bg-white p-10 text-center text-sm text-black/55">
              {copy.menu.empty}
            </p>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-7">
              {plates.map((plate) => {
                const availableTiers =
                  plate.availableProteinTiers || PROTEIN_TIERS;
                const selectedTier = availableTiers.includes(
                  selectedTiers[plate.id],
                )
                  ? selectedTiers[plate.id]
                  : 40;
                const selectedVariation =
                  selectedVariations[plate.id] || "original";
                const nutrition = getHallOfPlatesNutrition(
                  plate,
                  selectedTier,
                  selectedVariation,
                );
                const mealDescription = isIndonesian
                  ? plate.desc_ID || plate.desc_EN || ""
                  : plate.desc_EN || plate.desc_ID || "";
                const hasInteracted = Boolean(
                  selectedTiers[plate.id] || selectedVariations[plate.id],
                );

                return (
                  <article
                    key={plate.id}
                    className="group grid h-full w-full grid-rows-[auto_1fr] overflow-hidden rounded-lg border border-[var(--cpl-border-muted)] bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl"
                  >
                    <div className="relative h-44 overflow-hidden bg-[var(--cpl-cream)] sm:h-56">
                      {plate.photoUrl ? (
                        <img
                          src={plate.photoUrl}
                          alt={`${plate.name} plated meal`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-black/30">
                          <ImageIcon size={28} aria-hidden="true" />
                          <span className="font-mono text-[10px] font-bold uppercase">
                            Clean Plate Lab
                          </span>
                        </div>
                      )}
                      {plate.badgeLabel && (
                        <span className="absolute right-3 top-3 bg-[#8D9B7D] px-3 py-1 font-display text-[10px] font-extrabold uppercase text-white sm:text-xs">
                          {plate.badgeLabel}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col p-5 sm:p-6">
                      <div className="min-h-0 sm:min-h-[3.5rem]">
                        <h3 className="line-clamp-2 font-display text-lg font-extrabold uppercase leading-tight text-[var(--cpl-dark)] sm:text-2xl">
                          {plate.name}
                        </h3>
                      </div>

                      <p className="mt-2.5 line-clamp-3 text-xs leading-5 text-[var(--cpl-dark-muted)] sm:min-h-[4.25rem] sm:leading-6">
                        {mealDescription}
                      </p>

                      <NutritionVariationDisplay
                        mealName={plate.name}
                        availableTiers={availableTiers}
                        selectedTier={selectedTier}
                        onSelectTier={(tier) =>
                          setSelectedTiers((current) => ({
                            ...current,
                            [plate.id]: tier,
                          }))
                        }
                        selectedVariation={selectedVariation}
                        onSelectVariation={(variation) =>
                          setSelectedVariations((current) => ({
                            ...current,
                            [plate.id]: variation,
                          }))
                        }
                        nutrition={nutrition}
                        language={language}
                        hasInteracted={hasInteracted}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
