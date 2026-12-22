import { supabase } from "./supabase.js";
import {
  PROTEIN_TIERS,
  validateNutritionVariations,
  extractLegacyNutritionByTier,
  getNutritionForSelection,
} from "./nutrition.js";

export const HALL_OF_PLATES_TABLE = "hall_of_plates";
export const HALL_OF_PLATES_BUCKET = "hall-of-plates-images";
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB (matches storage.buckets file_size_limit)
export const ALLOWED_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Validate a photo File/Blob before uploading to Supabase Storage. */
export function validatePhotoFile(file) {
  if (!file) {
    return { valid: false, error: "File foto tidak ditemukan." };
  }
  const mimeType = String(file.type || "").toLowerCase();
  if (!ALLOWED_PHOTO_MIME_TYPES.includes(mimeType)) {
    return {
      valid: false,
      error: "Format foto harus JPG, PNG, atau WebP.",
    };
  }
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: "File foto kosong atau tidak valid." };
  }
  if (size > MAX_PHOTO_BYTES) {
    return {
      valid: false,
      error: "Ukuran foto maksimal 5 MB.",
    };
  }
  return { valid: true, error: null };
}

/** Generate a unique Storage object path so replacements never overwrite in-place. */
export function buildPlatePhotoPath(
  plateKey = "plate",
  file = {},
  { now = Date.now(), randomToken } = {},
) {
  const sanitizedKey =
    String(plateKey || "plate")
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "plate";

  const ext = MIME_TO_EXT[String(file.type || "").toLowerCase()] || "webp";
  const token =
    randomToken
    || Math.random().toString(36).slice(2, 10);

  return `plates/${sanitizedKey}/${now}-${token}.${ext}`;
}

/**
 * Returns true only for managed Supabase Storage object paths (excludes null/empty
 * and legacy static local /images/*.webp paths).
 */
export function isManagedStoragePhotoPath(photoPath) {
  if (typeof photoPath !== "string") return false;
  const trimmed = photoPath.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/images/") || trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return false;
  }
  return true;
}

/** Normalize a public.hall_of_plates row to frontend camelCase format. */
export function normalizeHallOfPlatesItem(row = {}) {
  const rawVariations = row.nutrition_variations ?? row.nutritionVariations;
  const validated = validateNutritionVariations(rawVariations);
  const nutritionVariations = validated.valid ? validated.data : null;
  const nutritionByTier = nutritionVariations
    ? extractLegacyNutritionByTier(nutritionVariations)
    : null;
  const defaultNutrition = nutritionByTier?.["40"] || null;

  return {
    id: row.id ?? null,
    slug: row.slug ?? null,
    name: row.name || "",
    desc_ID: row.desc_id ?? row.desc_ID ?? "",
    desc_EN: row.desc_en ?? row.desc_EN ?? "",
    badgeLabel: row.badge_label ?? row.badgeLabel ?? "",
    photoUrl: row.photo_url ?? row.photoUrl ?? "",
    photoPath: row.photo_path ?? row.photoPath ?? null,
    displayOrder: Number.isInteger(Number(row.display_order ?? row.displayOrder))
      ? Number(row.display_order ?? row.displayOrder)
      : 0,
    availableProteinTiers: PROTEIN_TIERS,
    nutritionVariations,
    nutritionByTier,
    kcal: defaultNutrition?.kcal ?? null,
    protein: defaultNutrition?.protein ?? null,
    carbs: defaultNutrition?.carbs ?? null,
    fat: defaultNutrition?.fat ?? null,
    fiber: defaultNutrition?.fiber ?? null,
    sodium: defaultNutrition?.sodium ?? null,
    potassium: defaultNutrition?.potassium ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
  };
}

/** Retrieve exact 7-parameter nutrition for a Hall of Plates item at (tier, variation). */
export function getHallOfPlatesNutrition(plate, tier = 40, variation = "original") {
  if (!plate) return null;
  return getNutritionForSelection(
    plate.nutritionVariations ?? plate.nutrition_variations,
    tier,
    variation,
  );
}

