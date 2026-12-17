import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { GoogleGenerativeAI } from '@google/generative-ai';
import UserDocument, { IUserDocument } from '../models/UserDocument';
import SystemSettings from '../models/SystemSettings';

const UPLOADS_DIR = path.join(__dirname, '../../uploads/documents');

// Ensure directory exists
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

/**
 * Check if an item is a consumable/grocery item tracked for lifespan duration
 */
export function isConsumableItem(text: string): boolean {
  if (!text) return false;
  return /(?:সিলিন্ডার|cylinder|গ্যাস\s*সিলিন্ডার|টিস্যু|tissue|তেল|oil|চাল|rice|ডাল|চিনি|ব্যাটারি|battery|ফিল্টার|filter|সাবান|soap|শ্যাম্পু|shampoo|লাইফস্প্যান|grocery)/i.test(text);
}

/**
 * Automatically categorize document based on text/title/filename
 */
export function detectDocumentCategory(text: string, isImage?: boolean): {
  category: 'Prescription' | 'Medical Report' | 'NID/Card' | 'Certificate' | 'Invoice/Bill' | 'Logo/Design' | 'Company/Office' | 'Utility Bill' | 'Photo/Memory' | 'Legal/Agreement' | 'Gadget / Electronics' | 'Ticket / Travel' | 'Item Lifespan/Grocery' | 'Other' | string;
  tags: string[];
} {
  const lower = (text || '').toLowerCase();
  const tags: string[] = [];

  // Gadget / Electronics / Mobile / Accessories
  if (
    lower.includes('powerbank') ||
    lower.includes('power bank') ||
    lower.includes('পাওয়ার ব্যাংক') ||
    lower.includes('পাওয়ারব্যাংক') ||
    lower.includes('charger') ||
    lower.includes('চার্জার') ||
    lower.includes('iphone') ||
    lower.includes('আইফোন') ||
    lower.includes('mobile') ||
    lower.includes('মোবাইল') ||
    lower.includes('phone') ||
    lower.includes('ফোন') ||
    lower.includes('laptop') ||
    lower.includes('ল্যাপটপ') ||
    lower.includes('gadget') ||
    lower.includes('গ্যাজেট') ||
    lower.includes('headphone') ||
    lower.includes('হেডফোন') ||
    lower.includes('earphone') ||
    lower.includes('ইয়ারফোন') ||
    lower.includes('airpod') ||
    lower.includes('এয়ারপড') ||
    lower.includes('watch') ||
    lower.includes('ঘড়ি') ||
    lower.includes('ঘড়ি') ||
    lower.includes('smartwatch') ||
    lower.includes('battery') ||
    lower.includes('ব্যাটারি') ||
    lower.includes('cable') ||
    lower.includes('ক্যাবল')
  ) {
    tags.push('gadget', 'electronics', 'device', 'চার্জার', 'পাওয়ার ব্যাংক');
    return { category: 'Gadget / Electronics', tags };
  }

  // Ticket / Travel / Token
  if (
    lower.includes('ticket') ||
    lower.includes('টিকিট') ||
    lower.includes('token') ||
    lower.includes('টোকেন') ||
    lower.includes('bus') ||
    lower.includes('buss') ||
    lower.includes('বাস') ||
    lower.includes('train') ||
    lower.includes('ট্রেন') ||
    lower.includes('flight') ||
    lower.includes('বিমান') ||
    lower.includes('boarding pass')
  ) {
    tags.push('ticket', 'travel', 'ভ্রমণ', 'টিকিট', 'টোকেন');
    return { category: 'Ticket / Travel', tags };
  }

  // Logo / Design / Branding
  if (
    lower.includes('logo') ||
    lower.includes('লোগো') ||
    lower.includes('design') ||
    lower.includes('ডিজাইন') ||
    lower.includes('branding') ||
    lower.includes('ব্র্যান্ডিং') ||
    lower.includes('icon') ||
    lower.includes('আইকন') ||
    lower.includes('banner') ||
    lower.includes('ব্যানার') ||
    lower.includes('poster') ||
    lower.includes('পোস্টার') ||
    lower.includes('mascot') ||
    lower.includes('মাসকট')
  ) {
    tags.push('logo', 'লোগো', 'design', 'ডিজাইন', 'branding');
    return { category: 'Logo/Design', tags };
  }

  // Company / Office / Business
  if (
    lower.includes('company') ||
    lower.includes('কোম্পানি') ||
    lower.includes('অফিস') ||
    lower.includes('office') ||
    lower.includes('business') ||
    lower.includes('ব্যবসা') ||
    lower.includes('meeting') ||
    lower.includes('মিটিং')
  ) {
    tags.push('company', 'কোম্পানি', 'office', 'অফিস', 'business');
    return { category: 'Company/Office', tags };
  }

  // Utility Bill
  if (
    lower.includes('বিদ্যুৎ') ||
    lower.includes('কারেন্ট') ||
    lower.includes('electricity') ||
    lower.includes('gas bill') ||
    lower.includes('গ্যাস বিল') ||
    lower.includes('পানি বিল') ||
    lower.includes('water bill') ||
    lower.includes('wifi') ||
    lower.includes('ওয়াইফাই') ||
    lower.includes('ইন্টারনেট') ||
    lower.includes('internet')
  ) {
    tags.push('utility', 'bill', 'বিদ্যুৎ বিল', 'ইউটিলিটি');
    return { category: 'Utility Bill', tags };
  }

  // Prescription
  if (
    lower.includes('প্রেসক্রিপশন') ||
    lower.includes('প্রেস্ক্রিপশন') ||
    lower.includes('prescription') ||
    lower.includes('ডাক্তার') ||
    lower.includes('doctor') ||
    lower.includes('ওষুধ') ||
    lower.includes('ঔষধ')
  ) {
    tags.push('prescription', 'প্রেসক্রিপশন', 'doctor', 'ডাক্তার');
    return { category: 'Prescription', tags };
  }

  // Medical Report
  if (
    lower.includes('রিপোর্ট') ||
    lower.includes('report') ||
    lower.includes('টেস্ট') ||
    lower.includes('test') ||
    lower.includes('ব্লাড') ||
    lower.includes('blood') ||
    lower.includes('x-ray') ||
    lower.includes('এক্সরে') ||
    lower.includes('আল্ট্রা') ||
    lower.includes('ultra') ||
    lower.includes('lab') ||
    lower.includes('ল্যাব')
  ) {
    tags.push('report', 'রিপোর্ট', 'medical', 'test', 'ল্যাব');
    return { category: 'Medical Report', tags };
  }

  // NID / Identification Card / Passport
  if (
    lower.includes('এনআইডি') ||
    lower.includes('nid') ||
    lower.includes('পরিচয়পত্র') ||
    lower.includes('পরিচয়পত্র') ||
    lower.includes('পাসপোর্ট') ||
    lower.includes('passport') ||
    lower.includes('স্মার্ট কার্ড') ||
    lower.includes('smart card') ||
    lower.includes('লাইসেন্স') ||
    lower.includes('license') ||
    lower.includes('কার্ড') ||
    lower.includes('card')
  ) {
    if (lower.includes('পাসপোর্ট') || lower.includes('passport')) {
      tags.push('passport', 'পাসপোর্ট');
    }
    if (lower.includes('লাইসেন্স') || lower.includes('license')) {
      tags.push('license', 'লাইসেন্স');
    }
    if (
      lower.includes('এনআইডি') ||
      lower.includes('nid') ||
      lower.includes('পরিচয়পত্র') ||
      lower.includes('পরিচয়পত্র') ||
      lower.includes('স্মার্ট কার্ড') ||
      lower.includes('smart card')
    ) {
      tags.push('nid', 'এনআইডি', 'smart card');
    }
    tags.push('card');
    return { category: 'NID/Card', tags };
  }

  // Certificate / Educational
  if (
    lower.includes('সার্টিফিকেট') ||
    lower.includes('certificate') ||
    lower.includes('সনদ') ||
    lower.includes('মার্কশিট') ||
    lower.includes('marksheet') ||
    lower.includes('ডিগ্রি') ||
    lower.includes('degree')
  ) {
    tags.push('certificate', 'সার্টিফিকেট', 'সনদ');
    return { category: 'Certificate', tags };
  }

  // Invoice / Bill / Receipt
  if (
    lower.includes('রিসিপ্ট') ||
    lower.includes('receipt') ||
    lower.includes('বিল') ||
    lower.includes('bill') ||
    lower.includes('ভাউচার') ||
    lower.includes('voucher') ||
    lower.includes('চালান') ||
    lower.includes('invoice') ||
    lower.includes('মেমো') ||
    lower.includes('memo')
  ) {
    tags.push('receipt', 'রিসিপ্ট', 'bill', 'বিল', 'invoice');
    return { category: 'Invoice/Bill', tags };
  }

  // Photo / Personal Memory
  if (
    lower.includes('ছবি') ||
    lower.includes('photo') ||
    lower.includes('pic') ||
    lower.includes('picture') ||
    lower.includes('সেলফি') ||
    lower.includes('selfie') ||
    lower.includes('স্মৃতি') ||
    lower.includes('memory')
  ) {
    tags.push('photo', 'ছবি', 'memory', 'স্মৃতি');
    return { category: 'Photo/Memory', tags };
  }

  // Legal / Agreement
  if (
    lower.includes('চুক্তিপত্র') ||
    lower.includes('agreement') ||
    lower.includes('দলিল') ||
    lower.includes('deed') ||
    lower.includes('stamp') ||
    lower.includes('স্ট্যাম্প') ||
    lower.includes('ভাড়া চুক্তি')
  ) {
    tags.push('legal', 'agreement', 'চুক্তিপত্র');
    return { category: 'Legal/Agreement', tags };
  }

  // Item Lifespan / Grocery
  if (
    lower.includes('সিলিন্ডার') ||
    lower.includes('cylinder') ||
    lower.includes('টিস্যু') ||
    lower.includes('tissue') ||
    lower.includes('তেল') ||
    lower.includes('oil') ||
    lower.includes('চাল') ||
    lower.includes('rice')
  ) {
    tags.push('consumable', 'lifespan', 'grocery', 'ব্যবহার');
    return { category: 'Item Lifespan/Grocery', tags };
  }

  if (isImage) {
    tags.push('photo', 'ছবি', 'image');
    return { category: 'Photo/Memory', tags };
  }

  tags.push('document', 'file', 'ফাইল');
  return { category: 'Other', tags };
}

