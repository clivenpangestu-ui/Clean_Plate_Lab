import test from "node:test";
import assert from "node:assert/strict";
import {
  HALL_OF_PLATES_BUCKET,
  HALL_OF_PLATES_TABLE,
  MAX_PHOTO_BYTES,
  validatePhotoFile,
  buildPlatePhotoPath,
  isManagedStoragePhotoPath,
  isHallOfPlatesMigrationPendingError,
  normalizeHallOfPlatesItem,
  toHallOfPlatesDatabaseFormat,
  getHallOfPlatesNutrition,
  computeReorderedPlateItems,
  fetchHallOfPlatesFromSupabase,
  createHallOfPlatesItem,
  updateHallOfPlatesItem,
  deleteHallOfPlatesItem,
  reorderHallOfPlatesItems,
} from "../src/lib/hallOfPlatesService.js";
import { PROTEIN_TIERS } from "../src/lib/nutrition.js";

function makeVariations(baseOffset = 0, overrides = {}) {
  return Object.fromEntries(
    PROTEIN_TIERS.map((tier) => [
      String(tier),
      {
        original: {
          kcal: 300 + tier + baseOffset,
          protein: tier,
          carbs: 40 + tier,
          fat: 10,
          fiber: 1.5,
          sodium: 300 + tier,
          potassium: 100 + tier,
        },
        no_veg: null,
        no_carbs: null,
        no_egg: null,
        carb_swap: null,
        ...(overrides[tier] || {}),
      },
    ]),
  );
}

function makeFakePhotoFile(overrides = {}) {
  return {
    name: "plate.webp",
    type: "image/webp",
    size: 120_000,
    ...overrides,
  };
}

function createMockSupabase({
  selectData = [],
  selectError = null,
  insertError = null,
  updateError = null,
  deleteError = null,
  uploadError = null,
  removeError = null,
} = {}) {
  const events = [];

  return {
    events,
    storage: {
      from(bucket) {
        assert.equal(bucket, HALL_OF_PLATES_BUCKET);
        return {
          async upload(path, file, options) {
            events.push({ op: "storage.upload", path, contentType: options.contentType, upsert: options.upsert });
            if (uploadError) return { data: null, error: uploadError };
            return { data: { path }, error: null };
          },
          getPublicUrl(path) {
            return {
              data: {
                publicUrl: `https://example.supabase.co/storage/v1/object/public/${bucket}/${path}`,
              },
            };
          },
          async remove(paths) {
            events.push({ op: "storage.remove", paths });
            if (removeError) return { data: null, error: removeError };
            return { data: paths, error: null };
          },
        };
      },
    },
    from(table) {
      assert.equal(table, HALL_OF_PLATES_TABLE);
      return {
        select() {
          return {
            order() {
              return {
                async order() {
                  events.push({ op: "db.select" });
                  return { data: selectData, error: selectError };
                },
              };
            },
          };
        },
        insert(rows) {
          return {
            async select() {
              events.push({ op: "db.insert", row: rows[0] });
              if (insertError) return { data: null, error: insertError };
              return { data: [{ id: "plate-new-1", ...rows[0] }], error: null };
            },
          };
        },
        update(payload) {
          return {
            eq(col, val) {
              events.push({ op: "db.update", col, val, payload });
              if (updateError) {
                return {
                  error: updateError,
                  async select() {
                    return { data: null, error: updateError };
                  },
                };
              }
              return {
                error: null,
                async select() {
                  return { data: [{ id: val, ...payload }], error: null };
                },
              };
            },
          };
        },
        delete() {
          return {
            async eq(col, val) {
              events.push({ op: "db.delete", col, val });
              return { error: deleteError };
            },
          };
        },
      };
    },
  };
}

test("validatePhotoFile enforces JPG/PNG/WebP MIME types and 5 MB limit", () => {
  assert.equal(validatePhotoFile(makeFakePhotoFile({ type: "image/jpeg" })).valid, true);
  assert.equal(validatePhotoFile(makeFakePhotoFile({ type: "image/png" })).valid, true);
  assert.equal(validatePhotoFile(makeFakePhotoFile({ type: "image/webp" })).valid, true);

  assert.equal(validatePhotoFile(makeFakePhotoFile({ type: "image/gif" })).valid, false);
  assert.equal(validatePhotoFile(makeFakePhotoFile({ size: 0 })).valid, false);
  assert.equal(validatePhotoFile(makeFakePhotoFile({ size: MAX_PHOTO_BYTES + 1 })).valid, false);
  assert.equal(validatePhotoFile(null).valid, false);
});

