import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Download,
  MapPin,
  RefreshCw,
  RotateCcw,
  Share2,
  ShoppingBag,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  Gender,
  SavedTryOnResult,
  ShopCategory,
  StyleFitAndCareResponse,
  StylePresetItem,
} from '../types/groomos';
import { SAMPLE_FACE_ASSETS, STYLE_TRYON_PRESETS } from '../data/seedData';
import {
  buildTryOnWhatsAppUrl,
  getVerdictBadgeTone,
} from '../utils/groomLogic';
import {
  captureVideoFrameToJpeg,
  CompressedImageResult,
  compressFileToJpeg,
  fetchUrlToCompressedJpeg,
} from '../utils/imageUtils';
import { BeforeAfterSlider } from './BeforeAfterSlider';

interface TryOnStyleViewProps {
  gender: Gender;
  savedTryOn: SavedTryOnResult | null;
  onSaveTryOn: (result: SavedTryOnResult | null) => void;
  onBookLook: (styleTag: string) => void;
  onShopCategory: (category: Exclude<ShopCategory, 'All'>, styleTag: string) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

type CareTab = 'daily' | 'night' | 'wash';

interface ImageSlotState {
  compressed: CompressedImageResult;
  label: string;
  presetId?: string;
  mapFilterTag: string;
}

export const TryOnStyleView: React.FC<TryOnStyleViewProps> = ({
  gender,
  savedTryOn,
  onSaveTryOn,
  onBookLook,
  onShopCategory,
  onNotify,
}) => {
  const [selfieSlot, setSelfieSlot] = useState<ImageSlotState | null>(null);
  const [referenceSlot, setReferenceSlot] = useState<ImageSlotState | null>(null);

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [activeCareTab, setActiveCareTab] = useState<CareTab>('daily');

  const selfieInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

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

  const handleOpenCamera = async () => {
    setInputError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setInputError(
        'Live camera is not supported in this browser. Please upload a selfie photo instead.'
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
      setInputError(
        isDenied
          ? 'Camera access was denied. Enable camera permission in your browser settings or upload a selfie.'
          : 'No camera device was detected. Upload a selfie photo or use a sample photo.'
      );
      setIsCameraOpen(false);
    }
  };

  const handleCaptureSelfie = () => {
    if (!videoRef.current) return;
    try {
      const captured = captureVideoFrameToJpeg(videoRef.current, 1024, 0.86);
      stopCameraStream();
      setIsCameraOpen(false);
      setSelfieSlot({
        compressed: captured,
        label: 'Live Selfie Capture',
        mapFilterTag: '',
      });
    } catch (err: unknown) {
      stopCameraStream();
      setIsCameraOpen(false);
      setInputError(
        err instanceof Error ? err.message : 'Failed to capture camera frame.'
      );
    }
  };

  const handleSelfieUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setInputError('Please upload a JPG, PNG, or WebP portrait for Your Photo.');
      return;
    }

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
    } catch (err: unknown) {
      setInputError(
        err instanceof Error
          ? err.message
          : 'Could not read your selfie photo. Please try another file.'
      );
    }
  };

  const handleUseSampleSelfie = async () => {
    setInputError(null);
    stopCameraStream();
    setIsCameraOpen(false);
    try {
      const sample = SAMPLE_FACE_ASSETS[gender];
      const compressed = await fetchUrlToCompressedJpeg(sample.image, 1024, 0.85);
      setSelfieSlot({
        compressed,
        label: `Sample · ${sample.label}`,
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

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      setInputError('Please upload a JPG, PNG, or WebP image for the Style Reference Photo.');
      return;
    }

    setInputError(null);
    try {
      const compressed = await compressFileToJpeg(file, 1024, 0.85);
      setReferenceSlot({
        compressed,
        label: 'Custom Style Reference',
        mapFilterTag:
          gender === 'women'
            ? 'Waist-Length Boho Knotless'
            : 'Low Taper Fade + Sponge Curls',
      });
    } catch (err: unknown) {
      setInputError(
        err instanceof Error
          ? err.message
          : 'Could not read the style reference image.'
      );
    }
  };

  const handleSelectPreset = async (preset: StylePresetItem) => {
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
      setInputError(`Could not load preset "${preset.name}". Try again.`);
    }
  };

  const handleRunTryOn = async () => {
    if (!selfieSlot || !referenceSlot) {
      setInputError('Please add both Your Photo and a Style Reference Photo before generating.');
      return;
    }

    setInputError(null);
    setProgressStage('Applying style to your photo...');

    const tryOnBody = JSON.stringify({
      selfieBase64: selfieSlot.compressed.base64,
      selfieMimeType: selfieSlot.compressed.mimeType,
      referenceBase64: referenceSlot.compressed.base64,
      referenceMimeType: referenceSlot.compressed.mimeType,
      gender,
    });

    const careBody = JSON.stringify({
      selfieBase64: selfieSlot.compressed.base64,
      selfieMimeType: selfieSlot.compressed.mimeType,
      referenceBase64: referenceSlot.compressed.base64,
      referenceMimeType: referenceSlot.compressed.mimeType,
      gender,
      styleName: referenceSlot.label,
    });

    // Stage 1: Nano Banana 3 visual hairstyle transfer
    let afterDataUrl: string | null = null;
    let tryOnError: string | null = null;

    const tryOnController = new AbortController();
    const tryOnTimeout = window.setTimeout(() => tryOnController.abort(), 58000);
    try {
      const res = await fetch('/api/virtual-tryon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: tryOnController.signal,
        body: tryOnBody,
      });
      const json = (await res.json()) as { previewDataUrl?: string; error?: string };
      if (!res.ok || !json.previewDataUrl) {
        tryOnError =
          json.error || 'Could not render virtual hairstyle preview from these images.';
      } else {
        afterDataUrl = json.previewDataUrl;
      }
    } catch (err: unknown) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      tryOnError = isAbort
        ? 'Visual preview rendering timed out. Tap Try Again to retry.'
        : 'Unable to reach virtual try-on service right now.';
    } finally {
      window.clearTimeout(tryOnTimeout);
    }

    // Stage 2: Custom Nigerian Style Fit & Hair Care Guide
    setProgressStage('Writing your custom hair care guide...');
    let fitAndCare: StyleFitAndCareResponse | null = null;
    let fitError: string | null = null;

    const fitController = new AbortController();
    const fitTimeout = window.setTimeout(() => fitController.abort(), 35000);
    try {
      const res = await fetch('/api/style-fit-and-care', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: fitController.signal,
        body: careBody,
      });
      const json = (await res.json()) as Partial<StyleFitAndCareResponse> & {
        error?: string;
      };
      if (!res.ok || !json.hairCareRoutine || !Array.isArray(json.recommendedProducts)) {
        fitError =
          json.error || 'Could not evaluate style match and care routine from these images.';
      } else {
        fitAndCare = json as StyleFitAndCareResponse;
      }
    } catch (err: unknown) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      fitError = isAbort
        ? 'Style care evaluation timed out. Please try again.'
        : 'Unable to reach style care advisor right now.';
    } finally {
      window.clearTimeout(fitTimeout);
    }

    setProgressStage(null);

    if (!afterDataUrl && !fitAndCare) {
      setInputError(
        fitError ||
          tryOnError ||
          'We could not process those photos. Upload clearer front-facing images and try again.'
      );
      return;
    }

    onSaveTryOn({
      beforeDataUrl: selfieSlot.compressed.dataUrl,
      afterDataUrl,
      tryOnError,
      referenceLabel: referenceSlot.label,
      referenceMapTag: referenceSlot.mapFilterTag,
      gender,
      fitAndCare,
      fitError,
      createdAtIso: new Date().toISOString(),
    });
    setActiveCareTab('daily');

    if (fitAndCare && afterDataUrl) {
      onNotify(
        `${referenceSlot.label} preview ready · ${fitAndCare.matchScore}/100 match`,
        'emerald'
      );
    } else if (fitAndCare) {
      onNotify(
        `Custom hair care guide ready · ${fitAndCare.matchScore}/100 match`,
        'amber'
      );
    }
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
    onNotify('Try-on preview downloaded', 'emerald');
  };

  const handleResetTryOn = () => {
    onSaveTryOn(null);
    setInputError(null);
    setProgressStage(null);
  };

  const isGenerating = progressStage !== null;

  return (
    <div className="space-y-6">
      {/* Dual Image Input Card */}
      <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E4E4E7]">
          <div>
            <h2 className="text-base font-semibold text-[#09090B]">
              1. Upload Your Photo &amp; Target Hairstyle
            </h2>
            <p className="mt-0.5 text-xs text-[#71717A]">
              Side-by-side virtual hair transfer and custom Abuja stylist briefing.
            </p>
          </div>
          {savedTryOn && (
            <button
              type="button"
              onClick={handleResetTryOn}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              New Try-On
            </button>
          )}
        </div>

        {/* Side-by-side Dropzones on Desktop, Stacked on Mobile */}
        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* BOX A: YOUR PHOTO */}
          <div className="flex flex-col rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#09090B]">
                Box A · Your Photo
              </span>
              <button
                type="button"
                onClick={handleUseSampleSelfie}
                disabled={isGenerating}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#71717A] hover:text-[#09090B] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Use Sample
              </button>
            </div>

            <div className="mt-3 relative overflow-hidden rounded-lg border border-[#E4E4E7] bg-white aspect-[4/3]">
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
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 320 240"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    <ellipse
                      cx="160"
                      cy="115"
                      rx="58"
                      ry="82"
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
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/30 bg-[#09090B]/85 px-3 py-1.5 text-xs font-medium text-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureSelfie}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-[#09090B] shadow-md"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      Capture Selfie
                    </button>
                  </div>
                </>
              ) : selfieSlot ? (
                <>
                  <img
                    src={selfieSlot.compressed.dataUrl}
                    alt="Selected user portrait"
                    className="h-full w-full bg-[#F4F4F5] object-contain"
                  />
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/85 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
                    <span className="truncate font-medium">{selfieSlot.label}</span>
                    <span className="text-[#059669] font-medium shrink-0">Ready</span>
                  </div>
                </>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center p-5 text-center">
                  <Camera className="h-7 w-7 text-[#71717A]" aria-hidden="true" />
                  <p className="mt-2 text-sm font-medium text-[#09090B]">
                    Add a front-facing selfie
                  </p>
                  <p className="mt-1 text-xs text-[#71717A]">
                    Good daylight helps keep your facial features and skin tone natural.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleOpenCamera}
                disabled={isGenerating}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                Take Photo
              </button>

              <div>
                <input
                  ref={selfieInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSelfieUpload}
                  disabled={isGenerating}
                  className="sr-only"
                  id="tryon-selfie-upload"
                />
                <label
                  htmlFor="tryon-selfie-upload"
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap ${
                    isGenerating ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5 text-[#71717A]" aria-hidden="true" />
                  Upload Selfie
                </label>
              </div>
            </div>

            <p className="mt-2 text-[11px] text-[#71717A]">
              Photos are analyzed instantly and never stored on our servers.
            </p>
          </div>

          {/* BOX B: STYLE REFERENCE PHOTO */}
          <div className="flex flex-col rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#09090B]">
                Box B · Style Reference Photo
              </span>
              <div>
                <input
                  ref={refInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleReferenceUpload}
                  disabled={isGenerating}
                  className="sr-only"
                  id="tryon-reference-upload"
                />
                <label
                  htmlFor="tryon-reference-upload"
                  className={`inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#09090B] hover:text-[#71717A] ${
                    isGenerating ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Upload Any Style Screenshot
                </label>
              </div>
            </div>

            {/* Selected Reference Preview OR Dropzone */}
            {referenceSlot && !referenceSlot.presetId ? (
              <div className="mt-3 relative overflow-hidden rounded-lg border border-[#E4E4E7] bg-white aspect-[4/3]">
                <img
                  src={referenceSlot.compressed.dataUrl}
                  alt="Custom style reference preview"
                  className="h-full w-full object-cover object-top"
                />
                <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#09090B]/85 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
                  <span className="truncate font-medium">{referenceSlot.label}</span>
                  <button
                    type="button"
                    onClick={() => setReferenceSlot(null)}
                    className="text-white/80 hover:text-white text-[11px] underline"
                  >
                    Change
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                {STYLE_TRYON_PRESETS.map((preset) => {
                  const selected = referenceSlot?.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      disabled={isGenerating}
                      aria-pressed={selected}
                      className={`group flex flex-col overflow-hidden rounded-lg border text-left transition-colors bg-white ${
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

        {/* Action Button & Restrained Progress State */}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-[#E4E4E7] pt-5">
          <div className="text-xs text-[#71717A]">
            {selfieSlot && referenceSlot ? (
              <span>
                Ready: <strong className="text-[#09090B]">{selfieSlot.label}</strong> +{' '}
                <strong className="text-[#09090B]">{referenceSlot.label}</strong>
              </span>
            ) : (
              <span>Select both Your Photo and a Style Reference Photo to start.</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleRunTryOn}
            disabled={isGenerating || !selfieSlot || !referenceSlot}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#09090B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {isGenerating ? progressStage : 'Try On Style & Build Care Guide'}
          </button>
        </div>

        {isGenerating && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#09090B]">{progressStage}</span>
              <span className="text-[#71717A]">
                {progressStage?.includes('Applying') ? 'Step 1 of 2' : 'Step 2 of 2'}
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#E4E4E7]">
              <div
                className={`h-full rounded-full bg-[#09090B] transition-all duration-500 ${
                  progressStage?.includes('Applying') ? 'w-1/2 animate-pulse' : 'w-5/6 animate-pulse'
                }`}
              />
            </div>
          </div>
        )}

        {inputError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/5 p-3.5 text-xs"
          >
            <div className="flex items-start gap-2 text-[#DC2626]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="font-medium leading-relaxed">{inputError}</p>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRunTryOn}
                className="min-h-[34px] rounded-md bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
              >
                Try Again
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Try-On & Custom Care Result Workspace */}
      {savedTryOn && (
        <div className="space-y-6">
          {/* TOP: Before / After Preview Slider + Download & WhatsApp Share */}
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-[#E4E4E7]">
              <div>
                <p className="text-xs font-medium text-[#059669]">
                  Virtual Hairstyle Transfer · {savedTryOn.referenceLabel}
                </p>
                <h3 className="mt-0.5 text-lg font-semibold text-[#09090B]">
                  Before &amp; After Preview
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {savedTryOn.afterDataUrl && (
                  <button
                    type="button"
                    onClick={handleDownloadPreview}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Preview
                  </button>
                )}

                {savedTryOn.fitAndCare && (
                  <a
                    href={buildTryOnWhatsAppUrl(
                      savedTryOn.referenceLabel,
                      savedTryOn.fitAndCare
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Share to WhatsApp
                  </a>
                )}
              </div>
            </div>

            <div className="mt-5">
              {savedTryOn.afterDataUrl ? (
                <BeforeAfterSlider
                  beforeSrc={savedTryOn.beforeDataUrl}
                  afterSrc={savedTryOn.afterDataUrl}
                />
              ) : (
                <div className="space-y-4">
                  {savedTryOn.tryOnError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#D97706]/35 bg-[#D97706]/5 p-4 text-xs"
                    >
                      <div className="flex items-start gap-2 text-[#D97706]">
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <p className="font-semibold text-[#09090B]">
                            Visual Preview Unavailable
                          </p>
                          <p className="mt-1 text-[#71717A] leading-relaxed">
                            {savedTryOn.tryOnError}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRunTryOn}
                        disabled={!selfieSlot || !referenceSlot || isGenerating}
                        className="mt-3 min-h-[34px] rounded-md bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-50"
                      >
                        Try Again
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl mx-auto">
                    <div className="overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA]">
                      <div className="aspect-[3/4]">
                        <img
                          src={savedTryOn.beforeDataUrl}
                          alt="Your uploaded portrait"
                          className="h-full w-full object-cover object-top"
                        />
                      </div>
                      <p className="px-3 py-2 text-xs font-medium text-[#09090B] border-t border-[#E4E4E7] bg-white">
                        Your Photo
                      </p>
                    </div>
                    {referenceSlot && (
                      <div className="overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA]">
                        <div className="aspect-[3/4]">
                          <img
                            src={referenceSlot.compressed.dataUrl}
                            alt={savedTryOn.referenceLabel}
                            className="h-full w-full object-cover object-top"
                          />
                        </div>
                        <p className="px-3 py-2 text-xs font-medium text-[#09090B] border-t border-[#E4E4E7] bg-white">
                          Reference · {savedTryOn.referenceLabel}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* MIDDLE: Honest Match Score + What to Tell Your Stylist + 3-Tab Hair Care Guide */}
          {savedTryOn.fitAndCare ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Honest Match Score & Stylist Tweaks */}
              <div className="lg:col-span-6 rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] pb-4">
                  <div>
                    <p className="text-xs font-medium text-[#71717A]">
                      Honest Face-Fit Assessment
                    </p>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-3xl font-bold text-[#09090B] tabular-nums">
                        {savedTryOn.fitAndCare.matchScore}
                      </span>
                      <span className="text-sm font-medium text-[#71717A] tabular-nums">
                        / 100
                      </span>
                    </div>
                  </div>

                  {(() => {
                    const tone = getVerdictBadgeTone(savedTryOn.fitAndCare.verdict);
                    return (
                      <span
                        className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${tone.bg} ${tone.text} ${tone.border}`}
                      >
                        {savedTryOn.fitAndCare.verdict}
                      </span>
                    );
                  })()}
                </div>

                {/* What to Tell Your Stylist Box */}
                <div className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#09090B]">
                    What to Tell Your Stylist
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-[#09090B]">
                    {savedTryOn.fitAndCare.whyAndSuggestions}
                  </p>
                </div>
              </div>

              {/* Clean 3-Tab Hair Care Guide */}
              <div className="lg:col-span-6 rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6 flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#E4E4E7]">
                    <h3 className="text-base font-semibold text-[#09090B]">
                      Custom Nigerian Hair Care Guide
                    </h3>
                    <span className="font-mono text-xs font-medium text-[#059669] tabular-nums">
                      Lifespan: {savedTryOn.fitAndCare.hairCareRoutine.expectedLifespan}
                    </span>
                  </div>

                  {/* 3-Tab Selector */}
                  <div
                    role="tablist"
                    aria-label="Hair care schedule tabs"
                    className="mt-4 grid grid-cols-3 gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1"
                  >
                    {(
                      [
                        { id: 'daily', label: 'Daily' },
                        { id: 'night', label: 'Night' },
                        { id: 'wash', label: 'Wash & Lifespan' },
                      ] as Array<{ id: CareTab; label: string }>
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={activeCareTab === tab.id}
                        onClick={() => setActiveCareTab(tab.id)}
                        className={`min-h-[38px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          activeCareTab === tab.id
                            ? 'bg-[#09090B] text-white'
                            : 'text-[#71717A] hover:text-[#09090B]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="mt-4 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4 min-h-[120px]">
                    {activeCareTab === 'daily' && (
                      <div>
                        <p className="text-xs font-semibold text-[#09090B]">
                          Morning &amp; Daytime Routine
                        </p>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#71717A]">
                          {savedTryOn.fitAndCare.hairCareRoutine.daily}
                        </p>
                      </div>
                    )}
                    {activeCareTab === 'night' && (
                      <div>
                        <p className="text-xs font-semibold text-[#09090B]">
                          Nighttime Protection
                        </p>
                        <p className="mt-1.5 text-sm leading-relaxed text-[#71717A]">
                          {savedTryOn.fitAndCare.hairCareRoutine.nighttime}
                        </p>
                      </div>
                    )}
                    {activeCareTab === 'wash' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#09090B]">
                            Abuja Humidity Wash &amp; Refresh
                          </span>
                          <span className="font-mono font-semibold text-[#059669] tabular-nums">
                            {savedTryOn.fitAndCare.hairCareRoutine.expectedLifespan}
                          </span>
                        </div>
                        <p className="text-sm leading-relaxed text-[#71717A]">
                          {savedTryOn.fitAndCare.hairCareRoutine.washAndRefresh}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            savedTryOn.fitError && (
              <div
                role="alert"
                className="rounded-xl border border-[#DC2626]/30 bg-white p-5 text-xs text-[#DC2626]"
              >
                {savedTryOn.fitError}
              </div>
            )
          )}

          {/* BOTTOM: Products to Keep This Style Fresh + Book Nearby Stylist CTA */}
          {savedTryOn.fitAndCare && (
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E4E4E7] pb-4">
                <div>
                  <h3 className="text-base font-semibold text-[#09090B]">
                    Products to Keep This Style Fresh
                  </h3>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Tap Shop This to jump directly to verified Abuja stockists.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onBookLook(savedTryOn.referenceMapTag)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#09090B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
                >
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                  Book a Nearby Stylist for This Look
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {savedTryOn.fitAndCare.recommendedProducts.map((item, idx) => (
                  <article
                    key={`${item.name}-${idx}`}
                    className="flex flex-col justify-between rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4"
                  >
                    <div>
                      <span className="text-[11px] font-medium text-[#71717A]">
                        {item.shopCategory}
                      </span>
                      <h4 className="mt-1 text-sm font-semibold text-[#09090B]">
                        {item.name}
                      </h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#71717A]">
                        {item.purpose}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onShopCategory(item.shopCategory, item.name)}
                      className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                      Shop This
                    </button>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
