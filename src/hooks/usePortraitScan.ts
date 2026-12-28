import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  readGuestScanDraft,
  runPortraitScan,
  type FaceShape,
  type ScanFailure,
  type ScanSuccess,
} from '../lib/scan-client.ts';
import {
  laneToHairContext,
  normalizeLaneValue,
  resolveEffectiveGroomingLane,
  type GroomingLane,
  type SubjectPresentation,
} from '../utils/groomingLane.ts';

export type HairContext = 'men' | 'women' | 'unisex';
export type CommitmentTier = 'Safe Upgrade' | 'Fresh Reset' | 'Bold Shift';

export interface StyleRecommendationCard {
  id: string;
  slot: 'target' | 'bonus_1' | 'bonus_2';
  title: string;
  styleTag: string;
  commitment: CommitmentTier;
  matchSource: 'vision_scan' | 'manual_override' | 'preset';
  matchReason: string;
  saved: boolean;
}

export interface RetakeGuidance {
  needsRetake: boolean;
  headline: string;
  tips: string[];
}

export type ScanStatus = 'idle' | 'scanning' | 'ready' | 'needs_retake' | 'error';

export const CONFIDENCE_THRESHOLD = 0.8;

const FACE_SHAPE_PRESETS: Record<
  FaceShape,
  {
    target: { title: string; tag: string; reason: string };
    bonus1: { title: string; tag: string; reason: string };
    bonus2: { title: string; tag: string; reason: string };
  }
> = {
  oval: {
    target: {
      title: 'Low Taper + Sponge Curls',
      tag: 'low-taper',
      reason: 'Preserves balanced forehead-to-jaw symmetry.',
    },
    bonus1: {
      title: 'Textured Crop',
      tag: 'textured-crop',
      reason: 'Adds clean edge definition without lengthening.',
    },
    bonus2: {
      title: 'Mid Skin Fade + Beard',
      tag: 'mid-fade',
      reason: 'Sharpens cheekbone contrast for versatile framing.',
    },
  },
  round: {
    target: {
      title: 'High Skin Fade + Lift',
      tag: 'high-fade',
      reason: 'Side taper and crown height elongate circular proportions.',
    },
    bonus1: {
      title: 'Drop Fade + Angular Line-Up',
      tag: 'drop-fade',
      reason: 'Draws the eye downward along the jawline.',
    },
    bonus2: {
      title: 'Disconnected Quiff',
      tag: 'textured-crop',
      reason: 'Creates vertical balance on wider cheeks.',
    },
  },
  square: {
    target: {
      title: 'Textured Fringe',
      tag: 'textured-crop',
      reason: 'Softens strong corners while keeping jaw structure.',
    },
    bonus1: {
      title: 'Low Taper + Natural Beard',
      tag: 'low-taper',
      reason: 'Complements a firm mandible without bulk.',
    },
    bonus2: {
      title: 'Burst Fade + Curls',
      tag: 'burst-fade',
      reason: 'Rounds temple transitions cleanly.',
    },
  },
  diamond: {
    target: {
      title: 'Mid Taper + Curly Fringe',
      tag: 'curly-fringe',
      reason: 'Adds forehead fullness to balance prominent cheekbones.',
    },
    bonus1: {
      title: 'Low Drop Fade + Stubble',
      tag: 'drop-fade',
      reason: 'Anchors a narrower chin line.',
    },
    bonus2: {
      title: 'Layered Crown Crop',
      tag: 'textured-crop',
      reason: 'Keeps width controlled at the temples.',
    },
  },
  heart: {
    target: {
      title: 'Mid Fade + Full Beard',
      tag: 'mid-fade',
      reason: 'Balances a broader brow with lower-face weight.',
    },
    bonus1: {
      title: 'Soft Taper + Side Part',
      tag: 'low-taper',
      reason: 'De-emphasizes sharp hairline peaks.',
    },
    bonus2: {
      title: 'Textured Waves',
      tag: 'waves',
      reason: 'Smooths transitions from temples to jaw.',
    },
  },
  oblong: {
    target: {
      title: 'Low Fade + Side Volume',
      tag: 'low-fade',
      reason: 'Widens the profile to counter vertical length.',
    },
    bonus1: {
      title: 'Crop Fringe',
      tag: 'textured-crop',
      reason: 'Visually shortens forehead height.',
    },
    bonus2: {
      title: 'Short Buzz + Beard',
      tag: 'buzz-cut',
      reason: 'Keeps proportions compact and even.',
    },
  },
};