/** Validate and convert a Hall of Plates item into DB snake_case payload. */
export function toHallOfPlatesDatabaseFormat(item = {}) {
  const name = String(item.name || "").trim();
  if (!name) {
    throw new Error("Nama menu Hall of Plates wajib diisi.");
  }

  const rawOrder = item.displayOrder ?? item.display_order ?? 0;
  const displayOrder = Number(rawOrder);
  if (!Number.isInteger(displayOrder) || displayOrder < 0) {
    throw new Error("Urutan tampilan (display_order) harus berupa bilangan bulat >= 0.");
  }

  const rawVariations = item.nutritionVariations ?? item.nutrition_variations;
  const validation = validateNutritionVariations(rawVariations);
  if (!validation.valid) {
    throw new Error(`Data nutrisi tidak valid: ${validation.errors[0]}`);
  }

  const rawPhotoUrl = String(item.photoUrl ?? item.photo_url ?? "").trim();
  const rawPhotoPath = item.photoPath ?? item.photo_path ?? null;
  const photoPath = isManagedStoragePhotoPath(rawPhotoPath)
    ? rawPhotoPath.trim()
    : null;

  const payload = {
    name,
    desc_id: String(item.desc_ID ?? item.desc_id ?? "").trim(),
    desc_en: String(item.desc_EN ?? item.desc_en ?? "").trim(),
    badge_label: String(item.badgeLabel ?? item.badge_label ?? "").trim(),
    photo_url: rawPhotoUrl,
    photo_path: photoPath,
    display_order: displayOrder,
    nutrition_variations: validation.data,
  };

  if (item.slug !== undefined) {
    const trimmedSlug = item.slug === null ? null : String(item.slug).trim();
    payload.slug = trimmedSlug || null;
  }

  return payload;
}

/** Pure helper to reorder an array of plates and assign sequential displayOrder (1..N). */
export function computeReorderedPlateItems(items = [], fromIndex, toIndex) {
  if (
    !Array.isArray(items)
    || fromIndex < 0
    || toIndex < 0
    || fromIndex >= items.length
    || toIndex >= items.length
  ) {
    return [...items];
  }

  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  return next.map((plate, index) => ({
    ...plate,
    displayOrder: index + 1,
  }));
}

/** Upload a validated photo file to hall-of-plates-images using a unique object path. */
export async function uploadHallOfPlatesPhoto(
  file,
  plateKey = "plate",
  client = supabase,
) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  const check = validatePhotoFile(file);
  if (!check.valid) {
    return { success: false, error: check.error };
  }

  const photoPath = buildPlatePhotoPath(plateKey, file);

  try {
    const { error: uploadError } = await client.storage
      .from(HALL_OF_PLATES_BUCKET)
      .upload(photoPath, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });

    if (uploadError) throw uploadError;

    const { data: publicUrlData } = client.storage
      .from(HALL_OF_PLATES_BUCKET)
      .getPublicUrl(photoPath);

    const photoUrl = publicUrlData?.publicUrl || "";
    if (!photoUrl) {
      throw new Error("Gagal mendapatkan URL publik foto dari Supabase Storage.");
    }

    return { success: true, photoUrl, photoPath };
  } catch (error) {
    return {
      success: false,
      error: error.message || "Gagal mengunggah foto menu.",
    };
  }
}

/** Best-effort removal of a managed Storage object (never touches local /images/*.webp). */
export async function removeHallOfPlatesPhoto(photoPath, client = supabase) {
  if (!isManagedStoragePhotoPath(photoPath)) {
    return { success: true, skipped: true };
  }
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  try {
    const { error } = await client.storage
      .from(HALL_OF_PLATES_BUCKET)
      .remove([photoPath.trim()]);

    if (error) throw error;
    return { success: true, skipped: false };
  } catch (error) {
    return {
      success: false,
      error: error.message || "Gagal menghapus foto lama dari Storage.",
    };
  }
}

