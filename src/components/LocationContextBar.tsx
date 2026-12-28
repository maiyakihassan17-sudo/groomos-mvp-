import React, { useState } from 'react';
import { Check, ChevronDown, ChevronUp, LocateFixed, MapPin } from 'lucide-react';
import { CityId, UserLocationContext } from '../types/groomos';
import {
  AREA_PRESETS,
  CITY_HUBS,
  resolveNearestDistrict,
  resolveUserAreaByText,
} from '../utils/locationLogic';

interface LocationContextBarProps {
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  compact?: boolean;
}

export const LocationContextBar: React.FC<LocationContextBarProps> = ({
  userLocation,
  onChangeLocation,
  compact = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [areaInput, setAreaInput] = useState('');
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const activeCity: CityId = userLocation.city ?? 'Abuja';
  const cityPresets = AREA_PRESETS.filter((p) => p.city === activeCity);

  const handleSelectCity = (city: CityId) => {
    const hub = CITY_HUBS.find((h) => h.city === city) ?? CITY_HUBS[0];
    const preset = AREA_PRESETS.find((p) => p.id === hub.defaultAreaId) ?? AREA_PRESETS[0];
    setStatusNote(null);
    onChangeLocation({
      label: preset.label,
      source: 'area',
      lat: preset.lat,
      lng: preset.lng,
      city: preset.city,
      district: preset.district,
    });
  };

  const handleRequestGps = () => {
    setStatusNote(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatusNote(`GPS unavailable in this view — showing ${userLocation.label}.`);
      return;
    }

    setIsLocating(true);
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const nearest = resolveNearestDistrict(
            pos.coords.latitude,
            pos.coords.longitude
          );
          onChangeLocation({
            label: `${nearest.shortLabel}, ${nearest.city}`,
            source: 'gps',
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            city: nearest.city,
            district: nearest.district,
          });
          setIsLocating(false);
          setIsEditing(false);
          setStatusNote(null);
        },
        (err) => {
          setIsLocating(false);
          // Calm fallback without harsh warnings or forcing the picker open in sandboxed iframes
          if (err && err.code === 1) {
            setStatusNote(`Showing ${userLocation.label} — GPS is off in this browser.`);
          } else {
            setStatusNote(`Showing ${userLocation.label} — GPS signal unavailable right now.`);
          }
        },
        { enableHighAccuracy: false, timeout: 7000, maximumAge: 300000 }
      );
    } catch {
      setIsLocating(false);
      setStatusNote(`Showing ${userLocation.label} — GPS is unavailable in this preview.`);
    }
  };

  const handleApplyTextArea = (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = resolveUserAreaByText(areaInput);
    if (!resolved) {
      setStatusNote('Try a district like Maitama, Wuse II, Lekki Phase 1, or Old GRA.');
      return;
    }
    setStatusNote(null);
    onChangeLocation(resolved);
    setAreaInput('');
    setIsEditing(false);
  };

  return (
    <div
      className={`rounded-2xl border border-[#DDD6CA] bg-white ${
        compact ? 'px-3 py-2' : 'px-4 py-2.5'
      } space-y-2`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        {/* Compact progressive-disclosure location chip */}
        <button
          type="button"
          onClick={() => setIsEditing((v) => !v)}
          aria-expanded={isEditing}
          aria-label={`Showing ${userLocation.label}. ${isEditing ? 'Close' : 'Edit'} location picker`}
          className="inline-flex min-h-[36px] min-w-0 items-center gap-1 rounded-xl px-1.5 py-1 text-left text-xs hover:bg-[#EAE5DC]/70 transition-colors duration-200"
        >
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]" aria-hidden="true" />
          <span className="truncate font-semibold text-[#181512]">
            {userLocation.source === 'gps' ? `${userLocation.label} (GPS)` : userLocation.label}
          </span>
          <span aria-hidden="true" className="text-[#DDD6CA] shrink-0">
            ·
          </span>
          <span className="inline-flex items-center gap-0.5 font-medium text-[#9A5B2A] shrink-0 whitespace-nowrap">
            {isEditing ? 'Done' : 'Edit'}
            {isEditing ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </span>
        </button>

        {/* Single calm explicit-tap GPS trigger */}
        <button
          type="button"
          disabled={isLocating}
          onClick={handleRequestGps}
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-2.5 py-1 text-[11px] font-semibold text-[#181512] hover:border-[#9A5B2A] disabled:opacity-50 whitespace-nowrap transition-colors duration-200"
        >
          <LocateFixed className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]" aria-hidden="true" />
          <span>{isLocating ? 'Locating…' : 'Use GPS'}</span>
        </button>
      </div>

      {/* Calm neutral status line (never blocks studio results) */}
      {statusNote && !isEditing && (
        <p
          role="status"
          className="px-2 text-[11px] leading-snug text-[#5C554E]"
        >
          {statusNote}
        </p>
      )}

      {/* Collapsed-by-default city/district/address picker */}
      {isEditing && (
        <div className="space-y-2.5 border-t border-[#EAE5DC] pt-2.5">
          <div
            role="tablist"
            aria-label="Select city"
            className="flex flex-wrap items-center gap-1.5"
          >
            {CITY_HUBS.map((hub) => {
              const selected = activeCity === hub.city;
              return (
                <button
                  key={hub.city}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectCity(hub.city)}
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    selected
                      ? 'bg-[#181512] text-[#F5F2EC]'
                      : 'border border-[#DDD6CA] bg-[#F5F2EC] text-[#5C554E] hover:border-[#9A5B2A]'
                  }`}
                >
                  {hub.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleApplyTextArea} className="flex items-center gap-2">
            <label htmlFor="manual-area-input" className="sr-only">
              Enter your neighborhood or district
            </label>
            <input
              id="manual-area-input"
              type="text"
              value={areaInput}
              onChange={(e) => {
                setAreaInput(e.target.value);
                if (statusNote) setStatusNote(null);
              }}
              placeholder="Maitama, Lekki, Old GRA..."
              className="min-w-0 flex-1 min-h-[40px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-1.5 text-xs text-[#181512] placeholder:text-[#5C554E]/70 focus:border-[#9A5B2A] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#9A5B2A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#824B22] shrink-0 transition-colors"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </button>
          </form>

          {statusNote && (
            <p role="status" className="text-[11px] text-[#5C554E]">
              {statusNote}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {cityPresets.map((preset) => {
              const active =
                userLocation.district === preset.district && userLocation.source !== 'gps';
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setStatusNote(null);
                    onChangeLocation({
                      label: preset.label,
                      source: 'area',
                      lat: preset.lat,
                      lng: preset.lng,
                      city: preset.city,
                      district: preset.district,
                    });
                    setIsEditing(false);
                  }}
                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors duration-200 ${
                    active
                      ? 'border-[#181512] bg-[#181512] text-[#F5F2EC]'
                      : 'border-[#DDD6CA] bg-[#F5F2EC] text-[#5C554E] hover:border-[#9A5B2A]'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
