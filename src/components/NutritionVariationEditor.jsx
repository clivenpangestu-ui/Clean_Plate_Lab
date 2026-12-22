import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from "lucide-react";
import {
  MEAL_VARIATIONS,
  NUTRITION_FIELDS,
  PROTEIN_TIERS,
  createEmptyNutritionVariations,
  getNutritionCompletionSummary,
  isPlainObject,
} from "../lib/nutrition";

const FIELD_META = [
  { key: "kcal", label: "Calories", shortLabel: "Kcal", unit: "kcal" },
  { key: "protein", label: "Protein", shortLabel: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", shortLabel: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", shortLabel: "Fat", unit: "g" },
  { key: "fiber", label: "Fiber", shortLabel: "Fiber", unit: "g" },
  { key: "sodium", label: "Sodium", shortLabel: "Sodium", unit: "mg" },
  { key: "potassium", label: "Potassium", shortLabel: "Potassium", unit: "mg" },
];

function createBlankSnapshotDraft() {
  return Object.fromEntries(NUTRITION_FIELDS.map((field) => [field, ""]));
}

function toInputDisplayValue(rawValue) {
  if (rawValue === null || rawValue === undefined) return "";
  return String(rawValue);
}

function StatusPill({ status, isOriginal }) {
  if (status === "complete") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-800">
        <CheckCircle size={10} aria-hidden="true" />
        Lengkap
      </span>
    );
  }
  if (status === "incomplete" || (isOriginal && status === "pending")) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-red-700">
        <AlertTriangle size={10} aria-hidden="true" />
        {isOriginal && status === "pending" ? "Wajib" : "Belum Lengkap"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-[#1E1E1E]/20 bg-[#FEFDF9] px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-[#6B7860]">
      Pending
    </span>
  );
}

