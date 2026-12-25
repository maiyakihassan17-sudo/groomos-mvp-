import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  FileText,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CatalogServiceItem, HairContext, SalonChair } from '../types/groomos';
import {
  NIGERIAN_SERVICE_PRESETS,
  computeDepositKobo,
  koboToNaira,
  nairaToKobo,
  normalizeStyleTags,
} from '../utils/validationSchemas';
import {
  REVIEW_REASON_LABELS,
  convertImportedRowToCatalogItem,
  type ImportedServiceRow,
} from '../utils/catalogImport';
import { apiFetch, createIdempotencyKey } from '../utils/apiClient';
import { compressFileToJpeg } from '../utils/imageUtils';
import { formatNaira } from '../utils/groomLogic';
import { formatDurationMinutes } from '../utils/formatters';

interface ServicesCatalogBuilderProps {
  services: CatalogServiceItem[];
  chairs: SalonChair[];
  studioCategory: HairContext;
  salonId?: string;
  city?: string;
  onChange: (next: CatalogServiceItem[]) => void;
  validationError?: string;
}

interface StagedImportRow extends ImportedServiceRow {
  tempId: string;
  selected: boolean;
}

const SERVICE_CATEGORIES = [
  "Men's Cut",
  'Braids',
  'Wig Install',
  'Locs & Natural',
  'Treatment',
  'Styling',
];

function createEmptyService(sortOrder: number, defaultCategory: string): CatalogServiceItem {
  return {
    id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    category: defaultCategory,
    styleTags: [],
    durationMinutes: 45,
    priceKobo: nairaToKobo(8000),
    depositBps: 3000,
    walkInAllowed: true,
    chairId: null,
    aftercareNote: '',
    isActive: true,
    sortOrder,
  };
}