export const FLAG_COPY: Record<string, string> = {
  low_light: 'Step into brighter, even light (face the window or lamp).',
  side_angle: 'Turn slightly so both ears and eyes are evenly visible.',
  occluded_forehead: 'Pull hair or caps back from your brow line.',
  motion_blur: 'Hold the phone steady for one second before capture.',
};

export function buildRetakeGuidance(
  qualityFlags: string[],
  confidence: number,
  autoCommitted: boolean
): RetakeGuidance {
  const tips = qualityFlags.map(
    (flag) => FLAG_COPY[flag] ?? "Center your face at arm's length with neutral lighting."
  );

  if (autoCommitted && confidence >= CONFIDENCE_THRESHOLD) {
    return {
      needsRetake: false,
      headline: 'Clear scan registered',
      tips: tips.slice(0, 2),
    };
  }

  return {
    needsRetake: true,
    headline: 'Retake for a stronger AI match',
    tips:
      tips.length > 0
        ? tips
        : [
            'Use front-facing daylight without harsh backlight.',
            'Keep your chin level and camera at eye height.',
          ],
  };
}

function formatTagAsTitle(tag: string): string {
  return tag
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

const FEMININE_FACE_SHAPE_PRESETS: Record<
  FaceShape,
  {
    target: { title: string; tag: string; reason: string };
    bonus1: { title: string; tag: string; reason: string };
    bonus2: { title: string; tag: string; reason: string };
  }
> = {
  oval: {
    target: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Preserves balanced forehead-to-jaw symmetry with soft framing.',
    },
    bonus1: {
      title: '13x4 Bone Straight Bob Wig',
      tag: 'bone-straight-bob',
      reason: 'Crisp jaw-skimming silhouette for versatile editorial framing.',
    },
    bonus2: {
      title: 'Sleek All-Back Cornrows',
      tag: 'all-back-cornrows',
      reason: 'Clean geometric parting that lifts the brow and protects edges.',
    },
  },
  round: {
    target: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Vertical braid length elongates circular facial proportions.',
    },
    bonus1: {
      title: 'Silk Press + Center Part',
      tag: 'silk-press',
      reason: 'Sleek vertical lines sharpen cheekbone definition.',
    },
    bonus2: {
      title: 'Sleek All-Back Cornrows',
      tag: 'all-back-cornrows',
      reason: 'Creates height and structured brow balance.',
    },
  },
  square: {
    target: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Soft curly tendrils balance strong jawline angles.',
    },
    bonus1: {
      title: '13x4 Bone Straight Bob Wig',
      tag: 'bone-straight-bob',
      reason: 'Layered lace framing softens mandibular corners.',
    },
    bonus2: {
      title: 'Sleek All-Back Cornrows',
      tag: 'all-back-cornrows',
      reason: 'Highlights natural bone structure cleanly.',
    },
  },
  diamond: {
    target: {
      title: '13x4 Bone Straight Bob Wig',
      tag: 'bone-straight-bob',
      reason: 'Cheekbone-grazing volume balances a narrow chin and brow.',
    },
    bonus1: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Adds soft width around temples and jawline.',
    },
    bonus2: {
      title: 'Silk Press + Side Part',
      tag: 'silk-press',
      reason: 'Softens high cheekbones effortlessly.',
    },
  },
  heart: {
    target: {
      title: '13x4 Bone Straight Bob Wig',
      tag: 'bone-straight-bob',
      reason: 'Jaw-length fullness balances a broader forehead.',
    },
    bonus1: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Shoulder-to-waist movement softens lower-face taper.',
    },
    bonus2: {
      title: 'Sleek All-Back Cornrows',
      tag: 'all-back-cornrows',
      reason: 'Clean tension-free parting keeps edges smooth.',
    },
  },
  oblong: {
    target: {
      title: '13x4 Bone Straight Bob Wig',
      tag: 'bone-straight-bob',
      reason: 'Chin-skimming volume adds horizontal balance to vertical length.',
    },
    bonus1: {
      title: 'Waist-Length Boho Knotless',
      tag: 'boho-knotless',
      reason: 'Textured curls soften elongated facial thirds.',
    },
    bonus2: {
      title: 'Sleek All-Back Cornrows',
      tag: 'all-back-cornrows',
      reason: 'Neat low-tension protective foundation.',
    },
  },
};

