import React, { useState } from 'react';
import { AlertCircle, Check, LocateFixed, MapPin, ShieldCheck, X } from 'lucide-react';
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
  const [showGpsConsent, setShowGpsConsent] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [areaInput, setAreaInput] = useState('');
  const [locationError, setLocationError] = useState<string | null>(null);

  const activeCity: CityId = userLocation.city ?? 'Abuja';
  const cityPresets = AREA_PRESETS.filter((p) => p.city === activeCity);

  const handleSelectCity = (city: CityId) => {
    const hub = CITY_HUBS.find((h) => h.city === city) ?? CITY_HUBS[0];
    const preset = AREA_PRESETS.find((p) => p.id === hub.defaultAreaId) ?? AREA_PRESETS[0];
    setLocationError(null);
    onChangeLocation({
      label: preset.label,
      source: 'area',
      lat: preset.lat,
      lng: preset.lng,
      city: preset.city,
      district: preset.district,
    });
  };

  const handleConfirmGps = () => {
    setShowGpsConsent(false);
    setLocationError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('Live location is unavailable on this device. Pick or type your area below.');
      setIsEditing(true);
      return;
    }

    setIsLocating(true);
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
      },
      (err) => {
        setIsLocating(false);
        const denied = err.code === 1;
        setLocationError(
          denied
            ? 'Location permission is turned off. Pick your city or type your area below.'
            : 'Could not read GPS signal right now. Choose your area manually below.'
        );
        setIsEditing(true);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
  };

  const handleApplyTextArea = (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = resolveUserAreaByText(areaInput);
    if (!resolved) {
      setLocationError('Enter a neighborhood such as Wuse II, Lekki Phase 1, or GRA Phase 2.');
      return;
    }
    setLocationError(null);
    onChangeLocation(resolved);
    setAreaInput('');
    setIsEditing(false);
  };

  return (
    <div
      className={`rounded-2xl border border-[#E4E4E7] bg-white ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
      } space-y-2.5`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#09090B]">
              {userLocation.source === 'gps' ? 'Live GPS · ' : ''}
              {userLocation.label}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isLocating}
            onClick={() => {
              setLocationError(null);
              setShowGpsConsent((v) => !v);
            }}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-[11px] font-medium text-[#09090B] hover:border-[#09090B] disabled:opacity-50 whitespace-nowrap"
          >
            <LocateFixed className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isLocating ? 'Locating…' : 'Use GPS'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowGpsConsent(false);
              setIsEditing((v) => !v);
            }}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] whitespace-nowrap"
          >
            {isEditing ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Done</span>
              </>
            ) : (
              <span>Change City</span>
            )}
          </button>
        </div>
      </div>

      {/* Explicit Consent Gate before browser Geolocation prompt */}
      {showGpsConsent && (
        <div
          role="dialog"
          aria-label="Live location consent"
          className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3 space-y-2"
        >
          <div className="flex items-start gap-2 text-xs">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669] mt-0.5" aria-hidden="true" />
            <p className="text-[#52525B] leading-relaxed">
              Use your approximate device location once to sort nearby studios by distance.
              Coordinates stay on your device.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmGps}
              className="min-h-[40px] flex-1 rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
            >
              Allow &amp; Rank Nearby
            </button>
            <button
              type="button"
              onClick={() => setShowGpsConsent(false)}
              className="min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#71717A]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {locationError && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-[#D97706]/35 bg-[#D97706]/5 px-3 py-2 text-xs text-[#92400E]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{locationError}</span>
        </div>
      )}

      {isEditing && (
        <div className="space-y-2.5 border-t border-[#F4F4F5] pt-2.5">
          {/* Multi-City Switcher */}
          <div role="tablist" aria-label="Select city" className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {CITY_HUBS.map((hub) => {
              const selected = activeCity === hub.city;
              return (
                <button
                  key={hub.city}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectCity(hub.city)}
                  className={`min-h-[34px] rounded-lg px-3 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    selected
                      ? 'bg-[#09090B] text-white'
                      : 'border border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:border-[#09090B]'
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
                if (locationError) setLocationError(null);
              }}
              placeholder="e.g. Maitama, Lekki Phase 1, Old GRA..."
              className="min-w-0 flex-1 min-h-[40px] rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] shrink-0"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </button>
          </form>

          <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5">
            {cityPresets.map((preset) => {
              const active =
                userLocation.district === preset.district && userLocation.source !== 'gps';
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setLocationError(null);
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
                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-[#09090B] bg-[#09090B] text-white'
                      : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] hover:border-[#09090B]'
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
