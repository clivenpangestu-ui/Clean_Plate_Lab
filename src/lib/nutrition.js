export const PROTEIN_TIERS = [25, 40, 60, 80, 100];

export const MEAL_VARIATIONS = [
  { key: "original", labelEN: "Original", labelID: "Original" },
  { key: "no_veg", labelEN: "No Veg", labelID: "Tanpa Sayur" },
  { key: "no_carbs", labelEN: "No Carbs", labelID: "Tanpa Karbo" },
  { key: "no_egg", labelEN: "No Egg", labelID: "Tanpa Telur" },
  { key: "carb_swap", labelEN: "Carb Swap", labelID: "Tukar Karbo" },
];

export const MEAL_VARIATION_KEYS = MEAL_VARIATIONS.map((item) => item.key);

export const OPTIONAL_VARIATION_KEYS = MEAL_VARIATION_KEYS.filter(
  (key) => key !== "original",
);

export const NUTRITION_FIELDS = [
  "kcal",
  "protein",
  "carbs",
  "fat",
  "fiber",
  "sodium",
  "potassium",
];

const PROTEIN_TIER_KEYS = PROTEIN_TIERS.map(String);
const NUTRITION_FIELD_SET = new Set(NUTRITION_FIELDS);
const VARIATION_KEY_SET = new Set(MEAL_VARIATION_KEYS);
const TIER_KEY_SET = new Set(PROTEIN_TIER_KEYS);

const nutritionFormatters = new Map();

/** Format nutrition data consistently with two decimal places. */
export function formatNutritionValue(value, locale = "id-ID") {
  if (value === null || value === undefined || value === "") return "—";
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return "—";

  if (!nutritionFormatters.has(locale)) {
    nutritionFormatters.set(
      locale,
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: false,
      }),
    );
  }

  return nutritionFormatters.get(locale).format(numericValue);
}

export function roundNutritionValue(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return NaN;
  return Math.round(Number((num * 100).toPrecision(12))) / 100;
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isEmptyFieldValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return false;
}

/**
 * Parse a numeric form draft input (number or numeric string) into a rounded
 * finite non-negative number without coercing blanks or booleans.
 */
export function parseNonNegativeNumber(raw) {
  if (isEmptyFieldValue(raw) || typeof raw === "boolean") {
    return { valid: false, value: null };
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 0) {
    return { valid: false, value: null };
  }
  return { valid: true, value: roundNutritionValue(num) };
}

/**
 * Returns true only if a draft variation represents an intentionally blank form
 * state: null, undefined, or an object with no unknown keys whose entered fields
 * are all blank ("" / null / undefined).
 */
export function isBlankVariationDraft(draft) {
  if (draft === null || draft === undefined) return true;
  if (!isPlainObject(draft)) return false;
  const keys = Object.keys(draft);
  if (keys.some((key) => !NUTRITION_FIELD_SET.has(key))) return false;
  return keys.every((key) => isEmptyFieldValue(draft[key]));
}

/**
 * Normalize a single Admin form draft snapshot (where HTML inputs may hold strings
 * or empty strings) into strict JSON-ready values BEFORE validation/saving:
 * - For optional variations, an all-blank draft becomes JSON `null` (never "" or {}).
 * - Parseable numeric strings (e.g. "454.63") become rounded JS numbers.
 * - Partial, blank-on-required, negative, or non-numeric fields remain invalid so
 *   strict validation rejects them loudly (never silently coerced to 0).
 */
export function normalizeNutritionSnapshotDraft(draft, { allowBlankAsNull = false } = {}) {
  if (allowBlankAsNull && isBlankVariationDraft(draft)) {
    return null;
  }

  if (!isPlainObject(draft)) {
    return draft;
  }

  const normalized = {};

  for (const key of Object.keys(draft)) {
    if (!NUTRITION_FIELD_SET.has(key)) {
      normalized[key] = draft[key];
    }
  }

  for (const field of NUTRITION_FIELDS) {
    const raw = draft[field];
    if (isEmptyFieldValue(raw)) {
      normalized[field] = null;
      continue;
    }
    const parsed = parseNonNegativeNumber(raw);
    normalized[field] = parsed.valid ? parsed.value : raw;
  }

  return normalized;
}

