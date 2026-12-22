import test from "node:test";
import assert from "node:assert/strict";
import {
  PROTEIN_TIERS,
  MEAL_VARIATIONS,
  MEAL_VARIATION_KEYS,
  NUTRITION_FIELDS,
  createEmptyNutritionVariations,
  normalizeNutritionSnapshotDraft,
  normalizeNutritionVariationsDraft,
  validateNutritionSnapshot,
  validateNutritionVariations,
  buildNutritionVariationsFromLegacyTiers,
  extractLegacyNutritionByTier,
  getNutritionForSelection,
  getVariationStatus,
  getNutritionCompletionSummary,
} from "../src/lib/nutrition.js";

function makeSnapshot(offset = 0) {
  return {
    kcal: 450 + offset,
    protein: 40 + offset,
    carbs: 50 + offset,
    fat: 10 + offset,
    fiber: 2.5 + offset,
    sodium: 380 + offset,
    potassium: 120 + offset,
  };
}

function makeValidVariations({ withNoCarbs40 = false } = {}) {
  return Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        original: makeSnapshot(tier),
        no_veg: null,
        no_carbs: withNoCarbs40 && tier === 40 ? makeSnapshot(5) : null,
        no_egg: null,
        carb_swap: null,
      },
    ]),
  );
}

test("constants expose all 5 protein tiers, 5 meal variations, and 7 nutrition fields", () => {
  assert.deepEqual(PROTEIN_TIERS, [25, 40, 60, 80, 100]);
  assert.equal(MEAL_VARIATIONS.length, 5);
  assert.deepEqual(MEAL_VARIATION_KEYS, [
    "original",
    "no_veg",
    "no_carbs",
    "no_egg",
    "carb_swap",
  ]);
  assert.deepEqual(NUTRITION_FIELDS, [
    "kcal",
    "protein",
    "carbs",
    "fat",
    "fiber",
    "sodium",
    "potassium",
  ]);
});

test("validateNutritionSnapshot strictly matches SQL contract: 7 finite non-negative JS numbers only", () => {
  const res = validateNutritionSnapshot({
    kcal: 454.634,
    protein: 40.495,
    carbs: 50.85,
    fat: 0,
    fiber: 0.03,
    sodium: 378.33,
    potassium: 70.13,
  });

  assert.equal(res.valid, true);
  assert.deepEqual(res.snapshot, {
    kcal: 454.63,
    protein: 40.5,
    carbs: 50.85,
    fat: 0,
    fiber: 0.03,
    sodium: 378.33,
    potassium: 70.13,
  });

  // Stringified numbers must be normalized via normalizeNutritionSnapshotDraft first, NOT accepted raw
  assert.equal(
    validateNutritionSnapshot({ ...makeSnapshot(), kcal: "454.63" }).valid,
    false,
  );
});

test("validateNutritionSnapshot rejects missing, negative, non-numeric, blank, boolean, or extra keys", () => {
  assert.equal(validateNutritionSnapshot(null).valid, false);
  assert.equal(validateNutritionSnapshot({}).valid, false);
  assert.equal(validateNutritionSnapshot("").valid, false);
  assert.equal(validateNutritionSnapshot({ ...makeSnapshot(), kcal: -1 }).valid, false);
  assert.equal(validateNutritionSnapshot({ ...makeSnapshot(), fiber: "" }).valid, false);
  assert.equal(validateNutritionSnapshot({ ...makeSnapshot(), sodium: "abc" }).valid, false);
  assert.equal(validateNutritionSnapshot({ ...makeSnapshot(), fat: true }).valid, false);
  assert.equal(
    validateNutritionSnapshot({ ...makeSnapshot(), calories: 500 }).valid,
    false,
  );

  const partial = makeSnapshot();
  delete partial.potassium;
  assert.equal(validateNutritionSnapshot(partial).valid, false);
});

