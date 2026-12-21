import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_GENDERS = new Set(['women', 'men']);
const ALLOWED_GOALS = new Set(['Low Maintenance', 'Sharp/Executive', 'Protective/Long']);
const ALLOWED_FACE_SHAPES = new Set(['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong']);
const ALLOWED_SHOP_CATEGORIES = new Set([
  'Human Hair Wigs',
  'Braids & Attachments',
  'Edge & Hair Care',
  "Men's Fade & Beard Gear",
]);
const ALLOWED_VERDICTS = new Set([
  'Great Match',
  'Good with Tweaks',
  'Consider an Alternative',
]);

const MAX_BASE64_CHARS = 5_500_000; // ~4MB binary ceiling after client 1024px compression

const FACE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    faceDetected: {
      type: 'boolean',
      description: 'True only if a clear human face is visible for hairline and jawline proportion analysis.',
    },
    errorReason: {
      type: 'string',
      description: 'If faceDetected is false, brief user-friendly explanation (e.g., blurry, dark, or no face visible). Empty string if faceDetected is true.',
    },
    faceShape: {
      type: 'string',
      enum: ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'],
      description: 'Primary detected face shape classification.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score from 0 to 100.',
    },
    proportionSummary: {
      type: 'string',
      description: 'Concise 1-2 sentence Hair Theory / 2.25-inch jawline & hairline proportion analysis.',
    },
    recommendedStyles: {
      type: 'array',
      description: 'Exactly 3 authentic Nigerian hairstyle or barber recommendations.',
      items: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Realistic Nigerian style name (e.g. Waist-Length Boho Knotless, 13x4 Bone Straight Bob Wig, Low Taper Fade + Sponge Curls, High Skin Fade + Full Beard Sculpt).',
          },
          whyItFits: {
            type: 'string',
            description: '1 concise sentence tied directly to the detected face shape and hairline.',
          },
          estimatedPriceNGN: {
            type: 'number',
            description: 'Realistic Abuja salon/barbershop price in Nigerian Naira (integer).',
          },
          durationLabel: {
            type: 'string',
            description: 'Duration string such as "3.5 hrs" or "40 mins".',
          },
          mapFilterTag: {
            type: 'string',
            enum: [
              'Waist-Length Boho Knotless',
              '13x4 Bone Straight Bob Wig',
              'Sleek All-Back Cornrows',
              'Low Taper Fade + Sponge Curls',
              'High Skin Fade + Full Beard Sculpt',
              'Neat Dreadlock Retwist',
            ],
            description: 'Exact verified Abuja salon service tag used to filter the Nearby Map.',
          },
          shopCategory: {
            type: 'string',
            enum: [
              'Human Hair Wigs',
              'Braids & Attachments',
              'Edge & Hair Care',
              "Men's Fade & Beard Gear",
            ],
            description: 'Exact marketplace category for matching hair/grooming products.',
          },
        },
        required: [
          'name',
          'whyItFits',
          'estimatedPriceNGN',
          'durationLabel',
          'mapFilterTag',
          'shopCategory',
        ],
      },
    },
  },
  required: [
    'faceDetected',
    'errorReason',
    'faceShape',
    'confidence',
    'proportionSummary',
    'recommendedStyles',
  ],
};

function sanitizeBase64Image(raw: string): string | null {
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^data:image\/(jpeg|jpg|png|webp);base64,/i, '');
  if (!stripped || stripped.length > MAX_BASE64_CHARS) {
    return null;
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return null;
  }
  return stripped;
}