/**
 * Save binary file buffer to disk
 */
export async function saveFileToDisk(
  buffer: Buffer,
  originalFilename: string,
  mimeType: string
): Promise<{ fileName: string; fileUrl: string; fileSize: number; diskPath: string }> {
  const ext = path.extname(originalFilename) || getExtensionFromMime(mimeType) || '.bin';
  const randomSuffix = crypto.randomBytes(6).toString('hex');
  const safeBase = path.basename(originalFilename, ext).replace(/[^\w\d-_]/g, '_');
  const fileName = `doc_${Date.now()}_${safeBase}_${randomSuffix}${ext}`;
  const diskPath = path.join(UPLOADS_DIR, fileName);

  await fs.promises.writeFile(diskPath, buffer);
  const fileSize = buffer.length;
  const fileUrl = `/uploads/documents/${fileName}`;

  return { fileName, fileUrl, fileSize, diskPath };
}

function getExtensionFromMime(mime: string): string {
  switch (mime) {
    case 'application/pdf':
      return '.pdf';
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'application/msword':
      return '.doc';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return '.docx';
    default:
      return '';
  }
}

/**
 * Upload buffer to Meta WhatsApp Graph API to get a media_id for sending
 */
export async function uploadBufferToMeta(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneNumberId) return null;

  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    formData.append('file', blob, filename);
    formData.append('type', mimeType);
    formData.append('messaging_product', 'whatsapp');

    const res = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`
      },
      body: formData,
      signal: AbortSignal.timeout(20000)
    });

    const data = (await res.json()) as any;
    if (res.ok && data?.id) {
      return data.id;
    }
    console.warn('[MetaMediaUpload] Failed response:', data);
    return null;
  } catch (err) {
    console.error('[MetaMediaUpload] Exception:', err);
    return null;
  }
}

/**
 * Load document file buffer from disk, embedded base64 data, or on-demand DB fetch
 */
export async function getDocumentBuffer(doc: IUserDocument | any): Promise<Buffer | null> {
  if (!doc) return null;

  // 1. If base64 data is already in memory
  if (doc.fileData) {
    try {
      return Buffer.from(doc.fileData, 'base64');
    } catch (e) {
      console.error('[DocumentService] Base64 decode error:', e);
    }
  }

  // 2. Try loading from disk
  const baseName = path.basename(doc.fileUrl || doc.fileName || '');
  if (baseName) {
    const candidates = [
      path.join(__dirname, '../../uploads/documents', baseName),
      path.join(__dirname, '../uploads/documents', baseName),
      path.join(process.cwd(), 'uploads/documents', baseName),
      path.join(process.cwd(), 'server/uploads/documents', baseName)
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        try {
          return await fs.promises.readFile(c);
        } catch (e) {}
      }
    }
  }

  // 3. Fallback: If document was queried with .select('-fileData'), fetch fileData directly from DB by _id
  if (doc._id) {
    try {
      const fullDoc = await UserDocument.findById(doc._id).select('fileData fileName mimeType fileUrl').lean();
      if (fullDoc && fullDoc.fileData) {
        const buffer = Buffer.from(fullDoc.fileData, 'base64');
        // Cache to disk if possible
        if (baseName) {
          const saveDir = path.join(process.cwd(), 'uploads/documents');
          if (!fs.existsSync(saveDir)) {
            fs.mkdirSync(saveDir, { recursive: true });
          }
          fs.promises.writeFile(path.join(saveDir, baseName), buffer).catch(() => {});
        }
        return buffer;
      }
    } catch (e) {
      console.error('[DocumentService] Failed to load document fileData from DB:', e);
    }
  }

  return null;
}

/**
 * Calculate usage/lifespan duration elapsed since an item or document was saved
 */
export function calculateItemDuration(createdAt: Date | string | number): {
  days: number;
  hours: number;
  minutes: number;
  durationTextBn: string;
  durationTextEn: string;
  savedDateBn: string;
  savedDateEn: string;
  savedTimeBn: string;
  savedTimeEn: string;
} {
  const created = new Date(createdAt);
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - created.getTime());
  const diffDays = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  const diffHours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const diffMins = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));

  const toBn = (n: number) => n.toString().replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);

  let durationTextBn = '';
  let durationTextEn = '';

  if (diffDays === 0) {
    if (diffHours === 0 && diffMins <= 5) {
      durationTextBn = 'আজকে মাত্র কিছুক্ষণ আগে সেভ করা হয়েছে (১ম দিন চলছে)';
      durationTextEn = 'Saved just moments ago today (Day 1 running)';
    } else if (diffHours === 0) {
      durationTextBn = `আজকে প্রায় ${toBn(diffMins)} মিনিট আগে সেভ করা হয়েছে (১ম দিন চলছে)`;
      durationTextEn = `Saved about ${diffMins} minutes ago today (Day 1 running)`;
    } else {
      durationTextBn = `আজকে প্রায় ${toBn(diffHours)} ঘণ্টা আগে সেভ করা হয়েছে (১ম দিন চলছে)`;
      durationTextEn = `Saved about ${diffHours} hour${diffHours > 1 ? 's' : ''} ago today (Day 1 running)`;
    }
  } else if (diffDays === 1) {
    durationTextBn = '১ দিন অতিবাহিত হয়েছে (২য় দিন চলছে)';
    durationTextEn = '1 day elapsed (Day 2 running)';
  } else {
    durationTextBn = `${toBn(diffDays)} দিন অতিবাহিত হয়েছে (${toBn(diffDays + 1)}তম দিন চলছে)`;
    durationTextEn = `${diffDays} days elapsed (Day ${diffDays + 1} running)`;
  }

  const savedDateBn = created.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka'
  });
  const savedTimeBn = created.toLocaleTimeString('bn-BD', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka'
  });

  const savedDateEn = created.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka'
  });
  const savedTimeEn = created.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Dhaka'
  });

  return {
    days: diffDays,
    hours: diffHours,
    minutes: diffMins,
    durationTextBn,
    durationTextEn,
    savedDateBn,
    savedDateEn,
    savedTimeBn,
    savedTimeEn
  };
}

// Common synonym / transliteration dictionary across Bengali and English/Banglish
const synonymMap: Record<string, string[]> = {
  'টিস্যু': ['tishu', 'tissue', 'টিসু', 'tisu'],
  'টিসু': ['tishu', 'tissue', 'টিস্যু', 'tisu'],
  'tishu': ['টিস্যু', 'টিসু', 'tissue', 'tisu'],
  'tissue': ['টিস্যু', 'টিসু', 'tishu', 'tisu'],
  'tisu': ['টিস্যু', 'টিসু', 'tishu', 'tissue'],
  'বক্স': ['box', 'baksho', 'বাক্স'],
  'বাক্স': ['box', 'baksho', 'বক্স'],
  'box': ['বক্স', 'বাক্স', 'baksho'],
  'বোতল': ['bottol', 'botol', 'bottle', 'bottole'],
  'bottol': ['বোতল', 'botol', 'bottle', 'bottole'],
  'botol': ['বোতল', 'bottol', 'bottle', 'bottole'],
  'bottle': ['বোতল', 'bottol', 'botol', 'bottole'],
  'bottole': ['বোতল', 'bottol', 'botol', 'bottle'],
  'পাসপোর্ট': ['passport', 'passpost'],
  'passport': ['পাসপোর্ট', 'passpost'],
  'লাইসেন্স': ['license', 'licence', 'licenses', 'licences', 'bike license', 'বাইক লাইসেন্স', 'ড্রাইভিং লাইসেন্স'],
  'license': ['লাইসেন্স', 'licence', 'licenses', 'licences', 'bike license', 'বাইক লাইসেন্স', 'driving license'],
  'licence': ['লাইসেন্স', 'license', 'licenses', 'licences'],
  'licenses': ['লাইসেন্স', 'license', 'licence', 'licences'],
  'licences': ['লাইসেন্স', 'license', 'licence', 'licenses'],
  'চাবি': ['key', 'chabi', 'keys'],
  'chabi': ['চাবি', 'key', 'keys'],
  'key': ['chabi', 'চাবি', 'keys'],
  'keys': ['chabi', 'চাবি', 'key'],
  'বাইক': ['bike', 'motorcycle', 'মোটরসাইকেল'],
  'bike': ['বাইক', 'motorcycle', 'মোটরসাইকেল'],
  'সিলিন্ডার': ['cylinder', 'silindar', 'silinder', 'selinder'],
  'cylinder': ['সিলিন্ডার', 'silindar', 'silinder', 'selinder'],
  'silindar': ['সিলিন্ডার', 'cylinder', 'silinder'],
  'silinder': ['সিলিন্ডার', 'cylinder', 'silindar'],
  'গ্যাস': ['gas'],
  'gas': ['গ্যাস'],
  'চাল': ['chal', 'rice', 'chaler'],
  'chal': ['চাল', 'rice', 'chaler'],
  'chaler': ['চাল', 'chal', 'rice'],
  'ডাল': ['dal', 'daler'],
  'dal': ['ডাল', 'daler'],
  'daler': ['ডাল', 'dal'],
  'তেল': ['tel', 'oil', 'teler'],
  'tel': ['তেল', 'oil', 'teler'],
  'teler': ['তেল', 'tel', 'oil'],
  'ওষুধ': ['medicine', 'osudh', 'oushodh', 'osud', 'ঔষধ'],
  'ঔষধ': ['medicine', 'osudh', 'oushodh', 'osud', 'ওষুধ'],
  'medicine': ['ওষুধ', 'ঔষধ', 'osudh', 'oushodh'],
  'osudh': ['ওষুধ', 'ঔষধ', 'medicine'],
  'সাবান': ['saban', 'soap'],
  'saban': ['সাবান', 'soap'],
  'soap': ['সাবান', 'saban'],
  'শ্যাম্পু': ['shampoo', 'shampu'],
  'shampoo': ['শ্যাম্পু', 'shampu'],
  'shampu': ['শ্যাম্পু', 'shampoo'],
  'প্রেসক্রিপশন': ['prescription', 'প্রেস্ক্রিপশন', 'prescrip'],
  'প্রেস্ক্রিপশন': ['prescription', 'প্রেসক্রিপশন', 'prescrip'],
  'prescription': ['প্রেসক্রিপশন', 'প্রেস্ক্রিপশন', 'prescrip'],
  'রিপোর্ট': ['report', 'টেস্ট', 'test'],
  'report': ['রিপোর্ট', 'টেস্ট', 'test'],
  'এনআইডি': ['nid', 'ভোটার', 'national id', 'স্মার্ট কার্ড', 'স্মার্টকার্ড'],
  'nid': ['এনআইডি', 'ভোটার', 'national id', 'স্মার্ট কার্ড'],
  'সার্টিফিকেট': ['certificate', 'সনদ'],
  'certificate': ['সার্টিফিকেট', 'সনদ'],
  'বিল': ['bill', 'ইনভয়েস', 'invoice', 'ভাউচার', 'voucher', 'রিসিপ্ট', 'receipt'],
  'bill': ['বিল', 'ইনভয়েস', 'invoice', 'ভাউচার', 'voucher', 'রিসিপ্ট', 'receipt'],
  'রিসিপ্ট': ['receipt', 'বিল', 'bill', 'ভাউচার'],
  'receipt': ['রিসিপ্ট', 'বিল', 'bill', 'ভাউচার'],
  'ট্যাক্স': ['tax', 'আয়কর', 'aykor', 'ট্যাক্স ফাইল', 'tax file', 'রিটার্ন', 'টিন'],
  'tax': ['ট্যাক্স', 'আয়কর', 'aykor', 'tax file', 'ট্যাক্স ফাইল', 'return', 'tin'],
  'আয়কর': ['tax', 'ট্যাক্স', 'aykor', 'tax file'],
  'aykor': ['tax', 'ট্যাক্স', 'আয়কর', 'tax file'],
  'pdf': ['fdp', 'পিডিএফ', 'file', 'doc'],
  'fdp': ['pdf', 'পিডিএফ', 'file', 'doc'],
  'powerbank': ['power bank', 'পাওয়ারব্যাংক', 'পাওয়ার ব্যাংক', 'পাওয়ার'],
  'charger': ['চার্জার', 'cable', 'ক্যাবল', 'adapter', 'এডাপ্টার'],
  'চার্জার': ['charger', 'cable', 'ক্যাবল'],
  'iphone': ['আইফোন', 'apple', 'ios'],
  'আইফোন': ['iphone', 'apple'],
  'ticket': ['token', 'টিকিট', 'টোকেন', 'বাসের টিকিট'],
  'টিকিট': ['ticket', 'token', 'টোকেন'],
  'token': ['ticket', 'টোকেন', 'টিকিট'],
  'টোকেন': ['token', 'ticket', 'টিকিট'],
  'bus': ['buss', 'বাস', 'বাসের']
};

export function convertBengaliDigitsToEnglish(str: string): string {
  if (!str) return '';
  const bnToEn: Record<string, string> = {
    '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
    '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9'
  };
  return str.replace(/[০-৯]/g, (d) => bnToEn[d] || d);
}

export function convertEnglishDigitsToBengali(str: string | number): string {
  if (str === undefined || str === null) return '';
  const enToBn: Record<string, string> = {
    '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪',
    '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯'
  };
  return str.toString().replace(/[0-9]/g, (d) => enToBn[d] || d);
}

/**
 * Extract 4-digit calendar year (1990 - 2099) from Bengali or English text
 */
export function extractYearFromText(text: string): number | null {
  if (!text) return null;
  const normalized = convertBengaliDigitsToEnglish(text);
  const match = normalized.match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
  if (match) {
    const yr = parseInt(match[1], 10);
    if (yr >= 1990 && yr <= 2099) {
      return yr;
    }
  }
  return null;
}

/**
 * Determine the associated year of a user document
 */
export function getDocYear(doc: IUserDocument): number {
  const titleYear = extractYearFromText(doc.title);
  if (titleYear) return titleYear;

  const notesYear = extractYearFromText(doc.notes || '');
  if (notesYear) return notesYear;

  if (doc.createdAt) {
    const yr = new Date(doc.createdAt).getFullYear();
    if (!isNaN(yr) && yr >= 1990 && yr <= 2099) return yr;
  }

  return new Date().getFullYear();
}

function getTermVariants(term: string): string[] {
  const clean = term.toLowerCase().trim();
  const variants = new Set<string>([clean]);
  const syns = synonymMap[clean];
  if (syns) {
    syns.forEach((s) => variants.add(s.toLowerCase().trim()));
  }
  return Array.from(variants);
}

export interface SpecificDocType {
  id: string;
  nameBn: string;
  nameEn: string;
  pattern: RegExp;
  docMatches: (doc: any) => boolean;
}

export const SPECIFIC_DOC_TYPES: SpecificDocType[] = [
  {
    id: 'nid',
    nameBn: 'এনআইডি (NID) কার্ড',
    nameEn: 'NID Card',
    pattern: /(?:এনআইডি|জাতীয়\s*পরিচয়পত্র|জাতীয়\s*পরিচয়পত্র|ভোটার\s*আইডি|ভোটার\s*কার্ড|স্মার্ট\s*কার্ড|স্মার্টকার্ড|\bnid\b|\bvoter\s*id\b|\bsmart\s*card\b|\bnational\s*id\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || []).filter((t: string) => t !== 'card' && t !== 'NID/Card')].join(' ');
      return /(?:এনআইডি|জাতীয়\s*পরিচয়পত্র|জাতীয়\s*পরিচয়পত্র|ভোটার\s*আইডি|ভোটার\s*কার্ড|স্মার্ট\s*কার্ড|স্মার্টকার্ড|\bnid\b|\bvoter\s*id\b|\bsmart\s*card\b|\bnational\s*id\b)/i.test(text);
    }
  },
  {
    id: 'passport',
    nameBn: 'পাসপোর্ট',
    nameEn: 'Passport',
    pattern: /(?:পাসপোর্ট|\bpassports?\b|\bpassposts?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:পাসপোর্ট|\bpassports?\b|\bpassposts?\b)/i.test(text);
    }
  },
  {
    id: 'trade_license',
    nameBn: 'ট্রেড লাইসেন্স',
    nameEn: 'Trade License',
    pattern: /(?:ট্রেড\s*লাইসেন্স|\btrade\s*licen[sc]es?\b|\btread\s*licen[sc]es?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:ট্রেড|\btrade\b)/i.test(text) && /(?:লাইসেন্স|\blicen[sc]es?\b)/i.test(text);
    }
  },
  {
    id: 'bike_license',
    nameBn: 'বাইক লাইসেন্স / গাড়ির কাগজ',
    nameEn: 'Bike / Vehicle License',
    pattern: /(?:বাইক\s*লাইসেন্স|মোটরসাইকেল\s*লাইসেন্স|\bbike\s*licen[sc]es?\b|\bvehicle\s*licen[sc]es?\b|\bregistration\s*certificate\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      const hasVehicle = /(?:বাইক|মোটরসাইকেল|\bbike\b|\bmotorcycle\b|\bvehicle\b)/i.test(text);
      const hasLicense = /(?:লাইসেন্স|\blicen[sc]es?\b|রেজিস্ট্রেশন|registration|কাগজ|দলিল|certificate|ব্লুবুক|blue\s*book)/i.test(text);
      const isKey = /(?:চাবি|\bkeys?\b)/i.test(text);
      return (hasVehicle && hasLicense && !isKey) || (/(?:bike\s*licen[sc]es?|বাইক\s*লাইসেন্স)/i.test(text) && !isKey);
    }
  },
  {
    id: 'key',
    nameBn: 'চাবি',
    nameEn: 'Key',
    pattern: /(?:চাবি|চাবিটা|চাবিগুলো|\bkeys?\b|\bchabi\b|\bchabita\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:চাবি|\bkeys?\b|\bchabi\b)/i.test(text);
    }
  },
  {
    id: 'driving_license',
    nameBn: 'ড্রাইভিং লাইসেন্স',
    nameEn: 'Driving License',
    pattern: /(?:ড্রাইভিং\s*লাইসেন্স|\bdriving\s*licen[sc]es?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      const isKey = /(?:চাবি|\bkeys?\b)/i.test(text);
      return /(?:ড্রাইভিং|\bdriving\b)/i.test(text) && /(?:লাইসেন্স|\blicen[sc]es?\b)/i.test(text) && !isKey;
    }
  },
  {
    id: 'license_general',
    nameBn: 'লাইসেন্স',
    nameEn: 'License',
    pattern: /(?:লাইসেন্স|\blicen[sc]es?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      const isKey = /(?:চাবি|\bkeys?\b)/i.test(text);
      return /(?:লাইসেন্স|\blicen[sc]es?\b)/i.test(text) && !isKey;
    }
  },
  {
    id: 'prescription',
    nameBn: 'প্রেসক্রিপশন',
    nameEn: 'Prescription',
    pattern: /(?:প্রেসক্রিপশন|প্রেস্ক্রিপশন|ডাক্তারের\s*(?:কাগজ|পরামর্শ|ফাইল)|\bprescriptions?\b|\brx\b|\bprescrips?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:প্রেসক্রিপশন|প্রেস্ক্রিপশন|ডাক্তার|\bprescription\b|\brx\b|\bdoctor\b)/i.test(text);
    }
  },
  {
    id: 'medical_report',
    nameBn: 'মেডিকেল টেস্ট রিপোর্ট',
    nameEn: 'Medical Test Report',
    pattern: /(?:মেডিকেল\s*রিপোর্ট|টেস্ট\s*রিপোর্ট|ব্লাড\s*টেস্ট|এক্সরে|আল্ট্রা|\bmedical\s*reports?\b|\blab\s*reports?\b|\btest\s*reports?\b|\bx-?rays?\b|\bultrasounds?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:রিপোর্ট|\breports?\b|টেস্ট|\btests?\b|lab|ল্যাব|x-ray|এক্সরে)/i.test(text);
    }
  },
  {
    id: 'birth_certificate',
    nameBn: 'জন্ম নিবন্ধন',
    nameEn: 'Birth Certificate',
    pattern: /(?:জন্ম\s*নিবন্ধন|জন্ম\s*সনদ|\bbirth\s*cert(?:ificates?)?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:জন্ম|\bbirth\b)/i.test(text);
    }
  },
  {
    id: 'certificate',
    nameBn: 'সার্টিফিকেট / সনদ',
    nameEn: 'Certificate',
    pattern: /(?:সার্টিফিকেট|সনদ|\bcertificates?\b|\bdiplomas?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:সার্টিফিকেট|সনদ|\bcertificates?\b|\bdiplomas?\b)/i.test(text);
    }
  },
  {
    id: 'marksheet',
    nameBn: 'মার্কশিট / ট্রান্সক্রিপ্ট',
    nameEn: 'Marksheet / Transcript',
    pattern: /(?:মার্কশিট|ট্রান্সক্রিপ্ট|\bmarksheets?\b|\btranscripts?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:মার্কশিট|ট্রান্সক্রিপ্ট|\bmarksheets?\b|\btranscripts?\b)/i.test(text);
    }
  },
  {
    id: 'tin_tax',
    nameBn: 'টিন / ট্যাক্স সার্টিফিকেট',
    nameEn: 'TIN / Tax Certificate',
    pattern: /(?:টিন\s*(?:সার্টিফিকেট)?|ট্যাক্স\s*(?:ফাইল|সার্টিফিকেট)?|আয়কর|\btin\s*(?:certificates?)?\b|\btax\s*(?:file|certificates?)?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:টিন|\btin\b|ট্যাক্স|\btax\b|আয়কর)/i.test(text);
    }
  },
  {
    id: 'utility_bill',
    nameBn: 'ইউটিলিটি বিল',
    nameEn: 'Utility Bill',
    pattern: /(?:বিদ্যুৎ\s*বিল|কারেন্ট\s*বিল|গ্যাস\s*বিল|পানি\s*বিল|ওয়াইফাই\s*বিল|\belectricity\s*bills?\b|\bgas\s*bills?\b|\bwater\s*bills?\b|\bwifi\s*bills?\b|\butility\s*bills?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:বিদ্যুৎ|কারেন্ট|গ্যাস|পানি|ওয়াইফাই|electricity|gas|water|wifi|utility)/i.test(text) && /(?:বিল|\bbills?\b)/i.test(text);
    }
  },
  {
    id: 'bill_receipt',
    nameBn: 'বিল / মানি রিসিট / ইনভয়েস',
    nameEn: 'Bill / Receipt / Invoice',
    pattern: /(?:রিসিপ্ট|রশিদ|ভাউচার|চালান|ইনভয়েস|মেমো|\breceipts?\b|\binvoices?\b|\bvouchers?\b|\bmemos?\b|\bbills?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, doc.category, ...(doc.tags || [])].join(' ');
      return /(?:রিসিপ্ট|রশিদ|ভাউচার|চালান|ইনভয়েস|মেমো|\breceipts?\b|\binvoices?\b|\bvouchers?\b|\bmemos?\b|\bbills?\b)/i.test(text);
    }
  },
  {
    id: 'deed',
    nameBn: 'দলিল / খতিয়ান / পর্চা',
    nameEn: 'Deed / Land Record',
    pattern: /(?:দলিল|খতিয়ান|খতিয়ান|পর্চা|\bdeeds?\b|\bland\s*records?\b)/i,
    docMatches: (doc: any) => {
      const text = [doc.title, ...(doc.tags || [])].join(' ');
      return /(?:দলিল|খতিয়ান|খতিয়ান|পর্চা|\bdeeds?\b|\bland\b)/i.test(text);
    }
  }
];

export interface DocumentMatchResult {
  doc: IUserDocument | null;
  targetYear: number | null;
  matchedByYear: boolean;
  itemKeyword: string;
  otherAvailableYears: number[];
  allMatchingDocs: IUserDocument[];
  yearNotFound?: boolean;
  docTypeMismatch?: boolean;
  requestedDocType?: SpecificDocType | null;
  suggestedAlternativeDoc?: IUserDocument | null;
  relatedDocs?: IUserDocument[];
}

/**
 * Gemini-first semantic document matcher: reads the user's query (Bengali, Banglish, or English)
 * against the user's saved document metadata and selects exact matching document IDs.
 * Returns null only if Gemini is unavailable/errors (triggering local fallback).
 */
async function matchDocumentsWithGemini(
  query: string,
  userDocs: any[],
  extractedTargetYear: number | null
): Promise<DocumentMatchResult | null> {
  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      const settings = await SystemSettings.findOne().lean();
      apiKey = (settings as any)?.geminiApiKey;
    }
    if (!apiKey) return null;

    const docsSlice = userDocs.slice(0, 80);
    const docById = new Map<string, any>();
    const catalog = docsSlice.map((d) => {
      const id = String(d._id);
      docById.set(id, d);
      const docYear = getDocYear(d);
      const dateStr = d.createdAt ? new Date(d.createdAt).toISOString().split('T')[0] : '';
      return {
        id,
        title: d.title || '',
        category: d.category || '',
        fileName: d.fileName || '',
        tags: Array.isArray(d.tags) ? d.tags.slice(0, 8) : [],
        notes: typeof d.notes === 'string' ? d.notes.slice(0, 140) : '',
        year: docYear,
        date: dateStr
      };
    });

    const prompt = `You are Smriti Life AI, an expert personal document vault search engine for users in Bangladesh.
