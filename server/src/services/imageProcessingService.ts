import sharp from 'sharp';
import PDFDocument from 'pdfkit';
import { GoogleGenerativeAI } from '@google/generative-ai';
import SystemSettings from '../models/SystemSettings';

export type ResizeUnit = 'px' | 'mm' | 'cm' | 'inch';
export type ResizeFitMode = 'cover' | 'contain' | 'fill';
export type OutputImageFormat = 'jpeg' | 'png' | 'webp';

export interface ImageResizePreset {
  id: string;
  labelBn: string;
  labelEn: string;
  widthPx: number;
  heightPx: number;
  dpi: number;
  defaultMaxKb?: number;
  defaultFit: ResizeFitMode;
  description: string;
}

export const IMAGE_RESIZE_PRESETS: Record<string, ImageResizePreset> = {
  pp_bd: {
    id: 'pp_bd',
    labelBn: 'পাসপোর্ট সাইজ (BD 40×50 mm)',
    labelEn: 'Passport Size (BD 40×50 mm)',
    widthPx: 472, // 40mm @ 300 DPI
    heightPx: 591, // 50mm @ 300 DPI
    dpi: 300,
    defaultFit: 'cover',
    description: '40×50 mm (472×591 px @ 300 DPI)'
  },
  pp_intl: {
    id: 'pp_intl',
    labelBn: 'আন্তর্জাতিক পাসপোর্ট (35×45 mm)',
    labelEn: 'International Passport (35×45 mm)',
    widthPx: 413, // 35mm @ 300 DPI
    heightPx: 531, // 45mm @ 300 DPI
    dpi: 300,
    defaultFit: 'cover',
    description: '35×45 mm (413×531 px @ 300 DPI)'
  },
  pp_us: {
    id: 'pp_us',
    labelBn: 'US পাসপোর্ট / ভিসা (2×2 inch)',
    labelEn: 'US Passport / Visa (2×2 inch)',
    widthPx: 600,
    heightPx: 600,
    dpi: 300,
    defaultFit: 'cover',
    description: '2×2 inch (600×600 px @ 300 DPI)'
  },
  stamp: {
    id: 'stamp',
    labelBn: 'স্ট্যাম্প সাইজ (20×25 mm)',
    labelEn: 'Stamp Size (20×25 mm)',
    widthPx: 236, // 20mm @ 300 DPI
    heightPx: 295, // 25mm @ 300 DPI
    dpi: 300,
    defaultFit: 'cover',
    description: '20×25 mm (236×295 px @ 300 DPI)'
  },
  job_photo: {
    id: 'job_photo',
    labelBn: 'চাকরির ছবি / Teletalk (300×300 px)',
    labelEn: 'BD Job / Teletalk Photo (300×300 px)',
    widthPx: 300,
    heightPx: 300,
    dpi: 300,
    defaultMaxKb: 100,
    defaultFit: 'cover',
    description: '300×300 px (≤ 100 KB)'
  },
  signature: {
    id: 'signature',
    labelBn: 'স্বাক্ষর / Signature (300×80 px)',
    labelEn: 'Signature (300×80 px)',
    widthPx: 300,
    heightPx: 80,
    dpi: 300,
    defaultMaxKb: 60,
    defaultFit: 'contain',
    description: '300×80 px (≤ 60 KB)'
  },
  photo_3r: {
    id: 'photo_3r',
    labelBn: '3R প্রিন্ট (3.5×5 inch)',
    labelEn: '3R Print (3.5×5 inch)',
    widthPx: 1050,
    heightPx: 1500,
    dpi: 300,
    defaultFit: 'cover',
    description: '3.5×5 inch (1050×1500 px @ 300 DPI)'
  },
  photo_4r: {
    id: 'photo_4r',
    labelBn: '4R প্রিন্ট (4×6 inch)',
    labelEn: '4R Print (4×6 inch)',
    widthPx: 1200,
    heightPx: 1800,
    dpi: 300,
    defaultFit: 'cover',
    description: '4×6 inch (1200×1800 px @ 300 DPI)'
  },
  square: {
    id: 'square',
    labelBn: 'স্কয়ার / প্রোফাইল (1080×1080 px)',
    labelEn: 'Square / Profile (1080×1080 px)',
    widthPx: 1080,
    heightPx: 1080,
    dpi: 96,
    defaultFit: 'cover',
    description: '1080×1080 px'
  },
  youtube_thumb: {
    id: 'youtube_thumb',
    labelBn: 'YouTube Thumbnail (1280×720 px)',
    labelEn: 'YouTube Thumbnail (1280×720 px)',
    widthPx: 1280,
    heightPx: 720,
    dpi: 96,
    defaultFit: 'cover',
    description: '1280×720 px (16:9)'
  }
};

export interface ParsedImageResizeIntent {
  presetId?: string;
  widthPx: number;
  heightPx: number;
  dpi: number;
  maxKb?: number;
  fit: ResizeFitMode;
  format: OutputImageFormat;
  label: string;
}

export interface ResizedImageResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  dpi: number;
  label: string;
}

export interface MultiImagePdfResult {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  pageCount: number;
  imageCount: number;
  layout: 'nid' | 'two-per-page' | 'one-per-page';
}

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9'
};

