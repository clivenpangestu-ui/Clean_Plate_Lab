import test from 'node:test';
import assert from 'node:assert/strict';
import { supabase } from '../src/lib/supabase.js';
import {
  PROTEIN_TIERS,
  getMenuSlot,
  getMenuSlotFromDate,
  isMenuDateForSlot,
  getWeeklyMenuDate,
  formatNutritionValue,
  buildNutritionByTier,
  normalizeNutritionByTier,
  getMenuNutrition,
  getMenuNutritionForTier,
  sortMealsByDay,
  normalizeMenuItem,
  toDatabaseFormat,
  toInsertDatabaseFormat,
  resolveWeeklyMenuImageValue,
  fetchWeeklyMenusFromSupabase,
  seedDefaultWeeklyMenus,
  createWeeklyMenuItem,
  updateWeeklyMenuItem,
  isLegacyImageNotNullError,
  isMissingImageColumnError,
} from '../src/lib/menuService.js';

test('menu fetch never presents preset menus as live when database is unavailable', { skip: Boolean(supabase) }, async () => {
  const result = await fetchWeeklyMenusFromSupabase();
  assert.deepEqual(result.data, []);
  assert.equal(result.isFromDb, false);
  assert.ok(result.error);
});

test('getMenuSlot correctly resolves day slot from explicit slot or name', () => {
  assert.equal(getMenuSlot({ menu_slot: 1 }), 1);
  assert.equal(getMenuSlot({ menuSlot: 6 }), 6);
  assert.equal(getMenuSlot({ day: 'Monday / Senin', code: 'CPL-MON' }), 1);
  assert.equal(getMenuSlot({ day: 'Tuesday / Selasa' }), 2);
  assert.equal(getMenuSlot({ day: 'Wednesday / Rabu' }), 3);
  assert.equal(getMenuSlot({ day: 'Thursday / Kamis' }), 4);
  assert.equal(getMenuSlot({ day: 'Friday / Jumat' }), 5);
  assert.equal(getMenuSlot({ day: 'Saturday / Sabtu' }), 6);

  assert.throws(() => getMenuSlot({ day: 'Sunday / Minggu' }), /slot Senin sampai Sabtu/);
  assert.throws(() => getMenuSlot({}), /slot Senin sampai Sabtu/);
});

test('getMenuSlotFromDate and isMenuDateForSlot accurately identify week days', () => {
  // 2026-10-19 is a Monday (ISO day 1)
  assert.equal(getMenuSlotFromDate('2026-10-19'), 1);
  assert.equal(isMenuDateForSlot('2026-10-19', 1), true);
  assert.equal(isMenuDateForSlot('2026-10-19', 2), false);

  // 2026-10-24 is a Saturday (ISO day 6)
  assert.equal(getMenuSlotFromDate('2026-10-24'), 6);
  assert.equal(isMenuDateForSlot('2026-10-24', 6), true);

  // Invalid date strings return null / false
  assert.equal(getMenuSlotFromDate('invalid-date'), null);
  assert.equal(getMenuSlotFromDate(''), null);
  assert.equal(isMenuDateForSlot('not-a-date', 1), false);
});

test('getWeeklyMenuDate generates valid calendar dates within the week', () => {
  const refDate = new Date('2026-10-20T10:00:00'); // Tuesday
  const monday = getWeeklyMenuDate(1, refDate);
  const saturday = getWeeklyMenuDate(6, refDate);

  assert.equal(monday, '2026-10-19');
  assert.equal(saturday, '2026-10-24');

  // Invalid slots return empty string
  assert.equal(getWeeklyMenuDate(0), '');
  assert.equal(getWeeklyMenuDate(7), '');
});

test('formatNutritionValue formats numbers with 2 decimals and safely handles invalid values', () => {
  assert.equal(formatNutritionValue(82.4), '82,40');
  assert.equal(formatNutritionValue(100), '100,00');
  assert.equal(formatNutritionValue(0), '0,00');
  assert.equal(formatNutritionValue('45.5'), '45,50');
  assert.equal(formatNutritionValue(NaN), '—');
  assert.equal(formatNutritionValue(null), '—');
  assert.equal(formatNutritionValue(undefined), '—');
});

