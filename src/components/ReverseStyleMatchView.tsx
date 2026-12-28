import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Link2,
  MapPin,
  MessageCircle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Upload,
  X,
} from 'lucide-react';
import {
  Gender,
  ShopCategory,
  UserLocationContext,
} from '../types/groomos';
import { formatNaira } from '../utils/groomLogic';
import { formatDurationLabel, formatDurationMinutes, sanitizeConsumerMessage } from '../utils/formatters';
import { resolveActiveCityName } from '../utils/locationLogic';
import { buildWhatsAppBookingQuoteUrl } from '../utils/shareAndRetention';
import { apiFetch } from '../utils/apiClient';
import { compressFileToJpeg } from '../utils/imageUtils';
import { LocationContextBar } from './LocationContextBar';

interface ReverseStyleMatchViewProps {
  gender: Gender;
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  onBookStyleHere: (shopId: string, serviceId: string, styleName: string) => void;
  onShopStyleNeeds: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

interface ReverseMatchApiResponse {
  city: string;
  analysis: {
    styleName: string;
    styleTag: string;
    shopCategory: Exclude<ShopCategory, 'All'>;
    installDurationMin: number;
    packsNeeded: number;
    extensionSuggestion: string;
    hairlineNote: string;
    askYourStylist: string;
  };
  estimatedBreakdown: {
    baseInstallNgn: number;
    extensionsNgn: number;
    washPrepNgn: number;
    totalAllInNgn: number;
    deposit30PctNgn: number;
  };
  matchedStudios: Array<{
    shopId: string;
    shopName: string;
    city: string;
    district: string;
    rating: number;
    waitLabel: string;
    distanceKm: number;
    travelMin: number;
    isSpecialtyMatch: boolean;
    matchedServiceId: string;
    matchedServiceName: string;
    basePriceNgn: number;
    allInPriceNgn: number;
    depositNgn: number;
    includesLabel: string;
  }>;
}

const QUICK_PROMPTS: Record<Gender, string[]> = {
  women: [
    'Waist-length boho knotless braids',
    '13x4 bone straight bob wig install',
    'Sleek all-back stitch cornrows',
  ],
  men: [
    'Low taper fade with sponge curls',
    'High skin fade + sharp beard sculpt',
    'Neat dreadlock retwist + taper',
  ],
};

export const ReverseStyleMatchView: React.FC<ReverseStyleMatchViewProps> = ({
  gender,
  userLocation,
  onChangeLocation,
  onBookStyleHere,
  onShopStyleNeeds,
  onNotify,
}) => {
  const activeCity = resolveActiveCityName(userLocation);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [styleNotes, setStyleNotes] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReverseMatchApiResponse | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setError('Upload a JPG, PNG, or WebP hairstyle screenshot.');
      return;
    }