export const ServicesCatalogBuilder: React.FC<ServicesCatalogBuilderProps> = ({
  services,
  chairs,
  studioCategory,
  salonId,
  city = 'Abuja',
  onChange,
  validationError,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [presetAudience, setPresetAudience] = useState<'women' | 'men'>(
    studioCategory === 'men' ? 'men' : 'women'
  );

  // Draft-first Smart Import state
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importImage, setImportImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg';
  } | null>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [stagedRows, setStagedRows] = useState<StagedImportRow[]>([]);
  const importAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      importAbortRef.current?.abort();
    };
  }, []);

  const handleCloseImport = () => {
    importAbortRef.current?.abort();
    setImportLoading(false);
    setImportError(null);
    setImportOpen(false);
  };

  const handleSelectMenuPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      const cleaned = await compressFileToJpeg(file, 1280, 0.86);
      setImportImage({
        dataUrl: cleaned.dataUrl,
        base64: cleaned.base64,
        mimeType: cleaned.mimeType,
      });
    } catch {
      setImportError('Could not read that photo. Please try a JPG, PNG, or WebP menu image.');
    }
  };

  const handleRunSmartImport = async () => {
    if (importText.trim().length < 3 && !importImage) {
      setImportError('Paste your price list or attach a clear menu photo first.');
      return;
    }
    importAbortRef.current?.abort();
    const controller = new AbortController();
    importAbortRef.current = controller;

    setImportLoading(true);
    setImportError(null);
    try {
      const targetSalonId = salonId && salonId.trim().length >= 3 ? salonId.trim() : 'draft';
      const res = await apiFetch(
        `/api/salons/${encodeURIComponent(targetSalonId)}/catalog-import`,
        {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            source_text: importText.trim() || undefined,
            image_base64: importImage?.base64 || undefined,
            image_mime: importImage?.mimeType || undefined,
            default_city: city,
            default_deposit_bps: 3000,
          }),
        },
        createIdempotencyKey('cat-imp')
      );

      const data = (await res.json().catch(() => ({}))) as {
        items?: ImportedServiceRow[];
        message?: string;
      };
      if (!res.ok) {
        setImportError(data.message || 'Smart import is unavailable right now. Add services manually.');
        return;
      }
      const rows = Array.isArray(data.items) ? data.items : [];
      if (rows.length === 0) {
        setImportError('No services were found in that menu. Try clearer text or another photo.');
        return;
      }
      setStagedRows(
        rows.map((row, idx) => ({
          ...row,
          tempId: `stg-${Date.now()}-${idx}`,
          selected: true,
        }))
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setImportError('Could not reach smart import. Check your connection or add services manually.');
    } finally {
      if (importAbortRef.current === controller) {
        setImportLoading(false);
      }
    }
  };

  const handleConfirmStagedRows = () => {
    const chosen = stagedRows.filter((r) => r.selected && r.name.trim().length >= 2);
    if (chosen.length === 0) {
      setImportError('Select at least one extracted service to add.');
      return;
    }
    const existingNames = new Set(services.map((s) => s.name.toLowerCase()));
    const converted = chosen
      .filter((r) => !existingNames.has(r.name.trim().toLowerCase()))
      .map((r, idx) => convertImportedRowToCatalogItem(r, services.length + idx));
    commitList([...services, ...converted]);
    setStagedRows([]);
    setImportText('');
    setImportImage(null);
    setImportError(null);
    setImportOpen(false);
  };

  const handleUpdateStagedRow = (tempId: string, patch: Partial<StagedImportRow>) => {
    setStagedRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  };

  const defaultCat = studioCategory === 'men' ? "Men's Cut" : 'Braids';

  const commitList = (list: CatalogServiceItem[]) => {
    onChange(list.map((item, idx) => ({ ...item, sortOrder: idx })));
  };

  const handleApplyPreset = (presetKey: string) => {
    const preset = NIGERIAN_SERVICE_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    const alreadyExists = services.some(
      (s) => s.name.toLowerCase() === preset.item.name.toLowerCase()
    );
    if (alreadyExists) return;
    const created: CatalogServiceItem = {
      ...preset.item,
      id: `srv-${preset.key}-${Math.random().toString(36).slice(2, 5)}`,
      sortOrder: services.length,
    };
    commitList([...services, created]);
  };

  const handleAddBlank = () => {
    const created = createEmptyService(services.length, defaultCat);
    commitList([...services, created]);
    setEditingId(created.id);
    setTagInput('');
  };

  const handleStartEdit = (srv: CatalogServiceItem) => {
    if (editingId === srv.id) {
      setEditingId(null);
      return;
    }
    setEditingId(srv.id);
    setTagInput(srv.styleTags.join(', '));
  };

  const handleUpdate = (id: string, patch: Partial<CatalogServiceItem>) => {
    commitList(services.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleDuplicate = (srv: CatalogServiceItem) => {
    const copy: CatalogServiceItem = {
      ...srv,
      id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: `${srv.name} (Copy)`.slice(0, 80),
      sortOrder: services.length,
    };
    const idx = services.findIndex((s) => s.id === srv.id);
    const next = [...services];
    next.splice(idx + 1, 0, copy);
    commitList(next);
  };

  const handleMove = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= services.length) return;
    const next = [...services];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    commitList(next);
  };

  const handleDelete = (id: string) => {
    if (editingId === id) setEditingId(null);
    commitList(services.filter((s) => s.id !== id));
  };

  const visiblePresets = NIGERIAN_SERVICE_PRESETS.filter(
    (p) => p.audience === presetAudience
  );
  const activeCount = services.filter((s) => s.isActive).length;

  return (
    <div className="space-y-4">
      {/* 1-Tap Nigerian Starter Presets */}
      <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#09090B]">
            <Sparkles className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
            <span>Quick Nigerian starter presets</span>
          </div>
          <div className="inline-flex rounded-lg border border-[#E4E4E7] bg-white p-0.5">
            {(['women', 'men'] as const).map((aud) => (
              <button
                key={aud}
                type="button"
                onClick={() => setPresetAudience(aud)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                  presetAudience === aud
                    ? 'bg-[#09090B] text-white'
                    : 'text-[#71717A] hover:text-[#09090B]'
                }`}
              >
                {aud}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {visiblePresets.map((preset) => {
            const added = services.some(
              (s) => s.name.toLowerCase() === preset.item.name.toLowerCase()
            );
            return (
              <button
                key={preset.key}
                type="button"
                disabled={added}
                onClick={() => handleApplyPreset(preset.key)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                  added
                    ? 'border-[#059669]/30 bg-[#059669]/5 text-[#059669] cursor-default'
                    : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
                }`}
              >
                {added ? (
                  <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                ) : (
                  <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate max-w-[200px]">{preset.label}</span>
                <span className="text-[11px] text-[#71717A] tabular-nums shrink-0">
                  {formatNaira(koboToNaira(preset.item.priceKobo))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Header + Smart Import + Add Service CTAs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#71717A] tabular-nums">
          {services.length} total · {activeCount} active
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => (importOpen ? handleCloseImport() : setImportOpen(true))}
            aria-expanded={importOpen}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              importOpen
                ? 'border-[#059669] bg-[#059669]/10 text-[#059669]'
                : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Smart Import
          </button>
          <button
            type="button"
            onClick={handleAddBlank}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Service
          </button>
        </div>
      </div>

      {/* Expandable Draft-First Smart Import Panel */}
      {importOpen && (
        <div className="rounded-xl border border-[#059669]/30 bg-[#FAFAFA] p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[#09090B]">
                Import price list as draft rows
              </h4>
              <p className="mt-0.5 text-[11px] text-[#71717A]">
                Paste your WhatsApp/Instagram menu or attach a photo. Review every row before adding.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCloseImport}
              aria-label="Close Smart Import"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#71717A] hover:text-[#09090B]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5">
            <textarea
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Low taper fade - 5k\nKnotless braids (waist) - ₦35,000\nBeard sculpt - 3.5k'}
              maxLength={8000}
              aria-label="Paste price list text"
              className="w-full rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
            />

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleSelectMenuPhoto}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#09090B] hover:border-[#09090B]"
              >
                <ImagePlus className="h-3.5 w-3.5 text-[#71717A]" aria-hidden="true" />
                {importImage ? 'Change Photo' : 'Menu Photo'}
              </button>
              {importImage && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#059669]/30 bg-[#059669]/5 px-2 py-1 text-[11px] text-[#059669]">
                  <span>Photo attached (EXIF stripped)</span>
                  <button
                    type="button"
                    onClick={() => setImportImage(null)}
                    aria-label="Remove attached menu photo"
                    className="text-[#059669] hover:text-[#047857]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={handleRunSmartImport}
                disabled={importLoading}
                className="ml-auto inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#059669] px-3 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60 whitespace-nowrap"
              >
                {importLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Reading…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Extract Drafts
                  </>
                )}
              </button>
            </div>
          </div>

          {importError && (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-lg border border-[#F59E0B]/30 bg-[#FEF3C7]/60 px-2.5 py-2 text-[11px] text-[#92400E]"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{importError}</span>
            </p>
          )}

          {stagedRows.length > 0 && (
            <div className="space-y-2 border-t border-[#E4E4E7] pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#09090B] tabular-nums">
                  {stagedRows.filter((r) => r.selected).length} of {stagedRows.length} draft rows selected
                </p>
                <button
                  type="button"
                  onClick={() => setStagedRows([])}
                  className="text-[11px] font-medium text-[#71717A] hover:text-[#09090B]"
                >
                  Discard
                </button>
              </div>

              <div className="space-y-2 max-h-[280px] overflow-y-auto pr-0.5">
                {stagedRows.map((row) => (
                  <div
                    key={row.tempId}
                    className={`rounded-lg border p-2.5 space-y-2 ${
                      row.selected ? 'border-[#E4E4E7] bg-white' : 'border-[#E4E4E7] bg-[#F4F4F5] opacity-70'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) =>
                          handleUpdateStagedRow(row.tempId, { selected: e.target.checked })
                        }
                        aria-label={`Include ${row.name}`}
                        className="mt-1 h-4 w-4 shrink-0 rounded accent-[#059669]"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-[#09090B] break-words">
                            {row.name}
                          </span>
                          <span className="text-[11px] text-[#71717A]">{row.category}</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block text-[10px] text-[#71717A]">
                            Price (₦)
                            <input
                              type="number"
                              min="0"
                              step="500"
                              value={koboToNaira(row.price_kobo)}
                              onChange={(e) => {
                                const priceKobo = nairaToKobo(Math.max(0, Number(e.target.value) || 0));
                                const nextReasons = row.review_reasons.filter((r) => r !== 'missing_price');
                                handleUpdateStagedRow(row.tempId, {
                                  price_kobo: priceKobo,
                                  review_reasons: priceKobo === 0 ? ['missing_price', ...nextReasons] : nextReasons,
                                  needs_review: priceKobo === 0 || nextReasons.length > 0,
                                });
                              }}
                              className="mt-0.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-xs font-medium text-[#09090B] tabular-nums"
                            />
                          </label>
                          <label className="block text-[10px] text-[#71717A]">
                            Duration (min)
                            <input
                              type="number"
                              min="10"
                              max="480"
                              step="5"
                              value={row.duration_minutes}
                              onChange={(e) => {
                                const dur = Math.max(
                                  10,
                                  Math.min(480, Math.round(Number(e.target.value) || 45))
                                );
                                handleUpdateStagedRow(row.tempId, { duration_minutes: dur });
                              }}
                              className="mt-0.5 w-full rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-xs font-medium text-[#09090B] tabular-nums"
                            />
                          </label>
                        </div>

                        {row.needs_review && row.review_reasons.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {row.review_reasons.map((reason) => (
                              <span
                                key={reason}
                                className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-medium text-[#92400E]"
                              >
                                {REVIEW_REASON_LABELS[reason] || 'Review'}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={handleConfirmStagedRows}
                className="w-full min-h-[40px] rounded-xl bg-[#09090B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#27272A]"
              >
                Add Selected to Menu ({stagedRows.filter((r) => r.selected).length})
              </button>
            </div>
          )}
        </div>
      )}

      {validationError && (
        <p role="alert" className="text-xs font-medium text-[#DC2626]">
          {validationError}
        </p>
      )}

      {/* Services List */}
      {services.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D4D4D8] p-5 text-center text-xs text-[#71717A]">
          Tap a Nigerian starter preset above or &ldquo;Add Service&rdquo; to build your studio menu.
        </div>
      ) : (
        <div className="space-y-2.5">
          {services.map((srv, idx) => {
            const isEditing = editingId === srv.id;
            const priceNgn = koboToNaira(srv.priceKobo);
            const depositNgn = koboToNaira(computeDepositKobo(srv.priceKobo, srv.depositBps));
            const assignedChair = chairs.find((c) => c.id === srv.chairId);

            return (
              <div
                key={srv.id}
                className={`rounded-xl border transition-colors ${
                  srv.isActive
                    ? 'border-[#E4E4E7] bg-white'
                    : 'border-[#E4E4E7] bg-[#FAFAFA] opacity-80'
                }`}
              >
                {/* Compact Row Summary */}
                <div className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(srv)}
                        className="text-left text-sm font-semibold text-[#09090B] hover:underline leading-snug"
                      >
                        {srv.name || 'Untitled service (tap to edit)'}
                      </button>
                      <p className="mt-0.5 text-xs text-[#71717A] tabular-nums">
                        {srv.category} · {formatDurationMinutes(srv.durationMinutes)} · Deposit{' '}
                        {formatNaira(depositNgn)} ({Math.round(srv.depositBps / 100)}%)
                        {srv.walkInAllowed ? ' · Walk-in OK' : ''}
                        {assignedChair ? ` · ${assignedChair.label}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-bold text-[#09090B] tabular-nums">
                        {formatNaira(priceNgn)}
                      </p>
                      <p
                        className={`text-[11px] font-medium ${
                          srv.isActive ? 'text-[#059669]' : 'text-[#71717A]'
                        }`}
                      >
                        {srv.isActive ? 'Active' : 'Paused'}
                      </p>
                    </div>
                  </div>

                  {/* Row Action Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F4F4F5]">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${srv.name || 'service'} up`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#09090B] disabled:opacity-40"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === services.length - 1}
                        aria-label={`Move ${srv.name || 'service'} down`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#09090B] disabled:opacity-40"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicate(srv)}
                        aria-label={`Duplicate ${srv.name || 'service'}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#09090B]"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdate(srv.id, { isActive: !srv.isActive })}
                        aria-label={`${srv.isActive ? 'Pause' : 'Activate'} ${srv.name || 'service'}`}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E4E4E7] px-2 text-[11px] font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                      >
                        {srv.isActive ? (
                          <>
                            <Pause className="h-3 w-3" aria-hidden="true" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" aria-hidden="true" />
                            Activate
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(srv)}
                        className="inline-flex h-8 items-center rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-[11px] font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                      >
                        {isEditing ? 'Done' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(srv.id)}
                        aria-label={`Delete ${srv.name || 'service'}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#DC2626] hover:border-[#DC2626]/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline Service Editor */}
                {isEditing && (
                  <div className="border-t border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`srv-name-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Service Name
                        </label>
                        <input
                          id={`srv-name-${srv.id}`}
                          type="text"
                          value={srv.name}
                          onChange={(e) => handleUpdate(srv.id, { name: e.target.value })}
                          placeholder="e.g. Low Taper Fade"
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`srv-cat-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Category
                        </label>
                        <select
                          id={`srv-cat-${srv.id}`}
                          value={srv.category}
                          onChange={(e) => handleUpdate(srv.id, { category: e.target.value })}
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs text-[#09090B]"
                        >
                          {SERVICE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label
                          htmlFor={`srv-price-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Price (₦)
                        </label>
                        <input
                          id={`srv-price-${srv.id}`}
                          type="number"
                          min="0"
                          step="500"
                          value={priceNgn}
                          onChange={(e) =>
                            handleUpdate(srv.id, {
                              priceKobo: nairaToKobo(Math.max(0, Number(e.target.value) || 0)),
                            })
                          }
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs text-[#09090B] tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`srv-dur-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Min
                        </label>
                        <input
                          id={`srv-dur-${srv.id}`}
                          type="number"
                          min="10"
                          max="480"
                          step="5"
                          value={srv.durationMinutes}
                          onChange={(e) =>
                            handleUpdate(srv.id, {
                              durationMinutes: Math.max(
                                10,
                                Math.min(480, Math.round(Number(e.target.value) || 45))
                              ),
                            })
                          }
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs text-[#09090B] tabular-nums"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`srv-dep-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Deposit %
                        </label>
                        <input
                          id={`srv-dep-${srv.id}`}
                          type="number"
                          min="0"
                          max="100"
                          step="5"
                          value={Math.round(srv.depositBps / 100)}
                          onChange={(e) => {
                            const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            handleUpdate(srv.id, { depositBps: Math.round(pct * 100) });
                          }}
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs text-[#09090B] tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`srv-tags-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Style Tags (comma-separated, max 8)
                        </label>
                        <input
                          id={`srv-tags-${srv.id}`}
                          type="text"
                          value={tagInput}
                          onChange={(e) => {
                            setTagInput(e.target.value);
                            handleUpdate(srv.id, {
                              styleTags: normalizeStyleTags(e.target.value.split(',')),
                            });
                          }}
                          placeholder="e.g. boho-knotless, oval-face"
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`srv-chair-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Default Chair (optional)
                        </label>
                        <select
                          id={`srv-chair-${srv.id}`}
                          value={srv.chairId || ''}
                          onChange={(e) =>
                            handleUpdate(srv.id, { chairId: e.target.value || null })
                          }
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs text-[#09090B]"
                        >
                          <option value="">Any active chair</option>
                          {chairs.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label} {c.stylistName ? `(${c.stylistName})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                      <div>
                        <label
                          htmlFor={`srv-note-${srv.id}`}
                          className="block text-[11px] font-medium text-[#09090B]"
                        >
                          Prep / Aftercare Note
                        </label>
                        <input
                          id={`srv-note-${srv.id}`}
                          type="text"
                          maxLength={160}
                          value={srv.aftercareNote || ''}
                          onChange={(e) =>
                            handleUpdate(srv.id, { aftercareNote: e.target.value })
                          }
                          placeholder="e.g. Wrap with satin bonnet nightly."
                          className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B]"
                        />
                      </div>
                      <label className="inline-flex min-h-[40px] items-center gap-2 text-xs font-medium text-[#09090B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={srv.walkInAllowed}
                          onChange={(e) =>
                            handleUpdate(srv.id, { walkInAllowed: e.target.checked })
                          }
                          className="h-4 w-4 rounded accent-[#09090B]"
                        />
                        <span>Accept walk-ins</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
