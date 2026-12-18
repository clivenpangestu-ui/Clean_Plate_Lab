import React, { useEffect, useId, useRef, useState } from "react";
import { campaignActive, quoteOrder } from "../lib/christmas";
import { getServiceDates, getOrderDateError, isServiceDate, kitchenCopy } from "../lib/kitchen";
import { KitchenBreakNotice } from "./KitchenBreakNotice";
import { MealCustomization, MealCustomizationSummary } from "./MealCustomization";
import { buildMealItems, normalizeMealCustomizations } from "../lib/mealCustomization";
import { useCpl } from "../hooks/useCpl";
import { CplLogoImage } from "./CplLogo";
import { DateRangePicker } from "./DateRangePicker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { addons, proteinTiers } from "../data/site";
import { analytics } from "../lib/analytics";
import { readStoredState, writeStoredState } from "../lib/storage";
import {
  getDateInputValueInTimeZone,
  getDefaultOrderStartDate,
  WHATSAPP_NUMBER,
  CENTRAL_KITCHEN_MAPS_LINK,
  buildSimplifiedWhatsAppOrderMessage,
} from "../lib/order";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Link2,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Tag,
  Truck,
  User,
  UtensilsCrossed,
} from "lucide-react";

const TIER_OPTIONS = proteinTiers.map(({ protein, prices }) => ({
  tier: protein,
  prices,
}));
const GOOGLE_MAPS_HOST_PATTERN = /(^|\.)google\.[a-z.]+$/i;
const GOOGLE_MAPS_SHORT_LINK_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);

function isValidGoogleMapsUrl(value) {
  if (!value.trim()) return true;

  try {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    const isGoogleMapsHost =
      GOOGLE_MAPS_HOST_PATTERN.test(hostname) &&
      (hostname.startsWith("maps.") || url.pathname.startsWith("/maps"));
    const isGoogleMapsShortLink =
      GOOGLE_MAPS_SHORT_LINK_HOSTS.has(hostname) &&
      (hostname !== "goo.gl" || url.pathname.startsWith("/maps"));

    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      (isGoogleMapsHost || isGoogleMapsShortLink)
    );
  } catch {
    return false;
  }
}

function formatReadyTime(value) {
  return value.replace(":", ".");
}

function formatOrderDate(value, locale = "id-ID") {
  if (!value) return "-";

  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Makassar",
  }).format(new Date(`${value}T00:00:00+08:00`));
}

function getCateringPeriod(totalDays) {
  if (totalDays >= 24) return "monthly";
  if (totalDays >= 6) return "weekly";
  return "daily";
}

const isDateInput = (value) =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isOrderDraft = (value) =>
  value &&
  TIER_OPTIONS.some((option) => option.tier === value.proteinTier) &&
  (value.startDate === "" || isDateInput(value.startDate)) &&
  (value.endDate === "" || isDateInput(value.endDate)) &&
  [1, 2].includes(value.mealsPerDay) &&
  /^([01]\d|2[0-3]):[0-5]\d$/.test(value.singleMealReadyTime) &&
  Array.isArray(value.addonIds) &&
  value.addonIds.every((id) => addons.some((addon) => addon.id === id)) &&
  ["Self-arranged", "Online-delivery"].includes(value.fulfillment);