export function normalizeDigits(text: string): string {
  return (text || '').replace(/[০-৯]/g, d => BN_TO_EN_DIGITS[d] || d);
}

export function unitToPixels(value: number, unit: ResizeUnit, dpi = 300): number {
  if (unit === 'mm') return Math.max(16, Math.round((value / 25.4) * dpi));
  if (unit === 'cm') return Math.max(16, Math.round((value / 2.54) * dpi));
  if (unit === 'inch') return Math.max(16, Math.round(value * dpi));
  return Math.max(16, Math.round(value));
}

function clampDim(px: number): number {
  return Math.min(6000, Math.max(16, Math.round(px)));
}

/**
 * Parse natural Bengali / Banglish / English image resize command.
 * Examples:
 * - "এটা pp size করে দাও"
 * - "passport size 100kb er niche koro"
 * - "300x300 px kore daw"
 * - "35x45 mm"
 * - "2x2 inch"
 * - "stamp size"
 * - "signature 300x80"
 */
export function detectImageResizeIntent(rawText: string): ParsedImageResizeIntent | null {
  const normalized = normalizeDigits((rawText || '').trim());
  if (!normalized) return null;

  const lower = normalized.toLowerCase();

  // Extract optional max file size in KB or MB (e.g., "100kb", "50 kb er niche", "1mb")
  let maxKb: number | undefined;
  const kbMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:kb|কেবি|কিলোবাইট)/i);
  const mbMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:mb|এমবি|মেগাবাইট)/i);
  if (kbMatch) {
    const val = parseFloat(kbMatch[1]);
    if (val >= 5 && val <= 10240) maxKb = Math.round(val);
  } else if (mbMatch) {
    const val = parseFloat(mbMatch[1]);
    if (val >= 0.05 && val <= 15) maxKb = Math.round(val * 1024);
  }

  // Output format preference
  let format: OutputImageFormat = 'jpeg';
  if (/\bpng\b|পিএনজি/i.test(lower)) format = 'png';
  else if (/\bwebp\b/i.test(lower)) format = 'webp';

  // Fit mode preference
  let explicitFit: ResizeFitMode | undefined;
  if (/(?:no\s*crop|don'?t\s*crop|contain|পুরোটা\s*রাখ|কাটবে\s*না|ক্রপ\s*করবে\s*না|ফিট\s*কর)/i.test(lower)) {
    explicitFit = 'contain';
  } else if (/(?:stretch|exact\s*fill|টেনে\s*বড়)/i.test(lower)) {
    explicitFit = 'fill';
  }

  // 1. Check explicit W x H dimensions first (e.g. "300x300", "35x45 mm", "2x2 inch", "3.5 by 4.5 cm")
  const dimMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(?:px|pixel|pixels|পিক্সেল|mm|মিমি|cm|সেমি|in|inch|inches|ইঞ্চি|")?\s*(?:x|×|\*|by|বাই)\s*(\d+(?:\.\d+)?)\s*(px|pixel|pixels|পিক্সেল|mm|মিমি|মিলিমিটার|cm|সেমি|সেন্টিমিটার|in|inch|inches|ইঞ্চি|")?/i
  );

  // Also check if unit appeared after the first number only (e.g. "2 inch x 2 inch")
  const firstUnitMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(px|pixel|pixels|পিক্সেল|mm|মিমি|মিলিমিটার|cm|সেমি|সেন্টিমিটার|in|inch|inches|ইঞ্চি|")\s*(?:x|×|\*|by|বাই)\s*(\d+(?:\.\d+)?)/i
  );

  if (dimMatch) {
    const wRaw = parseFloat(dimMatch[1]);
    const hRaw = parseFloat(dimMatch[2]);
    const rawUnit = (dimMatch[3] || firstUnitMatch?.[2] || '').toLowerCase();

    if (wRaw > 0 && hRaw > 0) {
      let unit: ResizeUnit = 'px';
      if (/^(?:mm|মিমি|মিলিমিটার)$/.test(rawUnit)) unit = 'mm';
      else if (/^(?:cm|সেমি|সেন্টিমিটার)$/.test(rawUnit)) unit = 'cm';
      else if (/^(?:in|inch|inches|ইঞ্চি|")$/.test(rawUnit)) unit = 'inch';
      else if (/^(?:px|pixel|pixels|পিক্সেল)$/.test(rawUnit)) unit = 'px';
      else {
        // Smart heuristic when unit omitted: small numbers like 2x2 or 1.5x2 are inches; 35x45 could be mm if passport mentioned
        if (wRaw <= 15 && hRaw <= 15) {
          unit = 'inch';
        } else if (
          wRaw <= 100 &&
          hRaw <= 100 &&
          /(?:passport|pp|পাসপোর্ট|পিপি|stamp|স্ট্যাম্প|mm)/i.test(lower)
        ) {
          unit = 'mm';
        } else {
          unit = 'px';
        }
      }

      const dpi = unit === 'px' ? 300 : 300;
      const widthPx = clampDim(unitToPixels(wRaw, unit, dpi));
      const heightPx = clampDim(unitToPixels(hRaw, unit, dpi));
      const unitLabel = unit === 'px' ? 'px' : unit;

      return {
        widthPx,
        heightPx,
        dpi,
        maxKb,
        fit: explicitFit || 'cover',
        format,
        label:
          unit === 'px'
            ? `${widthPx}×${heightPx} px`
            : `${wRaw}×${hRaw} ${unitLabel} (${widthPx}×${heightPx} px)`
      };
    }
  }

  // 2. Check named presets
  // US / 2x2 passport
  if (/(?:us\s*(?:passport|visa)|আমেরিকান\s*পাসপোর্ট|ইউএস\s*পাসপোর্ট)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.pp_us;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // International / UK / Schengen / Indian passport (35x45mm)
  if (/(?:international\s*passport|uk\s*passport|schengen|আন্তর্জাতিক\s*পাসপোর্ট|ভিসা\s*সাইজ|visa\s*size)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.pp_intl;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // BD Standard Passport / PP Size
  // IMPORTANT: Never match bare "passport" / "পাসপোর্ট" alone (e.g. "Roni sikder er passport dau to", "Amar document passport cheyechi")
  // because users store & retrieve their actual Passport document in the Document Vault!
  const hasExplicitResizeCue =
    /(?:size|সাইজ|resize|রিসাইজ|crop|ক্রপ|করে\s*(?:দাও|দিন|দে|দেন)|kore\s*(?:da[ow]|de|den)|বানা(?:ও|য়ে|ইয়ে)|bana[ow]|baniye|বানিয়ে)/i.test(
      lower
    );
  const looksLikeDocumentRetrieval =
    /(?:document|ডকুমেন্ট|ফাইল|file|copy|কপি|খুঁজে|দেখাও|দাও\s*তো|dau\s*to|dao\s*to|চেয়েছি|cheyechi|চাইছি|chaic|chaichi|chai\s*roni|এর\s*পাসপোর্ট|er\s*passport|pdf|পিডিএফ|save|সেভ|রাখো)/i.test(
      lower
    ) && !/(?:size|সাইজ|resize|রিসাইজ|\bpp\b|পিপি)/i.test(lower);

  if (
    !looksLikeDocumentRetrieval &&
    (/^(?:pp|পিপি)$/i.test(lower) ||
      /(?:\bpp\s*size\b|\bpp\b(?=\s*(?:করে|করো|কর|দাও|দিন|বান|সাইজ|photo|pic|image|chobi|kore|koro|daw|dao|size))|passpor[td]\s*size|পাসপোর্ট\s*সাইজ|পিপি\s*(?:সাইজ|ছবি|ফটো)?)/i.test(
        lower
      ) ||
      (hasExplicitResizeCue && /(?:passpor[td]|পাসপোর্ট)\s*(?:photo|pic|image|ছবি|ফটো)?/i.test(lower)))
  ) {
    const p = IMAGE_RESIZE_PRESETS.pp_bd;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // Stamp Size (require size/photo/resize cue so "stamp paper" document queries don't misfire)
  if (
    /(?:stamp\s*(?:size|photo|pic)|স্ট্যাম্প\s*(?:সাইজ|ছবি|ফটো))/i.test(lower) ||
    (hasExplicitResizeCue && /(?:stamp|স্ট্যাম্প)/i.test(lower))
  ) {
    const p = IMAGE_RESIZE_PRESETS.stamp;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // BD Job / Teletalk Photo
  if (/(?:teletalk|টেলিটক|job\s*(?:photo|size|pic)|চাকরির\s*(?:ছবি|সাইজ|ফটো)|bcs\s*photo)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.job_photo;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // Signature (require size/resize cue so retrieving a saved signature doc doesn't misfire)
  if (
    /(?:signature\s*(?:size|resize)|সিগনেচার\s*(?:সাইজ|রিসাইজ)|স্বাক্ষর\s*(?:সাইজ|রিসাইজ))/i.test(lower) ||
    (hasExplicitResizeCue && /(?:signature|সিগনেচার|স্বাক্ষর)/i.test(lower))
  ) {
    const p = IMAGE_RESIZE_PRESETS.signature;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb: maxKb ?? p.defaultMaxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // 3R / 4R Print sizes
  if (/(?:\b3r\b|৩আর)/i.test(lower) && /(?:size|resize|সাইজ|রিসাইজ|photo|pic|ছবি|করে|করো|বান)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.photo_3r;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  if (/(?:\b4r\b|৪আর)/i.test(lower) && /(?:size|resize|সাইজ|রিসাইজ|photo|pic|ছবি|করে|করো|বান)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.photo_4r;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // YouTube Thumbnail
  if (/(?:youtube\s*thumb|thumbnail|থাম্বনেইল)/i.test(lower) && /(?:size|resize|সাইজ|রিসাইজ|করে|করো|বান)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.youtube_thumb;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // Square
  if (/(?:square|স্কয়ার|স্কয়ার|1:1)/i.test(lower) && /(?:size|resize|সাইজ|রিসাইজ|crop|ক্রপ|করে|করো|বান)/i.test(lower)) {
    const p = IMAGE_RESIZE_PRESETS.square;
    return {
      presetId: p.id,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      dpi: p.dpi,
      maxKb,
      fit: explicitFit || p.defaultFit,
      format,
      label: p.labelBn
    };
  }

  // Compress only by KB (keep original dimensions or cap at 1600px, compress under maxKb)
  if (
    maxKb &&
    /(?:compress|reduce|কম্প্রেস|ছোট\s*কর|সাইজ\s*কমা|kb\s*(?:এর\s*)?(?:নিচে|কম|er\s*niche|kore|koro)|রিসাইজ|resize|ছবি|image|photo)/i.test(
      lower
    )
  ) {
    return {
      widthPx: 0, // 0 means preserve original aspect/dimensions
      heightPx: 0,
      dpi: 300,
      maxKb,
      fit: explicitFit || 'contain',
      format,
      label: `কম্প্রেসড (≤ ${maxKb} KB)`
    };
  }

  return null;
}

/**
 * Checks whether the user is asking for a generic resize without specifying size yet
 * (e.g., "ছবি রিসাইজ করবো", "image resize korte chai").
 */
export function isGenericResizePrompt(rawText: string): boolean {
  const lower = normalizeDigits((rawText || '').trim()).toLowerCase();
  if (!lower) return false;
  if (detectImageResizeIntent(lower)) return false;
  return /(?:image\s*resize|photo\s*resize|resize\s*(?:image|photo|pic|koro|kore|korbo|chai)|ছবি\s*রিসাইজ|ইমেজ\s*রিসাইজ|ফটো\s*রিসাইজ|ছবির\s*সাইজ\s*(?:বদলা|পরিবর্তন|ছোট|কম))/i.test(
    lower
  );
}

const PORTRAIT_ID_PRESETS = new Set(['pp_bd', 'pp_intl', 'pp_us', 'stamp', 'job_photo']);

/**
 * Detect main person's head bounding box (top of hair to chin) using Gemini Vision
 * so full-body or wide photos are automatically cropped to clean studio head-and-shoulders framing!
 */
async function detectPersonHeadBox(previewJpegBuffer: Buffer): Promise<[number, number, number, number] | null> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) return null;

  const prompt = `Detect the main person's head (from the very top of their hair to the bottom of their chin/beard) in this photo.
Return ONLY valid JSON:
{
  "hasPerson": true,
  "head_box": [ymin, xmin, ymax, xmax]
}
where head_box uses normalized 0 to 1000 coordinates (0 = top/left, 1000 = bottom/right) tightly enclosing ONLY the person's head (top of hair to bottom of chin, ear to ear). If no person is clearly visible, set "hasPerson": false.`;

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelCandidates = ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];

  for (const modelName of modelCandidates) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 512,
          responseMimeType: 'application/json'
        }
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Gemini head detect timeout (${modelName})`)), 12000)
      );

      const res: any = await Promise.race([
        model.generateContent([
          prompt,
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: previewJpegBuffer.toString('base64')
            }
          }
        ]),
        timeoutPromise
      ]);

      const rawText = (res?.response?.text?.() || '').trim();
      const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = cleanJson.match(/\{[\s\S]*\}/);
      if (!match) continue;

      const parsed = JSON.parse(match[0]);
      if (!parsed.hasPerson) return null;

      const rawBox = Array.isArray(parsed.head_box?.[0]) ? parsed.head_box[0] : parsed.head_box;
      if (Array.isArray(rawBox) && rawBox.length === 4) {
        const nums = rawBox.map((n: any) => Number(n));
        if (nums.every((n: number) => Number.isFinite(n) && n >= 0 && n <= 1000)) {
          return [nums[0], nums[1], nums[2], nums[3]];
        }
      }
      return null;
    } catch (err: any) {
      console.warn(`[SmartPortraitCrop] ${modelName} failed:`, err?.status || err?.message || err);
    }
  }
  return null;
}

/**
 * Resize an image buffer cleanly with Sharp.
 * Uses EXIF auto-rotate, AI head-and-shoulders framing for passport/ID photos (when full body is shown),
 * smart attention cropping, DPI metadata, and optional iterative KB-limit compression.
 */
export async function resizeImageBuffer(
  inputBuffer: Buffer,
  options: {
    widthPx: number;
    heightPx: number;
    dpi?: number;
    maxKb?: number;
    fit?: ResizeFitMode;
    format?: OutputImageFormat;
    label?: string;
    baseFilename?: string;
    presetId?: string;
    smartPortraitCrop?: boolean;
  }
): Promise<ResizedImageResult> {
  const dpi = options.dpi || 300;
  const fit: ResizeFitMode = options.fit || 'cover';
  const format: OutputImageFormat = options.format || 'jpeg';
  const targetWidth = options.widthPx > 0 ? clampDim(options.widthPx) : undefined;
  const targetHeight = options.heightPx > 0 ? clampDim(options.heightPx) : undefined;

  // Auto-orient EXIF first so portrait crop math works on upright pixel dimensions
  let sourceBuffer = await sharp(inputBuffer).rotate().toBuffer();

  const shouldTryPortraitCrop =
    fit === 'cover' &&
    Boolean(targetWidth && targetHeight) &&
    (options.smartPortraitCrop === true ||
      (options.smartPortraitCrop !== false &&
        ((options.presetId && PORTRAIT_ID_PRESETS.has(options.presetId)) ||
          /(?:passport|পাসপোর্ট|stamp|স্ট্যাম্প|teletalk|চাকরির)/i.test(options.label || ''))));

  if (shouldTryPortraitCrop && targetWidth && targetHeight) {
    try {
      const srcMeta = await sharp(sourceBuffer).metadata();
      const W = srcMeta.width || 0;
      const H = srcMeta.height || 0;

      if (W >= 80 && H >= 80) {
        const preview = await sharp(sourceBuffer)
          .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 80 })
          .toBuffer();

        const headBox = await detectPersonHeadBox(preview);
        if (headBox) {
          const [ymin, xmin, ymax, xmax] = headBox;
          const headTop = (ymin / 1000) * H;
          const headBottom = (ymax / 1000) * H;
          const headH = Math.max(16, headBottom - headTop);
          const faceCenterX = (((xmin + xmax) / 2) / 1000) * W;
          const targetAspect = targetWidth / targetHeight;

          // Standard Passport / ID head-and-shoulders framing:
          // ~0.35 * headH headroom above hair, ~1.10 * headH below chin (down to shoulders/chest)
          let cropH = headH * 2.45;
          let cropW = cropH * targetAspect;

          if (cropW > W) {
            cropW = W;
            cropH = cropW / targetAspect;
          }
          if (cropH > H) {
            cropH = H;
            cropW = cropH * targetAspect;
          }

          let top = Math.round(headTop - headH * 0.35);
          let left = Math.round(faceCenterX - cropW / 2);

          if (top < 0) top = 0;
          if (top + cropH > H) top = Math.max(0, Math.round(H - cropH));
          if (left < 0) left = 0;
          if (left + cropW > W) left = Math.max(0, Math.round(W - cropW));

          const extractW = Math.min(W - left, Math.max(16, Math.round(cropW)));
          const extractH = Math.min(H - top, Math.max(16, Math.round(cropH)));

          if (extractW >= 32 && extractH >= 32) {
            sourceBuffer = await sharp(sourceBuffer)
              .extract({ left, top, width: extractW, height: extractH })
              .toBuffer();
          }
        }
      }
    } catch (portraitErr: any) {
      console.warn('[SmartPortraitCrop] Fallback to standard crop:', portraitErr?.message || portraitErr);
    }
  }

  const buildPipeline = (quality: number) => {
    let img = sharp(sourceBuffer);

    if (targetWidth || targetHeight) {
      img = img.resize({
        width: targetWidth,
        height: targetHeight,
        fit,
        position: fit === 'cover' ? sharp.strategy.attention : 'centre',
        background: { r: 255, g: 255, b: 255, alpha: 1 },
        withoutEnlargement: false
      });
    }

    if (format === 'jpeg') {
      img = img.flatten({ background: { r: 255, g: 255, b: 255 } }).jpeg({
        quality,
        mozjpeg: true
      });
    } else if (format === 'webp') {
      img = img.webp({ quality });
    } else {
      img = img.png({ compressionLevel: 9 });
    }

    return img.withMetadata({ density: dpi });
  };

  let quality = 92;
  let outputBuffer = await buildPipeline(quality).toBuffer();

  // If maxKb is set, iteratively lower quality to fit under target file size
  if (options.maxKb && options.maxKb > 0) {
    const maxBytes = options.maxKb * 1024;
    if (outputBuffer.length > maxBytes) {
      // If format was PNG, switch to JPEG to honor KB constraint
      const effectiveFormat: OutputImageFormat = format === 'png' ? 'jpeg' : format;
      for (const q of [82, 72, 62, 52, 42, 34, 26, 20]) {
        quality = q;
        let img = sharp(sourceBuffer);
        if (targetWidth || targetHeight) {
          img = img.resize({
            width: targetWidth,
            height: targetHeight,
            fit,
            position: fit === 'cover' ? sharp.strategy.attention : 'centre',
            background: { r: 255, g: 255, b: 255, alpha: 1 },
            withoutEnlargement: false
          });
        }
        if (effectiveFormat === 'webp') {
          img = img.webp({ quality: q });
        } else {
          img = img.flatten({ background: { r: 255, g: 255, b: 255 } }).jpeg({ quality: q, mozjpeg: true });
        }
        outputBuffer = await img.withMetadata({ density: dpi }).toBuffer();
        if (outputBuffer.length <= maxBytes) break;
      }
    }
  }

  const finalMeta = await sharp(outputBuffer).metadata();
  const finalWidth = finalMeta.width || targetWidth || 0;
  const finalHeight = finalMeta.height || targetHeight || 0;
  const finalFormat = finalMeta.format === 'png' ? 'png' : finalMeta.format === 'webp' ? 'webp' : 'jpeg';
  const ext = finalFormat === 'jpeg' ? 'jpg' : finalFormat;
  const mimeType =
    finalFormat === 'png' ? 'image/png' : finalFormat === 'webp' ? 'image/webp' : 'image/jpeg';

  const safeBase = (options.baseFilename || 'Smriti_Resized')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\w\u0980-\u09FF-]+/g, '_')
    .slice(0, 40);
  const filename = `${safeBase}_${finalWidth}x${finalHeight}.${ext}`;

  return {
    buffer: outputBuffer,
    filename,
    mimeType,
    width: finalWidth,
    height: finalHeight,
    sizeBytes: outputBuffer.length,
    dpi,
    label: options.label || `${finalWidth}×${finalHeight} px`
  };
}

/**
 * Detect whether user wants a multi-image / NID 2-sided single-page PDF.
 */
export function detectMultiImagePdfIntent(rawText: string): {
  isNidOrCard: boolean;
  wantsSinglePage: boolean;
  isMultiImagePdf: boolean;
} {
  const lower = normalizeDigits((rawText || '').trim()).toLowerCase();
  if (!lower) return { isNidOrCard: false, wantsSinglePage: false, isMultiImagePdf: false };

  const hasPdfWord = /(?:\bpdf\b|পিডিএফ)/i.test(lower);
  const isNidOrCard =
    /(?:\bnid\b|national\s*id|smart\s*card|id\s*card|driving\s*licen|birth\s*cert|এনআইডি|আইডি\s*কার্ড|স্মার্ট\s*কার্ড|ভোটার\s*আইডি|জন্ম\s*নিবন্ধন|২\s*পাশ|দুই\s*পাশ|2\s*pash|duipash|front\s*(?:and|&|\+)?\s*back|সামনে\s*(?:ও|আর|এবং)?\s*পেছনে)/i.test(
      lower
    );
  const wantsSinglePage =
    /(?:1\s*page|one\s*page|ek\s*page|single\s*page|এক\s*পেজ|১\s*পেজ|উপর\s*নিচ|upor\s*nic|top\s*(?:and|&)\s*bottom|একসাথে|eksathe|2\s*ta\s*(?:image|chobi|pic|photo)|২\s*টা\s*(?:ছবি|ইমেজ)|দুইটা\s*(?:ছবি|ইমেজ))/i.test(
      lower
    );

  return {
    isNidOrCard,
    wantsSinglePage,
    isMultiImagePdf: hasPdfWord && (isNidOrCard || wantsSinglePage)
  };
}

interface SmartCardAnalysis {
  isCardOrDocument: boolean;
  side: 'front' | 'back' | 'unknown';
  rotationDegrees: 0 | 90 | 180 | 270;
  box_2d?: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0..1000
}

async function getGeminiApiKey(): Promise<string | null> {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try {
    const settings = await SystemSettings.findOne().lean();
    return (settings as any)?.geminiApiKey || null;
  } catch {
    return null;
  }
}

/**
 * Use Gemini Vision to tightly detect an NID/ID card/document bounding box,
 * determine exact clockwise rotation needed to make it upright & horizontal, and identify front vs back.
 */
async function analyzeCardCropAndOrientation(previewJpegBuffer: Buffer): Promise<SmartCardAnalysis | null> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) return null;

  const prompt = `Analyze this photo of a card/document carefully.
Task:
1. "isCardOrDocument": true if this photo contains an ID card / NID / Smart Card / License / Passport / rectangular card or document.
2. "side": "front" (person's face photo or National ID header), "back" (black barcode strip, address, or MRZ lines like I<BGD<<<), or "unknown".
3. "box_2d": tight bounding box [ymin, xmin, ymax, xmax] (0 to 1000 scale) of ONLY the card itself (strictly excluding table/desk/bed/background).
4. "topEdgeLocation": Look at the raw input image AS-IS (do NOT rotate mentally). Which edge of the photo ("top", "bottom", "left", or "right") is the TOP of the card closest to?
   - For FRONT of an ID card: the TOP of the card is the header ("National ID Card" / "গণপ্রজাতন্ত্রী বাংলাদেশ সরকার") and the top of the person's head.
   - For BACK of an ID card: the TOP of the card is the wide black BARCODE strip (the 3 lines of "<<<" MRZ text are at the BOTTOM of the card).
   Answer ONLY which edge of the current photo ("top" | "bottom" | "left" | "right") the card's TOP edge (header or barcode) is on!

Return ONLY valid JSON:
{"isCardOrDocument": true, "side": "front", "topEdgeLocation": "right", "box_2d": [230, 114, 856, 915]}`;

  const edgeToRotation: Record<string, 0 | 90 | 180 | 270> = {
    top: 0,
    left: 90,
    bottom: 180,
    right: 270
  };

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelCandidates = ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-2.0-flash'];

  for (const modelName of modelCandidates) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 1024,
          responseMimeType: 'application/json'
        }
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Gemini card crop timeout (${modelName})`)), 15000)
      );

      const res: any = await Promise.race([
        model.generateContent([
          prompt,
          {
            inlineData: {
              mimeType: 'image/jpeg',
              data: previewJpegBuffer.toString('base64')
            }
          }
        ]),
        timeoutPromise
      ]);

      const rawText = (res?.response?.text?.() || '').trim();
      const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
      const match = cleanJson.match(/\{[\s\S]*\}/);
      if (!match) continue;

      const parsed = JSON.parse(match[0]);
      const validRotations = [0, 90, 180, 270];
      let rotationDegrees: 0 | 90 | 180 | 270 = 0;

      if (typeof parsed.topEdgeLocation === 'string' && parsed.topEdgeLocation.toLowerCase() in edgeToRotation) {
        rotationDegrees = edgeToRotation[parsed.topEdgeLocation.toLowerCase()];
      } else if (validRotations.includes(Number(parsed.rotationDegrees))) {
        rotationDegrees = Number(parsed.rotationDegrees) as 0 | 90 | 180 | 270;
      }

      const side: 'front' | 'back' | 'unknown' =
        parsed.side === 'front' ? 'front' : parsed.side === 'back' ? 'back' : 'unknown';

      let box_2d: [number, number, number, number] | undefined;
      const rawBox = Array.isArray(parsed.box_2d?.[0]) ? parsed.box_2d[0] : parsed.box_2d;
      if (Array.isArray(rawBox) && rawBox.length === 4) {
        const nums = rawBox.map((n: any) => Number(n));
        if (nums.every((n: number) => Number.isFinite(n) && n >= 0 && n <= 1000)) {
          box_2d = [nums[0], nums[1], nums[2], nums[3]];
        }
      }

      return {
        isCardOrDocument: Boolean(parsed.isCardOrDocument),
        side,
        rotationDegrees,
        box_2d
      };
    } catch (err: any) {
      console.warn(`[SmartCardCrop] ${modelName} failed:`, err?.status || err?.message || err);
    }
  }

  return null;
}

/**
 * Auto-orient EXIF, smartly crop out background around NID/ID cards, and rotate upright to readable landscape.
 */
async function smartCropAndOrientImage(
  inputBuffer: Buffer,
  enableSmartCrop: boolean
): Promise<{ buffer: Buffer; width: number; height: number; side: 'front' | 'back' | 'unknown'; isCard: boolean }> {
  // Step 1: Apply EXIF rotation and normalize into a clean high-res RGB buffer
  const baseBuffer = await sharp(inputBuffer)
    .rotate()
    .resize({
      width: 2000,
      height: 2000,
      fit: 'inside',
      withoutEnlargement: true
    })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: 94, mozjpeg: true })
    .toBuffer();

  const baseMeta = await sharp(baseBuffer).metadata();
  const baseW = baseMeta.width || 1000;
  const baseH = baseMeta.height || 700;

  let side: 'front' | 'back' | 'unknown' = 'unknown';
  let isCard = false;
  let workingBuffer = baseBuffer;

  if (enableSmartCrop) {
    const previewBuffer = await sharp(baseBuffer)
      .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();

    const analysis = await analyzeCardCropAndOrientation(previewBuffer);
    if (analysis) {
      side = analysis.side;
      isCard = analysis.isCardOrDocument;

      let pipeline = sharp(baseBuffer);

      // Apply tight crop if card/document bounding box is clearly inside the photo
      if (analysis.isCardOrDocument && analysis.box_2d) {
        const [ymin, xmin, ymax, xmax] = analysis.box_2d;
        const boxHFrac = (ymax - ymin) / 1000;
        const boxWFrac = (xmax - xmin) / 1000;
        const areaFrac = boxWFrac * boxHFrac;

        if (boxWFrac >= 0.18 && boxHFrac >= 0.18 && areaFrac <= 0.98) {
          const left = Math.max(0, Math.round((xmin / 1000) * baseW));
          const top = Math.max(0, Math.round((ymin / 1000) * baseH));
          const right = Math.min(baseW, Math.round((xmax / 1000) * baseW));
          const bottom = Math.min(baseH, Math.round((ymax / 1000) * baseH));
          const cropW = right - left;
          const cropH = bottom - top;

          if (cropW >= 80 && cropH >= 80) {
            pipeline = pipeline.extract({ left, top, width: cropW, height: cropH });
          }
        }
      }

      // Apply upright clockwise rotation (0, 90, 180, 270)
      if (analysis.rotationDegrees) {
        pipeline = pipeline.rotate(analysis.rotationDegrees);
      }

      workingBuffer = await pipeline
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality: 94, mozjpeg: true })
        .toBuffer();
    }
  }

  const finalMeta = await sharp(workingBuffer).metadata();
  return {
    buffer: workingBuffer,
    width: finalMeta.width || baseW,
    height: finalMeta.height || baseH,
    side,
    isCard
  };
}