/**
 * Detect specifically when public.hall_of_plates is unavailable because the SQL
 * migration has not been applied yet (PostgREST PGRST205 / PostgreSQL 42P01),
 * distinguishing it from genuine database outages or permission errors.
 */
export function isHallOfPlatesMigrationPendingError(error) {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const message = String(error.message || "").toLowerCase();

  if (code === "PGRST205" && (!message || message.includes("hall_of_plates"))) {
    return true;
  }
  if (code === "42P01" && (!message || message.includes("hall_of_plates"))) {
    return true;
  }
  if (
    message.includes("hall_of_plates")
    && (message.includes("schema cache")
      || message.includes("could not find the table")
      || message.includes("does not exist"))
  ) {
    return true;
  }
  return false;
}

/** Fetch all Hall of Plates items ordered by admin display_order ascending. */
export async function fetchHallOfPlatesFromSupabase(client = supabase) {
  if (!client) {
    return {
      data: [],
      isFromDb: false,
      migrationPending: false,
      error: new Error("Database Hall of Plates belum dikonfigurasi."),
    };
  }

  try {
    const { data, error } = await client
      .from(HALL_OF_PLATES_TABLE)
      .select("*")
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      return {
        data: [],
        isFromDb: false,
        migrationPending: isHallOfPlatesMigrationPendingError(error),
        error,
      };
    }

    return {
      data: (data || []).map(normalizeHallOfPlatesItem),
      isFromDb: true,
      migrationPending: false,
      error: null,
    };
  } catch (err) {
    return {
      data: [],
      isFromDb: false,
      migrationPending: isHallOfPlatesMigrationPendingError(err),
      error: err,
    };
  }
}

/**
 * Create a new Hall of Plates item.
 * Validates nutrition & fields BEFORE uploading any photo, and cleans up the
 * uploaded photo if the subsequent DB insert fails.
 */
export async function createHallOfPlatesItem(
  item,
  { photoFile = null, client = supabase } = {},
) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  let basePayload;
  try {
    basePayload = toHallOfPlatesDatabaseFormat(item);
  } catch (validationError) {
    return { success: false, error: validationError.message };
  }

  let uploadedPhoto = null;
  if (photoFile) {
    const uploadRes = await uploadHallOfPlatesPhoto(
      photoFile,
      item.slug || basePayload.name,
      client,
    );
    if (!uploadRes.success) {
      return { success: false, error: uploadRes.error };
    }
    uploadedPhoto = uploadRes;
    basePayload = {
      ...basePayload,
      photo_url: uploadRes.photoUrl,
      photo_path: uploadRes.photoPath,
    };
  }

  try {
    const { data, error } = await client
      .from(HALL_OF_PLATES_TABLE)
      .insert([basePayload])
      .select();

    if (error) throw error;
    return { success: true, data: normalizeHallOfPlatesItem(data[0]) };
  } catch (error) {
    if (uploadedPhoto?.photoPath) {
      await removeHallOfPlatesPhoto(uploadedPhoto.photoPath, client);
    }
    return {
      success: false,
      error: error.message || "Gagal menambahkan menu ke Hall of Plates.",
    };
  }
}

/**
 * Update an existing Hall of Plates item with safe photo replacement:
 * 1. Validate fields/nutrition before touching Storage.
 * 2. If a new photoFile is provided, upload to a new unique path first.
 * 3. Update the DB row. If DB update fails, delete only the newly uploaded orphan.
 * 4. ONLY after both upload and DB update succeed, remove previousPhotoPath (if managed).
 */
