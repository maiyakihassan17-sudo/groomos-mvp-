import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  Loader2,
  MapPin,
  MessageCircle,
  RefreshCw,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  AdCampaign,
  BarberReceiptPayload,
  BonusStyleOption,
  CustomerPreferencesRecord,
  FaceShape,
  Gender,
  HairGoal,
  ProductItem,
  SavedLookItem,
  SavedScanResult,
  SavedTryOnResult,
  ScanErrorKind,
  ScanSubMode,
  ShopCategory,
  ShopLocation,
  StyleRecommendation,
  TouchUpReminder,
  UserLocationContext,
  VisionAnalysisResponse,
} from '../types/groomos';
import { SAMPLE_FACE_ASSETS } from '../data/seedData';
import {
  formatNaira,
  mapVisionResponseToAnalysis,
  matchSponsoredAdForScan,
} from '../utils/groomLogic';
import {
  formatDurationLabel,
  formatPercent,
  sanitizeConsumerMessage,
} from '../utils/formatters';
import {
  computeAllInEstimate,
  rankSalonsForStyle,
  resolveActiveCityName,
} from '../utils/locationLogic';
import {
  assignCommitmentTier,
  buildBarberReceiptData,
  buildWhatsAppBookingQuoteUrl,
} from '../utils/shareAndRetention';
import { apiFetch, readJsonSafely } from '../utils/apiClient';
import {
  runPortraitScan,
  type FaceShape as ScanFaceShape,
} from '../lib/scan-client';
import {
  buildRetakeGuidance,
  type RetakeGuidance,
} from '../hooks/usePortraitScan';
import {
  buildRetakePrompt,
  buildThreeCardStyleDeck,
  classifyScanErrorKind,
  getDefaultHairGoalForGender,
  normalizeConfidenceRatio,
  ratioToConfidencePct,
  resolveStylePreviewImage,
  saveGuestFaceShapeDraft,
} from '../utils/faceShapeStore';
import { trackEvent } from '../utils/telemetry';
import {
  captureVideoFrameToJpeg,
  compressFileToJpeg,
  fetchUrlToCompressedJpeg,
} from '../utils/imageUtils';
import { BeforeAfterSlider } from './BeforeAfterSlider';
import { GlowUpTimingPill } from './GlowUpTimingPill';
import { TryOnStyleView } from './TryOnStyleView';
import { VerifiedLooksHome } from './VerifiedLooksHome';
import { ReverseStyleMatchView } from './ReverseStyleMatchView';
import { GroomingLaneToggle } from './GroomingLaneToggle';
import { FaceScanControls, FaceScanStencilOverlay } from './FaceScanStencilOverlay';
import { AskFriendModal } from './AskFriendModal';
import { BarberReceiptModal } from './BarberReceiptModal';
import {
  analyzePortraitCanvasLighting,
  computeBlendedShapeLeans,
  formatBlendedShapeLeansLabel,
  HEADWEAR_CUE_META,
  type HeadwearFramingCue,
  type LightingFramingReport,
  type StencilOption,
} from '../utils/hybridFaceGeometry';
import { matchCareKitForStyle } from '../utils/monetizationAndTiming';
import {
  buildStyleFitSpecCard,
  filterCareKitsForLane,
  filterSalonsForLane,
  formatLaneLabel,
  genderToLane,
  laneToGender,
  laneToHairContext,
  resolveEffectiveGroomingLane,
  type GroomingLane,
} from '../utils/groomingLane';

interface StyleScanViewProps {
  subMode: ScanSubMode;
  onChangeSubMode: (mode: ScanSubMode) => void;
  gender: Gender;
  onChangeGender: (g: Gender) => void;
  groomingLane?: GroomingLane;
  groomingLaneExplicit?: boolean;
  onChangeGroomingLane?: (lane: GroomingLane) => void;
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
  registeredPreferences?: CustomerPreferencesRecord | null;
  onRegisterFaceShape?: (update: {
    faceShape: FaceShape;
    confidenceRatio: number;
    source: 'gemini' | 'manual';
    lastScannedAt: string;
    gender: Gender;
    groomingLane?: GroomingLane;
  }) => void;
  onFindStylists: (styleTag: string) => void;
  onBookStyleHere: (shopId: string, serviceId: string, styleName: string) => void;
  onShopStyleNeeds: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onSponsoredClick: (campaignId: string, category: Exclude<ShopCategory, 'All'>) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
  products?: ProductItem[];
  creatorRef?: string | null;
  onAddToCart?: (product: ProductItem) => void;
}

interface PreviewEntry {
  status: 'loading' | 'ready' | 'fallback';
  afterDataUrl?: string;
  note?: string;
  capacityUnavailable?: boolean;
}

