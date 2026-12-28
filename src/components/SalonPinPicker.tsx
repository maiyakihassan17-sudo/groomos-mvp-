import React, { useEffect, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  MapMouseEvent,
  useMap,
} from '@vis.gl/react-google-maps';
import { Compass, LocateFixed, MapPin, Search, ShieldCheck } from 'lucide-react';
import { CityId, ShopLocation } from '../types/groomos';
import { ABUJA_DISTRICTS, DISTRICT_COORDS } from '../utils/validationSchemas';
import { AREA_PRESETS, resolveNearestDistrict } from '../utils/locationLogic';
import { CITY_MAP_BOUNDS, projectLatLngToMap } from '../utils/calendarAndReviews';
import { formatGeoPointWkt, validateCoordinates } from '../utils/mapDiscovery';
import { MapsProviderBoundary } from './MapsProviderBoundary';

interface SalonPinPickerProps {
  lat: number;
  lng: number;
  city: string;
  district: ShopLocation['district'];
  addressLandmark: string;
  quotaExceeded?: boolean;
  onChangePin: (next: {
    lat: number;
    lng: number;
    geoPointWkt: string;
    district?: ShopLocation['district'];
  }) => void;
  onChangeLandmark: (landmark: string) => void;
}

const PinCameraSync: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const check = validateCoordinates(lat, lng);
    if (!check.valid) return;
    map.panTo({ lat, lng });
  }, [map, lat, lng]);
  return null;
};

