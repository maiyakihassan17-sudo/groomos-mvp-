import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Bookmark,
  Camera,
  Check,
  Clock,
  Download,
  ImageOff,
  MapPin,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  BarberReceiptPayload,
  BonusStyleOption,
  FaceShape,
  Gender,
  SavedLookItem,
  SavedTryOnResult,
  ShopCategory,
  ShopLocation,
  StyleFitAndCareResponse,
  StylePresetItem,
  TouchUpReminder,
  UserLocationContext,
} from '../types/groomos';
import { SAMPLE_FACE_ASSETS, STYLE_TRYON_PRESETS } from '../data/seedData';
import {
  buildTryOnWhatsAppUrl,
  formatNaira,
  getVerdictBadgeTone,
} from '../utils/groomLogic';
import {
  formatPercent,
  sanitizeConsumerMessage,
} from '../utils/formatters';
import {
  buildBonusFaceShapeStyles,
  rankSalonsForStyle,
  resolveActiveCityName,
} from '../utils/locationLogic';
import {
  assignCommitmentTier,
  buildBarberReceiptData,
  buildGrowOutTimeline,
  buildVerifiedLookExamples,
  computeTouchUpReminder,
  formatSourceBadgeLabel,
  getDefaultTouchUpCadence,
} from '../utils/shareAndRetention';
import { apiFetch } from '../utils/apiClient';
import { trackEvent } from '../utils/telemetry';
import {
  captureVideoFrameToJpeg,
  CompressedImageResult,
  compressFileToJpeg,
  fetchUrlToCompressedJpeg,
} from '../utils/imageUtils';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import { LocationContextBar } from './LocationContextBar';
import { BarberReceiptModal } from './BarberReceiptModal';
import { AskFriendModal } from './AskFriendModal';

interface TryOnStyleViewProps {
  gender: Gender;
  locations: ShopLocation[];
  userLocation: UserLocationContext;
  onChangeLocation: (next: UserLocationContext) => void;
  savedTryOn: SavedTryOnResult | null;
  onSaveTryOn: (result: SavedTryOnResult | null) => void;
  savedLooks: SavedLookItem[];
  onToggleSaveLook: (look: SavedLookItem) => void;
  reminders: TouchUpReminder[];
  onAddReminder: (reminder: TouchUpReminder) => void;
  onBookLook: (styleTag: string) => void;
  onBookStyleHere: (shopId: string, serviceId: string, styleName: string) => void;
  onShopCategory: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

type CareTab = 'daily' | 'night' | 'wash';
const FACE_SHAPES: FaceShape[] = ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'];

interface ImageSlotState {
  compressed: CompressedImageResult;
  label: string;
  presetId?: string;
  mapFilterTag: string;
}

export const TryOnStyleView: React.FC<TryOnStyleViewProps> = ({
  gender,
  locations,
  userLocation,
  onChangeLocation,
  savedTryOn,
  onSaveTryOn,
  savedLooks,
  onToggleSaveLook,
  reminders,
  onAddReminder,
  onBookLook,
  onBookStyleHere,
  onShopCategory,
  onNotify,
}) => {
  const activeCity = resolveActiveCityName(userLocation);
  const [selfieSlot, setSelfieSlot] = useState<ImageSlotState | null>(null);
  const [referenceSlot, setReferenceSlot] = useState<ImageSlotState | null>(null);
  const [manualFaceOverride, setManualFaceOverride] = useState<FaceShape | 'auto'>('auto');

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [consentAction, setConsentAction] = useState<'camera' | 'upload' | null>(null);
  const [hasConsented, setHasConsented] = useState(false);

  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isCareLoading, setIsCareLoading] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [activeCareTab, setActiveCareTab] = useState<CareTab>('daily');
  const [activeReceipt, setActiveReceipt] = useState<BarberReceiptPayload | null>(null);
  const [isAskFriendOpen, setIsAskFriendOpen] = useState(false);