export function OrderModal({
  isOpen,
  holidayActive,
  refreshCampaign,
  onClose,
  initialProteinTier = 40,
  initialMealsPerDay = 1,
  hasExplicitInitialValues = false,
}) {
  const { t, language, hasSelectedLanguage } = useCpl();
  const fieldId = useId();
  const [today, setToday] = useState(() => getDateInputValueInTimeZone());
  const defaultStartDate = getDefaultOrderStartDate(today);

  const [storedDraft] = useState(() =>
    readStoredState("order-draft", isOrderDraft),
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [referralCode, setReferralCode] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const paramRef = params.get("ref") || params.get("referral");
      if (paramRef) return paramRef.trim();
    }
    return storedDraft?.referralCode ?? "";
  });
  const [proteinTier, setProteinTier] = useState(
    storedDraft?.proteinTier ?? initialProteinTier,
  );
  const isValidDraftStartDate =
    storedDraft?.dateRangeSelected === true &&
    storedDraft?.startDate &&
    storedDraft.startDate >= defaultStartDate &&
    isServiceDate(storedDraft.startDate);
  const initialStartDate = isValidDraftStartDate
    ? storedDraft.startDate
    : "";

  const isValidDraftEndDate =
    initialStartDate &&
    storedDraft?.endDate &&
    storedDraft.endDate >= initialStartDate &&
    isServiceDate(storedDraft.endDate);
  const initialEndDate = isValidDraftEndDate
    ? storedDraft.endDate
    : "";

  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [mealsPerDay, setMealsPerDay] = useState(
    storedDraft?.mealsPerDay ?? initialMealsPerDay,
  );
  const [singleMealReadyTime, setSingleMealReadyTime] = useState(
    storedDraft?.singleMealReadyTime ?? "12:00",
  );
  const readyTimeMeal1 = mealsPerDay === 1 ? singleMealReadyTime : "12:00";
  const readyTimeMeal2 = "18:00";
  const [mealCustomizations, setMealCustomizations] = useState(() => normalizeMealCustomizations());
  const serviceDates = getServiceDates(startDate, endDate);
  const mealItems = buildMealItems({
    mealsPerDay, singleMealReadyTime, mealCustomizations, proteinTier, serviceDates,
  });
  const toggleCustomization = (index, optionId) => {
    setMealCustomizations((current) => current.map((ids, itemIndex) => {
      if (itemIndex !== index) return ids;
      return ids.includes(optionId)
        ? ids.filter((id) => id !== optionId)
        : [...ids, optionId];
    }));
  };
  const handleSetCustomization = (index, newIds) => {
    setMealCustomizations((current) => current.map((ids, itemIndex) => {
      if (itemIndex !== index) return ids;
      return newIds;
    }));
  };
  const [addonIds, setAddonIds] = useState(storedDraft?.addonIds ?? []);
  const [fulfillment, setFulfillment] = useState(
    storedDraft?.fulfillment ?? "Self-arranged",
  );
  const [cutlery, setCutlery] = useState(
    ["yes", "no"].includes(storedDraft?.cutlery) ? storedDraft.cutlery : "",
  );
  const [address, setAddress] = useState("");
  const [mapsUrl, setMapsUrl] = useState(storedDraft?.mapsUrl ?? "");
  const [submitted, setSubmitted] = useState(null);
  const [priceChanged, setPriceChanged] = useState(false);
  const [errors, setErrors] = useState({});
  const [activeStep, setActiveStep] = useState(1);
  const dialogScrollRef = useRef(null);
  const totalDays = serviceDates.length;
  const hasDateRange = Boolean(startDate && endDate && totalDays > 0);
  const cateringPeriod = getCateringPeriod(totalDays);
  const selectedTier =
    TIER_OPTIONS.find((option) => option.tier === proteinTier) ||
    TIER_OPTIONS[0];
  const selectedPrice = selectedTier.prices[cateringPeriod];
  const selectedAddons = addons.filter((addon) => addonIds.includes(addon.id));
  const addonsPerBox = selectedAddons.reduce(
    (sum, addon) => sum + addon.price,
    0,
  );
  const pricePerBox = selectedPrice + addonsPerBox;
  const totalBoxes = totalDays * mealsPerDay;
  const livePricing = quoteOrder(totalBoxes * pricePerBox, holidayActive);
  const pricing = submitted?.pricing ?? livePricing;
  const totalCost = pricing.total;
  const discountSummary = pricing.discount > 0 && (
    <div className="space-y-1 rounded-lg bg-[#f1f4ea] px-3 py-2 text-xs text-[#274637]">
      <p className="flex justify-between"><span>Subtotal</span><span>Rp {pricing.subtotal.toLocaleString("id-ID")}</span></p>
      <p className="flex justify-between font-semibold"><span>{pricing.campaignName}</span><span>−Rp {pricing.discount.toLocaleString("id-ID")}</span></p>
    </div>
  );
  const isIndonesian = language === "ID";
  const locale = isIndonesian ? "id-ID" : "en-GB";
  const centralKitchenAddress = t("footerCentralKitchen");
  const periodLabels = isIndonesian
    ? { daily: "Harian", weekly: "Mingguan", monthly: "Bulanan" }
    : { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
  const periodLabel = periodLabels[cateringPeriod];
  const orderCopy = isIndonesian
    ? {
        servingsPerDay: "Porsi per hari",
        oneServing: "1 porsi / hari",
        twoServings: "2 porsi / hari",
        sameMenu: "Kedua porsi menggunakan menu harian yang sama.",
        singleSchedule: "Jadwal makan pilihan",
        dualSchedule: "Jadwal makan siang & malam",
        singleScheduleNote: "Pilih jadwal makan siang atau makan malam.",
        scheduleNote:
          "Makan siang siap pukul 12.00 dan makan malam siap pukul 18.00.",
        lunch: "Makan siang",
        dinner: "Makan malam",
        ready: "siap",
        addons: "Ganti Karbo",
        addonsHelp:
          "Paket standar menggunakan nasi putih. Opsi Baby Potato + Jagung menggantikan nasi putih, bukan menambah karbo baru. Biaya ganti karbo dikenakan per meal.",
        addonTotal: "Total ganti karbo",
        fulfillment: "Metode pengambilan / pengiriman",
        cutlery: "Perlu alat makan (cutlery)?",
        cutleryYes: "Ya, perlu alat makan",
        cutleryNo: "Tidak perlu alat makan",
        cutleryHint: "Kami siapkan hanya jika diperlukan.",
        cutleryRequired: "Pilih kebutuhan alat makan.",
        onlineDelivery: "Online Delivery",
        selfArranged: "Ambil Sendiri / Atur Kurir",
        centralKitchen: "Alamat Clean Plate Lab",
        deliveryDestination: "Alamat tujuan",
        selfArrangedNote:
          "Pesanan dapat diambil sendiri atau melalui kurir yang Anda atur dari alamat Clean Plate Lab berikut:",
        weeklyRotation: "Paket katering",
        menuPlan: "Menu plan",
        none: "Tanpa add-on",
        basePrice: "Harga dasar",
        addonsPrice: "Add-on per meal",
        courierNote:
          "Biaya kurir belum termasuk dan dikonfirmasi melalui WhatsApp.",
      }
    : {
        servingsPerDay: "Servings per day",
        oneServing: "1 serving / day",
        twoServings: "2 servings / day",
        sameMenu: "Both servings use the same daily menu.",
        singleSchedule: "Selected meal schedule",
        dualSchedule: "Lunch & dinner schedule",
        singleScheduleNote: "Choose a lunch or dinner schedule.",
        scheduleNote: "Lunch is ready at 12:00 and dinner is ready at 18:00.",
        lunch: "Lunch",
        dinner: "Dinner",
        ready: "ready",
        addons: "Carb swap",
        addonsHelp:
          "The standard meal includes white rice. Baby Potato + Corn replaces the white rice—it is not an additional carb. The carb swap is charged per meal.",
        addonTotal: "Carb swap total",
        fulfillment: "Pickup or delivery method",
        cutlery: "Need cutlery?",
        cutleryYes: "Yes, I need cutlery",
        cutleryNo: "No cutlery needed",
        cutleryHint: "We include it only when needed.",
        cutleryRequired: "Please choose whether you need cutlery.",
        onlineDelivery: "Online Delivery",
        selfArranged: "Self-pickup / Arrange courier",
        centralKitchen: "Clean Plate Lab address",
        deliveryDestination: "Delivery destination",
        selfArrangedNote:
          "Collect the order yourself or arrange a courier to collect it from the following Clean Plate Lab address:",
        weeklyRotation: "Catering plan",
        menuPlan: "Menu plan",
        none: "No add-ons",
        basePrice: "Base price",
        addonsPrice: "Add-ons per meal",
        courierNote:
          "Courier fees are excluded and confirmed through WhatsApp.",
      };
  const fulfillmentOptions = [
    { id: "Self-arranged", label: orderCopy.selfArranged },
    { id: "Online-delivery", label: orderCopy.onlineDelivery },
  ];
  const requiresDeliveryAddress = fulfillment === "Online-delivery";
  const selectedFulfillmentLabel =
    fulfillmentOptions.find((option) => option.id === fulfillment)?.label ||
    fulfillment;
  const selectedAddonNames = selectedAddons.map((addon) =>
    isIndonesian ? addon.nameID : addon.name,
  );
  const scheduleLabel =
    mealsPerDay === 1 ? orderCopy.singleSchedule : orderCopy.dualSchedule;
  const dayCountLabel = isIndonesian
    ? `${totalDays} hari`
    : `${totalDays} ${totalDays === 1 ? "day" : "days"}`;
  const boxCountLabel = isIndonesian
    ? `${totalBoxes} box`
    : `${totalBoxes} ${totalBoxes === 1 ? "box" : "boxes"}`;
  const planString = `${selectedTier.tier}g Protein · ${periodLabel} · ${mealsPerDay}x ${isIndonesian ? "per hari" : "per day"} · Rp ${selectedPrice.toLocaleString("id-ID")} / ${isIndonesian ? "porsi" : "serving"}`;

  useEffect(() => {
    if (
      isOpen &&
      hasExplicitInitialValues &&
      TIER_OPTIONS.some((option) => option.tier === initialProteinTier)
    ) {
      setProteinTier(initialProteinTier);
      setMealsPerDay(initialMealsPerDay === 2 ? 2 : 1);
    }
  }, [
    hasExplicitInitialValues,
    initialMealsPerDay,
    initialProteinTier,
    isOpen,
  ]);

  useEffect(() => {
    if (!isOpen) setActiveStep(1);
  }, [isOpen]);

  useEffect(() => {
    writeStoredState("order-draft", {
      proteinTier,
      startDate,
      endDate,
      dateRangeSelected: hasDateRange,
      mealsPerDay,
      singleMealReadyTime,
      addonIds,
      fulfillment,
      cutlery,
      referralCode,
    });
  }, [
    addonIds,
    endDate,
    hasDateRange,
    fulfillment,
    cutlery,
    mealsPerDay,
    proteinTier,
    referralCode,
    singleMealReadyTime,
    startDate,
  ]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const syncWitaDate = () => {
      const currentWitaDate = getDateInputValueInTimeZone();
      const minStartDate = getDefaultOrderStartDate(currentWitaDate);
      setToday(currentWitaDate);
      setStartDate((current) =>
        current && (current < minStartDate || !isServiceDate(current))
          ? ""
          : current,
      );
      setEndDate((current) =>
        current && (current < minStartDate || !isServiceDate(current))
          ? ""
          : current,
      );
    };

    syncWitaDate();
    const intervalId = window.setInterval(syncWitaDate, 30_000);

    return () => window.clearInterval(intervalId);
  }, [isOpen]);

  const handleStartDateChange = (value) => {
    if (!value) {
      setStartDate("");
      setEndDate("");
      return;
    }
    const minStartDate = getDefaultOrderStartDate(getDateInputValueInTimeZone());
    const nextStartDate =
      value < minStartDate || !isServiceDate(value) ? minStartDate : value;
    setStartDate(nextStartDate);
    setEndDate("");
  };

  const handleEndDateChange = (value) => {
    const minStartDate = getDefaultOrderStartDate(getDateInputValueInTimeZone());
    const effectiveStart =
      !startDate || startDate < minStartDate || !isServiceDate(startDate)
        ? minStartDate
        : startDate;
    setEndDate(!isServiceDate(value) || value < effectiveStart ? effectiveStart : value);
  };

  const toggleAddon = (addonId) => {
    setAddonIds((current) =>
      current.includes(addonId)
        ? current.filter((id) => id !== addonId)
        : [...current, addonId],
    );
  };

  const handleOpenChange = (open) => {
    if (!open) {
      setSubmitted(null);
      setPriceChanged(false);
      setErrors({});
      setActiveStep(1);
      onClose();
    }
  };

  const validateForm = (includeContact = true) => {
    const newErrors = {};

    if (includeContact && !name.trim()) {
      newErrors.name = t("orderNameReqError") || "Nama lengkap wajib diisi";
    }

    const phoneDigits = phone.replace(/\D/g, "");
    if (includeContact && !phone.trim()) {
      newErrors.phone = t("orderPhoneReqError") || "Nomor WhatsApp wajib diisi";
    } else if (includeContact && phoneDigits.length < 10) {
      newErrors.phone =
        t("orderPhoneMinError") ||
        "Nomor WhatsApp minimal 10 digit (contoh: 081234567890)";
    }

    const dateError = getOrderDateError(startDate, endDate, getDateInputValueInTimeZone());
    if (!startDate) newErrors.startDate = t("orderStartDateError");
    if (!endDate) newErrors.endDate = t("orderEndDateError");
    if (dateError === "kitchenClosed") {
      newErrors.startDate = kitchenCopy[language].validation;
    } else if (dateError === "pastDate") {
      newErrors.startDate = t("orderPastDateError");
    } else if (dateError === "invalidRange" && startDate && endDate) {
      newErrors.endDate = t("orderDateRangeError");
    }

    if (requiresDeliveryAddress && !address.trim()) {
      newErrors.address =
        t("orderAddressReqError") || "Alamat pengiriman lengkap wajib diisi";
    }

    if (!cutlery) {
      newErrors.cutlery = orderCopy.cutleryRequired;
    }

    if (
      requiresDeliveryAddress &&
      mapsUrl.trim() &&
      !isValidGoogleMapsUrl(mapsUrl)
    ) {
      newErrors.mapsUrl =
        t("orderMapsInvalidError") || "Masukkan tautan Google Maps yang valid";
    }

    return newErrors;
  };

  const triggerShakeAndScroll = (validationErrors, step = activeStep) => {
    const errorKeys = Object.keys(validationErrors);
    if (errorKeys.length === 0) return;

    const errorPriority = step <= 2
      ? ["startDate", "endDate", "address", "mapsUrl", "cutlery"]
      : ["name", "phone", "startDate", "endDate", "address", "mapsUrl", "cutlery"];
    const firstKey = errorPriority.find((key) => errorKeys.includes(key));

    const elementMap = {
      name: { target: `${fieldId}-name`, group: `${fieldId}-name-group` },
      phone: { target: `${fieldId}-phone`, group: `${fieldId}-phone-group` },
      startDate: { target: `${fieldId}-dates-group`, group: `${fieldId}-dates-group` },
      endDate: { target: `${fieldId}-dates-group`, group: `${fieldId}-dates-group` },
      address: { target: `${fieldId}-address`, group: `${fieldId}-address-group` },
      mapsUrl: { target: `${fieldId}-maps-url`, group: `${fieldId}-maps-url-group` },
      cutlery: { target: `${fieldId}-cutlery-yes`, group: `${fieldId}-cutlery-group` },
    };

    // Apply shake animation to all invalid field groups
    errorKeys.forEach((key) => {
      const groupId = elementMap[key]?.group;
      if (!groupId) return;
      const groupEl = document.getElementById(groupId);
      if (groupEl) {
        groupEl.classList.remove("animate-shake");
        // Force reflow so animation re-triggers reliably
        void groupEl.offsetWidth;
        groupEl.classList.add("animate-shake");
        groupEl.addEventListener(
          "animationend",
          () => groupEl.classList.remove("animate-shake"),
          { once: true },
        );
      }
    });

    // Smoothly scroll up to the first problematic field and focus it
    if (firstKey && elementMap[firstKey]) {
      const targetId = elementMap[firstKey].target;
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        if (typeof targetEl.focus === "function") {
          try {
            targetEl.focus({ preventScroll: true });
          } catch {
            // ignore if element cannot be focused
          }
        }
      }
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();

    if (activeStep !== 3) return;

    const validationErrors = validateForm();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      const errorStep = Object.keys(validationErrors).some((key) =>
        ["startDate", "endDate", "address", "mapsUrl", "cutlery"].includes(key),
      ) ? 1 : 3;
      setActiveStep(errorStep);
      setTimeout(() => {
        triggerShakeAndScroll(validationErrors, errorStep);
      }, 30);
      return;
    }

    setErrors({});

    const finalPricing = quoteOrder(totalBoxes * pricePerBox, campaignActive());
    if (finalPricing.total !== livePricing.total) {
      refreshCampaign();
      setPriceChanged(true);
      return;
    }
    setPriceChanged(false);
    const message = buildWhatsAppMessage();
    setSubmitted({ pricing, message });
    writeStoredState("last-order-pricing", { ...pricing, totalBoxes, pricePerBox, submittedAt: new Date().toISOString() });
    analytics.whatsappClicked({
      proteinTier,
      cateringPeriod,
      totalDays,
      mealsPerDay,
      totalBoxes,
      totalCost,
      hasReferral: Boolean(referralCode.trim()),
    });

    const whatsappUrl = `https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");

    void import("canvas-confetti").then(({ default: confetti }) => {
      confetti({
        particleCount: 120,
        spread: 80,
        origin: { y: 0.6 },
        colors: ["#8D9B7D", "#1E1E1E", "#FEFDF9"],
      });
    }).catch(() => {});
  };

  const handleReset = () => {
    setSubmitted(null);
    setPriceChanged(false);
    setErrors({});
    setActiveStep(1);
    onClose();
  };

  const buildWhatsAppMessage = () => {
    return buildSimplifiedWhatsAppOrderMessage({
      customerName: name,
      phone,
      referralCode: referralCode.trim(),
      proteinTier: selectedTier.tier,
      startDate,
      endDate,
      totalDays,
      totalBoxes,
      mealsPerDay,
      singleMealReadyTime,
      readyTimeMeal1,
      readyTimeMeal2,
      mealItems,
      selectedAddons,
      fulfillment,
      cutlery,
      address,
      mapsUrl,
      selectedPrice,
      pricing,
      totalCost,
      centralKitchenAddress,
    });
  };

  const handleReopenWhatsApp = () => {
    const message = submitted.message;
    const whatsappUrl = `https://api.whatsapp.com/send?phone=${WHATSAPP_NUMBER}&text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  };

  const datePickerOpenRef = useRef(false);
  const stepLabels = isIndonesian
    ? ["Atur jadwal", "Pilih paket", "Periksa pesanan"]
    : ["Set your schedule", "Choose a plan", "Review your order"];

  const goToStep = (step) => {
    setActiveStep(step);
    dialogScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
  };

  const handleNextStep = () => {
    const validationErrors = validateForm(false);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setTimeout(() => triggerShakeAndScroll(validationErrors), 30);
      return;
    }
    setErrors({});
    goToStep(activeStep + 1);
  };

  return (
    <Dialog open={isOpen && hasSelectedLanguage} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={dialogScrollRef}
        aria-describedby={undefined}
        style={{ width: activeStep === 3 ? "min(calc(100vw - 1rem), 44rem)" : "min(calc(100vw - 1rem), 62rem)", maxWidth: "none" }}
        onPointerDownOutside={(event) => {
          if (
            datePickerOpenRef.current ||
            event.target?.closest?.("[data-cpl-datepicker]")
          ) {
            event.preventDefault();
          }
        }}
        onFocusOutside={(event) => {
          if (
            datePickerOpenRef.current ||
            event.target?.closest?.("[data-cpl-datepicker]")
          ) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (
            datePickerOpenRef.current ||
            event.target?.closest?.("[data-cpl-datepicker]")
          ) {
            event.preventDefault();
          }
        }}
        className="max-h-[calc(100dvh-1rem)] overflow-x-hidden overflow-y-auto rounded-[24px] border border-black/10 bg-[#FEFDF9] p-0 text-[#1E1E1E] shadow-2xl sm:max-h-[calc(100dvh-1.5rem)] sm:rounded-[32px] [&>button]:right-3 [&>button]:top-3 [&>button]:z-30 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center [&>button]:rounded-full [&>button]:border-2 [&>button]:border-white/70 [&>button]:bg-white [&>button]:p-0 [&>button]:text-[#1E1E1E] [&>button]:opacity-100 [&>button]:shadow-[0_8px_24px_rgba(0,0,0,0.28)] [&>button]:transition-[transform,background-color,box-shadow] [&>button:hover]:scale-105 [&>button:hover]:bg-[#E1ECD3] [&>button:active]:scale-95 [&>button:focus-visible]:ring-2 [&>button:focus-visible]:ring-[#C8D8B8] [&>button:focus-visible]:ring-offset-2 [&>button:focus-visible]:ring-offset-[#1E1E1E] sm:[&>button]:right-4 sm:[&>button]:top-4"
      >
        {!submitted ? (
          <form noValidate onSubmit={handleSubmit} className="min-w-0">
            <DialogHeader className="relative mx-3 mt-3 overflow-hidden rounded-[22px] border-0 bg-[#1E1E1E] py-3.5 pl-5 pr-14 text-left shadow-[0_14px_32px_rgba(30,30,30,0.18)] sm:mx-4 sm:mt-4 sm:rounded-[26px] sm:py-4 sm:pl-7 sm:pr-20">
              <div
                className="absolute inset-y-0 right-0 hidden w-40 border-l border-white/10 sm:block"
                aria-hidden="true"
              >
                <div className="grid h-full grid-cols-5 opacity-20">
                  {Array.from({ length: 15 }).map((_, index) => (
                    <span
                      key={index}
                      className="border-b border-r border-white/30"
                    />
                  ))}
                </div>
              </div>

              <div className="relative flex items-center gap-2.5">
                <CplLogoImage
                  size={36}
                  className="border-white/40 shadow-none"
                />
                <div className="min-w-0">
                  <p className="font-display text-[9px] font-bold uppercase tracking-wide text-[#C8D8B8] sm:text-[10px]">
                    CPL Makassar · Order
                  </p>
                  <DialogTitle className="mt-1 font-display text-lg font-black uppercase leading-tight text-white sm:text-2xl">
                    {isIndonesian ? "Rakit Meal Plan" : "Build Your Meal Plan"}
                  </DialogTitle>
                </div>
              </div>
            </DialogHeader>

            <div className="px-4 pt-3 sm:px-7 sm:pt-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#6B7860]">
                  {isIndonesian ? "Langkah" : "Step"} {activeStep} / 3
                </p>
                <p className="font-display text-xs font-extrabold uppercase text-[#1E1E1E]">
                  {stepLabels[activeStep - 1]}
                </p>
              </div>
              <div
                role="progressbar"
                aria-label={isIndonesian ? "Progres pemesanan" : "Order progress"}
                aria-valuemin={1}
                aria-valuemax={3}
                aria-valuenow={activeStep}
                className="grid grid-cols-3 gap-1.5"
              >
                {stepLabels.map((label, index) => (
                  <span
                    key={label}
                    className={`h-1.5 rounded-full transition-colors duration-200 motion-reduce:transition-none ${index < activeStep ? "bg-[#1E1E1E]" : "bg-[#1E1E1E]/10"}`}
                  />
                ))}
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center font-display text-[9px] font-bold uppercase leading-tight sm:text-[10px]">
                {stepLabels.map((label, index) => (
                  <span key={label} className={index + 1 === activeStep ? "text-[#1E1E1E]" : "text-[#6B7860]"}>
                    {label}
                  </span>
                ))}
              </div>
            </div>

            <div className={`grid min-w-0 gap-5 px-4 pb-6 pt-4 sm:px-7 sm:pb-7 lg:gap-7 ${activeStep === 2 ? "lg:grid-cols-[minmax(0,1fr)_17.5rem]" : activeStep === 3 ? "mx-auto w-full max-w-[40rem] lg:grid-cols-1" : "lg:grid-cols-1"}`}>
              <div className={`min-w-0 space-y-5 ${activeStep === 1 ? "hidden" : ""}`}>
                {activeStep === 2 && (
                  <div className="relative overflow-hidden rounded-2xl bg-[#1E1E1E] text-white">
                    <img src="/images/chicken_teriyaki.webp" alt="Chicken Teriyaki Clean Plate Lab" className="absolute inset-0 h-full w-full object-cover opacity-55" />
                    <div className="relative flex min-h-36 flex-col justify-end bg-gradient-to-r from-[#1E1E1E]/90 via-[#1E1E1E]/55 to-transparent p-5 sm:min-h-44 sm:p-6">
                      <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[#C8D8B8]">Clean Plate Lab</p>
                      <p className="mt-2 max-w-64 font-display text-xl font-black uppercase leading-tight sm:text-2xl">
                        {isIndonesian ? "Paket sesuai targetmu." : "Built for your goals."}
                      </p>
                      <p className="mt-1.5 max-w-64 text-[10px] leading-4 text-white/80">
                        {isIndonesian ? "Menu berganti setiap hari. Target proteinmu tetap jelas." : "The menu changes daily. Your protein target stays clear."}
                      </p>
                    </div>
                  </div>
                )}
                <section aria-labelledby={`${fieldId}-contact-title`} className={activeStep === 3 ? "" : "hidden"}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><User size={13} /></span>
                    <h3
                      id={`${fieldId}-contact-title`}
                      className="min-w-0 font-display text-xs font-extrabold uppercase"
                    >
                      {t("orderCustomerDetails")}
                    </h3>
                    <span className="h-px flex-1 min-w-[8px] bg-[#1E1E1E]/15" />
                  </div>

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    <div id={`${fieldId}-name-group`} className="min-w-0 space-y-1.5 transition-transform">
                      <label
                        htmlFor={`${fieldId}-name`}
                        className="block font-display text-[10px] font-bold uppercase text-[#4D4D4D]"
                      >
                        {t("orderName")}
                      </label>
                      <div className="relative">
                        <User
                          size={15}
                          className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 transition-colors ${errors.name ? "text-[#C93B2B]" : "text-[#6B7860]"}`}
                        />
                        <Input
                          id={`${fieldId}-name`}
                          type="text"
                          autoComplete="name"
                          value={name}
                          onChange={(event) => {
                            const val = event.target.value;
                            setName(val);
                            if (errors.name && val.trim()) {
                              setErrors((prev) => ({
                                ...prev,
                                name: undefined,
                              }));
                            }
                          }}
                          placeholder="Alex Pratama"
                          className={`h-11 w-full max-w-full min-w-0 rounded-lg pl-9 pr-3 font-sans text-xs font-semibold transition-all duration-200 ${
                            errors.name
                              ? "border-2 border-[#C93B2B] bg-[#FDF5F5] text-[#1E1E1E] focus-visible:ring-2 focus-visible:ring-[#C93B2B]/20"
                              : "border-[#1E1E1E]/25 bg-white"
                          }`}
                        />
                        {errors.name && (
                          <div
                            role="alert"
                            className="absolute left-0 top-full z-20 mt-1.5 flex max-w-full items-center gap-1.5 rounded-lg border border-[#F4C4BF] bg-[#FFF5F4] px-3 py-1.5 font-sans text-[11px] font-bold text-[#8A1F17] shadow-[0_4px_16px_rgba(201,59,43,0.18)] animate-in fade-in slide-in-from-top-1"
                          >
                            <AlertCircle
                              size={13}
                              className="shrink-0 text-[#C93B2B]"
                            />
                            <span className="leading-tight">{errors.name}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div id={`${fieldId}-phone-group`} className="min-w-0 space-y-1.5 transition-transform">
                      <label
                        htmlFor={`${fieldId}-phone`}
                        className="block font-display text-[10px] font-bold uppercase text-[#4D4D4D]"
                      >
                        {t("orderPhone")}
                      </label>
                      <div className="relative">
                        <Phone
                          size={15}
                          className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 transition-colors ${errors.phone ? "text-[#C93B2B]" : "text-[#6B7860]"}`}
                        />
                        <Input
                          id={`${fieldId}-phone`}
                          type="tel"
                          autoComplete="tel"
                          inputMode="tel"
                          value={phone}
                          onChange={(event) => {
                            const val = event.target.value;
                            setPhone(val);
                            if (
                              errors.phone &&
                              val.replace(/\D/g, "").length >= 10
                            ) {
                              setErrors((prev) => ({
                                ...prev,
                                phone: undefined,
                              }));
                            }
                          }}
                          placeholder={
                            t("orderPhonePlaceholder") || "0812 3456 7890"
                          }
                          className={`h-11 w-full max-w-full min-w-0 rounded-lg pl-9 pr-3 font-sans text-xs font-semibold transition-all duration-200 ${
                            errors.phone
                              ? "border-2 border-[#C93B2B] bg-[#FDF5F5] text-[#1E1E1E] focus-visible:ring-2 focus-visible:ring-[#C93B2B]/20"
                              : "border-[#1E1E1E]/25 bg-white"
                          }`}
                        />
                        {errors.phone && (
                          <div
                            role="alert"
                            className="absolute left-0 top-full z-20 mt-1.5 flex max-w-full items-center gap-1.5 rounded-lg border border-[#F4C4BF] bg-[#FFF5F4] px-3 py-1.5 font-sans text-[11px] font-bold text-[#8A1F17] shadow-[0_4px_16px_rgba(201,59,43,0.18)] animate-in fade-in slide-in-from-top-1"
                          >
                            <AlertCircle
                              size={13}
                              className="shrink-0 text-[#C93B2B]"
                            />
                            <span className="leading-tight">
                              {errors.phone}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 min-w-0 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={`${fieldId}-referral`}
                        className="block font-display text-[10px] font-bold uppercase text-[#4D4D4D]"
                      >
                        {t("orderReferralCode") || "Kode Referral"}
                      </label>
                      <span className="font-sans text-[10px] text-[#6B7860]/70">
                        {isIndonesian ? "Opsional" : "Optional"}
                      </span>
                    </div>
                    <div className="relative">
                      <Tag
                        size={15}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7860]"
                      />
                      <Input
                        id={`${fieldId}-referral`}
                        type="text"
                        autoComplete="off"
                        value={referralCode}
                        onChange={(event) =>
                          setReferralCode(event.target.value)
                        }
                        placeholder={
                          t("orderReferralPlaceholder") ||
                          "Masukkan kode referral (jika ada)"
                        }
                        className="h-11 w-full max-w-full min-w-0 rounded-lg border-[#1E1E1E]/25 bg-white pl-9 pr-3 font-sans text-xs font-semibold transition-all duration-200 placeholder:font-normal placeholder:text-[#1E1E1E]/40"
                      />
                    </div>
                  </div>
                </section>

                <section aria-labelledby={`${fieldId}-protein-title`} className={activeStep === 2 ? "" : "hidden"}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><UtensilsCrossed size={13} /></span>
                    <h3
                      id={`${fieldId}-protein-title`}
                      className="min-w-0 font-display text-xs font-extrabold uppercase"
                    >
                      {t("orderProteinTier")}
                    </h3>
                    <span className="h-px flex-1 min-w-[8px] bg-[#1E1E1E]/15" />
                  </div>

                  <div
                    className="grid grid-cols-3 gap-2 sm:grid-cols-5"
                    role="radiogroup"
                    aria-label={t("orderProteinTier")}
                  >
                    {TIER_OPTIONS.map((option, optionIndex) => {
                      const isSelected = proteinTier === option.tier;

                      return (
                        <button
                          key={option.tier}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          aria-label={`${option.tier}g protein`}
                          onClick={() => {
                            setProteinTier(option.tier);
                            analytics.proteinTierSelected(option.tier);
                          }}
                          className={`group relative flex min-h-[6.75rem] min-w-0 flex-col overflow-hidden rounded-xl border-2 px-1.5 pb-2 pt-2 text-center transition-[transform,border-color,background-color,box-shadow] motion-reduce:transition-none focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D1954E] focus-visible:ring-offset-2 ${
                            isSelected
                              ? "-translate-y-0.5 border-[#1E1E1E] bg-[#1E1E1E] text-white shadow-[0_4px_0_#8D9B7D]"
                              : "border-[#1E1E1E]/15 bg-white text-[#1E1E1E] hover:-translate-y-0.5 hover:border-[#8D9B7D] hover:bg-[#F7FAF3] hover:shadow-[0_3px_0_#C8D8B8]"
                          }`}
                        >
                          <span className="flex items-center justify-between">
                            <span
                              className={`font-mono text-[6px] font-bold tracking-wider ${isSelected ? "text-white/45" : "text-[#1E1E1E]/35"}`}
                              aria-hidden="true"
                            >
                              0{optionIndex + 1}
                            </span>
                            <span
                              className={`flex size-4 items-center justify-center rounded-full transition-colors ${isSelected ? "bg-[#C8D8B8] text-[#1E1E1E]" : "border border-[#1E1E1E]/15 text-transparent group-hover:border-[#8D9B7D]"}`}
                              aria-hidden="true"
                            >
                              <Check size={9} strokeWidth={3} />
                            </span>
                          </span>
                          <strong className="mt-2 whitespace-nowrap font-display text-[15px] font-black leading-none tracking-tight sm:text-lg">
                            {option.tier}
                            <span
                              className={`ml-px text-[9px] sm:text-[10px] ${isSelected ? "text-[#C8D8B8]" : "text-[#6B7860]"}`}
                            >
                              g
                            </span>
                          </strong>
                          <span className={`mt-1 font-mono text-[8px] font-bold leading-tight sm:text-[9px] ${isSelected ? "text-[#C8D8B8]" : "text-[#3A4A30]"}`}>
                            Rp {option.prices[cateringPeriod].toLocaleString("id-ID")}
                            <span className="block font-sans text-[7px] font-normal">/ {isIndonesian ? "porsi" : "serving"}</span>
                          </span>
                          <span
                            className={`mt-1 min-h-2.5 font-display text-[6px] font-extrabold uppercase leading-none tracking-wide ${isSelected ? "text-[#C8D8B8]" : "text-transparent"}`}
                            aria-hidden={!isSelected}
                          >
                            {isSelected
                              ? isIndonesian
                                ? "Dipilih"
                                : "Selected"
                              : "·"}
                          </span>
                          <span
                            className="mt-auto flex gap-0.5"
                            aria-hidden="true"
                          >
                            {TIER_OPTIONS.map((segment, segmentIndex) => (
                              <span
                                key={segment.tier}
                                className={`h-1 min-w-0 flex-1 rounded-full ${
                                  segmentIndex <= optionIndex
                                    ? isSelected
                                      ? "bg-[#C8D8B8]"
                                      : "bg-[#8D9B7D]"
                                    : isSelected
                                      ? "bg-white/15"
                                      : "bg-[#1E1E1E]/10"
                                }`}
                              />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex min-w-0 items-start gap-3 rounded-lg border border-[#8D9B7D]/50 bg-[#E1ECD3] p-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#6B7860] text-white">
                      <Truck size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[11px] font-extrabold uppercase text-[#3A4A30]">
                        {mealsPerDay}{" "}
                        {isIndonesian
                          ? `box segar setiap hari`
                          : `fresh ${mealsPerDay === 1 ? "box" : "boxes"} every day`}
                      </p>
                      <p className="mt-1 text-[10px] leading-relaxed text-[#6B7860]">
                        {mealsPerDay === 2
                          ? orderCopy.sameMenu
                          : t("orderDeliveryDetail")}
                      </p>
                    </div>
                    <div className="hidden shrink-0 flex-col gap-1 font-mono text-[8px] font-bold uppercase text-[#6B7860] sm:flex">
                      <span className="inline-flex items-center gap-1">
                        <Clock3 size={10} /> {mealsPerDay}x / day
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UtensilsCrossed size={10} /> {mealsPerDay}{" "}
                        {mealsPerDay === 1 ? "box" : "boxes"} / day
                      </span>
                    </div>
                  </div>
                </section>

                <section aria-labelledby={`${fieldId}-customization-title`} className={activeStep === 2 ? "" : "hidden"}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><Check size={13} /></span>
                    <h3
                      id={`${fieldId}-customization-title`}
                      className="min-w-0 font-display text-xs font-extrabold uppercase"
                    >
                      {isIndonesian ? "Kustomisasi Meal (Bebas Biaya)" : "Meal Customization (Free)"}
                    </h3>
                    <span className="h-px min-w-[8px] flex-1 bg-[#1E1E1E]/15" />
                  </div>
                  <MealCustomization
                    items={mealItems}
                    language={language}
                    onChange={toggleCustomization}
                    onSetCustomization={handleSetCustomization}
                  />
                </section>

                <section aria-labelledby={`${fieldId}-addons-title`} className={activeStep === 2 ? "" : "hidden"}>
                  <div className="mb-3 flex items-center gap-2.5">
                    <h3
                      id={`${fieldId}-addons-title`}
                      className="min-w-0 font-display text-xs font-extrabold uppercase"
                    >
                      {orderCopy.addons}
                    </h3>
                    <span className="h-px min-w-[8px] flex-1 bg-[#1E1E1E]/15" />
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {addons.map((addon) => {
                      const selected = addonIds.includes(addon.id);
                      return (
                        <button
                          key={addon.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleAddon(addon.id)}
                          className={`flex min-h-16 items-center justify-between gap-3 rounded-lg border-2 p-3 text-left transition-colors ${selected ? "border-[#1E1E1E] bg-[#1E1E1E] text-white" : "border-[#1E1E1E]/15 bg-white hover:border-[#D1954E]"}`}
                        >
                          <span className="min-w-0">
                            <strong className="block font-display text-[10px] font-extrabold uppercase leading-tight">
                              {isIndonesian ? addon.nameID : addon.name}
                            </strong>
                            {hasDateRange && (
                              <span
                                className={`mt-1 block font-mono text-[9px] font-bold ${selected ? "text-[#C8D8B8]" : "text-[#6B7860]"}`}
                              >
                                + Rp {addon.price.toLocaleString("id-ID")} per meal
                              </span>
                            )}
                          </span>
                          {selected ? (
                            <Check
                              size={16}
                              className="shrink-0 text-[#C8D8B8]"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[9px] leading-4 text-[#6B7860]">
                    {orderCopy.addonsHelp}
                  </p>
                </section>
              </div>

              <section
                id={`${fieldId}-dates-group`}
                aria-labelledby={activeStep === 1 ? `${fieldId}-delivery-title` : undefined}
                aria-label={activeStep === 3 ? t("orderSummary") : undefined}
                className={`min-w-0 transition-transform ${activeStep === 2 ? "hidden" : ""}`}
              >
                <div className={activeStep === 1 ? "" : "hidden"}>
                <div className="mb-3 flex items-center gap-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><CalendarDays size={13} /></span>
                  <h3
                    id={`${fieldId}-delivery-title`}
                    className="min-w-0 font-display text-xs font-extrabold uppercase"
                  >
                    {t("orderDeliverySchedule")}
                  </h3>
                  <span className="h-px flex-1 min-w-[8px] bg-[#1E1E1E]/15" />
                </div>

                <div className="min-w-0">
                  <DateRangePicker
                    startDate={startDate}
                    endDate={endDate}
                    today={today}
                    onStartDateChange={(value) => {
                      handleStartDateChange(value);
                      if (errors.startDate || errors.endDate) {
                        setErrors((prev) => ({
                          ...prev,
                          startDate: undefined,
                          endDate: undefined,
                        }));
                      }
                    }}
                    onEndDateChange={(value) => {
                      handleEndDateChange(value);
                      if (errors.endDate) {
                        setErrors((prev) => ({ ...prev, endDate: undefined }));
                      }
                    }}
                    onOpenChange={(isOpen) => {
                      datePickerOpenRef.current = isOpen;
                    }}
                    isIndonesian={isIndonesian}
                    hasError={!!(errors.startDate || errors.endDate)}
                    errorMsg={errors.startDate || errors.endDate}
                  />
                </div>

                <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
                  <div className="min-w-0 rounded-2xl border border-[#1E1E1E]/10 bg-white p-4 shadow-sm">
                <section aria-label={orderCopy.servingsPerDay}>
                  <div className="mb-2 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><UtensilsCrossed size={13} /></span>
                    <h3 className="font-display text-xs font-extrabold uppercase">{orderCopy.servingsPerDay}</h3>
                    <span className="h-px min-w-[8px] flex-1 bg-[#1E1E1E]/15" />
                  </div>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={orderCopy.servingsPerDay}>
                    {[1, 2].map((count) => (
                      <button
                        key={count}
                        type="button"
                        role="radio"
                        aria-checked={mealsPerDay === count}
                        onClick={() => setMealsPerDay(count)}
                        className={`min-h-12 rounded-lg border-2 px-3 font-display text-[10px] font-extrabold uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D1954E] ${mealsPerDay === count ? "border-[#1E1E1E] bg-[#1E1E1E] text-white" : "border-[#1E1E1E]/20 bg-white hover:border-[#8D9B7D]"}`}
                      >
                        {count === 1 ? orderCopy.oneServing : orderCopy.twoServings}
                      </button>
                    ))}
                  </div>
                  {mealsPerDay === 2 && <p className="mt-2 text-[10px] leading-4 text-[#6B7860]">{orderCopy.sameMenu}</p>}
                </section>

                <div className="mt-3 border-t border-[#1E1E1E]/10 pt-3">
                  <p className="flex items-center gap-1.5 font-display text-[10px] font-bold uppercase text-[#4D4D4D]">
                    <Clock3 size={13} className="text-[#6B7860]" />
                    {scheduleLabel}
                  </p>
                  {mealsPerDay === 1 ? (
                    <div
                      className="mt-2 grid grid-cols-2 gap-2"
                      role="radiogroup"
                      aria-label={orderCopy.singleScheduleNote}
                    >
                      {[
                        { time: "12:00", label: orderCopy.lunch },
                        { time: "18:00", label: orderCopy.dinner },
                      ].map(({ time, label }) => {
                        const isSelected = singleMealReadyTime === time;

                        return (
                          <button
                            key={time}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setSingleMealReadyTime(time)}
                            className={`flex min-h-11 items-center justify-between rounded-lg border-2 px-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D1954E] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D1954E] ${isSelected ? "border-[#1E1E1E] bg-[#1E1E1E] text-white" : "border-[#1E1E1E]/15 bg-[var(--cpl-cream)] text-[#1E1E1E]"}`}
                          >
                            <span
                              className={`font-display text-[9px] font-bold uppercase ${isSelected ? "text-[#C8D8B8]" : "text-[#6B7860]"}`}
                            >
                              {label}
                            </span>
                            <strong className="font-mono text-xs">
                              {time.replace(":", ".")}
                            </strong>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <div className="flex items-center justify-between rounded-md bg-[var(--cpl-cream)] px-3 py-2">
                        <span className="font-display text-[9px] font-bold uppercase text-[#6B7860]">
                          {orderCopy.lunch}
                        </span>
                        <strong className="font-mono text-xs">12.00</strong>
                      </div>
                      <div className="flex items-center justify-between rounded-md bg-[var(--cpl-cream)] px-3 py-2">
                        <span className="font-display text-[9px] font-bold uppercase text-[#6B7860]">
                          {orderCopy.dinner}
                        </span>
                        <strong className="font-mono text-xs">18.00</strong>
                      </div>
                    </div>
                  )}
                </div>
                  </div>

                  <div className="min-w-0 rounded-2xl border border-[#1E1E1E]/10 bg-white p-4 shadow-sm">
                <div>
                  <div className="mb-2 flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1E1E1E] text-white"><Truck size={13} /></span>
                    <p className="font-display text-[10px] font-extrabold uppercase">
                      {orderCopy.fulfillment}
                    </p>
                    <span className="h-px min-w-[8px] flex-1 bg-[#1E1E1E]/15" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {fulfillmentOptions.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={fulfillment === option.id}
                        onClick={() => {
                          setFulfillment(option.id);
                          setErrors((current) => ({
                            ...current,
                            address: undefined,
                            mapsUrl: undefined,
                          }));
                        }}
                        className={`min-h-11 rounded-lg border-2 px-2 font-display text-[9px] font-extrabold uppercase leading-tight transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D1954E] hover:shadow-sm ${fulfillment === option.id ? "border-[#1E1E1E] bg-[#1E1E1E] text-white" : "border-[#1E1E1E]/20 bg-white"}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {requiresDeliveryAddress ? (
                  <div className="mt-4 space-y-3">
                    <div id={`${fieldId}-address-group`} className="space-y-1.5 transition-transform">
                      <label
                        htmlFor={`${fieldId}-address`}
                        className="block font-display text-[10px] font-bold uppercase text-[#4D4D4D]"
                      >
                        {t("orderAddress")}
                      </label>
                      <div className="relative">
                        <MapPin
                          size={15}
                          className={`pointer-events-none absolute left-3 top-3 transition-colors ${errors.address ? "text-[#C93B2B]" : "text-[#6B7860]"}`}
                        />
                        <textarea
                          id={`${fieldId}-address`}
                          rows={2}
                          autoComplete="street-address"
                          value={address}
                          onChange={(event) => {
                            const val = event.target.value;
                            setAddress(val);
                            if (errors.address && val.trim()) {
                              setErrors((prev) => ({
                                ...prev,
                                address: undefined,
                              }));
                            }
                          }}
                          placeholder={t("orderAddressPlaceholder")}
                          className={`block h-20 w-full resize-none rounded-lg py-3 pl-9 pr-3 font-sans text-xs font-semibold outline-none transition-all duration-200 placeholder:font-normal placeholder:text-gray-400 ${
                            errors.address
                              ? "border-2 border-[#C93B2B] bg-[#FDF5F5] text-[#1E1E1E] focus:ring-2 focus:ring-[#C93B2B]/20"
                              : "border border-[#1E1E1E]/25 bg-white text-[#1E1E1E] focus:ring-2 focus:ring-[#D1954E]"
                          }`}
                        />
                        {errors.address && (
                          <div
                            role="alert"
                            className="absolute left-0 top-full z-20 mt-1.5 flex max-w-full items-center gap-1.5 rounded-lg border border-[#F4C4BF] bg-[#FFF5F4] px-3 py-1.5 font-sans text-[11px] font-bold text-[#8A1F17] shadow-[0_4px_16px_rgba(201,59,43,0.18)] animate-in fade-in slide-in-from-top-1"
                          >
                            <AlertCircle
                              size={13}
                              className="shrink-0 text-[#C93B2B]"
                            />
                            <span className="leading-tight">
                              {errors.address}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div id={`${fieldId}-maps-url-group`} className="space-y-1.5 transition-transform">
                      <label
                        htmlFor={`${fieldId}-maps-url`}
                        className="block font-display text-[10px] font-bold uppercase text-[#4D4D4D]"
                      >
                        {t("orderMapsLink")}
                      </label>
                      <div className="relative">
                        <Link2
                          size={15}
                          className="pointer-events-none absolute left-3 top-3 text-[#6B7860]"
                        />
                        <Input
                          id={`${fieldId}-maps-url`}
                          type="url"
                          inputMode="url"
                          autoComplete="url"
                          value={mapsUrl}
                          aria-invalid={Boolean(errors.mapsUrl)}
                          aria-describedby={`${fieldId}-maps-help`}
                          onChange={(event) => {
                            const value = event.target.value;
                            setMapsUrl(value);
                            if (
                              errors.mapsUrl &&
                              (!value.trim() || isValidGoogleMapsUrl(value))
                            ) {
                              setErrors((current) => ({
                                ...current,
                                mapsUrl: undefined,
                              }));
                            }
                          }}
                          placeholder={t("orderMapsPlaceholder")}
                          className={`rounded-lg bg-white pl-9 font-sans font-semibold normal-case ${errors.mapsUrl ? "border-2 border-[#C93B2B] focus-visible:ring-[#C93B2B]/20" : "border-[#1E1E1E]/25"}`}
                        />
                      </div>
                      {errors.mapsUrl ? (
                        <p
                          id={`${fieldId}-maps-help`}
                          role="alert"
                          className="flex items-center gap-1.5 text-[10px] font-bold leading-4 text-[#8A1F17]"
                        >
                          <AlertCircle
                            size={12}
                            className="shrink-0 text-[#C93B2B]"
                          />
                          {errors.mapsUrl}
                        </p>
                      ) : (
                        <p
                          id={`${fieldId}-maps-help`}
                          className="text-[9px] leading-4 text-[#6B7860]"
                        >
                          {t("orderMapsHelp")}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#E1ECD3] px-3 py-2 text-[9px] leading-4 text-[#3A4A30]">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold">
                      <MapPin size={13} className="shrink-0" />
                      <span className="truncate">{isIndonesian ? "Ambil di dapur · G. Bulusaraung 18AA" : "Kitchen pickup · G. Bulusaraung 18AA"}</span>
                    </span>
                    <a href={CENTRAL_KITCHEN_MAPS_LINK} target="_blank" rel="noopener noreferrer" className="shrink-0 font-bold underline underline-offset-2 hover:text-[#1E1E1E]">
                      {isIndonesian ? "Peta" : "Map"}
                    </a>
                  </div>
                )}

                <fieldset
                  id={`${fieldId}-cutlery-group`}
                  aria-invalid={Boolean(errors.cutlery)}
                  aria-describedby={errors.cutlery ? `${fieldId}-cutlery-error` : undefined}
                  className={`mt-3 min-w-0 border-t pt-3 transition-transform ${errors.cutlery ? "border-[#C93B2B]" : "border-[#1E1E1E]/10"}`}
                >
                  <legend className="px-1 font-display text-[11px] font-extrabold uppercase text-[#1E1E1E]">
                    <span className="inline-flex items-center gap-2">
                      <UtensilsCrossed size={15} className="text-[#6B7860]" aria-hidden="true" />
                      {orderCopy.cutlery}
                    </span>
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { value: "yes", label: orderCopy.cutleryYes },
                      { value: "no", label: orderCopy.cutleryNo },
                    ].map((option) => (
                      <label
                        key={option.value}
                        className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border-2 px-2.5 py-1.5 font-display text-[9px] font-extrabold leading-tight transition-colors focus-within:ring-2 focus-within:ring-[#D1954E] focus-within:ring-offset-2 ${cutlery === option.value ? "border-[#1E1E1E] bg-[#1E1E1E] text-white" : "border-[#1E1E1E]/15 bg-white text-[#1E1E1E] hover:border-[#8D9B7D]"}`}
                      >
                        <input
                          id={`${fieldId}-cutlery-${option.value}`}
                          type="radio"
                          name={`${fieldId}-cutlery`}
                          value={option.value}
                          checked={cutlery === option.value}
                          required
                          onChange={() => {
                            setCutlery(option.value);
                            setErrors((current) => ({ ...current, cutlery: undefined }));
                          }}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`grid size-4 shrink-0 place-items-center rounded-full border ${cutlery === option.value ? "border-[#C8D8B8] bg-[#C8D8B8] text-[#1E1E1E]" : "border-[#8D9B7D] bg-white"}`}
                        >
                          {cutlery === option.value && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span>{option.label}</span>
                      </label>
                    ))}
                  </div>
                  {errors.cutlery && (
                    <p id={`${fieldId}-cutlery-error`} role="alert" className="mt-2.5 text-[10px] font-bold text-[#8A1F17]">
                      {errors.cutlery}
                    </p>
                  )}
                </fieldset>
                  </div>
                </div>
                </div>

                <div
                  className={`${activeStep === 3 ? "" : "hidden"} overflow-hidden rounded-2xl border border-[#8D9B7D]/45 bg-[#F2F6ED]`}
                  aria-live="polite"
                >
                  <div className="flex items-center gap-3 border-b border-[#8D9B7D]/35 px-3.5 py-3 sm:px-4">
                    <p className="flex min-w-0 items-center gap-2 font-display text-[10px] font-extrabold uppercase text-[#3A4A30]">
                      <PackageCheck size={15} className="shrink-0" />
                      <span>{t("orderSummary")}</span>
                    </p>
                  </div>

                  <div className="space-y-2.5 p-3 sm:p-3.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-[#8D9B7D]/25 bg-white p-3">
                        <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                          {orderCopy.weeklyRotation}
                        </p>
                        <p className="mt-1 font-display text-xs font-black leading-tight text-[#1E1E1E] sm:text-sm">
                          {selectedTier.tier}g Protein · {periodLabel}
                        </p>
                        <p className="mt-0.5 text-[9px] leading-4 text-[#6B7860]">
                          {dayCountLabel} · {boxCountLabel}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#8D9B7D]/25 bg-white p-3">
                        <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                          {orderCopy.servingsPerDay}
                        </p>
                        <p className="mt-1 font-display text-sm font-black text-[#1E1E1E]">
                          {mealsPerDay}x / {isIndonesian ? "hari" : "day"}
                        </p>
                        <p className="mt-0.5 text-[9px] leading-4 text-[#6B7860]">
                          {kitchenCopy[language].excluded}
                        </p>
                      </div>
                    </div>

                    <div className="divide-y divide-[#1E1E1E]/10 rounded-xl border border-[#8D9B7D]/25 bg-white px-3">
                      <div className="flex items-start gap-2.5 py-2.5">
                        <CalendarDays
                          size={14}
                          className="mt-0.5 shrink-0 text-[#6B7860]"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                            {isIndonesian
                              ? "Tanggal katering"
                              : "Catering dates"}
                          </p>
                          <p className="mt-0.5 text-[10px] font-semibold text-[#1E1E1E]">
                            {formatOrderDate(startDate, locale)} –{" "}
                            {formatOrderDate(endDate, locale)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 py-2.5">
                        <Truck
                          size={14}
                          className="mt-0.5 shrink-0 text-[#6B7860]"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                            {orderCopy.fulfillment}
                          </p>
                          <p className="mt-0.5 text-[10px] font-bold text-[#1E1E1E]">
                            {selectedFulfillmentLabel}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 py-2.5">
                        <UtensilsCrossed size={14} className="mt-0.5 shrink-0 text-[#6B7860]" />
                        <div className="min-w-0">
                          <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                            {orderCopy.cutlery}
                          </p>
                          <p className="mt-0.5 text-[10px] font-bold text-[#1E1E1E]">
                            {cutlery === "yes" ? orderCopy.cutleryYes : cutlery === "no" ? orderCopy.cutleryNo : "—"}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 py-2.5">
                        <MapPin
                          size={14}
                          className="mt-0.5 shrink-0 text-[#6B7860]"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                            {requiresDeliveryAddress
                              ? orderCopy.deliveryDestination
                              : orderCopy.centralKitchen}
                          </p>
                          <p className="mt-0.5 break-words text-[9px] leading-4 text-[#1E1E1E]">
                            {requiresDeliveryAddress
                              ? address || "-"
                              : centralKitchenAddress}
                          </p>
                          {requiresDeliveryAddress && mapsUrl.trim() ? (
                            <p className="mt-1 flex min-w-0 items-start gap-1 text-[9px] text-[#6B7860]">
                              <Link2 size={10} className="mt-0.5 shrink-0" />
                              <span className="break-all">
                                {mapsUrl.trim()}
                              </span>
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-start gap-2.5 py-2.5">
                        <Clock3
                          size={14}
                          className="mt-0.5 shrink-0 text-[#6B7860]"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                            {scheduleLabel}
                          </p>
                          <p className="mt-0.5 text-[9px] font-semibold leading-4 text-[#1E1E1E]">
                            {mealsPerDay === 1
                              ? `${singleMealReadyTime === "12:00" ? orderCopy.lunch : orderCopy.dinner} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal1)}`
                              : `${orderCopy.lunch} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal1)} · ${orderCopy.dinner} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal2)}`}
                          </p>
                        </div>
                      </div>
                    </div>

                    <MealCustomizationSummary items={mealItems} language={language} />
                    <div className="overflow-hidden rounded-xl border border-[#8D9B7D]/25 bg-white font-mono text-[9px]">
                      <div className="flex items-start justify-between gap-3 px-3 py-2.5">
                        <span className="text-[#6B7860]">
                          {orderCopy.basePrice}
                          <br />
                          <span>
                            Rp {selectedPrice.toLocaleString("id-ID")} ×{" "}
                            {totalBoxes} box
                          </span>
                        </span>
                        <strong className="whitespace-nowrap text-[#3A4A30]">
                          Rp{" "}
                          {(selectedPrice * totalBoxes).toLocaleString("id-ID")}
                        </strong>
                      </div>
                      <div className="border-t border-[#1E1E1E]/10 px-3 py-2.5">
                        <p className="font-sans text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">
                          {orderCopy.addons}
                        </p>
                        {selectedAddons.length ? (
                          selectedAddons.map((addon) => (
                            <div
                              key={addon.id}
                              className="mt-1.5 flex items-start justify-between gap-3"
                            >
                              <span>
                                {isIndonesian ? addon.nameID : addon.name}
                                <br />
                                <span className="text-[#6B7860]">
                                  Rp {addon.price.toLocaleString("id-ID")} per meal
                                  × {totalBoxes} {isIndonesian ? "meal" : totalBoxes === 1 ? "meal" : "meals"}
                                </span>
                              </span>
                              <strong className="whitespace-nowrap text-[#3A4A30]">
                                Rp{" "}
                                {(addon.price * totalBoxes).toLocaleString(
                                  "id-ID",
                                )}
                              </strong>
                            </div>
                          ))
                        ) : (
                          <p className="mt-1 font-sans text-[10px] font-semibold text-[#1E1E1E]">
                            {orderCopy.none}
                          </p>
                        )}
                        {selectedAddons.length ? (
                          <div className="mt-2 flex justify-between gap-3 border-t border-[#1E1E1E]/10 pt-2 font-bold text-[#3A4A30]">
                            <span>{orderCopy.addonTotal}</span>
                            <span className="whitespace-nowrap">
                              Rp{" "}
                              {(addonsPerBox * totalBoxes).toLocaleString(
                                "id-ID",
                              )}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {discountSummary}
                    {priceChanged && <p role="alert">{isIndonesian ? "Promo berubah. Periksa kembali total pesanan." : "The offer has changed. Please review your updated total."}</p>}
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-[#1E1E1E] px-3.5 py-3 text-white">
                      <p className="font-display text-[9px] font-bold uppercase tracking-wide text-white/65">
                        {t("orderEstimatedTotal")}
                      </p>
                      <p className="whitespace-nowrap font-display text-xl font-black">
                        Rp {totalCost.toLocaleString("id-ID")}
                      </p>
                    </div>
                  </div>
                </div>
                <p className={`${activeStep === 3 ? "" : "hidden"} mt-2 text-center text-[9px] leading-4 text-[#6B7860]`}>
                  {orderCopy.courierNote}
                </p>
              </section>
              {activeStep === 2 && (
                <aside className="hidden self-start overflow-hidden rounded-2xl border border-[#1E1E1E]/15 bg-white shadow-[0_12px_32px_rgba(30,30,30,0.08)] lg:sticky lg:top-4 lg:block">
                  <div className="bg-[#1E1E1E] px-5 py-4 text-white">
                    <p className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-[#C8D8B8]">
                      {isIndonesian ? "Ringkasan langsung" : "Live summary"}
                    </p>
                    <p className="mt-1 font-display text-lg font-black uppercase leading-tight">
                      {selectedTier.tier}g Protein
                    </p>
                    {activeStep > 1 && hasDateRange ? (
                      <p className="mt-1 font-mono text-[11px] font-bold text-[#C8D8B8]">
                        Rp {pricePerBox.toLocaleString("id-ID")} / box
                      </p>
                    ) : (
                      <p className="mt-1 text-[10px] text-white/70">
                        {isIndonesian ? "Harga muncul setelah pilih rentang tanggal." : "Pricing appears after you select a date range."}
                      </p>
                    )}
                  </div>
                  <div className="space-y-3 p-5 text-[11px]">
                    {discountSummary}
                    <div className="flex justify-between gap-3"><span className="text-[#6B7860]">{isIndonesian ? "Tarif" : "Rate"}</span><strong>{activeStep > 1 && hasDateRange ? periodLabel : "—"}</strong></div>
                    <div className="flex justify-between gap-3"><span className="text-[#6B7860]">{orderCopy.servingsPerDay}</span><strong>{mealsPerDay}x / {isIndonesian ? "hari" : "day"}</strong></div>
                    <div className="flex justify-between gap-3"><span className="text-[#6B7860]">{isIndonesian ? "Hari layanan" : "Service days"}</span><strong>{activeStep > 1 && hasDateRange ? totalDays : "—"}</strong></div>
                    <div className="flex justify-between gap-3"><span className="text-[#6B7860]">{isIndonesian ? "Jumlah box" : "Total boxes"}</span><strong>{activeStep > 1 && hasDateRange ? totalBoxes : "—"}</strong></div>
                    <div className="flex justify-between gap-3"><span className="text-[#6B7860]">{orderCopy.addons}</span><strong>{activeStep > 1 && hasDateRange && selectedAddons.length ? `+ Rp ${addonsPerBox.toLocaleString("id-ID")} / meal` : "—"}</strong></div>
                  </div>
                </aside>
              )}
            </div>
            <div className={`sticky bottom-0 z-20 items-center gap-2 border-t border-[#1E1E1E]/10 bg-[#FEFDF9]/95 px-4 py-3 shadow-[0_-12px_30px_rgba(30,30,30,0.08)] backdrop-blur-sm sm:gap-3 sm:px-7 ${activeStep === 1 ? "flex justify-end" : "grid grid-cols-2 sm:flex"}`}>
              {activeStep > 1 && (
                <button type="button" onClick={() => goToStep(activeStep - 1)} className="row-start-2 min-h-12 rounded-lg border border-[#1E1E1E]/20 px-4 font-display text-[10px] font-extrabold uppercase text-[#1E1E1E] hover:bg-[#E1ECD3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D1954E] sm:row-auto">
                  {isIndonesian ? "Kembali" : "Back"}
                </button>
              )}
              {activeStep > 1 && <div className="col-span-2 row-start-1 min-w-0 sm:col-auto sm:row-auto sm:mr-auto">
                <p className="font-display text-[8px] font-bold uppercase tracking-wide text-[#6B7860]">{t("orderEstimatedTotal")}</p>
                {hasDateRange && <p className="font-display text-xl font-black leading-tight text-[#1E1E1E]">Rp {totalCost.toLocaleString("id-ID")}</p>}
              </div>}
              {activeStep < 3 ? (
                <button type="button" onClick={handleNextStep} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#1E1E1E] px-5 font-display text-[10px] font-extrabold uppercase text-white transition-colors hover:bg-[#3A4A30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D1954E] focus-visible:ring-offset-2 sm:ml-auto sm:px-7 ${activeStep === 1 ? "w-full sm:w-auto" : "col-start-2 row-start-2 sm:row-auto"}`}>
                  {activeStep === 1 ? isIndonesian ? "Pilih paket" : "Choose a plan" : isIndonesian ? "Periksa pesanan" : "Review order"}<ArrowRight size={15} />
                </button>
              ) : (
                <Button type="submit" variant="dark" disabled={totalDays === 0} className="col-start-2 row-start-2 min-h-12 min-w-0 rounded-lg bg-[#D1954E] px-4 text-[10px] font-extrabold uppercase text-white hover:bg-[#B8803C] sm:col-auto sm:row-auto sm:ml-auto sm:px-6">
                  <MessageCircle size={16} className="shrink-0" />
                  <span className="hidden min-[400px]:inline">{t("orderSubmit")}</span>
                  <span className="min-[400px]:hidden">WhatsApp</span>
                </Button>
              )}
            </div>
          </form>
        ) : (
          <div className="min-w-0 bg-[#F5F2E0] p-5 text-[#1E1E1E] sm:p-8">
            <div className="relative mx-auto max-w-xl text-center">
              <div className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#8D9B7D]/40 bg-[#E1ECD3] text-[#6B7860] shadow-md animate-in zoom-in-50 duration-300 sm:h-20 sm:w-20">
                <MessageCircle
                  size={38}
                  strokeWidth={2.5}
                  className="text-[#6B7860] sm:size-11"
                />
                <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#1E1E1E] text-[#C8D8B8] shadow-sm">
                  <MessageCircle size={13} />
                </span>
              </div>

              <div className="mt-3 flex items-center justify-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#6B7860] animate-pulse" />
                <p className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[#6B7860]">
                  {t("orderSuccessBadge")}
                </p>
              </div>

              <h3 className="mt-1 font-display text-xl font-black uppercase tracking-tight text-[#1E1E1E] sm:text-2xl">
                {t("orderSuccessMsg")}
              </h3>

              <p className="mx-auto mt-2 max-w-md font-sans text-xs leading-relaxed text-[#6B7860]">
                {t("orderSuccessDetail")
                  .replace("{name}", name)
                  .replace("{plan}", planString)}
              </p>

              <div className="mt-5 rounded-2xl border border-[#8D9B7D]/40 bg-[#E1ECD3] p-4 text-left shadow-xs sm:p-5">
                <div className="border-b border-[#8D9B7D]/25 pb-3">
                  <span className="font-display text-[10px] font-extrabold uppercase tracking-wider text-[#3A4A30]">
                    {t("orderTicketTitle")}
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {t("orderName")}
                    </p>
                    <p className="mt-0.5 font-sans text-xs font-bold text-[#1E1E1E]">
                      {name}
                    </p>
                  </div>

                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {t("orderPhone")}
                    </p>
                    <p className="mt-0.5 font-sans text-xs font-bold text-[#1E1E1E]">
                      {phone}
                    </p>
                  </div>

                  {referralCode.trim() ? (
                    <div>
                      <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                        {t("orderReferralCode") || "Kode Referral"}
                      </p>
                      <p className="mt-0.5 font-mono text-xs font-bold text-[#3A4A30]">
                        {referralCode.trim()}
                      </p>
                    </div>
                  ) : null}

                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {t("orderDeliveryPeriodLabel")}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-[#3A4A30]">
                      {formatOrderDate(startDate, locale)} –{" "}
                      {formatOrderDate(endDate, locale)}
                    </p>
                  </div>

                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {orderCopy.weeklyRotation}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-[#1E1E1E]">
                      {selectedTier.tier}g Protein · {periodLabel}
                    </p>
                  </div>

                  <div className="sm:col-span-2">
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {t("orderSummary")}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-[#1E1E1E]">
                      {dayCountLabel} · {mealsPerDay}x/
                      {isIndonesian ? "hari" : "day"} · {boxCountLabel}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {scheduleLabel}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] font-bold text-[#1E1E1E]">
                      {mealsPerDay === 1
                        ? `${singleMealReadyTime === "12:00" ? orderCopy.lunch : orderCopy.dinner} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal1)}`
                        : `${orderCopy.lunch} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal1)} · ${orderCopy.dinner} ${orderCopy.ready} ${formatReadyTime(readyTimeMeal2)} · ${orderCopy.sameMenu}`}
                    </p>
                  </div>
                  <MealCustomizationSummary items={mealItems} language={language} />
                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {orderCopy.addons}
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold text-[#1E1E1E]">
                      {selectedAddonNames.length
                        ? selectedAddonNames.join(", ")
                        : orderCopy.none}
                    </p>
                  </div>
                  <div>
                    <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {orderCopy.fulfillment}
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold text-[#1E1E1E]">
                      {selectedFulfillmentLabel}
                    </p>
                    <p className="mt-2 font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                      {orderCopy.cutlery}
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold text-[#1E1E1E]">
                      {cutlery === "yes" ? orderCopy.cutleryYes : orderCopy.cutleryNo}
                    </p>
                    {requiresDeliveryAddress ? (
                      <div className="sm:col-span-2">
                        <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                          {orderCopy.deliveryDestination}
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold leading-4 text-[#1E1E1E]">
                          {address}
                        </p>
                        {mapsUrl.trim() ? (
                          <div className="mt-1 flex items-center justify-between gap-2 break-all">
                            <a
                              href={mapsUrl.trim()}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-start gap-1 text-[9px] font-semibold text-[#6B7860] underline underline-offset-2"
                            >
                              <Link2 size={10} className="mt-0.5 shrink-0" />
                              {mapsUrl.trim()}
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                navigator.clipboard.writeText(mapsUrl.trim())
                              }
                              className="inline-flex items-center gap-1 rounded bg-[#1E1E1E]/10 px-2 py-1 font-mono text-[8px] font-bold text-[#6B7860] hover:bg-[#1E1E1E]/20"
                            >
                              Copy {t("orderMapsSummary")}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-1">
                        <p className="font-display text-[9px] font-bold uppercase tracking-wider text-[#6B7860]">
                          {orderCopy.centralKitchen}
                        </p>
                        <p className="mt-0.5 break-words text-[10px] font-bold leading-4 text-[#1E1E1E]">
                          {centralKitchenAddress}
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-2 break-all">
                          <a
                            href={CENTRAL_KITCHEN_MAPS_LINK}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[9px] font-semibold text-[#6B7860] underline underline-offset-2"
                          >
                            <Link2 size={10} />
                            {t("footerKitchenMapsLink")}
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              navigator.clipboard.writeText(
                                CENTRAL_KITCHEN_MAPS_LINK,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded bg-[#1E1E1E]/10 px-2 py-1 font-mono text-[8px] font-bold text-[#6B7860] hover:bg-[#1E1E1E]/20"
                          >
                            Copy {t("orderMapsSummary")}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {discountSummary}
                <div className="mt-4 flex items-center justify-between rounded-xl border border-[#1E1E1E]/15 bg-white px-4 py-3 shadow-xs">
                  <span className="font-display text-xs font-bold uppercase tracking-wider text-[#6B7860]">
                    {t("orderEstimatedTotal")}
                  </span>
                  <span className="font-display text-xl font-black text-[#1E1E1E] sm:text-2xl">
                    Rp {totalCost.toLocaleString("id-ID")}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button
                  variant="dark"
                  onClick={handleReopenWhatsApp}
                  className="h-11 w-full rounded-xl bg-[#1E1E1E] px-6 text-xs font-bold text-white shadow-md transition-all hover:bg-[#B8803C] sm:w-auto"
                >
                  <MessageCircle size={17} />
                  <span>{t("orderOpenWaCta")}</span>
                </Button>

                <Button
                  variant="outline"
                  onClick={handleReset}
                  className="h-11 w-full rounded-xl border-[#1E1E1E]/25 bg-white px-6 text-xs font-bold text-[#1E1E1E] hover:bg-[#D1954E] hover:text-white sm:w-auto"
                >
                  {t("orderBackBtn")}
                </Button>
              </div>
            </div>
          </div>
        )}
        {isOpen && <KitchenBreakNotice context="order" />}
      </DialogContent>
    </Dialog>
  );
}