export async function updateHallOfPlatesItem(
  id,
  item,
  { photoFile = null, previousPhotoPath = null, client = supabase } = {},
) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }
  if (!id) {
    return { success: false, error: "ID menu Hall of Plates tidak valid." };
  }

  let basePayload;
  try {
    basePayload = toHallOfPlatesDatabaseFormat(item);
  } catch (validationError) {
    return { success: false, error: validationError.message };
  }

  let uploadedPhoto = null;
  if (photoFile) {
    const uploadRes = await uploadHallOfPlatesPhoto(photoFile, id, client);
    if (!uploadRes.success) {
      return { success: false, error: uploadRes.error };
    }
    uploadedPhoto = uploadRes;
    basePayload = {
      ...basePayload,
      photo_url: uploadRes.photoUrl,
      photo_path: uploadRes.photoPath,
    };
  }

  let updatedRow;
  try {
    const { data, error } = await client
      .from(HALL_OF_PLATES_TABLE)
      .update(basePayload)
      .eq("id", id)
      .select();

    if (error) throw error;
    if (!data || !data[0]) {
      throw new Error("Menu Hall of Plates tidak ditemukan.");
    }
    updatedRow = normalizeHallOfPlatesItem(data[0]);
  } catch (error) {
    if (uploadedPhoto?.photoPath) {
      await removeHallOfPlatesPhoto(uploadedPhoto.photoPath, client);
    }
    return {
      success: false,
      error: error.message || "Gagal memperbarui menu Hall of Plates.",
    };
  }

  let cleanupWarning = null;
  const oldPath = previousPhotoPath ?? null;
  const newPath = updatedRow.photoPath ?? null;
  if (isManagedStoragePhotoPath(oldPath) && oldPath !== newPath) {
    const cleanupRes = await removeHallOfPlatesPhoto(oldPath, client);
    if (!cleanupRes.success) {
      cleanupWarning = cleanupRes.error;
    }
  }

  return {
    success: true,
    data: updatedRow,
    ...(cleanupWarning ? { cleanupWarning } : {}),
  };
}

/**
 * Delete a Hall of Plates item.
 * Deletes the DB row first (trigger snapshots nutrition onto any linked weekly menu),
 * then deletes its managed Storage photo only after DB deletion succeeds.
 */
export async function deleteHallOfPlatesItem(
  id,
  { photoPath = null, client = supabase } = {},
) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }
  if (!id) {
    return { success: false, error: "ID menu Hall of Plates tidak valid." };
  }

  try {
    const { error } = await client
      .from(HALL_OF_PLATES_TABLE)
      .delete()
      .eq("id", id);

    if (error) throw error;
  } catch (error) {
    return {
      success: false,
      error: error.message || "Gagal menghapus menu Hall of Plates.",
    };
  }

  let cleanupWarning = null;
  if (isManagedStoragePhotoPath(photoPath)) {
    const cleanupRes = await removeHallOfPlatesPhoto(photoPath, client);
    if (!cleanupRes.success) {
      cleanupWarning = cleanupRes.error;
    }
  }

  return {
    success: true,
    ...(cleanupWarning ? { cleanupWarning } : {}),
  };
}

/**
 * Persist admin-defined ordering for Hall of Plates items (sequential 1..N).
 */
export async function reorderHallOfPlatesItems(orderedIds = [], client = supabase) {
  if (!client) {
    return { success: false, error: "Supabase client is not configured." };
  }

  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return { success: false, error: "Daftar urutan menu tidak boleh kosong." };
  }

  const normalizedIds = orderedIds.map((id) => String(id || "").trim());
  if (normalizedIds.some((id) => !id) || new Set(normalizedIds).size !== normalizedIds.length) {
    return { success: false, error: "Daftar urutan menu mengandung ID kosong atau duplikat." };
  }

  try {
    const orderMap = {};
    for (let index = 0; index < normalizedIds.length; index += 1) {
      const id = normalizedIds[index];
      const displayOrder = index + 1;
      const { error } = await client
        .from(HALL_OF_PLATES_TABLE)
        .update({ display_order: displayOrder })
        .eq("id", id);

      if (error) throw error;
      orderMap[id] = displayOrder;
    }

    return { success: true, orderMap };
  } catch (error) {
    return {
      success: false,
      error: error.message || "Gagal memperbarui urutan Hall of Plates.",
    };
  }
}
