import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Clock,
  ExternalLink,
  List,
  LocateFixed,
  Map as MapIcon,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  CityId,
  GroomingLane,
  MapFilter,
  ShopLocation,
  UserLocationContext,
} from '../types/groomos';
import { filterLocations, formatNaira } from '../utils/groomLogic';
import { formatDurationLabel } from '../utils/formatters';
import { AREA_PRESETS, CITY_HUBS } from '../utils/locationLogic';
import { CITY_MAP_BOUNDS, projectLatLngToMap } from '../utils/calendarAndReviews';
import {
  buildDirectionsUrl,
  buildTelUrl,
  buildWhatsAppContactUrl,
  getLatestReviewSnippet,
  rankNearbySalons,
} from '../utils/mapDiscovery';
import { INITIAL_STUDIO_REVIEWS } from '../data/seedData';
import { LocationContextBar } from './LocationContextBar';
import { GroomingLaneToggle } from './GroomingLaneToggle';
import { MapsProviderBoundary } from './MapsProviderBoundary';

interface NearbyMapViewProps {
  locations: ShopLocation[];
  selectedShopId: string;
  onSelectShop: (shopId: string) => void;
  activeFilter: MapFilter;
  onChangeFilter: (filter: MapFilter) => void;
  styleFilterTag: string | null;
  onClearStyleFilter: () => void;
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  onBookSlot: (shop: ShopLocation) => void;
  onOpenReviews?: (shop: ShopLocation) => void;
  groomingLane?: GroomingLane;
  onChangeGroomingLane?: (lane: GroomingLane) => void;
  googleMapsQuotaExceeded?: boolean;
}

const FILTER_OPTIONS: MapFilter[] = [
  'All',
  "Men's Barber",
  "Women's Hair",
  'Open Now',
  'Shortest Wait',
  'Under 2km',
];

const MapCameraSync: React.FC<{ centerLat: number; centerLng: number; zoomLevel: number }> = ({
  centerLat,
  centerLng,
  zoomLevel,
}) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: centerLat, lng: centerLng });
    map.setZoom(zoomLevel);
  }, [map, centerLat, centerLng, zoomLevel]);
  return null;
};