test('buildNutritionByTier scales nutrition proportionally for all 5 tiers', () => {
  const snapshot = {
    protein: 40,
    carbs: 60,
    fat: 20,
    fiber: 5,
    sodium: 400,
    potassium: 300,
    kcal: 580,
  };

  const byTier = buildNutritionByTier(snapshot);

  for (const tier of PROTEIN_TIERS) {
    assert.ok(byTier[tier], `Tier ${tier} must exist`);
    assert.equal(byTier[tier].protein, tier);

    const ratio = tier / 40;
    assert.equal(byTier[tier].carbs, Math.round(snapshot.carbs * ratio * 100) / 100);
    assert.equal(byTier[tier].kcal, Math.round(snapshot.kcal * ratio * 100) / 100);
  }
});

test('normalizeNutritionByTier ensures every nutrient is numeric and non-negative', () => {
  const corruptInput = {
    40: { protein: -10, carbs: 'invalid', fat: null },
  };

  const normalized = normalizeNutritionByTier(corruptInput, { protein: 40, carbs: 50, fat: 15 });

  for (const tier of PROTEIN_TIERS) {
    const data = normalized[tier];
    assert.ok(Number.isFinite(data.protein) && data.protein >= 0);
    assert.ok(Number.isFinite(data.carbs) && data.carbs >= 0);
    assert.ok(Number.isFinite(data.fat) && data.fat >= 0);
  }
});

test('getMenuNutritionForTier falls back to default 40g tier when requested tier is invalid', () => {
  const menu = {
    protein: 40,
    carbs: 50,
    fat: 15,
  };

  const tier40 = getMenuNutritionForTier(menu, 40);
  const tierInvalid = getMenuNutritionForTier(menu, 999);

  assert.equal(tier40.protein, 40);
  assert.equal(tierInvalid.protein, 40);
});

test('sortMealsByDay orders meals strictly Monday to Saturday and deduplicates slot conflicts', () => {
  const unorderedMeals = [
    { day: 'Friday / Jumat', code: 'CPL-FRI' },
    { day: 'Monday / Senin', code: 'CPL-MON-1' },
    { day: 'Monday / Senin', code: 'CPL-MON-DUPLICATE' },
    { day: 'Wednesday / Rabu', code: 'CPL-WED' },
    { day: 'Tuesday / Selasa', code: 'CPL-TUE' },
  ];

  const sorted = sortMealsByDay(unorderedMeals);

  assert.equal(sorted.length, 4); // Deduplicated Monday
  assert.equal(sorted[0].code, 'CPL-MON-1');
  assert.equal(sorted[1].code, 'CPL-TUE');
  assert.equal(sorted[2].code, 'CPL-WED');
  assert.equal(sorted[3].code, 'CPL-FRI');
});

test('normalizeMenuItem safely parses tags from arrays, JSON strings, or invalid strings', () => {
  const validArrayItem = normalizeMenuItem({
    code: 'CPL-MON',
    day: 'Monday / Senin',
    tags_id: ['Senin', '80g'],
    tags_en: ['Monday', '80g'],
  });
  assert.deepEqual(validArrayItem.tags_ID, ['Senin', '80g']);

  const jsonStringItem = normalizeMenuItem({
    code: 'CPL-TUE',
    day: 'Tuesday / Selasa',
    tags_id: '["Selasa", "High Protein"]',
    tags_en: '["Tuesday", "High Protein"]',
  });
  assert.deepEqual(jsonStringItem.tags_ID, ['Selasa', 'High Protein']);

  const corruptTagItem = normalizeMenuItem({
    code: 'CPL-WED',
    day: 'Wednesday / Rabu',
    tags_id: '{not a valid json array',
    tags_en: 12345,
  });
  assert.ok(Array.isArray(corruptTagItem.tags_ID));
  assert.ok(Array.isArray(corruptTagItem.tags_EN));
});

function makeTierVariations(baseKcal = 400, extra40 = {}) {
  return Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        original: {
          kcal: baseKcal + tier,
          protein: tier,
          carbs: 45 + tier,
          fat: 12,
          fiber: 1.5,
          sodium: 350 + tier,
          potassium: 140 + tier,
        },
        no_veg: null,
        no_carbs: null,
        no_egg: null,
        carb_swap: null,
        ...(tier === 40 ? extra40 : {}),
      },
    ]),
  );
}