test("buildPlatePhotoPath and isManagedStoragePhotoPath distinguish Storage uploads from local /images/*.webp", () => {
  const path = buildPlatePhotoPath("Chicken Nanban!", makeFakePhotoFile(), {
    now: 1700000000000,
    randomToken: "abc12345",
  });
  assert.equal(path, "plates/chicken-nanban/1700000000000-abc12345.webp");
  assert.equal(isManagedStoragePhotoPath(path), true);
  assert.equal(isManagedStoragePhotoPath("/images/oyakodon.webp"), false);
  assert.equal(isManagedStoragePhotoPath("https://example.com/a.webp"), false);
  assert.equal(isManagedStoragePhotoPath(null), false);
  assert.equal(isManagedStoragePhotoPath(""), false);
});

test("toHallOfPlatesDatabaseFormat validates fields and preserves local /images/*.webp with photo_path null", () => {
  const payload = toHallOfPlatesDatabaseFormat({
    slug: "oyakodon",
    name: "  Oyakodon  ",
    desc_ID: "Rice bowl",
    desc_EN: "Japanese rice bowl",
    badgeLabel: "Signature",
    photoUrl: "/images/oyakodon.webp",
    photoPath: "/images/oyakodon.webp",
    displayOrder: 1,
    nutritionVariations: makeVariations(),
  });

  assert.equal(payload.name, "Oyakodon");
  assert.equal(payload.photo_url, "/images/oyakodon.webp");
  assert.equal(payload.photo_path, null);
  assert.equal(payload.display_order, 1);

  assert.throws(
    () => toHallOfPlatesDatabaseFormat({ name: "   ", nutritionVariations: makeVariations() }),
    /Nama menu/,
  );
  assert.throws(
    () => toHallOfPlatesDatabaseFormat({ name: "Bad", displayOrder: -1, nutritionVariations: makeVariations() }),
    /display_order/,
  );

  const partial = makeVariations();
  partial["40"].no_veg = { kcal: 400 };
  assert.throws(
    () => toHallOfPlatesDatabaseFormat({ name: "Partial", nutritionVariations: partial }),
    /Data nutrisi tidak valid/,
  );
});

test("normalizeHallOfPlatesItem and getHallOfPlatesNutrition return exact tier x variation or null", () => {
  const row = {
    id: "p1",
    slug: "oyakodon",
    name: "Oyakodon",
    desc_id: "ID",
    desc_en: "EN",
    badge_label: "Signature",
    photo_url: "/images/oyakodon.webp",
    photo_path: null,
    display_order: 2,
    nutrition_variations: makeVariations(0, {
      40: {
        no_carbs: {
          kcal: 240,
          protein: 40,
          carbs: 4.5,
          fat: 7.2,
          fiber: 0.5,
          sodium: 310,
          potassium: 95,
        },
      },
    }),
  };

  const normalized = normalizeHallOfPlatesItem(row);
  assert.equal(normalized.displayOrder, 2);
  assert.equal(normalized.photoUrl, "/images/oyakodon.webp");
  assert.equal(normalized.photoPath, null);
  assert.equal(getHallOfPlatesNutrition(normalized, 40, "original").kcal, 340);
  assert.equal(getHallOfPlatesNutrition(normalized, 40, "no_carbs").kcal, 240);
  assert.equal(getHallOfPlatesNutrition(normalized, 40, "no_veg"), null);
});

test("fetchHallOfPlatesFromSupabase normalizes ordered rows from Supabase", async () => {
  const mock = createMockSupabase({
    selectData: [
      { id: "p1", name: "First", display_order: 1, photo_url: "/images/a.webp", nutrition_variations: makeVariations(1) },
      { id: "p2", name: "Second", display_order: 2, photo_url: "/images/b.webp", nutrition_variations: makeVariations(2) },
    ],
  });

  const res = await fetchHallOfPlatesFromSupabase(mock);
  assert.equal(res.isFromDb, true);
  assert.equal(res.error, null);
  assert.deepEqual(res.data.map((p) => p.name), ["First", "Second"]);
});

