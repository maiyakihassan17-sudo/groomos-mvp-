import React from 'react';
import {
  ArrowRight,
  Camera,
  Clock,
  MessageCircle,
  ShoppingBag,
  Star,
} from 'lucide-react';
import {
  AdCampaign,
  FaceShape,
  Gender,
  GroomingLane,
  ShopCategory,
  ShopLocation,
  UserLocationContext,
} from '../types/groomos';
import { formatNaira, matchSponsoredAdForScan } from '../utils/groomLogic';
import { formatDurationLabel } from '../utils/formatters';
import {
  filterLocationsForUserCity,
  resolveActiveCityName,
} from '../utils/locationLogic';
import {
  buildVerifiedLookExamples,
  buildWhatsAppBookingQuoteUrl,
} from '../utils/shareAndRetention';
import { LocationContextBar } from './LocationContextBar';

interface VerifiedLooksHomeProps {
  gender: Gender;
  groomingLane?: GroomingLane;
  faceShape: FaceShape;
  locations: ShopLocation[];
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  campaigns: AdCampaign[];
  onBookStyleHere: (shopId: string, serviceId: string, styleName: string) => void;
  onShopStyleNeeds: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onOpenReverseMatch: () => void;
  onOpenFaceShapeGuide: () => void;
  onSponsoredClick: (campaignId: string, category: Exclude<ShopCategory, 'All'>) => void;
}

function inferShopCategory(styleName: string, gender: Gender): Exclude<ShopCategory, 'All'> {
  const lower = styleName.toLowerCase();
  if (lower.includes('wig') || lower.includes('lace') || lower.includes('bob')) {
    return 'Human Hair Wigs';
  }
  if (lower.includes('knotless') || lower.includes('braid') || lower.includes('boho')) {
    return 'Braids & Attachments';
  }
  if (gender === 'men' || lower.includes('fade') || lower.includes('taper') || lower.includes('beard')) {
    return "Men's Fade & Beard Gear";
  }
  return 'Edge & Hair Care';
}