test('canonical linked weekly menu reads nutrition live from joined hall_of_plates without duplicating data', () => {
  const canonicalVariations = makeTierVariations(500, {
    no_carbs: {
      kcal: 280,
      protein: 40,
      carbs: 6,
      fat: 10,
      fiber: 1.2,
      sodium: 310,
      potassium: 130,
    },
  });

  const normalized = normalizeMenuItem({
    id: 'w1',
    code: 'CPL-MON',
    name: 'Oyakodon',
    day: 'Monday / Senin',
    menu_slot: 1,
    menu_date: '2026-12-21',
    plate_id: 'plate-oyakodon',
    nutrition_variations: null,
    hall_of_plates: {
      id: 'plate-oyakodon',
      slug: 'oyakodon',
      name: 'Oyakodon',
      photo_url: '/images/oyakodon.webp',
      nutrition_variations: canonicalVariations,
    },
  });

  assert.equal(normalized.nutritionSource, 'canonical');
  assert.equal(normalized.plateId, 'plate-oyakodon');
  assert.equal(normalized.hasWeeklyOverride, false);
  assert.equal(normalized.ownNutritionVariations, null);
  assert.equal(getMenuNutrition(normalized, 40, 'original').kcal, 540);
  assert.equal(getMenuNutrition(normalized, 40, 'no_carbs').kcal, 280);
  assert.equal(getMenuNutrition(normalized, 40, 'no_veg'), null);

  // Saving in canonical mode keeps nutrition_variations === null in DB payload (no duplicate copy)
  const dbPayload = toDatabaseFormat(normalized);
  assert.equal(dbPayload.plate_id, 'plate-oyakodon');
  assert.equal(dbPayload.nutrition_variations, null);
  assert.equal(dbPayload.nutrition_by_tier['40'].kcal, 540);
  assert.equal(dbPayload.kcal, 540);
});

test('weekly override takes precedence over linked canonical plate and can be reverted back to canonical', () => {
  const canonicalVariations = makeTierVariations(500);
  const overrideVariations = makeTierVariations(620, {
    carb_swap: {
      kcal: 590,
      protein: 41,
      carbs: 48,
      fat: 11,
      fiber: 3.4,
      sodium: 360,
      potassium: 210,
    },
  });

  const normalized = normalizeMenuItem({
    id: 'w2',
    code: 'CPL-TUE',
    name: 'Oyakodon Special',
    day: 'Tuesday / Selasa',
    menu_slot: 2,
    menu_date: '2026-12-22',
    plate_id: 'plate-oyakodon',
    nutrition_variations: overrideVariations,
    hall_of_plates: {
      id: 'plate-oyakodon',
      name: 'Oyakodon',
      nutrition_variations: canonicalVariations,
    },
  });

  assert.equal(normalized.nutritionSource, 'override');
  assert.equal(normalized.hasWeeklyOverride, true);
  assert.equal(getMenuNutrition(normalized, 40, 'original').kcal, 660);
  assert.equal(getMenuNutrition(normalized, 40, 'carb_swap').kcal, 590);
  assert.equal(normalized.linkedPlate.nutritionVariations['40'].original.kcal, 540);

  const overridePayload = toDatabaseFormat(normalized);
  assert.equal(overridePayload.plate_id, 'plate-oyakodon');
  assert.equal(overridePayload.nutrition_variations['40'].original.kcal, 660);
  assert.equal(overridePayload.nutrition_variations['40'].carb_swap.kcal, 590);

  // Reverting override clears nutrition_variations back to null
  const revertedPayload = toDatabaseFormat({
    ...normalized,
    hasWeeklyOverride: false,
    nutritionSource: 'canonical',
  });
  assert.equal(revertedPayload.plate_id, 'plate-oyakodon');
  assert.equal(revertedPayload.nutrition_variations, null);
  assert.equal(revertedPayload.nutrition_by_tier['40'].kcal, 540);
});