test("createHallOfPlatesItem validates before upload and cleans up orphan upload if DB insert fails", async () => {
  // Invalid payload must NEVER trigger a storage upload
  const invalidMock = createMockSupabase();
  const badRes = await createHallOfPlatesItem(
    { name: "", nutritionVariations: makeVariations() },
    { photoFile: makeFakePhotoFile(), client: invalidMock },
  );
  assert.equal(badRes.success, false);
  assert.equal(invalidMock.events.length, 0);

  // DB insert failure must clean up the newly uploaded photo
  const failDbMock = createMockSupabase({ insertError: new Error("insert boom") });
  const failRes = await createHallOfPlatesItem(
    { name: "New Dish", displayOrder: 16, nutritionVariations: makeVariations() },
    { photoFile: makeFakePhotoFile(), client: failDbMock },
  );
  assert.equal(failRes.success, false);
  assert.deepEqual(
    failDbMock.events.map((e) => e.op),
    ["storage.upload", "db.insert", "storage.remove"],
  );
  const uploadedPath = failDbMock.events[0].path;
  assert.deepEqual(failDbMock.events[2].paths, [uploadedPath]);
});

test("updateHallOfPlatesItem uploads new photo, updates DB, and ONLY THEN deletes previous Storage object", async () => {
  const mock = createMockSupabase();
  const res = await updateHallOfPlatesItem(
    "plate-1",
    {
      name: "Updated Dish",
      displayOrder: 1,
      photoUrl: "https://example.supabase.co/storage/v1/object/public/hall-of-plates-images/plates/plate-1/old.webp",
      photoPath: "plates/plate-1/old.webp",
      nutritionVariations: makeVariations(),
    },
    {
      photoFile: makeFakePhotoFile(),
      previousPhotoPath: "plates/plate-1/old.webp",
      client: mock,
    },
  );

  assert.equal(res.success, true);
  assert.deepEqual(
    mock.events.map((e) => e.op),
    ["storage.upload", "db.update", "storage.remove"],
  );
  assert.deepEqual(mock.events[2].paths, ["plates/plate-1/old.webp"]);
  assert.notEqual(mock.events[0].path, "plates/plate-1/old.webp");
});

test("updateHallOfPlatesItem preserves old photo when DB update fails and never deletes legacy /images/*.webp", async () => {
  // 1. DB update failure -> deletes ONLY new orphan upload, old photo stays untouched
  const failDbMock = createMockSupabase({ updateError: new Error("update boom") });
  const failRes = await updateHallOfPlatesItem(
    "plate-1",
    { name: "Updated", displayOrder: 1, nutritionVariations: makeVariations() },
    {
      photoFile: makeFakePhotoFile(),
      previousPhotoPath: "plates/plate-1/old.webp",
      client: failDbMock,
    },
  );
  assert.equal(failRes.success, false);
  assert.deepEqual(
    failDbMock.events.map((e) => e.op),
    ["storage.upload", "db.update", "storage.remove"],
  );
  const newOrphanPath = failDbMock.events[0].path;
  assert.deepEqual(failDbMock.events[2].paths, [newOrphanPath]);

  // 2. Replacing a legacy local /images/*.webp photo (previousPhotoPath = null) never calls storage.remove
  const legacyPhotoMock = createMockSupabase();
  const legacyRes = await updateHallOfPlatesItem(
    "plate-legacy",
    {
      name: "Oyakodon",
      displayOrder: 1,
      photoUrl: "/images/oyakodon.webp",
      photoPath: null,
      nutritionVariations: makeVariations(),
    },
    {
      photoFile: makeFakePhotoFile(),
      previousPhotoPath: null,
      client: legacyPhotoMock,
    },
  );
  assert.equal(legacyRes.success, true);
  assert.deepEqual(
    legacyPhotoMock.events.map((e) => e.op),
    ["storage.upload", "db.update"],
  );

  // 3. Cleanup failure after successful DB update returns success with cleanupWarning
  const warnMock = createMockSupabase({ removeError: new Error("transient storage error") });
  const warnRes = await updateHallOfPlatesItem(
    "plate-1",
    { name: "Updated", displayOrder: 1, nutritionVariations: makeVariations() },
    {
      photoFile: makeFakePhotoFile(),
      previousPhotoPath: "plates/plate-1/old.webp",
      client: warnMock,
    },
  );
  assert.equal(warnRes.success, true);
  assert.match(warnRes.cleanupWarning, /transient storage error/);
});