test("validateNutritionVariations strictly matches SQL contract: rejects empty strings, empty objects, blank objects, and missing keys", () => {
  const valid = makeValidVariations({ withNoCarbs40: true });
  const ok = validateNutritionVariations(valid);
  assert.equal(ok.valid, true);
  assert.equal(ok.data["40"].no_carbs.kcal, 455);
  assert.equal(ok.data["40"].no_veg, null);

  // Missing variation key (omitted) -> MUST FAIL (matches SQL ?& all_variations)
  const missingKey = makeValidVariations();
  delete missingKey["40"].no_veg;
  const missingRes = validateNutritionVariations(missingKey);
  assert.equal(missingRes.valid, false);
  assert.ok(missingRes.errors.some((e) => e.includes("40g (no_veg)")));

  // Empty string "" -> MUST FAIL
  const emptyString = makeValidVariations();
  emptyString["40"].no_veg = "";
  assert.equal(validateNutritionVariations(emptyString).valid, false);

  // Empty object {} -> MUST FAIL
  const emptyObject = makeValidVariations();
  emptyObject["40"].no_veg = {};
  assert.equal(validateNutritionVariations(emptyObject).valid, false);

  // Object of blank strings -> MUST FAIL directly (must go through draft normalizer first)
  const blankStrings = makeValidVariations();
  blankStrings["60"].carb_swap = {
    kcal: "",
    protein: "",
    carbs: "",
    fat: "",
    fiber: "",
    sodium: "",
    potassium: "",
  };
  assert.equal(validateNutritionVariations(blankStrings).valid, false);

  // Unknown key with blank string -> MUST FAIL
  const bogusBlank = makeValidVariations();
  bogusBlank["60"].carb_swap = { bogus: "" };
  assert.equal(validateNutritionVariations(bogusBlank).valid, false);

  // Missing / null original on any tier -> MUST FAIL
  const nullOriginal = makeValidVariations();
  nullOriginal["80"].original = null;
  const nullOrigRes = validateNutritionVariations(nullOriginal);
  assert.equal(nullOrigRes.valid, false);
  assert.ok(nullOrigRes.errors.some((e) => e.includes("80g (original)")));

  // Partially filled optional variation -> MUST FAIL
  const partialOptional = makeValidVariations();
  partialOptional["40"].no_veg = { kcal: 420, protein: 40 };
  const partialRes = validateNutritionVariations(partialOptional);
  assert.equal(partialRes.valid, false);
  assert.ok(partialRes.errors.some((e) => e.includes("40g (no_veg)")));

  // Extra tier or extra variation key -> MUST FAIL
  const extraTier = { ...makeValidVariations(), 120: makeValidVariations()["100"] };
  assert.equal(validateNutritionVariations(extraTier).valid, false);

  const extraVar = makeValidVariations();
  extraVar["25"].extra_sauce = makeSnapshot();
  assert.equal(validateNutritionVariations(extraVar).valid, false);
});

test("normalizeNutritionVariationsDraft converts blank admin form inputs to JSON null and parses numeric strings before validation", () => {
  const formDraft = Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        original: {
          kcal: `${450 + tier}.634`,
          protein: `${tier}.495`,
          carbs: "50.85",
          fat: "10",
          fiber: "0.03",
          sodium: "378.33",
          potassium: "70.13",
        },
        no_veg: {
          kcal: "",
          protein: " ",
          carbs: "",
          fat: "",
          fiber: "",
          sodium: "",
          potassium: "",
        },
        no_carbs:
          tier === 40
            ? {
                kcal: "265.5",
                protein: "40",
                carbs: "5.2",
                fat: "8.5",
                fiber: "0.03",
                sodium: "350",
                potassium: "68",
              }
            : null,
        no_egg: undefined,
        carb_swap: {},
      },
    ]),
  );

  const prepared = normalizeNutritionVariationsDraft(formDraft);
  const validation = validateNutritionVariations(prepared);

  assert.equal(validation.valid, true);
  assert.equal(validation.data["40"].original.kcal, 490.63);
  assert.equal(validation.data["40"].original.protein, 40.5);
  assert.equal(validation.data["40"].no_veg, null);
  assert.equal(validation.data["40"].no_carbs.kcal, 265.5);
  assert.equal(validation.data["40"].no_egg, null);
  assert.equal(validation.data["40"].carb_swap, null);
  assert.equal(JSON.stringify(validation.data).includes('""'), false);

  // Blank original in draft must still FAIL strict validation (never coerced to 0)
  const blankOrigDraft = structuredClone(formDraft);
  blankOrigDraft["40"].original.kcal = "";
  assert.equal(
    validateNutritionVariations(normalizeNutritionVariationsDraft(blankOrigDraft)).valid,
    false,
  );

  // Partially filled optional draft must still FAIL strict validation
  const partialOptDraft = structuredClone(formDraft);
  partialOptDraft["40"].no_veg.kcal = "420";
  assert.equal(
    validateNutritionVariations(normalizeNutritionVariationsDraft(partialOptDraft)).valid,
    false,
  );

  // Unexpected key in blank optional draft must NOT silently become null
  const bogusDraft = structuredClone(formDraft);
  bogusDraft["40"].no_veg = { bogus: "" };
  assert.equal(
    validateNutritionVariations(normalizeNutritionVariationsDraft(bogusDraft)).valid,
    false,
  );

  // Direct snapshot draft normalizer check
  assert.equal(
    normalizeNutritionSnapshotDraft({ kcal: "", protein: "" }, { allowBlankAsNull: true }),
    null,
  );
});

