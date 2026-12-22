import { supabase } from "./supabase.js";
import {
  PROTEIN_TIERS,
  MEAL_VARIATIONS,
  MEAL_VARIATION_KEYS,
  NUTRITION_FIELDS,
  formatNutritionValue,
  roundNutritionValue,
  isPlainObject,
  validateNutritionVariations,
  buildNutritionVariationsFromLegacyTiers,
  extractLegacyNutritionByTier,
  getNutritionForSelection,
} from "./nutrition.js";

export {
  PROTEIN_TIERS,
  MEAL_VARIATIONS,
  MEAL_VARIATION_KEYS,
  NUTRITION_FIELDS,
  formatNutritionValue,
};

export const WEEKLY_MENU_SELECT_WITH_PLATE =
  "*, hall_of_plates(id, slug, name, desc_id, desc_en, badge_label, photo_url, photo_path, nutrition_variations)";

const padDatePart = (value) => String(value).padStart(2, "0");

/** Return the local calendar date for a Monday-Saturday slot in the current week. */
export function getWeeklyMenuDate(menuSlot, referenceDate = new Date()) {
  const slot = Number(menuSlot);
  if (!Number.isInteger(slot) || slot < 1 || slot > 6) return "";

  const date = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  const isoDay = date.getDay() === 0 ? 7 : date.getDay();
  date.setDate(date.getDate() + slot - isoDay);

  return `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;
}

/** Check that a YYYY-MM-DD value belongs to the selected Monday-Saturday slot. */
export function getMenuSlotFromDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (
    date.getFullYear() !== Number(match[1])
    || date.getMonth() !== Number(match[2]) - 1
    || date.getDate() !== Number(match[3])
  ) {
    return null;
  }

  return date.getDay() === 0 ? 7 : date.getDay();
}

export function isMenuDateForSlot(value, menuSlot) {
  return getMenuSlotFromDate(value) === Number(menuSlot);
}

/** Format a database DATE without allowing UTC conversion to shift the day. */
export function formatMenuDate(value, locale = "id-ID") {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return "";

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

const LEGACY_NUTRITION_FIELDS = [
  "protein",
  "carbs",
  "fat",
  "fiber",
  "sodium",
  "potassium",
  "kcal",
];

/**
 * Legacy helper retained for backward compatibility with existing presets and tests.
 * Never used to fabricate optional meal variations (no_veg, no_carbs, no_egg, carb_swap).
 */
export function buildNutritionByTier(snapshot = {}) {
  const baseProtein = Math.max(Number(snapshot.protein) || 40, 1);

  return Object.fromEntries(
    PROTEIN_TIERS.map((tier) => {
      const ratio = tier / baseProtein;
      return [
        tier,
        {
          protein: tier,
          carbs: roundNutritionValue(Number(snapshot.carbs ?? 50) * ratio),
          fat: roundNutritionValue(Number(snapshot.fat ?? 15) * ratio),
          fiber: roundNutritionValue(Number(snapshot.fiber ?? 0.14) * ratio),
          sodium: roundNutritionValue(Number(snapshot.sodium ?? 500) * ratio),
          potassium: roundNutritionValue(Number(snapshot.potassium ?? 350) * ratio),
          kcal: roundNutritionValue(Number(snapshot.kcal ?? 500) * ratio),
        },
      ];
    }),
  );
}

/** Ensure every legacy tier and nutrient is present and numeric. */
export function normalizeNutritionByTier(rawNutrition, fallbackSnapshot = {}) {
  const fallback = buildNutritionByTier(fallbackSnapshot);

  return Object.fromEntries(
    PROTEIN_TIERS.map((tier) => {
      const rawTier = rawNutrition?.[tier] || rawNutrition?.[String(tier)] || {};
      const normalizedTier = Object.fromEntries(
        LEGACY_NUTRITION_FIELDS.map((field) => {
          const rawValue = Number(rawTier[field]);
          return [
            field,
            Number.isFinite(rawValue) && rawValue >= 0
              ? roundNutritionValue(rawValue)
              : fallback[tier][field],
          ];
        }),
      );
      return [tier, normalizedTier];
    }),
  );
}

/**
 * Retrieve the exact 7-parameter nutrition snapshot for a menu item at a specific
 * (proteinTier, variation) combination.
 * Returns null when the selected variation has no verified lab values yet
 * (never falls back to "original" or fabricated estimates).
 */
export function getMenuNutrition(menu, tier = 40, variation = "original") {
  if (!menu) return null;

  const variations =
    menu.nutritionVariations
    || menu.nutrition_variations
    || buildNutritionVariationsFromLegacyTiers(
      menu.nutritionByTier || menu.nutrition_by_tier,
    );

  if (!variations) return null;
  return getNutritionForSelection(variations, tier, variation);
}

/**
 * Legacy helper returning the "original" nutrition snapshot for a given protein tier.
 * Kept for backward compatibility with existing callers and tests.
 */
export function getMenuNutritionForTier(menu, tier = 40) {
  const exactOriginal = getMenuNutrition(menu, tier, "original");
  if (exactOriginal) return exactOriginal;

  const normalizedTier = PROTEIN_TIERS.includes(Number(tier)) ? Number(tier) : 40;
  const nutrition =
    menu?.nutritionByTier?.[normalizedTier]
    || menu?.nutrition_by_tier?.[normalizedTier];
  return nutrition || buildNutritionByTier(menu)[normalizedTier];
}

export const DEFAULT_WEEKLY_MENUS = [
  {
    id: "m1",
    code: "CPL-MON",
    name: "Chicken Teriyaki",
    day: "Monday / Senin",
    category: "High Protein",
    protein: 82.4,
    carbs: 132.5,
    fat: 26.8,
    sodium: 1380.5,
    potassium: 355,
    kcal: 1100.8,
    tags_ID: ["Monday / Senin", "82.4g Protein", "1100.8 Kkal"],
    tags_EN: ["Monday", "82.4g Protein", "1100.8 Kcal"],
    desc_ID:
      "Dada ayam empuk berbalut saus teriyaki manis gurih.",
    desc_EN:
      "Tender chicken glazed in a sweet and savory teriyaki sauce.",
    available: true,
    batch: "MON-01",
  },
  {
    id: "m2",
    code: "CPL-TUE",
    name: "Ayam Cabe Ijo",
    day: "Tuesday / Selasa",
    category: "Lean Muscle",
    protein: 79.8,
    carbs: 124.0,
    fat: 29.5,
    sodium: 1290.0,
    potassium: 365,
    kcal: 1080.7,
    tags_ID: ["Tuesday / Selasa", "79.8g Protein", "1080.7 Kkal"],
    tags_EN: ["Tuesday", "79.8g Protein", "1080.7 Kcal"],
    desc_ID:
      "Ayam empuk beraroma sambal cabai hijau segar.",
    desc_EN:
      "Tender chicken tossed in an aromatic green chili sauce.",
    available: true,
    batch: "TUE-02",
  },
  {
    id: "m3",
    code: "CPL-WED",
    name: "Chicken Mentai",
    day: "Wednesday / Rabu",
    category: "High Protein",
    protein: 83.2,
    carbs: 128.5,
    fat: 31.2,
    sodium: 1420.0,
    potassium: 330,
    kcal: 1127.6,
    tags_ID: ["Wednesday / Rabu", "83.2g Protein", "1127.6 Kkal"],
    tags_EN: ["Wednesday", "83.2g Protein", "1127.6 Kcal"],
    desc_ID:
      "Dada ayam juicy dengan lapisan saus mentai gurih creamy.",
    desc_EN:
      "Juicy chicken topped with a creamy, savory mentai sauce.",
    available: true,
    batch: "WED-03",
  },
  {
    id: "m4",
    code: "CPL-THU",
    name: "Sate Padang",
    day: "Thursday / Kamis",
    category: "Lean Muscle",
    protein: 81.0,
    carbs: 122.0,
    fat: 27.5,
    sodium: 1360.0,
    potassium: 370,
    kcal: 1059.5,
    tags_ID: ["Thursday / Kamis", "81.0g Protein", "1059.5 Kkal"],
    tags_EN: ["Thursday", "81.0g Protein", "1059.5 Kcal"],
    desc_ID:
      "Dada ayam empuk dengan kuah sate Padang kaya rempah khas.",
    desc_EN:
      "Tender chicken coated in a rich and aromatic Padang-style sauce.",
    available: true,
    batch: "THU-04",
  },
  {
    id: "m5",
    code: "CPL-FRI",
    name: "Oseng Ayam Kecombrang",
    day: "Friday / Jumat",
    category: "High Protein",
    protein: 78.5,
    carbs: 125.0,
    fat: 25.0,
    sodium: 1240.0,
    potassium: 385,
    kcal: 1039.0,
    tags_ID: ["Friday / Jumat", "78.5g Protein", "1039 Kkal"],
    tags_EN: ["Friday", "78.5g Protein", "1039 Kcal"],
    desc_ID:
      "Oseng ayam gurih bertabur irisan kecombrang harum.",
    desc_EN:
      "Savory stir-fried chicken infused with fragrant kecombrang.",
    available: true,
    batch: "FRI-05",
  },
  {
    id: "m6",
    code: "CPL-SAT",
    name: "Sweet & Sour Crispy Chicken",
    day: "Saturday / Sabtu",
    category: "Lean Muscle",
    protein: 80.5,
    carbs: 135.0,
    fat: 28.0,
    sodium: 1310.0,
    potassium: 345,
    kcal: 1114.0,
    tags_ID: ["Saturday / Sabtu", "80.5g Protein", "1114 Kkal"],
    tags_EN: ["Saturday", "80.5g Protein", "1114 Kcal"],
    desc_ID:
      "Ayam renyah berbalut saus asam manis buatan sendiri yang segar.",
    desc_EN:
      "Crispy chicken tossed in a sweet and tangy homemade sauce.",
    available: true,
    batch: "SAT-06",
  },
];

const safeParseTags = (val, fallback) => {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Ignore JSON parse errors and return fallback
    }
  }
  return fallback;
};

function extractJoinedPlate(row = {}) {
  const joined = row.hall_of_plates ?? row.linkedPlate ?? null;
  if (Array.isArray(joined)) return joined[0] || null;
  return isPlainObject(joined) ? joined : null;
}

function normalizeLinkedPlateSummary(plate) {
  if (!isPlainObject(plate)) return null;
  const validated = validateNutritionVariations(
    plate.nutrition_variations ?? plate.nutritionVariations,
  );
  return {
    id: plate.id ?? null,
    slug: plate.slug ?? null,
    name: plate.name ?? "",
    desc_ID: plate.desc_id ?? plate.desc_ID ?? "",
    desc_EN: plate.desc_en ?? plate.desc_EN ?? "",
    badgeLabel: plate.badge_label ?? plate.badgeLabel ?? "",
    photoUrl: plate.photo_url ?? plate.photoUrl ?? "",
    photoPath: plate.photo_path ?? plate.photoPath ?? null,
    nutritionVariations: validated.valid ? validated.data : null,
  };
}

/**
 * Resolve the effective Tier x Variation nutrition and source mode for a weekly menu row:
 * - "canonical": plate_id is set and row.nutrition_variations is null -> reads linked Hall of Plates live.
 * - "override":  plate_id is set and row.nutrition_variations is non-null -> explicit weekly override.
 * - "standalone": plate_id is null -> uses row's own nutrition_variations (or legacy nutrition_by_tier).
 */
export function resolveWeeklyMenuNutrition(row = {}) {
  const plateId = row.plate_id ?? row.plateId ?? null;
  const linkedPlate = normalizeLinkedPlateSummary(extractJoinedPlate(row));

  const rawOwnVariations =
    row.nutrition_variations !== undefined
      ? row.nutrition_variations
      : row.ownNutritionVariations !== undefined
        ? row.ownNutritionVariations
        : row.nutritionVariations;

  const validatedOwn = rawOwnVariations
    ? validateNutritionVariations(rawOwnVariations)
    : { valid: false, data: null };

  const legacyVariations = buildNutritionVariationsFromLegacyTiers(
    row.nutrition_by_tier || row.nutritionByTier,
  );

  // Mode 1: Linked Canonical (plate_id set, own nutrition_variations is NULL)
  if (plateId && rawOwnVariations == null) {
    const resolved = linkedPlate?.nutritionVariations || legacyVariations;
    return {
      plateId,
      linkedPlate,
      nutritionSource: "canonical",
      hasWeeklyOverride: false,
      ownNutritionVariations: null,
      nutritionVariations: resolved,
    };
  }

  // Mode 2: Linked with Explicit Weekly Override (plate_id set, own nutrition_variations non-null)
  if (plateId && validatedOwn.valid) {
    return {
      plateId,
      linkedPlate,
      nutritionSource: "override",
      hasWeeklyOverride: true,
      ownNutritionVariations: validatedOwn.data,
      nutritionVariations: validatedOwn.data,
    };
  }

  // Mode 3: Unlinked Standalone (or legacy pre-migration row without nutrition_variations)
  const standaloneVariations =
    (validatedOwn.valid ? validatedOwn.data : null)
    || legacyVariations
    || buildNutritionVariationsFromLegacyTiers(
      normalizeNutritionByTier(row.nutrition_by_tier || row.nutritionByTier, row),
    );

  return {
    plateId: plateId || null,
    linkedPlate,
    nutritionSource: plateId ? "override" : "standalone",
    hasWeeklyOverride: Boolean(plateId),
    ownNutritionVariations: standaloneVariations,
    nutritionVariations: standaloneVariations,
  };
}

/** Normalize DB row to frontend camelCase item */
export function normalizeMenuItem(row = {}) {
  const resolved = resolveWeeklyMenuNutrition(row);
  const nutritionByTier =
    extractLegacyNutritionByTier(resolved.nutritionVariations)
    || normalizeNutritionByTier(row.nutrition_by_tier || row.nutritionByTier, row);
  const defaultNutrition = nutritionByTier[40] || nutritionByTier["40"];

  return {
    id: row.id,
    code: row.code || "CPL-MENU",
    name: row.name || "Menu",
    day: row.day || "",
    menuSlot: Number(row.menu_slot ?? getMenuSlot(row)),
    menuDate:
      row.menu_date
      || row.menuDate
      || getWeeklyMenuDate(Number(row.menu_slot ?? getMenuSlot(row))),
    category: "High Protein",
    plateId: resolved.plateId,
    linkedPlate: resolved.linkedPlate,
    nutritionSource: resolved.nutritionSource,
    hasWeeklyOverride: resolved.hasWeeklyOverride,
    ownNutritionVariations: resolved.ownNutritionVariations,
    nutritionVariations: resolved.nutritionVariations,
    protein: defaultNutrition.protein,
    carbs: defaultNutrition.carbs,
    fat: defaultNutrition.fat,
    fiber: defaultNutrition.fiber,
    sodium: defaultNutrition.sodium,
    potassium: defaultNutrition.potassium,
    kcal: defaultNutrition.kcal,
    availableProteinTiers: PROTEIN_TIERS,
    nutritionByTier,
    tags_ID: safeParseTags(row.tags_id, row.tags_ID || [row.day || "Today"]),
    tags_EN: safeParseTags(row.tags_en, row.tags_EN || [row.day || "Today"]),
    desc_ID: row.desc_id || row.desc_ID || "",
    desc_EN: row.desc_en || row.desc_EN || "",
    batch: row.batch || "CPL-BATCH",
    created_at: row.created_at,
  };
}

/**
 * Convert frontend weekly menu item to Supabase DB format.
 * Enforces the 3 mutually exclusive nutrition ownership modes:
 * - Linked canonical:  plate_id = UUID, nutrition_variations = null (no duplicate stored)
 * - Linked override:   plate_id = UUID, nutrition_variations = validated JSONB
 * - Standalone:        plate_id = null, nutrition_variations = validated JSONB
 */
export function toDatabaseFormat(item) {
  const plateId = item.plateId ?? item.plate_id ?? null;
  const explicitOverrideFlag =
    item.hasWeeklyOverride !== undefined
      ? Boolean(item.hasWeeklyOverride)
      : item.nutritionSource === "override";

  const isLinkedCanonical = Boolean(plateId) && !explicitOverrideFlag;

  let dbNutritionVariations = null;
  let legacyNutritionByTier = null;

  if (isLinkedCanonical) {
    // Canonical mode: store NULL in this_week_menu.nutrition_variations to prevent duplication.
    dbNutritionVariations = null;

    const canonicalSource =
      item.linkedPlate?.nutritionVariations
      || item.linkedPlate?.nutrition_variations
      || item.canonicalNutritionVariations
      || item.nutritionVariations
      || item.nutrition_variations;

    if (canonicalSource) {
      const check = validateNutritionVariations(canonicalSource);
      if (!check.valid) {
        throw new Error(
          `Canonical plate nutrition is invalid: ${check.errors[0]}`,
        );
      }
      legacyNutritionByTier = extractLegacyNutritionByTier(check.data);
    } else if (item.nutritionByTier || item.nutrition_by_tier) {
      const fromLegacy = buildNutritionVariationsFromLegacyTiers(
        item.nutritionByTier || item.nutrition_by_tier,
      );
      if (!fromLegacy) {
        throw new Error("Legacy nutrition_by_tier is incomplete or invalid.");
      }
      legacyNutritionByTier = extractLegacyNutritionByTier(fromLegacy);
    } else {
      throw new Error(
        "Linked canonical weekly menu requires the linked Hall of Plates nutrition data to keep legacy columns valid.",
      );
    }
  } else {
    const rawVariations =
      item.ownNutritionVariations !== undefined && item.ownNutritionVariations !== null
        ? item.ownNutritionVariations
        : item.nutritionVariations !== undefined && item.nutritionVariations !== null
          ? item.nutritionVariations
          : item.nutrition_variations;

    if (rawVariations !== undefined && rawVariations !== null) {
      const check = validateNutritionVariations(rawVariations);
      if (!check.valid) {
        throw new Error(`Invalid nutrition variations: ${check.errors[0]}`);
      }
      dbNutritionVariations = check.data;
      legacyNutritionByTier = extractLegacyNutritionByTier(check.data);
    } else if (item.nutritionByTier || item.nutrition_by_tier) {
      const fromLegacy = buildNutritionVariationsFromLegacyTiers(
        item.nutritionByTier || item.nutrition_by_tier,
      );
      if (!fromLegacy) {
        throw new Error(
          "Invalid nutrition data: every protein tier must have all 7 valid non-negative numbers.",
        );
      }
      dbNutritionVariations = fromLegacy;
      legacyNutritionByTier = extractLegacyNutritionByTier(fromLegacy);
    } else if (
      item.protein !== undefined
      && item.carbs !== undefined
      && item.fat !== undefined
      && item.kcal !== undefined
    ) {
      // Preset seed items that only supply a single baseline snapshot.
      const builtTiers = normalizeNutritionByTier(null, item);
      dbNutritionVariations = buildNutritionVariationsFromLegacyTiers(builtTiers);
      legacyNutritionByTier = extractLegacyNutritionByTier(dbNutritionVariations);
    } else {
      throw new Error(
        plateId
          ? "Weekly override requires complete nutrition variations."
          : "Unlinked weekly menu requires complete nutrition variations.",
      );
    }
  }

  const defaultNutrition = legacyNutritionByTier["40"] || legacyNutritionByTier[40];

  return {
    code: item.code,
    name: item.name,
    day: item.day,
    menu_slot: getMenuSlot(item),
    menu_date:
      item.menuDate
      || item.menu_date
      || getWeeklyMenuDate(getMenuSlot(item)),
    plate_id: plateId,
    nutrition_variations: dbNutritionVariations,
    protein: defaultNutrition.protein,
    carbs: defaultNutrition.carbs,
    fat: defaultNutrition.fat,
    fiber: defaultNutrition.fiber,
    sodium: defaultNutrition.sodium,
    potassium: defaultNutrition.potassium,
    kcal: defaultNutrition.kcal,
    nutrition_by_tier: legacyNutritionByTier,
    tags_id: Array.isArray(item.tags_ID) ? item.tags_ID : [],
    tags_en: Array.isArray(item.tags_EN) ? item.tags_EN : [],
    desc_id: item.desc_ID || "",
    desc_en: item.desc_EN || "",
    batch: item.batch || "BATCH-01",
  };
}

const DAY_ORDER_MAP = {
  mon: 1, senin: 1, monday: 1,
  tue: 2, selasa: 2, tuesday: 2,
  wed: 3, rabu: 3, wednesday: 3,
  thu: 4, kamis: 4, thursday: 4,
  fri: 5, jumat: 5, friday: 5,
  sat: 6, sabtu: 6, saturday: 6,
  sun: 7, minggu: 7, sunday: 7,
};

/** Resolve a menu to its fixed Monday-Saturday database slot. */
export function getMenuSlot(item = {}) {
  const explicitSlot = Number(item.menuSlot ?? item.menu_slot);
  if (Number.isInteger(explicitSlot) && explicitSlot >= 1 && explicitSlot <= 6) {
    return explicitSlot;
  }

  const text = `${item.day || ""} ${item.code || ""}`.toLowerCase();
  for (const [keyword, slot] of Object.entries(DAY_ORDER_MAP)) {
    if (slot <= 6 && text.includes(keyword)) return slot;
  }

  throw new Error("Hari menu harus berada pada slot Senin sampai Sabtu.");
}

/** Sort and deduplicate meals strictly from Monday (1) to Saturday (6) */
export function sortMealsByDay(meals = []) {
  const sorted = [...meals].sort((a, b) => {
    const textA = ((a.day || "") + " " + (a.code || "")).toLowerCase();
    const textB = ((b.day || "") + " " + (b.code || "")).toLowerCase();

    let rankA = 99;
    let rankB = 99;

    for (const [key, rank] of Object.entries(DAY_ORDER_MAP)) {
      if (textA.includes(key)) {
        rankA = Math.min(rankA, rank);
      }
      if (textB.includes(key)) {
        rankB = Math.min(rankB, rank);
      }
    }

    if (rankA !== rankB) {
      return rankA - rankB;
    }

    return (a.code || "").localeCompare(b.code || "");
  });

  // Deduplicate by day slot (keep first meal per day slot: Senin-Sabtu)
  const seenRanks = new Set();
  const result = [];

  for (const meal of sorted) {
    const text = ((meal.day || "") + " " + (meal.code || "")).toLowerCase();
    let rank = 99;
    for (const [key, r] of Object.entries(DAY_ORDER_MAP)) {
      if (text.includes(key)) {
        rank = Math.min(rank, r);
      }
    }

    if (rank <= 6) {
      if (!seenRanks.has(rank)) {
        seenRanks.add(rank);
        result.push(meal);
      }
    } else {
      result.push(meal);
    }
  }

  return result;
}

function isMissingPlateRelationError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "").toLowerCase();
  return (
    code === "PGRST200"
    || code === "42703"
    || code === "42P01"
    || message.includes("hall_of_plates")
    || message.includes("plate_id")
  );
}

/** Fetch all weekly menus from Supabase, joining canonical Hall of Plates when available. */
export async function fetchWeeklyMenusFromSupabase(client = supabase) {
  if (!client) {
    return { data: [], isFromDb: false, error: new Error("Database menu belum dikonfigurasi.") };
  }

  try {
    let { data, error } = await client
      .from("this_week_menu")
      .select(WEEKLY_MENU_SELECT_WITH_PLATE);

    if (error && isMissingPlateRelationError(error)) {
      const legacyResult = await client.from("this_week_menu").select("*");
      data = legacyResult.data;
      error = legacyResult.error;
    }

    if (error) {
      console.warn("Supabase menu fetch error:", error.message);
      return { data: [], isFromDb: false, error };
    }

    if (!data || data.length === 0) {
      return { data: [], isFromDb: true, error: null };
    }

    return {
      data: sortMealsByDay(data.map(normalizeMenuItem)),
      isFromDb: true,
      error: null,
    };
  } catch (err) {
    console.warn("Error calling Supabase menu API:", err);
    return { data: [], isFromDb: false, error: err };
  }
}

export function isLegacyImageNotNullError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "").toLowerCase();
  return code === "23502" && message.includes("image");
}

export function isMissingImageColumnError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "").toLowerCase();
  return (
    (code === "PGRST204" || code === "42703")
    && message.includes("image")
  );
}

/**
 * Resolve a guaranteed non-null TEXT value for `this_week_menu.image` on INSERT/UPSERT.
 * - Linked Hall of Plates entries prefer the linked plate's photo_url / photoUrl when available.
 * - Standalone entries without an uploaded image intentionally use "" (unused by UI/service).
 */
export function resolveWeeklyMenuImageValue(item = {}) {
  const linkedPhoto =
    item?.linkedPlate?.photoUrl
    ?? item?.linkedPlate?.photo_url
    ?? item?.hall_of_plates?.photo_url
    ?? item?.hall_of_plates?.photoUrl;
  const ownImage = item?.image;

  if (item?.plateId || item?.plate_id) {
    if (typeof linkedPhoto === "string" && linkedPhoto.trim()) {
      return linkedPhoto.trim();
    }
    if (typeof ownImage === "string" && ownImage.trim()) {
      return ownImage.trim();
    }
    return "";
  }

  if (typeof ownImage === "string" && ownImage.trim()) {
    return ownImage.trim();
  }
  if (typeof linkedPhoto === "string" && linkedPhoto.trim()) {
    return linkedPhoto.trim();
  }
  return "";
}

/**
 * Build an INSERT/UPSERT payload that always supplies a non-null `image` string
 * to satisfy production's `this_week_menu.image TEXT NOT NULL` constraint.
 * `toDatabaseFormat()` intentionally omits `image` so `UPDATE` calls preserve existing rows' images.
 */
export function toInsertDatabaseFormat(item) {
  return {
    ...toDatabaseFormat(item),
    image: resolveWeeklyMenuImageValue(item),
  };
}

/** Update or create the six fixed default slots without adding duplicates. */
export async function seedDefaultWeeklyMenus(client = supabase) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const insertPayloads = DEFAULT_WEEKLY_MENUS.map((item) =>
      toInsertDatabaseFormat(item),
    );
    let { data, error } = await client
      .from("this_week_menu")
      .upsert(insertPayloads, { onConflict: "menu_slot" })
      .select(WEEKLY_MENU_SELECT_WITH_PLATE);

    if (error && isMissingImageColumnError(error)) {
      const schemaWithoutImagePayloads = DEFAULT_WEEKLY_MENUS.map((item) =>
        toDatabaseFormat(item),
      );
      const retry = await client
        .from("this_week_menu")
        .upsert(schemaWithoutImagePayloads, { onConflict: "menu_slot" })
        .select(WEEKLY_MENU_SELECT_WITH_PLATE);
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    return { success: true, data: data.map(normalizeMenuItem) };
  } catch (error) {
    console.error("Failed to seed default weekly menus:", error);
    return { success: false, error: error.message };
  }
}

/** Create a new menu item in Supabase */
export async function createWeeklyMenuItem(item, client = supabase) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const insertPayload = toInsertDatabaseFormat(item);
    let { data, error } = await client
      .from("this_week_menu")
      .insert([insertPayload])
      .select(WEEKLY_MENU_SELECT_WITH_PLATE);

    if (error && isMissingImageColumnError(error)) {
      const retry = await client
        .from("this_week_menu")
        .insert([toDatabaseFormat(item)])
        .select(WEEKLY_MENU_SELECT_WITH_PLATE);
      data = retry.data;
      error = retry.error;
    }

    if (error) throw error;
    return { success: true, data: normalizeMenuItem(data[0]) };
  } catch (error) {
    console.error("Failed to create menu item in Supabase:", error);
    return { success: false, error: error.message };
  }
}

/** Update an existing menu item in Supabase */
export async function updateWeeklyMenuItem(id, item, client = supabase) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const payload = toDatabaseFormat(item);
    const { data, error } = await client
      .from("this_week_menu")
      .update(payload)
      .eq("id", id)
      .select(WEEKLY_MENU_SELECT_WITH_PLATE);

    if (error) throw error;
    return { success: true, data: normalizeMenuItem(data[0]) };
  } catch (error) {
    console.error("Failed to update menu item in Supabase:", error);
    return { success: false, error: error.message };
  }
}

/** Delete a menu item in Supabase */
export async function deleteWeeklyMenuItem(id, client = supabase) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const { error } = await client
      .from("this_week_menu")
      .delete()
      .eq("id", id);

    if (error) throw error;
    return { success: true };
  } catch (error) {
    console.error("Failed to delete menu item in Supabase:", error);
    return { success: false, error: error.message };
  }
}

/** Toggle availability of a menu item */
export async function toggleWeeklyMenuItemAvailability(
  id,
  currentAvailableState,
  client = supabase,
) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const { data, error } = await client
      .from("this_week_menu")
      .update({ available: !currentAvailableState })
      .eq("id", id)
      .select(WEEKLY_MENU_SELECT_WITH_PLATE);

    if (error) throw error;
    return { success: true, data: normalizeMenuItem(data[0]) };
  } catch (error) {
    console.error("Failed to toggle availability in Supabase:", error);
    return { success: false, error: error.message };
  }
}