test('standalone unlinked weekly menus maintain own nutrition_variations and reject invalid/incomplete payloads', () => {
  const standaloneVariations = makeTierVariations(410, {
    no_egg: {
      kcal: 380,
      protein: 34,
      carbs: 85,
      fat: 7,
      fiber: 1.5,
      sodium: 340,
      potassium: 160,
    },
  });

  const normalized = normalizeMenuItem({
    id: 'w3',
    code: 'CPL-WED',
    name: 'Experimental Dish',
    day: 'Wednesday / Rabu',
    menu_slot: 3,
    menu_date: '2026-12-23',
    plate_id: null,
    nutrition_variations: standaloneVariations,
  });

  assert.equal(normalized.nutritionSource, 'standalone');
  assert.equal(normalized.plateId, null);
  assert.equal(normalized.hasWeeklyOverride, false);
  assert.equal(getMenuNutrition(normalized, 40, 'original').kcal, 450);
  assert.equal(getMenuNutrition(normalized, 40, 'no_egg').kcal, 380);
  assert.equal(getMenuNutrition(normalized, 40, 'no_veg'), null);

  const payload = toDatabaseFormat(normalized);
  assert.equal(payload.plate_id, null);
  assert.equal(payload.nutrition_variations['40'].no_egg.kcal, 380);

  // Partial variation must be rejected rather than silently filled with zeros
  const partialVariations = makeTierVariations(410);
  partialVariations['40'].no_veg = { kcal: 400 };
  assert.throws(
    () =>
      toDatabaseFormat({
        code: 'CPL-WED',
        name: 'Bad Dish',
        day: 'Wednesday / Rabu',
        menuSlot: 3,
        menuDate: '2026-12-23',
        plateId: null,
        nutritionVariations: partialVariations,
      }),
    /Invalid nutrition variations/,
  );
});

test('legacy pre-migration rows without plate_id or nutrition_variations normalize cleanly with null optional variations', () => {
  const legacyTiers = Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        kcal: 350 + tier,
        protein: tier,
        carbs: 50,
        fat: 12,
        fiber: 0.2,
        sodium: 400,
        potassium: 150,
      },
    ]),
  );

  const normalized = normalizeMenuItem({
    id: 'legacy-1',
    code: 'CPL-THU',
    name: 'Legacy Dish',
    day: 'Thursday / Kamis',
    menu_slot: 4,
    menu_date: '2026-12-24',
    nutrition_by_tier: legacyTiers,
  });

  assert.equal(normalized.nutritionSource, 'standalone');
  assert.equal(normalized.plateId, null);
  assert.equal(getMenuNutrition(normalized, 40, 'original').kcal, 390);
  assert.equal(getMenuNutrition(normalized, 40, 'no_veg'), null);
  assert.equal(getMenuNutrition(normalized, 40, 'no_carbs'), null);
  assert.equal(getMenuNutrition(normalized, 40, 'no_egg'), null);
  assert.equal(getMenuNutrition(normalized, 40, 'carb_swap'), null);
});

test('fetchWeeklyMenusFromSupabase falls back cleanly when pre-migration DB lacks hall_of_plates relation', async () => {
  const calls = [];
  const legacyTiers = Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      { kcal: 300 + tier, protein: tier, carbs: 40, fat: 10, fiber: 1, sodium: 300, potassium: 120 },
    ]),
  );

  const mockClient = {
    from(table) {
      assert.equal(table, 'this_week_menu');
      return {
        async select(columns) {
          calls.push(columns);
          if (columns.includes('hall_of_plates')) {
            return {
              data: null,
              error: { code: 'PGRST200', message: 'Could not find a relationship between this_week_menu and hall_of_plates' },
            };
          }
          return {
            data: [
              {
                id: 'legacy-mon',
                code: 'CPL-MON',
                name: 'Legacy Monday',
                day: 'Monday / Senin',
                menu_slot: 1,
                menu_date: '2026-12-21',
                nutrition_by_tier: legacyTiers,
              },
            ],
            error: null,
          };
        },
      };
    },
  };

  const res = await fetchWeeklyMenusFromSupabase(mockClient);
  assert.equal(res.isFromDb, true);
  assert.equal(res.error, null);
  assert.equal(calls.length, 2);
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].name, 'Legacy Monday');
  assert.equal(getMenuNutrition(res.data[0], 40, 'original').kcal, 340);
  assert.equal(getMenuNutrition(res.data[0], 40, 'no_veg'), null);
});

