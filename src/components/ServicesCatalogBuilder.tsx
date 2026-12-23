import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CatalogServiceItem, HairContext, SalonChair } from '../types/groomos';
import {
  NIGERIAN_SERVICE_PRESETS,
  computeDepositKobo,
  koboToNaira,
  nairaToKobo,
  normalizeStyleTags,
} from '../utils/validationSchemas';
import { formatNaira } from '../utils/groomLogic';
import { formatDurationMinutes } from '../utils/formatters';

interface ServicesCatalogBuilderProps {
  services: CatalogServiceItem[];
  chairs: SalonChair[];
  studioCategory: HairContext;
  onChange: (next: CatalogServiceItem[]) => void;
  validationError?: string;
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
  onChange,
  validationError,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [presetAudience, setPresetAudience] = useState<'women' | 'men'>(
    studioCategory === 'men' ? 'men' : 'women'
  );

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

      {/* Header + Add Service CTA */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-[#71717A] tabular-nums">
          {services.length} total · {activeCount} active
        </p>
        <button
          type="button"
          onClick={handleAddBlank}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Service
        </button>
      </div>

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
