import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  ExternalLink,
  List,
  LocateFixed,
  Map as MapIcon,
  Minus,
  Navigation,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import { CityId, MapFilter, ShopLocation, UserLocationContext } from '../types/groomos';
import {
  buildGoogleMapsUrl,
  filterLocations,
  formatNaira,
} from '../utils/groomLogic';
import { formatDurationLabel } from '../utils/formatters';
import { CITY_HUBS, AREA_PRESETS, computeLiveDistanceLabel } from '../utils/locationLogic';
import { CITY_MAP_BOUNDS, projectLatLngToMap } from '../utils/calendarAndReviews';
import { LocationContextBar } from './LocationContextBar';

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
}

const FILTER_OPTIONS: MapFilter[] = [
  'All',
  "Men's Barber",
  "Women's Hair",
  'Open Now',
  'Shortest Wait',
  'Under 2km',
];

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

  const cityLocations = locations.filter((s) => (s.city ?? 'Abuja') === activeCity);
  const districtOptions = ['All', ...Array.from(new Set(cityLocations.map((s) => s.district)))];

  const locationsWithLiveDistance = cityLocations.map((shop) => {
    const { distanceKm } = computeLiveDistanceLabel(shop, userLocation);
    return { ...shop, distanceKm };
  });

  const filteredByRule = filterLocations(locationsWithLiveDistance, activeFilter, styleFilterTag);
  const visibleLocations = filteredByRule.filter((shop) => {
    if (districtFilter !== 'All' && shop.district !== districtFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      shop.name.toLowerCase().includes(q) ||
      shop.district.toLowerCase().includes(q) ||
      shop.featuredService.toLowerCase().includes(q)
    );
  });

  const activeShop =
    visibleLocations.find((s) => s.id === selectedShopId) ??
    visibleLocations[0] ??
    null;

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

  return (
    <section aria-labelledby="map-heading" className="space-y-4">
      {/* Top Title + Multi-City Switcher + Mobile Mode Toggle */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            {activeCity} Live Discovery · {districtOptions.slice(1).join(', ')}
          </p>
          <h1
            id="map-heading"
            className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]"
          >
            Nearby Salons &amp; Barbershops
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Multi-City Quick Switcher */}
          <div
            role="tablist"
            aria-label="Active city"
            className="inline-flex items-center rounded-xl border border-[#E4E4E7] bg-white p-1"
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
                  className={`min-h-[38px] rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#09090B] text-white'
                      : 'text-[#71717A] hover:text-[#09090B]'
                  }`}
                >
                  {hub.city === 'Port Harcourt' ? 'PH' : hub.label}
                </button>
              );
            })}
          </div>

          {/* Mobile [ Map View ] [ List View ] Toggle */}
          <div
            role="group"
            aria-label="Mobile discovery mode"
            className="inline-flex lg:hidden w-fit items-center rounded-xl border border-[#E4E4E7] bg-white p-1"
          >
            <button
              type="button"
              onClick={() => setMobileMode('map')}
              aria-pressed={mobileMode === 'map'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mobileMode === 'map'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#71717A] hover:text-[#09090B]'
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
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#71717A] hover:text-[#09090B]'
              }`}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" />
              List
            </button>
          </div>
        </div>
      </div>

      {/* Compact Location Context Bar */}
      <LocationContextBar
        userLocation={userLocation}
        onChangeLocation={onChangeLocation}
        compact
      />

      {/* Scroll-safe Filter + Live District Chips */}
      <div className="space-y-2">
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:overflow-visible">
          {FILTER_OPTIONS.map((filter) => {
            const active = activeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => onChangeFilter(filter)}
                aria-pressed={active}
                className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#09090B] bg-[#09090B] text-white'
                    : 'border-[#E4E4E7] bg-white text-[#71717A] hover:text-[#09090B]'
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#059669]/35 bg-[#059669]/5 px-3 py-2 text-xs font-medium text-[#059669] hover:bg-[#059669]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <span>Style: {styleFilterTag}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Live District Filters */}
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
                    ? 'bg-[#059669]/10 text-[#059669] border border-[#059669]/30'
                    : 'bg-[#F4F4F5] text-[#52525B] border border-transparent hover:border-[#D4D4D8]'
                }`}
              >
                {district === 'All' ? `All ${activeCity}` : district}
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Layout: 40% List Sidebar Left (5 cols), 60% Interactive Map Right (7 cols) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        {/* Left Sidebar: Searchable Studio List */}
        <div
          className={`lg:col-span-5 flex-col rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden ${
            mobileMode === 'list' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="border-b border-[#E4E4E7] p-3.5">
            <label htmlFor="studio-search" className="sr-only">
              Search {activeCity} salons or districts
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]"
                aria-hidden="true"
              />
              <input
                id="studio-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${activeCity} studios or styles...`}
                className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] py-2 pl-9 pr-3 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="divide-y divide-[#E4E4E7] overflow-y-auto max-h-[540px]">
            {visibleLocations.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-[#09090B]">No matching studios</p>
                <p className="mt-1 text-xs text-[#71717A]">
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
                  className="mt-4 min-h-[44px] rounded-xl border border-[#E4E4E7] px-4 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              visibleLocations.map((shop) => {
                const selected = activeShop?.id === shop.id;
                const waitText = formatDurationLabel(shop.waitLabel);
                return (
                  <div
                    key={shop.id}
                    className={`p-4 transition-colors ${
                      shop.sponsored
                        ? 'bg-[#F4F4F5]/55 border-l-2 border-l-[#A1A1AA]'
                        : selected
                        ? 'bg-[#FAFAFA]'
                        : 'bg-white hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectShop(shop.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            {shop.sponsored && (
                              <span className="font-semibold uppercase tracking-wide text-[11px] text-[#52525B]">
                                Sponsored
                              </span>
                            )}
                            <span className="text-[#71717A]">{shop.district}</span>
                            <span aria-hidden="true" className="text-[#71717A]">·</span>
                            <span className="text-[#71717A]">
                              {shop.category === 'men' ? 'Men' : 'Women'}
                            </span>
                            <span aria-hidden="true" className="text-[#71717A]">·</span>
                            <span className="tabular-nums text-[#71717A]">
                              {shop.distanceKm.toFixed(1)} km
                            </span>
                          </div>
                          <h2 className="mt-1 text-base font-semibold text-[#09090B] truncate">
                            {shop.name}
                          </h2>
                          <p className="mt-0.5 text-xs text-[#71717A]">
                            {shop.featuredService} · From{' '}
                            <span className="font-medium text-[#09090B] tabular-nums">
                              {formatNaira(shop.startingPriceNgn)}
                            </span>
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706] tabular-nums whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {waitText}
                          </span>
                          <div className="mt-1 flex items-center justify-end gap-1 text-xs text-[#71717A] tabular-nums">
                            <Star className="h-3 w-3 fill-[#09090B] text-[#09090B]" aria-hidden="true" />
                            <span>
                              {shop.rating.toFixed(1)} ({shop.reviewCount})
                            </span>
                          </div>
                        </div>
                      </div>
                    </button>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onBookSlot(shop)}
                        className="min-h-[42px] rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                      >
                        Book Studio
                      </button>
                      {onOpenReviews && (
                        <button
                          type="button"
                          onClick={() => onOpenReviews(shop)}
                          className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                          Reviews
                        </button>
                      )}
                      <a
                        href={buildGoogleMapsUrl(shop.lat, shop.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                      >
                        Directions
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Canvas: Interactive Pan/Zoom Projected Vector Map */}
        <div
          className={`lg:col-span-7 flex-col gap-3 ${
            mobileMode === 'map' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div
            data-testid="abuja-vector-map"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="relative h-[340px] sm:h-[420px] lg:h-[600px] w-full overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#F4F4F5] select-none touch-none cursor-grab active:cursor-grabbing"
          >
            {/* Pan/Zoom Inner Layer */}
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
                <g stroke="#E4E4E7" strokeWidth="1">
                  <line x1="0" y1="150" x2="800" y2="150" />
                  <line x1="0" y1="300" x2="800" y2="300" />
                  <line x1="0" y1="450" x2="800" y2="450" />
                  <line x1="200" y1="0" x2="200" y2="600" />
                  <line x1="400" y1="0" x2="400" y2="600" />
                  <line x1="600" y1="0" x2="600" y2="600" />
                </g>
                <g stroke="#E4E4E7" strokeWidth="6" fill="none" strokeLinecap="round">
                  <path d="M 60 120 Q 320 220 460 280 T 760 440" />
                  <path d="M 140 520 Q 360 360 580 140" />
                  <path d="M 240 60 L 390 310 L 540 550" />
                </g>
                <g stroke="#FFFFFF" strokeWidth="3" fill="none" strokeLinecap="round">
                  <path d="M 60 120 Q 320 220 460 280 T 760 440" />
                  <path d="M 140 520 Q 360 360 580 140" />
                  <path d="M 240 60 L 390 310 L 540 550" />
                </g>
                {/* Approximate 2km Radius Ring centered on active user pin */}
                <circle
                  cx={userPin.x * 8}
                  cy={userPin.y * 6}
                  r="90"
                  fill="#059669"
                  fillOpacity="0.06"
                  stroke="#059669"
                  strokeOpacity="0.3"
                  strokeDasharray="6 4"
                  strokeWidth="1.5"
                />
              </svg>

              {/* Clickable District Labels */}
              {cityBounds.districtLabels.map((d) => {
                const pos = projectLatLngToMap(d.lat, d.lng, activeCity);
                const hasMatch = cityLocations.some((s) => s.district === d.name);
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
                        ? 'text-[#059669] underline underline-offset-2'
                        : hasMatch
                        ? 'text-[#52525B]/90 hover:text-[#09090B]'
                        : 'pointer-events-none text-[#A1A1AA]/80'
                    }`}
                  >
                    {d.name}
                  </button>
                );
              })}

              {/* Active User Area Dot */}
              <div
                style={{ left: `${userPin.x}%`, top: `${userPin.y}%` }}
                title={`Your area: ${userLocation.label}`}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-10 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#059669] shadow-md"
              />

              {/* Studio Price & Wait Pins */}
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
                        ? 'z-30 scale-110 border-[#09090B] bg-[#09090B] text-white'
                        : shop.sponsored
                        ? 'z-20 border-dashed border-[#71717A] bg-[#F4F4F5] text-[#09090B] hover:border-[#09090B]'
                        : 'z-20 border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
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

            {/* Map Legend Pill */}
            <div className="pointer-events-none absolute bottom-2.5 left-2.5 lg:bottom-auto lg:top-3 lg:left-3 flex items-center gap-1.5 rounded-lg border border-[#09090B]/15 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#09090B] shadow-sm">
              <Navigation className="h-3 w-3 text-[#059669]" aria-hidden="true" />
              <span>
                {activeCity} · {visibleLocations.length} studios
              </span>
            </div>

            {/* Interactive Zoom & Recenter Controls */}
            <div className="absolute bottom-2.5 right-2.5 lg:bottom-auto lg:top-3 lg:right-3 z-30 flex flex-row lg:flex-col gap-1.5">
              <button
                type="button"
                aria-label="Zoom in map"
                onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.25).toFixed(2))))}
                className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white/95 text-[#09090B] shadow-sm hover:bg-white"
              >
                <Plus className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Zoom out map"
                onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.25).toFixed(2))))}
                className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white/95 text-[#09090B] shadow-sm hover:bg-white"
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
                className="inline-flex h-8 w-8 lg:h-9 lg:w-9 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white/95 text-[#09090B] shadow-sm hover:bg-white"
              >
                <LocateFixed className="h-3.5 w-3.5 lg:h-4 lg:w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Desktop Floating Preview Card inside Map */}
            {activeShop && (
              <div className="hidden lg:block absolute bottom-3 left-3 right-3 z-30 rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-md">
                <div className="flex flex-row items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {activeShop.sponsored && (
                        <>
                          <span className="font-semibold uppercase tracking-wide text-[11px] text-[#52525B]">
                            Sponsored
                          </span>
                          <span aria-hidden="true" className="text-[#71717A]">·</span>
                        </>
                      )}
                      <span className="font-medium text-[#059669]">Open now</span>
                      <span aria-hidden="true" className="text-[#71717A]">·</span>
                      <span className="font-medium text-[#D97706] tabular-nums">
                        {formatDurationLabel(activeShop.waitLabel)}
                      </span>
                      <span aria-hidden="true" className="text-[#71717A]">·</span>
                      <span className="text-[#71717A] tabular-nums">
                        {activeShop.distanceKm.toFixed(1)} km ({activeShop.district})
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-[#09090B] truncate">
                      {activeShop.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#71717A] truncate">
                      {activeShop.address} · Lead: {activeShop.leadStylist} · From{' '}
                      <span className="font-semibold text-[#09090B] tabular-nums">
                        {formatNaira(activeShop.startingPriceNgn)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenReviews && (
                      <button
                        type="button"
                        onClick={() => onOpenReviews(activeShop)}
                        className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                      >
                        <Star className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="tabular-nums">{activeShop.rating.toFixed(1)}</span>
                      </button>
                    )}
                    <a
                      href={buildGoogleMapsUrl(activeShop.lat, activeShop.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                    >
                      Directions
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onBookSlot(activeShop)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#09090B] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                    >
                      Book Studio
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Preview Card cleanly below map */}
          {activeShop && (
            <div className="lg:hidden rounded-2xl border border-[#E4E4E7] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {activeShop.sponsored && (
                  <>
                    <span className="font-semibold uppercase tracking-wide text-[11px] text-[#52525B]">
                      Sponsored
                    </span>
                    <span aria-hidden="true" className="text-[#71717A]">·</span>
                  </>
                )}
                <span className="font-medium text-[#059669]">Open now</span>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="font-medium text-[#D97706] tabular-nums">
                  {formatDurationLabel(activeShop.waitLabel)}
                </span>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="text-[#71717A] tabular-nums">
                  {activeShop.distanceKm.toFixed(1)} km ({activeShop.district})
                </span>
              </div>
              <h3 className="mt-1 text-base font-semibold text-[#09090B]">
                {activeShop.name}
              </h3>
              <p className="mt-0.5 text-xs text-[#71717A]">
                {activeShop.featuredService} · From{' '}
                <span className="font-semibold text-[#09090B] tabular-nums">
                  {formatNaira(activeShop.startingPriceNgn)}
                </span>
              </p>
              <div className="mt-3 flex items-center gap-2">
                {onOpenReviews && (
                  <button
                    type="button"
                    onClick={() => onOpenReviews(activeShop)}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                  >
                    <Star className="h-3.5 w-3.5 fill-[#09090B]" aria-hidden="true" />
                    <span className="tabular-nums">{activeShop.rating.toFixed(1)}</span>
                  </button>
                )}
                <a
                  href={buildGoogleMapsUrl(activeShop.lat, activeShop.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                >
                  Directions
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => onBookSlot(activeShop)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                >
                  Book Studio
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