/**
 * Normalize an Admin form Tier x Variation draft BEFORE running strict
 * validateNutritionVariations() or saving to Supabase:
 * - Ensures all 5 tiers and all 5 variation keys exist when present in the draft.
 * - Converts blank optional variation drafts into strict JSON `null`.
 * - Converts numeric input strings into JS numbers.
 * - Never coerces missing/invalid inputs to 0 and never fabricates values.
 */
export function normalizeNutritionVariationsDraft(draft) {
  if (!isPlainObject(draft)) return draft;

  const normalized = {};

  for (const key of Object.keys(draft)) {
    if (!TIER_KEY_SET.has(key)) {
      normalized[key] = draft[key];
    }
  }

  for (const tierKey of PROTEIN_TIER_KEYS) {
    const rawTier = draft[tierKey];
    if (!isPlainObject(rawTier)) {
      normalized[tierKey] = rawTier;
      continue;
    }

    const normalizedTier = {};
    for (const key of Object.keys(rawTier)) {
      if (!VARIATION_KEY_SET.has(key)) {
        normalizedTier[key] = rawTier[key];
      }
    }

    normalizedTier.original = normalizeNutritionSnapshotDraft(rawTier.original, {
      allowBlankAsNull: false,
    });

    for (const varKey of OPTIONAL_VARIATION_KEYS) {
      normalizedTier[varKey] = normalizeNutritionSnapshotDraft(rawTier[varKey], {
        allowBlankAsNull: true,
      });
    }

    normalized[tierKey] = normalizedTier;
  }

  return normalized;
}

/**
 * STRICT validator mirroring public.is_valid_nutrition_snapshot(jsonb) 1:1.
 * - Must be a plain object with the exact 7 required keys (no missing or extra keys).
 * - Every value must be a finite JS number >= 0 (rejects strings, "", null, booleans, negatives).
 */
export function validateNutritionSnapshot(snapshot, contextLabel = "nutrition") {
  if (!isPlainObject(snapshot)) {
    return {
      valid: false,
      snapshot: null,
      errors: [`${contextLabel}: must be a nutrition object with all 7 parameters.`],
    };
  }

  const errors = [];
  const keys = Object.keys(snapshot);
  const extraKeys = keys.filter((key) => !NUTRITION_FIELD_SET.has(key));
  if (extraKeys.length > 0) {
    errors.push(`${contextLabel}: unexpected fields (${extraKeys.join(", ")}).`);
  }

  const normalized = {};
  for (const field of NUTRITION_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(snapshot, field)) {
      errors.push(`${contextLabel}.${field}: missing required field.`);
      continue;
    }
    const val = snapshot[field];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
      errors.push(`${contextLabel}.${field}: must be a non-negative number.`);
    } else {
      normalized[field] = roundNutritionValue(val);
    }
  }

  if (errors.length > 0) {
    return { valid: false, snapshot: null, errors };
  }

  return { valid: true, snapshot: normalized, errors: [] };
}

/**
 * Create an empty Tier x Variation skeleton with JSON null values (zero fabricated numbers).
 */
export function createEmptyNutritionVariations() {
  return Object.fromEntries(
    PROTEIN_TIER_KEYS.map((tierKey) => [
      tierKey,
      Object.fromEntries(MEAL_VARIATION_KEYS.map((varKey) => [varKey, null])),
    ]),
  );
}

/**
 * STRICT validator mirroring public.is_valid_nutrition_variations(jsonb) 1:1:
 * - Must have exact 5 tier keys ("25", "40", "60", "80", "100").
 * - Each tier must have exact 5 variation keys ("original", "no_veg", "no_carbs", "no_egg", "carb_swap").
 * - "original" MUST be a valid 7-number snapshot (never null, empty object, or blank).
 * - Optional variations MUST be strictly `null` OR a valid 7-number snapshot.
 *   Rejects missing keys, empty strings, empty objects {}, blank-string objects,
 *   partial snapshots, stringified numbers, and negatives.
 *
 * Every payload accepted by this function is guaranteed to pass SQL validation.
 */
