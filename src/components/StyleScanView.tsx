import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  MapPin,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  AdCampaign,
  FaceShape,
  Gender,
  HairGoal,
  SavedLookItem,
  SavedScanResult,
  SavedTryOnResult,
  ScanSubMode,
  ShopCategory,
  ShopLocation,
  TouchUpReminder,
  UserLocationContext,
  VisionAnalysisResponse,
} from '../types/groomos';
import { SAMPLE_FACE_ASSETS } from '../data/seedData';
import {
  analyzeFaceAndGoal,
  formatNaira,
  mapVisionResponseToAnalysis,
  matchSponsoredAdForScan,
} from '../utils/groomLogic';
import {
  formatDurationLabel,
  formatPercent,
  formatStepIndex,
  sanitizeConsumerMessage,
} from '../utils/formatters';
import {
  computeAllInEstimate,
  rankSalonsForStyle,
  resolveActiveCityName,
} from '../utils/locationLogic';
import { buildWhatsAppBookingQuoteUrl } from '../utils/shareAndRetention';
import { apiFetch } from '../utils/apiClient';
import { trackEvent } from '../utils/telemetry';
import { captureVideoFrameToJpeg, compressFileToJpeg } from '../utils/imageUtils';
import { TryOnStyleView } from './TryOnStyleView';
import { LocationContextBar } from './LocationContextBar';
import { VerifiedLooksHome } from './VerifiedLooksHome';
import { ReverseStyleMatchView } from './ReverseStyleMatchView';

