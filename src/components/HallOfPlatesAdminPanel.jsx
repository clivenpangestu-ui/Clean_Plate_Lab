import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Database,
  Edit,
  Image as ImageIcon,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "./ui/button";
import { LoadingSpinner, MenuGridSkeleton } from "./ui/loading";
import { NutritionVariationEditor } from "./NutritionVariationEditor";
import {
  createEmptyNutritionVariations,
  getNutritionCompletionSummary,
  normalizeNutritionVariationsDraft,
  validateNutritionVariations,
} from "../lib/nutrition";
import {
  computeReorderedPlateItems,
  isManagedStoragePhotoPath,
  validatePhotoFile,
} from "../lib/hallOfPlatesService";

const INITIAL_PLATE_FORM = {
  id: null,
  slug: undefined,
  name: "",
  badgeLabel: "",
  desc_ID: "",
  desc_EN: "",
  photoUrl: "",
  photoPath: null,
  previousPhotoPath: null,
  displayOrder: 1,
  nutritionVariations: createEmptyNutritionVariations(),
};

export function HallOfPlatesAdminPanel({
  plates = [],
  weeklyMenuItems = [],
  loading = false,
  error = null,
  migrationPending = false,
  onRefresh,
  onCreate,
  onUpdate,
  onDelete,
  onReorder,
  onStatusMessage,
  editPlateId = null,
  onClearEditPlateId,
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formState, setFormState] = useState(INITIAL_PLATE_FORM);
  const [selectedPhotoFile, setSelectedPhotoFile] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [formErrors, setFormErrors] = useState([]);
  const [actionLoading, setActionLoading] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [translating, setTranslating] = useState(false);
  const fileInputRef = useRef(null);

  // Clean up object URLs created for newly selected photos.
  useEffect(() => {
    if (!selectedPhotoFile) {
      setPhotoPreviewUrl("");
      return undefined;
    }
    const objectUrl = URL.createObjectURL(selectedPhotoFile);
    setPhotoPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedPhotoFile]);

  // Map plateId -> linked weekly menu slots for visibility & delete warnings.
  const linkedSlotsByPlateId = useMemo(() => {
    const map = new Map();
    for (const weeklyItem of weeklyMenuItems) {
      if (!weeklyItem.plateId) continue;
      const list = map.get(weeklyItem.plateId) || [];
      list.push(weeklyItem);
      map.set(weeklyItem.plateId, list);
    }
    return map;
  }, [weeklyMenuItems]);

  const openEditModal = (plate) => {
    setIsEditing(true);
    setSelectedPhotoFile(null);
    setPhotoError("");
    setFormErrors([]);
    setFormState({
      id: plate.id,
      slug: plate.slug ?? undefined,
      name: plate.name || "",
      badgeLabel: plate.badgeLabel || "",
      desc_ID: plate.desc_ID || "",
      desc_EN: plate.desc_EN || "",
      photoUrl: plate.photoUrl || "",
      photoPath: plate.photoPath ?? null,
      previousPhotoPath: plate.photoPath ?? null,
      displayOrder: plate.displayOrder ?? 1,
      nutritionVariations:
        plate.nutritionVariations || createEmptyNutritionVariations(),
    });
    setModalOpen(true);
  };

  // Support jumping directly into editing a plate from This Week Menu.
  useEffect(() => {
    if (!editPlateId) return;
    const target = plates.find((item) => item.id === editPlateId);
    if (target) {
      openEditModal(target);
      onClearEditPlateId?.();
    }
  }, [editPlateId, plates, onClearEditPlateId]);

  const openCreateModal = () => {
    const nextOrder =
      plates.reduce((max, item) => Math.max(max, item.displayOrder || 0), 0) + 1;
    setIsEditing(false);
    setSelectedPhotoFile(null);
    setPhotoError("");
    setFormErrors([]);
    setFormState({
      ...INITIAL_PLATE_FORM,
      displayOrder: nextOrder,
      nutritionVariations: createEmptyNutritionVariations(),
    });
    setModalOpen(true);
  };

  const handlePhotoFileChange = (event) => {
    const file = event.currentTarget.files?.[0] || null;
    if (!file) return;

    const validation = validatePhotoFile(file);
    if (!validation.valid) {
      setPhotoError(validation.error);
      event.currentTarget.value = "";
      return;
    }

    setPhotoError("");
    setSelectedPhotoFile(file);
  };

  const handleCancelSelectedPhoto = () => {
    setSelectedPhotoFile(null);
    setPhotoError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleRemoveCurrentPhoto = () => {
    setSelectedPhotoFile(null);
    setPhotoError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    setFormState((prev) => ({
      ...prev,
      photoUrl: "",
      photoPath: null,
    }));
  };

  const handleAutoTranslate = async () => {
    if (!formState.desc_ID.trim()) {
      setFormErrors(["Isi deskripsi Bahasa Indonesia terlebih dahulu."]);
      return;
    }
    setTranslating(true);
    try {
      const res = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
          formState.desc_ID,
        )}&langpair=id|en`,
      );
      const data = await res.json();
      if (data?.responseData?.translatedText) {
        setFormState((prev) => ({
          ...prev,
          desc_EN: data.responseData.translatedText,
        }));
      } else {
        setFormState((prev) => ({ ...prev, desc_EN: prev.desc_ID }));
      }
    } catch {
      setFormState((prev) => ({ ...prev, desc_EN: prev.desc_ID }));
    } finally {
      setTranslating(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setFormErrors([]);

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFormErrors(["Nama hidangan wajib diisi."]);
      return;
    }

    // Explicit Stage 1 -> Stage 2: normalize blank form inputs to JSON null, then strictly validate.
    const preparedVariations = normalizeNutritionVariationsDraft(
      formState.nutritionVariations,
    );
    const validation = validateNutritionVariations(preparedVariations);

    if (!validation.valid) {
      setFormErrors(validation.errors.slice(0, 6));
      return;
    }

    setActionLoading(true);
    try {
      const payload = {
        ...formState,
        name: trimmedName,
        nutritionVariations: validation.data,
      };

      const res = isEditing
        ? await onUpdate(formState.id, payload, {
            photoFile: selectedPhotoFile,
            previousPhotoPath: formState.previousPhotoPath,
          })
        : await onCreate(payload, {
            photoFile: selectedPhotoFile,
          });

      if (!res.success) {
        setFormErrors([res.error || "Gagal menyimpan menu Hall of Plates."]);
        return;
      }

      setModalOpen(false);
      setSelectedPhotoFile(null);
      const warningNote = res.cleanupWarning
        ? ` (Catatan: foto lama belum terhapus otomatis: ${res.cleanupWarning})`
        : "";
      onStatusMessage?.(
        (isEditing
          ? `Menu "${trimmedName}" berhasil diperbarui!`
          : `Menu "${trimmedName}" berhasil ditambahkan ke The Hall of Plates!`) +
          warningNote,
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async (plate) => {
    const linkedWeekly = linkedSlotsByPlateId.get(plate.id) || [];
    const linkedWarning =
      linkedWeekly.length > 0
        ? `\n\nPerhatian: Menu ini sedang terhubung dengan This Week Menu (${linkedWeekly
            .map((m) => m.day || m.code)
            .join(", ")}). Menghapusnya akan melepas tautan dan mempertahankan snapshot nutrisi di slot mingguan tersebut.`
        : "";

    if (
      !window.confirm(
        `Hapus "${plate.name}" dari The Hall of Plates?${linkedWarning}`,
      )
    ) {
      return;
    }

    setActionLoading(true);
    try {
      const res = await onDelete(plate.id, { photoPath: plate.photoPath });
      if (res.success) {
        onStatusMessage?.(`Menu "${plate.name}" berhasil dihapus dari The Hall of Plates.`);
      } else {
        alert(`Gagal menghapus menu: ${res.error}`);
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleMove = async (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= plates.length) return;

    const reordered = computeReorderedPlateItems(plates, index, targetIndex);
    setReordering(true);
    try {
      const res = await onReorder(reordered);
      if (res.success) {
        onStatusMessage?.("Urutan The Hall of Plates berhasil diperbarui.");
      } else {
        alert(`Gagal memperbarui urutan: ${res.error}`);
      }
    } finally {
      setReordering(false);
    }
  };

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltered = trimmedQuery.length > 0;
  const filteredPlates = isFiltered
    ? plates.filter(
        (item) =>
          item.name.toLowerCase().includes(trimmedQuery) ||
          (item.badgeLabel && item.badgeLabel.toLowerCase().includes(trimmedQuery)) ||
          (item.desc_ID && item.desc_ID.toLowerCase().includes(trimmedQuery)) ||
          (item.desc_EN && item.desc_EN.toLowerCase().includes(trimmedQuery)),
      )
    : plates;

  const activePreviewUrl = photoPreviewUrl || formState.photoUrl;
  const currentPhotoSourceLabel = selectedPhotoFile
    ? `Foto baru siap diunggah (${selectedPhotoFile.name})`
    : isManagedStoragePhotoPath(formState.photoPath)
      ? "Supabase Storage (hall-of-plates-images)"
      : formState.photoUrl?.startsWith("/images/")
        ? `Aset lokal (${formState.photoUrl})`
        : formState.photoUrl
          ? "URL foto eksternal"
          : "Belum ada foto";

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="flex flex-col justify-between gap-3 border-2 border-[#1E1E1E] bg-white p-3 shadow-[4px_4px_0_#1E1E1E] sm:flex-row sm:items-center sm:p-4">
        <div className="relative w-full flex-1 sm:max-w-md">
          <Search
            size={16}
            className="absolute left-3.5 top-3 text-gray-400"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari menu Hall of Plates, badge, atau deskripsi..."
            className="w-full rounded-xl border border-[#1E1E1E] bg-[#FEFDF9] py-2 pl-10 pr-4 text-xs font-bold text-[#1E1E1E] placeholder:text-gray-400 focus:border-[#8D9B7D] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto font-mono text-[10px] font-bold text-gray-500 sm:mr-2 sm:text-xs">
            {filteredPlates.length} dari {plates.length} piring
          </span>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading || reordering}
            className="inline-flex items-center gap-1.5 border-2 border-[#1E1E1E] bg-white px-3 py-2 font-mono text-xs font-bold uppercase shadow-[2px_2px_0_#1E1E1E] transition-all hover:bg-[#E1ECD3] disabled:opacity-50"
          >
            <RefreshCw
              size={14}
              className={loading ? "animate-spin text-[#6B7860]" : "text-[#6B7860]"}
            />
            <span>{loading ? "Syncing..." : "Refresh"}</span>
          </button>

          <Button
            type="button"
            onClick={openCreateModal}
            disabled={actionLoading || migrationPending || Boolean(error)}
            title={
              migrationPending
                ? "Tersedia setelah migrasi database The Hall of Plates diterapkan."
                : "Tambah menu baru ke The Hall of Plates"
            }
            className="inline-flex items-center gap-1.5 border-2 border-[#1E1E1E] bg-[#8D9B7D] px-4 py-2 font-display text-xs font-black uppercase text-white shadow-[3px_3px_0_#1E1E1E] hover:bg-[#6B7860]"
          >
            <Plus size={16} />
            <span>Tambah Menu</span>
          </Button>
        </div>
      </div>

      {isFiltered && (
        <p className="font-mono text-[10px] font-bold uppercase text-[#6B7860]">
          Kosongkan pencarian untuk mengaktifkan tombol urutan naik/turun.
        </p>
      )}

      {/* Content Area */}
      {loading ? (
        <MenuGridSkeleton />
      ) : migrationPending ? (
        <div
          role="status"
          className="border-2 border-[#1E1E1E] bg-[#FEFDF9] p-6 shadow-[5px_5px_0_#1E1E1E] sm:p-8"
        >
          <div className="mx-auto max-w-xl text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border-2 border-amber-400 bg-amber-50 text-amber-700">
              <Database size={22} aria-hidden="true" />
            </div>
            <span className="mt-4 inline-block rounded-full border border-amber-400 bg-amber-100 px-3 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-amber-900">
              Setup Database Belum Selesai
            </span>
            <h3 className="mt-3 font-display text-xl font-black uppercase tracking-tight text-[#1E1E1E] sm:text-2xl">
              The Hall of Plates Menunggu Migrasi Database
            </h3>
            <p className="mt-2.5 text-xs leading-relaxed text-[#1E1E1E]/80 sm:text-sm">
              Koneksi database utama tetap aktif dan fitur{" "}
              <strong>This Week Menu</strong> serta bagian admin lainnya berjalan
              normal. Fitur manajemen <strong>The Hall of Plates</strong> akan
              aktif otomatis setelah migrasi SQL{" "}
              <code className="rounded border border-[#1E1E1E]/20 bg-white px-1.5 py-0.5 font-mono text-[11px]">
                public.hall_of_plates
              </code>{" "}
              dan bucket penyimpanan foto diterapkan di Supabase.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Button
                type="button"
                onClick={onRefresh}
                className="border-2 border-[#1E1E1E] bg-white text-xs font-bold uppercase text-[#1E1E1E] shadow-[2px_2px_0_#1E1E1E] hover:bg-[#E1ECD3]"
              >
                <RefreshCw size={14} />
                <span>Periksa Status Migrasi</span>
              </Button>
            </div>
          </div>
        </div>
      ) : error ? (
        <div
          role="status"
          className="border-2 border-dashed border-[#1E1E1E]/35 bg-white p-8 text-center"
        >
          <AlertTriangle size={24} className="mx-auto text-amber-600" />
          <p className="mt-3 font-display text-lg font-black uppercase text-[#1E1E1E]">
            The Hall of Plates belum dapat dimuat
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-xs text-[#1E1E1E]/70">
            {error.message ||
              "Terjadi kendala saat mengambil data The Hall of Plates dari Supabase."}
          </p>
          <Button type="button" onClick={onRefresh} className="mt-4">
            Coba Muat Ulang
          </Button>
        </div>
      ) : filteredPlates.length === 0 ? (
        <div className="border-2 border-dashed border-[#1E1E1E]/30 bg-white p-10 text-center">
          <p className="font-mono text-xs font-bold uppercase text-[#6B7860]">
            {isFiltered
              ? "Tidak ada menu yang cocok dengan pencarian."
              : "Belum ada menu di The Hall of Plates."}
          </p>
          {!isFiltered && (
            <Button
              type="button"
              onClick={openCreateModal}
              className="mt-4 border-2 border-[#1E1E1E] bg-[#8D9B7D] text-white"
            >
              Tambah Menu Pertama
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filteredPlates.map((plate, index) => {
            const completion = getNutritionCompletionSummary(
              plate.nutritionVariations,
            );
            const linkedSlots = linkedSlotsByPlateId.get(plate.id) || [];

            return (
              <article
                key={plate.id}
                className="flex h-full flex-col overflow-hidden border-2 border-[#1E1E1E] bg-white shadow-[6px_6px_0_#1E1E1E] transition-all hover:-translate-y-0.5 hover:shadow-[8px_8px_0_#8D9B7D]"
              >
                {/* Photo Header */}
                <div className="relative h-44 border-b-2 border-[#1E1E1E] bg-[#FEFDF9]">
                  {plate.photoUrl ? (
                    <img
                      src={plate.photoUrl}
                      alt={plate.name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-gray-400">
                      <ImageIcon size={28} />
                      <span className="font-mono text-[10px] font-bold uppercase">
                        Belum ada foto
                      </span>
                    </div>
                  )}

                  <span className="absolute left-3 top-3 border border-white/25 bg-[#1E1E1E] px-2.5 py-1 font-mono text-[10px] font-black uppercase text-white shadow-[2px_2px_0_#8D9B7D]">
                    #{plate.displayOrder || index + 1}
                  </span>

                  {plate.badgeLabel && (
                    <span className="absolute right-3 top-3 border border-[#1E1E1E] bg-[#E1ECD3] px-2.5 py-1 font-mono text-[10px] font-black uppercase text-[#1E1E1E]">
                      {plate.badgeLabel}
                    </span>
                  )}
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-display text-lg font-black uppercase leading-tight text-[#1E1E1E] sm:text-xl">
                      {plate.name}
                    </h3>
                    {plate.kcal !== null && (
                      <span className="shrink-0 border border-[#1E1E1E] bg-[#E1ECD3] px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#1E1E1E]">
                        {plate.kcal} KCAL
                      </span>
                    )}
                  </div>

                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#1E1E1E]/75">
                    {plate.desc_ID || plate.desc_EN || "Belum ada deskripsi."}
                  </p>

                  {/* Status badges */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="border border-[#1E1E1E]/30 bg-[#FEFDF9] px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-[#6B7860]">
                      Nutrisi: {completion.completedCount}/
                      {completion.totalCombinations}
                    </span>
                    <span className="border border-[#1E1E1E]/30 bg-[#FEFDF9] px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-[#1E1E1E]/70">
                      {isManagedStoragePhotoPath(plate.photoPath)
                        ? "Storage Photo"
                        : plate.photoUrl?.startsWith("/images/")
                          ? "Local Asset"
                          : "No Photo"}
                    </span>
                    {linkedSlots.length > 0 && (
                      <span className="inline-flex items-center gap-1 border border-emerald-400 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-800">
                        <Link2 size={10} />
                        Weekly ({linkedSlots.length})
                      </span>
                    )}
                  </div>

                  {/* Actions & Manual Reordering */}
                  <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#1E1E1E]/15 pt-4 mt-4">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMove(index, -1)}
                        disabled={isFiltered || reordering || index === 0}
                        aria-label={`Naikkan urutan ${plate.name}`}
                        title="Naikkan urutan"
                        className="flex h-9 w-9 items-center justify-center border-2 border-[#1E1E1E] bg-white text-[#1E1E1E] hover:bg-[#E1ECD3] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(index, 1)}
                        disabled={
                          isFiltered ||
                          reordering ||
                          index === filteredPlates.length - 1
                        }
                        aria-label={`Turunkan urutan ${plate.name}`}
                        title="Turunkan urutan"
                        className="flex h-9 w-9 items-center justify-center border-2 border-[#1E1E1E] bg-white text-[#1E1E1E] hover:bg-[#E1ECD3] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <ArrowDown size={14} />
                      </button>
                    </div>

                    <div className="flex flex-1 items-center justify-end gap-2">
                      <Button
                        type="button"
                        onClick={() => openEditModal(plate)}
                        disabled={actionLoading}
                        className="h-9 flex-1 gap-1.5 border-2 border-[#1E1E1E] bg-[#FEFDF9] text-xs font-bold text-[#1E1E1E] shadow-[2px_2px_0_#1E1E1E] hover:bg-[#8D9B7D] hover:text-white"
                      >
                        <Edit size={13} />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleDelete(plate)}
                        disabled={actionLoading}
                        aria-label={`Hapus ${plate.name}`}
                        title="Hapus menu ini"
                        className="h-9 border-2 border-[#1E1E1E] bg-red-50 px-3 text-red-700 shadow-[2px_2px_0_#1E1E1E] hover:bg-red-600 hover:text-white"
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT HALL OF PLATES MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#1E1E1E]/80 p-3 backdrop-blur-xs sm:p-6">
          <div className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl overflow-y-auto rounded-2xl border-2 border-[#1E1E1E] bg-white p-4 shadow-[6px_6px_0_#1E1E1E] sm:max-h-[92vh] sm:p-7 sm:shadow-[8px_8px_0_#1E1E1E]">
            <div className="sticky top-0 z-10 mb-5 flex items-center justify-between border-b-2 border-[#1E1E1E] bg-white pb-3.5">
              <div>
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#8D9B7D]">
                  {isEditing
                    ? "EDIT THE HALL OF PLATES"
                    : "TAMBAH MENU HALL OF PLATES"}
                </span>
                <h3 className="font-display text-lg font-black uppercase text-[#1E1E1E] sm:text-xl">
                  {isEditing
                    ? `Edit: ${formState.name}`
                    : "Menu Baru — The Hall of Plates"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1E1E1E] bg-white text-[#1E1E1E] hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            {formErrors.length > 0 && (
              <div
                role="alert"
                className="mb-4 rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-xs font-bold text-red-800"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle size={15} className="shrink-0 text-red-600" />
                  <span>Periksa kembali input berikut sebelum menyimpan:</span>
                </div>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 font-mono text-[11px]">
                  {formErrors.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            <form
              onSubmit={handleSave}
              className="space-y-5 text-xs font-sans font-bold"
            >
              {/* Basic Info */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label
                    htmlFor="hop-name"
                    className="mb-1 block font-mono text-[10px] uppercase text-[#6B7860]"
                  >
                    Nama Menu <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="hop-name"
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="misal: Oyakodon"
                    className="w-full rounded-xl border-2 border-[#1E1E1E] p-2.5 text-xs font-bold focus:border-[#8D9B7D] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="hop-badge"
                    className="mb-1 block font-mono text-[10px] uppercase text-[#6B7860]"
                  >
                    Label / Badge (Opsional)
                  </label>
                  <input
                    id="hop-badge"
                    type="text"
                    value={formState.badgeLabel}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        badgeLabel: e.target.value,
                      }))
                    }
                    placeholder="Signature / Seasonal"
                    className="w-full rounded-xl border-2 border-[#1E1E1E] p-2.5 text-xs font-bold focus:border-[#8D9B7D] focus:outline-none"
                  />
                </div>
              </div>

              {/* Photo Management */}
              <div className="rounded-xl border-2 border-[#1E1E1E] bg-[#FEFDF9] p-3.5 sm:p-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="h-28 w-full shrink-0 overflow-hidden rounded-lg border-2 border-[#1E1E1E] bg-white sm:w-40">
                    {activePreviewUrl ? (
                      <img
                        src={activePreviewUrl}
                        alt={formState.name || "Preview foto menu"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-gray-400">
                        <ImageIcon size={22} />
                        <span className="font-mono text-[9px] uppercase">
                          Tanpa foto
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div>
                      <p className="font-mono text-[10px] font-black uppercase text-[#6B7860]">
                        Foto Menu (JPG / PNG / WebP · Maks 5 MB)
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-[#1E1E1E]/70">
                        Sumber: {currentPhotoSourceLabel}
                      </p>
                    </div>

                    {photoError && (
                      <p className="text-[11px] font-bold text-red-600">
                        {photoError}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={actionLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#1E1E1E] bg-white px-3 py-1.5 font-mono text-[10px] font-black uppercase text-[#1E1E1E] shadow-[2px_2px_0_#1E1E1E] hover:bg-[#E1ECD3]"
                      >
                        <Upload size={13} />
                        <span>
                          {activePreviewUrl ? "Ganti Foto" : "Upload Foto"}
                        </span>
                      </button>

                      {selectedPhotoFile && (
                        <button
                          type="button"
                          onClick={handleCancelSelectedPhoto}
                          disabled={actionLoading}
                          className="rounded-lg border border-[#1E1E1E]/30 bg-white px-2.5 py-1.5 font-mono text-[10px] font-bold text-gray-600 hover:bg-gray-100"
                        >
                          Batal File Baru
                        </button>
                      )}

                      {activePreviewUrl && (
                        <button
                          type="button"
                          onClick={handleRemoveCurrentPhoto}
                          disabled={actionLoading}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 font-mono text-[10px] font-bold text-red-700 hover:bg-red-100"
                        >
                          <Trash2 size={12} />
                          <span>Hapus Foto</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Dual-language descriptions */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="hop-desc-id"
                    className="mb-1 block font-mono text-[10px] uppercase text-[#6B7860]"
                  >
                    Deskripsi (Bahasa Indonesia)
                  </label>
                  <textarea
                    id="hop-desc-id"
                    rows={3}
                    value={formState.desc_ID}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        desc_ID: e.target.value,
                      }))
                    }
                    placeholder="Penjelasan hidangan dalam Bahasa Indonesia..."
                    className="w-full rounded-xl border-2 border-[#1E1E1E] p-2.5 text-xs font-bold focus:border-[#8D9B7D] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="hop-desc-en"
                      className="font-mono text-[10px] uppercase text-[#6B7860]"
                    >
                      Description (English)
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoTranslate}
                      disabled={translating}
                      className="flex items-center gap-1 font-mono text-[10px] font-extrabold text-[#8D9B7D] hover:underline disabled:opacity-50"
                    >
                      <Sparkles size={11} />
                      <span>
                        {translating ? "Menerjemahkan..." : "Auto-Translate EN"}
                      </span>
                    </button>
                  </div>
                  <textarea
                    id="hop-desc-en"
                    rows={3}
                    value={formState.desc_EN}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        desc_EN: e.target.value,
                      }))
                    }
                    placeholder="Meal description in English..."
                    className="w-full rounded-xl border-2 border-[#1E1E1E] p-2.5 text-xs font-bold focus:border-[#8D9B7D] focus:outline-none"
                  />
                </div>
              </div>

              {/* Tier x Variation Nutrition Editor */}
              <NutritionVariationEditor
                value={formState.nutritionVariations}
                onChange={(nutritionVariations) =>
                  setFormState((prev) => ({ ...prev, nutritionVariations }))
                }
                disabled={actionLoading}
              />

              {/* Modal Footer */}
              <div className="flex flex-col-reverse items-center justify-end gap-3 border-t-2 border-[#1E1E1E] pt-4 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="w-full rounded-xl border-2 border-[#1E1E1E] bg-white px-5 py-2.5 font-bold hover:bg-gray-100 sm:w-auto"
                >
                  Batal
                </button>
                <Button
                  type="submit"
                  disabled={actionLoading}
                  className="min-h-11 w-full rounded-xl border-2 border-[#1E1E1E] bg-[#8D9B7D] px-6 font-display font-black uppercase text-white shadow-[3px_3px_0_#1E1E1E] hover:bg-[#6B7860] sm:w-auto"
                >
                  {actionLoading ? (
                    <LoadingSpinner label="Menyimpan..." />
                  ) : isEditing ? (
                    "Simpan Perubahan"
                  ) : (
                    "Simpan ke Hall of Plates"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