export function buildThreeCardDeck(params: {
  shape: FaceShape;
  matchSource: 'vision_scan' | 'manual_override' | 'preset';
  preferredTag?: string;
  groomingLane?: GroomingLane;
  savedIds: Set<string>;
}): StyleRecommendationCard[] {
  const lane = params.groomingLane ?? 'masculine';
  const preset =
    lane === 'feminine'
      ? FEMININE_FACE_SHAPE_PRESETS[params.shape]
      : FACE_SHAPE_PRESETS[params.shape];
  const targetTag = params.preferredTag ?? preset.target.tag;
  const targetTitle =
    params.preferredTag && params.preferredTag !== preset.target.tag
      ? formatTagAsTitle(params.preferredTag)
      : preset.target.title;

  const raw: Array<Omit<StyleRecommendationCard, 'saved'>> = [
    {
      id: `${lane}-${params.shape}-target-${targetTag}`,
      slot: 'target',
      title: targetTitle,
      styleTag: targetTag,
      commitment: 'Safe Upgrade',
      matchSource: params.matchSource,
      matchReason: preset.target.reason,
    },
    {
      id: `${lane}-${params.shape}-bonus1-${preset.bonus1.tag}`,
      slot: 'bonus_1',
      title: preset.bonus1.title,
      styleTag: preset.bonus1.tag,
      commitment: 'Fresh Reset',
      matchSource: params.matchSource,
      matchReason: preset.bonus1.reason,
    },
    {
      id: `${lane}-${params.shape}-bonus2-${preset.bonus2.tag}`,
      slot: 'bonus_2',
      title: preset.bonus2.title,
      styleTag: preset.bonus2.tag,
      commitment: 'Bold Shift',
      matchSource: params.matchSource,
      matchReason: preset.bonus2.reason,
    },
  ];

  return raw.map((card) => ({ ...card, saved: params.savedIds.has(card.id) }));
}