User's query (Bengali, Banglish, or English): "${query}"

Here is the user's saved documents list (ordered newest first):
${JSON.stringify(catalog)}

TASK:
Carefully read the user's query and find which saved document(s) genuinely match what the user is asking for.

STRICT RULES:
1. Understand Bengali, Banglish, English, synonyms, and typos (e.g., "bijli bill" = "বিদ্যুৎ বিল", "daktar er kagoj" = "Prescription", "nid" = "এনআইডি", "baba r passport" = "Father's Passport", "bike paper" = "Bike License/Document").
2. Put ONLY genuine matching document IDs in "matchedIds" (best match first, newest first if tied).
3. NEVER guess or force-match an unrelated document! If the user asks for something NOT in the list (e.g., asks for "Passport" when only "Electricity Bill" exists), return "matchedIds": [].
4. If the user asks for a specific year (e.g. "2024 er bill") and the item exists ONLY in other years, set "yearNotFound": true, "targetYear": 2024, "matchedIds": [], and put the other-year versions of that same item in "relatedIds".
5. If there is no exact match, you may put genuinely related/alternative documents in "relatedIds" (up to 5). Otherwise leave "relatedIds": [].
6. Only return IDs that exist verbatim in the list above.

Return RAW JSON ONLY (no markdown):
{
  "matchedIds": ["id1"],
  "relatedIds": [],
  "targetYear": null,
  "yearNotFound": false,
  "itemKeyword": "short subject name"
}`;

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash-preview'];
    let parsed: any = null;

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.0,
            maxOutputTokens: 400
          }
        });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Document match timeout: ${modelName}`)), 7000)
        );
        const result: any = await Promise.race([
          model.generateContent(prompt),
          timeoutPromise
        ]);
        const rawText = result.response.text().trim();
        const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          parsed = JSON.parse(jsonMatch[0]);
          break;
        }
      } catch (err: any) {
        console.warn(`Gemini document match failed (${modelName}):`, err?.message || err);
      }
    }

    if (!parsed || !Array.isArray(parsed.matchedIds)) {
      return null;
    }

    const validMatchedDocs = parsed.matchedIds
      .map((id: any) => docById.get(String(id)))
      .filter(Boolean);
    const validRelatedDocs = Array.isArray(parsed.relatedIds)
      ? parsed.relatedIds
          .map((id: any) => docById.get(String(id)))
          .filter((d: any) => d && !validMatchedDocs.some((m: any) => String(m._id) === String(d._id)))
      : [];

    const effectiveYear =
      typeof parsed.targetYear === 'number' && parsed.targetYear >= 1990 && parsed.targetYear <= 2100
        ? parsed.targetYear
        : extractedTargetYear;

    if (parsed.yearNotFound && effectiveYear && validMatchedDocs.length === 0) {
      const allYears: number[] = Array.from(new Set<number>(validRelatedDocs.map((d: any) => Number(getDocYear(d))))).sort((a, b) => b - a);
      return {
        doc: null,
        targetYear: effectiveYear,
        matchedByYear: false,
        itemKeyword: parsed.itemKeyword || validRelatedDocs[0]?.title || query,
        otherAvailableYears: allYears,
        allMatchingDocs: validRelatedDocs,
        yearNotFound: true,
        relatedDocs: validRelatedDocs
      };
    }

    if (validMatchedDocs.length === 0) {
      const requestedDocTypes = SPECIFIC_DOC_TYPES.filter((t) => t.pattern.test(query));
      return {
        doc: null,
        targetYear: effectiveYear,
        matchedByYear: false,
        itemKeyword: parsed.itemKeyword || query,
        otherAvailableYears: [],
        allMatchingDocs: [],
        docTypeMismatch: requestedDocTypes.length > 0,
        requestedDocType: requestedDocTypes[0] || null,
        suggestedAlternativeDoc: validRelatedDocs[0] || null,
        relatedDocs: validRelatedDocs
      };
    }

    const primaryDoc = validMatchedDocs[0];
    const primaryYear = getDocYear(primaryDoc);
    const allYears: number[] = Array.from(new Set<number>(validMatchedDocs.map((d: any) => Number(getDocYear(d)))));
    const otherYears: number[] = allYears.filter((yr) => yr !== (effectiveYear || primaryYear)).sort((a, b) => b - a);

    return {
      doc: primaryDoc,
      targetYear: effectiveYear,
      matchedByYear: Boolean(effectiveYear && primaryYear === effectiveYear),
      itemKeyword: parsed.itemKeyword || primaryDoc.title,
      otherAvailableYears: otherYears,
      allMatchingDocs: validMatchedDocs,
      relatedDocs: validRelatedDocs
    };
  } catch (err) {
    console.warn('matchDocumentsWithGemini error, using local fallback:', err);
    return null;
  }
}