test("createEmptyNutritionVariations creates all-null skeleton with zero fabricated values", () => {
  const empty = createEmptyNutritionVariations();
  for (const tier of PROTEIN_TIERS) {
    for (const varKey of MEAL_VARIATION_KEYS) {
      assert.equal(empty[String(tier)][varKey], null);
    }
  }
  assert.equal(validateNutritionVariations(empty).valid, false);
});

test("buildNutritionVariationsFromLegacyTiers preserves exact values verbatim without coercion or scaling", () => {
  const legacy = Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        calories: 300 + tier,
        protein: tier + 0.5,
        carbs: 40 + tier,
        fat: 8.25,
        fiber: 0.12,
        sodium: 250 + tier,
        potassium: 70 + tier,
      },
    ]),
  );

  const variations = buildNutritionVariationsFromLegacyTiers(legacy);
  assert.ok(variations);
  assert.equal(variations["40"].original.kcal, 340);
  assert.equal(variations["40"].original.protein, 40.5);
  assert.equal(variations["40"].no_veg, null);
  assert.equal(variations["40"].no_carbs, null);
  assert.equal(variations["40"].no_egg, null);
  assert.equal(variations["40"].carb_swap, null);

  // Rejects legacy object containing negative or missing values (never coerces to 0)
  const corruptLegacy = {
    ...legacy,
    60: { ...legacy["60"], sodium: -10 },
  };
  assert.equal(buildNutritionVariationsFromLegacyTiers(corruptLegacy), null);

  const extracted = extractLegacyNutritionByTier(variations);
  assert.deepEqual(extracted["40"], variations["40"].original);
});

test("getNutritionForSelection returns exact snapshot or null when variation is pending (never falls back to original)", () => {
  const variations = makeValidVariations({ withNoCarbs40: true });

  const orig40 = getNutritionForSelection(variations, 40, "original");
  assert.equal(orig40.kcal, 490);

  const noCarbs40 = getNutritionForSelection(variations, 40, "no_carbs");
  assert.equal(noCarbs40.kcal, 455);

  // Unfilled variation returns null — NEVER falls back to original
  assert.equal(getNutritionForSelection(variations, 40, "no_veg"), null);
  assert.equal(getNutritionForSelection(variations, 80, "no_carbs"), null);
});

test("getVariationStatus and getNutritionCompletionSummary accurately report complete, incomplete, and pending states", () => {
  const variations = makeValidVariations({ withNoCarbs40: true });
  variations["60"].no_egg = { kcal: "500", protein: "60" }; // partially filled draft -> incomplete
  variations["80"].no_veg = { kcal: "", protein: "", carbs: "", fat: "", fiber: "", sodium: "", potassium: "" }; // all-blank draft -> pending

  assert.equal(getVariationStatus(variations["40"].original), "complete");
  assert.equal(getVariationStatus(variations["40"].no_veg), "pending");
  assert.equal(getVariationStatus(variations["80"].no_veg), "pending");
  assert.equal(getVariationStatus(variations["60"].no_egg), "incomplete");

  const summary = getNutritionCompletionSummary(variations);
  assert.equal(summary.totalCombinations, 25);
  assert.equal(summary.completedCount, 6); // 5 originals + 40g no_carbs
  assert.equal(summary.incompleteCount, 1); // 60g no_egg
  assert.equal(summary.pendingCount, 18);
  assert.equal(summary.byTier[40].completed, 2);
  assert.equal(summary.byTier[40].originalComplete, true);
  assert.equal(summary.byTier[60].incomplete, 1);
});