  const selfieInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const careAbortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);

  const cancelPreviewOnly = () => {
    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
      previewAbortRef.current = null;
    }
    setIsPreviewLoading(false);
  };

  const cancelInFlight = () => {
    runIdRef.current += 1;
    cancelPreviewOnly();
    if (careAbortRef.current) {
      careAbortRef.current.abort();
      careAbortRef.current = null;
    }
    setIsCareLoading(false);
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

  const openCameraInternal = async () => {
    setInputError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setInputError('Live camera is unavailable in this browser. Upload a selfie instead.');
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
      setInputError(
        isDenied
          ? 'Camera access is turned off. Enable permission in browser settings or upload a selfie.'
          : 'No camera detected. Upload a selfie or tap Use Sample.'
      );
      setIsCameraOpen(false);
    }
  };

  const requestCamera = () => {
    if (hasConsented) void openCameraInternal();
    else setConsentAction('camera');
  };

  const requestUpload = () => {
    if (hasConsented) selfieInputRef.current?.click();
    else setConsentAction('upload');
  };

  const confirmConsent = () => {
    const action = consentAction;
    setHasConsented(true);
    setConsentAction(null);
    if (action === 'camera') void openCameraInternal();
    else if (action === 'upload') selfieInputRef.current?.click();
  };

  const handleCaptureSelfie = () => {
    if (!videoRef.current) return;
    try {
      cancelInFlight();
      const captured = captureVideoFrameToJpeg(videoRef.current, 1024, 0.86);
      stopCameraStream();
      setIsCameraOpen(false);
      setSelfieSlot({
        compressed: captured,
        label: 'Live selfie',
        mapFilterTag: '',
      });
    } catch {
      stopCameraStream();
      setIsCameraOpen(false);
      setInputError('Could not capture photo. Please try again.');
    }
  };

  const handleSelfieUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setInputError('Please upload a JPG, PNG, or WebP portrait.');
      return;
    }

    cancelInFlight();
    stopCameraStream();
    setIsCameraOpen(false);
    setInputError(null);

    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.85);
      setSelfieSlot({
        compressed,
        label: file.name,
        mapFilterTag: '',
      });
    } catch {
      setInputError('Could not read your portrait photo. Please try another file.');
    }
  };

  const handleUseSampleSelfie = async () => {
    cancelInFlight();
    setInputError(null);
    stopCameraStream();
    setIsCameraOpen(false);
    try {
      const sample = SAMPLE_FACE_ASSETS[gender];
      const compressed = await fetchUrlToCompressedJpeg(sample.image, 1024, 0.85);
      setSelfieSlot({
        compressed,
        label: `Sample · ${sample.label.replace(/\s*Face$/i, '')}`,
        mapFilterTag: '',
      });
    } catch {
      setInputError('Could not load sample portrait right now.');
    }
  };

  const handleReferenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setInputError('Please upload a JPG, PNG, or WebP style reference image.');
      return;
    }

    cancelInFlight();
    setInputError(null);
    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.85);
      setReferenceSlot({
        compressed,
        label: 'Custom style reference',
        mapFilterTag:
          gender === 'women' ? 'Waist-Length Boho Knotless' : 'Low Taper Fade + Sponge Curls',
      });
    } catch {
      setInputError('Could not read the style reference image.');
    }
  };

  const handleSelectPreset = async (preset: StylePresetItem) => {
    cancelInFlight();
    setInputError(null);
    try {
      const compressed = await fetchUrlToCompressedJpeg(preset.image, 1024, 0.85);
      setReferenceSlot({
        compressed,
        label: preset.name,
        presetId: preset.id,
        mapFilterTag: preset.mapFilterTag,
      });
    } catch {
      setInputError(`Could not load "${preset.name}". Try again.`);
    }
  };

  const requestPreviewOnly = async (
    currentRunId: number,
    selfie: ImageSlotState,
    ref: ImageSlotState,
    baseRecord: SavedTryOnResult,
    latestStateRef: { current: SavedTryOnResult }
  ) => {
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setIsPreviewLoading(true);
    const timeoutId = window.setTimeout(() => controller.abort(), 55000);

    try {
      const res = await apiFetch('/api/virtual-tryon', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          selfieBase64: selfie.compressed.base64,
          selfieMimeType: selfie.compressed.mimeType,
          referenceBase64: ref.compressed.base64,
          referenceMimeType: ref.compressed.mimeType,
          gender,
        }),
      });
      const json = (await res.json()) as {
        previewDataUrl?: string;
        code?: string;
        error?: string;
      };

      if (runIdRef.current !== currentRunId) return;

      if (!res.ok || !json.previewDataUrl) {
        const reason: 'quota' | 'network' | 'invalid' =
          json.code === 'PREVIEW_CAPACITY_UNAVAILABLE'
            ? 'quota'
            : json.code === 'INVALID_IMAGES'
            ? 'invalid'
            : 'network';
        trackEvent('tryon_preview_unavailable', undefined, { reason });
        const next: SavedTryOnResult = {
          ...latestStateRef.current,
          afterDataUrl: null,
          tryOnUnavailableReason: reason,
          tryOnError: sanitizeConsumerMessage(
            json.error || '',
            'Visual photo preview is temporarily unavailable. Your style match and care guide are ready below.'
          ),
        };
        latestStateRef.current = next;
        onSaveTryOn(next);
      } else {
        const next: SavedTryOnResult = {
          ...latestStateRef.current,
          afterDataUrl: json.previewDataUrl,
          tryOnError: null,
          tryOnUnavailableReason: null,
        };
        latestStateRef.current = next;
        onSaveTryOn(next);
      }
    } catch (err: unknown) {
      if (runIdRef.current !== currentRunId) return;
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (isAbort && !baseRecord.createdAtIso) return;
      trackEvent('tryon_preview_unavailable', undefined, { reason: 'network' });
      const next: SavedTryOnResult = {
        ...latestStateRef.current,
        afterDataUrl: null,
        tryOnUnavailableReason: 'network',
        tryOnError:
          'Visual photo preview could not load right now. Your style match and care guide remain available below.',
      };
      latestStateRef.current = next;
      onSaveTryOn(next);
    } finally {
      window.clearTimeout(timeoutId);
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null;
      }
      if (runIdRef.current === currentRunId) {
        setIsPreviewLoading(false);
      }
    }
  };

  // Decoupled execution: Style Fit, 2 Bonus Face-Shape Styles & Care Guide render immediately
  const handleRunTryOn = () => {
    if (!selfieSlot || !referenceSlot) {
      setInputError('Add both your photo and a style reference before continuing.');
      return;
    }

    cancelInFlight();
    const currentRunId = runIdRef.current;
    setInputError(null);
    setActiveCareTab('daily');
    trackEvent('tryon_started', undefined, { gender, style: referenceSlot.label });

    const seedResult: SavedTryOnResult = {
      beforeDataUrl: selfieSlot.compressed.dataUrl,
      afterDataUrl: null,
      tryOnError: null,
      tryOnUnavailableReason: null,
      referenceLabel: referenceSlot.label,
      referenceMapTag: referenceSlot.mapFilterTag,
      gender,
      fitAndCare: null,
      fitError: null,
      createdAtIso: new Date().toISOString(),
      activeStyleId: 'target',
      bonusStyles: [],
    };

    const latestStateRef = { current: seedResult };
    onSaveTryOn(seedResult);

    // 1. Kick off fast-fail preview request independently
    void requestPreviewOnly(currentRunId, selfieSlot, referenceSlot, seedResult, latestStateRef);

    // 2. Kick off Style Fit + Face-Shape Detection + 2 Bonus Styles independently
    const careController = new AbortController();
    careAbortRef.current = careController;
    setIsCareLoading(true);
    const careTimeoutId = window.setTimeout(() => careController.abort(), 35000);

    const overrideShape = manualFaceOverride === 'auto' ? undefined : manualFaceOverride;

    void apiFetch('/api/style-fit-and-care', {
      method: 'POST',
      signal: careController.signal,
      body: JSON.stringify({
        selfieBase64: selfieSlot.compressed.base64,
        selfieMimeType: selfieSlot.compressed.mimeType,
        referenceBase64: referenceSlot.compressed.base64,
        referenceMimeType: referenceSlot.compressed.mimeType,
        gender,
        styleName: referenceSlot.label,
        manualFaceShapeOverride: overrideShape,
      }),
    })
      .then(async (res) => {
        const json = (await res.json()) as Partial<StyleFitAndCareResponse> & {
          error?: string;
        };
        if (runIdRef.current !== currentRunId) return;

        if (!res.ok || !json.hairCareRoutine || !Array.isArray(json.recommendedProducts)) {
          // Graceful manual fallback keeps 2 bonus styles and care guide usable even when vision is busy/offline
          const fallbackShape: FaceShape =
            overrideShape ?? SAMPLE_FACE_ASSETS[gender].faceShape;
          const fallbackBonus = buildBonusFaceShapeStyles(
            fallbackShape,
            gender,
            referenceSlot.mapFilterTag || referenceSlot.label,
            'manual'
          );
          const next: SavedTryOnResult = {
            ...latestStateRef.current,
            fitAndCare: null,
            fitError: sanitizeConsumerMessage(
              json.error || '',
              'Live photo fit analysis is temporarily busy. Showing face-shape-matched options below.'
            ),
            detectedFaceShape: fallbackShape,
            faceShapeSource: 'manual',
            bonusStyles: fallbackBonus,
            activeStyleId: fallbackBonus[0]?.id ?? 'target',
          };
          latestStateRef.current = next;
          onSaveTryOn(next);
          return;
        }

        const fit = json as StyleFitAndCareResponse;
        const resolvedShape: FaceShape =
          fit.detectedFaceShape ?? overrideShape ?? SAMPLE_FACE_ASSETS[gender].faceShape;
        const resolvedSource: 'gemini' | 'manual' =
          overrideShape ? 'manual' : fit.faceShapeSource ?? 'gemini';
        const bonusList =
          Array.isArray(fit.bonusStyles) && fit.bonusStyles.length >= 2
            ? fit.bonusStyles.slice(0, 2)
            : buildBonusFaceShapeStyles(
                resolvedShape,
                gender,
                referenceSlot.mapFilterTag || referenceSlot.label,
                resolvedSource
              );

        const next: SavedTryOnResult = {
          ...latestStateRef.current,
          fitAndCare: fit,
          fitError: null,
          detectedFaceShape: resolvedShape,
          faceConfidence: resolvedSource === 'gemini' ? fit.faceConfidence : undefined,
          faceShapeSource: resolvedSource,
          bonusStyles: bonusList,
          activeStyleId: 'target',
        };
        latestStateRef.current = next;
        onSaveTryOn(next);
        trackEvent('tryon_guide_ready', fit.matchScore, { verdict: fit.verdict });
        onNotify(`Style guide + 2 bonus ${resolvedShape} matches ready`, 'emerald');
      })
      .catch((err: unknown) => {
        if (runIdRef.current !== currentRunId) return;
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        const fallbackShape: FaceShape =
          overrideShape ?? SAMPLE_FACE_ASSETS[gender].faceShape;
        const fallbackBonus = buildBonusFaceShapeStyles(
          fallbackShape,
          gender,
          referenceSlot.mapFilterTag || referenceSlot.label,
          'manual'
        );
        const next: SavedTryOnResult = {
          ...latestStateRef.current,
          fitAndCare: null,
          fitError: isAbort
            ? 'Style guide took too long. Showing manual face-shape matches below.'
            : 'Unable to reach live style advisor. Showing manual face-shape matches below.',
          detectedFaceShape: fallbackShape,
          faceShapeSource: 'manual',
          bonusStyles: fallbackBonus,
          activeStyleId: fallbackBonus[0]?.id ?? 'target',
        };
        latestStateRef.current = next;
        onSaveTryOn(next);
      })
      .finally(() => {
        window.clearTimeout(careTimeoutId);
        if (careAbortRef.current === careController) {
          careAbortRef.current = null;
        }
        if (runIdRef.current === currentRunId) {
          setIsCareLoading(false);
        }
      });
  };

  // Switch cleanly between target style and the 2 bonus styles with zero scroll reset or duplicate API calls
  const handleSelectStyleCard = (styleId: string) => {
    if (!savedTryOn || savedTryOn.activeStyleId === styleId) return;
    // Cancel any stale mid-flight preview request when switching to a bonus look
    cancelPreviewOnly();
    setActiveCareTab('daily');
    onSaveTryOn({
      ...savedTryOn,
      activeStyleId: styleId,
    });
  };

  const handleRetryPreview = () => {
    if (!selfieSlot || !referenceSlot || !savedTryOn) return;
    const currentRunId = ++runIdRef.current;
    const latestStateRef = { current: { ...savedTryOn, tryOnError: null } };
    onSaveTryOn(latestStateRef.current);
    void requestPreviewOnly(currentRunId, selfieSlot, referenceSlot, savedTryOn, latestStateRef);
  };

  const handleDownloadPreview = () => {
    if (!savedTryOn?.afterDataUrl) return;
    const link = document.createElement('a');
    link.href = savedTryOn.afterDataUrl;
    link.download = `groomos-tryon-${savedTryOn.referenceLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify('Preview saved', 'emerald');
  };

  const handleResetTryOn = () => {
    cancelInFlight();
    onSaveTryOn(null);
    setInputError(null);
  };

  // Build unified 3-style option list (Target + 2 Face-Shape Bonus Styles)
  const styleOptions = useMemo<BonusStyleOption[]>(() => {
    if (!savedTryOn) return [];
    const shape = savedTryOn.detectedFaceShape ?? SAMPLE_FACE_ASSETS[savedTryOn.gender].faceShape;
    const source = savedTryOn.faceShapeSource ?? 'manual';
    const list: BonusStyleOption[] = [];

    if (savedTryOn.fitAndCare) {
      list.push({
        id: 'target',
        isTarget: true,
        name: savedTryOn.referenceLabel,
        mapFilterTag: savedTryOn.referenceMapTag,
        shopCategory:
          savedTryOn.fitAndCare.recommendedProducts[0]?.shopCategory ??
          (savedTryOn.gender === 'women' ? 'Braids & Attachments' : "Men's Fade & Beard Gear"),
        whyItFits: savedTryOn.fitAndCare.whyAndSuggestions,
        faceShapeSource: source,
        fitAndCare: savedTryOn.fitAndCare,
      });
    }

    const bonus =
      savedTryOn.bonusStyles && savedTryOn.bonusStyles.length > 0
        ? savedTryOn.bonusStyles
        : savedTryOn.fitAndCare
        ? buildBonusFaceShapeStyles(shape, savedTryOn.gender, savedTryOn.referenceMapTag, source)
        : [];

    list.push(...bonus);
    return list;
  }, [savedTryOn]);

  const activeStyleOption = useMemo(() => {
    if (styleOptions.length === 0) return null;
    const id = savedTryOn?.activeStyleId ?? styleOptions[0].id;
    return styleOptions.find((item) => item.id === id) ?? styleOptions[0];
  }, [styleOptions, savedTryOn?.activeStyleId]);

  const rankedSalonsForActive = useMemo(() => {
    if (!activeStyleOption) return [];
    return rankSalonsForStyle(
      locations,
      activeStyleOption.mapFilterTag || activeStyleOption.name,
      userLocation,
      2
    );
  }, [locations, activeStyleOption, userLocation]);

  const isRunning = isPreviewLoading || isCareLoading;

  return (
    <div className="space-y-6">
      {/* Dual Input Card */}
      <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F4F4F5]">
          <div>
            <h2 className="text-sm font-semibold text-[#09090B]">
              Choose your portrait &amp; target style
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Get stylist notes, 2 bonus face-shape matches, and a humidity-ready care guide.
            </p>
          </div>
          {savedTryOn && (
            <button
              type="button"
              onClick={handleResetTryOn}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              New Try-On
            </button>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Your Photo */}
          <div className="flex flex-col space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#09090B]">Your photo</span>
              <button
                type="button"
                onClick={handleUseSampleSelfie}
                disabled={isRunning}
                className="inline-flex min-h-[34px] items-center gap-1 text-xs font-medium text-[#71717A] hover:text-[#09090B] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Use Sample
              </button>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] aspect-[4/3]">
              {isCameraOpen ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    aria-label="Live camera preview for try-on"
                    className="h-full w-full object-cover -scale-x-100"
                  />
                  <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        stopCameraStream();
                        setIsCameraOpen(false);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#09090B]/85 px-3.5 py-2 text-xs font-medium text-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureSelfie}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#09090B] shadow-md"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      Capture
                    </button>
                  </div>
                </>
              ) : selfieSlot ? (
                <>
                  <img
                    src={selfieSlot.compressed.dataUrl}
                    alt="Selected portrait"
                    className="h-full w-full bg-[#F4F4F5] object-cover object-top"
                  />
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/80 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
                    <span className="truncate font-medium">{selfieSlot.label}</span>
                    <span className="text-[#34D399] font-medium shrink-0">Ready</span>
                  </div>
                </>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center p-5 text-center">
                  <Camera className="h-6 w-6 text-[#71717A]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-[#09090B]">
                    Add a front-facing photo
                  </p>
                  <p className="mt-1 text-xs text-[#71717A]">
                    Even daylight keeps skin tone and hairline clear.
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={requestCamera}
                disabled={isRunning}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Take Photo</span>
              </button>

              <input
                ref={selfieInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleSelfieUpload}
                disabled={isRunning}
                className="sr-only"
                id="tryon-selfie-upload"
              />
              <button
                type="button"
                onClick={requestUpload}
                disabled={isRunning}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 shrink-0 text-[#71717A]" aria-hidden="true" />
                <span>Upload Selfie</span>
              </button>
            </div>

            <p className="text-[11px] text-[#71717A]">
              Analyzed instantly, never stored. EXIF stripped on-device.
            </p>

            {consentAction && (
              <div
                role="dialog"
                aria-label="Photo privacy consent"
                className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-2.5"
              >
                <div className="flex items-start gap-2 text-xs">
                  <ShieldCheck className="h-4 w-4 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-[#71717A] leading-relaxed">
                    Location and camera metadata are removed on your device before analysis. Photos
                    are never saved on our servers.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={confirmConsent}
                    className="min-h-[40px] flex-1 rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Agree &amp; Continue
                  </button>
                  <button
                    type="button"
                    onClick={() => setConsentAction(null)}
                    className="min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#71717A]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Style Reference */}
          <div className="flex flex-col space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#09090B]">Style reference</span>
              <div>
                <input
                  ref={refInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleReferenceUpload}
                  disabled={isRunning}
                  className="sr-only"
                  id="tryon-reference-upload"
                />
                <label
                  htmlFor="tryon-reference-upload"
                  className={`inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#09090B] hover:text-[#71717A] whitespace-nowrap ${
                    isRunning ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload photo
                </label>
              </div>
            </div>

            {referenceSlot && !referenceSlot.presetId ? (
              <div className="relative overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] aspect-[4/3]">
                <img
                  src={referenceSlot.compressed.dataUrl}
                  alt="Custom style reference"
                  className="h-full w-full object-cover object-top"
                />
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/80 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
                  <span className="truncate font-medium">{referenceSlot.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      cancelInFlight();
                      setReferenceSlot(null);
                    }}
                    className="text-white/90 hover:text-white underline text-[11px]"
                  >
                    Change
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {STYLE_TRYON_PRESETS.map((preset) => {
                  const selected = referenceSlot?.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => void handleSelectPreset(preset)}
                      disabled={isRunning}
                      aria-pressed={selected}
                      className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-colors bg-white ${
                        selected
                          ? 'border-[#09090B] ring-1 ring-[#09090B]'
                          : 'border-[#E4E4E7] hover:border-[#09090B]/40'
                      }`}
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F4F4F5]">
                        <img
                          src={preset.image}
                          alt={preset.name}
                          className="h-full w-full object-cover object-top"
                        />
                        {selected && (
                          <span className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#09090B] text-white">
                            <Check className="h-3 w-3" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                      <div className="p-2.5">
                        <p className="truncate text-xs font-semibold text-[#09090B]">
                          {preset.name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#71717A]">
                          {preset.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Optional Face-Shape Override + Run CTA */}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-t border-[#F4F4F5] pt-4">
          <div className="w-full sm:w-56">
            <label
              htmlFor="tryon-face-override"
              className="block text-[11px] font-medium text-[#71717A] mb-1"
            >
              Face shape (for 2 bonus matches)
            </label>
            <select
              id="tryon-face-override"
              value={manualFaceOverride}
              onChange={(e) => setManualFaceOverride(e.target.value as FaceShape | 'auto')}
              className="w-full min-h-[42px] rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-xs font-medium text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
            >
              <option value="auto">Auto-detect from photo</option>
              {FACE_SHAPES.map((shape) => (
                <option key={shape} value={shape}>
                  Manual: {shape}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleRunTryOn}
            disabled={!selfieSlot || !referenceSlot}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#09090B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isRunning ? 'Analyzing...' : 'Build Style & Care Guide'}</span>
          </button>
        </div>

        {inputError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[#DC2626]/25 bg-[#DC2626]/5 p-3.5 text-xs"
          >
            <div className="flex items-start gap-2 text-[#DC2626]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="font-medium leading-relaxed">{inputError}</p>
            </div>
          </div>
        )}
      </div>

      {/* Results Area */}
      {savedTryOn && (
        <div className="space-y-5">
          {/* Compact Location Bar for Live GPS or Saved Abuja Area */}
          <LocationContextBar
            userLocation={userLocation}
            onChangeLocation={onChangeLocation}
            compact
          />

          {/* Swipeable / Tappable 3-Card Deck: Target + 2 Face-Shape-Matched Bonus Styles */}
          {styleOptions.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#09090B]">
                    Your 3-pick style deck
                  </h3>
                  <p className="mt-0.5 text-[11px] font-medium text-[#71717A] tabular-nums">
                    {savedTryOn.faceShapeSource === 'gemini' && savedTryOn.faceConfidence
                      ? `Vision Scan · ${savedTryOn.detectedFaceShape ?? 'Oval'} (${formatPercent(
                          savedTryOn.faceConfidence
                        )})`
                      : `Manual Override · ${savedTryOn.detectedFaceShape ?? 'Oval'}`}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setIsAskFriendOpen(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap"
                >
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Ask a Friend</span>
                </button>
              </div>

              <div
                role="tablist"
                aria-label="Compare target and bonus styles"
                className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible"
              >
                {styleOptions.map((option, idx) => {
                  const isActive = activeStyleOption?.id === option.id;
                  const commitment = assignCommitmentTier(idx, option.isTarget);
                  const isSaved = savedLooks.some(
                    (l) => l.name.toLowerCase() === option.name.toLowerCase()
                  );
                  const faceShapeVal =
                    savedTryOn.detectedFaceShape ?? SAMPLE_FACE_ASSETS[savedTryOn.gender].faceShape;

                  return (
                    <div
                      key={option.id}
                      role="tab"
                      tabIndex={0}
                      aria-selected={isActive}
                      onClick={() => handleSelectStyleCard(option.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectStyleCard(option.id);
                        }
                      }}
                      className={`snap-start shrink-0 w-[82%] sm:w-auto cursor-pointer flex flex-col justify-between rounded-2xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#09090B] ${
                        isActive
                          ? 'border-[#09090B] bg-[#09090B] text-white'
                          : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]/40'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`font-semibold whitespace-nowrap ${
                              isActive ? 'text-[#34D399]' : 'text-[#059669]'
                            }`}
                          >
                            {commitment}
                          </span>
                          <span
                            className={`tabular-nums font-semibold shrink-0 ${
                              isActive ? 'text-white' : 'text-[#09090B]'
                            }`}
                          >
                            {option.fitAndCare.matchScore}/100
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold leading-snug">
                          {option.name}
                        </p>
                        <p
                          className={`mt-0.5 text-[11px] ${
                            isActive ? 'text-white/70' : 'text-[#71717A]'
                          }`}
                        >
                          {option.isTarget ? 'Target style' : `Bonus 0${idx}`} ·{' '}
                          {formatSourceBadgeLabel(option.faceShapeSource)}
                        </p>
                        <p
                          className={`mt-1.5 text-[11px] leading-relaxed line-clamp-2 ${
                            isActive ? 'text-white/80' : 'text-[#71717A]'
                          }`}
                        >
                          {option.whyItFits}
                        </p>
                      </div>

                      <div
                        className={`mt-3 pt-2.5 border-t flex items-center justify-between gap-2 text-[11px] ${
                          isActive
                            ? 'border-white/15 text-white/85'
                            : 'border-[#F4F4F5] text-[#52525B]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSaveLook({
                              id: option.id,
                              name: option.name,
                              mapFilterTag: option.mapFilterTag,
                              shopCategory: option.shopCategory,
                              estimatedPriceNgn: option.estimatedPriceNgn,
                              faceShape: faceShapeVal,
                              faceShapeSource: option.faceShapeSource,
                              commitmentTier: commitment,
                              whyItFits: option.whyItFits,
                              savedAtIso: new Date().toISOString(),
                            });
                          }}
                          aria-pressed={isSaved}
                          className={`inline-flex min-h-[32px] items-center gap-1 font-medium transition-colors whitespace-nowrap ${
                            isSaved
                              ? isActive
                                ? 'text-[#34D399]'
                                : 'text-[#059669]'
                              : isActive
                              ? 'text-white/80 hover:text-white'
                              : 'text-[#71717A] hover:text-[#09090B]'
                          }`}
                        >
                          <Bookmark
                            className="h-3.5 w-3.5"
                            fill={isSaved ? 'currentColor' : 'none'}
                            aria-hidden="true"
                          />
                          <span>{isSaved ? 'Saved' : 'Save'}</span>
                        </button>

                        {option.estimatedPriceNgn ? (
                          <span className="font-semibold tabular-nums">
                            {formatNaira(option.estimatedPriceNgn)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Style Fit & Custom Care Guide */}
          {isCareLoading && !activeStyleOption ? (
            <div
              role="status"
              aria-live="polite"
              className="grid grid-cols-1 gap-5 lg:grid-cols-12 animate-pulse"
            >
              <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-4">
                <div className="h-3 w-36 rounded bg-[#F4F4F5]" />
                <div className="h-9 w-24 rounded bg-[#E4E4E7]" />
                <div className="h-20 w-full rounded-xl bg-[#F4F4F5]" />
              </div>
              <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-4">
                <div className="h-5 w-48 rounded bg-[#E4E4E7]" />
                <div className="h-10 w-full rounded-xl bg-[#F4F4F5]" />
                <div className="h-24 w-full rounded-xl bg-[#F4F4F5]" />
              </div>
            </div>
          ) : activeStyleOption ? (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4F4F5] pb-4">
                  <div>
                    <p className="text-xs font-medium text-[#71717A]">
                      {activeStyleOption.isTarget ? 'Target style assessment' : 'Bonus match assessment'}
                    </p>
                    <h3 className="mt-0.5 text-base font-semibold text-[#09090B]">
                      {activeStyleOption.name}
                    </h3>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="text-3xl font-bold text-[#09090B] tabular-nums">
                        {activeStyleOption.fitAndCare.matchScore}
                      </span>
                      <span className="text-sm font-medium text-[#71717A] tabular-nums">/100</span>
                    </div>
                  </div>
                  {(() => {
                    const tone = getVerdictBadgeTone(activeStyleOption.fitAndCare.verdict);
                    return (
                      <span className={`text-xs font-semibold ${tone.text}`}>
                        {activeStyleOption.fitAndCare.verdict}
                      </span>
                    );
                  })()}
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#09090B]">What to tell your stylist</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#52525B]">
                    {activeStyleOption.fitAndCare.whyAndSuggestions}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const activeIdx = styleOptions.findIndex(
                        (item) => item.id === activeStyleOption.id
                      );
                      setActiveReceipt(
                        buildBarberReceiptData({
                          option: activeStyleOption,
                          commitmentTier: assignCommitmentTier(
                            Math.max(0, activeIdx),
                            activeStyleOption.isTarget
                          ),
                          faceShape:
                            savedTryOn.detectedFaceShape ??
                            SAMPLE_FACE_ASSETS[savedTryOn.gender].faceShape,
                          gender: savedTryOn.gender,
                          closestSalon: rankedSalonsForActive[0],
                        })
                      );
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                  >
                    <ReceiptText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Barber Receipt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onBookLook(activeStyleOption.mapFilterTag)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] whitespace-nowrap"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>See on Map</span>
                  </button>
                  <a
                    href={buildTryOnWhatsAppUrl(activeStyleOption.name, activeStyleOption.fitAndCare)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA] whitespace-nowrap"
                  >
                    <Share2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Share Brief</span>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#F4F4F5]">
                    <h3 className="text-sm font-semibold text-[#09090B]">
                      {activeCity} hair care &amp; grow-out
                    </h3>
                    <span className="font-mono text-xs font-medium text-[#059669] tabular-nums">
                      {activeStyleOption.fitAndCare.hairCareRoutine.expectedLifespan}
                    </span>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Hair care schedule"
                    className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-[#F4F4F5] p-1"
                  >
                    {(
                      [
                        { id: 'daily', label: 'Daily' },
                        { id: 'night', label: 'Night' },
                        { id: 'wash', label: 'Wash' },
                      ] as Array<{ id: CareTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeCareTab === tab.id}
                        onClick={() => setActiveCareTab(tab.id)}
                        className={`min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          activeCareTab === tab.id
                            ? 'bg-white text-[#09090B] shadow-sm'
                            : 'text-[#71717A] hover:text-[#09090B]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-4 min-h-[70px]">
                    {activeCareTab === 'daily' && (
                      <p className="text-sm leading-relaxed text-[#52525B]">
                        {activeStyleOption.fitAndCare.hairCareRoutine.daily}
                      </p>
                    )}
                    {activeCareTab === 'night' && (
                      <p className="text-sm leading-relaxed text-[#52525B]">
                        {activeStyleOption.fitAndCare.hairCareRoutine.nighttime}
                      </p>
                    )}
                    {activeCareTab === 'wash' && (
                      <p className="text-sm leading-relaxed text-[#52525B]">
                        {activeStyleOption.fitAndCare.hairCareRoutine.washAndRefresh}
                      </p>
                    )}
                  </div>

                  {/* Abuja Weather Grow-Out Checkpoints */}
                  <div className="mt-4 pt-4 border-t border-[#F4F4F5] space-y-2.5">
                    <p className="text-xs font-semibold text-[#09090B]">
                      Grow-out checkpoints
                    </p>
                    <div className="divide-y divide-[#F4F4F5]">
                      {buildGrowOutTimeline(activeStyleOption.name, savedTryOn.gender).map(
                        (checkpoint) => (
                          <div key={checkpoint.phase} className="py-2 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#09090B]">
                                {checkpoint.phase}
                              </span>
                              <span className="text-[#71717A] tabular-nums whitespace-nowrap">
                                {checkpoint.timingLabel}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#71717A]">
                              {checkpoint.tip}
                            </p>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* 1-Tap Touch-Up Reminder Cadence */}
                {(() => {
                  const topSalon = rankedSalonsForActive[0];
                  const cadence = getDefaultTouchUpCadence(
                    activeStyleOption.name,
                    savedTryOn.gender
                  );
                  const existingReminder = topSalon
                    ? reminders.find(
                        (r) =>
                          r.shopId === topSalon.shop.id &&
                          r.serviceId === topSalon.matchedServiceId
                      )
                    : undefined;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const targetShop = topSalon?.shop ?? locations[0];
                        const targetServiceId =
                          topSalon?.matchedServiceId ?? targetShop.services[0].id;
                        onAddReminder(
                          computeTouchUpReminder({
                            styleName: activeStyleOption.name,
                            shopId: targetShop.id,
                            shopName: targetShop.name,
                            serviceId: targetServiceId,
                            gender: savedTryOn.gender,
                          })
                        );
                      }}
                      className={`inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        existingReminder
                          ? 'border-[#059669]/40 bg-[#059669]/5 text-[#059669]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:border-[#09090B]'
                      }`}
                    >
                      {existingReminder ? (
                        <>
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="tabular-nums">
                            Reminded · {existingReminder.dueDateLabel}
                          </span>
                        </>
                      ) : (
                        <>
                          <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Remind Me for Touch-Up ({cadence.label})</span>
                        </>
                      )}
                    </button>
                  );
                })()}
              </div>
            </div>
          ) : null}

          {savedTryOn.fitError && (
            <div
              role="status"
              className="rounded-xl border border-[#D97706]/35 bg-[#D97706]/5 px-4 py-3 text-xs text-[#92400E]"
            >
              {savedTryOn.fitError}
            </div>
          )}

          {/* Closest Matching Salons for the Active Style */}
          {rankedSalonsForActive.length > 0 && activeStyleOption && (
            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#09090B]">
                    Closest studios for {activeStyleOption.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Ranked from {userLocation.label}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {rankedSalonsForActive.map((match) => (
                  <div
                    key={`${activeStyleOption.id}-${match.shop.id}`}
                    className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                        {match.isSpecialtyMatch && (
                          <span className="font-semibold text-[#059669]">Specialty match</span>
                        )}
                        <span className="text-[#71717A]">
                          {match.distanceKm.toFixed(1)} km
                        </span>
                        <span className="inline-flex items-center gap-0.5 text-[#71717A]">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {match.travelMin} min
                        </span>
                      </div>
                      <h4 className="text-sm font-semibold text-[#09090B]">{match.shop.name}</h4>
                      <p className="text-xs text-[#71717A] tabular-nums">
                        {match.shop.district} · From{' '}
                        <strong className="text-[#09090B]">
                          {formatNaira(match.startingPriceNgn)}
                        </strong>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onBookStyleHere(
                          match.shop.id,
                          match.matchedServiceId,
                          match.matchedServiceName
                        )
                      }
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                    >
                      Book This Style Here
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Independent Visual Preview Panel */}
          <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#F4F4F5]">
              <div>
                <p className="text-xs font-medium text-[#71717A]">
                  Visual preview · {savedTryOn.referenceLabel}
                </p>
                <h3 className="mt-0.5 text-base font-semibold text-[#09090B]">
                  Before &amp; After
                </h3>
              </div>

              {savedTryOn.afterDataUrl && (
                <button
                  type="button"
                  onClick={handleDownloadPreview}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download
                </button>
              )}
            </div>

            <div className="mt-5">
              {savedTryOn.afterDataUrl ? (
                <BeforeAfterSlider
                  beforeSrc={savedTryOn.beforeDataUrl}
                  afterSrc={savedTryOn.afterDataUrl}
                />
              ) : isPreviewLoading ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="mx-auto max-w-md aspect-[3/4] rounded-2xl bg-[#F4F4F5] animate-pulse flex flex-col items-center justify-center p-6 text-center gap-2"
                >
                  <Sparkles className="h-6 w-6 text-[#A1A1AA]" aria-hidden="true" />
                  <p className="text-xs font-medium text-[#71717A]">
                    Checking visual preview availability...
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div
                    role="status"
                    className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E4E4E7] text-[#52525B]">
                        <ImageOff className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-[#09090B]">Preview Unavailable</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#71717A]">
                          {savedTryOn.tryOnError ||
                            'Photo rendering is unavailable right now. Your personalized style match and care guide are ready above.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleRetryPreview}
                      disabled={!selfieSlot || !referenceSlot || isPreviewLoading}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Retry Preview
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3 max-w-lg mx-auto">
                    <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA]">
                      <div className="aspect-[3/4]">
                        <img
                          src={savedTryOn.beforeDataUrl}
                          alt="Your uploaded portrait"
                          className="h-full w-full object-cover object-top"
                        />
                      </div>
                      <p className="px-3 py-2 text-xs font-medium text-[#09090B] border-t border-[#F4F4F5] bg-white truncate">
                        Your photo
                      </p>
                    </div>
                    {referenceSlot && (
                      <div className="overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA]">
                        <div className="aspect-[3/4]">
                          <img
                            src={referenceSlot.compressed.dataUrl}
                            alt={savedTryOn.referenceLabel}
                            className="h-full w-full object-cover object-top"
                          />
                        </div>
                        <p className="px-3 py-2 text-xs font-medium text-[#09090B] border-t border-[#F4F4F5] bg-white truncate">
                          {savedTryOn.referenceLabel}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Care Kit Strip for Active Style */}
          {activeStyleOption && (
            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Kit to keep {activeStyleOption.name} fresh
                </h3>
                <p className="mt-0.5 text-xs text-[#71717A]">
                  Jump straight to verified {activeCity} stockists.
                </p>
              </div>

              <div className="divide-y divide-[#F4F4F5]">
                {activeStyleOption.fitAndCare.recommendedProducts.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#71717A]">{item.shopCategory}</p>
                      <h4 className="text-sm font-semibold text-[#09090B] truncate">{item.name}</h4>
                      <p className="mt-0.5 text-xs text-[#71717A] line-clamp-2">{item.purpose}</p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onShopCategory(item.shopCategory, item.name)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] whitespace-nowrap shrink-0"
                    >
                      <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Shop</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Verified Look Examples Strip */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Verified Look Examples
                </h3>
                <p className="text-xs text-[#71717A]">
                  Recent {activeCity} studio finishes with 1-tap booking
                </p>
              </div>
            </div>
            <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1 sm:grid sm:grid-cols-3 sm:overflow-visible">
              {buildVerifiedLookExamples(savedTryOn.gender, locations, userLocation).map((look) => (
                <article
                  key={look.id}
                  className="snap-start shrink-0 w-[76%] sm:w-auto rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div className="aspect-[4/3] bg-[#F4F4F5] overflow-hidden">
                      <img
                        src={look.image}
                        alt={`${look.styleName} at ${look.studioName}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                    </div>
                    <div className="p-3.5 space-y-1">
                      <p className="text-[11px] text-[#71717A] truncate">
                        {look.district} · {look.faceShapeTag}
                      </p>
                      <h4 className="text-sm font-semibold text-[#09090B] truncate">
                        {look.styleName}
                      </h4>
                      <p className="text-xs text-[#52525B] truncate">{look.studioName}</p>
                    </div>
                  </div>
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-[#F4F4F5] flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#09090B] tabular-nums">
                      {formatNaira(look.priceNgn)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onBookStyleHere(look.shopId, look.serviceId, look.styleName)
                      }
                      className="inline-flex min-h-[36px] items-center rounded-lg bg-[#09090B] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                    >
                      Book Look
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 9:16 Barber Receipt Share Modal */}
      <BarberReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
        onNotify={onNotify}
      />

      {/* Ask a Friend Co-Sign Comparison Modal */}
      {savedTryOn && (
        <AskFriendModal
          isOpen={isAskFriendOpen}
          onClose={() => setIsAskFriendOpen(false)}
          options={styleOptions}
          faceShape={
            savedTryOn.detectedFaceShape ?? SAMPLE_FACE_ASSETS[savedTryOn.gender].faceShape
          }
          source={savedTryOn.faceShapeSource ?? 'manual'}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