async function analyzeWithRetry(
  ai: GoogleGenAI,
  params: {
    base64Data: string;
    mimeType: string;
    gender: string;
    hairGoal: string;
  }
) {
  const systemInstruction =
    'You are a master Nigerian barber and celebrity hairstylist in Abuja. Analyze the uploaded face shape, jawline angle, forehead proportion, and hairline using the 2.25-inch Hair Theory rule. Recommend authentic, flattering styles suitable for African hair textures (4A-4C coils, protective braiding, HD lace wig installs, or precision barber fades and beard sculpting). If the image has no clear human face or is too blurry/dark to judge proportions, set faceDetected to false and give a concise errorReason. When faceDetected is true, always return exactly 3 tailored recommendedStyles matching the user gender and hairGoal, with realistic Abuja Naira pricing and matching mapFilterTag and shopCategory values.';

  const userPrompt = `Analyze this selfie for a ${params.gender === 'women' ? 'woman' : 'man'} whose styling goal is "${params.hairGoal}". Return structured JSON matching the schema with exactly 3 tailored Nigerian grooming/hairstyle recommendations.`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: [
          {
            type: 'image',
            mime_type: params.mimeType,
            data: params.base64Data,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: FACE_ANALYSIS_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Empty response from Gemini Vision.');
      }
      return JSON.parse(rawText);
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isNonRetryable =
        errMsg.includes('429') ||
        errMsg.includes('RESOURCE_EXHAUSTED') ||
        errMsg.includes('403') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('400') ||
        errMsg.includes('INVALID_ARGUMENT') ||
        errMsg.includes('API_KEY_INVALID');

      if (isNonRetryable || attempt === 1) {
        break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastError;
}

const STYLE_FIT_AND_CARE_SCHEMA = {
  type: 'object',
  properties: {
    imagesValid: {
      type: 'boolean',
      description: 'True only if the first image shows a visible person/face and the second image shows a recognizable hairstyle or grooming reference.',
    },
    invalidReason: {
      type: 'string',
      description: 'If imagesValid is false, concise user-friendly reason (e.g., blurry selfie, missing face, or unclear hairstyle reference). Empty string when valid.',
    },
    matchScore: {
      type: 'number',
      description: 'Honest style-to-face match score from 0 to 100.',
    },
    verdict: {
      type: 'string',
      enum: ['Great Match', 'Good with Tweaks', 'Consider an Alternative'],
      description: 'Honest style suitability verdict.',
    },
    whyAndSuggestions: {
      type: 'string',
      description: '2 concise sentences: honest fit feedback + specific tweaks to tell the Nigerian barber or braider (parting size, lace density, fade height, length adjustment).',
    },
    hairCareRoutine: {
      type: 'object',
      properties: {
        daily: { type: 'string', description: 'Concise daily care step for Nigerian weather.' },
        nighttime: { type: 'string', description: 'Concise nighttime routine (e.g., satin bonnet, durag, silk pillowcase).' },
        washAndRefresh: { type: 'string', description: 'Concise wash & refresh cadence tailored to Nigerian heat and humidity.' },
        expectedLifespan: { type: 'string', description: 'Short duration string such as "4–6 weeks" or "10–14 days".' },
      },
      required: ['daily', 'nighttime', 'washAndRefresh', 'expectedLifespan'],
    },
    recommendedProducts: {
      type: 'array',
      description: 'Exactly 3 practical grooming/hair care products to maintain this look.',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Product name (e.g. Satin Bonnet, Mousse / Edge Control, Tea Tree Scalp Oil, 360 Wave Brush).' },
          purpose: { type: 'string', description: 'Brief 1-sentence reason this product keeps the style fresh.' },
          shopCategory: {
            type: 'string',
            enum: [
              'Human Hair Wigs',
              'Braids & Attachments',
              'Edge & Hair Care',
              "Men's Fade & Beard Gear",
            ],
            description: 'Matching marketplace category.',
          },
        },
        required: ['name', 'purpose', 'shopCategory'],
      },
    },
  },
  required: [
    'imagesValid',
    'invalidReason',
    'matchScore',
    'verdict',
    'whyAndSuggestions',
    'hairCareRoutine',
    'recommendedProducts',
  ],
};

function sanitizePromptLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.post('/api/analyze-face', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Please verify GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      gender?: unknown;
      hairGoal?: unknown;
    };

    const gender = typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const hairGoal =
      typeof body?.hairGoal === 'string' && ALLOWED_GOALS.has(body.hairGoal) ? body.hairGoal : null;
    const mimeType =
      typeof body?.mimeType === 'string' && ALLOWED_MIME_TYPES.has(body.mimeType)
        ? body.mimeType
        : 'image/jpeg';
    const base64Data =
      typeof body?.imageBase64 === 'string' ? sanitizeBase64Image(body.imageBase64) : null;

    if (!gender || !hairGoal || !base64Data) {
      res.status(400).json({
        error: 'Please provide a valid selfie image (JPEG, PNG, or WebP under 4MB), gender, and hair goal.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 25000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const parsed = (await analyzeWithRetry(ai, {
        base64Data,
        mimeType,
        gender,
        hairGoal,
      })) as {
        faceDetected?: boolean;
        errorReason?: string;
        faceShape?: string;
        confidence?: number;
        proportionSummary?: string;
        recommendedStyles?: Array<{
          name?: string;
          whyItFits?: string;
          estimatedPriceNGN?: number;
          durationLabel?: string;
          mapFilterTag?: string;
          shopCategory?: string;
        }>;
      };

      if (parsed.faceDetected === false) {
        res.status(422).json({
          error:
            parsed.errorReason ||
            'No clear face detected. Please center your face in brighter lighting and try again.',
        });
        return;
      }

      const faceShape =
        parsed.faceShape && ALLOWED_FACE_SHAPES.has(parsed.faceShape) ? parsed.faceShape : 'Oval';
      const confidence = Math.max(
        1,
        Math.min(100, Math.round(Number(parsed.confidence) || 88))
      );
      const proportionSummary =
        typeof parsed.proportionSummary === 'string' && parsed.proportionSummary.trim()
          ? parsed.proportionSummary.trim()
          : 'Balanced facial thirds and jawline alignment calibrated for clean African hairline framing.';

      const rawStyles = Array.isArray(parsed.recommendedStyles) ? parsed.recommendedStyles : [];
      if (rawStyles.length === 0) {
        res.status(502).json({
          error: 'Could not generate hairstyle recommendations from this photo. Please try again.',
        });
        return;
      }

      const recommendedStyles = rawStyles.slice(0, 3).map((item) => ({
        name: String(item.name || 'Tailored Abuja Style').trim(),
        whyItFits: String(item.whyItFits || 'Complements your facial symmetry and hairline.').trim(),
        estimatedPriceNGN: Math.max(2000, Math.round(Number(item.estimatedPriceNGN) || 15000)),
        durationLabel: String(item.durationLabel || '1 hr').trim(),
        mapFilterTag: String(
          item.mapFilterTag ||
            (gender === 'women'
              ? 'Waist-Length Boho Knotless'
              : 'Low Taper Fade + Sponge Curls')
        ).trim(),
        shopCategory:
          item.shopCategory && ALLOWED_SHOP_CATEGORIES.has(item.shopCategory)
            ? item.shopCategory
            : gender === 'women'
            ? 'Braids & Attachments'
            : "Men's Fade & Beard Gear",
      }));

      res.json({
        faceShape,
        confidence,
        proportionSummary,
        recommendedStyles,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Vision analysis failed';
      console.error('[api/analyze-face] error:', msg);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(403).json({
          error: 'Gemini API key permission issue. Please check Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'AI scanner quota is temporarily busy. Please wait a moment and try again.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to analyze photo right now. Please try again or use a sample/manual selection.',
      });
    }
  });

  app.post('/api/virtual-tryon', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Please verify GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      selfieBase64?: unknown;
      selfieMimeType?: unknown;
      referenceBase64?: unknown;
      referenceMimeType?: unknown;
      gender?: unknown;
    };

    const gender =
      typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const selfieMime =
      typeof body?.selfieMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.selfieMimeType)
        ? body.selfieMimeType
        : 'image/jpeg';
    const refMime =
      typeof body?.referenceMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.referenceMimeType)
        ? body.referenceMimeType
        : 'image/jpeg';
    const selfieData =
      typeof body?.selfieBase64 === 'string' ? sanitizeBase64Image(body.selfieBase64) : null;
    const refData =
      typeof body?.referenceBase64 === 'string' ? sanitizeBase64Image(body.referenceBase64) : null;

    if (!gender || !selfieData || !refData) {
      res.status(400).json({
        error: 'Please provide both your selfie photo and a valid hairstyle reference image (JPEG, PNG, or WebP).',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 60000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const promptText = `For a ${gender === 'women' ? 'woman' : 'man'}: Transfer ONLY the hairstyle (hair shape, texture, braid pattern, fade, or wig install) from the second reference image onto the person in the first selfie. Preserve the person's exact face, skin tone, facial features, expression, clothing, and background lighting completely unchanged. Make the hairline blend look natural and realistic.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-nano-banana-3',
        input: [
          {
            type: 'image',
            mime_type: selfieMime,
            data: selfieData,
          },
          {
            type: 'image',
            mime_type: refMime,
            data: refData,
          },
          {
            type: 'text',
            text: promptText,
          },
        ],
        response_format: {
          type: 'image',
          aspect_ratio: '3:4',
          image_size: '1K',
        },
        store: false,
      });

      let outputData: string | undefined = interaction.output_image?.data;
      let outputMime: string = interaction.output_image?.mime_type || 'image/png';

      if (!outputData) {
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'image' && block.data) {
                outputData = block.data;
                outputMime = block.mime_type || 'image/png';
                break;
              }
            }
          }
          if (outputData) break;
        }
      }

      if (!outputData) {
        res.status(502).json({
          error: 'Could not generate virtual try-on preview from these images. Please try a clearer front-facing photo.',
        });
        return;
      }

      res.json({
        previewDataUrl: `data:${outputMime};base64,${outputData}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Virtual try-on failed';
      console.error('[api/virtual-tryon] error:', msg);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(403).json({
          error:
            'Nano Banana 3 virtual try-on rendering requires a billing-enabled Gemini API key in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error:
            'Nano Banana 3 virtual try-on quota is currently limited on this tier. Select a billing-enabled API key in Settings > Secrets or try again shortly.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to render virtual try-on preview right now. Please try again.',
      });
    }
  });

  app.post('/api/style-fit-and-care', async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Please verify GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      selfieBase64?: unknown;
      selfieMimeType?: unknown;
      referenceBase64?: unknown;
      referenceMimeType?: unknown;
      gender?: unknown;
      styleName?: unknown;
    };

    const gender =
      typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const selfieMime =
      typeof body?.selfieMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.selfieMimeType)
        ? body.selfieMimeType
        : 'image/jpeg';
    const refMime =
      typeof body?.referenceMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.referenceMimeType)
        ? body.referenceMimeType
        : 'image/jpeg';
    const selfieData =
      typeof body?.selfieBase64 === 'string' ? sanitizeBase64Image(body.selfieBase64) : null;
    const refData =
      typeof body?.referenceBase64 === 'string' ? sanitizeBase64Image(body.referenceBase64) : null;
    const styleName = sanitizePromptLabel(body?.styleName);

    if (!gender || !selfieData || !refData) {
      res.status(400).json({
        error: 'Please provide both your selfie photo and a valid hairstyle reference image.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 25000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction =
        'You are a master Nigerian barber and celebrity hairstylist in Abuja. Compare the person in Image 1 (selfie) with the requested hairstyle in Image 2 (style reference). Give honest face-proportion and hairline compatibility feedback, exact practical tweaks to tell their Nigerian braider or barber (parting size, lace density, fade height, length adjustment), and a custom maintenance routine tailored to Nigerian heat, humidity, and Abuja salon/barbershop practices. If either image is completely blurry, blank, or unusable, set imagesValid to false with a concise invalidReason. When valid, return strict JSON matching the schema with exactly 3 practical recommendedProducts.';

      const userPrompt = `Evaluate how well the reference hairstyle in Image 2${
        styleName ? ` ("${styleName}")` : ''
      } suits the ${gender === 'women' ? 'woman' : 'man'} in Image 1, and build a Nigerian daily/night/wash hair care guide with 3 recommended products.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: [
          {
            type: 'image',
            mime_type: selfieMime,
            data: selfieData,
          },
          {
            type: 'image',
            mime_type: refMime,
            data: refData,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: STYLE_FIT_AND_CARE_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Empty response from Gemini Style Fit.');
      }

      const parsed = JSON.parse(rawText) as {
        imagesValid?: boolean;
        invalidReason?: string;
        matchScore?: number;
        verdict?: string;
        whyAndSuggestions?: string;
        hairCareRoutine?: {
          daily?: string;
          nighttime?: string;
          washAndRefresh?: string;
          expectedLifespan?: string;
        };
        recommendedProducts?: Array<{
          name?: string;
          purpose?: string;
          shopCategory?: string;
        }>;
      };

      if (parsed.imagesValid === false) {
        res.status(422).json({
          error:
            parsed.invalidReason ||
            'Could not clearly evaluate one of the photos. Please upload a clearer portrait and hairstyle reference.',
        });
        return;
      }

      const matchScore = Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore) || 82)));
      const verdict =
        parsed.verdict && ALLOWED_VERDICTS.has(parsed.verdict)
          ? parsed.verdict
          : matchScore >= 85
          ? 'Great Match'
          : matchScore >= 65
          ? 'Good with Tweaks'
          : 'Consider an Alternative';

      const whyAndSuggestions =
        typeof parsed.whyAndSuggestions === 'string' && parsed.whyAndSuggestions.trim()
          ? parsed.whyAndSuggestions.trim()
          : 'Balanced proportion match. Ask your stylist to feather the perimeter and customize edge density to match your natural hairline.';

      const routine = parsed.hairCareRoutine ?? {};
      const hairCareRoutine = {
        daily:
          String(routine.daily || '').trim() ||
          'Lightly mist scalp or crown daily and seal moisture with a lightweight botanical oil.',
        nighttime:
          String(routine.nighttime || '').trim() ||
          'Wrap securely in a breathable satin bonnet or durag before sleep to prevent friction and frizz.',
        washAndRefresh:
          String(routine.washAndRefresh || '').trim() ||
          'Cleanse scalp every 10–14 days with diluted sulfate-free shampoo and pat dry after Abuja heat exposure.',
        expectedLifespan: String(routine.expectedLifespan || '').trim() || '3–5 weeks',
      };

      const rawProducts = Array.isArray(parsed.recommendedProducts) ? parsed.recommendedProducts : [];
      const fallbackCategory =
        gender === 'women' ? 'Edge & Hair Care' : "Men's Fade & Beard Gear";
      const fallbackProducts = [
        {
          name: gender === 'women' ? 'Satin Bonnet' : 'Silk Compression Durag',
          purpose: 'Locks moisture overnight and minimizes friction frizz.',
          shopCategory: 'Edge & Hair Care',
        },
        {
          name: gender === 'women' ? 'Mousse / Edge Control' : '360 Wave Brush',
          purpose: 'Keeps hairline crisp and lay-flat through Nigerian humidity.',
          shopCategory: fallbackCategory,
        },
        {
          name: 'Tea Tree Scalp Oil',
          purpose: 'Soothes scalp tension and prevents dry flaking.',
          shopCategory: 'Edge & Hair Care',
        },
      ];

      const normalizedProducts = [...rawProducts, ...fallbackProducts].slice(0, 3).map((item) => ({
        name: String(item.name || 'Satin Bonnet').trim(),
        purpose: String(item.purpose || 'Supports clean style longevity in humid weather.').trim(),
        shopCategory:
          item.shopCategory && ALLOWED_SHOP_CATEGORIES.has(item.shopCategory)
            ? item.shopCategory
            : fallbackCategory,
      }));

      res.json({
        matchScore,
        verdict,
        whyAndSuggestions,
        hairCareRoutine,
        recommendedProducts: normalizedProducts,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Style fit evaluation failed';
      console.error('[api/style-fit-and-care] error:', msg);
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(403).json({
          error: 'Gemini API key permission issue. Please check Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'AI style evaluator quota is temporarily busy. Please wait a moment and try again.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to analyze style fit and care guide right now. Please try again.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GroomOS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