/**
 * Find matching document for user with intelligent Year & Version discrimination
 * Uses Gemini-first semantic matching with local keyword/regex fallback.
 */
export async function findMatchingDocumentWithVersion(
  userId: string,
  query: string
): Promise<DocumentMatchResult> {
  const userDocs = (await UserDocument.find({ userId })
    .select('-fileData')
    .sort({ createdAt: -1 })
    .lean()) as any[];
  if (!userDocs || userDocs.length === 0) {
    return {
      doc: null,
      targetYear: null,
      matchedByYear: false,
      itemKeyword: '',
      otherAvailableYears: [],
      allMatchingDocs: []
    };
  }

  // 1. Detect target year in user query (e.g., 2026, 2024, ২০২৪)
  const targetYear = extractYearFromText(query);

  // 1B. Gemini-First Semantic Document Search (accurate for Bengali, Banglish & English)
  const geminiResult = await matchDocumentsWithGemini(query, userDocs, targetYear);
  if (geminiResult) {
    return geminiResult;
  }

  let clean = query
    .replace(/[?,।!]/g, '')
    .trim()
    .toLowerCase();

  // Strip year tokens from query to isolate core item keyword
  let queryWithoutYear = clean;
  if (targetYear) {
    const yrStr = targetYear.toString();
    const bnYrStr = convertEnglishDigitsToBengali(targetYear);
    queryWithoutYear = queryWithoutYear
      .replace(new RegExp(`(?<!\\d)${yrStr}(?:[-_]?(?:ar|er|saler|th|s|সালে|সালের|এর|র))?(?!\\d)`, 'gi'), '')
      .replace(new RegExp(`(?<!\\d)${bnYrStr}(?:[-_]?(?:সালে|সালের|এর|র))?(?!\\d)`, 'gi'), '')
      .replace(/(?:বছর|সালের|সালে|year|saler)/gi, '')
      .trim();
  }

  const stopWords = new Set([
    'আমাকে', 'দাও', 'দিস', 'দিবেন', 'দেন', 'পাঠাও', 'পাঠান', 'দেখাও', 'দেখান',
    'চাই', 'খুঁজে', 'খুঁজো', 'কোথায়', 'আছে', 'আমার', 'মায়ের', 'আম্মুর', 'বাবার',
    'আব্বুর', 'ভাই', 'একটু', 'টা', 'টি', 'কবে', 'কবেকার', 'কত', 'কয়', 'কদ্দিন',
    'দিন', 'তারিখ', 'তারিখে', 'হলো', 'গেছে', 'চলছে', 'চলতেছে', 'কিনেছি', 'কিনেছিলাম',
    'এনেছি', 'এনেছিলাম', 'নিয়েছি', 'নিয়েছিলাম', 'সেভ', 'আপলোড', 'করেছি', 'করেছিলাম',
    'করছি', 'করা', 'হয়েছিল', 'হয়েছে', 'রাখলাম', 'রেখেছি', 'ছবি', 'ফাইল', 'কাগজ', 'ডকুমেন্ট',
    'dao', 'daw', 'dau', 'dew', 'de', 'dis', 'diben', 'den', 'pathao', 'pathan', 'pathaba', 'dehao',
    'dekhaw', 'dekhan', 'chai', 'cay', 'lagbe', 'khojo', 'khujo', 'khuje', 'kothay',
    'ase', 'ache', 'amar', 'amr', 'bhai', 'ekto', 'ta', 'ti', 'send', 'give', 'show',
    'fetch', 'file', 'doc', 'document', 'pic', 'image', 'photo', 'chobi', 'kobe',
    'kobekar', 'koto', 'koy', 'koddin', 'din', 'tarikh', 'tarikhe', 'holo', 'geche',
    'cholche', 'choltese', 'kinesi', 'kinesilam', 'enechi', 'enesilam', 'niesi',
    'niesilam', 'save', 'upload', 'koresi', 'koresilam', 'korsi', 'kora', 'hoyechilo',
    'hoyeche', 'rekhechi', 'rakhlam', 'when', 'did', 'was', 'how', 'many', 'days', 'long',
    'এর', 'র', 'ar', 'er', 'saler', 'e',
    // Financial / Debt / General query words that must never trigger false document matches
    'মোট', 'mot', 'total', 'টাকা', 'টাকার', 'taka', 'takar', 'tk', 'পাবো', 'পাব', 'pabo',
    'দেবো', 'দিবো', 'debo', 'dibo', 'পাওনা', 'paona', 'pauna', 'pawna', 'দেনা', 'dena',
    'ধার', 'dhar', 'বাকি', 'baki', 'হিসাব', 'hisab', 'খরচ', 'khoroch', 'কে', 'কার', 'kar',
    'কাছে', 'kache', 'kase', 'আমি', 'ami', 'কি', 'কী', 'ki'
  ]);

  const queryWords = queryWithoutYear
    .split(/\s+/)
    .map((w) => w.replace(/[^\w\u0980-\u09FF]/g, ''))
    .map((w) => w.replace(/(?:-?এর|-?er|-?ar|র|ের)$/i, ''))
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  // Detect any specific document types in the query
  let requestedDocTypes = SPECIFIC_DOC_TYPES.filter(t => t.pattern.test(queryWithoutYear || clean));
  if (requestedDocTypes.some(t => t.id === 'trade_license' || t.id === 'bike_license' || t.id === 'driving_license')) {
    requestedDocTypes = requestedDocTypes.filter(t => t.id !== 'license_general');
  }
  if (requestedDocTypes.some(t => t.id === 'utility_bill')) {
    requestedDocTypes = requestedDocTypes.filter(t => t.id !== 'bill_receipt');
  }
  if (requestedDocTypes.some(t => t.id === 'birth_certificate')) {
    requestedDocTypes = requestedDocTypes.filter(t => t.id !== 'certificate');
  }

  if (queryWords.length === 0 && requestedDocTypes.length === 0 && !/^(?:last|latest|sesh|shesh|শেষ|শেষের|নতুন|সবশেষ|আগের|recent)\b/i.test(clean)) {
    return {
      doc: null,
      targetYear,
      matchedByYear: false,
      itemKeyword: '',
      otherAvailableYears: [],
      allMatchingDocs: []
    };
  }

  const itemKeyword = queryWords.join(' ') || queryWithoutYear;

  // 2. Score and group matching documents for this item
  const matchingDocsWithScores: Array<{ doc: IUserDocument; score: number }> = [];
  const relatedDocsWithScores: Array<{ doc: IUserDocument; score: number }> = [];
  let suggestedAlternativeDoc: IUserDocument | null = null;
  let highestAltScore = 0;

  for (const doc of userDocs) {
    const docTitle = doc.title.toLowerCase().trim();
    const docTokens = docTitle.split(/\s+/).filter((t: string) => t.length >= 2);
    let score = 0;

    const matchesRequestedType = requestedDocTypes.length === 0 || requestedDocTypes.some(t => t.docMatches(doc));

    // Direct substring in title
    if (queryWithoutYear && queryWords.length > 0 && (queryWithoutYear.includes(docTitle) || docTitle.includes(queryWithoutYear))) {
      score += 100;
    }

    // Check individual query tokens and synonyms
    for (const qWord of queryWords) {
      const qVariants = getTermVariants(qWord);

      if (qVariants.some((v) => v.length >= 3 && docTitle.includes(v))) {
        score += 35;
      }

      for (const dToken of docTokens) {
        const dVariants = getTermVariants(dToken);
        if (qVariants.some((qv) => dVariants.includes(qv))) {
          score += 60;
        }
      }

      if (doc.tags && doc.tags.some((t: string) => {
        const tLower = t.toLowerCase().trim();
        // Prevent generic card/nid/passport tags from falsely matching documents whose title doesn't relate to them
        if (/^(?:card|nid|passport|পাসপোর্ট|এনআইডি|কার্ড)$/i.test(tLower)) {
          const titleLower = docTitle.toLowerCase();
          if (!qVariants.some(qv => titleLower.includes(qv))) {
            return false;
          }
        }
        const tParts = tLower.split(/[\s/_-]+/);
        return qVariants.some((qv) => tLower === qv || tParts.includes(qv) || (qv.length >= 5 && tLower.includes(qv)));
      })) {
        score += 25;
      }

      if (doc.category) {
        const docCat = doc.category.toLowerCase().trim();
        if (qVariants.some((qv) => qv.length >= 4 && (docCat.includes(qv) || qv.includes(docCat)))) {
          score += 15;
        }
      }
    }

    if (requestedDocTypes.length > 0 && matchesRequestedType) {
      score += 50;
    }

    // Disambiguate "Passport" (official travel document) vs "Passport Size Photo" (resized headshot)
    const userAskedForPassportDoc =
      /(?:passport|পাসপোর্ট)/i.test(clean) &&
      !/(?:size|সাইজ|photo|pic|image|ছবি|ফটো|\bpp\b|পিপি)/i.test(clean);
    const docLooksLikePassportSizePhoto =
      /(?:passport\s*size|pp\s*size|পাসপোর্ট\s*সাইজ|size\s*photo|photo\s*\/\s*memory)/i.test(
        `${docTitle} ${doc.category || ''}`
      );
    if (userAskedForPassportDoc && docLooksLikePassportSizePhoto) {
      if (score >= 25) {
        relatedDocsWithScores.push({ doc, score });
      }
      continue;
    }

    if (score >= 35) {
      if (matchesRequestedType) {
        matchingDocsWithScores.push({ doc, score });
      } else {
        // Document matched entity/keyword tokens (e.g. "Roni Sikder") but does not match requested document type (e.g. NID)
        // Never return this as a false match! Save it in relatedDocs so user can pick by number.
        relatedDocsWithScores.push({ doc, score });
        if (score > highestAltScore) {
          highestAltScore = score;
          suggestedAlternativeDoc = doc;
        }
      }
    } else if (score >= 15) {
      relatedDocsWithScores.push({ doc, score });
    }
  }

  // Sort descending by match score, then by creation date
  matchingDocsWithScores.sort((a, b) => b.score - a.score || new Date(b.doc.createdAt).getTime() - new Date(a.doc.createdAt).getTime());
  let allMatchingDocs = matchingDocsWithScores.map((m) => m.doc);

  // If no direct keyword score match, try category detection ONLY if query was a broad category request
  // (e.g. "আমার সব ফাইল দেখাও", "সব সার্টিফিকেট দাও", "সব প্রেসক্রিপশন দাও", "ডকুমেন্টগুলো দেখাও")
  const isBroadCategoryRequest =
    /(?:সব|সকল|all|list|লিস্ট|গুলো|গুলা|gula|gulo)\s*(?:ফাইল|ডকুমেন্ট|কাগজ|রশিদ|বিল|সার্টিফিকেট|প্রেসক্রিপশন|file|doc|document|bill|prescription|certificate|report)/i.test(clean) ||
    /^(?:ফাইল|ডকুমেন্ট|কাগজ|file|doc|document|documents|files)$/i.test(queryWithoutYear);

  if (allMatchingDocs.length === 0 && isBroadCategoryRequest) {
    const { category, tags } = detectDocumentCategory(queryWithoutYear || clean);
    if (category !== 'Other') {
      const catMatches = userDocs.filter(
        (d: any) => d.category === category || (d.tags && d.tags.some((t: string) => tags.includes(t)))
      );
      allMatchingDocs.push(...catMatches);
    }
  }

  // If still no matches and user asked for "last"
  if (allMatchingDocs.length === 0) {
    if (/^(?:last|latest|sesh|shesh|শেষ|শেষের|নতুন|সবশেষ|আগের|recent)/i.test(clean)) {
      allMatchingDocs.push(userDocs[0]);
    }
  }

  if (allMatchingDocs.length === 0) {
    // Also collect any partial/fuzzy title matches for related suggestions
    const seenRelatedIds = new Set(relatedDocsWithScores.map(r => String((r.doc as any)._id)));
    for (const d of userDocs) {
      const idStr = String((d as any)._id);
      if (seenRelatedIds.has(idStr)) continue;
      const dText = `${d.title || ''} ${(d.tags || []).join(' ')} ${d.category || ''}`.toLowerCase();
      let partialScore = 0;
      for (const qWord of queryWords) {
        if (qWord.length < 3) continue;
        const variants = getTermVariants(qWord);
        if (variants.some(v => v.length >= 3 && dText.includes(v))) {
          partialScore += 20;
        }
      }
      if (partialScore > 0) {
        relatedDocsWithScores.push({ doc: d, score: partialScore });
        seenRelatedIds.add(idStr);
      }
    }

    relatedDocsWithScores.sort(
      (a, b) => b.score - a.score || new Date(b.doc.createdAt).getTime() - new Date(a.doc.createdAt).getTime()
    );
    const relatedDocs = relatedDocsWithScores.slice(0, 8).map(r => r.doc);

    return {
      doc: null,
      targetYear,
      matchedByYear: false,
      itemKeyword,
      otherAvailableYears: [],
      allMatchingDocs: [],
      docTypeMismatch: requestedDocTypes.length > 0,
      requestedDocType: requestedDocTypes[0] || null,
      suggestedAlternativeDoc: suggestedAlternativeDoc || relatedDocs[0] || null,
      relatedDocs
    };
  }

  // 3. Year Filter Logic
  if (targetYear) {
    // Check which documents match the targetYear
    const yearMatchedDocs = allMatchingDocs.filter((d) => getDocYear(d) === targetYear);
    const allDocYears = Array.from(new Set(allMatchingDocs.map((d) => getDocYear(d))));
    const otherYears = allDocYears.filter((yr) => yr !== targetYear).sort((a, b) => b - a);

    if (yearMatchedDocs.length > 0) {
      return {
        doc: yearMatchedDocs[0],
        targetYear,
        matchedByYear: true,
        itemKeyword: yearMatchedDocs[0].title,
        otherAvailableYears: otherYears,
        allMatchingDocs
      };
    } else {
      // User specifically requested a year that is not available for this item
      return {
        doc: null,
        targetYear,
        matchedByYear: false,
        itemKeyword: allMatchingDocs[0].title,
        otherAvailableYears: allDocYears.sort((a, b) => b - a),
        allMatchingDocs,
        yearNotFound: true
      };
    }
  }

  // 4. Default: User did not specify year -> return the latest one
  const primaryDoc = allMatchingDocs[0];
  const primaryDocYear = getDocYear(primaryDoc);
  const otherYears = Array.from(new Set(allMatchingDocs.map((d) => getDocYear(d))))
    .filter((yr) => yr !== primaryDocYear)
    .sort((a, b) => b - a);

  return {
    doc: primaryDoc,
    targetYear: null,
    matchedByYear: false,
    itemKeyword: primaryDoc.title,
    otherAvailableYears: otherYears,
    allMatchingDocs
  };
}

