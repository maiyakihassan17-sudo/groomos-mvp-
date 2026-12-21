import React, { useState } from 'react';
import {
  Clock,
  ExternalLink,
  List,
  Map as MapIcon,
  Navigation,
  Search,
  Star,
  X,
} from 'lucide-react';
import { MapFilter, ShopLocation } from '../types/groomos';
import {
  buildGoogleMapsUrl,
  filterLocations,
  formatNaira,
} from '../utils/groomLogic';

interface NearbyMapViewProps {
  locations: ShopLocation[];
  selectedShopId: string;
  onSelectShop: (shopId: string) => void;
  activeFilter: MapFilter;
  onChangeFilter: (filter: MapFilter) => void;
  styleFilterTag: string | null;
  onClearStyleFilter: () => void;
  onBookSlot: (shop: ShopLocation) => void;
}

const FILTER_OPTIONS: MapFilter[] = [
  'All',
  "Men's Barber",
  "Women's Hair",
  'Open Now',
  'Shortest Wait',
  'Under 2km',
];

const ABUJA_DISTRICT_LABELS = [
  { name: 'Gwarinpa', x: 18, y: 14 },
  { name: 'Maitama', x: 75, y: 18 },
  { name: 'Wuse II', x: 52, y: 38 },
  { name: 'Utako', x: 30, y: 51 },
  { name: 'Garki', x: 66, y: 86 },
];