export function validateNutritionVariations(raw) {
  if (!isPlainObject(raw)) {
    return {
      valid: false,
      data: null,
      errors: ["Nutrition variations must be an object keyed by protein tiers (25, 40, 60, 80, 100)."],
    };
  }

  const errors = [];
  const extraTiers = Object.keys(raw).filter((key) => !TIER_KEY_SET.has(key));
  if (extraTiers.length > 0) {
    errors.push(`Unexpected protein tiers: ${extraTiers.join(", ")}.`);
  }

  const normalized = {};

  for (const tierKey of PROTEIN_TIER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, tierKey)) {
      errors.push(`Tier ${tierKey}g: missing protein tier key.`);
      continue;
    }

    const rawTier = raw[tierKey];
    if (!isPlainObject(rawTier)) {
      errors.push(`Tier ${tierKey}g: must be a nutrition variations object.`);
      continue;
    }

    const extraVariations = Object.keys(rawTier).filter(
      (key) => !VARIATION_KEY_SET.has(key),
    );
    if (extraVariations.length > 0) {
      errors.push(
        `Tier ${tierKey}g: unexpected variations (${extraVariations.join(", ")}).`,
      );
    }

    const normalizedTier = {};

    // "original" is strictly required for every protein tier.
    if (!Object.prototype.hasOwnProperty.call(rawTier, "original")) {
      errors.push(`Tier ${tierKey}g (original): missing required variation key.`);
    } else {
      const originalCheck = validateNutritionSnapshot(
        rawTier.original,
        `Tier ${tierKey}g (original)`,
      );
      if (!originalCheck.valid) {
        errors.push(...originalCheck.errors);
      } else {
        normalizedTier.original = originalCheck.snapshot;
      }
    }

    // The 4 optional variations must exist as keys and be strictly JSON null or a complete valid 7-number snapshot.
    for (const varKey of OPTIONAL_VARIATION_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(rawTier, varKey)) {
        errors.push(`Tier ${tierKey}g (${varKey}): missing required variation key.`);
        continue;
      }

      const rawVariation = rawTier[varKey];
      if (rawVariation === null) {
        normalizedTier[varKey] = null;
      } else {
        const varCheck = validateNutritionSnapshot(
          rawVariation,
          `Tier ${tierKey}g (${varKey})`,
        );
        if (!varCheck.valid) {
          errors.push(...varCheck.errors);
        } else {
          normalizedTier[varKey] = varCheck.snapshot;
        }
      }
    }

    normalized[tierKey] = normalizedTier;
  }

  if (errors.length > 0) {
    return { valid: false, data: null, errors };
  }

  return { valid: true, data: normalized, errors: [] };
}

/**
 * Wrap a legacy 5-tier object (nutrition_by_tier) verbatim into Tier x Variation format.
 * Preserves existing values without coercion or scaling; optional variations remain null.
 * Returns null if any tier's "original" snapshot is missing or invalid.
 */
export function buildNutritionVariationsFromLegacyTiers(legacyTiers) {
  if (!isPlainObject(legacyTiers)) {
    return null;
  }

  const candidate = {};
  for (const tierKey of PROTEIN_TIER_KEYS) {
    const rawTier = legacyTiers[tierKey] ?? legacyTiers[Number(tierKey)];
    if (!isPlainObject(rawTier)) {
      return null;
    }

    const kcalValue = rawTier.kcal !== undefined ? rawTier.kcal : rawTier.calories;
    candidate[tierKey] = {
      original: {
        kcal: kcalValue,
        protein: rawTier.protein,
        carbs: rawTier.carbs,
        fat: rawTier.fat,
        fiber: rawTier.fiber,
        sodium: rawTier.sodium,
        potassium: rawTier.potassium,
      },
      no_veg: null,
      no_carbs: null,
      no_egg: null,
      carb_swap: null,
    };
  }

  const validation = validateNutritionVariations(candidate);
  return validation.valid ? validation.data : null;
}