/**
 * Backwards compatible findMatchingDocument
 */
export async function findMatchingDocument(
  userId: string,
  query: string
): Promise<IUserDocument | null> {
  const result = await findMatchingDocumentWithVersion(userId, query);
  return result.doc;
}

/**
 * Format a list of user documents for WhatsApp message
 */
export function formatDocumentListMessage(docs: IUserDocument[]): string {
  if (!docs || docs.length === 0) {
    return '📁 আপনার কোনো ফাইল বা প্রেসক্রিপশন মেমোরিতে সেভ করা নেই।\n\nআপনি যেকোনো ছবি বা PDF ফাইল পাঠিয়ে ক্যাপশনে নামটি লিখে দিলে আমি তা সুরক্ষিতভাবে সেভ করে রাখবো!';
  }

  let msg = `📁 *আপনার সংরক্ষিত ফাইলসমূহ (${docs.length}টি):*\n\n`;
  docs.slice(0, 10).forEach((d, i) => {
    const icon = d.mimeType.includes('pdf') ? '📄' : '🖼️';
    const dateStr = new Date(d.createdAt).toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Dhaka'
    });
    msg += `${i + 1}. ${icon} *${d.title}*\n   📂 ${d.category} • 📅 ${dateStr}\n\n`;
  });

  msg += '💡 যেকোনো ফাইল ফেরত পেতে শুধু ফাইলের নামটি লিখে মেসেজ দিন (যেমন: *"আমার প্রেসক্রিপশন দাও"*, বা নির্দিষ্ট বছরের ফাইল পেতে *"২০২৬ সালের ফাইল দাও"*)।';
  return msg;
}