/**
 * Combine 2 (or more) images neatly onto A4 PDF page(s).
 * - Automatically detects & crops NID / ID cards (removing table/background), rotates them upright horizontally,
 *   places Front on TOP and Back on BOTTOM, and aligns both cleanly on a SINGLE A4 page!
 * - For >2 images: places 2 per A4 page (top & bottom) in 'two-per-page'/'nid' mode, or 1 per page in 'one-per-page' mode.
 */
export async function buildImagesToPdfBuffer(
  images: Array<{ buffer: Buffer; mimeType?: string; filename?: string }>,
  options?: {
    layout?: 'auto' | 'nid' | 'two-per-page' | 'one-per-page';
    title?: string;
    smartCrop?: boolean;
  }
): Promise<MultiImagePdfResult> {
  if (!images || images.length === 0) {
    throw new Error('অন্তত একটি ছবি প্রদান করুন');
  }

  const enableSmartCrop = options?.smartCrop !== false;

  // Smart crop + upright orientation in parallel for fast turnaround
  const processedImages = await Promise.all(
    images.map(img => smartCropAndOrientImage(img.buffer, enableSmartCrop))
  );

  const detectedAnyCard = processedImages.some(img => img.isCard);

  // If exactly 2 images and we detected Front & Back, ensure Front is ALWAYS on top and Back on bottom!
  if (processedImages.length === 2) {
    const [first, second] = processedImages;
    if (first.side === 'back' && second.side === 'front') {
      processedImages.reverse();
    }
  }

  const effectiveLayout: 'nid' | 'two-per-page' | 'one-per-page' =
    options?.layout && options.layout !== 'auto'
      ? options.layout
      : processedImages.length === 2 && detectedAnyCard
        ? 'nid'
        : processedImages.length >= 2
          ? 'two-per-page'
          : 'one-per-page';

  const A4_WIDTH = 595.28;
  const A4_HEIGHT = 841.89;

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      autoFirstPage: false,
      info: {
        Title: options?.title || (effectiveLayout === 'nid' ? 'NID Card PDF' : 'Smriti Images PDF'),
        Creator: 'Smriti Life AI'
      }
    });

    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', err => reject(err));

    const drawCardAt = (
      img: { buffer: Buffer; width: number; height: number },
      x: number,
      y: number,
      w: number,
      h: number,
      drawBorder: boolean
    ) => {
      doc.image(img.buffer, x, y, { width: w, height: h });
      if (drawBorder) {
        doc
          .save()
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .rect(x, y, w, h)
          .stroke()
          .restore();
      }
    };

    if (effectiveLayout === 'one-per-page') {
      const marginX = 36;
      const marginY = 40;
      const boxW = A4_WIDTH - marginX * 2;
      const boxH = A4_HEIGHT - marginY * 2;

      for (const img of processedImages) {
        doc.addPage({ size: 'A4', margin: 0 });
        const scale = Math.min(boxW / img.width, boxH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        drawCardAt(
          img,
          marginX + (boxW - drawW) / 2,
          marginY + (boxH - drawH) / 2,
          drawW,
          drawH,
          false
        );
      }
    } else {
      // 'nid' or 'two-per-page' -> Place 2 images cleanly stacked top & bottom on each A4 page
      const isNid = effectiveLayout === 'nid' || detectedAnyCard;
      const marginX = isNid ? 54 : 42;
      const marginY = isNid ? 48 : 42;
      const middleGap = isNid ? 28 : 26;

      const maxBoxW = A4_WIDTH - marginX * 2;
      const maxSlotH = (A4_HEIGHT - marginY * 2 - middleGap) / 2;

      for (let i = 0; i < processedImages.length; i += 2) {
        doc.addPage({ size: 'A4', margin: 0 });
        const topImg = processedImages[i];
        const bottomImg = processedImages[i + 1];

        const topScale = Math.min(maxBoxW / topImg.width, maxSlotH / topImg.height);
        let topW = topImg.width * topScale;
        let topH = topImg.height * topScale;

        if (bottomImg) {
          const botScale = Math.min(maxBoxW / bottomImg.width, maxSlotH / bottomImg.height);
          let botW = bottomImg.width * botScale;
          let botH = bottomImg.height * botScale;

          // If both are cards with similar widths, match their widths so they align like a pro NID photocopy!
          if (isNid && Math.abs(topW - botW) / Math.max(topW, botW) < 0.25) {
            const unifiedW = Math.min(topW, botW);
            topH = (topH / topW) * unifiedW;
            topW = unifiedW;
            botH = (botH / botW) * unifiedW;
            botW = unifiedW;
          }

          // Center the top+bottom pair cleanly vertically on the A4 page (matching reference screenshot!)
          const totalPairH = topH + middleGap + botH;
          const startY = Math.max(marginY, (A4_HEIGHT - totalPairH) / 2);

          drawCardAt(topImg, (A4_WIDTH - topW) / 2, startY, topW, topH, true);
          drawCardAt(bottomImg, (A4_WIDTH - botW) / 2, startY + topH + middleGap, botW, botH, true);
        } else {
          drawCardAt(topImg, (A4_WIDTH - topW) / 2, (A4_HEIGHT - topH) / 2, topW, topH, true);
        }
      }
    }

    doc.end();
  });

  const pageCount =
    effectiveLayout === 'one-per-page'
      ? processedImages.length
      : Math.ceil(processedImages.length / 2);

  const safeTitle = (
    options?.title || (effectiveLayout === 'nid' || detectedAnyCard ? 'NID_Card_1Page' : 'Smriti_Images_PDF')
  )
    .replace(/\.pdf$/i, '')
    .replace(/[^\w\u0980-\u09FF-]+/g, '_')
    .slice(0, 45);

  return {
    buffer: pdfBuffer,
    filename: `${safeTitle}.pdf`,
    mimeType: 'application/pdf',
    pageCount,
    imageCount: processedImages.length,
    layout: effectiveLayout
  };
}