export const SalonPinPicker: React.FC<SalonPinPickerProps> = ({
  lat,
  lng,
  city,
  district,
  addressLandmark,
  quotaExceeded = false,
  onChangePin,
  onChangeLandmark,
}) => {
  const [searchText, setSearchText] = useState('');
  const [gpsConsentGiven, setGpsConsentGiven] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const activeCity: CityId =
    city === 'Lagos' || city === 'Port Harcourt' ? city : 'Abuja';
  const cityBounds = CITY_MAP_BOUNDS[activeCity] ?? CITY_MAP_BOUNDS.Abuja;

  const commitCoords = (
    nextLat: number,
    nextLng: number,
    overrideDistrict?: ShopLocation['district']
  ) => {
    const roundedLat = Math.round(nextLat * 100000) / 100000;
    const roundedLng = Math.round(nextLng * 100000) / 100000;
    const check = validateCoordinates(roundedLat, roundedLng);
    if (!check.valid) {
      setGpsStatus(check.error ?? 'Invalid coordinates.');
      return;
    }
    const nearest = resolveNearestDistrict(roundedLat, roundedLng);
    const resolvedDistrict =
      overrideDistrict ??
      (ABUJA_DISTRICTS.includes(nearest.district as (typeof ABUJA_DISTRICTS)[number])
        ? nearest.district
        : district);
    onChangePin({
      lat: roundedLat,
      lng: roundedLng,
      geoPointWkt: formatGeoPointWkt(roundedLat, roundedLng),
      district: resolvedDistrict,
    });
  };

  const handleSearchJump = () => {
    const q = searchText.trim().toLowerCase();
    if (!q) return;
    const match = AREA_PRESETS.find(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.shortLabel.toLowerCase().includes(q) ||
        (p.district ? p.district.toLowerCase().includes(q) : false)
    );
    if (match) {
      const nextDist = ABUJA_DISTRICTS.includes(match.district as (typeof ABUJA_DISTRICTS)[number])
        ? match.district
        : district;
      commitCoords(match.lat, match.lng, nextDist);
      setGpsStatus(`Moved pin to ${match.label}. Drag pin for exact doorstep.`);
    } else {
      setGpsStatus('No preset match — drag the pin directly on the map or pick a district.');
    }
  };

  const handleRequestGps = () => {
    if (!gpsConsentGiven) {
      setGpsStatus('Enable location consent below before reading your current GPS pin.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('GPS is unavailable on this browser. Drag the pin or pick a district.');
      return;
    }
    setGpsBusy(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        commitCoords(pos.coords.latitude, pos.coords.longitude);
        setGpsStatus('Studio pin updated from your device GPS.');
      },
      () => {
        setGpsBusy(false);
        setGpsStatus('Location permission denied. Drag the pin manually instead.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleFallbackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const nextLng = cityBounds.minLng + xRatio * (cityBounds.maxLng - cityBounds.minLng);
    const nextLat = cityBounds.maxLat - yRatio * (cityBounds.maxLat - cityBounds.minLat);
    commitCoords(nextLat, nextLng);
  };

  const pinPos = projectLatLngToMap(lat, lng, activeCity);
  const wktPreview = formatGeoPointWkt(lat, lng);

  const fallbackPicker = (
    <div
      data-testid="salon-pin-picker-fallback"
      onClick={handleFallbackClick}
      role="application"
      aria-label="Interactive studio pin map grid — tap anywhere to move your studio pin"
      className="relative h-[220px] sm:h-[240px] w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#F8F8FA] cursor-crosshair select-none"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 600 260"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <rect width="600" height="260" fill="#F8F8FA" />
        <g stroke="#E4E4E7" strokeWidth="1">
          <line x1="0" y1="65" x2="600" y2="65" />
          <line x1="0" y1="130" x2="600" y2="130" />
          <line x1="0" y1="195" x2="600" y2="195" />
          <line x1="150" y1="0" x2="150" y2="260" />
          <line x1="300" y1="0" x2="300" y2="260" />
          <line x1="450" y1="0" x2="450" y2="260" />
        </g>
        <g stroke="#FFFFFF" strokeWidth="4" fill="none">
          <path d="M 40 60 Q 250 110 380 140 T 580 210" />
          <path d="M 90 230 Q 280 140 470 50" />
        </g>
      </svg>

      {cityBounds.districtLabels.map((d) => {
        const p = projectLatLngToMap(d.lat, d.lng, activeCity);
        return (
          <span
            key={d.name}
            style={{ left: `${p.x}%`, top: `${p.y}%` }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-6 text-[10px] font-semibold text-[#71717A]"
          >
            {d.name}
          </span>
        );
      })}

      <div
        style={{ left: `${pinPos.x}%`, top: `${pinPos.y}%` }}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-full flex flex-col items-center"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#09090B] text-white shadow-md ring-2 ring-white">
          <MapPin className="h-4 w-4 text-[#059669]" aria-hidden="true" />
        </div>
        <span className="h-1.5 w-1.5 rounded-full bg-[#09090B]/40 mt-0.5" />
      </div>

      <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg border border-[#E4E4E7] bg-white/95 px-2 py-1 text-[10px] font-medium text-[#52525B]">
        Tap anywhere to move studio pin
      </div>
    </div>
  );

  return (
    <div className="space-y-3 rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Compass className="h-4 w-4 text-[#059669]" aria-hidden="true" />
          <p className="text-xs font-semibold text-[#09090B]">
            Pin Your Exact Studio Entrance
          </p>
        </div>
        <span className="text-[11px] font-medium text-[#71717A] tabular-nums">
          Draft until reviewed
        </span>
      </div>

      {/* District / Search jump */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearchJump();
              }
            }}
            placeholder="Jump to area (e.g. Maitama, Utako, Wuse II)"
            aria-label="Search neighborhood to jump pin"
            className="w-full min-h-[40px] rounded-xl border border-[#E4E4E7] bg-white pl-8 pr-3 text-xs text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleSearchJump}
          className="min-h-[40px] rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
        >
          Jump Pin
        </button>
      </div>

      {/* Quick District Chips */}
      <div className="flex flex-wrap gap-1.5" aria-label="Quick district jump">
        {ABUJA_DISTRICTS.map((d) => {
          const active = district === d;
          return (
            <button
              key={d}
              type="button"
              onClick={() => {
                const coords = DISTRICT_COORDS[d];
                if (coords) {
                  commitCoords(coords.lat, coords.lng, d);
                  setGpsStatus(`Centered on ${d}. Drag pin to fine-tune entrance.`);
                }
              }}
              className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#09090B]'
              }`}
            >
              {d}
            </button>
          );
        })}
      </div>

      {/* Interactive Google Map with draggable AdvancedMarker (or safe fallback) */}
      <MapsProviderBoundary quotaExceeded={quotaExceeded} fallback={fallbackPicker}>
        <div
          data-testid="salon-pin-picker-map"
          className="relative h-[220px] sm:h-[240px] w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#F4F4F5]"
        >
          <GoogleMap
            mapId="DEMO_MAP_ID"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            defaultCenter={{ lat, lng }}
            defaultZoom={14}
            gestureHandling="greedy"
            disableDefaultUI={false}
            streetViewControl={false}
            mapTypeControl={false}
            fullscreenControl={false}
            className="h-full w-full"
            onClick={(ev: MapMouseEvent) => {
              const latLng = ev.detail.latLng;
              if (latLng) commitCoords(latLng.lat, latLng.lng);
            }}
          >
            <PinCameraSync lat={lat} lng={lng} />
            <AdvancedMarker
              position={{ lat, lng }}
              draggable
              title="Drag to your exact studio entrance"
              onDragEnd={(ev) => {
                const nextLat = ev.latLng?.lat();
                const nextLng = ev.latLng?.lng();
                if (typeof nextLat === 'number' && typeof nextLng === 'number') {
                  commitCoords(nextLat, nextLng);
                }
              }}
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#09090B] text-white shadow-lg ring-2 ring-white">
                <MapPin className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
              </div>
            </AdvancedMarker>
          </GoogleMap>
        </div>
      </MapsProviderBoundary>

      {/* Consent-Gated GPS Button + PostGIS Readout */}
      <div className="space-y-2">
        <label className="flex items-start gap-2 text-[11px] text-[#52525B] cursor-pointer">
          <input
            type="checkbox"
            checked={gpsConsentGiven}
            onChange={(e) => setGpsConsentGiven(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-[#D4D4D8] accent-[#059669]"
          />
          <span className="leading-snug">
            I consent to reading my current device GPS once to place this studio pin.
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!gpsConsentGiven || gpsBusy}
            onClick={handleRequestGps}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#059669]/35 bg-[#059669]/10 px-3 text-xs font-semibold text-[#047857] hover:bg-[#059669]/15 disabled:opacity-50 whitespace-nowrap"
          >
            <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            {gpsBusy ? 'Locating…' : 'Use my current location'}
          </button>

          <span
            className="inline-flex items-center gap-1 text-[11px] text-[#52525B] tabular-nums"
            title="PostGIS geo_point WKT"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
            {wktPreview}
          </span>
        </div>

        {gpsStatus && (
          <p role="status" className="text-[11px] font-medium text-[#52525B]">
            {gpsStatus}
          </p>
        )}
      </div>

      {/* Landmark Input */}
      <div>
        <label
          htmlFor="salon-landmark-quick"
          className="block text-[11px] font-semibold text-[#09090B]"
        >
          Nearby Landmark (helps customers find your door)
        </label>
        <input
          id="salon-landmark-quick"
          type="text"
          value={addressLandmark}
          onChange={(e) => onChangeLandmark(e.target.value)}
          placeholder="e.g. Beside Banex Plaza, opposite EcoBank"
          className="mt-1 w-full min-h-[40px] rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none"
        />
      </div>
    </div>
  );
};