/**
 * Cleanly extracts a concise title (max 35-40 chars) and puts long descriptions into notes.
 * Strips conversational command phrases (like "save koro", "rekhe dao", "aita amr", etc.)
 * so user commands never leak into document titles.
 */
export function extractCleanDocumentTitleAndNotes(
  rawText: string,
  fallbackFilename: string = '',
  isImage: boolean = false
): { title: string; notes?: string } {
  if (!rawText || !rawText.trim()) {
    const defaultTitle = isImage ? 'ছবি' : (fallbackFilename ? path.parse(fallbackFilename).name : 'ডকুমেন্ট');
    return { title: defaultTitle };
  }

  let text = rawText.trim();

  // 1. If text has a colon or newline, use the first part as candidate title and rest as notes!
  let notesFromDelimiter: string | undefined = undefined;
  if (text.includes(':') || text.includes('：') || text.includes('\n')) {
    const parts = text.split(/[:：\n]/);
    const candidateTitle = parts[0].trim();
    const candidateNotes = parts.slice(1).join('\n').trim();
    if (candidateTitle.length >= 2 && candidateTitle.length <= 50) {
      text = candidateTitle;
      notesFromDelimiter = candidateNotes || undefined;
    }
  }

  // 2. Strip conversational command patterns globally anywhere in the candidate text:
  text = text.replace(/^(?:hey|hi|hello|salam|assalamu\s*alaikum|please|plz|দয়া\s*করে|দয়া\s*করে)\s+/gi, '').trim();

  const cmdPatterns = [
    /\b(?:ay|ei|aita|ayta|eta|eita|oi|oy|oita|oyta|this|the)\s+(?:image|photo|pic|picture|chobi|ছবি|ছবিটি|পিক|ফাইল|file|doc|document|কাগজ|রশিদ|টোকেন|slip|স্মৃতি|smriti)(?:\s*(?:ta|ti|te|টা|টি|তে))?\b/gi,
    /\b(?:image|photo|pic|picture|chobi|ছবি|ছবিটি|পিক|ফাইল|file|doc|document|কাগজ)(?:\s*(?:ta|ti|te|টা|টি|তে))\b/gi,
    /\b(?:save\s*kore\s*(?:rakho|rakhba|rekhe\s*dao|dao|den|korun|din|rakhen)|save\s*koro|save\s*korba|save\s*korun|save\s*this|save\s*it|save|seve\s*koro|seve|সেভ\s*করে\s*(?:রাখো|রেখে\s*দাও|দাও|দিন|রাখবেন)|সেভ\s*করো|সেভ\s*করুন|সেভ|সংরক্ষণ\s*করো|সংরক্ষণ\s*করুন|store\s*koro|keep\s*this|rakho|rekhe\s*dao|rekhe\s*den|rakhba|kore\s*rakho|kore\s*rakh|koro|korba|korun)\b/gi,
    /\b(?:(?:ayta|aita|eta|eita|এটা|এইটা|this\s*is)\s+)?(?:amar|amr|আমার|নিজের|personal|my)(?:\s+(?:holo|hoche|hobe|হলো|হচ্ছে))?\b/gi,
    /\b(?:ayta|aita|eta|eita|এটা|এইটা|this)\b/gi,
    /\b(?:daktar\s*er|doctor\s*er|ডাক্তারের|ডাক্তার)\b/gi
  ];
  for (const p of cmdPatterns) {
    text = text.replace(p, ' ');
  }

  // Strip standalone particles 'ar', 'er', 'ta', 'ti'
  text = text.replace(/\b(?:ar|er|এর|র)\b/gi, ' ');
  text = text.replace(/\b(?:ta|tai|ti|টি|টা)\b/gi, ' ');
  text = text.replace(/\s+/g, ' ').trim();

  // 3. Look for well-known document types in text
  const docKeywords = [
    { regex: /(?:power\s*bank.*charger|charger.*power\s*bank|পাওয়ার\s*ব্যাংক.*চার্জার)/i, defaultTitle: 'Powerbank & Charger' },
    { regex: /(?:power\s*bank|powerbank|পাওয়ার\s*ব্যাংক|পাওয়ারব্যাংক)/i, defaultTitle: 'Powerbank' },
    { regex: /(?:charger|চার্জার)/i, defaultTitle: 'Charger' },
    { regex: /(?:iphone|আইফোন)/i, defaultTitle: 'iPhone' },
    { regex: /(?:বাসের\s*টিকিট|বাস\s*টিকিট|বাস\s*টোকেন|bus\s*ticket|bus\s*token|buss\s*ar\s*token|bus\s*er\s*token)/i, defaultTitle: 'বাসের টিকিট' },
    { regex: /(?:ট্রেন\s*টিকিট|train\s*ticket)/i, defaultTitle: 'ট্রেন টিকিট' },
    { regex: /(?:টোকেন|token)/i, defaultTitle: 'টোকেন' },
    { regex: /(?:বাইকের\s*কাগজ|বাইক\s*রেজিস্ট্রেশন|bike\s*documents|bike\s*paper)/i, defaultTitle: 'বাইকের কাগজপত্র' },
    { regex: /^(?:company\s*logo|logo|কোম্পানি\s*লোগো|লোগো)$/i, defaultTitle: 'Company Logo' },
    { regex: /(?:প্রেসক্রিপশন|প্রেস্ক্রিপশন|prescription)/i, defaultTitle: 'প্রেসক্রিপশন' },
    { regex: /(?:ব্লাড\s*টেস্ট\s*রিপোর্ট|blood\s*test\s*report|রক্তের\s*রিপোর্ট)/i, defaultTitle: 'ব্লাড টেস্ট রিপোর্ট' },
    { regex: /(?:মেডিকেল\s*রিপোর্ট|medical\s*report|টেস্ট\s*রিপোর্ট|ল্যাব\s*রিপোর্ট)/i, defaultTitle: 'মেডিকেল টেস্ট রিপোর্ট' },
    { regex: /(?:এনআইডি\s*কার্ড|nid\s*card|জাতীয়\s*পরিচয়পত্র|ভোটার\s*আইডি|\bnid\b)/i, defaultTitle: 'এনআইডি কার্ড' },
    { regex: /(?:পাসপোর্ট|passport)/i, defaultTitle: 'পাসপোর্ট' },
    { regex: /(?:ড্রাইভিং\s*লাইসেন্স|driving\s*license|লাইসেন্স|license)/i, defaultTitle: 'ড্রাইভিং লাইসেন্স' },
    { regex: /(?:বিদ্যুৎ\s*বিল|কারেন্ট\s*বিল|electricity\s*bill)/i, defaultTitle: 'বিদ্যুৎ বিল' },
    { regex: /(?:গ্যাস\s*বিল|gas\s*bill)/i, defaultTitle: 'গ্যাস বিল' },
    { regex: /(?:পানি\s*বিল|water\s*bill)/i, defaultTitle: 'পানির বিল' },
    { regex: /(?:ইন্টারনেট\s*বিল|wifi\s*bill)/i, defaultTitle: 'ইন্টারনেট বিল' },
    { regex: /(?:সার্টিফিকেট|certificate|সনদ)/i, defaultTitle: 'সার্টিফিকেট' },
    { regex: /(?:রসিদ|চালান|invoice|ভাউচার|মেমো|memo|receipt)/i, defaultTitle: 'রসিদ / ইনভয়েস' },
    { regex: /(?:টিন\s*সার্টিফিকেট|tin\s*certificate|ট্যাক্স|tax)/i, defaultTitle: 'টিন সার্টিফিকেট' },
    { regex: /(?:গ্যাস\s*সিলিন্ডার|gas\s*cylinder|সিলিন্ডার|cylinder)/i, defaultTitle: 'গ্যাস সিলিন্ডার' },
    { regex: /(?:টিস্যু\s*বক্স|tissue\s*box|টিস্যু|tissue)/i, defaultTitle: 'টিস্যু বক্স' }
  ];

  for (const item of docKeywords) {
    if (item.regex.test(text) || item.regex.test(rawText)) {
      let prefix = '';
      if (/(?:আম্মুর|মায়ের|আম্মার|mother)/i.test(rawText)) prefix = 'আম্মুর ';
      else if (/(?:বাবার|আব্বুর|father)/i.test(rawText)) prefix = 'বাবার ';
      else if (/(?:আমার|নিজের|personal)/i.test(rawText) && !item.defaultTitle.startsWith('Company')) prefix = 'আমার ';

      return {
        title: `${prefix}${item.defaultTitle}`,
        notes: notesFromDelimiter
      };
    }
  }

  // 4. Capitalize English / Banglish titles nicely:
  if (/^[a-zA-Z0-9\s-_&]+$/.test(text)) {
    text = text
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  // 5. If cleaned text is available and valid length:
  if (text.length >= 2 && text.length <= 40) {
    return {
      title: text,
      notes: notesFromDelimiter
    };
  }

  // Fallback for long text: take first 4-5 words (up to 32 chars)
  if (text.length > 40) {
    const words = text.split(/\s+/);
    let shortTitle = '';
    for (const w of words) {
      if ((shortTitle + ' ' + w).trim().length > 32) break;
      shortTitle = (shortTitle + ' ' + w).trim();
    }
    if (!shortTitle) shortTitle = text.slice(0, 32);

    return {
      title: shortTitle,
      notes: notesFromDelimiter
    };
  }

  const defaultTitle = isImage ? 'ছবি' : (fallbackFilename ? path.parse(fallbackFilename).name : 'ডকুমেন্ট');
  return {
    title: defaultTitle,
    notes: notesFromDelimiter
  };
}

/**
 * Intelligent AI Multimodal & NLP Analyzer for user-uploaded documents and images.
 * Uses Gemini AI with vision/multimodal capabilities when available,
 * and falls back to advanced rule-based NLP parser.
 */
export async function analyzeDocumentWithAI(params: {
  rawText: string;
  buffer?: Buffer | null;
  mimeType?: string;
  filename?: string;
  isImage?: boolean;
}): Promise<{
  title: string;
  category: string;
  notes?: string;
  tags: string[];
  isConsumable: boolean;
}> {
  // Step 1: Base rule-based fallback
  const fallbackClean = extractCleanDocumentTitleAndNotes(params.rawText, params.filename, params.isImage);
  const fallbackCat = detectDocumentCategory(fallbackClean.title + ' ' + (params.filename || '') + ' ' + (fallbackClean.notes || ''), params.isImage);
  const isConsumableFallback = isConsumableItem(fallbackClean.title);

  const fallbackResult = {
    title: fallbackClean.title,
    category: fallbackCat.category,
    notes: fallbackClean.notes,
    tags: fallbackCat.tags,
    isConsumable: isConsumableFallback
  };

  // Step 2: Try Gemini AI analysis
  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      const settings = await SystemSettings.findOne().lean();
      apiKey = (settings as any)?.geminiApiKey;
    }

    if (!apiKey) {
      return fallbackResult;
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const prompt = `You are Smriti Life AI, an intelligent personal memory and vault assistant in Bangladesh.
A user has uploaded a file or photo to save in their personal vault.
User caption/message: "${params.rawText || ''}".
Original filename: "${params.filename || ''}".

TASK:
Analyze the user's message and the attached image/file (if present).
Identify the clean, professional, concise SUBJECT TITLE (in English or Bengali, e.g. "পাওয়ার ব্যাংক ও চার্জার", "বাসের টিকিট", "Company Logo", "বিদ্যুৎ বিল", "এনআইডি কার্ড", "প্রেসক্রিপশন"), CATEGORY, TAGS, and whether it is a CONSUMABLE item.

CRITICAL RULES:
1. Title MUST be the actual subject / item / document name (2-5 words).
   - ABSOLUTE ZERO TOLERANCE: NEVER EVER include command words, conversational phrases, or instructions in the title!
   - STRIP: "ay image ta", "save kore rakho", "save koro", "ayta amar", "aita amr", "amar", "my", "rekhe dao", "kore rakh", "please", "photo ta", "chobi ta", etc.
   - Example: "ay image ta save kore rakho ayta amar powerbank and iphone ar charger" -> Title: "Powerbank and iPhone Charger"
   - Example: "ei chobi ta save koro amar bike er documents" -> Title: "Bike Documents"
   - Example: "buss ar token" -> Title: "বাসের টিকিট"
   - Example: "company logo save koro" -> Title: "Company Logo"
   - Example: "aita amr nid card save koro" -> Title: "এনআইডি কার্ড"
2. CATEGORY must be one of:
   ["Gadget / Electronics", "Ticket / Travel", "Logo / Design", "Company / Office", "Prescription", "Medical Report", "NID / Card / Passport", "Certificate", "Invoice / Bill", "Utility Bill", "Photo / Memory", "Legal / Agreement", "Item Lifespan / Grocery", "Other"].
3. TAGS: Array of 3-5 useful search keywords (both Bengali and English if applicable).
4. NOTES: Short 1-sentence description or details extracted from image/document (like ticket number, bus name, patient name). If user just gave a command, leave notes as empty string "". NEVER repeat raw command words like "save kore rakho".

Return JSON ONLY with this exact schema:
{
  "title": "Clean Subject Title",
  "category": "Gadget / Electronics",
  "notes": "",
  "tags": ["tag1", "tag2"],
  "isConsumable": false
}`;

    const contentParts: any[] = [prompt];
    // If image/file buffer is available (under 20MB)
    if (params.buffer && params.buffer.length > 0 && params.buffer.length < 20 * 1024 * 1024) {
      const mime = params.mimeType || (params.isImage ? 'image/jpeg' : '');
      if (mime && (mime.startsWith('image/') || mime === 'application/pdf')) {
        contentParts.push({
          inlineData: {
            data: params.buffer.toString('base64'),
            mimeType: mime.startsWith('image/') ? mime : 'application/pdf'
          }
        });
      }
    }

    const candidateModels = [
      'gemini-2.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3-flash-preview'
    ];

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 1024,
            responseMimeType: 'application/json'
          }
        });

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout ${modelName}`)), 12000)
        );

        const result: any = await Promise.race([
          model.generateContent(contentParts),
          timeoutPromise
        ]);

        const textResponse = result.response.text().trim();
        const cleanJson = textResponse.replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(cleanJson);

        if (parsed && parsed.title && typeof parsed.title === 'string') {
          // Double sanitize title to remove any accidental command words
          let cleanAiTitle = parsed.title.trim();
          cleanAiTitle = cleanAiTitle.replace(/\s+(?:save\s*kore\s*rakho|save\s*koro|save|seve|rekhe\s*dao|rakho|koro|korun|সেভ\s*করো|সেভ\s*করে\s*রাখো|সেভ|রাখো|রেখে\s*দাও)$/gi, '').trim();
          cleanAiTitle = cleanAiTitle.replace(/^(?:এটা|এইটা|aita|ayta|eta|amr|amar|আমার|save\s*koro|সেভ\s*করো)\s+/gi, '').trim();

          let cleanNotes = parsed.notes ? parsed.notes.trim() : undefined;
          if (cleanNotes && /(?:save\s*kore\s*rakho|save\s*koro|সেভ\s*করে\s*রাখো|সেভ\s*করো)/i.test(cleanNotes)) {
            cleanNotes = undefined;
          }

          if (cleanAiTitle.length >= 2 && cleanAiTitle.length <= 60) {
            return {
              title: cleanAiTitle,
              category: parsed.category || fallbackResult.category,
              notes: cleanNotes || fallbackResult.notes,
              tags: Array.isArray(parsed.tags) && parsed.tags.length > 0 ? Array.from(new Set([...parsed.tags, ...fallbackResult.tags])) : fallbackResult.tags,
              isConsumable: Boolean(parsed.isConsumable)
            };
          }
        }
        break;
      } catch (err: any) {
        console.warn(`[DocAI] Model ${modelName} failed:`, err?.message || err);
      }
    }
  } catch (err) {
    console.warn('[DocAI] AI analysis failed, using fallback:', err);
  }

  return fallbackResult;
}

/**
 * Extract an updated/renamed title for a document based on user's update instruction
 */
export async function extractNewDocumentTitle(
  currentTitle: string,
  userMessage: string
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const prompt = `You are an AI assistant helping a user rename or modify a saved document/prescription title in Smriti Life.
Existing Document Title: "${currentTitle}"
User's instruction message: "${userMessage}"

