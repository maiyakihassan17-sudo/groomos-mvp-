import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  MapPin,
  RefreshCw,
  RotateCcw,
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
  SavedScanResult,
  SavedTryOnResult,
  ScanSubMode,
  ShopCategory,
  VisionAnalysisResponse,
} from '../types/groomos';
import { SAMPLE_FACE_ASSETS } from '../data/seedData';
import {
  analyzeFaceAndGoal,
  mapVisionResponseToAnalysis,
  matchSponsoredAdForScan,
} from '../utils/groomLogic';
import { captureVideoFrameToJpeg, compressFileToJpeg } from '../utils/imageUtils';
import { TryOnStyleView } from './TryOnStyleView';

interface StyleScanViewProps {
  subMode: ScanSubMode;
  onChangeSubMode: (mode: ScanSubMode) => void;
  gender: Gender;
  onChangeGender: (g: Gender) => void;
  faceShape: FaceShape;
  onChangeFaceShape: (s: FaceShape) => void;
  hairGoal: HairGoal;
  onChangeHairGoal: (g: HairGoal) => void;
  savedScan: SavedScanResult | null;
  onSaveScan: (scan: SavedScanResult | null) => void;
  savedTryOn: SavedTryOnResult | null;
  onSaveTryOn: (tryOn: SavedTryOnResult | null) => void;
  campaigns: AdCampaign[];
  onFindStylists: (styleTag: string) => void;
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
  savedScan,
  onSaveScan,
  savedTryOn,
  onSaveTryOn,
  campaigns,
  onFindStylists,
  onShopStyleNeeds,
  onSponsoredClick,
  onNotify,
}) => {
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [photoImgFailed, setPhotoImgFailed] = useState(false);
  const [pendingRetryPayload, setPendingRetryPayload] = useState<{
    base64: string;
    mimeType: 'image/jpeg';
    dataUrl: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const sampleAsset = SAMPLE_FACE_ASSETS[gender];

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
      stopCameraStream();
    };
  }, []);

  const runServerAnalysis = async (
    base64: string,
    mimeType: 'image/jpeg',
    previewDataUrl: string
  ) => {
    setIsAnalyzing(true);
    setScanError(null);
    setPendingRetryPayload({ base64, mimeType, dataUrl: previewDataUrl });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 40000);

    try {
      const response = await fetch('/api/analyze-face', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
          payload.error || 'Could not complete face analysis. Please try again.'
        );
      }

      if (
        !payload.faceShape ||
        !payload.proportionSummary ||
        !Array.isArray(payload.recommendedStyles) ||
        payload.recommendedStyles.length === 0
      ) {
        throw new Error('Incomplete analysis returned. Please retake your photo.');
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
      onNotify(
        `AI detected ${mapped.faceShape} face shape (${mapped.confidence}% confidence)`,
        'emerald'
      );
    } catch (err: unknown) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      const msg = isAbort
        ? 'Analysis timed out while waiting for the AI Vision service. Please tap Try Again or use a sample profile.'
        : err instanceof Error
        ? err.message
        : 'Unable to reach AI Vision scanner right now.';
      setScanError(msg);
    } finally {
      window.clearTimeout(timeoutId);
      setIsAnalyzing(false);
    }
  };

  const handleOpenCamera = async () => {
    setScanError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setScanError(
        'Live camera is not supported in this browser. Upload a selfie or select your face shape below.'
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

      // Attach stream once video element mounts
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
          ? 'Camera access was denied. Enable camera permission in your browser settings, upload a selfie, or use a sample profile.'
          : 'No camera device was detected. Upload a selfie photo or select manually below.'
      );
      setIsCameraOpen(false);
    }
  };

  const handleCaptureSelfie = async () => {
    if (!videoRef.current) return;
    try {
      const captured = captureVideoFrameToJpeg(videoRef.current, 1024, 0.86);
      stopCameraStream();
      setIsCameraOpen(false);
      await runServerAnalysis(captured.base64, captured.mimeType, captured.dataUrl);
    } catch (err: unknown) {
      stopCameraStream();
      setIsCameraOpen(false);
      setScanError(
        err instanceof Error ? err.message : 'Failed to capture camera frame.'
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setScanError('Please upload a JPG, PNG, or WebP selfie image.');
      return;
    }

    stopCameraStream();
    setIsCameraOpen(false);
    setScanError(null);

    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.85);
      await runServerAnalysis(compressed.base64, compressed.mimeType, compressed.dataUrl);
    } catch (err: unknown) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Could not process the selected photo. Try another image.'
      );
    }
  };

  const handleNewScan = () => {
    stopCameraStream();
    setIsCameraOpen(false);
    setScanError(null);
    setPendingRetryPayload(null);
    setPhotoImgFailed(false);
    onSaveScan(null);
  };

  const handleUseSampleProfile = () => {
    stopCameraStream();
    setIsCameraOpen(false);
    setScanError(null);
    setPendingRetryPayload(null);
    setPhotoImgFailed(false);
    onSaveScan(null);
    onChangeFaceShape(sampleAsset.faceShape);
    onChangeHairGoal(sampleAsset.hairGoal);
  };

  const handleRetryScan = () => {
    if (pendingRetryPayload) {
      runServerAnalysis(
        pendingRetryPayload.base64,
        pendingRetryPayload.mimeType,
        pendingRetryPayload.dataUrl
      );
    } else {
      setScanError(null);
      handleOpenCamera();
    }
  };

  // Use persisted Gemini Vision scan result if present; otherwise fallback to manual calibration
  const activeAnalysis = savedScan
    ? savedScan.analysis
    : analyzeFaceAndGoal(gender, faceShape, hairGoal);

  const activePortrait = savedScan?.previewDataUrl ?? sampleAsset.image;
  const sponsoredAd = matchSponsoredAdForScan(
    campaigns,
    activeAnalysis.gender,
    activeAnalysis.faceShape
  );

  return (
    <section aria-labelledby="scan-heading" className="space-y-6">
      {/* Sub-Mode Toggle Right at the Top */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-4">
        <div
          role="tablist"
          aria-label="AI Style Scan mode"
          className="inline-flex w-full sm:w-fit items-center rounded-lg border border-[#E4E4E7] bg-white p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'face-shape'}
            onClick={() => onChangeSubMode('face-shape')}
            className={`flex-1 sm:flex-none min-h-[40px] rounded-md px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              subMode === 'face-shape'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Face-Shape Scan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'virtual-tryon'}
            onClick={() => {
              stopCameraStream();
              setIsCameraOpen(false);
              onChangeSubMode('virtual-tryon');
            }}
            className={`flex-1 sm:flex-none min-h-[40px] rounded-md px-4 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              subMode === 'virtual-tryon'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Try On a Style Photo
          </button>
        </div>

        {/* Gender Pill Toggle */}
        <div
          role="group"
          aria-label="Select profile style track"
          className="inline-flex w-fit items-center rounded-lg border border-[#E4E4E7] bg-white p-1 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              if (savedScan && savedScan.analysis.gender !== 'women') {
                onSaveScan(null);
              }
              onChangeGender('women');
              setPhotoImgFailed(false);
            }}
            aria-pressed={gender === 'women'}
            className={`min-h-[40px] rounded-md px-5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              gender === 'women'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Women
          </button>
          <button
            type="button"
            onClick={() => {
              if (savedScan && savedScan.analysis.gender !== 'men') {
                onSaveScan(null);
              }
              onChangeGender('men');
              setPhotoImgFailed(false);
            }}
            aria-pressed={gender === 'men'}
            className={`min-h-[40px] rounded-md px-5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              gender === 'men'
                ? 'bg-[#09090B] text-white'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            Men
          </button>
        </div>
      </div>

      {/* Compact Page Intro */}
      <div className="max-w-2xl">
        <p className="text-xs font-medium text-[#71717A]">
          {subMode === 'face-shape'
            ? 'Abuja Personal Care Intelligence · Gemini Vision Proportion Engine'
            : 'Abuja Virtual Style Lab · Virtual Try-On & Care Intelligence'}
        </p>
        <h1
          id="scan-heading"
          className="mt-1.5 text-2xl sm:text-3xl font-bold text-[#09090B] text-balance"
        >
          {subMode === 'face-shape'
            ? 'AI Face-Shape & Hairstyle Scanner'
            : 'Try On Any Hairstyle Photo'}
        </h1>
        <p className="mt-1.5 text-sm text-[#71717A]">
          {subMode === 'face-shape'
            ? 'Capture a live selfie or upload a portrait for real AI jawline and hairline analysis, then book verified Abuja studios.'
            : 'Pair your selfie with any hairstyle reference photo or Nigerian preset to preview the look, get honest stylist tweaks, and unlock a custom care guide.'}
        </p>
      </div>

      {subMode === 'virtual-tryon' ? (
        <TryOnStyleView
          gender={gender}
          savedTryOn={savedTryOn}
          onSaveTryOn={onSaveTryOn}
          onBookLook={onFindStylists}
          onShopCategory={onShopStyleNeeds}
          onNotify={onNotify}
        />
      ) : (
        <>
      {/* Main 2-Column Interactive Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Left Column: Real Camera / Upload Box + Manual Fallback */}
        <div className="lg:col-span-5 flex flex-col rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#09090B] whitespace-nowrap">
              1. Face Geometry Scan
            </h2>
            {savedScan ? (
              <button
                type="button"
                onClick={handleNewScan}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#09090B] hover:text-[#71717A] transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                New Scan
              </button>
            ) : (
              <button
                type="button"
                onClick={handleUseSampleProfile}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#09090B] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Use Sample ({sampleAsset.label})
              </button>
            )}
          </div>

          {/* Portrait / Live Camera Frame */}
          <div className="mt-4 relative overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] aspect-square">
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
                {/* Centered Oval Alignment Guide */}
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
                  <line
                    x1="150"
                    y1="30"
                    x2="150"
                    y2="255"
                    stroke="#FFFFFF"
                    strokeOpacity="0.4"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                </svg>

                {/* Live Shutter & Cancel Controls */}
                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraStream();
                      setIsCameraOpen(false);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-white/30 bg-[#09090B]/80 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm hover:bg-[#09090B]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureSelfie}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-[#09090B] shadow-md hover:bg-[#F4F4F5]"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Capture Selfie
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
                    <Camera className="h-8 w-8 text-[#71717A]" aria-hidden="true" />
                    <p className="text-sm font-medium text-[#09090B]">{sampleAsset.label}</p>
                    <p className="text-xs text-[#71717A]">
                      Calibration ready for {activeAnalysis.faceShape} geometry
                    </p>
                  </div>
                )}

                {/* Minimalist Hairline & 2.25" Jawline Calibration Overlay */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 300 300"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <line
                    x1="150"
                    y1="24"
                    x2="150"
                    y2="276"
                    stroke="#FFFFFF"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                    strokeDasharray="4 4"
                  />
                  <ellipse
                    cx="150"
                    cy="132"
                    rx="56"
                    ry="80"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeOpacity="0.65"
                    strokeWidth="1.25"
                    strokeDasharray="6 4"
                  />
                  <line
                    x1="106"
                    y1="212"
                    x2="194"
                    y2="212"
                    stroke="#059669"
                    strokeOpacity="0.9"
                    strokeWidth="1.75"
                  />
                </svg>

                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/85 px-3 py-2 text-xs text-white backdrop-blur-sm">
                  <span className="truncate font-medium">
                    {savedScan?.previewDataUrl
                      ? `AI Scan · ${activeAnalysis.faceShape} Face`
                      : `Sample: ${sampleAsset.label}`}
                  </span>
                  <span className="tabular-nums text-white/80 whitespace-nowrap shrink-0">
                    {savedScan?.analysis.confidence
                      ? `${savedScan.analysis.confidence}% match`
                      : `${activeAnalysis.faceShape} · 2.25" Rule`}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Two Crisp Photo Capture / Upload Options */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleOpenCamera}
              disabled={isAnalyzing}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#09090B] px-3 py-2.5 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              {savedScan?.previewDataUrl ? 'Retake Photo' : 'Take Photo'}
            </button>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                disabled={isAnalyzing}
                className="sr-only"
                id="face-photo-upload"
              />
              <label
                htmlFor="face-photo-upload"
                className={`flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap ${
                  isAnalyzing ? 'pointer-events-none opacity-50' : ''
                }`}
              >
                <Upload className="h-4 w-4 text-[#71717A]" aria-hidden="true" />
                Upload Selfie
              </label>
            </div>
          </div>

          {/* Privacy Note */}
          <p className="mt-2 text-center text-[11px] text-[#71717A]">
            Photos are analyzed instantly and never stored on our servers.
          </p>

          {/* Graceful Error Banner */}
          {scanError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/5 p-3.5 text-xs"
            >
              <div className="flex items-start gap-2 text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="font-medium leading-relaxed">{scanError}</p>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRetryScan}
                  className="min-h-[34px] rounded-md bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={handleUseSampleProfile}
                  className="min-h-[34px] rounded-md border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                >
                  Use Sample
                </button>
              </div>
            </div>
          )}

          {/* Fallback Manual Face Shape Selector */}
          <div className="mt-5 border-t border-[#E4E4E7] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#09090B]">
                No photo? Select manually
              </span>
              <span className="text-xs text-[#71717A]">
                {activeAnalysis.faceShape} selected
              </span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {FACE_SHAPES.map((shape) => {
                const active = !savedScan && faceShape === shape;
                return (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => {
                      if (savedScan) onSaveScan(null);
                      onChangeFaceShape(shape);
                    }}
                    aria-pressed={active}
                    className={`min-h-[38px] rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

          {/* Hair Goal Selection */}
          <div className="mt-4">
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#71717A]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#09090B]">Hair Goal</span>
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
                    className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

        {/* Right Column: Restrained Loading State OR Instant AI Analysis Result Card */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
          {isAnalyzing ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-1 flex-col items-center justify-center py-16 px-4 text-center"
            >
              <div className="w-full max-w-sm space-y-4">
                <p className="text-sm font-semibold text-[#09090B]">
                  Analyzing face proportions &amp; hairline...
                </p>
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#E4E4E7]">
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-[#09090B]" />
                </div>
                <p className="text-xs text-[#71717A]">
                  Mapping jawline geometry, forehead ratio, and {hairGoal.toLowerCase()} options for African hair textures.
                </p>
              </div>
            </div>
          ) : (
            <div>
              {/* Proportion Summary Header */}
              <div className="border-b border-[#E4E4E7] pb-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-[#059669] inline-flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      {activeAnalysis.source === 'gemini'
                        ? 'Gemini Vision Analysis'
                        : 'Manual Proportion Calibration'}
                    </span>
                    <span aria-hidden="true" className="text-[#71717A]">·</span>
                    <span className="font-semibold text-[#09090B]">
                      {activeAnalysis.faceShape} Face
                    </span>
                    {activeAnalysis.confidence !== undefined && (
                      <>
                        <span aria-hidden="true" className="text-[#71717A]">·</span>
                        <span className="font-mono tabular-nums text-[#059669]">
                          {activeAnalysis.confidence}% confidence
                        </span>
                      </>
                    )}
                  </div>

                  {savedScan && (
                    <button
                      type="button"
                      onClick={handleNewScan}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                    >
                      New Scan
                    </button>
                  )}
                </div>

                <h2 className="mt-2 text-lg font-semibold text-[#09090B]">
                  Hair Theory &amp; 2.25-Inch Proportion Summary
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#09090B]">
                  {activeAnalysis.proportionRuleSummary}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#71717A]">
                  {activeAnalysis.hairlineGuidance}
                </p>
              </div>

              {/* 3 Tailored Style Recommendations */}
              <div className="mt-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[#09090B]">
                    3 Tailored Abuja Style Matches
                  </h3>
                  <span className="text-xs text-[#71717A]">
                    Verified studio pricing
                  </span>
                </div>

                <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-lg">
                  {activeAnalysis.recommendations.map((rec, idx) => (
                    <article key={rec.id} className="p-4 transition-colors hover:bg-[#FAFAFA]">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs text-[#71717A]">
                            <span className="font-mono tabular-nums text-[#09090B] font-semibold">
                              0{idx + 1}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{rec.matchScoreNote}</span>
                          </div>
                          <h4 className="mt-1 text-base font-semibold text-[#09090B]">
                            {rec.name}
                          </h4>
                          <p className="mt-1 text-xs leading-relaxed text-[#71717A]">
                            {rec.reason}
                          </p>
                        </div>

                        <div className="text-left sm:text-right shrink-0">
                          <div className="text-base font-semibold text-[#09090B] tabular-nums">
                            {rec.priceLabel}
                          </div>
                          <div className="text-xs text-[#71717A] tabular-nums">
                            {rec.durationLabel}
                          </div>
                        </div>
                      </div>

                      {/* Two Required Working Action Buttons */}
                      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onFindStylists(rec.styleTag)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                        >
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          Find Nearby Stylists
                        </button>
                        <button
                          type="button"
                          onClick={() => onShopStyleNeeds(rec.shopCategory, rec.styleTag)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                          Shop What You Need
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Native Sponsored Recommendation Card (Driven Dynamically from Brand Ads Manager) */}
      {sponsoredAd ? (
        <aside
          aria-label="Sponsored recommendation"
          className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[#2563EB]">Sponsored</span>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="font-medium text-[#71717A]">{sponsoredAd.brandName}</span>
                <span aria-hidden="true" className="text-[#71717A]">·</span>
                <span className="text-[#71717A]">
                  Matched to {activeAnalysis.faceShape}{' '}
                  {activeAnalysis.gender === 'women' ? 'Women' : 'Men'} scan
                </span>
              </div>
              <h3 className="text-base font-semibold text-[#09090B]">
                {sponsoredAd.title}
              </h3>
              <p className="text-sm text-[#71717A]">{sponsoredAd.subtitle}</p>
            </div>

            <button
              type="button"
              onClick={() => onSponsoredClick(sponsoredAd.id, sponsoredAd.linkedCategory)}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#2563EB] bg-[#2563EB]/5 px-4 py-2.5 text-sm font-medium text-[#2563EB] hover:bg-[#2563EB]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <span>{sponsoredAd.ctaLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </aside>
      ) : (
        <div className="rounded-xl border border-dashed border-[#E4E4E7] bg-white p-5 text-xs text-[#71717A]">
          No active Brand Ad campaign matches this scan slot. Launch or enable a campaign in Portal → Brand Ads Manager.
        </div>
      )}
        </>
      )}
    </section>
  );
};