test('createWeeklyMenuItem and updateWeeklyMenuItem send canonical plate_id with null nutrition_variations', async () => {
  const sentPayloads = [];
  const canonicalVariations = makeTierVariations(480);

  const mockClient = {
    from() {
      return {
        insert(rows) {
          sentPayloads.push({ op: 'insert', payload: rows[0] });
          return {
            async select() {
              return {
                data: [
                  {
                    id: 'w-new',
                    ...rows[0],
                    hall_of_plates: {
                      id: 'plate-1',
                      name: 'Oyakodon',
                      nutrition_variations: canonicalVariations,
                    },
                  },
                ],
                error: null,
              };
            },
          };
        },
        update(payload) {
          sentPayloads.push({ op: 'update', payload });
          return {
            eq() {
              return {
                async select() {
                  return {
                    data: [
                      {
                        id: 'w-new',
                        ...payload,
                        hall_of_plates: {
                          id: 'plate-1',
                          name: 'Oyakodon',
                          nutrition_variations: canonicalVariations,
                        },
                      },
                    ],
                    error: null,
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  const createRes = await createWeeklyMenuItem(
    {
      code: 'CPL-MON',
      name: 'Oyakodon',
      day: 'Monday / Senin',
      menuSlot: 1,
      menuDate: '2026-12-21',
      plateId: 'plate-1',
      hasWeeklyOverride: false,
      linkedPlate: { id: 'plate-1', name: 'Oyakodon', nutritionVariations: canonicalVariations },
    },
    mockClient,
  );

  assert.equal(createRes.success, true);
  assert.equal(sentPayloads[0].payload.plate_id, 'plate-1');
  assert.equal(sentPayloads[0].payload.nutrition_variations, null);
  assert.equal(createRes.data.nutritionSource, 'canonical');

  const overrideVariations = makeTierVariations(550);
  const updateRes = await updateWeeklyMenuItem(
    'w-new',
    {
      code: 'CPL-MON',
      name: 'Oyakodon Override',
      day: 'Monday / Senin',
      menuSlot: 1,
      menuDate: '2026-12-21',
      plateId: 'plate-1',
      hasWeeklyOverride: true,
      ownNutritionVariations: overrideVariations,
    },
    mockClient,
  );

  assert.equal(updateRes.success, true);
  assert.equal(sentPayloads[1].payload.plate_id, 'plate-1');
  assert.equal(sentPayloads[1].payload.nutrition_variations['40'].original.kcal, 590);
  assert.equal('image' in sentPayloads[1].payload, false);
  assert.equal(updateRes.data.nutritionSource, 'override');
});

test('resolveWeeklyMenuImageValue and toInsertDatabaseFormat always supply a non-null image string while preserving update payloads', () => {
  const variations = makeTierVariations(420);

  // 1. Standalone without image -> intentional ""
  assert.equal(resolveWeeklyMenuImageValue({}), '');
  assert.equal(resolveWeeklyMenuImageValue({ image: null }), '');
  assert.equal(resolveWeeklyMenuImageValue({ image: '   ' }), '');

  // 2. Standalone with explicit image -> trimmed string
  assert.equal(
    resolveWeeklyMenuImageValue({ image: ' https://example.com/dish.webp ' }),
    'https://example.com/dish.webp',
  );

  // 3. Linked Hall of Plates prefers linked plate photo_url / photoUrl even if item.image is ""
  assert.equal(
    resolveWeeklyMenuImageValue({
      plateId: 'plate-1',
      image: '',
      linkedPlate: { photoUrl: '/images/oyakodon.webp' },
    }),
    '/images/oyakodon.webp',
  );
  assert.equal(
    resolveWeeklyMenuImageValue({
      plate_id: 'plate-2',
      image: null,
      linkedPlate: { photo_url: 'https://cdn.example.com/plates/p2.webp' },
    }),
    'https://cdn.example.com/plates/p2.webp',
  );

  // 4. Linked Hall of Plates without photo -> safe non-null "" fallback
  assert.equal(
    resolveWeeklyMenuImageValue({
      plateId: 'plate-3',
      linkedPlate: { photoUrl: null, photo_url: '' },
    }),
    '',
  );

  // 5. toInsertDatabaseFormat includes image, while toDatabaseFormat (used for UPDATE) omits image
  const standaloneItem = {
    code: 'CPL-MON',
    name: 'Standalone Dish',
    day: 'Monday / Senin',
    menuSlot: 1,
    menuDate: '2026-12-21',
    plateId: null,
    nutritionVariations: variations,
  };
  const updatePayload = toDatabaseFormat(standaloneItem);
  const insertPayload = toInsertDatabaseFormat(standaloneItem);

  assert.equal('image' in updatePayload, false);
  assert.equal(insertPayload.image, '');
  assert.equal(typeof insertPayload.image, 'string');
});

test('createWeeklyMenuItem and seedDefaultWeeklyMenus send non-null image on first write and stay compatible if image column is dropped later', async () => {
  assert.equal(
    isLegacyImageNotNullError({
      code: '23502',
      message: 'null value in column "image" of relation "this_week_menu" violates not-null constraint',
    }),
    true,
  );
  assert.equal(
    isMissingImageColumnError({
      code: 'PGRST204',
      message: "Could not find the 'image' column of 'this_week_menu' in the schema cache",
    }),
    true,
  );
  assert.equal(
    isMissingImageColumnError({
      code: '42703',
      message: 'column "image" of relation "this_week_menu" does not exist',
    }),
    true,
  );
  assert.equal(
    isMissingImageColumnError({ code: '42703', message: 'column "plate_id" does not exist' }),
    false,
  );

  // 1. Standalone insert supplies image: "" on the FIRST request (satisfies NOT NULL without retry)
  const standalonePayloads = [];
  const strictNotNullClient = {
    from() {
      return {
        insert(rows) {
          standalonePayloads.push(rows[0]);
          return {
            async select() {
              if (typeof rows[0].image !== 'string') {
                return {
                  data: null,
                  error: {
                    code: '23502',
                    message: 'null value in column "image" of relation "this_week_menu" violates not-null constraint',
                  },
                };
              }
              return { data: [{ id: 'w-standalone', ...rows[0] }], error: null };
            },
          };
        },
      };
    },
  };

  const standaloneRes = await createWeeklyMenuItem(
    {
      code: 'CPL-MON',
      name: 'Standalone Dish',
      day: 'Monday / Senin',
      menuSlot: 1,
      menuDate: '2026-12-21',
      plateId: null,
      nutritionVariations: makeTierVariations(420),
    },
    strictNotNullClient,
  );

  assert.equal(standaloneRes.success, true);
  assert.equal(standalonePayloads.length, 1);
  assert.equal(standalonePayloads[0].image, '');

  // 2. Linked Hall of Plates insert supplies linkedPlate.photoUrl on the FIRST request
  const linkedPayloads = [];
  const canonicalVariations = makeTierVariations(480);
  const linkedClient = {
    from() {
      return {
        insert(rows) {
          linkedPayloads.push(rows[0]);
          return {
            async select() {
              if (typeof rows[0].image !== 'string') {
                return {
                  data: null,
                  error: {
                    code: '23502',
                    message: 'null value in column "image" of relation "this_week_menu" violates not-null constraint',
                  },
                };
              }
              return {
                data: [
                  {
                    id: 'w-linked',
                    ...rows[0],
                    hall_of_plates: {
                      id: 'plate-1',
                      name: 'Oyakodon',
                      photo_url: '/images/oyakodon.webp',
                      nutrition_variations: canonicalVariations,
                    },
                  },
                ],
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const linkedRes = await createWeeklyMenuItem(
    {
      code: 'CPL-TUE',
      name: 'Oyakodon',
      day: 'Tuesday / Selasa',
      menuSlot: 2,
      menuDate: '2026-12-22',
      plateId: 'plate-1',
      hasWeeklyOverride: false,
      linkedPlate: {
        id: 'plate-1',
        name: 'Oyakodon',
        photoUrl: '/images/oyakodon.webp',
        nutritionVariations: canonicalVariations,
      },
    },
    linkedClient,
  );

  assert.equal(linkedRes.success, true);
  assert.equal(linkedPayloads.length, 1);
  assert.equal(linkedPayloads[0].image, '/images/oyakodon.webp');
  assert.equal(linkedPayloads[0].nutrition_variations, null);

  // 3. Linked Hall of Plates entry without photo falls back safely to ""
  const linkedNoPhotoRes = await createWeeklyMenuItem(
    {
      code: 'CPL-WED',
      name: 'Plate Without Photo',
      day: 'Wednesday / Rabu',
      menuSlot: 3,
      menuDate: '2026-12-23',
      plateId: 'plate-no-photo',
      hasWeeklyOverride: false,
      linkedPlate: {
        id: 'plate-no-photo',
        name: 'Plate Without Photo',
        photoUrl: null,
        nutritionVariations: canonicalVariations,
      },
    },
    linkedClient,
  );

  assert.equal(linkedNoPhotoRes.success, true);
  assert.equal(linkedPayloads.length, 2);
  assert.equal(linkedPayloads[1].image, '');

  // 4. seedDefaultWeeklyMenus sends image: "" for all 6 slots on the FIRST upsert
  const upsertCalls = [];
  const seedClient = {
    from() {
      return {
        upsert(rows) {
          upsertCalls.push(rows);
          return {
            async select() {
              if (rows.some((row) => typeof row.image !== 'string')) {
                return {
                  data: null,
                  error: {
                    code: '23502',
                    message: 'null value in column "image" of relation "this_week_menu" violates not-null constraint',
                  },
                };
              }
              return {
                data: rows.map((row, idx) => ({ id: `seed-${idx + 1}`, ...row })),
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const seedRes = await seedDefaultWeeklyMenus(seedClient);
  assert.equal(seedRes.success, true);
  assert.equal(upsertCalls.length, 1);
  assert.equal(upsertCalls[0].length, 6);
  assert.equal(upsertCalls[0].every((row) => row.image === ''), true);

  // 5. Forward compatibility: if a future schema drops `image` (PGRST204), insert and seed retry without `image`
  const droppedColInserts = [];
  const droppedColUpserts = [];
  const futureClient = {
    from() {
      return {
        insert(rows) {
          droppedColInserts.push(rows[0]);
          return {
            async select() {
              if ('image' in rows[0]) {
                return {
                  data: null,
                  error: {
                    code: 'PGRST204',
                    message: "Could not find the 'image' column of 'this_week_menu' in the schema cache",
                  },
                };
              }
              return { data: [{ id: 'w-future', ...rows[0] }], error: null };
            },
          };
        },
        upsert(rows) {
          droppedColUpserts.push(rows);
          return {
            async select() {
              if ('image' in rows[0]) {
                return {
                  data: null,
                  error: {
                    code: 'PGRST204',
                    message: "Could not find the 'image' column of 'this_week_menu' in the schema cache",
                  },
                };
              }
              return {
                data: rows.map((row, idx) => ({ id: `seed-future-${idx + 1}`, ...row })),
                error: null,
              };
            },
          };
        },
      };
    },
  };

  const futureCreateRes = await createWeeklyMenuItem(
    {
      code: 'CPL-THU',
      name: 'Future Dish',
      day: 'Thursday / Kamis',
      menuSlot: 4,
      menuDate: '2026-12-24',
      plateId: null,
      nutritionVariations: makeTierVariations(450),
    },
    futureClient,
  );
  assert.equal(futureCreateRes.success, true);
  assert.equal(droppedColInserts.length, 2);
  assert.equal(droppedColInserts[0].image, '');
  assert.equal('image' in droppedColInserts[1], false);

  const futureSeedRes = await seedDefaultWeeklyMenus(futureClient);
  assert.equal(futureSeedRes.success, true);
  assert.equal(droppedColUpserts.length, 2);
  assert.equal(droppedColUpserts[0].every((row) => row.image === ''), true);
  assert.equal(droppedColUpserts[1].every((row) => !('image' in row)), true);
});