export const NearbyMapView: React.FC<NearbyMapViewProps> = ({
  locations,
  selectedShopId,
  onSelectShop,
  activeFilter,
  onChangeFilter,
  styleFilterTag,
  onClearStyleFilter,
  userLocation,
  onChangeLocation,
  onBookSlot,
  onOpenReviews,
  groomingLane = 'unisex',
  onChangeGroomingLane,
  googleMapsQuotaExceeded = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMode, setMobileMode] = useState<'map' | 'list'>('map');
  const [districtFilter, setDistrictFilter] = useState<string>('All');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  const activeCity: CityId = userLocation.city ?? 'Abuja';
  const cityBounds = CITY_MAP_BOUNDS[activeCity] ?? CITY_MAP_BOUNDS.Abuja;

  useEffect(() => {
    setDistrictFilter('All');
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [activeCity]);

  const rankedEntries = useMemo(
    () =>
      rankNearbySalons(locations, userLocation, {
        styleTag: styleFilterTag,
        groomingLane,
        enforceCityBoundary: true,
      }),
    [locations, userLocation, styleFilterTag, groomingLane]
  );

  const rankedById = useMemo(() => {
    const lookup: Record<string, (typeof rankedEntries)[number]> = {};
    for (const entry of rankedEntries) {
      lookup[entry.shop.id] = entry;
    }
    return lookup;
  }, [rankedEntries]);

  const rankedShops = useMemo(() => rankedEntries.map((r) => r.shop), [rankedEntries]);

  const districtOptions = useMemo(
    () => ['All', ...Array.from(new Set(rankedShops.map((s) => s.district)))],
    [rankedShops]
  );

  // Preserve composite rank order unless user explicitly picks Shortest Wait
  const filteredByRule = useMemo(() => {
    const base = filterLocations(rankedShops, activeFilter, styleFilterTag);
    if (activeFilter === 'Shortest Wait') return base;
    return [...base].sort(
      (a, b) => (rankedById[b.id]?.rankScore ?? 0) - (rankedById[a.id]?.rankScore ?? 0)
    );
  }, [rankedShops, activeFilter, styleFilterTag, rankedById]);

  const visibleLocations = useMemo(
    () =>
      filteredByRule.filter((shop) => {
        if (districtFilter !== 'All' && shop.district !== districtFilter) return false;
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return (
          shop.name.toLowerCase().includes(q) ||
          shop.district.toLowerCase().includes(q) ||
          shop.featuredService.toLowerCase().includes(q)
        );
      }),
    [filteredByRule, districtFilter, searchQuery]
  );

  const activeShop =
    visibleLocations.find((s) => s.id === selectedShopId) ?? visibleLocations[0] ?? null;

  const activeRanked = activeShop ? rankedById[activeShop.id] : null;
  const activeReviewSnippet = activeShop
    ? activeShop.latestReviewSnippet ?? getLatestReviewSnippet(INITIAL_STUDIO_REVIEWS, activeShop.id)
    : undefined;

  const userPin = projectLatLngToMap(userLocation.lat, userLocation.lng, activeCity);

  const handleSwitchCity = (city: CityId) => {
    const hub = CITY_HUBS.find((h) => h.city === city) ?? CITY_HUBS[0];
    const preset = AREA_PRESETS.find((p) => p.id === hub.defaultAreaId) ?? AREA_PRESETS[0];
    onChangeLocation({
      label: preset.label,
      source: 'area',
      lat: preset.lat,
      lng: preset.lng,
      city: preset.city,
      district: preset.district,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button,a')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const limit = Math.max(40, (zoom - 1) * 140 + 36);
    setPan({
      x: Math.max(-limit, Math.min(limit, dragRef.current.origX + dx)),
      y: Math.max(-limit, Math.min(limit, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const getDirectionsHref = (shop: ShopLocation) =>
    buildDirectionsUrl({
      lat: shop.lat,
      lng: shop.lng,
      originLat: userLocation.source === 'gps' ? userLocation.lat : undefined,
      originLng: userLocation.source === 'gps' ? userLocation.lng : undefined,
      mode: 'driving',
    });

  const getWhatsAppHref = (shop: ShopLocation) =>
    buildWhatsAppContactUrl(
      shop.whatsappE164,
      `Hi ${shop.name}, I saw you on GroomOS and would like to book ${shop.featuredService}.`
    );

  const mapCameraLat = activeShop ? activeShop.lat : cityBounds.centerLat;
  const mapCameraLng = activeShop ? activeShop.lng : cityBounds.centerLng;
  const googleZoom = activeShop ? 14 : 12;

  const fallbackVectorMap = (
    <div
      data-testid="abuja-vector-map"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className="relative h-[340px] sm:h-[420px] lg:h-[600px] w-full overflow-hidden rounded-2xl border border-[#DDD6CA] bg-[#EAE5DC] select-none touch-none cursor-grab active:cursor-grabbing"
    >
      <div
        className="absolute inset-0 transition-transform duration-150 ease-out"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: 'center center',
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 800 600"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          <rect width="800" height="600" fill="#F8F8FA" />
          <g stroke="#DDD6CA" strokeWidth="1">
            <line x1="0" y1="150" x2="800" y2="150" />
            <line x1="0" y1="300" x2="800" y2="300" />
            <line x1="0" y1="450" x2="800" y2="450" />
            <line x1="200" y1="0" x2="200" y2="600" />
            <line x1="400" y1="0" x2="400" y2="600" />
            <line x1="600" y1="0" x2="600" y2="600" />
          </g>
          <g stroke="#DDD6CA" strokeWidth="6" fill="none" strokeLinecap="round">
            <path d="M 60 120 Q 320 220 460 280 T 760 440" />
            <path d="M 140 520 Q 360 360 580 140" />
            <path d="M 240 60 L 390 310 L 540 550" />
          </g>
          <g stroke="#FFFFFF" strokeWidth="3" fill="none" strokeLinecap="round">
            <path d="M 60 120 Q 320 220 460 280 T 760 440" />
            <path d="M 140 520 Q 360 360 580 140" />
            <path d="M 240 60 L 390 310 L 540 550" />
          </g>
          <circle
            cx={userPin.x * 8}
            cy={userPin.y * 6}
            r="90"
            fill="#1F6F50"
            fillOpacity="0.06"
            stroke="#1F6F50"
            strokeOpacity="0.3"
            strokeDasharray="6 4"
            strokeWidth="1.5"
          />
        </svg>

        {cityBounds.districtLabels.map((d) => {
          const pos = projectLatLngToMap(d.lat, d.lng, activeCity);
          const hasMatch = rankedShops.some((s) => s.district === d.name);
          const isFiltered = districtFilter === d.name;
          return (
            <button
              key={d.name}
              type="button"
              onClick={() =>
                hasMatch ? setDistrictFilter(isFiltered ? 'All' : d.name) : undefined
              }
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-7 whitespace-nowrap text-[10px] sm:text-[11px] font-semibold tracking-wide transition-colors drop-shadow-[0_1px_1px_rgba(255,255,255,0.9)] ${
                isFiltered
                  ? 'text-[#1F6F50] underline underline-offset-2'
                  : hasMatch
                  ? 'text-[#5C554E]/90 hover:text-[#181512]'
                  : 'pointer-events-none text-[#A1A1AA]/80'
              }`}
            >
              {d.name}
            </button>
          );
        })}

        <div
          style={{ left: `${userPin.x}%`, top: `${userPin.y}%` }}
          title={`Your area: ${userLocation.label}`}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#1F6F50] shadow-md"
        />

        {visibleLocations.map((shop) => {
          const selected = activeShop?.id === shop.id;
          const waitText = formatDurationLabel(shop.waitLabel);
          const coords = projectLatLngToMap(shop.lat, shop.lng, activeCity);
          return (
            <button
              key={shop.id}
              type="button"
              onClick={() => onSelectShop(shop.id)}
              style={{ left: `${coords.x}%`, top: `${coords.y}%` }}
              aria-label={`${shop.name} in ${shop.district}, ${waitText}, from ${formatNaira(shop.startingPriceNgn)}`}
              aria-pressed={selected}
              className={`absolute -translate-x-1/2 -translate-y-1/2 min-h-[34px] rounded-lg border px-2 py-1 text-[11px] sm:text-xs font-semibold tabular-nums shadow-sm transition-transform whitespace-nowrap ${
                selected
                  ? 'z-30 scale-110 border-[#181512] bg-[#181512] text-white'
                  : shop.sponsored
                  ? 'z-20 border-dashed border-[#5C554E] bg-[#EAE5DC] text-[#181512] hover:border-[#181512]'
                  : 'z-20 border-[#DDD6CA] bg-white text-[#181512] hover:border-[#181512]'
              }`}
            >
              <span>{formatNaira(shop.startingPriceNgn)}</span>
              <span className="mx-1 opacity-50 hidden sm:inline">·</span>
              <span className={`hidden sm:inline ${selected ? 'text-white/90' : 'text-[#D97706]'}`}>
                {waitText}
              </span>
            </button>
          );
        })}
      </div>

      <div className="pointer-events-none absolute bottom-2.5 left-2.5 lg:bottom-auto lg:top-3 lg:left-3 flex items-center gap-1.5 rounded-lg border border-[#181512]/15 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#181512] shadow-sm tabular-nums">
        <Navigation className="h-3 w-3 text-[#1F6F50]" aria-hidden="true" />
        <span>
          {activeCity} · {visibleLocations.length} {visibleLocations.length === 1 ? 'studio' : 'studios'}
        </span>
      </div>

      <div className="absolute bottom-2.5 right-2.5 lg:bottom-auto lg:top-3 lg:right-3 z-30 flex flex-row lg:flex-col gap-1.5">
        <button
          type="button"
          aria-label="Zoom in map"
          onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))}
          className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#DDD6CA] bg-white/95 text-[#181512] shadow-sm hover:bg-white"
        >
          <Plus className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zoom out map"
          onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.25).toFixed(2))))}
          className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#DDD6CA] bg-white/95 text-[#181512] shadow-sm hover:bg-white"
        >
          <Minus className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Recenter map"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#DDD6CA] bg-white/95 text-[#181512] shadow-sm hover:bg-white"
        >
          <LocateFixed className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );

  return (
    <section aria-labelledby="map-heading" className="space-y-3 sm:space-y-4">
      {/* Top Title + Multi-City Switcher + Mobile Mode Toggle */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#5C554E]">
            {activeCity} Discovery · Distance, drive time, style match &amp; rating
          </p>
          <h1
            id="map-heading"
            className="mt-0.5 text-xl sm:text-3xl font-bold text-[#181512]"
          >
            Nearby Salons &amp; Barbershops
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Active city"
            className="inline-flex max-w-full items-center overflow-x-auto rounded-xl border border-[#DDD6CA] bg-white p-1"
          >
            {CITY_HUBS.map((hub) => {
              const active = activeCity === hub.city;
              return (
                <button
                  key={hub.city}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSwitchCity(hub.city)}
                  className={`min-h-[36px] rounded-lg px-2.5 sm:px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#181512] text-white'
                      : 'text-[#5C554E] hover:text-[#181512]'
                  }`}
                >
                  {hub.label}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Mobile discovery mode"
            className="inline-flex lg:hidden w-fit items-center rounded-xl border border-[#DDD6CA] bg-white p-1"
          >
            <button
              type="button"
              onClick={() => setMobileMode('map')}
              aria-pressed={mobileMode === 'map'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mobileMode === 'map'
                  ? 'bg-[#181512] text-white'
                  : 'text-[#5C554E] hover:text-[#181512]'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Map
            </button>
            <button
              type="button"
              onClick={() => setMobileMode('list')}
              aria-pressed={mobileMode === 'list'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mobileMode === 'list'
                  ? 'bg-[#181512] text-white'
                  : 'text-[#5C554E] hover:text-[#181512]'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              List
            </button>
          </div>
        </div>
      </div>

      {/* Compact Location Context Bar (consent-gated GPS + manual neighborhood fallback) */}
      <LocationContextBar
        userLocation={userLocation}
        onChangeLocation={onChangeLocation}
        compact
      />

      {/* Scroll-safe Grooming Lane + Filter + Live District Chips */}
      <div className="space-y-2">
        {onChangeGroomingLane && (
          <div className="flex items-center justify-between gap-2">
            <GroomingLaneToggle
              value={groomingLane}
              onChange={onChangeGroomingLane}
              ariaLabel="Map grooming lane"
              size="compact"
              className="flex-1 sm:flex-none"
            />
            <span className="hidden sm:inline text-[11px] font-medium text-[#5C554E] whitespace-nowrap tabular-nums">
              {visibleLocations.length} {activeCity} {visibleLocations.length === 1 ? 'studio' : 'studios'}
            </span>
          </div>
        )}
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:overflow-visible">
          {FILTER_OPTIONS.filter((f) => {
            if (groomingLane === 'masculine' && f === "Women's Hair") return false;
            if (groomingLane === 'feminine' && f === "Men's Barber") return false;
            return true;
          }).map((filter) => {
            const active = activeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => onChangeFilter(filter)}
                aria-pressed={active}
                className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#181512] bg-[#181512] text-white'
                    : 'border-[#DDD6CA] bg-white text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                {filter}
              </button>
            );
          })}

          {styleFilterTag && (
            <button
              type="button"
              onClick={onClearStyleFilter}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1F6F50]/35 bg-[#1F6F50]/5 px-3 py-2 text-xs font-medium text-[#1F6F50] hover:bg-[#1F6F50]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Style: {styleFilterTag}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          aria-label={`${activeCity} district filters`}
          className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-0.5 -mx-4 px-4 sm:mx-0 sm:px-0 sm:overflow-visible"
        >
          {districtOptions.map((district) => {
            const active = districtFilter === district;
            return (
              <button
                key={district}
                type="button"
                onClick={() => setDistrictFilter(district)}
                aria-pressed={active}
                className={`min-h-[32px] rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1F6F50]/10 text-[#1F6F50] border border-[#1F6F50]/30'
                    : 'bg-[#EAE5DC] text-[#5C554E] border border-transparent hover:border-[#DDD6CA]'
                }`}
              >
                {district === 'All' ? `All ${activeCity}` : district}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Layout: Ranked Studio List (5 cols) + Interactive Google Map (7 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* Left Sidebar */}
        <div
          className={`lg:col-span-5 flex-col rounded-2xl border border-[#DDD6CA] bg-white overflow-hidden ${
            mobileMode === 'list' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="border-b border-[#DDD6CA] p-3.5">
            <label htmlFor="studio-search" className="sr-only">
              Search {activeCity} salons or districts
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C554E]"
                aria-hidden="true"
              />
              <input
                id="studio-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${activeCity} studios or styles...`}
                className="w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] py-2 pl-9 pr-3 text-sm text-[#181512] placeholder:text-[#5C554E] focus:border-[#181512] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="divide-y divide-[#DDD6CA] overflow-y-auto max-h-[580px]">
            {visibleLocations.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-[#181512]">No matching studios</p>
                <p className="mt-1 text-xs text-[#5C554E]">
                  Try clearing your search or switching district filters.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDistrictFilter('All');
                    onChangeFilter('All');
                    onClearStyleFilter();
                  }}
                  className="mt-4 min-h-[44px] rounded-xl border border-[#DDD6CA] px-4 py-2 text-xs font-medium text-[#181512] hover:bg-[#F5F2EC]"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              visibleLocations.map((shop) => {
                const selected = activeShop?.id === shop.id;
                const ranked = rankedById[shop.id];
                const waitText = formatDurationLabel(shop.waitLabel);
                const telHref = buildTelUrl(shop.phoneE164);
                const waHref = getWhatsAppHref(shop);
                const snippet =
                  shop.latestReviewSnippet ??
                  getLatestReviewSnippet(INITIAL_STUDIO_REVIEWS, shop.id);

                return (
                  <div
                    key={shop.id}
                    className={`p-4 transition-colors ${
                      shop.sponsored
                        ? 'bg-[#EAE5DC]/55 border-l-2 border-l-[#A1A1AA]'
                        : selected
                        ? 'bg-[#F5F2EC]'
                        : 'bg-white hover:bg-[#F5F2EC]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectShop(shop.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]">
                            {shop.sponsored && (
                              <span className="font-semibold uppercase tracking-wide text-[#5C554E]">
                                Sponsored
                              </span>
                            )}
                            {ranked?.styleTagMatched && (
                              <span className="font-semibold text-[#1F6F50]">
                                Style match
                              </span>
                            )}
                            <span className="text-[#5C554E]">{shop.district}</span>
                            <span aria-hidden="true" className="text-[#5C554E]">·</span>
                            <span className="tabular-nums text-[#5C554E]">
                              {shop.distanceKm.toFixed(1)} km
                            </span>
                            {ranked && (
                              <>
                                <span aria-hidden="true" className="text-[#5C554E]">·</span>
                                <span className="tabular-nums text-[#5C554E]">
                                  ~{ranked.travelMin} min drive
                                </span>
                              </>
                            )}
                          </div>
                          <h2 className="mt-1 text-base font-semibold text-[#181512] truncate">
                            {shop.name}
                          </h2>
                          <p className="mt-0.5 text-xs text-[#5C554E]">
                            {shop.featuredService} · From{' '}
                            <span className="font-medium text-[#181512] tabular-nums">
                              {formatNaira(shop.startingPriceNgn)}
                            </span>
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706] tabular-nums whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {waitText}
                          </span>
                          <div className="mt-1 flex items-center justify-end gap-1 text-xs text-[#5C554E] tabular-nums">
                            <Star className="h-3 w-3 fill-[#181512] text-[#181512]" aria-hidden="true" />
                            <span className="font-semibold text-[#181512]">
                              {shop.rating.toFixed(1)}
                            </span>
                            <span className="text-[#5C554E]">({shop.reviewCount})</span>
                          </div>
                        </div>
                      </div>

                      {snippet && (
                        <p className="mt-2 rounded-lg bg-[#F5F2EC] border border-[#DDD6CA] px-2.5 py-1.5 text-[11px] leading-snug text-[#5C554E] line-clamp-2">
                          <span className="font-semibold text-[#181512]">
                            “{snippet.comment}”
                          </span>{' '}
                          <span className="text-[#5C554E]">— {snippet.authorName}</span>
                        </p>
                      )}
                    </button>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onBookSlot(shop)}
                        className="min-h-[40px] rounded-xl bg-[#181512] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                      >
                        Book Here
                      </button>
                      <a
                        href={getDirectionsHref(shop)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-2 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] transition-colors whitespace-nowrap"
                      >
                        Directions
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      {telHref && (
                        <a
                          href={telHref}
                          aria-label={`Call ${shop.name}`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-2 text-xs font-medium text-[#5C554E] hover:bg-[#EAE5DC] transition-colors whitespace-nowrap"
                        >
                          <Phone className="h-3 w-3" aria-hidden="true" />
                          Call
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`WhatsApp ${shop.name}`}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#1F6F50]/30 bg-[#1F6F50]/5 px-2.5 py-2 text-xs font-medium text-[#047857] hover:bg-[#1F6F50]/10 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="h-3 w-3" aria-hidden="true" />
                          WhatsApp
                        </a>
                      )}
                      {onOpenReviews && (
                        <button
                          type="button"
                          onClick={() => onOpenReviews(shop)}
                          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-2 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] transition-colors whitespace-nowrap"
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                          Reviews
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Canvas: Live Google Map with AdvancedMarkers (graceful fallback if unavailable) */}
        <div
          className={`lg:col-span-7 flex-col gap-3 ${
            mobileMode === 'map' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="relative">
            <MapsProviderBoundary
              quotaExceeded={googleMapsQuotaExceeded}
              fallback={fallbackVectorMap}
            >
              <div
                data-testid="google-live-map"
                className="relative h-[340px] sm:h-[420px] lg:h-[600px] w-full overflow-hidden rounded-2xl border border-[#DDD6CA] bg-[#EAE5DC]"
              >
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  defaultCenter={{ lat: cityBounds.centerLat, lng: cityBounds.centerLng }}
                  defaultZoom={12}
                  gestureHandling="greedy"
                  streetViewControl={false}
                  mapTypeControl={false}
                  fullscreenControl={false}
                  className="h-full w-full"
                >
                  <MapCameraSync
                    centerLat={mapCameraLat}
                    centerLng={mapCameraLng}
                    zoomLevel={googleZoom}
                  />

                  {/* User position pin */}
                  <AdvancedMarker
                    position={{ lat: userLocation.lat, lng: userLocation.lng }}
                    title={`Your area: ${userLocation.label}`}
                  >
                    <div className="h-4 w-4 rounded-full border-2 border-white bg-[#1F6F50] shadow-md ring-4 ring-[#1F6F50]/20" />
                  </AdvancedMarker>

                  {/* Studio price/rating pins */}
                  {visibleLocations.map((shop) => {
                    const selected = activeShop?.id === shop.id;
                    return (
                      <AdvancedMarker
                        key={shop.id}
                        position={{ lat: shop.lat, lng: shop.lng }}
                        title={`${shop.name} — ${formatNaira(shop.startingPriceNgn)}`}
                        onClick={() => onSelectShop(shop.id)}
                      >
                        <div
                          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold tabular-nums shadow-md whitespace-nowrap transition-transform ${
                            selected
                              ? 'scale-110 border-[#181512] bg-[#181512] text-white'
                              : shop.sponsored
                              ? 'border-dashed border-[#5C554E] bg-[#EAE5DC] text-[#181512]'
                              : 'border-[#DDD6CA] bg-white text-[#181512]'
                          }`}
                        >
                          {formatNaira(shop.startingPriceNgn)}
                        </div>
                      </AdvancedMarker>
                    );
                  })}
                </GoogleMap>

                <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5 rounded-lg border border-[#181512]/15 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#181512] shadow-sm tabular-nums">
                  <Navigation className="h-3 w-3 text-[#1F6F50]" aria-hidden="true" />
                  <span>
                    {activeCity} · {visibleLocations.length} {visibleLocations.length === 1 ? 'studio' : 'studios'}
                  </span>
                </div>
              </div>
            </MapsProviderBoundary>

            {/* Desktop Floating Preview Card */}
            {activeShop && (
              <div className="hidden lg:block absolute bottom-3 left-3 right-3 z-30 rounded-xl border border-[#DDD6CA] bg-white p-4 shadow-md">
                <div className="flex flex-row items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {activeShop.sponsored && (
                        <>
                          <span className="font-semibold uppercase tracking-wide text-[11px] text-[#5C554E]">
                            Sponsored
                          </span>
                          <span aria-hidden="true" className="text-[#5C554E]">·</span>
                        </>
                      )}
                      <span className="font-medium text-[#1F6F50]">Open now</span>
                      <span aria-hidden="true" className="text-[#5C554E]">·</span>
                      <span className="font-medium text-[#D97706] tabular-nums">
                        {formatDurationLabel(activeShop.waitLabel)}
                      </span>
                      <span aria-hidden="true" className="text-[#5C554E]">·</span>
                      <span className="text-[#5C554E] tabular-nums">
                        {activeShop.distanceKm.toFixed(1)} km
                        {activeRanked ? ` (~${activeRanked.travelMin} min)` : ''}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-[#181512] truncate">
                      {activeShop.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#5C554E] truncate">
                      {activeShop.address} · From{' '}
                      <span className="font-semibold text-[#181512] tabular-nums">
                        {formatNaira(activeShop.startingPriceNgn)}
                      </span>
                    </p>
                    {activeReviewSnippet && (
                      <p className="mt-1.5 text-[11px] text-[#5C554E] truncate">
                        “{activeReviewSnippet.comment}” — {activeReviewSnippet.authorName}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                    {onOpenReviews && (
                      <button
                        type="button"
                        onClick={() => onOpenReviews(activeShop)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-2 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] whitespace-nowrap"
                      >
                        <Star className="h-3.5 w-3.5 fill-[#181512]" aria-hidden="true" />
                        <span className="tabular-nums">{activeShop.rating.toFixed(1)}</span>
                        <span className="text-[#5C554E] tabular-nums">
                          ({activeShop.reviewCount})
                        </span>
                      </button>
                    )}
                    {buildTelUrl(activeShop.phoneE164) && (
                      <a
                        href={buildTelUrl(activeShop.phoneE164)!}
                        aria-label={`Call ${activeShop.name}`}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-2 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] whitespace-nowrap"
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        Call
                      </a>
                    )}
                    {getWhatsAppHref(activeShop) && (
                      <a
                        href={getWhatsAppHref(activeShop)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#1F6F50]/30 bg-[#1F6F50]/5 px-2.5 py-2 text-xs font-medium text-[#047857] hover:bg-[#1F6F50]/10 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        WhatsApp
                      </a>
                    )}
                    <a
                      href={getDirectionsHref(activeShop)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] whitespace-nowrap"
                    >
                      Directions
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onBookSlot(activeShop)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#181512] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                    >
                      Book Here
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Preview Card cleanly below map */}
          {activeShop && (
            <div className="lg:hidden rounded-2xl border border-[#DDD6CA] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {activeShop.sponsored && (
                  <>
                    <span className="font-semibold uppercase tracking-wide text-[11px] text-[#5C554E]">
                      Sponsored
                    </span>
                    <span aria-hidden="true" className="text-[#5C554E]">·</span>
                  </>
                )}
                <span className="font-medium text-[#1F6F50]">Open now</span>
                <span aria-hidden="true" className="text-[#5C554E]">·</span>
                <span className="font-medium text-[#D97706] tabular-nums">
                  {formatDurationLabel(activeShop.waitLabel)}
                </span>
                <span aria-hidden="true" className="text-[#5C554E]">·</span>
                <span className="text-[#5C554E] tabular-nums">
                  {activeShop.distanceKm.toFixed(1)} km
                  {activeRanked ? ` · ~${activeRanked.travelMin} min` : ''}
                </span>
              </div>
              <div className="mt-1 flex items-start justify-between gap-2">
                <h3 className="text-base font-semibold text-[#181512] min-w-0 truncate">
                  {activeShop.name}
                </h3>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#181512] tabular-nums shrink-0">
                  <Star className="h-3.5 w-3.5 fill-[#181512]" aria-hidden="true" />
                  {activeShop.rating.toFixed(1)}
                  <span className="font-normal text-[#5C554E]">({activeShop.reviewCount})</span>
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#5C554E]">
                {activeShop.featuredService} · From{' '}
                <span className="font-semibold text-[#181512] tabular-nums">
                  {formatNaira(activeShop.startingPriceNgn)}
                </span>
              </p>

              {activeReviewSnippet && (
                <p className="mt-2 rounded-lg bg-[#F5F2EC] border border-[#DDD6CA] px-2.5 py-1.5 text-[11px] leading-snug text-[#5C554E]">
                  “{activeReviewSnippet.comment}” —{' '}
                  <span className="font-medium text-[#181512]">
                    {activeReviewSnippet.authorName}
                  </span>
                </p>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onBookSlot(activeShop)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#181512] px-3 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                >
                  Book Here
                </button>
                <a
                  href={getDirectionsHref(activeShop)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] whitespace-nowrap"
                >
                  Directions
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {buildTelUrl(activeShop.phoneE164) && (
                  <a
                    href={buildTelUrl(activeShop.phoneE164)!}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 text-xs font-medium text-[#5C554E] hover:bg-[#EAE5DC] whitespace-nowrap"
                  >
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    Call
                  </a>
                )}
                {getWhatsAppHref(activeShop) && (
                  <a
                    href={getWhatsAppHref(activeShop)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl border border-[#1F6F50]/30 bg-[#1F6F50]/5 px-2.5 text-xs font-medium text-[#047857] hover:bg-[#1F6F50]/10 whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    WhatsApp
                  </a>
                )}
                {onOpenReviews && (
                  <button
                    type="button"
                    onClick={() => onOpenReviews(activeShop)}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-xl border border-[#DDD6CA] bg-white px-2.5 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] whitespace-nowrap"
                  >
                    <Star className="h-3.5 w-3.5" aria-hidden="true" />
                    Reviews
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
