import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";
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

/**
 * Minimum dishes required for a seamless infinite loop without ever showing
 * the same dish twice in the viewport at once:
 * - Desktop (lg+, 3 visible cards): at least 4 dishes
 * - Tablet (md, 2 visible cards) & Mobile (1 card + next preview): at least 3 dishes
 */
function getMinPlatesForLoop(viewportWidth) {
  if (viewportWidth >= 1024) return 4;
  return 3;
}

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
  const [activeIndex, setActiveIndex] = useState(0);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const [minPlatesForLoop, setMinPlatesForLoop] = useState(() =>
    typeof window !== "undefined" ? getMinPlatesForLoop(window.innerWidth) : 4,
  );

  const trackRef = useRef(null);
  const activeIndexRef = useRef(0);
  const lastClientWidthRef = useRef(0);
  const isInternalJumpRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const targetRawIndexRef = useRef(null);
  const settleTimerRef = useRef(null);

  const plates = useMemo(() => {
    if (hallOfPlatesFromDb) return hallOfPlatesItems;
    return LEGACY_FALLBACK_PLATES;
  }, [hallOfPlatesFromDb, hallOfPlatesItems]);

  const isLoopEnabled = plates.length >= minPlatesForLoop;

  // Build 3 visual copies ([before, canonical, after]) when looping is enabled,
  // or a single non-duplicated set when there are too few dishes to loop cleanly.
  const renderedSlides = useMemo(() => {
    if (!isLoopEnabled) {
      return plates.map((plate, index) => ({
        plate,
        originalIndex: index,
        copyIndex: 1,
        isClone: false,
        key: plate.id,
      }));
    }

    const slides = [];
    for (let copyIndex = 0; copyIndex < 3; copyIndex += 1) {
      for (let index = 0; index < plates.length; index += 1) {
        const plate = plates[index];
        slides.push({
          plate,
          originalIndex: index,
          copyIndex,
          isClone: copyIndex !== 1,
          key: `copy-${copyIndex}-${plate.id}`,
        });
      }
    }
    return slides;
  }, [isLoopEnabled, plates]);

  // Keep viewport-based loop threshold accurate across window resizes.
  useEffect(() => {
    const handleViewportResize = () => {
      setMinPlatesForLoop(getMinPlatesForLoop(window.innerWidth));
    };
    window.addEventListener("resize", handleViewportResize);
    return () => window.removeEventListener("resize", handleViewportResize);
  }, []);

  // Keep cloned slide buttons clickable via pointer/touch, but excluded from
  // keyboard Tab order so keyboard & screen-reader users only traverse canonical slides.
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !isLoopEnabled) return;

    const cloneControls = track.querySelectorAll(
      '[data-carousel-clone="true"] button, [data-carousel-clone="true"] a',
    );
    cloneControls.forEach((control) => {
      control.setAttribute("tabindex", "-1");
    });
  }, [isLoopEnabled, plates.length, selectedTiers, selectedVariations]);

  const getLoopMetrics = useCallback(() => {
    const track = trackRef.current;
    const n = plates.length;
    if (!track || n === 0) return null;

    const cards = Array.from(track.children);
    if (cards.length === 0) return null;

    const firstOffset = cards[0].offsetLeft;
    const offsets = cards.map((card) => card.offsetLeft - firstOffset);
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);

    if (!isLoopEnabled || cards.length < n * 3) {
      const cardStep =
        offsets.length > 1 ? Math.max(1, offsets[1] - offsets[0]) : track.clientWidth;
      return {
        track,
        cards,
        offsets,
        n,
        maxScroll,
        looping: false,
        copy1Start: 0,
        copy2Start: maxScroll,
        setWidth: 0,
        cardStep,
      };
    }

    const copy1Start = offsets[n];
    const copy2Start = offsets[n * 2];
    const setWidth = copy2Start - copy1Start;
    const cardStep =
      n > 1 ? Math.max(1, offsets[n + 1] - offsets[n]) : Math.max(1, setWidth);

    return {
      track,
      cards,
      offsets,
      n,
      maxScroll,
      looping: setWidth > 0,
      copy1Start,
      copy2Start,
      setWidth,
      cardStep,
    };
  }, [isLoopEnabled, plates.length]);

  const jumpWithoutSnap = useCallback((track, targetLeft) => {
    isInternalJumpRef.current = true;
    const previousSnap = track.style.scrollSnapType;
    track.style.scrollSnapType = "none";
    track.scrollLeft = targetLeft;
    // Flush layout before re-enabling scroll-snap so the browser never animates or fights the jump.
    void track.offsetLeft;
    track.style.scrollSnapType = previousSnap;
    window.requestAnimationFrame(() => {
      isInternalJumpRef.current = false;
    });
  }, []);

  const findClosestRawIndex = useCallback((offsets, scrollLeft) => {
    let closest = 0;
    let minDistance = Infinity;
    for (let index = 0; index < offsets.length; index += 1) {
      const distance = Math.abs(offsets[index] - scrollLeft);
      if (distance < minDistance) {
        minDistance = distance;
        closest = index;
      }
    }
    return closest;
  }, []);

  const normalizeLoopPosition = useCallback(() => {
    const metrics = getLoopMetrics();
    if (!metrics || !metrics.looping) return;

    const { track, copy1Start, copy2Start, setWidth } = metrics;
    const currentLeft = track.scrollLeft;

    if (currentLeft < copy1Start - 2) {
      jumpWithoutSnap(track, currentLeft + setWidth);
    } else if (currentLeft >= copy2Start - 2) {
      jumpWithoutSnap(track, currentLeft - setWidth);
    }
  }, [getLoopMetrics, jumpWithoutSnap]);

  const syncCarouselState = useCallback(() => {
    const metrics = getLoopMetrics();
    if (!metrics) return;

    const { track, offsets, n, maxScroll, looping, copy1Start, copy2Start, setWidth, cardStep } =
      metrics;
    let currentLeft = track.scrollLeft;

    // Immediate outer-edge guardrail for continuous fast drags/trackpad flings:
    // keeps the user inside valid visual slides so they never hit a blank wall.
    if (looping && !isInternalJumpRef.current && !isProgrammaticScrollRef.current) {
      const edgeThreshold = Math.min(cardStep, setWidth / 2);
      if (currentLeft < edgeThreshold) {
        currentLeft += setWidth;
        jumpWithoutSnap(track, currentLeft);
      } else if (currentLeft > maxScroll - edgeThreshold) {
        currentLeft -= setWidth;
        jumpWithoutSnap(track, currentLeft);
      }
    }

    if (looping) {
      setCanScrollPrev(true);
      setCanScrollNext(true);
    } else {
      setCanScrollPrev(currentLeft > 2);
      setCanScrollNext(maxScroll > 2 && currentLeft < maxScroll - 2);
    }

    const closestRaw = findClosestRawIndex(offsets, currentLeft);
    const canonicalIndex = ((closestRaw % n) + n) % n;
    activeIndexRef.current = canonicalIndex;
    setActiveIndex(canonicalIndex);

    // Schedule loop normalization once smooth/momentum scrolling settles.
    if (looping && !isInternalJumpRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
        targetRawIndexRef.current = null;
        if (track.scrollLeft < copy1Start - 2 || track.scrollLeft >= copy2Start - 2) {
          normalizeLoopPosition();
        }
      }, 140);
    }
  }, [findClosestRawIndex, getLoopMetrics, jumpWithoutSnap, normalizeLoopPosition]);

  // Anchor track silently to the canonical slide before paint when loop mode or dish count changes.
  useLayoutEffect(() => {
    if (loadingHallOfPlates || plates.length === 0) return;

    const metrics = getLoopMetrics();
    if (!metrics) return;

    const safeIndex = Math.min(activeIndexRef.current, plates.length - 1);
    activeIndexRef.current = safeIndex;
    setActiveIndex(safeIndex);

    const anchorRawIndex = metrics.looping ? plates.length + safeIndex : safeIndex;
    const anchorLeft = metrics.offsets[anchorRawIndex] ?? 0;

    jumpWithoutSnap(metrics.track, anchorLeft);
    lastClientWidthRef.current = metrics.track.clientWidth;

    if (metrics.looping) {
      setCanScrollPrev(true);
      setCanScrollNext(true);
    } else {
      setCanScrollPrev(anchorLeft > 2);
      setCanScrollNext(metrics.maxScroll > 2 && anchorLeft < metrics.maxScroll - 2);
    }
  }, [getLoopMetrics, isLoopEnabled, jumpWithoutSnap, loadingHallOfPlates, plates.length]);

  // Keep scroll alignment stable on horizontal container resize and listen for native scrollend.
  useEffect(() => {
    if (loadingHallOfPlates || plates.length === 0) return undefined;

    const track = trackRef.current;
    if (!track) return undefined;

    const handleScrollEnd = () => {
      window.clearTimeout(settleTimerRef.current);
      isProgrammaticScrollRef.current = false;
      targetRawIndexRef.current = null;
      normalizeLoopPosition();
    };

    const handleTrackResize = () => {
      const currentWidth = track.clientWidth;
      if (Math.abs(currentWidth - lastClientWidthRef.current) <= 1) {
        return;
      }
      lastClientWidthRef.current = currentWidth;
      const metrics = getLoopMetrics();
      if (!metrics) return;

      const safeIndex = Math.min(activeIndexRef.current, metrics.n - 1);
      const anchorRawIndex = metrics.looping ? metrics.n + safeIndex : safeIndex;
      const anchorLeft = metrics.offsets[anchorRawIndex] ?? 0;
      jumpWithoutSnap(metrics.track, anchorLeft);
      syncCarouselState();
    };

    track.addEventListener("scrollend", handleScrollEnd);

    let observer;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(handleTrackResize);
      observer.observe(track);
    }
    window.addEventListener("resize", handleTrackResize);

    return () => {
      window.clearTimeout(settleTimerRef.current);
      track.removeEventListener("scrollend", handleScrollEnd);
      window.removeEventListener("resize", handleTrackResize);
      observer?.disconnect();
    };
  }, [
    getLoopMetrics,
    jumpWithoutSnap,
    loadingHallOfPlates,
    normalizeLoopPosition,
    plates.length,
    syncCarouselState,
  ]);

  const scrollCarousel = useCallback(
    (direction) => {
      const metrics = getLoopMetrics();
      if (!metrics) return;

      const { track, offsets, n, maxScroll, looping, setWidth } = metrics;
      const prefersReducedMotion =
        typeof window !== "undefined"
        && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const behavior = prefersReducedMotion ? "auto" : "smooth";

      if (!looping) {
        const currentLeft = track.scrollLeft;
        if (direction > 0) {
          const nextOffset = offsets.find((offset) => offset > currentLeft + 4);
          const targetLeft =
            nextOffset !== undefined ? Math.min(nextOffset, maxScroll) : maxScroll;
          track.scrollTo({ left: targetLeft, behavior });
        } else {
          let prevOffset;
          for (let index = offsets.length - 1; index >= 0; index -= 1) {
            if (offsets[index] < currentLeft - 4) {
              prevOffset = offsets[index];
              break;
            }
          }
          const targetLeft = prevOffset !== undefined ? Math.max(0, prevOffset) : 0;
          track.scrollTo({ left: targetLeft, behavior });
        }
        return;
      }

      let currentLeft = track.scrollLeft;
      let baseRawIndex =
        isProgrammaticScrollRef.current && targetRawIndexRef.current !== null
          ? targetRawIndexRef.current
          : findClosestRawIndex(offsets, currentLeft);

      let nextRawIndex = baseRawIndex + direction;

      // If rapid clicking pushes past the scrollable outer copy bounds,
      // silently recenter by 1 cycle first so scrollTo never clamps at the edge.
      if (nextRawIndex < 1) {
        currentLeft += setWidth;
        jumpWithoutSnap(track, currentLeft);
        nextRawIndex += n;
      } else if (
        nextRawIndex >= offsets.length
        || offsets[nextRawIndex] > maxScroll - 2
      ) {
        currentLeft -= setWidth;
        jumpWithoutSnap(track, currentLeft);
        nextRawIndex -= n;
      }

      isProgrammaticScrollRef.current = true;
      targetRawIndexRef.current = nextRawIndex;

      const targetLeft = offsets[nextRawIndex];
      if (behavior === "auto" || Math.abs(targetLeft - track.scrollLeft) < 1) {
        jumpWithoutSnap(track, targetLeft);
        isProgrammaticScrollRef.current = false;
        targetRawIndexRef.current = null;
        normalizeLoopPosition();
        syncCarouselState();
      } else {
        track.scrollTo({ left: targetLeft, behavior: "smooth" });
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
          targetRawIndexRef.current = null;
          normalizeLoopPosition();
        }, 450);
      }
    },
    [
      findClosestRawIndex,
      getLoopMetrics,
      jumpWithoutSnap,
      normalizeLoopPosition,
      syncCarouselState,
    ],
  );

  const handleTrackKeyDown = useCallback(
    (event) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        scrollCarousel(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        scrollCarousel(-1);
      }
    },
    [scrollCarousel],
  );

  const progressThumbWidth =
    plates.length > 0 ? Math.max(12, 100 / plates.length) : 100;
  const progressThumbOffset =
    plates.length > 1
      ? (activeIndex / (plates.length - 1)) * (100 - progressThumbWidth)
      : 0;

  return (
    <section
      id="menu"
      className="scroll-mt-20 overflow-x-clip border-b border-[var(--cpl-border)] bg-[var(--cpl-cream)] py-14 sm:py-24"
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
            <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
              <div className="text-left sm:text-right">
                <span className="block font-mono text-[11px] font-bold uppercase tracking-wide text-black/55">
                  {plates.length} {copy.menu.menuCount}
                </span>
                <span className="mt-0.5 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#6B7860]">
                  {String(activeIndex + 1).padStart(2, "0")} /{" "}
                  {String(plates.length).padStart(2, "0")}
                </span>
              </div>

              <div
                className="flex items-center gap-2"
                role="group"
                aria-label={
                  isIndonesian
                    ? "Navigasi karusel The Hall of Plates"
                    : "The Hall of Plates carousel navigation"
                }
              >
                <button
                  type="button"
                  onClick={() => scrollCarousel(-1)}
                  disabled={!canScrollPrev}
                  aria-label={
                    isIndonesian ? "Menu sebelumnya" : "Previous dishes"
                  }
                  className="grid size-11 place-items-center border-2 border-[#1E1E1E] bg-white text-[#1E1E1E] shadow-[2px_2px_0_#1E1E1E] transition-colors hover:bg-[#E1ECD3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollCarousel(1)}
                  disabled={!canScrollNext}
                  aria-label={
                    isIndonesian ? "Menu berikutnya" : "Next dishes"
                  }
                  className="grid size-11 place-items-center border-2 border-[#1E1E1E] bg-[#1E1E1E] text-white shadow-[2px_2px_0_#8D9B7D] transition-colors hover:bg-[#6B7860] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-8 sm:mt-10">
          {loadingHallOfPlates ? (
            <MenuGridSkeleton count={3} mobileCarousel className="lg:grid-cols-3" />
          ) : plates.length === 0 ? (
            <p className="border-2 border-dashed border-black/30 bg-white p-10 text-center text-sm text-black/55">
              {copy.menu.empty}
            </p>
          ) : (
            <div
              role="region"
              aria-roledescription="carousel"
              aria-label={copy.menu.title}
            >
              <div
                ref={trackRef}
                tabIndex={0}
                onScroll={syncCarouselState}
                onKeyDown={handleTrackKeyDown}
                aria-label={
                  isIndonesian
                    ? "Daftar horizontal The Hall of Plates"
                    : "The Hall of Plates horizontal showcase"
                }
                className="-mx-4 flex snap-x snap-mandatory scroll-pl-4 flex-nowrap gap-4 overflow-x-auto overscroll-x-contain px-4 pb-5 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-offset-2 md:-mx-3 md:scroll-pl-3 md:gap-6 md:px-3 lg:gap-7"
              >
                {renderedSlides.map(({ plate, originalIndex, isClone, key }) => {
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
                  const isBoundarySlide =
                    originalIndex < 3 || originalIndex >= plates.length - 3;

                  return (
                    <article
                      key={key}
                      data-carousel-clone={isClone ? "true" : undefined}
                      aria-hidden={isClone ? "true" : undefined}
                      aria-roledescription={isClone ? undefined : "slide"}
                      aria-label={
                        isClone
                          ? undefined
                          : `${originalIndex + 1} / ${plates.length}: ${plate.name}`
                      }
                      className="group grid h-full min-w-0 flex-[0_0_calc(100%-3rem)] snap-start grid-rows-[auto_1fr] overflow-hidden rounded-lg border border-[var(--cpl-border-muted)] bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl sm:flex-[0_0_calc(100%-5rem)] md:flex-[0_0_calc((100%-1.5rem)/2)] lg:flex-[0_0_calc((100%-3.5rem)/3)]"
                    >
                      <div className="relative h-44 overflow-hidden bg-[var(--cpl-cream)] sm:h-56">
                        {plate.photoUrl ? (
                          <img
                            src={plate.photoUrl}
                            alt={isClone ? "" : `${plate.name} plated meal`}
                            loading={isBoundarySlide ? "eager" : "lazy"}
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

              {(isLoopEnabled || canScrollPrev || canScrollNext) && (
                <div className="mt-2 flex items-center justify-between gap-4">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-black/50">
                    {isIndonesian
                      ? "Geser atau gunakan panah untuk menjelajahi semua menu"
                      : "Swipe or use arrows to browse all dishes"}
                  </p>
                  <div
                    aria-hidden="true"
                    className="relative h-1.5 w-28 shrink-0 overflow-hidden bg-[#1E1E1E]/15 sm:w-40"
                  >
                    <div
                      className="absolute top-0 h-full bg-[#1E1E1E] transition-all duration-200"
                      style={{
                        width: `${progressThumbWidth}%`,
                        left: `${progressThumbOffset}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