test("deleteHallOfPlatesItem deletes DB row first, then deletes managed Storage photo only on success", async () => {
  const okMock = createMockSupabase();
  const okRes = await deleteHallOfPlatesItem("plate-1", {
    photoPath: "plates/plate-1/current.webp",
    client: okMock,
  });
  assert.equal(okRes.success, true);
  assert.deepEqual(
    okMock.events.map((e) => e.op),
    ["db.delete", "storage.remove"],
  );
  assert.deepEqual(okMock.events[1].paths, ["plates/plate-1/current.webp"]);

  // DB delete failure must NOT remove the Storage object
  const failMock = createMockSupabase({ deleteError: new Error("delete denied") });
  const failRes = await deleteHallOfPlatesItem("plate-1", {
    photoPath: "plates/plate-1/current.webp",
    client: failMock,
  });
  assert.equal(failRes.success, false);
  assert.deepEqual(failMock.events.map((e) => e.op), ["db.delete"]);

  // Legacy /images/*.webp (photoPath null) skips storage.remove
  const legacyMock = createMockSupabase();
  const legacyRes = await deleteHallOfPlatesItem("plate-legacy", {
    photoPath: null,
    client: legacyMock,
  });
  assert.equal(legacyRes.success, true);
  assert.deepEqual(legacyMock.events.map((e) => e.op), ["db.delete"]);
});

test("computeReorderedPlateItems and reorderHallOfPlatesItems persist sequential ordering", async () => {
  const items = [
    { id: "a", displayOrder: 1 },
    { id: "b", displayOrder: 2 },
    { id: "c", displayOrder: 3 },
  ];

  const reordered = computeReorderedPlateItems(items, 2, 0);
  assert.deepEqual(reordered, [
    { id: "c", displayOrder: 1 },
    { id: "a", displayOrder: 2 },
    { id: "b", displayOrder: 3 },
  ]);

  const mock = createMockSupabase();
  const res = await reorderHallOfPlatesItems(["c", "a", "b"], mock);
  assert.equal(res.success, true);
  assert.deepEqual(res.orderMap, { c: 1, a: 2, b: 3 });
  assert.equal(mock.events.length, 3);
  assert.deepEqual(mock.events[0], {
    op: "db.update",
    col: "id",
    val: "c",
    payload: { display_order: 1 },
  });

  // Rejects empty or duplicate IDs
  assert.equal((await reorderHallOfPlatesItems([], mock)).success, false);
  assert.equal((await reorderHallOfPlatesItems(["a", "a"], mock)).success, false);
});

test("isHallOfPlatesMigrationPendingError detects missing public.hall_of_plates without flagging generic DB outages", async () => {
  assert.equal(
    isHallOfPlatesMigrationPendingError({
      code: "PGRST205",
      message: "Could not find the table 'public.hall_of_plates' in the schema cache",
    }),
    true,
  );
  assert.equal(
    isHallOfPlatesMigrationPendingError({
      code: "42P01",
      message: 'relation "public.hall_of_plates" does not exist',
    }),
    true,
  );
  assert.equal(
    isHallOfPlatesMigrationPendingError({
      message: "Could not find the table 'public.hall_of_plates' in the schema cache",
    }),
    true,
  );

  // Unrelated network / auth / other-table errors must return false
  assert.equal(
    isHallOfPlatesMigrationPendingError({ message: "Failed to fetch" }),
    false,
  );
  assert.equal(
    isHallOfPlatesMigrationPendingError({
      code: "42501",
      message: "permission denied for table hall_of_plates",
    }),
    false,
  );
  assert.equal(
    isHallOfPlatesMigrationPendingError({
      code: "PGRST205",
      message: "Could not find the table 'public.other_table' in the schema cache",
    }),
    false,
  );
  assert.equal(isHallOfPlatesMigrationPendingError(null), false);

  // fetchHallOfPlatesFromSupabase surfaces migrationPending accurately
  const pendingMock = createMockSupabase({
    selectError: {
      code: "PGRST205",
      message: "Could not find the table 'public.hall_of_plates' in the schema cache",
    },
  });
  const pendingRes = await fetchHallOfPlatesFromSupabase(pendingMock);
  assert.equal(pendingRes.isFromDb, false);
  assert.equal(pendingRes.migrationPending, true);

  const networkMock = createMockSupabase({
    selectError: { message: "Failed to fetch" },
  });
  const networkRes = await fetchHallOfPlatesFromSupabase(networkMock);
  assert.equal(networkRes.isFromDb, false);
  assert.equal(networkRes.migrationPending, false);
});
