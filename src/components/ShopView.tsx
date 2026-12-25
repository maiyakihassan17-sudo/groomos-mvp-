import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Package,
  Plus,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import {
  AdCampaign,
  ProductItem,
  ShopCategory,
} from '../types/groomos';
import { formatNaira, matchSponsoredAdsForShop } from '../utils/groomLogic';

interface ShopViewProps {
  products: ProductItem[];
  activeCategory: ShopCategory;
  onChangeCategory: (category: ShopCategory) => void;
  styleTagHint: string | null;
  onClearStyleTagHint: () => void;
  campaigns: AdCampaign[];
  onAddToCart: (product: ProductItem) => void;
  onSponsoredClick: (campaignId: string, category: Exclude<ShopCategory, 'All'>) => void;
}

const CATEGORIES: ShopCategory[] = [
  'All',
  'Human Hair Wigs',
  'Braids & Attachments',
  'Edge & Hair Care',
  "Men's Fade & Beard Gear",
];

function ProductVisual({ product }: { product: ProductItem }) {
  const [failed, setFailed] = useState(false);

  if (product.image && !failed) {
    return (
      <img
        src={product.image}
        alt={product.name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
      />
    );
  }

  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center p-6 text-center ${
        product.visualTone === 'obsidian'
          ? 'bg-[#09090B] text-white'
          : 'bg-[#F4F4F5] text-[#09090B]'
      }`}
    >
      <Package className="h-8 w-8 opacity-75" aria-hidden="true" />
      <span className="mt-2 text-xs font-medium opacity-80">{product.brand}</span>
      <span className="mt-0.5 text-[11px] opacity-60">{product.category}</span>
    </div>
  );
}

export const ShopView: React.FC<ShopViewProps> = ({
  products,
  activeCategory,
  onChangeCategory,
  styleTagHint,
  onClearStyleTagHint,
  campaigns,
  onAddToCart,
  onSponsoredClick,
}) => {
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  const topShopAds = matchSponsoredAdsForShop(campaigns);
  const featuredAd = topShopAds[0] ?? null;

  const filteredProducts = products.filter((p) => {
    const categoryMatch = activeCategory === 'All' || p.category === activeCategory;
    return categoryMatch;
  });

  // Sort style-matched organic items first, keeping sponsored separated subtly
  const sortedProducts = [...filteredProducts].sort((a, b) => {
    if (styleTagHint) {
      const aMatch = a.styleMatchTags.some((t) =>
        t.toLowerCase().includes(styleTagHint.toLowerCase())
      );
      const bMatch = b.styleMatchTags.some((t) =>
        t.toLowerCase().includes(styleTagHint.toLowerCase())
      );
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
    }
    if (Boolean(a.sponsored) !== Boolean(b.sponsored)) {
      return a.sponsored ? -1 : 1;
    }
    return 0;
  });

  const handleAdd = (product: ProductItem) => {
    onAddToCart(product);
    setJustAddedId(product.id);
    setTimeout(() => setJustAddedId((curr) => (curr === product.id ? null : curr)), 1200);
  };

  return (
    <section aria-labelledby="shop-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            GroomOS Marketplace · Same-Day Courier Dispatch
          </p>
          <h1 id="shop-heading" className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]">
            Wigs, Attachments &amp; Grooming
          </h1>
        </div>

        {styleTagHint && (
          <button
            type="button"
            onClick={onClearStyleTagHint}
            className="w-fit min-h-[40px] rounded-xl border border-[#059669]/35 bg-[#059669]/5 px-3.5 py-2 text-xs font-medium text-[#059669] hover:bg-[#059669]/10"
          >
            Matched for {styleTagHint} · Clear
          </button>
        )}
      </div>

      {/* Scroll-safe Category Filter Row */}
      <div
        className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:overflow-visible"
        role="group"
        aria-label="Product categories"
      >
        {CATEGORIES.map((category) => {
          const active = activeCategory === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => onChangeCategory(category)}
              aria-pressed={active}
              className={`min-h-[42px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-[#09090B] bg-[#09090B] text-white'
                  : 'border-[#E4E4E7] bg-white text-[#71717A] hover:text-[#09090B]'
              }`}
            >
              {category}
            </button>
          );
        })}
      </div>

      {/* Calm, Distinct Sponsored Partner Placement */}
      {featuredAd && (
        <aside
          aria-label="Sponsored partner placement"
          className="rounded-2xl border border-dashed border-[#D4D4D8] bg-[#F4F4F5]/65 p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-[#71717A]">
                <span className="font-semibold text-[#52525B]">Sponsored</span>
                <span aria-hidden="true">·</span>
                <span>Partner offer</span>
                <span aria-hidden="true">·</span>
                <span className="normal-case tracking-normal">{featuredAd.brandName}</span>
              </div>
              <h2 className="mt-1 text-base font-semibold text-[#09090B]">
                {featuredAd.title}
              </h2>
              <p className="mt-0.5 text-xs text-[#71717A]">{featuredAd.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => onSponsoredClick(featuredAd.id, featuredAd.linkedCategory)}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-[#D4D4D8] bg-white px-4 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap shrink-0"
            >
              <span>{featuredAd.ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      )}

      {/* Clean Product Grid */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {sortedProducts.map((product) => {
          const isJustAdded = justAddedId === product.id;
          return (
            <article
              key={product.id}
              className={`group flex flex-col justify-between overflow-hidden rounded-2xl border transition-colors ${
                product.sponsored
                  ? 'border-dashed border-[#D4D4D8] bg-[#FAFAFA]'
                  : 'border-[#E4E4E7] bg-white'
              }`}
            >
              <div>
                <div className="aspect-[4/3] w-full overflow-hidden border-b border-[#E4E4E7] bg-[#F4F4F5]">
                  <ProductVisual product={product} />
                </div>

                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    {product.sponsored && (
                      <span className="font-semibold uppercase tracking-wide text-[11px] text-[#52525B]">
                        Sponsored
                      </span>
                    )}
                    {product.verifiedSeller && (
                      <span className="inline-flex items-center gap-1 font-medium text-[#059669]">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verified
                      </span>
                    )}
                    {product.sameDayAbuja && (
                      <span className="inline-flex items-center gap-1 text-[#71717A]">
                        <Truck className="h-3 w-3" aria-hidden="true" />
                        Same-day Abuja
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-xs text-[#71717A]">{product.brand}</p>
                  <h2 className="mt-0.5 text-base font-semibold text-[#09090B] leading-snug">
                    {product.name}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#71717A]">
                    {product.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-[#E4E4E7] px-4 sm:px-5 py-3.5">
                <span className="text-base font-bold text-[#09090B] tabular-nums">
                  {formatNaira(product.priceNgn)}
                </span>
                <button
                  type="button"
                  onClick={() => handleAdd(product)}
                  aria-label={`Add ${product.name} to bag`}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    isJustAdded
                      ? 'bg-[#059669] text-white'
                      : 'bg-[#09090B] text-white hover:bg-[#27272A]'
                  }`}
                >
                  {isJustAdded ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Added
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add to Bag
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
