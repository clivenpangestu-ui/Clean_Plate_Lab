import React, { useEffect, useRef, useState } from "react";
import { useCpl } from "../hooks/useCpl";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Card } from "./ui/card";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import {
  formatMenuDate,
  formatNutritionValue,
  getMenuNutrition,
  PROTEIN_TIERS,
} from "../lib/menuService";
import { MEAL_VARIATIONS } from "../lib/nutrition";
import { NutritionVariationDisplay } from "./NutritionVariationDisplay";
import { MenuGridSkeleton } from "./ui/loading";
import { getDateInputValueInTimeZone } from "../lib/order";
import { christmas } from "../lib/christmas";

export function ThisWeekMenuSection({ onOpenAdmin, holidayActive = false }) {
  const {
    menuItems,
    language,
    isAdminLoggedIn,
    fetchLatestMenus,
    loadingMenu,
    menuError,
  } = useCpl();
  const [selectedTiers, setSelectedTiers] = useState({});
  const [selectedVariations, setSelectedVariations] = useState({});
  const [activeMenuIndex, setActiveMenuIndex] = useState(0);
  const [today, setToday] = useState(() => getDateInputValueInTimeZone());
  const menuTrackRef = useRef(null);
  const nutritionLocale = language === "ID" ? "id-ID" : "en-US";

  useEffect(() => {
    let timer;
    const syncDate = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const date = getDateInputValueInTimeZone(now);
      setToday(date);
      const nextMidnight = Date.parse(`${date}T00:00:00+08:00`) + 86_400_000;
      timer = window.setTimeout(syncDate, nextMidnight - now.getTime() + 50);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") syncDate();
    };
    syncDate();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const scrollToMenu = (index) => {
    const track = menuTrackRef.current;
    const target = track?.children[index];

    if (!track || !target) return;

    const firstCardOffset = track.firstElementChild?.offsetLeft || 0;

    track.scrollTo({
      left: target.offsetLeft - firstCardOffset,
      behavior: "smooth",
    });
    setActiveMenuIndex(index);
  };

  const handleMenuScroll = (event) => {
    const track = event.currentTarget;
    const cards = Array.from(track.children);

    if (cards.length === 0) return;

    const firstCardOffset = cards[0].offsetLeft;

    const closestIndex = cards.reduce((closest, card, index) => {
      const currentDistance = Math.abs(
        card.offsetLeft - firstCardOffset - track.scrollLeft,
      );
      const closestCard = cards[closest];
      const closestDistance = Math.abs(
        closestCard.offsetLeft - firstCardOffset - track.scrollLeft,
      );

      return currentDistance < closestDistance ? index : closest;
    }, 0);

    setActiveMenuIndex(closestIndex);
  };

  return (
    <section
      id="this-week-menu"
      className={`relative scroll-mt-[74px] overflow-hidden border-b-2 py-16 sm:scroll-mt-[78px] sm:py-24 ${
        holidayActive
          ? "holiday-weekly-section"
          : "border-[#1E1E1E] bg-[#FEFDF9]"
      }`}
    >
      {holidayActive && (
        <span className="holiday-weekly-bough" aria-hidden="true" />
      )}

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div
          className={`mb-8 flex flex-col justify-between gap-6 border-b pb-6 sm:mb-12 sm:pb-8 md:flex-row md:items-end ${
            holidayActive ? "border-[#254435]/20" : "border-[#1E1E1E]/20"
          }`}
        >
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge
                variant="default"
                className={
                  holidayActive
                    ? "border-[#254435]/30 bg-[#E7ECE2] text-[#254435]"
                    : ""
                }
              >
                {language === "ID" ? "MENU MINGGU INI" : "THIS WEEK'S MENU"}
              </Badge>
              {holidayActive && (
                <span className="holiday-weekly-pill">
                  <span
                    className="size-1.5 rounded-full bg-[#783e49]"
                    aria-hidden="true"
                  />
                  {christmas.name} ·{" "}
                  {language === "ID" ? "Edisi Natal" : "Holiday Edition"}
                </span>
              )}
            </div>

            <h2
              className={`font-display text-3xl font-black uppercase tracking-tight sm:text-5xl lg:text-6xl ${
                holidayActive ? "text-[#254435]" : "text-[#1E1E1E]"
              }`}
            >
              {language === "ID" ? "MENU MINGGU INI" : "THIS WEEK'S MENU"}
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#1E1E1E]/70 sm:text-base">
              {language === "ID"
                ? "Pilihan menu tinggi protein yang dimasak segar setiap hari. Pilih kategori protein dan variasi menu untuk melihat spesifikasi nutrisi lengkap."
                : "Freshly prepared high-protein meals cooked daily. Switch protein tiers and meal variations to inspect complete lab nutrition specs."}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={fetchLatestMenus}
              disabled={loadingMenu}
              className={`inline-flex items-center gap-2 border-2 bg-white px-3 py-2 font-mono text-xs font-bold uppercase transition-all active:translate-x-0.5 active:translate-y-0.5 disabled:opacity-50 ${
                holidayActive
                  ? "border-[#254435] text-[#254435] shadow-[3px_3px_0_#254435] hover:bg-[#E7ECE2]"
                  : "border-[#1E1E1E] shadow-[3px_3px_0_#1E1E1E] hover:bg-[#E1ECD3]"
              }`}
              title="Refresh Menu"
            >
              <RefreshCw
                size={14}
                className={
                  loadingMenu
                    ? "animate-spin text-[#6B7860]"
                    : holidayActive
                      ? "text-[#783e49]"
                      : "text-[#6B7860]"
                }
              />
              <span>{loadingMenu ? "Syncing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {/* Menu Cards Grid */}
        {loadingMenu ? (
          <MenuGridSkeleton className="lg:grid-cols-3" mobileCarousel hideImage />
        ) : menuError ? (
          <div
            role="status"
            className="border-2 border-dashed border-[#1E1E1E]/30 bg-white p-8 text-center"
          >
            <p className="font-display text-lg font-extrabold uppercase">
              {language === "ID"
                ? "Menu belum bisa dimuat"
                : "Menu is unavailable"}
            </p>
            <p className="mt-2 text-sm text-gray-600">
              {language === "ID"
                ? "Silakan coba lagi atau hubungi kami lewat WhatsApp untuk menu terbaru."
                : "Please try again or ask us on WhatsApp for the latest menu."}
            </p>
            <Button type="button" onClick={fetchLatestMenus} className="mt-4">
              {language === "ID" ? "Coba lagi" : "Try again"}
            </Button>
          </div>
        ) : menuItems.length === 0 ? (
          <div className="border-2 border-dashed border-[#1E1E1E]/30 bg-white p-8 py-16 text-center">
            <p className="font-mono text-xs font-bold uppercase text-[#6B7860]">
              {language === "ID"
                ? "Menu belum tersedia"
                : "No menu available yet"}
            </p>
            <p className="mt-2 text-sm text-gray-500">
              {language === "ID"
                ? "Menu minggu ini sedang disiapkan."
                : "This week's menu is being prepared."}
            </p>
            {isAdminLoggedIn && onOpenAdmin && (
              <Button onClick={onOpenAdmin} className="mt-4 bg-[#8D9B7D]">
                Buka Admin CMS untuk Tambah Menu
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between gap-4 md:hidden">
              <div>
                <p className="font-mono text-[10px] font-black uppercase tracking-wider text-[#1E1E1E]">
                  {language === "ID"
                    ? "Geser untuk pilih menu"
                    : "Swipe to choose a meal"}
                </p>
                <p className="mt-0.5 font-mono text-[9px] font-bold uppercase text-[#6B7860]">
                  {String(activeMenuIndex + 1).padStart(2, "0")} /{" "}
                  {String(menuItems.length).padStart(2, "0")}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => scrollToMenu(activeMenuIndex - 1)}
                  disabled={activeMenuIndex === 0}
                  aria-label={
                    language === "ID" ? "Menu sebelumnya" : "Previous meal"
                  }
                  className="grid size-11 place-items-center border-2 border-[#1E1E1E] bg-white shadow-[2px_2px_0_#1E1E1E] transition-colors hover:bg-[#E1ECD3] disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
                >
                  <ChevronLeft size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToMenu(activeMenuIndex + 1)}
                  disabled={activeMenuIndex === menuItems.length - 1}
                  aria-label={
                    language === "ID" ? "Menu berikutnya" : "Next meal"
                  }
                  className={`grid size-11 place-items-center border-2 text-white transition-colors disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none ${
                    holidayActive
                      ? "border-[#254435] bg-[#254435] shadow-[2px_2px_0_#d4b984] hover:bg-[#365846]"
                      : "border-[#1E1E1E] bg-[#1E1E1E] shadow-[2px_2px_0_#8D9B7D] hover:bg-[#6B7860]"
                  }`}
                >
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div
              ref={menuTrackRef}
              onScroll={handleMenuScroll}
              aria-label={
                language === "ID"
                  ? "Daftar menu minggu ini"
                  : "This week's meal list"
              }
              className="relative -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-3 lg:gap-8"
            >
              {menuItems.map((meal) => {
                const availableTiers = meal.availableProteinTiers || PROTEIN_TIERS;
                const selectedTier = availableTiers.includes(
                  selectedTiers[meal.id],
                )
                  ? selectedTiers[meal.id]
                  : 40;
                const selectedVariation =
                  selectedVariations[meal.id] || "original";
                const nutrition = getMenuNutrition(
                  meal,
                  selectedTier,
                  selectedVariation,
                );
                const activeVariationMeta =
                  MEAL_VARIATIONS.find((v) => v.key === selectedVariation) ||
                  MEAL_VARIATIONS[0];
                const rawTags =
                  language === "ID"
                    ? meal.tags_ID || meal.tags
                    : meal.tags_EN || meal.tags;
                const staticTags = Array.isArray(rawTags)
                  ? rawTags
                  : rawTags
                    ? [rawTags]
                    : [];
                const tags = [
                  ...staticTags.filter(
                    (tag) => !/(protein|kcal|kkal)/i.test(String(tag)),
                  ),
                  `${selectedTier}g Protein`,
                  ...(selectedVariation !== "original"
                    ? [activeVariationMeta.labelEN]
                    : []),
                  ...(nutrition
                    ? [
                        `${formatNutritionValue(nutrition.kcal, nutritionLocale)} ${language === "ID" ? "Kkal" : "Kcal"}`,
                      ]
                    : []),
                ];
                const description =
                  language === "ID"
                    ? meal.desc_ID || meal.desc_EN || meal.desc || ""
                    : meal.desc_EN || meal.desc_ID || meal.desc || "";
                const hasInteracted = Boolean(
                  selectedTiers[meal.id] || selectedVariations[meal.id],
                );

                return (
                  <Card
                    key={meal.id}
                    className={`group grid h-full min-w-0 flex-[0_0_calc(100%-2rem)] snap-start scroll-ml-4 grid-rows-[auto_1fr] overflow-hidden rounded-none border-2 bg-white transition-all duration-200 hover:-translate-y-1 md:flex-auto md:scroll-ml-0 ${
                      holidayActive
                        ? "holiday-weekly-card"
                        : "border-[#1E1E1E] shadow-[6px_6px_0_#1E1E1E] hover:shadow-[9px_9px_0_#8D9B7D]"
                    }`}
                  >
                    {/* Schedule header */}
                    <div
                      className={`flex min-h-14 flex-wrap items-center justify-between gap-3 border-b-2 px-4 py-3 sm:px-5 ${
                        holidayActive
                          ? "holiday-weekly-card-header"
                          : "border-[#1E1E1E] bg-[#1E1E1E]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          className={`border px-3 py-1 font-mono text-[10px] font-black uppercase tracking-wider ${
                            holidayActive
                              ? "border-[#d4b984]/60 bg-[#f4eddd] text-[#254435] shadow-[2px_2px_0_#d4b984]"
                              : "border-white/25 bg-white text-[#1E1E1E] shadow-[2px_2px_0_#8D9B7D]"
                          }`}
                        >
                          {meal.day ? meal.day.toUpperCase() : meal.code}
                        </div>
                        {meal.menuDate === today && (
                          <span
                            className={`border px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wide ${
                              holidayActive
                                ? "border-[#d4b984] bg-[#783e49] text-[#FFF9EE]"
                                : "border-[#8D9B7D] bg-[#E1ECD3] text-[#1E1E1E]"
                            }`}
                          >
                            {language === "ID" ? "Hari ini" : "Today"}
                          </span>
                        )}
                      </div>
                      {meal.menuDate && (
                        <div
                          className={`inline-flex items-center gap-1.5 font-mono text-[9px] font-black uppercase tracking-wide ${
                            holidayActive ? "text-[#f4eddd]/90" : "text-white/80"
                          }`}
                        >
                          <CalendarDays
                            size={11}
                            aria-hidden="true"
                            className={holidayActive ? "text-[#d4b984]" : ""}
                          />
                          {formatMenuDate(
                            meal.menuDate,
                            language === "ID" ? "id-ID" : "en-GB",
                          )}
                        </div>
                      )}
                    </div>

                    {/* Body Content */}
                    <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <span
                            className={`mb-1 block font-mono text-[9px] font-bold uppercase tracking-widest ${
                              holidayActive ? "text-[#783e49]" : "text-[#6B7860]"
                            }`}
                          >
                            {meal.code || "CPL-MENU"} •{" "}
                            {meal.batch || "BATCH 01"}
                          </span>
                          <h3 className="flex min-h-[3.25rem] items-center line-clamp-2 font-display text-xl font-black uppercase tracking-tight text-[#1E1E1E] sm:text-2xl">
                            {meal.name}
                          </h3>
                        </div>
                        <span
                          className={`mt-4 shrink-0 border px-2.5 py-1 font-mono text-[10px] font-extrabold ${
                            nutrition
                              ? holidayActive
                                ? "border-[#254435] bg-[#f4eddd] text-[#254435]"
                                : "border-[#1E1E1E] bg-[#E1ECD3] text-[#1E1E1E]"
                              : "border-[#1E1E1E]/30 bg-[#FEFDF9] text-[#6B7860]"
                          }`}
                        >
                          {nutrition
                            ? `${formatNutritionValue(nutrition.kcal, nutritionLocale)} KCAL`
                            : "PENDING"}
                        </span>
                      </div>

                      <p className="mt-3 text-xs leading-relaxed text-[#1E1E1E]/80">
                        {description ||
                          "Dibuat dengan spesifikasi nutrisi lengkap tinggi protein."}
                      </p>

                      {/* Tags */}
                      {tags.length > 0 && (
                        <div className="mt-3 flex min-h-[1.75rem] flex-wrap items-center gap-1.5">
                          {tags.map((tag, idx) => (
                            <span
                              key={idx}
                              className="border border-[#1E1E1E]/30 bg-[#FEFDF9] px-2 py-0.5 font-mono text-[10px] font-bold text-[#1E1E1E]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Shared Interactive Tier x Variation Nutrition Selector & 7-Value Display */}
                      <NutritionVariationDisplay
                        mealName={meal.name}
                        availableTiers={availableTiers}
                        selectedTier={selectedTier}
                        onSelectTier={(tier) =>
                          setSelectedTiers((current) => ({
                            ...current,
                            [meal.id]: tier,
                          }))
                        }
                        selectedVariation={selectedVariation}
                        onSelectVariation={(variation) =>
                          setSelectedVariations((current) => ({
                            ...current,
                            [meal.id]: variation,
                          }))
                        }
                        nutrition={nutrition}
                        language={language}
                        hasInteracted={hasInteracted}
                        holidayTheme={holidayActive}
                      />
                    </div>
                  </Card>
                );
              })}
            </div>

            <div className="mt-4 flex items-center justify-center gap-2 md:hidden">
              {menuItems.map((meal, index) => (
                <button
                  key={meal.id}
                  type="button"
                  onClick={() => scrollToMenu(index)}
                  aria-label={`${language === "ID" ? "Tampilkan menu" : "Show meal"} ${index + 1}`}
                  aria-current={index === activeMenuIndex ? "true" : undefined}
                  className="grid min-h-8 min-w-8 place-items-center"
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 transition-all ${
                      index === activeMenuIndex
                        ? holidayActive
                          ? "w-8 bg-[#254435]"
                          : "w-8 bg-[#1E1E1E]"
                        : "w-3 bg-[#1E1E1E]/20"
                    }`}
                  />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