export const NearbyMapView: React.FC<NearbyMapViewProps> = ({
  locations,
  selectedShopId,
  onSelectShop,
  activeFilter,
  onChangeFilter,
  styleFilterTag,
  onClearStyleFilter,
  onBookSlot,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMode, setMobileMode] = useState<'map' | 'list'>('map');

  const filteredByRule = filterLocations(locations, activeFilter, styleFilterTag);
  const visibleLocations = filteredByRule.filter((shop) => {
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

  return (
    <section aria-labelledby="map-heading" className="space-y-5">
      {/* Top Title + Mobile View Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            Abuja Live Discovery · Wuse II, Maitama, Utako, Gwarinpa &amp; Garki
          </p>
          <h1
            id="map-heading"
            className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]"
          >
            Nearby Salons &amp; Barbershops
          </h1>
        </div>

        {/* Mobile [ Map View ] [ List View ] Toggle */}
        <div
          role="group"
          aria-label="Mobile discovery mode"
          className="inline-flex lg:hidden w-fit items-center rounded-lg border border-[#E4E4E7] bg-white p-1"
        >
          <button
            type="button"
            onClick={() => setMobileMode('map')}
            aria-pressed={mobileMode === 'map'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mobileMode === 'map'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Map View
          </button>
          <button
            type="button"
            onClick={() => setMobileMode('list')}
            aria-pressed={mobileMode === 'list'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              mobileMode === 'list'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            List View
          </button>
        </div>
      </div>

      {/* Filter Pills + Active Style Tag Banner */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((filter) => {
            const active = activeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => onChangeFilter(filter)}
                aria-pressed={active}
                className={`min-h-[40px] rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#059669]/40 bg-[#059669]/5 px-3 py-2 text-xs font-medium text-[#059669] hover:bg-[#059669]/10 transition-colors whitespace-nowrap"
            >
              <span>Style: {styleFilterTag}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Split Layout: 40% List Sidebar Left (5 cols), 60% Interactive Abuja Map Right (7 cols) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left Sidebar: Searchable Studio List */}
        <div
          className={`lg:col-span-5 flex-col rounded-xl border border-[#E4E4E7] bg-white overflow-hidden ${
            mobileMode === 'list' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="border-b border-[#E4E4E7] p-3.5">
            <label htmlFor="studio-search" className="sr-only">
              Search Abuja salons or districts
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
                placeholder="Search Wuse II, Maitama, Skin Fade, Knotless..."
                className="w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] py-2.5 pl-9 pr-3 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-white focus:outline-none"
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
                    onChangeFilter('All');
                    onClearStyleFilter();
                  }}
                  className="mt-4 rounded-lg border border-[#E4E4E7] px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              visibleLocations.map((shop) => {
                const selected = activeShop?.id === shop.id;
                return (
                  <div
                    key={shop.id}
                    className={`p-4 transition-colors ${
                      selected ? 'bg-[#FAFAFA]' : 'bg-white hover:bg-[#FAFAFA]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectShop(shop.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {shop.sponsored && (
                              <>
                                <span className="font-semibold text-[#2563EB]">
                                  Sponsored
                                </span>
                                <span aria-hidden="true" className="text-[#71717A]">
                                  ·
                                </span>
                              </>
                            )}
                            <span className="text-[#71717A]">{shop.district}</span>
                            <span aria-hidden="true" className="text-[#71717A]">
                              ·
                            </span>
                            <span className="text-[#71717A]">
                              {shop.category === 'men' ? 'Men' : 'Women'}
                            </span>
                            <span aria-hidden="true" className="text-[#71717A]">
                              ·
                            </span>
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
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D97706] tabular-nums">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {shop.waitLabel}
                          </span>
                          <div className="mt-1 flex items-center justify-end gap-1 text-xs text-[#71717A] tabular-nums">
                            <Star className="h-3 w-3 fill-[#09090B] text-[#09090B]" aria-hidden="true" />
                            <span>{shop.rating.toFixed(1)}</span>
                          </div>
                        </div>
                      </div>
                    </button>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onBookSlot(shop)}
                        className="min-h-[38px] rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                      >
                        Book &amp; Lock Slot
                      </button>
                      <a
                        href={buildGoogleMapsUrl(shop.lat, shop.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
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

        {/* Right Canvas: Interactive Abuja Vector Grid Map */}
        <div
          className={`lg:col-span-7 flex-col gap-3 ${
            mobileMode === 'map' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div
            data-testid="abuja-vector-map"
            className="relative h-[340px] sm:h-[420px] lg:h-[600px] w-full overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#F4F4F5]"
          >
            {/* Styled Utilitarian Vector Map Grid of Abuja */}
            <svg
              aria-hidden="true"
              viewBox="0 0 800 600"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
            >
              <rect width="800" height="600" fill="#F8F8FA" />
              {/* Subtle District Grid Lines */}
              <g stroke="#E4E4E7" strokeWidth="1">
                <line x1="0" y1="150" x2="800" y2="150" />
                <line x1="0" y1="300" x2="800" y2="300" />
                <line x1="0" y1="450" x2="800" y2="450" />
                <line x1="200" y1="0" x2="200" y2="600" />
                <line x1="400" y1="0" x2="400" y2="600" />
                <line x1="600" y1="0" x2="600" y2="600" />
              </g>
              {/* Major Abuja Arterials: Shehu Shagari Way, Ahmadu Bello Way, Aminu Kano */}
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
              {/* Subtle Park / Greenbelt Polygon (Millennium Park / Maitama Edge) */}
              <polygon
                points="520,240 660,210 700,320 560,340"
                fill="#059669"
                fillOpacity="0.06"
                stroke="#059669"
                strokeOpacity="0.18"
                strokeWidth="1"
              />
            </svg>

            {/* Abuja District Labels */}
            {ABUJA_DISTRICT_LABELS.map((d) => (
              <div
                key={d.name}
                style={{ left: `${d.x}%`, top: `${d.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-[11px] font-semibold tracking-wide text-[#71717A]/80"
              >
                {d.name}
              </div>
            ))}

            {/* User Location Indicator */}
            <div
              className="pointer-events-none absolute top-3 left-3 flex items-center gap-1.5 rounded-md border border-[#09090B]/15 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-[#09090B] shadow-sm"
            >
              <Navigation className="h-3 w-3 text-[#059669]" aria-hidden="true" />
              <span>Abuja Central · Live Wait Times</span>
            </div>

            {/* Clickable Price / Wait-Time Pin Markers */}
            {visibleLocations.map((shop) => {
              const selected = activeShop?.id === shop.id;
              return (
                <button
                  key={shop.id}
                  type="button"
                  onClick={() => onSelectShop(shop.id)}
                  style={{ left: `${shop.mapX}%`, top: `${shop.mapY}%` }}
                  aria-label={`${shop.name} in ${shop.district}, ${shop.waitLabel}, from ${formatNaira(shop.startingPriceNgn)}`}
                  aria-pressed={selected}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 min-h-[38px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold tabular-nums shadow-sm transition-transform whitespace-nowrap ${
                    selected
                      ? 'z-20 scale-105 border-[#09090B] bg-[#09090B] text-white'
                      : shop.sponsored
                      ? 'z-10 border-[#2563EB] bg-white text-[#2563EB] hover:bg-[#2563EB] hover:text-white'
                      : 'z-10 border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
                  }`}
                >
                  <span>{formatNaira(shop.startingPriceNgn)}</span>
                  <span className="mx-1 opacity-50">·</span>
                  <span className={selected ? 'text-white/90' : 'text-[#D97706]'}>
                    {shop.waitLabel}
                  </span>
                </button>
              );
            })}

            {/* Desktop Floating Preview Card inside Map */}
            {activeShop && (
              <div className="hidden lg:block absolute bottom-3 left-3 right-3 z-30 rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-md">
                <div className="flex flex-row items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {activeShop.sponsored && (
                        <>
                          <span className="font-semibold text-[#2563EB]">
                            Sponsored Top Pin
                          </span>
                          <span aria-hidden="true" className="text-[#71717A]">
                            ·
                          </span>
                        </>
                      )}
                      <span className="font-medium text-[#059669]">Open now</span>
                      <span aria-hidden="true" className="text-[#71717A]">
                        ·
                      </span>
                      <span className="font-medium text-[#D97706] tabular-nums">
                        {activeShop.waitLabel}
                      </span>
                      <span aria-hidden="true" className="text-[#71717A]">
                        ·
                      </span>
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
                    <a
                      href={buildGoogleMapsUrl(activeShop.lat, activeShop.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                    >
                      Get Directions
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onBookSlot(activeShop)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#09090B] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                    >
                      Book &amp; Lock Slot
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Preview Card cleanly below map (no pin overlap or bottom-bar clipping) */}
          {activeShop && (
            <div className="lg:hidden rounded-xl border border-[#E4E4E7] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {activeShop.sponsored && (
                  <>
                    <span className="font-semibold text-[#2563EB]">Sponsored</span>
                    <span aria-hidden="true" className="text-[#71717A]">·</span>
                  </>
                )}
                <span className="font-medium text-[#059669]">Open now</span>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="font-medium text-[#D97706] tabular-nums">
                  {activeShop.waitLabel}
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
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a
                  href={buildGoogleMapsUrl(activeShop.lat, activeShop.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                >
                  Get Directions
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => onBookSlot(activeShop)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                >
                  Book &amp; Lock Slot
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