TASK:
Identify the intended NEW, clean, professional title for this document.
- If the user pointed out a typo (e.g., "Unayed hoye geche ayta update kore unayes koro" or "modify korte bolechi file name Unayed doctor prescription thek unayes doctors prescription hobe"), correct the spelling appropriately (e.g. "Unayes Doctor Prescription" or "Unayes Doctors Prescription").
- Strip conversational words like "modify korte bolechi", "file name vul hoyeche", "update kore", "koro", "hobe", "dao", "করো", "হবে", "দাও", "রিনেম করো", etc.
- Keep the title clean, title-cased, and concise (2-6 words).
- If the user specified an entirely new name, return that exact name.

Respond ONLY with a JSON object:
{"newTitle": "..."}
No markdown formatting, no other text.`;

      const candidateModels = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'];
      for (const modelName of candidateModels) {
        try {
          const model = genAI.getGenerativeModel({
            model: modelName,
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 256,
              responseMimeType: 'application/json'
            }
          });
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout ${modelName}`)), 6000)
          );
          const result: any = await Promise.race([
            model.generateContent([prompt]),
            timeoutPromise
          ]);
          const responseText = result.response.text();
          const parsed = JSON.parse(responseText.trim());
          if (parsed && parsed.newTitle && typeof parsed.newTitle === 'string' && parsed.newTitle.trim().length > 0) {
            return parsed.newTitle.trim();
          }
        } catch (e) {
          // try next model
        }
      }
    } catch (err) {
      console.warn('[extractNewDocumentTitle] Gemini error:', err);
    }
  }

  // Fallback heuristic parsing:
  // 1. "theke/thek ... hobe"
  const thekeMatch = userMessage.match(/(?:theke|thek|থেকে)\s+([^\n.,!]+?)\s+(?:hobe|হবে|koro|করো|dao|দাও)/i);
  if (thekeMatch && thekeMatch[1].trim()) {
    const raw = thekeMatch[1].trim().replace(/^["']|["']$/g, '');
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  // 2. "update kore/change kore ... koro"
  const updateMatch = userMessage.match(/(?:update|change|modify|rename|পরিবর্তন)\s*(?:kore|করে)?\s+["']?([^"'\n.,!]+?)["']?\s+(?:koro|করো|dao|দাও)/i);
  if (updateMatch && updateMatch[1].trim()) {
    const rawNew = updateMatch[1].trim().replace(/^["']|["']$/g, '');
    if (rawNew.split(/\s+/).length === 1 && currentTitle.split(/\s+/).length > 1) {
      const firstWord = currentTitle.split(/\s+/)[0];
      return currentTitle.replace(new RegExp(firstWord, 'i'), rawNew.charAt(0).toUpperCase() + rawNew.slice(1));
    }
    return rawNew.charAt(0).toUpperCase() + rawNew.slice(1);
  }

  // 3. Quoted text
  const quoteMatch = userMessage.match(/["'“]([^"'”]+)["'”]/);
  if (quoteMatch && quoteMatch[1].trim()) {
    return quoteMatch[1].trim();
  }

  return currentTitle;
}