export function usePortraitScan(options?: {
  initialHairContext?: HairContext;
  guestId?: string;
}) {
  const initialDraft = useMemo(() => readGuestScanDraft(), []);
  const initialShape: FaceShape = initialDraft?.face_shape ?? 'oval';

  const [hairContext, setHairContext] = useState<HairContext>(
    options?.initialHairContext ?? 'unisex'
  );
  const [groomingLane, setGroomingLane] = useState<GroomingLane>(
    initialDraft?.grooming_lane ??
      normalizeLaneValue(options?.initialHairContext) ??
      'unisex'
  );
  const [subjectPresentation, setSubjectPresentation] =
    useState<SubjectPresentation>('ambiguous');
  const [facialHairDetected, setFacialHairDetected] = useState<boolean>(false);
  const [explicitLaneOverride, setExplicitLaneOverride] =
    useState<GroomingLane | null>(null);
  const [status, setStatus] = useState<ScanStatus>('idle');
  const [faceShape, setFaceShape] = useState<FaceShape>(initialShape);
  const [confidence, setConfidence] = useState<number | null>(
    initialDraft?.confidence ?? null
  );
  const [savedToProfile, setSavedToProfile] = useState(false);
  const [proportionSummary, setProportionSummary] = useState<string | null>(null);
  const [error, setError] = useState<ScanFailure | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [savedCardIds, setSavedCardIds] = useState<Set<string>>(() => new Set());
  const [matchSource, setMatchSource] = useState<
    'vision_scan' | 'manual_override' | 'preset'
  >(initialDraft ? 'vision_scan' : 'preset');
  const [preferredTag, setPreferredTag] = useState<string | undefined>(undefined);
  const [retakeGuidance, setRetakeGuidance] = useState<RetakeGuidance>({
    needsRetake: false,
    headline: '',
    tips: [],
  });

  const controllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const cancelActiveScan = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cancelActiveScan();
    };
  }, [cancelActiveScan]);

  const deck = useMemo(
    () =>
      buildThreeCardDeck({
        shape: faceShape,
        matchSource,
        preferredTag,
        groomingLane,
        savedIds: savedCardIds,
      }),
    [faceShape, matchSource, preferredTag, groomingLane, savedCardIds]
  );

  const scanPhoto = useCallback(
    async (
      input: File | { base64: string; mime: 'image/jpeg' | 'image/webp' },
      override?: { hairContext?: HairContext; manualOverrideShape?: FaceShape }
    ) => {
      cancelActiveScan();
      const seq = ++requestSeqRef.current;
      const controller = new AbortController();
      controllerRef.current = controller;

      const effectiveContext = override?.hairContext ?? hairContext;
      setHairContext(effectiveContext);
      setStatus('scanning');
      setError(null);

      const result = await runPortraitScan(
        input instanceof File
          ? {
              file: input,
              hairContext: effectiveContext,
              manualOverrideShape: override?.manualOverrideShape,
              guestId: options?.guestId,
              signal: controller.signal,
            }
          : {
              preparedBase64: input.base64,
              preparedMime: input.mime,
              hairContext: effectiveContext,
              manualOverrideShape: override?.manualOverrideShape,
              guestId: options?.guestId,
              signal: controller.signal,
            }
      );

      // Ignore stale responses or aborted scans
      if (seq !== requestSeqRef.current || controller.signal.aborted) {
        return null;
      }
      controllerRef.current = null;

      if (!result.ok) {
        if (result.code === 'SCAN_CANCELLED') {
          setStatus('idle');
          return null;
        }
        setError(result);
        setStatus('error');
        return result;
      }

      const success: ScanSuccess = result;
      const guidance = buildRetakeGuidance(
        success.quality_flags,
        success.confidence,
        success.auto_committed
      );

      setConfidence(success.confidence);
      setSavedToProfile(success.saved_to_profile);
      setProportionSummary(success.proportion_summary);
      setRetakeGuidance(guidance);
      setActiveCardIndex(0);

      if (success.subject_presentation) {
        setSubjectPresentation(success.subject_presentation);
      }
      if (typeof success.facial_hair_detected === 'boolean') {
        setFacialHairDetected(success.facial_hair_detected);
      }
      const nextLane = resolveEffectiveGroomingLane({
        explicitLaneOverride,
        subjectPresentation: success.subject_presentation,
        presentationConfidence: success.presentation_confidence,
        facialHairDetected: success.facial_hair_detected,
        registeredLane: success.grooming_lane,
        fallbackContext: effectiveContext,
      });
      setGroomingLane(nextLane);
      setHairContext(laneToHairContext(nextLane));

      if (success.auto_committed) {
        setFaceShape(success.face_shape);
        setMatchSource('vision_scan');
        setPreferredTag(success.recommended_style_tags[0]);
        setStatus('ready');
      } else {
        // Keep existing high-confidence shape if already registered; surface retake guidance
        if (override?.manualOverrideShape) {
          setFaceShape(override.manualOverrideShape);
          setMatchSource('manual_override');
        }
        setStatus('needs_retake');
      }

      return success;
    },
    [cancelActiveScan, hairContext, options?.guestId]
  );

  const selectManualShape = useCallback((shape: FaceShape) => {
    setFaceShape(shape);
    setMatchSource('manual_override');
    setPreferredTag(undefined);
    setConfidence(null);
    setSavedToProfile(false);
    setError(null);
    setActiveCardIndex(0);
    setStatus('ready');
  }, []);

  const toggleSaveCard = useCallback((cardId: string) => {
    setSavedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }, []);

  const overrideGroomingLane = useCallback((nextLane: GroomingLane) => {
    setExplicitLaneOverride(nextLane);
    setGroomingLane(nextLane);
    setHairContext(laneToHairContext(nextLane));
    setPreferredTag(undefined);
    setActiveCardIndex(0);
  }, []);

  const activeCard = deck[activeCardIndex] ?? deck[0];

  return {
    status,
    hairContext,
    setHairContext,
    groomingLane,
    subjectPresentation,
    facialHairDetected,
    explicitLaneOverride,
    overrideGroomingLane,
    faceShape,
    confidence,
    savedToProfile,
    proportionSummary,
    retakeGuidance,
    error,
    deck,
    activeCard,
    activeCardIndex,
    setActiveCardIndex,
    scanPhoto,
    cancelActiveScan,
    selectManualShape,
    toggleSaveCard,
  };
}