    setError(null);
    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.84);
      setPreviewDataUrl(compressed.dataUrl);
      setImageBase64(compressed.base64);
      setMimeType(compressed.mimeType);
    } catch {
      setError('Could not read that screenshot. Please try another image.');
    }
  };

  const clearImage = () => {
    setPreviewDataUrl(null);
    setImageBase64(null);
  };

  const runMatch = async (overrideNotes?: string) => {
    const notesToUse = (overrideNotes ?? styleNotes).trim();
    const urlToUse = referenceUrl.trim();

    if (!imageBase64 && notesToUse.length < 3 && urlToUse.length < 8) {
      setError('Upload a hairstyle screenshot or enter a quick description first.');
      return;
    }

    if (urlToUse && !urlToUse.toLowerCase().startsWith('https://')) {
      setError('Enter a valid https:// Instagram, TikTok, or Pinterest link.');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const res = await apiFetch('/api/reverse-style-match', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: imageBase64 ?? undefined,
          mimeType: imageBase64 ? mimeType : undefined,
          styleNotes: notesToUse || undefined,
          referenceUrl: urlToUse || undefined,
          gender,
          city: activeCity,
        }),
      });

      const payload = (await res.json()) as Partial<ReverseMatchApiResponse> & {
        message?: string;
        error?: string;
      };

      if (!res.ok || !payload.analysis || !payload.estimatedBreakdown) {
        throw new Error(
          sanitizeConsumerMessage(
            payload.message || payload.error || '',
            'Could not match that style right now. Try another photo or brief description.'
          )
        );
      }

      setResult(payload as ReverseMatchApiResponse);
      onNotify(
        `Matched "${payload.analysis.styleName}" in ${payload.city ?? activeCity}`,
        'emerald'
      );
    } catch (err: unknown) {
      setError(
        sanitizeConsumerMessage(
          err instanceof Error ? err.message : '',
          'Could not match that style right now. Please try again.'
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(true);
      onNotify('Copied "Ask Your Stylist" instruction', 'emerald');
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      onNotify('Could not copy automatically — select the text manually.', 'amber');
    }
  };

  return (
    <div className="space-y-5">
      <LocationContextBar
        userLocation={userLocation}
        onChangeLocation={onChangeLocation}
        compact
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        {/* Input Panel */}
        <div className="lg:col-span-5 rounded-2xl border border-[#DDD6CA] bg-white p-5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#181512]">
              Upload screenshot or describe look
            </h2>
            <p className="text-xs text-[#5C554E] leading-relaxed">
              No selfie needed. We estimate hair packs, all-in {activeCity} ₦ pricing, and rank
              nearby studios within 25 km.
            </p>
          </div>

          {/* Screenshot Upload Area */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="sr-only"
            id="reverse-style-upload"
          />

          {previewDataUrl ? (
            <div className="relative overflow-hidden rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] aspect-[4/3]">
              <img
                src={previewDataUrl}
                alt="Uploaded hairstyle reference"
                className="h-full w-full object-cover object-top"
              />
              <button
                type="button"
                onClick={clearImage}
                aria-label="Remove screenshot"
                className="absolute top-2.5 right-2.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#181512]/85 text-white hover:bg-[#181512]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[120px] flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#DDD6CA] bg-[#F5F2EC] px-4 py-5 text-center hover:border-[#181512] transition-colors"
            >
              <Upload className="h-5 w-5 text-[#5C554E]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#181512]">
                Tap to upload IG / TikTok screenshot
              </span>
              <span className="text-[11px] text-[#5C554E]">
                JPG, PNG, or WebP · EXIF stripped on-device
              </span>
            </button>
          )}

          {/* Description Input */}
          <div className="space-y-1.5">
            <label
              htmlFor="reverse-style-notes"
              className="block text-xs font-medium text-[#181512]"
            >
              Or describe the style
            </label>
            <textarea
              id="reverse-style-notes"
              rows={2}
              maxLength={400}
              value={styleNotes}
              onChange={(e) => {
                setStyleNotes(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                gender === 'women'
                  ? 'e.g. Medium waist-length boho knotless with colour 30 highlights'
                  : 'e.g. Low taper fade with neat sponge curls and sharp lineup'
              }
              className="w-full rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-2 text-xs text-[#181512] focus:border-[#181512] focus:bg-white focus:outline-none resize-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS[gender].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setStyleNotes(preset);
                    setError(null);
                  }}
                  className="rounded-lg border border-[#DDD6CA] bg-[#F5F2EC] px-2 py-1 text-[11px] font-medium text-[#5C554E] hover:border-[#181512] hover:text-[#181512]"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Optional HTTPS Reference Link */}
          <div className="space-y-1.5">
            <label
              htmlFor="reverse-style-url"
              className="flex items-center gap-1.5 text-xs font-medium text-[#181512]"
            >
              <Link2 className="h-3.5 w-3.5 text-[#5C554E]" aria-hidden="true" />
              <span>Optional link (https://)</span>
            </label>
            <input
              id="reverse-style-url"
              type="url"
              maxLength={300}
              value={referenceUrl}
              onChange={(e) => {
                setReferenceUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://www.instagram.com/reel/..."
              className="w-full min-h-[40px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-1.5 text-xs text-[#181512] focus:border-[#181512] focus:bg-white focus:outline-none"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#A63A2B]/25 bg-[#A63A2B]/5 px-3 py-2.5 text-xs text-[#A63A2B]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isLoading}
            onClick={() => void runMatch()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#181512] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isLoading ? `Estimating for ${activeCity}...` : 'Get All-In Price & Match'}</span>
          </button>

          <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#5C554E]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#1F6F50] shrink-0" aria-hidden="true" />
            <span>Private estimate · Images are never saved</span>
          </div>
        </div>

        {/* Results Panel */}
        <div className="lg:col-span-7 rounded-2xl border border-[#DDD6CA] bg-white p-5 sm:p-6">
          {isLoading ? (
            <div role="status" aria-live="polite" className="space-y-4 animate-pulse">
              <div className="h-5 w-48 rounded bg-[#DDD6CA]" />
              <div className="h-20 w-full rounded-xl bg-[#EAE5DC]" />
              <div className="h-16 w-full rounded-xl bg-[#EAE5DC]" />
              <div className="h-24 w-full rounded-xl bg-[#EAE5DC]" />
              <p className="text-xs text-[#5C554E] text-center">
                Checking hair packs, all-in {activeCity} pricing, and nearby studios...
              </p>
            </div>
          ) : !result ? (
            <div className="py-10 text-center space-y-2.5">
              <p className="text-sm font-semibold text-[#181512]">
                Your exact style breakdown will appear here
              </p>
              <p className="text-xs text-[#5C554E] max-w-sm mx-auto leading-relaxed">
                Get the realistic pack count, install time, all-in {activeCity} ₦ price range,
                stylist wording, and verified studios within 25 km ready to book.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Matched Style Header */}
              <div className="border-b border-[#EAE5DC] pb-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[#1F6F50]">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Matched for {result.city}</span>
                  <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                  <span className="text-[#5C554E] tabular-nums">
                    {formatDurationMinutes(result.analysis.installDurationMin)}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-[#181512] leading-snug">
                  {result.analysis.styleName}
                </h3>
                <p className="text-xs text-[#5C554E]">
                  {result.analysis.packsNeeded > 0
                    ? `${result.analysis.packsNeeded} packs needed · ${result.analysis.extensionSuggestion}`
                    : result.analysis.extensionSuggestion || 'No extra braid packs required'}
                </p>
              </div>

              {/* All-In Estimate Breakdown */}
              <div className="rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] p-4 space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181512]">
                    Est. All-In ({result.city})
                  </span>
                  <span className="text-lg font-bold text-[#181512] tabular-nums">
                    {formatNaira(result.estimatedBreakdown.totalAllInNgn)}
                  </span>
                </div>
                <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-[#DDD6CA] text-[11px] tabular-nums">
                  <div>
                    <dt className="text-[#5C554E]">Base install</dt>
                    <dd className="font-semibold text-[#181512] mt-0.5">
                      {formatNaira(result.estimatedBreakdown.baseInstallNgn)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C554E]">Extensions</dt>
                    <dd className="font-semibold text-[#181512] mt-0.5">
                      {formatNaira(result.estimatedBreakdown.extensionsNgn)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C554E]">Wash / prep</dt>
                    <dd className="font-semibold text-[#181512] mt-0.5">
                      {formatNaira(result.estimatedBreakdown.washPrepNgn)}
                    </dd>
                  </div>
                </dl>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#DDD6CA] text-[11px]">
                  <span className="text-[#5C554E]">Typical 30% deposit to lock chair</span>
                  <span className="font-semibold text-[#1F6F50] tabular-nums">
                    {formatNaira(result.estimatedBreakdown.deposit30PctNgn)}
                  </span>
                </div>
              </div>

              {/* Honest Stylist & Hairline Notes */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#EAE5DC] bg-[#F5F2EC] p-3.5 space-y-1">
                  <p className="text-[11px] font-semibold text-[#181512]">
                    Hairline &amp; edge care
                  </p>
                  <p className="text-xs text-[#5C554E] leading-relaxed">
                    {result.analysis.hairlineNote}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EAE5DC] bg-[#F5F2EC] p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-[#181512]">
                      Ask your stylist
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyPrompt(result.analysis.askYourStylist)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5C554E] hover:text-[#181512]"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="h-3 w-3 text-[#1F6F50]" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-[#5C554E] leading-relaxed">
                    {result.analysis.askYourStylist}
                  </p>
                </div>
              </div>

              {/* Shop Supply Kit CTA */}
              <button
                type="button"
                onClick={() =>
                  onShopStyleNeeds(result.analysis.shopCategory, result.analysis.styleTag)
                }
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2 text-xs font-medium text-[#181512] hover:border-[#181512] transition-colors"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Shop {result.analysis.shopCategory} supply kit</span>
              </button>

              {/* Same-City Matched Studios */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#181512]">
                    Verified studios in {result.city}
                  </h4>
                  <span className="text-[11px] text-[#5C554E] tabular-nums">
                    Within 25 km
                  </span>
                </div>

                {result.matchedStudios.length === 0 ? (
                  <p className="rounded-xl border border-[#EAE5DC] bg-[#F5F2EC] px-3.5 py-3 text-xs text-[#5C554E]">
                    No verified studios within 25 km of {result.city} offer this style yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {result.matchedStudios.map((studio) => {
                      const quoteUrl = buildWhatsAppBookingQuoteUrl({
                        studioName: studio.shopName,
                        city: studio.city,
                        district: studio.district,
                        serviceName: studio.matchedServiceName,
                        basePriceNgn: studio.basePriceNgn,
                        allInPriceNgn: studio.allInPriceNgn,
                        depositNgn: studio.depositNgn,
                        includesLabel: studio.includesLabel,
                        waitLabel: studio.waitLabel,
                      });

                      return (
                        <div
                          key={`${studio.shopId}-${studio.matchedServiceId}`}
                          className="rounded-xl border border-[#DDD6CA] bg-white p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#181512] truncate">
                                {studio.shopName}
                              </p>
                              <p className="text-[11px] text-[#5C554E] tabular-nums">
                                {studio.district} · {studio.distanceKm.toFixed(1)} km (
                                {studio.travelMin} min)
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                                <span className="inline-flex items-center gap-1 font-medium text-[#181512]">
                                  <Star className="h-3 w-3 fill-[#181512] text-[#181512]" aria-hidden="true" />
                                  {studio.rating.toFixed(1)}
                                </span>
                                <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                                <span className="inline-flex items-center gap-1 text-[#1F6F50] font-medium">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  {formatDurationLabel(studio.waitLabel)}
                                </span>
                              </div>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <p className="text-sm font-bold text-[#181512]">
                                {formatNaira(studio.allInPriceNgn)}
                              </p>
                              <p className="text-[11px] text-[#5C554E]">
                                Base {formatNaira(studio.basePriceNgn)}
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onBookStyleHere(
                                  studio.shopId,
                                  studio.matchedServiceId,
                                  studio.matchedServiceName
                                )
                              }
                              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#181512] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A] tabular-nums whitespace-nowrap"
                            >
                              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Book · {formatNaira(studio.depositNgn)}</span>
                            </button>
                            <a
                              href={quoteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3 py-1.5 text-[11px] font-medium text-[#181512] hover:border-[#181512] whitespace-nowrap"
                            >
                              <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]" aria-hidden="true" />
                              <span>WhatsApp Quote</span>
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