/**
 * Extract legacy nutrition_by_tier ({ "25": original, ... }) from a validated
 * Tier x Variation matrix for backward compatibility with legacy DB columns.
 */
export function extractLegacyNutritionByTier(nutritionVariations) {
  const validation = validateNutritionVariations(nutritionVariations);
  if (!validation.valid) return null;

  return Object.fromEntries(
    PROTEIN_TIER_KEYS.map((tierKey) => [
      tierKey,
      { ...validation.data[tierKey].original },
    ]),
  );
}

/**
 * Retrieve the exact 7-parameter nutrition snapshot for a (proteinTier, variation) pair.
 * Returns null if the selected variation has no verified nutrition data yet
 * (never falls back to "original" or fabricated estimates).
 */
export function getNutritionForSelection(
  nutritionVariations,
  tier = 40,
  variation = "original",
) {
  if (!isPlainObject(nutritionVariations)) return null;

  const normalizedTier = PROTEIN_TIERS.includes(Number(tier))
    ? String(Number(tier))
    : "40";
  const normalizedVariation = VARIATION_KEY_SET.has(variation)
    ? variation
    : "original";

  const tierObj =
    nutritionVariations[normalizedTier]
    ?? nutritionVariations[Number(normalizedTier)];
  if (!isPlainObject(tierObj)) return null;

  const snapshot = tierObj[normalizedVariation];
  const check = validateNutritionSnapshot(snapshot);
  return check.valid ? check.snapshot : null;
}

/**
 * Classify a single variation entry (supports Admin form drafts as well as stored data):
 * - "pending": null or all 7 draft inputs blank
 * - "complete": all 7 fields are valid non-negative numbers (or valid numeric draft strings)
 * - "incomplete": partially filled, negative, non-numeric, or contains unexpected keys
 */
export function getVariationStatus(rawVariation) {
  if (isBlankVariationDraft(rawVariation)) return "pending";
  const normalized = normalizeNutritionSnapshotDraft(rawVariation, {
    allowBlankAsNull: false,
  });
  return validateNutritionSnapshot(normalized).valid
    ? "complete"
    : "incomplete";
}

/**
 * Compute per-tier and overall completion counts across all 25 Tier x Variation combinations.
 */
export function getNutritionCompletionSummary(nutritionVariations) {
  let completedCount = 0;
  let incompleteCount = 0;
  let pendingCount = 0;
  const byTier = {};

  for (const tier of PROTEIN_TIERS) {
    const tierKey = String(tier);
    const tierObj = isPlainObject(nutritionVariations)
      ? nutritionVariations[tierKey] ?? nutritionVariations[tier]
      : null;

    let tierCompleted = 0;
    let tierIncomplete = 0;
    let tierPending = 0;
    const variationStatuses = {};

    for (const varKey of MEAL_VARIATION_KEYS) {
      const status = getVariationStatus(isPlainObject(tierObj) ? tierObj[varKey] : null);
      variationStatuses[varKey] = status;
      if (status === "complete") tierCompleted += 1;
      else if (status === "incomplete") tierIncomplete += 1;
      else tierPending += 1;
    }

    completedCount += tierCompleted;
    incompleteCount += tierIncomplete;
    pendingCount += tierPending;

    byTier[tier] = {
      total: MEAL_VARIATION_KEYS.length,
      completed: tierCompleted,
      incomplete: tierIncomplete,
      pending: tierPending,
      originalComplete: variationStatuses.original === "complete",
      variations: variationStatuses,
    };
  }

  return {
    totalCombinations: PROTEIN_TIERS.length * MEAL_VARIATION_KEYS.length,
    completedCount,
    incompleteCount,
    pendingCount,
    byTier,
  };
}