export const VerifiedLooksHome: React.FC<VerifiedLooksHomeProps> = ({
  gender,
  groomingLane,
  faceShape,
  locations,
  userLocation,
  onChangeLocation,
  campaigns,
  onBookStyleHere,
  onShopStyleNeeds,
  onOpenReverseMatch,
  onOpenFaceShapeGuide,
  onSponsoredClick,
}) => {
  const activeCity = resolveActiveCityName(userLocation);
  const localStudios = filterLocationsForUserCity(locations, userLocation);
  const activeLane: GroomingLane = groomingLane ?? (gender === 'women' ? 'feminine' : 'masculine');
  const verifiedLooks = buildVerifiedLookExamples(activeLane, locations, userLocation);
  const sponsoredAd = matchSponsoredAdForScan(campaigns, gender, faceShape);

  return (
    <div className="space-y-5">
      {/* Location Context Bar right above the fold */}
      <LocationContextBar
        userLocation={userLocation}
        onChangeLocation={onChangeLocation}
        compact
      />

      {/* Compact Screenshot-to-Book wedge */}
      <button
        type="button"
        onClick={onOpenReverseMatch}
        className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#DDD6CA] bg-white px-4 py-3.5 text-left hover:border-[#181512] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#181512] text-white">
            <Camera className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#181512] leading-snug">
              Have a TikTok or IG look?
            </p>
            <p className="text-xs text-[#5C554E] leading-snug">
              All-in {activeCity} price &amp; studio match
            </p>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 shrink-0 text-[#5C554E]" aria-hidden="true" />
      </button>

      {/* Main Verified Looks Grid (Single Source of Truth) */}
      <div className="space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#181512]">
              Verified studios in {activeCity}
            </h2>
            <p className="text-xs text-[#5C554E]">
              All-in {activeCity} estimates within 25 km — zero surprise fees
            </p>
          </div>
          <span className="text-xs font-medium text-[#5C554E] tabular-nums shrink-0 whitespace-nowrap">
            {verifiedLooks.length} {verifiedLooks.length === 1 ? 'look' : 'looks'}
          </span>
        </div>

        {verifiedLooks.length === 0 ? (
          <div className="rounded-2xl border border-[#DDD6CA] bg-white p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[#181512]">
              No verified{' '}
              {activeLane === 'feminine'
                ? "feminine"
                : activeLane === 'masculine'
                ? "masculine"
                : 'unisex'}{' '}
              studios within 25 km of {userLocation.label} yet
            </p>
            <p className="text-xs text-[#5C554E] max-w-md mx-auto">
              Switch city above to browse verified partners in Abuja, Lagos, or Port Harcourt, or
              match a hairstyle screenshot for an instant cost estimate.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={onOpenReverseMatch}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#181512] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
              >
                <span>Screenshot-to-Book</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {verifiedLooks.map((look) => {
              const kitCategory = inferShopCategory(look.styleName, gender);
              const quoteUrl = buildWhatsAppBookingQuoteUrl({
                studioName: look.studioName,
                city: look.city,
                district: look.district,
                serviceName: look.styleName,
                basePriceNgn: look.priceNgn,
                allInPriceNgn: look.allInPriceNgn,
                depositNgn: look.depositNgn,
                includesLabel: look.includesLabel,
                waitLabel: look.waitLabel,
              });

              return (
                <article
                  key={look.id}
                  className="rounded-2xl border border-[#DDD6CA] bg-white overflow-hidden flex flex-col justify-between min-w-0"
                >
                  <div>
                    <div className="relative aspect-[16/10] bg-[#EAE5DC] overflow-hidden">
                      <img
                        src={look.image}
                        alt={`${look.styleName} at ${look.studioName} in ${look.district}, ${look.city}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#181512]/80 px-2.5 py-1.5 text-[11px] text-white backdrop-blur-sm">
                        <span className="truncate font-medium">
                          {look.district} · {look.city}
                        </span>
                        <span className="tabular-nums shrink-0 whitespace-nowrap text-white/90">
                          {look.distanceKm.toFixed(1)} km · {look.travelMin} min
                        </span>
                      </div>
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C554E]">
                          <span className="truncate font-medium text-[#5C554E]">
                            {look.studioName}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums shrink-0 whitespace-nowrap text-[#181512] font-medium">
                            <Star className="h-3 w-3 fill-[#181512] text-[#181512]" aria-hidden="true" />
                            {look.rating.toFixed(1)}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-[#181512] leading-snug">
                          {look.styleName}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5C554E] tabular-nums">
                          <span className="inline-flex items-center gap-1 text-[#1F6F50] font-medium">
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            {formatDurationLabel(look.waitLabel)}
                          </span>
                          <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                          <span>{formatDurationLabel(look.durationLabel)}</span>
                        </div>
                      </div>

                      {/* Transparent All-In Pricing Breakdown */}
                      <div className="rounded-xl border border-[#EAE5DC] bg-[#F5F2EC] px-3 py-2.5 space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#5C554E]">
                            Est. all-in total
                          </span>
                          <span className="text-sm font-bold text-[#181512] tabular-nums whitespace-nowrap">
                            {formatNaira(look.allInPriceNgn)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5C554E] leading-snug tabular-nums">
                          Base {formatNaira(look.priceNgn)}
                          {look.extensionsNgn > 0
                            ? ` + ${look.packsRequired} packs (${formatNaira(look.extensionsNgn)})`
                            : ''}
                          {look.washPrepNgn > 0
                            ? ` + prep ${formatNaira(look.washPrepNgn)}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Single Primary CTA + WhatsApp Quote + Supply Kit */}
                  <div className="px-4 pb-4 pt-2 border-t border-[#EAE5DC] space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        onBookStyleHere(look.shopId, look.serviceId, look.styleName)
                      }
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#181512] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#27272A] transition-colors tabular-nums"
                    >
                      <span>Book · Lock chair {formatNaira(look.depositNgn)}</span>
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={quoteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]" aria-hidden="true" />
                        <span>WhatsApp Quote</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => onShopStyleNeeds(kitCategory, look.styleName)}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#5C554E] hover:border-[#181512] hover:text-[#181512] transition-colors whitespace-nowrap"
                      >
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Supply Kit</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Subtle Secondary Link to Optional Face-Shape Guide */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DDD6CA] bg-white px-4 py-3.5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#181512]">
            Not sure what suits your face?
          </p>
          <p className="text-[11px] text-[#5C554E]">
            Try Auto Face Scan ({localStudios.length} verified{' '}
            {localStudios.length === 1 ? 'studio' : 'studios'} nearby in {activeCity}).
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenFaceShapeGuide}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-1.5 text-xs font-medium text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap shrink-0"
        >
          <span>Open Guide</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Visually Separated Sponsored Partner Placement (city-neutral) */}
      {sponsoredAd && (
        <aside
          aria-label="Sponsored partner recommendation"
          className="rounded-2xl border border-dashed border-[#DDD6CA] bg-[#EAE5DC]/60 px-5 py-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#5C554E]">
                <span className="font-semibold text-[#181512]">Sponsored</span>
                <span aria-hidden="true" className="text-[#A1A1AA]">·</span>
                <span>{sponsoredAd.brandName}</span>
                <span aria-hidden="true" className="text-[#A1A1AA]">·</span>
                <span className="text-[#5C554E]">Partner offer</span>
              </div>
              <h3 className="text-sm font-semibold text-[#181512]">{sponsoredAd.title}</h3>
              <p className="text-xs text-[#5C554E] leading-relaxed">{sponsoredAd.subtitle}</p>
            </div>

            <button
              type="button"
              onClick={() => onSponsoredClick(sponsoredAd.id, sponsoredAd.linkedCategory)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-4 py-2 text-xs font-medium text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{sponsoredAd.ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      )}
    </div>
  );
};