interface StyleScanViewProps {
  subMode: ScanSubMode;
  onChangeSubMode: (mode: ScanSubMode) => void;
  gender: Gender;
  onChangeGender: (g: Gender) => void;
  faceShape: FaceShape;
  onChangeFaceShape: (s: FaceShape) => void;
  hairGoal: HairGoal;
  onChangeHairGoal: (g: HairGoal) => void;
  locations: ShopLocation[];
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  savedScan: SavedScanResult | null;
  onSaveScan: (scan: SavedScanResult | null) => void;
  savedTryOn: SavedTryOnResult | null;
  onSaveTryOn: (tryOn: SavedTryOnResult | null) => void;
  savedLooks: SavedLookItem[];
  onToggleSaveLook: (look: SavedLookItem) => void;
  reminders: TouchUpReminder[];
  onAddReminder: (reminder: TouchUpReminder) => void;
  campaigns: AdCampaign[];
  onFindStylists: (styleTag: string) => void;
  onBookStyleHere: (shopId: string, serviceId: string, styleName: string) => void;
  onShopStyleNeeds: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onSponsoredClick: (campaignId: string, category: Exclude<ShopCategory, 'All'>) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

const FACE_SHAPES: FaceShape[] = ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'];
const HAIR_GOALS: HairGoal[] = ['Protective/Long', 'Sharp/Executive', 'Low Maintenance'];

export const StyleScanView: React.FC<StyleScanViewProps> = ({
  subMode,
  onChangeSubMode,
  gender,
  onChangeGender,
  faceShape,
  onChangeFaceShape,
  hairGoal,
  onChangeHairGoal,
  locations,
  userLocation,
  onChangeLocation,
  savedScan,
  onSaveScan,
  savedTryOn,
  onSaveTryOn,
  savedLooks,
  onToggleSaveLook,
  reminders,
  onAddReminder,
  campaigns,
  onFindStylists,
  onBookStyleHere,
  onShopStyleNeeds,
  onSponsoredClick,
  onNotify,
}) => {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [photoImgFailed, setPhotoImgFailed] = useState(false);
  const [consentAction, setConsentAction] = useState<'camera' | 'upload' | null>(null);
  const [hasConsented, setHasConsented] = useState(false);
  const [pendingRetryPayload, setPendingRetryPayload] = useState<{
    base64: string;
    mimeType: 'image/jpeg';
    dataUrl: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const sampleAsset = SAMPLE_FACE_ASSETS[gender];

  const cancelInFlight = () => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
  };

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelInFlight();
      stopCameraStream();
    };
  }, []);

  const runServerAnalysis = async (
    base64: string,
    mimeType: 'image/jpeg',
    previewDataUrl: string
  ) => {
    cancelInFlight();
    const controller = new AbortController();
    activeAbortRef.current = controller;

    setIsAnalyzing(true);
    setScanError(null);
    setPendingRetryPayload({ base64, mimeType, dataUrl: previewDataUrl });
    trackEvent('scan_started', undefined, { gender, hairGoal });

    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const response = await apiFetch('/api/analyze-face', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          gender,
          hairGoal,
        }),
      });

      const payload = (await response.json()) as Partial<VisionAnalysisResponse> & {
        error?: string;
      };

      if (!response.ok) {
        throw new Error(
          sanitizeConsumerMessage(
            payload.error || '',
            'Could not analyze this photo right now. Try better lighting or select manually.'
          )
        );
      }

      if (
        !payload.faceShape ||
        !payload.proportionSummary ||
        !Array.isArray(payload.recommendedStyles) ||
        payload.recommendedStyles.length === 0
      ) {
        throw new Error('Could not read face proportions clearly. Please retake your photo.');
      }

      const mapped = mapVisionResponseToAnalysis(
        payload as VisionAnalysisResponse,
        gender,
        hairGoal
      );

      onChangeFaceShape(mapped.faceShape);
      onSaveScan({
        analysis: mapped,
        previewDataUrl,
        analyzedAtIso: new Date().toISOString(),
      });
      setPhotoImgFailed(false);
      setPendingRetryPayload(null);
      trackEvent('scan_completed', mapped.confidence, {
        faceShape: mapped.faceShape,
        gender,
      });
      trackEvent('style_matched', mapped.recommendations.length, {
        source: 'vision',
      });
      onNotify(
        `Detected ${mapped.faceShape} face shape (${formatPercent(mapped.confidence ?? 0)} confidence)`,
        'emerald'
      );
    } catch (err: unknown) {
      if (activeAbortRef.current !== controller) {
        return; // Cancelled by a newer request or mode switch
      }
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const fallback = isAbort
        ? 'Analysis took too long. Tap Try Again or choose your face shape manually.'
        : 'Unable to analyze this photo right now. Please try again or select manually.';
      const msg = isAbort
        ? fallback
        : sanitizeConsumerMessage(err instanceof Error ? err.message : '', fallback);
      setScanError(msg);
    } finally {
      window.clearTimeout(timeoutId);
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
        setIsAnalyzing(false);
      }
    }
  };

  const openCameraInternal = async () => {
    setScanError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setScanError(
        'Live camera is unavailable in this browser. Upload a selfie or select your face shape below.'
      );
      return;
    }

    try {
      stopCameraStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraOpen(true);

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err: unknown) {
      const isDenied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      setScanError(
        isDenied
          ? 'Camera access is turned off. Enable it in browser settings, upload a selfie, or choose manually.'
          : 'No camera detected. Upload a selfie or select your face shape manually.'
      );
      setIsCameraOpen(false);
    }
  };

  const requestCameraWithConsent = () => {
    if (hasConsented) {
      void openCameraInternal();
    } else {
      setConsentAction('camera');
    }
  };

  const requestUploadWithConsent = () => {
    if (hasConsented) {
      fileInputRef.current?.click();
    } else {
      setConsentAction('upload');
    }
  };

  const handleConfirmConsent = () => {
    const action = consentAction;
    setHasConsented(true);
    setConsentAction(null);
    if (action === 'camera') {
      void openCameraInternal();
    } else if (action === 'upload') {
      fileInputRef.current?.click();
    }
  };

  const handleCaptureSelfie = async () => {
    if (!videoRef.current) return;
    try {
      const captured = captureVideoFrameToJpeg(videoRef.current, 1024, 0.86);
      stopCameraStream();
      setIsCameraOpen(false);
      await runServerAnalysis(captured.base64, captured.mimeType, captured.dataUrl);
    } catch {
      stopCameraStream();
      setIsCameraOpen(false);
      setScanError('Could not capture photo from camera. Please try again.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setScanError('Please upload a JPG, PNG, or WebP portrait image.');
      return;
    }

    stopCameraStream();
    setIsCameraOpen(false);
    setScanError(null);

    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.85);
      await runServerAnalysis(compressed.base64, compressed.mimeType, compressed.dataUrl);
    } catch {
      setScanError('Could not read the selected photo. Please try another image.');
    }
  };

  const handleNewScan = () => {
    cancelInFlight();
    stopCameraStream();
    setIsCameraOpen(false);
    setIsAnalyzing(false);
    setScanError(null);
    setPendingRetryPayload(null);
    setPhotoImgFailed(false);
    onSaveScan(null);
  };

  const handleUseSampleProfile = () => {
    cancelInFlight();
    stopCameraStream();
    setIsCameraOpen(false);
    setIsAnalyzing(false);
    setScanError(null);
    setPendingRetryPayload(null);
    setPhotoImgFailed(false);
    onSaveScan(null);
    onChangeFaceShape(sampleAsset.faceShape);
    onChangeHairGoal(sampleAsset.hairGoal);
  };

  const handleRetryScan = () => {
    if (pendingRetryPayload) {
      void runServerAnalysis(
        pendingRetryPayload.base64,
        pendingRetryPayload.mimeType,
        pendingRetryPayload.dataUrl
      );
    } else {
      setScanError(null);
      requestCameraWithConsent();
    }
  };

  // Manual selections NEVER display an AI confidence score
  const activeAnalysis = savedScan
    ? savedScan.analysis
    : analyzeFaceAndGoal(gender, faceShape, hairGoal);
  const isVisionScan = activeAnalysis.source === 'gemini' && typeof activeAnalysis.confidence === 'number';

  const activeCity = resolveActiveCityName(userLocation);
  const activePortrait = savedScan?.previewDataUrl ?? sampleAsset.image;
  const sponsoredAd = matchSponsoredAdForScan(
    campaigns,
    activeAnalysis.gender,
    activeAnalysis.faceShape
  );

  return (
    <section aria-labelledby="scan-heading" className="space-y-6">
      {/* Sub-Mode Toggle & Gender Track */}
      <div className="flex flex-col gap-2.5 border-b border-[#E4E4E7] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Explore mode"
          className="flex w-full sm:w-fit items-center gap-1 overflow-x-auto rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-1"
        >
          {(
            [
              { id: 'verified-looks', label: 'Verified' },
              { id: 'reverse-match', label: 'Screenshot' },
              { id: 'face-shape', label: 'Face Guide' },
              { id: 'virtual-tryon', label: 'Try On' },
            ] as Array<{ id: ScanSubMode; label: string }>
          ).map((tab) => {
            const active = subMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  cancelInFlight();
                  if (tab.id !== 'face-shape') {
                    stopCameraStream();
                    setIsCameraOpen(false);
                  }
                  setIsAnalyzing(false);
                  onChangeSubMode(tab.id);
                }}
                className={`min-h-[38px] flex-1 sm:flex-none shrink-0 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#09090B] shadow-sm'
                    : 'text-[#71717A] hover:text-[#09090B]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Style track"
          className="inline-flex w-fit items-center rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-1 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              cancelInFlight();
              setIsAnalyzing(false);
              if (savedScan && savedScan.analysis.gender !== 'women') {
                onSaveScan(null);
              }
              onChangeGender('women');
              setPhotoImgFailed(false);
            }}
            aria-pressed={gender === 'women'}
            className={`min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              gender === 'women'
                ? 'bg-white text-[#09090B] shadow-sm'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Women
          </button>
          <button
            type="button"
            onClick={() => {
              cancelInFlight();
              setIsAnalyzing(false);
              if (savedScan && savedScan.analysis.gender !== 'men') {
                onSaveScan(null);
              }
              onChangeGender('men');
              setPhotoImgFailed(false);
            }}
            aria-pressed={gender === 'men'}
            className={`min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              gender === 'men'
                ? 'bg-white text-[#09090B] shadow-sm'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Men
          </button>
        </div>
      </div>

      {/* Compact Page Intro */}
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-[#71717A]">{activeCity} verified grooming</p>
        <h1
          id="scan-heading"
          className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B] text-balance"
        >
          {subMode === 'verified-looks'
            ? `Book Verified Looks in ${activeCity}`
            : subMode === 'reverse-match'
            ? 'Screenshot-to-Book'
            : subMode === 'face-shape'
            ? 'Face-Shape Guide'
            : 'Try On Any Hairstyle'}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[#71717A]">
          {subMode === 'verified-looks'
            ? `Real ${activeCity} studios with transparent all-in ₦ pricing, live wait times, and deposit-locked chairs.`
            : subMode === 'reverse-match'
            ? `Upload an IG or TikTok hairstyle screenshot to see realistic hair packs, all-in ${activeCity} pricing, and nearby studios.`
            : subMode === 'face-shape'
            ? `Optional portrait scan or manual shape pick matched to verified ${activeCity} studios within 25 km.`
            : `Pair a portrait with a style reference to get honest stylist notes and a ${activeCity} hair care guide.`}
        </p>
      </div>

      {subMode === 'verified-looks' ? (
        <VerifiedLooksHome
          gender={gender}
          faceShape={faceShape}
          locations={locations}
          userLocation={userLocation}
          onChangeLocation={onChangeLocation}
          campaigns={campaigns}
          onBookStyleHere={onBookStyleHere}
          onShopStyleNeeds={onShopStyleNeeds}
          onOpenReverseMatch={() => onChangeSubMode('reverse-match')}
          onOpenFaceShapeGuide={() => onChangeSubMode('face-shape')}
          onSponsoredClick={onSponsoredClick}
        />
      ) : subMode === 'reverse-match' ? (
        <ReverseStyleMatchView
          gender={gender}
          userLocation={userLocation}
          onChangeLocation={onChangeLocation}
          onBookStyleHere={onBookStyleHere}
          onShopStyleNeeds={onShopStyleNeeds}
          onNotify={onNotify}
        />
      ) : subMode === 'virtual-tryon' ? (
        <TryOnStyleView
          gender={gender}
          locations={locations}
          userLocation={userLocation}
          onChangeLocation={onChangeLocation}
          savedTryOn={savedTryOn}
          onSaveTryOn={onSaveTryOn}
          savedLooks={savedLooks}
          onToggleSaveLook={onToggleSaveLook}
          reminders={reminders}
          onAddReminder={onAddReminder}
          onBookLook={onFindStylists}
          onBookStyleHere={onBookStyleHere}
          onShopCategory={onShopStyleNeeds}
          onNotify={onNotify}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* Left Column: Capture / Upload + Manual Fallback */}
            <div className="lg:col-span-5 flex flex-col rounded-2xl border border-[#E4E4E7] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#09090B] whitespace-nowrap">
                  Your portrait
                </h2>
                {savedScan ? (
                  <button
                    type="button"
                    onClick={handleNewScan}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#09090B] hover:text-[#71717A] transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    New Scan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleUseSampleProfile}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#09090B] transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Use Sample
                  </button>
                )}
              </div>

              <div className="mt-3 relative overflow-hidden rounded-xl bg-[#FAFAFA] aspect-square border border-[#F4F4F5]">
                {isCameraOpen ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      aria-label="Live camera preview"
                      className="h-full w-full object-cover -scale-x-100"
                    />
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 300 300"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      <ellipse
                        cx="150"
                        cy="142"
                        rx="66"
                        ry="92"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeOpacity="0.9"
                        strokeWidth="2"
                        strokeDasharray="6 5"
                      />
                    </svg>

                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          stopCameraStream();
                          setIsCameraOpen(false);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#09090B]/85 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureSelfie}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#09090B] shadow-md"
                      >
                        <Camera className="h-4 w-4" aria-hidden="true" />
                        Capture
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {!photoImgFailed ? (
                      <img
                        src={activePortrait}
                        alt={
                          savedScan?.previewDataUrl
                            ? `Scanned portrait (${activeAnalysis.faceShape})`
                            : `Sample ${sampleAsset.label} portrait`
                        }
                        referrerPolicy="no-referrer"
                        onError={() => setPhotoImgFailed(true)}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center">
                        <Camera className="h-7 w-7 text-[#71717A]" aria-hidden="true" />
                        <p className="text-sm font-medium text-[#09090B]">{sampleAsset.label}</p>
                      </div>
                    )}

                    <svg
                      aria-hidden="true"
                      viewBox="0 0 300 300"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      <ellipse
                        cx="150"
                        cy="132"
                        rx="56"
                        ry="80"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeOpacity="0.55"
                        strokeWidth="1.25"
                        strokeDasharray="6 4"
                      />
                      <line
                        x1="106"
                        y1="212"
                        x2="194"
                        y2="212"
                        stroke="#059669"
                        strokeOpacity="0.85"
                        strokeWidth="1.5"
                      />
                    </svg>

                    <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/80 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
                      <span className="truncate font-medium">
                        {isVisionScan
                          ? `${activeAnalysis.faceShape} face`
                          : sampleAsset.label.replace(/\s*Face$/i, '')}
                      </span>
                      <span className="tabular-nums text-white/85 whitespace-nowrap shrink-0">
                        {isVisionScan
                          ? formatPercent(activeAnalysis.confidence ?? 0)
                          : 'Manual selection'}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Camera & Upload Triggers (Consent-gated) */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={requestCameraWithConsent}
                  disabled={isAnalyzing}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{savedScan?.previewDataUrl ? 'Retake' : 'Take Photo'}</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  disabled={isAnalyzing}
                  className="sr-only"
                  id="face-photo-upload"
                />
                <button
                  type="button"
                  onClick={requestUploadWithConsent}
                  disabled={isAnalyzing}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Upload className="h-4 w-4 shrink-0 text-[#71717A]" aria-hidden="true" />
                  <span>Upload Selfie</span>
                </button>
              </div>

              <p className="mt-2 text-center text-[11px] text-[#71717A]">
                Analyzed instantly, never stored. EXIF stripped on-device.
              </p>

              {/* Inline Privacy Consent Gate */}
              {consentAction && (
                <div
                  role="dialog"
                  aria-label="Photo privacy consent"
                  className="mt-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-2.5"
                >
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="text-xs leading-relaxed text-[#09090B]">
                      <p className="font-semibold">Before we scan your photo</p>
                      <p className="mt-0.5 text-[#71717A]">
                        Location and camera metadata are removed on your device first. Your portrait
                        is analyzed in real time and never saved on our servers.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleConfirmConsent}
                      className="min-h-[40px] flex-1 rounded-lg bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
                    >
                      Agree &amp; Continue
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsentAction(null)}
                      className="min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#71717A] hover:text-[#09090B]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Graceful Error Banner */}
              {scanError && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-[#DC2626]/25 bg-[#DC2626]/5 p-3.5 text-xs"
                >
                  <div className="flex items-start gap-2 text-[#DC2626]">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="font-medium leading-relaxed">{scanError}</p>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleRetryScan}
                      className="min-h-[38px] rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
                    >
                      Try Again
                    </button>
                    <button
                      type="button"
                      onClick={handleUseSampleProfile}
                      className="min-h-[38px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                    >
                      Use Sample
                    </button>
                  </div>
                </div>
              )}

              {/* Manual Fallback */}
              <div className="mt-5 border-t border-[#F4F4F5] pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#09090B]">
                    No photo? Select manually
                  </span>
                  <span className="text-xs text-[#71717A]">{activeAnalysis.faceShape}</span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {FACE_SHAPES.map((shape) => {
                    const active = !savedScan && faceShape === shape;
                    return (
                      <button
                        key={shape}
                        type="button"
                        onClick={() => {
                          cancelInFlight();
                          setIsAnalyzing(false);
                          if (savedScan) onSaveScan(null);
                          onChangeFaceShape(shape);
                        }}
                        aria-pressed={active}
                        className={`min-h-[40px] rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#09090B] bg-[#09090B] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#09090B] hover:bg-[#FAFAFA]'
                        }`}
                      >
                        {shape}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hair Goal */}
              <div className="mt-4">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#71717A]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#09090B]">Hair goal</span>
                </div>
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {HAIR_GOALS.map((goal) => {
                    const active = hairGoal === goal;
                    return (
                      <button
                        key={goal}
                        type="button"
                        onClick={() => onChangeHairGoal(goal)}
                        aria-pressed={active}
                        className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#09090B] bg-[#09090B] text-white'
                            : 'border-[#E4E4E7] bg-white text-[#09090B] hover:bg-[#FAFAFA]'
                        }`}
                      >
                        {goal}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Geometry-Matched Skeleton OR Results */}
            <div className="lg:col-span-7 flex flex-col rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
              {isAnalyzing ? (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="Analyzing face proportions"
                  className="space-y-5 animate-pulse"
                >
                  <div className="space-y-2.5 border-b border-[#F4F4F5] pb-5">
                    <div className="h-3 w-40 rounded bg-[#F4F4F5]" />
                    <div className="h-6 w-3/4 rounded bg-[#E4E4E7]" />
                    <div className="h-4 w-full rounded bg-[#F4F4F5]" />
                    <div className="h-4 w-5/6 rounded bg-[#F4F4F5]" />
                  </div>
                  <div className="space-y-3">
                    {[1, 2, 3].map((idx) => (
                      <div key={idx} className="py-3 border-b border-[#F4F4F5] space-y-2.5">
                        <div className="flex justify-between gap-4">
                          <div className="h-5 w-48 rounded bg-[#E4E4E7]" />
                          <div className="h-5 w-20 rounded bg-[#E4E4E7]" />
                        </div>
                        <div className="h-3.5 w-full rounded bg-[#F4F4F5]" />
                        <div className="flex gap-2 pt-1">
                          <div className="h-10 w-28 rounded-xl bg-[#E4E4E7]" />
                          <div className="h-10 w-24 rounded-xl bg-[#F4F4F5]" />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-[#71717A] text-center">
                    Analyzing jawline and hairline proportions...
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Proportion Summary Header */}
                  <div className="border-b border-[#F4F4F5] pb-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {isVisionScan ? (
                          <>
                            <span className="inline-flex items-center gap-1 font-medium text-[#059669]">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Photo scan
                            </span>
                            <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                            <span className="font-semibold text-[#09090B]">
                              {activeAnalysis.faceShape}
                            </span>
                            <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                            <span className="font-mono tabular-nums text-[#059669]">
                              {formatPercent(activeAnalysis.confidence ?? 0)} confidence
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-medium text-[#71717A]">Manual selection</span>
                            <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                            <span className="font-semibold text-[#09090B]">
                              {activeAnalysis.faceShape} face
                            </span>
                          </>
                        )}
                      </div>

                      {savedScan && (
                        <button
                          type="button"
                          onClick={handleNewScan}
                          className="text-xs font-medium text-[#71717A] hover:text-[#09090B] underline underline-offset-4"
                        >
                          Clear scan
                        </button>
                      )}
                    </div>

                    <h2 className="mt-2 text-lg font-semibold text-[#09090B]">
                      Proportion notes
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#09090B]">
                      {activeAnalysis.proportionRuleSummary}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#71717A]">
                      {activeAnalysis.hairlineGuidance}
                    </p>
                  </div>

                  {/* Compact Location Context Bar */}
                  <LocationContextBar
                    userLocation={userLocation}
                    onChangeLocation={onChangeLocation}
                    compact
                  />

                  {/* 3 Tailored Local Style Matches — Single-Source Studio Pricing + WhatsApp Quote */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-sm font-semibold text-[#09090B]">
                        Matched {activeCity} styles
                      </h3>
                      <span className="text-xs text-[#71717A]">All-in ₦ estimates</span>
                    </div>

                    <div className="divide-y divide-[#F4F4F5]">
                      {activeAnalysis.recommendations.map((rec, idx) => {
                        const closest = rankSalonsForStyle(
                          locations,
                          rec.styleTag,
                          userLocation,
                          1
                        )[0];
                        const authoritativeBaseNgn = closest ? closest.startingPriceNgn : null;
                        const allIn =
                          authoritativeBaseNgn !== null
                            ? computeAllInEstimate(authoritativeBaseNgn, closest.matchedServiceName)
                            : null;
                        const quoteUrl =
                          closest && allIn
                            ? buildWhatsAppBookingQuoteUrl({
                                studioName: closest.shop.name,
                                city: closest.shop.city ?? activeCity,
                                district: closest.shop.district,
                                serviceName: closest.matchedServiceName,
                                basePriceNgn: closest.startingPriceNgn,
                                allInPriceNgn: allIn.totalAllInNgn,
                                depositNgn: allIn.deposit30PctNgn,
                                includesLabel: allIn.includesLabel,
                                waitLabel: closest.shop.waitLabel,
                              })
                            : null;

                        return (
                          <article key={rec.id} className="py-4 first:pt-2 last:pb-1 space-y-2.5">
                            <div className="flex items-start justify-between gap-4">
                              <div className="min-w-0">
                                <p className="text-xs text-[#71717A] tabular-nums">
                                  <span className="font-mono font-medium text-[#09090B]">
                                    {formatStepIndex(idx)}
                                  </span>
                                  <span aria-hidden="true" className="mx-1.5 text-[#D4D4D8]">·</span>
                                  <span>{rec.matchScoreNote}</span>
                                </p>
                                <h4 className="mt-1 text-base font-semibold text-[#09090B] leading-snug">
                                  {rec.name}
                                </h4>
                                <p className="mt-1 text-xs leading-relaxed text-[#71717A]">
                                  {rec.reason}
                                </p>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="text-sm font-semibold text-[#09090B] tabular-nums whitespace-nowrap">
                                  {authoritativeBaseNgn !== null
                                    ? formatNaira(authoritativeBaseNgn)
                                    : rec.priceLabel}
                                </div>
                                <div className="mt-0.5 text-xs text-[#71717A] tabular-nums whitespace-nowrap">
                                  {formatDurationLabel(rec.durationLabel)}
                                </div>
                              </div>
                            </div>

                            {closest && allIn ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F4F4F5] bg-[#FAFAFA] px-3 py-2 text-[11px]">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
                                  <span className="font-semibold text-[#09090B]">
                                    {closest.shop.name}
                                  </span>
                                  <span className="text-[#D4D4D8]">·</span>
                                  <span className="tabular-nums text-[#71717A] whitespace-nowrap">
                                    {closest.distanceKm.toFixed(1)} km ({closest.travelMin} min)
                                  </span>
                                  {closest.isSpecialtyMatch && (
                                    <>
                                      <span className="text-[#D4D4D8]">·</span>
                                      <span className="font-medium text-[#059669] whitespace-nowrap">
                                        Specialty
                                      </span>
                                    </>
                                  )}
                                </div>
                                <span className="font-medium text-[#52525B] tabular-nums shrink-0 whitespace-nowrap">
                                  Est. all-in {formatNaira(allIn.totalAllInNgn)}
                                </span>
                              </div>
                            ) : (
                              <p className="rounded-xl border border-[#F4F4F5] bg-[#FAFAFA] px-3 py-2 text-[11px] text-[#71717A]">
                                No verified studio within 25 km of {activeCity} yet — try{' '}
                                <button
                                  type="button"
                                  onClick={() => onChangeSubMode('reverse-match')}
                                  className="underline font-medium text-[#09090B]"
                                >
                                  Screenshot-to-Book
                                </button>{' '}
                                for an estimate.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  closest
                                    ? onBookStyleHere(
                                        closest.shop.id,
                                        closest.matchedServiceId,
                                        closest.matchedServiceName
                                      )
                                    : onFindStylists(rec.styleTag)
                                }
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                              >
                                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {closest ? 'Book This Style Here' : 'Browse Nearby Map'}
                                </span>
                              </button>
                              {quoteUrl && (
                                <a
                                  href={quoteUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap"
                                >
                                  <MessageCircle
                                    className="h-3.5 w-3.5 shrink-0 text-[#059669]"
                                    aria-hidden="true"
                                  />
                                  <span>WhatsApp Quote</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => onShopStyleNeeds(rec.shopCategory, rec.styleTag)}
                                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[#52525B] hover:text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                              >
                                <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Care &amp; Kit</span>
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Visually Separated Sponsored Partner Placement */}
          {sponsoredAd && (
            <aside
              aria-label="Sponsored partner recommendation"
              className="rounded-2xl border border-dashed border-[#D4D4D8] bg-[#F4F4F5]/60 px-5 py-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#52525B]">
                    <span className="font-semibold text-[#09090B]">Sponsored</span>
                    <span aria-hidden="true" className="text-[#A1A1AA]">·</span>
                    <span>{sponsoredAd.brandName}</span>
                    <span aria-hidden="true" className="text-[#A1A1AA]">·</span>
                    <span className="text-[#71717A]">Partner offer</span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#09090B]">
                    {sponsoredAd.title}
                  </h3>
                  <p className="text-xs text-[#71717A] leading-relaxed">{sponsoredAd.subtitle}</p>
                </div>

                <button
                  type="button"
                  onClick={() => onSponsoredClick(sponsoredAd.id, sponsoredAd.linkedCategory)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#D4D4D8] bg-white px-4 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{sponsoredAd.ctaLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </aside>
          )}
        </>
      )}
    </section>
  );
};