export const StyleScanView: React.FC<StyleScanViewProps> = ({
  subMode,
  onChangeSubMode,
  gender,
  onChangeGender,
  groomingLane: propGroomingLane,
  groomingLaneExplicit = false,
  onChangeGroomingLane,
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
  registeredPreferences,
  onRegisterFaceShape,
  onFindStylists,
  onBookStyleHere,
  onShopStyleNeeds,
  onSponsoredClick,
  onNotify,
  products = [],
  creatorRef = null,
  onAddToCart,
}) => {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [stencil, setStencil] = useState<StencilOption>('Oval');
  const [activeCue, setActiveCue] = useState<HeadwearFramingCue | null>(null);
  const [lightingReport, setLightingReport] = useState<LightingFramingReport | null>(null);
  const [showAskFriend, setShowAskFriend] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<BarberReceiptPayload | null>(null);
  const [explicitLaneOverride, setExplicitLaneOverride] = useState<GroomingLane | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanErrorKind, setScanErrorKind] = useState<ScanErrorKind | null>(null);
  const [retakeGuidance, setRetakeGuidance] = useState<RetakeGuidance>({
    needsRetake: false,
    headline: '',
    tips: [],
  });
  const [photoImgFailed, setPhotoImgFailed] = useState(false);
  const [consentAction, setConsentAction] = useState<'camera' | 'upload' | null>(null);
  const [hasConsented, setHasConsented] = useState(false);
  const [activeRecId, setActiveRecId] = useState<string | null>(null);
  const [previewMap, setPreviewMap] = useState<Record<string, PreviewEntry>>({});
  const [lastScannedPayload, setLastScannedPayload] = useState<{
    base64: string;
    mimeType: 'image/jpeg';
    dataUrl: string;
  } | null>(null);
  const [pendingRetryPayload, setPendingRetryPayload] = useState<{
    base64: string;
    mimeType: 'image/jpeg';
    dataUrl: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewCapacityDownRef = useRef(false);
  const requestSeqRef = useRef(0);

  const sampleAsset = SAMPLE_FACE_ASSETS[gender];
  const activeCity = resolveActiveCityName(userLocation);

  const cancelInFlight = () => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
    }
    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
      previewAbortRef.current = null;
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

  const requestLookPreview = async (
    rec: StyleRecommendation,
    selfieBase64: string,
    selfieMimeType: 'image/jpeg',
    targetGender: Gender
  ) => {
    const existing = previewMap[rec.id];
    if (existing?.status === 'ready' || existing?.status === 'loading') return;

    if (previewCapacityDownRef.current) {
      setPreviewMap((prev) => ({
        ...prev,
        [rec.id]: {
          status: 'fallback',
          capacityUnavailable: true,
          note: 'Comparing your portrait side-by-side with this matched style.',
        },
      }));
      return;
    }

    if (previewAbortRef.current) {
      previewAbortRef.current.abort();
    }
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setPreviewMap((prev) => ({
      ...prev,
      [rec.id]: { status: 'loading' },
    }));

    const timeoutId = window.setTimeout(() => controller.abort(), 35000);
    try {
      const refImageUrl = resolveStylePreviewImage(rec.styleTag || rec.name, targetGender);
      const refCompressed = await fetchUrlToCompressedJpeg(refImageUrl, 1024, 0.84);

      const response = await apiFetch('/api/virtual-tryon', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          selfieBase64,
          selfieMimeType,
          referenceBase64: refCompressed.base64,
          referenceMimeType: refCompressed.mimeType,
          gender: targetGender,
        }),
      });

      const safe = await readJsonSafely<{ previewDataUrl?: string; error?: string; code?: string }>(
        response,
        'Showing style reference side-by-side.'
      );

      if (previewAbortRef.current !== controller) return;

      if (safe.ok && safe.data?.previewDataUrl) {
        setPreviewMap((prev) => ({
          ...prev,
          [rec.id]: { status: 'ready', afterDataUrl: safe.data!.previewDataUrl },
        }));
      } else {
        const capacityUnavailable =
          safe.status === 429 ||
          safe.status === 503 ||
          safe.errorCode === 'PREVIEW_CAPACITY_UNAVAILABLE';
        if (capacityUnavailable) {
          previewCapacityDownRef.current = true;
        }
        setPreviewMap((prev) => ({
          ...prev,
          [rec.id]: {
            status: 'fallback',
            capacityUnavailable,
            note: 'Comparing your portrait side-by-side with this matched style.',
          },
        }));
      }
    } catch {
      if (previewAbortRef.current !== controller) return;
      setPreviewMap((prev) => ({
        ...prev,
        [rec.id]: {
          status: 'fallback',
          note: 'Showing your photo alongside this recommended style.',
        },
      }));
    } finally {
      window.clearTimeout(timeoutId);
      if (previewAbortRef.current === controller) {
        previewAbortRef.current = null;
      }
    }
  };

  const toTitleFaceShape = (raw: ScanFaceShape): FaceShape =>
    (raw.charAt(0).toUpperCase() + raw.slice(1)) as FaceShape;

  const runServerAnalysis = async (
    base64: string,
    mimeType: 'image/jpeg',
    previewDataUrl: string
  ) => {
    cancelInFlight();
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();
    activeAbortRef.current = controller;

    const autoGoal = getDefaultHairGoalForGender(gender);
    setIsAnalyzing(true);
    setScanError(null);
    setScanErrorKind(null);
    setRetakeGuidance({ needsRetake: false, headline: '', tips: [] });
    setPreviewMap({});
    setPendingRetryPayload({ base64, mimeType, dataUrl: previewDataUrl });
    trackEvent('scan_started', undefined, { gender, hairGoal: autoGoal });

    // Zero-quota on-device lighting/framing pre-check before calling /api/scan
    void analyzePortraitCanvasLighting(previewDataUrl).then((report) => {
      if (seq === requestSeqRef.current && report) {
        setLightingReport(report);
      }
    });

    const timeoutId = window.setTimeout(() => controller.abort(), 24000);

    try {
      const forcedLane =
        explicitLaneOverride ?? (groomingLaneExplicit ? propGroomingLane : undefined) ?? undefined;
      const result = await runPortraitScan({
        preparedBase64: base64,
        preparedMime: mimeType,
        hairContext:
          propGroomingLane
            ? laneToHairContext(propGroomingLane)
            : registeredPreferences?.hairContext ?? laneToHairContext(genderToLane(gender)),
        groomingLane:
          forcedLane ?? propGroomingLane ?? registeredPreferences?.groomingLane ?? undefined,
        explicitLaneOverride: forcedLane,
        signal: controller.signal,
      });

      // Ignore stale responses or aborted scans
      if (seq !== requestSeqRef.current || activeAbortRef.current !== controller) {
        return;
      }

      if (!result.ok) {
        if (result.code === 'SCAN_CANCELLED') {
          setScanErrorKind('timeout');
          setScanError('Analysis took too long. Tap Try Again with even lighting.');
          return;
        }
        const kind = classifyScanErrorKind(result.status, result.code);
        setScanErrorKind(kind);
        const guidance = buildRetakeGuidance(result.quality_flags ?? [], 0, false);
        if (kind === 'low_confidence' || kind === 'framing_failed') {
          setRetakeGuidance(guidance);
          setScanError(buildRetakePrompt(result.message));
        } else {
          setScanError(
            sanitizeConsumerMessage(
              result.message || '',
              'Could not analyze this photo right now. Please try again in brighter light.'
            )
          );
        }
        return;
      }

      const confidenceRatio = normalizeConfidenceRatio(result.confidence);
      const confidencePct = ratioToConfidencePct(confidenceRatio);
      const guidance = buildRetakeGuidance(
        result.quality_flags ?? [],
        confidenceRatio,
        result.auto_committed
      );
      setRetakeGuidance(guidance);

      if (!result.auto_committed || guidance.needsRetake) {
        // Honest confidence gating (< 0.80): surface FLAG_COPY tips without overwriting saved shape
        setScanErrorKind(result.quality_flags.length > 0 ? 'framing_failed' : 'low_confidence');
        setScanError(
          buildRetakePrompt(
            guidance.tips[0] ||
              `Confidence was ${confidencePct}%. Move to brighter light and center your face.`
          )
        );
        return;
      }

      const titleShape = toTitleFaceShape(result.face_shape);
      const rawStyles =
        Array.isArray(result.recommended_styles) && result.recommended_styles.length > 0
          ? result.recommended_styles
          : [];
      if (rawStyles.length === 0) {
        setScanErrorKind('malformed_response');
        setScanError(
          buildRetakePrompt('Could not read face structure clearly. Please retake in brighter light.')
        );
        return;
      }

      const detectedLane = resolveEffectiveGroomingLane({
        explicitLaneOverride:
          explicitLaneOverride ?? (groomingLaneExplicit ? propGroomingLane : null),
        subjectPresentation: result.subject_presentation,
        presentationConfidence: result.presentation_confidence,
        facialHairDetected: result.facial_hair_detected,
        registeredLane:
          result.grooming_lane ?? propGroomingLane ?? registeredPreferences?.groomingLane,
        fallbackContext: gender,
      });
      const resolvedGender = laneToGender(detectedLane);
      const resolvedGoal = getDefaultHairGoalForGender(resolvedGender);

      const lastScannedAt = result.last_scanned_at || new Date().toISOString();
      const mapped = mapVisionResponseToAnalysis(
        {
          faceShape: titleShape,
          confidence: confidencePct,
          proportionSummary: result.proportion_summary,
          recommendedStyles: rawStyles,
        } as VisionAnalysisResponse,
        resolvedGender,
        resolvedGoal
      );
      mapped.groomingLane = detectedLane;
      mapped.subjectPresentation = result.subject_presentation;
      mapped.presentationConfidence = result.presentation_confidence;
      mapped.facialHairDetected = result.facial_hair_detected;
      mapped.confidenceRatio = confidenceRatio;
      mapped.framingOk = !guidance.needsRetake;
      mapped.savedToProfile = result.saved_to_profile || true;
      mapped.lastScannedAt = lastScannedAt;

      onChangeGender(resolvedGender);
      onChangeHairGoal(resolvedGoal);
      onChangeFaceShape(mapped.faceShape);
      onSaveScan({
        analysis: mapped,
        previewDataUrl,
        analyzedAtIso: lastScannedAt,
      });

      void saveGuestFaceShapeDraft({
        faceShape: mapped.faceShape,
        confidenceRatio,
        confidencePct,
        source: 'gemini',
        gender: resolvedGender,
        hairGoal: resolvedGoal,
        lastScannedAt,
      });
      onRegisterFaceShape?.({
        faceShape: mapped.faceShape,
        confidenceRatio,
        source: 'gemini',
        lastScannedAt,
        gender: resolvedGender,
        groomingLane: detectedLane,
      });

      const deck = buildThreeCardStyleDeck(mapped, resolvedGender, detectedLane);
      setActiveRecId(deck[0]?.id ?? null);
      setLastScannedPayload({ base64, mimeType, dataUrl: previewDataUrl });
      setPendingRetryPayload(null);
      setPhotoImgFailed(false);

      trackEvent('scan_completed', mapped.confidence, {
        faceShape: mapped.faceShape,
        gender: resolvedGender,
      });
      trackEvent('style_matched', deck.length, { source: 'vision' });
      onNotify(
        `Detected ${mapped.faceShape} face · ${formatLaneLabel(detectedLane)} lane`,
        'emerald'
      );

      // Automatically start visual preview for the #1 recommended style
      if (deck[0]) {
        void requestLookPreview(deck[0], base64, mimeType, resolvedGender);
      }
    } catch (err: unknown) {
      if (seq !== requestSeqRef.current || activeAbortRef.current !== controller) return;
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setScanErrorKind(isAbort ? 'timeout' : 'network');
      setScanError(
        isAbort
          ? 'Analysis took too long. Tap Try Again with even lighting.'
          : sanitizeConsumerMessage(
              err instanceof Error ? err.message : '',
              'Unable to analyze this photo right now. Please try again.'
            )
      );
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
      setScanError('Live camera is unavailable in this browser. Upload a clear selfie instead.');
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
          ? 'Camera access is turned off. Enable it in browser settings or upload a selfie.'
          : 'No camera detected. Upload a clear selfie to scan your face automatically.'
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
      setScanError('Please upload a JPG, PNG, or WebP portrait photo.');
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

  const handleTrySampleScan = async () => {
    setScanError(null);
    stopCameraStream();
    setIsCameraOpen(false);
    try {
      const compressed = await fetchUrlToCompressedJpeg(sampleAsset.image, 1024, 0.85);
      await runServerAnalysis(compressed.base64, compressed.mimeType, compressed.dataUrl);
    } catch {
      setScanError('Could not load the sample photo right now. Please upload a photo instead.');
    }
  };

  const handleNewScan = () => {
    cancelInFlight();
    stopCameraStream();
    setIsCameraOpen(false);
    setIsAnalyzing(false);
    setScanError(null);
    setScanErrorKind(null);
    setPendingRetryPayload(null);
    setLastScannedPayload(null);
    setPreviewMap({});
    setActiveRecId(null);
    setPhotoImgFailed(false);
    onSaveScan(null);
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
      setScanErrorKind(null);
      requestCameraWithConsent();
    }
  };

  const hasAutoResult = Boolean(savedScan && savedScan.analysis.source === 'gemini');
  const activeAnalysis = hasAutoResult ? savedScan!.analysis : null;

  const activeLane: GroomingLane =
    explicitLaneOverride ??
    (groomingLaneExplicit && propGroomingLane ? propGroomingLane : null) ??
    activeAnalysis?.groomingLane ??
    propGroomingLane ??
    registeredPreferences?.groomingLane ??
    genderToLane(gender);
  const activeGenderForLane: Gender = laneToGender(activeLane);

  const laneLocations = useMemo(
    () => filterSalonsForLane(locations, activeLane),
    [locations, activeLane]
  );

  const laneProducts = useMemo(
    () => filterCareKitsForLane(products, activeLane),
    [products, activeLane]
  );

  const threeCardDeck = useMemo(
    () =>
      activeAnalysis
        ? buildThreeCardStyleDeck(activeAnalysis, activeGenderForLane, activeLane)
        : [],
    [activeAnalysis, activeGenderForLane, activeLane]
  );

  const selectedRec = useMemo(() => {
    if (threeCardDeck.length === 0) return null;
    return threeCardDeck.find((item) => item.id === activeRecId) ?? threeCardDeck[0];
  }, [threeCardDeck, activeRecId]);

  const selectedPreview: PreviewEntry | undefined = selectedRec
    ? previewMap[selectedRec.id]
    : undefined;

  const selectedSpecCard = useMemo(() => {
    if (!selectedRec || !activeAnalysis) return null;
    return buildStyleFitSpecCard({
      styleName: selectedRec.name,
      faceShape: activeAnalysis.faceShape,
      lane: activeLane,
      beardDetected: activeAnalysis.facialHairDetected,
      priceNgn: selectedRec.priceNgn,
      durationLabel: selectedRec.durationLabel,
    });
  }, [selectedRec, activeAnalysis, activeLane]);

  const handleManualLaneSwitch = (nextLane: GroomingLane) => {
    setExplicitLaneOverride(nextLane);
    const nextGender = laneToGender(nextLane);
    onChangeGender(nextGender);
    onChangeGroomingLane?.(nextLane);
    if (activeAnalysis && savedScan) {
      const updatedAnalysis = {
        ...activeAnalysis,
        gender: nextGender,
        groomingLane: nextLane,
      };
      onSaveScan({
        ...savedScan,
        analysis: updatedAnalysis,
      });
      const updatedDeck = buildThreeCardStyleDeck(updatedAnalysis, nextGender, nextLane);
      setActiveRecId(updatedDeck[0]?.id ?? null);
      onRegisterFaceShape?.({
        faceShape: updatedAnalysis.faceShape,
        confidenceRatio: updatedAnalysis.confidenceRatio ?? 0.85,
        source: updatedAnalysis.source,
        lastScannedAt: updatedAnalysis.lastScannedAt ?? new Date().toISOString(),
        gender: nextGender,
        groomingLane: nextLane,
      });
    }
    onNotify(`Switched matches to ${formatLaneLabel(nextLane)} lane`, 'obsidian');
  };

  const isSavedToProfile = Boolean(
    activeAnalysis?.savedToProfile ||
      (activeAnalysis &&
        registeredPreferences?.faceShape === activeAnalysis.faceShape &&
        registeredPreferences.lastScannedAt)
  );

  const sponsoredAd = matchSponsoredAdForScan(
    campaigns,
    activeAnalysis?.gender ?? gender,
    activeAnalysis?.faceShape ?? faceShape
  );

  const handleSelectRecommendation = (rec: StyleRecommendation) => {
    setActiveRecId(rec.id);
    if (lastScannedPayload && !previewMap[rec.id]) {
      void requestLookPreview(
        rec,
        lastScannedPayload.base64,
        lastScannedPayload.mimeType,
        gender
      );
    }
  };

  return (
    <section aria-labelledby="scan-heading" className="space-y-6">
      {/* Sub-Mode Toggle & Gender Track */}
      <div className="flex flex-col gap-2.5 border-b border-[#DDD6CA] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Explore mode"
          className="flex w-full sm:w-fit items-center gap-1 overflow-x-auto rounded-xl border border-[#DDD6CA] bg-[#EAE5DC] p-1"
        >
          {(
            [
              { id: 'verified-looks', label: 'Verified' },
              { id: 'reverse-match', label: 'Screenshot' },
              { id: 'face-shape', label: 'Face Scan' },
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
                className={`min-h-[38px] flex-1 sm:flex-none shrink-0 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#181512] shadow-sm'
                    : 'text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <GroomingLaneToggle
          value={activeLane}
          onChange={(laneOpt) => {
            cancelInFlight();
            stopCameraStream();
            setIsCameraOpen(false);
            setIsAnalyzing(false);
            setExplicitLaneOverride(laneOpt);
            const nextGender = laneToGender(laneOpt);
            if (
              savedScan &&
              laneOpt !== 'unisex' &&
              savedScan.analysis.groomingLane !== laneOpt
            ) {
              const updatedAnalysis = {
                ...savedScan.analysis,
                gender: nextGender,
                groomingLane: laneOpt,
              };
              onSaveScan({ ...savedScan, analysis: updatedAnalysis });
            }
            onChangeGender(nextGender);
            onChangeGroomingLane?.(laneOpt);
            setPhotoImgFailed(false);
          }}
          ariaLabel="Grooming lane"
          size="compact"
          className="shrink-0"
        />
      </div>

      {/* Compact Page Intro */}
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-[#9A5B2A]">{activeCity} verified grooming</p>
        <h1
          id="scan-heading"
          className="mt-1 text-2xl sm:text-3xl font-bold text-[#181512] text-balance"
        >
          {subMode === 'verified-looks'
            ? `Book Verified Looks in ${activeCity}`
            : subMode === 'reverse-match'
            ? 'Screenshot-to-Book'
            : subMode === 'face-shape'
            ? 'Auto Face Scan'
            : 'Try On Any Hairstyle'}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-[#5C554E]">
          {subMode === 'verified-looks'
            ? `Real ${activeCity} studios with transparent all-in ₦ pricing, live wait times, and deposit-locked chairs.`
            : subMode === 'reverse-match'
            ? `Upload an IG or TikTok hairstyle screenshot to see realistic hair packs, all-in ${activeCity} pricing, and nearby studios.`
            : subMode === 'face-shape'
            ? `Take a photo or upload a selfie — GroomOS checks lighting on-device, reads your face shape blend, and matches styles to your lane.`
            : `Pair a portrait with a style reference to get honest stylist notes and a ${activeCity} hair care guide.`}
        </p>
      </div>

      {subMode === 'verified-looks' ? (
        <VerifiedLooksHome
          gender={activeGenderForLane}
          groomingLane={activeLane}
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
          products={products}
          creatorRef={creatorRef}
          onAddToCart={onAddToCart}
        />
      ) : !hasAutoResult && !isAnalyzing ? (
        /* Uncluttered Entry State: Just Scan with Camera OR Upload Photo + Stencil & Headwear Cues */
        <div className="mx-auto max-w-md rounded-2xl border border-[#DDD6CA] bg-white p-5 sm:p-6 shadow-sm">
          <div
            className={`relative overflow-hidden rounded-xl bg-[#EAE5DC]/60 border border-[#DDD6CA] transition-all duration-300 ${
              isCameraOpen ? 'aspect-[4/5]' : 'aspect-[4/3]'
            }`}
          >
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
                <FaceScanStencilOverlay
                  stencil={stencil}
                  isAnalyzing={false}
                  overMedia
                  lightingReport={lightingReport}
                />
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 z-10">
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraStream();
                      setIsCameraOpen(false);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#181512]/85 px-3.5 py-2 text-xs font-medium text-[#F5F2EC] backdrop-blur-sm"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureSelfie}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#9A5B2A] px-5 py-2 text-xs font-semibold text-white shadow-md hover:bg-[#824B22] transition-colors"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Capture &amp; Scan
                  </button>
                </div>
              </>
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DDD6CA] bg-white/90 text-[#9A5B2A] shadow-sm">
                  <Camera className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="mt-3.5 text-base font-semibold text-[#181512]">
                  Scan your face automatically
                </h2>
                <p className="mt-1.5 max-w-[260px] text-xs leading-relaxed text-[#5C554E]">
                  Face even light inside the guide. We check framing on-device first, then match
                  styles strictly to your lane.
                </p>
              </div>
            )}
          </div>

          <FaceScanControls
            stencil={stencil}
            onSelectStencil={setStencil}
            activeCue={activeCue}
            onToggleCue={(cue) => setActiveCue((prev) => (prev === cue ? null : cue))}
            disabled={isAnalyzing}
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            disabled={isAnalyzing}
            className="sr-only"
            id="face-photo-upload"
          />

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={requestCameraWithConsent}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#9A5B2A] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#824B22] active:scale-[0.98] transition-all duration-200 whitespace-nowrap"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Scan Camera</span>
            </button>
            <button
              type="button"
              onClick={requestUploadWithConsent}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#DDD6CA] bg-white px-3 py-2.5 text-xs font-semibold text-[#181512] hover:bg-[#EAE5DC]/60 active:scale-[0.98] transition-all duration-200 whitespace-nowrap"
            >
              <Upload className="h-4 w-4 shrink-0 text-[#5C554E]" aria-hidden="true" />
              <span>Upload Photo</span>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[#5C554E]">
            <span>EXIF stripped on-device · Never stored</span>
            <button
              type="button"
              onClick={() => void handleTrySampleScan()}
              className="font-semibold text-[#9A5B2A] underline underline-offset-4 hover:text-[#824B22] whitespace-nowrap"
            >
              Try sample
            </button>
          </div>

          {consentAction && (
            <div
              role="dialog"
              aria-label="Photo privacy consent"
              className="mt-4 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] p-4 space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-[#1F6F50] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs leading-relaxed text-[#181512]">
                  <p className="font-semibold">Before we scan your photo</p>
                  <p className="mt-0.5 text-[#5C554E]">
                    Location and camera metadata are removed on your device first. Your portrait is
                    analyzed live and never saved on our servers.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmConsent}
                  className="min-h-[42px] flex-1 rounded-xl bg-[#9A5B2A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#824B22]"
                >
                  Agree &amp; Continue
                </button>
                <button
                  type="button"
                  onClick={() => setConsentAction(null)}
                  className="min-h-[42px] rounded-xl border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-medium text-[#5C554E] hover:text-[#181512]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {scanError && (
            <div
              role="alert"
              className={`mt-4 rounded-xl border p-3.5 text-xs ${
                scanErrorKind === 'low_confidence' || scanErrorKind === 'framing_failed'
                  ? 'border-[#D4A359]/55 bg-[#D4A359]/10 text-[#6F431F]'
                  : 'border-[#A63A2B]/35 bg-[#A63A2B]/[0.06] text-[#A63A2B]'
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    {scanErrorKind === 'low_confidence' || scanErrorKind === 'framing_failed'
                      ? retakeGuidance.headline || 'Quick retake needed'
                      : 'Could not complete scan'}
                  </p>
                  <p className="leading-relaxed">{scanError}</p>
                  {(scanErrorKind === 'low_confidence' || scanErrorKind === 'framing_failed') &&
                    retakeGuidance.tips.length > 1 && (
                      <ul className="list-disc pl-4 space-y-0.5 text-[11px] opacity-90">
                        {retakeGuidance.tips.map((tip) => (
                          <li key={tip}>{tip}</li>
                        ))}
                      </ul>
                    )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRetryScan}
                  className="min-h-[40px] rounded-xl bg-[#9A5B2A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#824B22]"
                >
                  {pendingRetryPayload &&
                  scanErrorKind !== 'low_confidence' &&
                  scanErrorKind !== 'framing_failed'
                    ? 'Try Again'
                    : 'Retake Photo'}
                </button>
                <button
                  type="button"
                  onClick={requestUploadWithConsent}
                  className="min-h-[40px] rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2 text-xs font-medium text-[#181512] hover:bg-[#F5F2EC]"
                >
                  Upload Another
                </button>
              </div>
            </div>
          )}
        </div>
      ) : isAnalyzing ? (
        /* Smooth Scanning Pulse Animation Overlay + Geometry-Matched Skeleton */
        <div
          role="status"
          aria-live="polite"
          className="mx-auto max-w-md rounded-2xl border border-[#DDD6CA] bg-white p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="relative aspect-[4/5] w-full overflow-hidden rounded-xl border border-[#DDD6CA] bg-[#181512]">
            {pendingRetryPayload?.dataUrl ? (
              <img
                src={pendingRetryPayload.dataUrl}
                alt="Portrait being analyzed"
                className="h-full w-full object-cover object-top opacity-90"
              />
            ) : (
              <div className="skeleton-linen h-full w-full" aria-hidden="true" />
            )}
            <FaceScanStencilOverlay
              stencil={stencil === 'Off' ? 'Oval' : stencil}
              isAnalyzing
              analyzingLabel="Reading forehead, cheek & jaw ratios…"
              overMedia={Boolean(pendingRetryPayload?.dataUrl)}
              lightingReport={lightingReport}
            />
          </div>
          <div className="space-y-2 text-center">
            <h2 className="text-base font-semibold text-[#181512]">
              Mapping your face shape &amp; structure
            </h2>
            <p className="text-xs leading-relaxed text-[#5C554E]">
              {lightingReport && lightingReport.needsRetakeHint
                ? lightingReport.tip
                : 'Matching styles strictly to your selected grooming lane...'}
            </p>
            <div className="grid grid-cols-3 gap-2 pt-1" aria-hidden="true">
              <div className="skeleton-linen h-10 rounded-xl" />
              <div className="skeleton-linen h-10 rounded-xl" />
              <div className="skeleton-linen h-10 rounded-xl" />
            </div>
          </div>
        </div>
      ) : (
        /* Automatic Results: Detected Shape & Structure + Visual Preview + 3 Recommended Styles */
        <>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            {/* Left Column: How It Looks On You */}
            <div className="lg:col-span-5 rounded-2xl border border-[#DDD6CA] bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#181512]">
                  How it looks on you
                </h2>
                <button
                  type="button"
                  onClick={handleNewScan}
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#5C554E] hover:text-[#181512] transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  New Scan
                </button>
              </div>

              {selectedRec && selectedPreview?.status === 'ready' && selectedPreview.afterDataUrl && savedScan?.previewDataUrl ? (
                <BeforeAfterSlider
                  beforeSrc={savedScan.previewDataUrl}
                  afterSrc={selectedPreview.afterDataUrl}
                  beforeAlt="Your original portrait"
                  afterAlt={`Preview of ${selectedRec.name} on your portrait`}
                />
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-[#DDD6CA] bg-[#F5F2EC]">
                        {!photoImgFailed && savedScan?.previewDataUrl ? (
                          <img
                            src={savedScan.previewDataUrl}
                            alt={`Your scanned portrait (${activeAnalysis!.faceShape})`}
                            onError={() => setPhotoImgFailed(true)}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-3 text-center text-xs text-[#5C554E]">
                            Your photo
                          </div>
                        )}
                      </div>
                      <p className="text-center text-[11px] font-medium text-[#5C554E]">Your photo</p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="relative aspect-[3/4] overflow-hidden rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] p-2.5 flex flex-col justify-between">
                        {selectedSpecCard ? (
                          <>
                            <div className="space-y-1">
                              <span className="inline-flex rounded-full bg-[#181512] px-2 py-0.5 text-[9px] font-semibold text-white">
                                {formatLaneLabel(activeLane)} Spec
                              </span>
                              <p className="text-[11px] font-bold text-[#181512] leading-tight line-clamp-2">
                                {selectedSpecCard.styleName}
                              </p>
                              <p className="text-[10px] leading-snug text-[#5C554E] line-clamp-4">
                                {selectedSpecCard.guardOrParting}
                              </p>
                            </div>
                            <div className="space-y-1 border-t border-[#DDD6CA] pt-1.5 text-[9px] text-[#5C554E]">
                              <p className="line-clamp-2">
                                <span className="font-semibold text-[#181512]">Fit:</span>{' '}
                                {selectedSpecCard.beardOrHairlineNote}
                              </p>
                              <p className="font-semibold text-[#1F6F50] tabular-nums">
                                {selectedSpecCard.growOutTimeline[0]?.phase}:{' '}
                                {selectedSpecCard.growOutTimeline[1]?.phase ?? 'Week 2'} refresh
                              </p>
                            </div>
                          </>
                        ) : (
                          <div className="flex h-full w-full items-center justify-center p-2 text-center text-[11px] text-[#5C554E]">
                            Stylist spec card
                          </div>
                        )}
                        {selectedPreview?.status === 'loading' && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#181512]/60 p-3 text-center text-white backdrop-blur-[2px]">
                            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                            <span className="text-[11px] font-medium">
                              Blending on your photo...
                            </span>
                          </div>
                        )}
                      </div>
                      <p className="truncate text-center text-[11px] font-medium text-[#181512]">
                        Face-matched spec
                      </p>
                    </div>
                  </div>

                  {selectedSpecCard && (
                    <div className="rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-2 text-[11px] leading-relaxed text-[#5C554E]">
                      {selectedSpecCard.statusNote}
                    </div>
                  )}

                  {selectedRec &&
                    selectedPreview?.status !== 'loading' &&
                    !selectedPreview?.capacityUnavailable &&
                    lastScannedPayload && (
                      <button
                        type="button"
                        onClick={() =>
                          void requestLookPreview(
                            selectedRec,
                            lastScannedPayload.base64,
                            lastScannedPayload.mimeType,
                            activeGenderForLane
                          )
                        }
                        className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-2 text-xs font-medium text-[#181512] hover:border-[#181512] transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {selectedPreview?.status === 'fallback'
                            ? 'Retry AI photo blend'
                            : 'Blend onto my photo'}
                        </span>
                      </button>
                    )}
                </div>
              )}

              {/* Subtle Retake / Upload triggers */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
                id="face-photo-upload-rescan"
              />
              <div className="flex items-center justify-center gap-4 border-t border-[#EAE5DC] pt-3 text-xs">
                <button
                  type="button"
                  onClick={requestCameraWithConsent}
                  className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#181512] hover:text-[#5C554E]"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  Retake
                </button>
                <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                <button
                  type="button"
                  onClick={requestUploadWithConsent}
                  className="inline-flex min-h-[36px] items-center gap-1.5 font-medium text-[#181512] hover:text-[#5C554E]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload another
                </button>
              </div>
            </div>

            {/* Right Column: Auto-Detected Face Structure + 3 Visual Style Recommendations */}
            <div className="lg:col-span-7 rounded-2xl border border-[#DDD6CA] bg-white p-5 sm:p-6 space-y-5">
              {/* Unboxed Face Shape Blend & Structure Summary */}
              <div className="border-b border-[#EAE5DC] pb-5 space-y-2.5">
                {(() => {
                  const leans = computeBlendedShapeLeans(
                    activeAnalysis!.faceShape,
                    activeAnalysis!.confidence ?? 78
                  );
                  return (
                    <>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-[#181512]">
                          {activeAnalysis!.faceShape} face
                        </span>
                        <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                        <span className="tabular-nums text-[#9A5B2A] font-semibold">
                          {formatBlendedShapeLeansLabel(leans)}
                        </span>
                        <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                        <span className="tabular-nums text-[#1F6F50] font-medium">
                          {formatPercent(activeAnalysis!.confidence ?? 0)} match
                        </span>
                        {isSavedToProfile && (
                          <>
                            <span aria-hidden="true" className="text-[#DDD6CA]">·</span>
                            <span className="inline-flex items-center gap-1 text-[#1F6F50] font-medium">
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Saved
                            </span>
                          </>
                        )}
                      </div>
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[#EAE5DC]" aria-hidden="true">
                        <div
                          className="h-full bg-[#9A5B2A] transition-all duration-300"
                          style={{ width: `${leans[0].pct}%` }}
                        />
                        <div
                          className="h-full bg-[#181512]/35 transition-all duration-300"
                          style={{ width: `${leans[1].pct}%` }}
                        />
                      </div>
                    </>
                  );
                })()}

                <h2 className="text-lg font-semibold text-[#181512]">
                  Your face structure
                </h2>
                <p className="text-sm leading-relaxed text-[#5C554E]">
                  {activeAnalysis!.proportionRuleSummary}
                </p>
                {activeCue && (
                  <p className="rounded-lg border border-[#DDD6CA] bg-[#F5F2EC] px-2.5 py-1.5 text-[11px] text-[#5C554E]">
                    <span className="font-semibold text-[#181512]">
                      {HEADWEAR_CUE_META[activeCue].label} note:
                    </span>{' '}
                    {HEADWEAR_CUE_META[activeCue].ratioNote}
                  </p>
                )}

                {/* Explicit Grooming Lane Switcher (Overrides Auto-Detection) */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#5C554E]">
                    {explicitLaneOverride
                      ? `Manual lane · ${formatLaneLabel(activeLane)}`
                      : `Auto-detected · ${formatLaneLabel(activeLane)}`}
                  </span>
                  <div
                    className="inline-flex rounded-xl border border-[#DDD6CA] bg-[#EAE5DC]/70 p-0.5"
                    role="radiogroup"
                    aria-label="Grooming lane"
                  >
                    {(['masculine', 'feminine', 'unisex'] as GroomingLane[]).map((lane) => (
                      <button
                        key={lane}
                        type="button"
                        role="radio"
                        aria-checked={activeLane === lane}
                        onClick={() => handleManualLaneSwitch(lane)}
                        className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          activeLane === lane
                            ? 'bg-[#181512] text-[#F5F2EC]'
                            : 'text-[#5C554E] hover:text-[#181512]'
                        }`}
                      >
                        {formatLaneLabel(lane)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 24h Ask Friends Vote + 9:16 Barber Receipt Actions */}
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAskFriend(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 py-1.5 text-xs font-semibold text-[#181512] hover:border-[#9A5B2A] transition-colors whitespace-nowrap"
                  >
                    <Users className="h-3.5 w-3.5 text-[#9A5B2A]" aria-hidden="true" />
                    <span>Ask Friends (24h vote)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedRec ?? threeCardDeck[0];
                      if (!target) return;
                      const closest = rankSalonsForStyle(
                        laneLocations,
                        target.styleTag,
                        userLocation,
                        1
                      )[0];
                      const opt: BonusStyleOption = {
                        id: target.id,
                        name: target.name,
                        mapFilterTag: target.styleTag,
                        shopCategory: target.shopCategory,
                        isTarget: true,
                        whyItFits: target.reason,
                        estimatedPriceNgn: closest?.startingPriceNgn ?? undefined,
                        durationLabel: target.durationLabel,
                        faceShapeSource: explicitLaneOverride ? 'manual' : 'gemini',
                        fitAndCare: {
                          matchScore: activeAnalysis!.confidence ?? 84,
                          verdict: 'Great Match',
                          whyAndSuggestions:
                            selectedSpecCard?.guardOrParting ?? target.reason,
                          recommendedProducts: [],
                          hairCareRoutine: {
                            daily: 'Lightweight moisture seal for harmattan balance',
                            nighttime: 'Satin sleep wrap or silk durag to protect lines',
                            washAndRefresh: 'Bi-weekly gentle cleanse and hairline refresh',
                            expectedLifespan:
                              selectedSpecCard?.growOutTimeline[1]?.phase ?? '2–4 weeks',
                          },
                        },
                      };
                      setActiveReceipt(
                        buildBarberReceiptData({
                          option: opt,
                          commitmentTier: assignCommitmentTier(0, true),
                          faceShape: activeAnalysis!.faceShape,
                          gender: activeGenderForLane,
                          closestSalon: closest,
                        })
                      );
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3 py-1.5 text-xs font-semibold text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap"
                  >
                    <ReceiptText className="h-3.5 w-3.5 text-[#5C554E]" aria-hidden="true" />
                    <span>9:16 Receipt</span>
                  </button>
                </div>

                <div className="pt-1.5">
                  <GlowUpTimingPill city={activeCity} gender={activeGenderForLane} compact />
                </div>
              </div>

              {/* 3 Tailored Visual Recommendations */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#181512]">
                    Recommended for your face
                  </h3>
                  <span className="text-xs text-[#5C554E]">Tap to inspect spec</span>
                </div>

                <div className="divide-y divide-[#EAE5DC]">
                  {threeCardDeck.map((rec) => {
                    const isSelected = selectedRec?.id === rec.id;
                    const thumb = resolveStylePreviewImage(
                      rec.styleTag || rec.name,
                      activeGenderForLane
                    );
                    const closest = rankSalonsForStyle(
                      laneLocations,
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

                    const matchedCareKit = matchCareKitForStyle(
                      rec.name,
                      rec.shopCategory,
                      laneProducts
                    );

                    return (
                      <article
                        key={rec.id}
                        className={`py-4 first:pt-1 last:pb-1 transition-colors rounded-xl ${
                          isSelected ? 'bg-[#F5F2EC] px-3 -mx-3' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <button
                            type="button"
                            onClick={() => handleSelectRecommendation(rec)}
                            aria-label={`Preview ${rec.name} on your photo`}
                            className={`relative h-20 w-16 shrink-0 overflow-hidden rounded-xl border transition-colors ${
                              isSelected ? 'border-[#181512] ring-1 ring-[#181512]' : 'border-[#DDD6CA]'
                            }`}
                          >
                            <img
                              src={thumb}
                              alt={rec.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover object-top"
                            />
                          </button>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleSelectRecommendation(rec)}
                                className="text-left text-sm font-semibold text-[#181512] hover:underline leading-snug"
                              >
                                {rec.name}
                              </button>
                              <div className="text-right shrink-0">
                                <p className="text-sm font-semibold text-[#181512] tabular-nums whitespace-nowrap">
                                  {authoritativeBaseNgn !== null
                                    ? formatNaira(authoritativeBaseNgn)
                                    : rec.priceLabel}
                                </p>
                                <p className="text-[11px] text-[#5C554E] tabular-nums whitespace-nowrap">
                                  {formatDurationLabel(rec.durationLabel)}
                                </p>
                              </div>
                            </div>

                            <p className="text-xs leading-relaxed text-[#5C554E]">
                              {rec.reason}
                            </p>

                            {closest && allIn && (
                              <p className="text-[11px] text-[#5C554E] tabular-nums">
                                {closest.shop.name} · {closest.distanceKm.toFixed(1)} km · All-in{' '}
                                {formatNaira(allIn.totalAllInNgn)}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 sm:pl-[76px]">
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
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#181512] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{closest ? 'Book here' : 'Find studio'}</span>
                          </button>
                          {quoteUrl && (
                            <a
                              href={quoteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3 py-1.5 text-xs font-medium text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap"
                            >
                              <MessageCircle
                                className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]"
                                aria-hidden="true"
                              />
                              <span>WhatsApp</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onShopStyleNeeds(rec.shopCategory, rec.styleTag)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[#5C554E] hover:text-[#181512] hover:bg-[#EAE5DC] transition-colors whitespace-nowrap"
                          >
                            <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Care</span>
                          </button>
                        </div>

                        {matchedCareKit && onAddToCart && (
                          <div className="mt-2.5 sm:ml-[76px] flex items-center justify-between gap-2 rounded-xl border border-[#DDD6CA] bg-white px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold text-[#181512] truncate">
                                {matchedCareKit.name}
                              </p>
                              <p className="text-[11px] text-[#5C554E] tabular-nums truncate">
                                {formatNaira(matchedCareKit.priceNgn)} · Essential kit
                                {creatorRef ? ` · Ref ${creatorRef}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onAddToCart(matchedCareKit);
                                onNotify(`Added ${matchedCareKit.name} to bag`, 'emerald');
                              }}
                              className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#181512] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#181512] hover:bg-[#181512] hover:text-white transition-colors whitespace-nowrap"
                            >
                              <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                              <span>Add to Bag</span>
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {sponsoredAd && (
            <aside
              aria-label="Sponsored partner recommendation"
              className="rounded-2xl border border-dashed border-[#DDD6CA] bg-[#EAE5DC]/60 px-5 py-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 min-w-0">
                  <p className="text-[11px] text-[#5C554E]">
                    <span className="font-semibold text-[#181512]">Sponsored</span> ·{' '}
                    {sponsoredAd.brandName}
                  </p>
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
        </>
      )}

      {activeAnalysis && threeCardDeck.length > 0 && (
        <AskFriendModal
          isOpen={showAskFriend}
          onClose={() => setShowAskFriend(false)}
          faceShape={activeAnalysis.faceShape}
          secondaryShape={
            computeBlendedShapeLeans(activeAnalysis.faceShape, activeAnalysis.confidence ?? 78)[1]
              ?.shape ?? null
          }
          groomingLane={activeLane}
          city={activeCity}
          source={explicitLaneOverride ? 'manual' : 'gemini'}
          onBookStyle={(styleTag) => onFindStylists(styleTag)}
          onNotify={onNotify}
          options={threeCardDeck.slice(0, 3).map((rec, idx) => {
            const closest = rankSalonsForStyle(laneLocations, rec.styleTag, userLocation, 1)[0];
            return {
              id: rec.id,
              name: rec.name,
              mapFilterTag: rec.styleTag,
              shopCategory: rec.shopCategory,
              isTarget: idx === 0,
              whyItFits: rec.reason,
              estimatedPriceNgn: closest?.startingPriceNgn ?? undefined,
              durationLabel: rec.durationLabel,
              faceShapeSource: explicitLaneOverride ? 'manual' : 'gemini',
              fitAndCare: {
                matchScore: activeAnalysis.confidence ?? 82,
                verdict: idx === 0 ? 'Great Match' : 'Good with Tweaks',
                whyAndSuggestions: rec.reason,
                recommendedProducts: [],
                hairCareRoutine: {
                  daily: 'Lightweight moisture seal',
                  nighttime: 'Satin sleep wrap',
                  washAndRefresh: 'Bi-weekly gentle cleanse',
                  expectedLifespan: '2–4 weeks',
                },
              },
            };
          })}
        />
      )}

      <BarberReceiptModal
        receipt={activeReceipt}
        careKitProduct={
          selectedRec
            ? matchCareKitForStyle(selectedRec.name, selectedRec.shopCategory, laneProducts)
            : null
        }
        creatorRef={creatorRef}
        onAddToCart={onAddToCart}
        onClose={() => setActiveReceipt(null)}
        onNotify={onNotify}
      />
    </section>
  );
};