export function NutritionVariationEditor({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  title = "Varian Protein & Meal Variations (Lab Nutrition)",
}) {
  const [selectedTier, setSelectedTier] = useState(40);
  const [expandedMobileVariation, setExpandedMobileVariation] = useState("original");

  const safeValue = useMemo(
    () => (isPlainObject(value) ? value : createEmptyNutritionVariations()),
    [value],
  );

  const summary = useMemo(
    () => getNutritionCompletionSummary(safeValue),
    [safeValue],
  );

  const tierKey = String(selectedTier);
  const activeTierData = isPlainObject(safeValue[tierKey])
    ? safeValue[tierKey]
    : createEmptyNutritionVariations()[tierKey];

  const isLocked = disabled || readOnly;

  const updateVariationField = (variationKey, fieldKey, rawInput) => {
    if (isLocked || typeof onChange !== "function") return;

    const currentVariation = isPlainObject(activeTierData[variationKey])
      ? activeTierData[variationKey]
      : createBlankSnapshotDraft();

    const nextVariation = {
      ...createBlankSnapshotDraft(),
      ...currentVariation,
      [fieldKey]: rawInput,
    };

    const allBlank = NUTRITION_FIELDS.every(
      (f) => nextVariation[f] === "" || nextVariation[f] === null || nextVariation[f] === undefined,
    );

    onChange({
      ...safeValue,
      [tierKey]: {
        ...activeTierData,
        [variationKey]:
          variationKey !== "original" && allBlank ? null : nextVariation,
      },
    });
  };

  const clearOptionalVariation = (variationKey) => {
    if (isLocked || variationKey === "original" || typeof onChange !== "function") {
      return;
    }

    onChange({
      ...safeValue,
      [tierKey]: {
        ...activeTierData,
        [variationKey]: null,
      },
    });
  };

  return (
    <fieldset className="rounded-xl border-2 border-[#1E1E1E] bg-[#E1ECD3]/35 p-3 sm:p-4">
      <legend className="px-2 font-display text-sm font-black uppercase text-[#1E1E1E]">
        {title}
      </legend>

      {/* Header help & overall completion summary */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[11px] font-medium leading-relaxed text-[#1E1E1E]/75">
          {readOnly
            ? "Pratinjau nutrisi canonical dari The Hall of Plates (5 tier × 5 variasi)."
            : "Pilih tier protein, lalu isi nilai nutrisi eksak per variasi. Original wajib diisi di semua tier; variasi lain boleh dibiarkan kosong (Pending) hingga data lab tersedia."}
        </p>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold">
          <span className="rounded-full border border-[#1E1E1E] bg-white px-2.5 py-0.5 text-[#1E1E1E]">
            {summary.completedCount}/{summary.totalCombinations} Lengkap
          </span>
          {summary.incompleteCount > 0 && (
            <span className="rounded-full border border-red-300 bg-red-50 px-2.5 py-0.5 text-red-700">
              {summary.incompleteCount} Belum Lengkap
            </span>
          )}
        </div>
      </div>

      {/* Level 1: Protein Tier Tabs (only 1 tier shown at a time) */}
      <div
        className="grid grid-cols-5 border-2 border-[#1E1E1E] bg-white"
        role="tablist"
        aria-label="Pilih tier protein"
      >
        {PROTEIN_TIERS.map((tier) => {
          const isSelected = selectedTier === tier;
          const tierSummary = summary.byTier[tier];
          const hasError =
            !tierSummary.originalComplete || tierSummary.incomplete > 0;
          const allComplete = tierSummary.completed === tierSummary.total;

          return (
            <button
              key={tier}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedTier(tier)}
              disabled={disabled}
              className={`flex min-h-12 flex-col items-center justify-center gap-0.5 border-r border-[#1E1E1E] px-1 py-1.5 font-mono transition-colors last:border-r-0 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] focus-visible:ring-inset disabled:opacity-60 ${
                isSelected
                  ? "bg-[#1E1E1E] text-white"
                  : "bg-white text-[#1E1E1E] hover:bg-[#E1ECD3]"
              }`}
            >
              <span className="text-[11px] font-black sm:text-xs">{tier}g</span>
              <span
                className={`rounded-full px-1.5 py-0.25 text-[8px] font-bold ${
                  hasError
                    ? isSelected
                      ? "bg-red-500 text-white"
                      : "bg-red-100 text-red-700"
                    : allComplete
                      ? isSelected
                        ? "bg-[#8D9B7D] text-white"
                        : "bg-emerald-100 text-emerald-800"
                      : isSelected
                        ? "bg-white/20 text-white"
                        : "bg-[#FEFDF9] text-[#6B7860] border border-[#1E1E1E]/20"
                }`}
              >
                {tierSummary.completed}/{tierSummary.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Tier Header */}
      <div className="mt-3 flex items-center justify-between border-b border-[#1E1E1E]/20 pb-2">
        <span className="font-mono text-[10px] font-black uppercase text-[#6B7860]">
          Tier {selectedTier}g — 5 Variasi Menu
        </span>
        <span className="rounded-full border border-[#1E1E1E] bg-white px-2 py-0.5 font-mono text-[9px] font-bold">
          PER PORSI · 7 PARAMETER
        </span>
      </div>

      {/* Level 2 (Desktop >= md): Compact 5-row x 7-column matrix (max 35 inputs visible) */}
      <div className="mt-3 hidden overflow-x-auto rounded-lg border-2 border-[#1E1E1E] bg-white md:block">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead>
            <tr className="border-b-2 border-[#1E1E1E] bg-[#FEFDF9] font-mono text-[9px] font-black uppercase text-[#6B7860]">
              <th className="p-2 w-36">Variasi</th>
              {FIELD_META.map((field) => (
                <th key={field.key} className="p-1.5 text-center">
                  <div>{field.shortLabel}</div>
                  <div className="text-[8px] font-semibold text-gray-400">
                    ({field.unit})
                  </div>
                </th>
              ))}
              {!readOnly && <th className="p-1.5 text-center w-14">Reset</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E1E1E]/15">
            {MEAL_VARIATIONS.map((variation) => {
              const isOriginal = variation.key === "original";
              const status =
                summary.byTier[selectedTier].variations[variation.key];
              const rowData = isPlainObject(activeTierData[variation.key])
                ? activeTierData[variation.key]
                : null;
              const isIncompleteRow =
                status === "incomplete" || (isOriginal && status === "pending");

              return (
                <tr
                  key={variation.key}
                  className={
                    isIncompleteRow
                      ? "bg-red-50/60"
                      : status === "pending"
                        ? "bg-[#FEFDF9]/60"
                        : "bg-white"
                  }
                >
                  <td className="p-2 align-middle">
                    <div className="font-display text-xs font-black uppercase text-[#1E1E1E]">
                      {variation.labelEN}
                      {isOriginal && (
                        <span className="ml-1 text-red-600" aria-hidden="true">
                          *
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <StatusPill status={status} isOriginal={isOriginal} />
                    </div>
                  </td>

                  {FIELD_META.map((field) => {
                    const inputId = `nutr-desk-${selectedTier}-${variation.key}-${field.key}`;
                    const cellValue = toInputDisplayValue(rowData?.[field.key]);

                    return (
                      <td key={field.key} className="p-1.5 align-middle">
                        {readOnly ? (
                          <div className="rounded border border-[#1E1E1E]/20 bg-[#FEFDF9] px-1.5 py-1.5 text-center font-mono text-[11px] font-bold text-[#1E1E1E] tabular-nums">
                            {cellValue === "" ? "—" : cellValue}
                          </div>
                        ) : (
                          <input
                            id={inputId}
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            placeholder="—"
                            disabled={disabled}
                            aria-label={`${selectedTier}g ${variation.labelEN} ${field.label} (${field.unit})`}
                            value={cellValue}
                            onChange={(event) =>
                              updateVariationField(
                                variation.key,
                                field.key,
                                event.currentTarget.value,
                              )
                            }
                            className={`w-full min-w-[4.25rem] rounded border px-1.5 py-1.5 text-center font-mono text-[11px] font-bold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] disabled:bg-gray-100 ${
                              isIncompleteRow && cellValue === ""
                                ? "border-red-400 bg-white"
                                : "border-[#1E1E1E]/40 bg-white"
                            }`}
                          />
                        )}
                      </td>
                    );
                  })}

                  {!readOnly && (
                    <td className="p-1.5 text-center align-middle">
                      {!isOriginal && rowData !== null ? (
                        <button
                          type="button"
                          onClick={() => clearOptionalVariation(variation.key)}
                          disabled={disabled}
                          title={`Kosongkan variasi ${variation.labelEN} (Pending)`}
                          aria-label={`Kosongkan variasi ${variation.labelEN}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#1E1E1E]/30 bg-white text-gray-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                        >
                          <RotateCcw size={13} />
                        </button>
                      ) : (
                        <span className="font-mono text-[10px] text-gray-300">—</span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Level 2 (Mobile < md): Collapsible variation cards (1 expanded = 7 inputs max) */}
      <div className="mt-3 space-y-2 md:hidden">
        {MEAL_VARIATIONS.map((variation) => {
          const isOriginal = variation.key === "original";
          const isExpanded = expandedMobileVariation === variation.key;
          const status =
            summary.byTier[selectedTier].variations[variation.key];
          const rowData = isPlainObject(activeTierData[variation.key])
            ? activeTierData[variation.key]
            : null;
          const isIncompleteRow =
            status === "incomplete" || (isOriginal && status === "pending");

          return (
            <div
              key={variation.key}
              className={`overflow-hidden rounded-lg border-2 bg-white ${
                isIncompleteRow ? "border-red-400" : "border-[#1E1E1E]"
              }`}
            >
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() =>
                  setExpandedMobileVariation(isExpanded ? "" : variation.key)
                }
                className="flex w-full items-center justify-between gap-2 bg-[#FEFDF9] px-3 py-2.5 text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-display text-xs font-black uppercase text-[#1E1E1E]">
                    {variation.labelEN}
                    {isOriginal && (
                      <span className="ml-0.5 text-red-600">*</span>
                    )}
                  </span>
                  <StatusPill status={status} isOriginal={isOriginal} />
                </div>
                {isExpanded ? (
                  <ChevronUp size={16} className="shrink-0 text-[#6B7860]" />
                ) : (
                  <ChevronDown size={16} className="shrink-0 text-[#6B7860]" />
                )}
              </button>

              {isExpanded && (
                <div className="border-t border-[#1E1E1E]/15 p-3 space-y-2.5">
                  {status === "incomplete" && (
                    <p className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[10px] font-bold text-red-700">
                      Isi semua 7 parameter nutrisi dengan angka valid (&ge; 0), atau kosongkan variasi ini.
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {FIELD_META.map((field) => {
                      const inputId = `nutr-mob-${selectedTier}-${variation.key}-${field.key}`;
                      const cellValue = toInputDisplayValue(rowData?.[field.key]);

                      return (
                        <div
                          key={field.key}
                          className="rounded-md border border-[#1E1E1E]/25 bg-[#FEFDF9] p-2"
                        >
                          <label
                            htmlFor={inputId}
                            className="block font-mono text-[9px] font-bold uppercase text-[#6B7860]"
                          >
                            {field.label} ({field.unit})
                          </label>
                          {readOnly ? (
                            <div className="mt-1 font-mono text-xs font-black text-[#1E1E1E] tabular-nums">
                              {cellValue === "" ? "—" : cellValue}
                            </div>
                          ) : (
                            <input
                              id={inputId}
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              placeholder="—"
                              disabled={disabled}
                              value={cellValue}
                              onChange={(event) =>
                                updateVariationField(
                                  variation.key,
                                  field.key,
                                  event.currentTarget.value,
                                )
                              }
                              className="mt-1 w-full rounded border border-[#1E1E1E]/40 bg-white px-2 py-1.5 font-mono text-xs font-black text-[#1E1E1E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8D9B7D] disabled:bg-gray-100"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {!readOnly && !isOriginal && rowData !== null && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => clearOptionalVariation(variation.key)}
                        disabled={disabled}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1 font-mono text-[10px] font-bold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <RotateCcw size={12} />
                        <span>Kosongkan Variasi (Pending)</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
