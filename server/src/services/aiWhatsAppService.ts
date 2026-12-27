import mongoose from 'mongoose';
import { GoogleGenerativeAI } from '@google/generative-ai';
import SystemSettings from '../models/SystemSettings';
import AITrainingRule from '../models/AITrainingRule';
import { detectFeatureGuide } from './featureGuideService';

// In-memory chat history for WhatsApp users (In production, save to Redis or DB)
export const chatHistories = new Map<string, any[]>();

/**
 * Retrieve the last user turn from chat history for context-aware followups
 */
export const getLastUserTurn = (whatsappNumber: string): string | null => {
  const history = chatHistories.get(whatsappNumber);
  if (!history || history.length === 0) return null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]?.role === 'user' && history[i]?.parts?.[0]?.text) {
      return history[i].parts[0].text;
    }
  }
  return null;
};

/**
 * Converts 24-hour HH:mm (e.g. "13:00", "01:30") to human-friendly 12-hour format with AM/PM (e.g. "1:00 PM", "1:30 AM")
 */
export const formatTime12Hour = (time24?: string): string => {
  if (!time24 || !time24.includes(':')) return time24 || '';
  const parts = time24.split(':');
  let hour = parseInt(parts[0], 10);
  const minute = parts[1] || '00';
  if (isNaN(hour)) return time24;
  
  const ampm = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  
  return `${hour}:${minute} ${ampm}`;
};

/**
 * Helper to detect relative durations (e.g. "20 mnt por", "20 min por", "20 মিনিট পর", "1 ghonta por", "1 ghinta pore", "আধা ঘণ্টা পর")
 */
export const matchRelativeDuration = (rawText: string): number | null => {
  if (!rawText) return null;
  const bnToEn: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  let text = (rawText || '').replace(/[০-৯]/g, (m) => bnToEn[m] || m).toLowerCase();

  // Normalize common number words
  text = text
    .replace(/\b(?:ek|ak|এক|one)\b/gi, '1')
    .replace(/\b(?:dui|দুই|two)\b/gi, '2')
    .replace(/\b(?:tin|teen|তিন|three)\b/gi, '3')
    .replace(/\b(?:char|chaar|চার|four)\b/gi, '4')
    .replace(/\b(?:pach|paach|পাঁচ|five)\b/gi, '5')
    .replace(/\b(?:dosh|দশ|ten)\b/gi, '10')
    .replace(/\b(?:ponero|fifteen)\b/gi, '15')
    .replace(/\b(?:kuri|bis|twenty)\b/gi, '20')
    .replace(/\b(?:trish|tirish|thirty)\b/gi, '30');

  // Strip "before" phrases like "khawar 30 minute age", "খাবারের ৩০ মিনিট আগে", "30 minutes before"
  // so dosage/instruction durations are NEVER mistaken for "+30 minutes from now".
  const sanitized = text.replace(
    /\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|mnts?|mints?|m|gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|h|মিনিট(?:ের)?|মি\.|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\s*(?:age|aage|agey|before|আগে|পূর্বে|purbe)\b/gi,
    ' '
  );

  // Check whether the message already contains an explicit clock time (e.g. "10 AM", "sokal 10 tay", "7:06", "রাত ১১টা")
  const hasExplicitClockTime =
    /\b\d{1,2}:\d{2}\b/.test(sanitized) ||
    /\b\d{1,2}\s*(?:am|pm|ta|tay|টা|টায়|টায়)\b/i.test(sanitized) ||
    /(?:সকাল|ভোর|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|shokal|sokal|vhor|dupur|bikal|sondha|rat)\s*\d{1,2}\b/i.test(sanitized);

  // Half hour (30 min) / 1.5 hours (90 min)
  const halfHour = /\b(?:adha|adho|half|আধা|অর্ধেক|0\.5)\s*(?:an\s+)?(?:gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)(?:\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after))?\b/i.test(sanitized) ||
                   /\bhalf\s+an?\s+hour(?:\s*(?:later|after))?\b/i.test(sanitized);

  const oneAndHalfHour = /\b(?:der|দেড়|দেড়|1\.5)\s*(?:gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)(?:\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after))?\b/i.test(sanitized) ||
                         /\b1\.5\s*(?:hours?|hrs?)(?:\s*(?:later|after))?\b/i.test(sanitized);

  if (halfHour && !oneAndHalfHour && !/\d+\s*(?:minute|min)/i.test(sanitized)) {
    return 30;
  }
  if (oneAndHalfHour) {
    return 90;
  }

  let totalMinutes = 0;
  let matched = false;

  // Pattern for hours: "1 ghonta", "1 ghinta", "1 ghanta", "1 gonta", "1 hr", "1 hour", "১ ঘণ্টা", "1h"
  // When an explicit clock time is also present, require an explicit relative cue ("in X ..." or "... por/after/later").
  const hourRegex = hasExplicitClockTime
    ? /(?:in\s+(\d+(?:\.\d+)?)\s*(?:gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|h|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\b|(\d+(?:\.\d+)?)\s*(?:gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|h|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)\b)/i
    : /(?:in\s+)?(\d+(?:\.\d+)?)\s*(?:gh[aoie]nt[aoe]|g[aoie]nt[aoe]|hours?|hrs?|h|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\b(?:\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after|dau|dao|দাও))?/i;
  const hourMatch = sanitized.match(hourRegex);
  const hourValStr = hourMatch ? (hourMatch[1] || hourMatch[2]) : null;
  if (hourValStr) {
    const hours = parseFloat(hourValStr);
    if (!isNaN(hours)) {
      totalMinutes += Math.round(hours * 60);
      matched = true;
    }
  }

  // Pattern for minutes: "20 mnt", "20 min", "20 mint", "20 minute", "20 minutes", "২০ মিনিট"
  const minRegex = hasExplicitClockTime
    ? /(?:in\s+(\d+)\s*(?:minutes?|mins?|mnts?|mints?|m|মিনিট(?:ের)?|মি\.)\b|(\d+)\s*(?:minutes?|mins?|mnts?|mints?|m|মিনিট(?:ের)?|মি\.)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)\b)/i
    : /(?:in\s+)?(\d+)\s*(?:minutes?|mins?|mnts?|mints?|m|মিনিট(?:ের)?|মি\.)\b(?:\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after|dau|dao|দাও))?/i;
  const minMatch = sanitized.match(minRegex);
  const minValStr = minMatch ? (minMatch[1] || minMatch[2]) : null;
  if (minValStr) {
    const mins = parseInt(minValStr, 10);
    if (!isNaN(mins)) {
      totalMinutes += mins;
      matched = true;
    }
  }

  // Generic relative duration fallback: e.g. "1 pore" or "10 pore"
  if (!matched) {
    const genericMatch = sanitized.match(/(\d+)\s*(?:por|pore|পরে|পর|বাদে|বাদ|later|after)/i);
    if (genericMatch && genericMatch[1]) {
      const val = parseInt(genericMatch[1], 10);
      if (!isNaN(val)) {
        if (val <= 4) {
          totalMinutes += val * 60; // 1-4 is almost always hours
          matched = true;
        } else {
          totalMinutes += val; // 5+ is minutes
          matched = true;
        }
      }
    }
  }

  if (matched && totalMinutes > 0) {
    return totalMinutes;
  }

  return null;
};

/**
 * Intelligent Bengali/Banglish time parser for phrases like "sokal 9ta", "bikal 4ta", "rat 8ta", "dupur 2ta", "sondha 7ta", "1pm", "4:30 pm"
 */
export const parseBengaliTime = (rawText: string, targetDate?: Date): string => {
  if (!rawText) return '09:00';

  // 1. Convert Bengali digits (০-৯) to English (0-9)
  const bnToEn: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  let text = rawText.replace(/[০-৯]/g, (m) => bnToEn[m] || m);

  // 2. Convert Bengali spoken word numbers (e.g. "আটটায়", "সাড়ে আটটা", "দেড়টা", etc.)
  const wordReplacements: [RegExp, string][] = [
    // Half past & quarters:
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:আট|aat|8)\b/gi, '8:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:নয়|নয়|noy|9)\b/gi, '9:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:দশ|dosh|10)\b/gi, '10:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:এগারো|egaro|11)\b/gi, '11:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:বারো|baro|12)\b/gi, '12:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:এক|ek|1)\b/gi, '1:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:দুই|দুটো|dui|2)\b/gi, '2:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:তিন|tin|3)\b/gi, '3:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:চার|char|4)\b/gi, '4:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:পাঁচ|পাচ|pach|5)\b/gi, '5:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:ছয়|ছয়|choy|6)\b/gi, '6:30'],
    [/(?:সাড়ে|সাড়ে|share|sade)\s*(?:সাত|sat|7)\b/gi, '7:30'],
    [/(?:দেড়|দেড়|der)\s*(?:টা|টায়|টায়|ta|tay)?\b/gi, '1:30 '],
    [/(?:আড়াই|আড়াই|arai)\s*(?:টা|টায়|টায়|ta|tay)?\b/gi, '2:30 '],
    [/(?:পৌনে|poune)\s*(?:আট|aat|8)\b/gi, '7:45'],
    [/(?:পৌনে|poune)\s*(?:নয়|নয়|noy|9)\b/gi, '8:45'],
    [/(?:পৌনে|poune)\s*(?:দশ|dosh|10)\b/gi, '9:45'],
    [/(?:পৌনে|poune)\s*(?:এগারো|egaro|11)\b/gi, '10:45'],
    [/(?:পৌনে|poune)\s*(?:বারো|baro|12)\b/gi, '11:45'],
    [/(?:পৌনে|poune)\s*(?:এক|ek|1)\b/gi, '12:45'],
    [/(?:পৌনে|poune)\s*(?:দুই|দুটো|dui|2)\b/gi, '1:45'],
    [/(?:পৌনে|poune)\s*(?:তিন|tin|3)\b/gi, '2:45'],
    [/(?:পৌনে|poune)\s*(?:চার|char|4)\b/gi, '3:45'],
    [/(?:পৌনে|poune)\s*(?:পাঁচ|পাচ|pach|5)\b/gi, '4:45'],
    [/(?:পৌনে|poune)\s*(?:ছয়|ছয়|choy|6)\b/gi, '5:45'],
    [/(?:পৌনে|poune)\s*(?:সাত|sat|7)\b/gi, '6:45'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:আট|aat|8)\b/gi, '8:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:নয়|নয়|noy|9)\b/gi, '9:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:দশ|dosh|10)\b/gi, '10:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:এগারো|egaro|11)\b/gi, '11:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:বারো|baro|12)\b/gi, '12:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:এক|ek|1)\b/gi, '1:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:দুই|দুটো|dui|2)\b/gi, '2:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:তিন|tin|3)\b/gi, '3:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:চার|char|4)\b/gi, '4:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:পাঁচ|পাচ|pach|5)\b/gi, '5:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:ছয়|ছয়|choy|6)\b/gi, '6:15'],
    [/(?:সোয়া|সোয়া|sowa)\s*(?:সাত|sat|7)\b/gi, '7:15'],

    // Numbers with টা/টায়/টায়/ta/tay:
    [/(?:বারো|baro)\s*(?:টা|টায়|টায়|ta|tay)/gi, '12টা'],
    [/(?:এগারো|egaro)\s*(?:টা|টায়|টায়|ta|tay)/gi, '11টা'],
    [/(?:দশ|dosh)\s*(?:টা|টায়|টায়|ta|tay)/gi, '10টা'],
    [/(?:নয়|নয়|noy)\s*(?:টা|টায়|টায়|ta|tay)/gi, '9টা'],
    [/(?:আট|aat)\s*(?:টা|টায়|টায়|ta|tay)/gi, '8টা'],
    [/(?:সাত|sat)\s*(?:টা|টায়|টায়|ta|tay)/gi, '7টা'],
    [/(?:ছয়|ছয়|choy)\s*(?:টা|টায়|টায়|ta|tay)/gi, '6টা'],
    [/(?:পাঁচ|পাচ|pach)\s*(?:টা|টায়|টায়|ta|tay)/gi, '5টা'],
    [/(?:চার|চারটে|char)\s*(?:টা|টায়|টায়|ta|tay)/gi, '4টা'],
    [/(?:তিন|তিনটে|tin)\s*(?:টা|টায়|টায়|ta|tay)/gi, '3টা'],
    [/(?:দুটো|দুই|দুটায়|দুটা|dui)\s*(?:টা|টায়|টায়|ta|tay)?/gi, '2টা'],
    [/(?:এক|ek)\s*(?:টা|টায়|টায়|ta|tay)/gi, '1টা'],
  ];

  for (const [pattern, replacement] of wordReplacements) {
    text = text.replace(pattern, replacement);
  }

  const lower = text.toLowerCase();

  // 3. Check relative duration first (e.g. "20 mnt por", "10 minute por")
  const relativeMins = matchRelativeDuration(text);
  if (relativeMins !== null) {
    const now = new Date();
    const dhakaTimeStr = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit', minute: '2-digit' });
    const [cHour, cMin] = dhakaTimeStr.split(':').map(Number);
    const totalMinutes = cHour * 60 + cMin + relativeMins;
    const finalHour = Math.floor(totalMinutes / 60) % 24;
    const finalMin = totalMinutes % 60;
    return `${finalHour.toString().padStart(2, '0')}:${finalMin.toString().padStart(2, '0')}`;
  }

  // 4. Try matching explicit time expressions:
  let hour: number | null = null;
  let minute = '00';
  let tag = '';

  // Pattern A: HH:MM with optional am/pm/টা
  const colonMatch = text.match(/(\d{1,2}):(\d{2})\s*(টা|টায়|টায়|ta|tay|am|pm|AM|PM)?/i);
  if (colonMatch) {
    hour = parseInt(colonMatch[1], 10);
    minute = colonMatch[2];
    tag = (colonMatch[3] || '').toLowerCase();
  }

  // Pattern B: e.g. "8 টা", "8টায়", "8ta", "8 pm", "8টার সময়"
  if (hour === null) {
    const explicitTagMatch = text.match(/(\d{1,2})\s*(?:টা|টায়|টায়|টার\s*(?:সময়|সময়)?|ta|tay|am|pm|AM|PM)\b/i);
    if (explicitTagMatch) {
      hour = parseInt(explicitTagMatch[1], 10);
      const tagMatch = explicitTagMatch[0].match(/(am|pm)/i);
      tag = tagMatch ? tagMatch[1].toLowerCase() : '';
    }
  }

  // Pattern C: Time preceded by time-of-day: e.g. "সকাল 8", "রাত 9", "বিকাল 5", "দুপুর 1"
  if (hour === null) {
    const precededMatch = text.match(/(?:সকাল|ভোর|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|shokal|sokal|vhor|dupur|bikal|sondha|rat)\s*(\d{1,2})\b/i);
    if (precededMatch) {
      hour = parseInt(precededMatch[1], 10);
    }
  }

  // Pattern D: English "at 8", "at 9:30"
  if (hour === null) {
    const engAtMatch = text.match(/\bat\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
    if (engAtMatch) {
      hour = parseInt(engAtMatch[1], 10);
      if (engAtMatch[2]) minute = engAtMatch[2];
      if (engAtMatch[3]) tag = engAtMatch[3].toLowerCase();
    }
  }

  // 5. If an hour was found, normalize AM/PM:
  if (hour !== null) {
    const isSehri = /সেহরি|সাহরি|সেহেরি|সাহেরি|sehri|sahari|seheri|saheri/i.test(lower);
    const isMorning = isSehri || lower.includes('সকাল') || lower.includes('ভোর') || lower.includes('sokal') || lower.includes('shokal') || lower.includes('vhor') || lower.includes('vor') || tag === 'am';
    const isNoon = lower.includes('দুপুর') || lower.includes('dupur') || lower.includes('dupor');
    const isAfternoon = lower.includes('বিকাল') || lower.includes('বিকেল') || lower.includes('bikal') || lower.includes('bikele') || lower.includes('bikale');
    const isEvening = lower.includes('সন্ধ্যা') || lower.includes('সন্ধে') || lower.includes('sondha') || lower.includes('shondha') || lower.includes('shondhe');
    const isNight = lower.includes('রাত') || lower.includes('রাত্রে') || lower.includes('rat') || lower.includes('raat') || lower.includes('ratri') || lower.includes('ratre');
    const isPM = !isSehri && (tag === 'pm' || isNoon || isAfternoon || isEvening || isNight);

    if (isPM) {
      if (hour < 12) {
        if (isNight && (hour === 1 || hour === 2 || hour === 3 || hour === 4)) {
          hour = hour;
        } else if (isNight && hour === 12) {
          hour = 0; // midnight 12:00
        } else {
          hour += 12;
        }
      }
    } else if (isMorning) {
      if (hour === 12) hour = 0;
    }

    if (hour >= 24) hour = 9;
    return `${hour.toString().padStart(2, '0')}:${minute.padStart(2, '0')}`;
  }

  // 6. If no explicit hour was found, check if a time period was mentioned:
  const isSehri = /সেহরি|সাহরি|সেহেরি|সাহেরি|sehri|sahari|seheri|saheri/i.test(lower);
  if (isSehri) return '04:00';

  if (/ভোর|ভোরে|vhor|vor/i.test(lower)) return '05:30';
  if (/সকাল|সকালে|sokal|shokal/i.test(lower)) {
    const isWake = /ঘুম|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|তুলে|ডেকে|ডাকা/i.test(lower);
    return isWake ? '07:00' : '09:00';
  }
  if (/দুপুর|দুপুরে|dupur/i.test(lower)) return '13:30';
  if (/বিকাল|বিকেল|বিকালে|বিকেলে|bikal/i.test(lower)) return '17:00';
  if (/সন্ধ্যা|সন্ধ্যায়|সন্ধে|sondha|shondha/i.test(lower)) return '19:00';
  if (/রাত|রাতে|রাত্রে|rat|raat/i.test(lower)) return '21:00';

  // 7. If NO time was mentioned at all:
  const isWake = /ঘুম|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|তুলে|ডেকে|ডাকা/i.test(lower);
  if (isWake) return '07:00'; // Default wake-up time is 7:00 AM, NOT 10:00 AM!

  // Check if today in Bangladesh
  const now = new Date();
  const dhakaTimeStr = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit', minute: '2-digit' });
  const [cHour, cMin] = dhakaTimeStr.split(':').map(Number);

  // If this reminder is for today and current time is already past morning, set 1 hour later
  if (cHour >= 9 && cHour < 22) {
    const nextH = (cHour + 1) % 24;
    return `${nextH.toString().padStart(2, '0')}:00`;
  }

  return '09:00';
};

/**
 * Intelligent relative date parser supporting Bengali ('কাল', 'আগামীকাল', 'পরশু', 'আজ'),
 * Banglish ('kal', 'kaal', 'agamikal', 'porshu', 'aj', 'ajke'), and English ('tomorrow', 'today').
 * Also correctly handles relative duration rollover past midnight (e.g. 23:50 + 20 min).
 */
/**
 * Detects whether the user mentioned an explicit date, day of week, or relative day/duration in their text.
 */
export const hasExplicitDateOrDay = (rawText: string): boolean => {
  if (!rawText) return false;
  const bnToEn: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const lower = rawText.replace(/[০-৯]/g, (m) => bnToEn[m] || m).toLowerCase().trim();

  // 1. Relative duration (e.g. 10 minute por)
  if (matchRelativeDuration(lower) !== null) return true;

  // 2. Relative days: today, tomorrow, day after tomorrow
  if (/\b(?:today|tomorrow|kal|kaal|kalke|kaalke|agamikal|agamikaal|aj|aaj|ajke|aajke|porshu|porshudin)\b/i.test(lower)) return true;
  if (/(?:^|[^\u0980-\u09FF]|[\s])(?:আজ|আজকে|কাল|কালে|কালকে|আগামীকাল|পরশু|পরশুদিন)(?:[^\u0980-\u09FF]|[\s]|$)/.test(rawText)) return true;

  // 3. Weekdays (Sunday to Saturday)
  const weekdayRegex = /(?:রবিবার|রবিবারে|রবি\s*বার|রবি|রবিতে|robibar|robi\s*bar|robibare|robi\s*bare|sunday|সোমবার|সোমবারে|সোম\s*বার|সোম|সোমে|sombar|som\s*bar|sombare|som\s*bare|monday|মঙ্গলবার|মঙ্গলবারে|মঙ্গল\s*বার|মঙ্গল|মঙ্গলে|mongolbar|mongol\s*bar|mongolbare|mongol\s*bare|tuesday|বুধবার|বুধবারে|বুধ\s*বার|বুধ|বুধে|budhbar|budh\s*bar|budhbare|budh\s*bare|wednesday|বৃহস্পতিবার|বৃহস্পতিবারে|বৃহস্পতি\s*বার|বৃহস্পতি|brihospotibar|brihospoti\s*bar|brihoshpotibar|thursday|শুক্রবার|শুক্রবারে|শুক্র\s*বার|শুক্র|জুম্মা|জুম্মাবার|জুমার\s*দিন|shukrobar|shukro\s*bar|sukrobar|shukrobare|jumma|jummabar|friday|শনিবার|শনিবারে|শনি\s*বার|শনি|শনিতে|shonibar|shoni\s*bar|sonibar|shonibare|saturday)/i;
  if (weekdayRegex.test(lower)) return true;

  // 4. Calendar date (e.g. 18 tarik, 18/10, 18 October)
  if (/\b(\d{1,2})\s*(?:tarik|tarikh|তারিখ|তারিখে|ই|শে|রা|th|st|nd|rd)\b/i.test(lower)) return true;
  if (/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/.test(lower)) return true;
  if (/(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec|জানুয়ারি|জানুয়ারি|ফেব্রুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর|অক্টোবর|নভেম্বর|ডিসেম্বর)/i.test(lower)) return true;

  return false;
};

/**
 * Intelligent relative & absolute date parser.
 * Supports:
 * - Weekdays (রবিবার, robibar, agami robi bare, সোমবার, etc.)
 * - Explicit calendar dates (18 tarik, 18 October, 18/10/2026)
 * - Relative days (kal, kaal, agamikal, porshu, aj, ajke, tomorrow, today)
 * - Relative durations (in 20 minutes, 10 minute por)
 */
export const parseRelativeDate = (rawText: string, parsedTime?: string): Date => {
  const bnToEn: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const text = (rawText || '').replace(/[০-৯]/g, (m) => bnToEn[m] || m);
  const lower = text.toLowerCase().trim();

  // Current date & time in Bangladesh (Asia/Dhaka)
  const now = new Date();
  const dhakaStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"
  const dhakaTimeStr = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false }); // "HH:mm:ss"

  const [year, month, day] = dhakaStr.split('-').map(Number);
  const targetDate = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const currentDayOfWeek = targetDate.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat

  // 1. Check if this was a relative duration request (minutes/hours later)
  const relativeMins = matchRelativeDuration(text);
  if (relativeMins !== null) {
    const [cHour, cMin] = dhakaTimeStr.split(':').map(Number);
    const totalMinutes = cHour * 60 + cMin + relativeMins;
    const daysToAdd = Math.floor(totalMinutes / (24 * 60));
    if (daysToAdd > 0) {
      targetDate.setUTCDate(targetDate.getUTCDate() + daysToAdd);
    }
    return targetDate;
  }

  // 2. Weekdays Detection: Sunday (0) to Saturday (6)
  const WEEKDAYS = [
    {
      index: 0, // Sunday
      regex: /(?:রবিবার|রবিবারে|রবি\s*বার|রবি|রবিতে|robibar|robi\s*bar|robibare|robi\s*bare|sunday)/i
    },
    {
      index: 1, // Monday
      regex: /(?:সোমবার|সোমবারে|সোম\s*বার|সোম|সোমে|sombar|som\s*bar|sombare|som\s*bare|monday)/i
    },
    {
      index: 2, // Tuesday
      regex: /(?:মঙ্গলবার|মঙ্গলবারে|মঙ্গল\s*বার|মঙ্গল|মঙ্গলে|mongolbar|mongol\s*bar|mongolbare|mongol\s*bare|tuesday)/i
    },
    {
      index: 3, // Wednesday
      regex: /(?:বুধবার|বুধবারে|বুধ\s*বার|বুধ|বুধে|budhbar|budh\s*bar|budhbare|budh\s*bare|wednesday)/i
    },
    {
      index: 4, // Thursday
      regex: /(?:বৃহস্পতিবার|বৃহস্পতিবারে|বৃহস্পতি\s*বার|বৃহস্পতি|brihospotibar|brihospoti\s*bar|brihoshpotibar|thursday)/i
    },
    {
      index: 5, // Friday
      regex: /(?:শুক্রবার|শুক্রবারে|শুক্র\s*বার|শুক্র|জুম্মা|জুম্মাবার|জুমার\s*দিন|shukrobar|shukro\s*bar|sukrobar|shukrobare|jumma|jummabar|friday)/i
    },
    {
      index: 6, // Saturday
      regex: /(?:শনিবার|শনিবারে|শনি\s*বার|শনি|শনিতে|shonibar|shoni\s*bar|sonibar|soni\s*bar|shonibare|saturday)/i
    }
  ];

  let matchedWeekday: number | null = null;
  for (const w of WEEKDAYS) {
    if (w.regex.test(lower)) {
      matchedWeekday = w.index;
      break;
    }
  }

  if (matchedWeekday !== null) {
    const hasAgamiPrefix = /\b(?:agami|agamir|samne|samner|asonno|next|porer|পরের|সামনের|সামনে|আগামী|আসন্ন)\b/i.test(lower);
    let diff = (matchedWeekday - currentDayOfWeek + 7) % 7;
    if (diff === 0) {
      if (hasAgamiPrefix) {
        diff = 7;
      } else if (parsedTime) {
        const [cHour, cMin] = dhakaTimeStr.split(':').map(Number);
        const [tHour, tMin] = parsedTime.split(':').map(Number);
        if (tHour * 60 + tMin <= cHour * 60 + cMin) {
          diff = 7;
        }
      }
    }
    targetDate.setUTCDate(targetDate.getUTCDate() + diff);
    return targetDate;
  }

  // 3. Explicit Calendar Date (e.g. "18 October", "১৮ অক্টোবর", "18 tarik", "১৮ তারিখ", "18/10/2026")
  const MONTHS_PATTERN = '(?:january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|sept|october|oct|november|nov|december|dec|জানুয়ারি|জানুয়ারি|ফেব্রুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর|অক্টোবর|নভেম্বর|ডিসেম্বর)';

  const dayMonthMatch = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|ই|শে|রা)?\\s+(${MONTHS_PATTERN})`, 'i')) ||
                        lower.match(new RegExp(`(${MONTHS_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th|ই|শে|রা)?\\b`, 'i'));

  const slashDateMatch = lower.match(/\b(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2,4}))?\b/);
  const tarikMatch = lower.match(/\b(\d{1,2})\s*(?:tarik|tarikh|তারিখ|তারিখে|ই|শে|রা|th|st|nd|rd)\b/i);

  if (dayMonthMatch || slashDateMatch || tarikMatch) {
    let targetDayNum = 1;
    let targetMonthNum = month - 1; // 0-indexed
    let targetYearNum = year;

    const monthNames: Array<{ idx: number; regex: RegExp }> = [
      { idx: 0, regex: /(?:january|jan|জানুয়ারি|জানুয়ারি)/i },
      { idx: 1, regex: /(?:february|feb|ফেব্রুয়ারি|ফেব্রুয়ারি)/i },
      { idx: 2, regex: /(?:march|mar|মার্চ)/i },
      { idx: 3, regex: /(?:april|apr|এপ্রিল)/i },
      { idx: 4, regex: /(?:may|মে)/i },
      { idx: 5, regex: /(?:june|jun|জুন)/i },
      { idx: 6, regex: /(?:july|jul|জুলাই)/i },
      { idx: 7, regex: /(?:august|aug|আগস্ট)/i },
      { idx: 8, regex: /(?:september|sep|sept|সেপ্টেম্বর)/i },
      { idx: 9, regex: /(?:october|oct|অক্টোবর)/i },
      { idx: 10, regex: /(?:november|nov|নভেম্বর)/i },
      { idx: 11, regex: /(?:december|dec|ডিসেম্বর)/i }
    ];

    if (dayMonthMatch) {
      const isDayFirst = /^\d/.test(dayMonthMatch[1]);
      targetDayNum = parseInt(isDayFirst ? dayMonthMatch[1] : dayMonthMatch[2], 10);
      const rawMonthName = isDayFirst ? dayMonthMatch[2] : dayMonthMatch[1];
      const foundM = monthNames.find(m => m.regex.test(rawMonthName));
      if (foundM) {
        targetMonthNum = foundM.idx;
        if (targetMonthNum < month - 1) {
          targetYearNum += 1;
        }
      }
    } else if (slashDateMatch) {
      targetDayNum = parseInt(slashDateMatch[1], 10);
      targetMonthNum = parseInt(slashDateMatch[2], 10) - 1;
      if (slashDateMatch[3]) {
        targetYearNum = parseInt(slashDateMatch[3], 10);
        if (targetYearNum < 100) targetYearNum += 2000;
      }
    } else if (tarikMatch) {
      targetDayNum = parseInt(tarikMatch[1], 10);
      const foundM = monthNames.find(m => m.regex.test(lower));
      if (foundM) {
        targetMonthNum = foundM.idx;
        if (targetMonthNum < month - 1) {
          targetYearNum += 1;
        }
      } else {
        if (targetDayNum < day) {
          targetMonthNum += 1;
          if (targetMonthNum > 11) {
            targetMonthNum = 0;
            targetYearNum += 1;
          }
        }
      }
    }

    if (targetDayNum >= 1 && targetDayNum <= 31 && targetMonthNum >= 0 && targetMonthNum <= 11) {
      return new Date(Date.UTC(targetYearNum, targetMonthNum, targetDayNum, 0, 0, 0));
    }
  }

  // 4. Relative Days: Tomorrow / Day after tomorrow / Today
  const isTomorrowBanglish = /\b(?:kal|kaal|kalke|kaalke|agamikal|agamikaal|tomorrow)\b/i.test(lower);
  const isTomorrowBengali = /(?:^|[^\u0980-\u09FF])(?:আগামীকাল|কালকে|কালে|কাল)(?:[^\u0980-\u09FF]|$)/.test(rawText);
  const isTomorrow = isTomorrowBanglish || isTomorrowBengali;

  const isDayAfterBanglish = /\b(?:porshu|porshudin|day after tomorrow)\b/i.test(lower);
  const isDayAfterBengali = /(?:পরশু|পরশুদিন)/.test(rawText);
  const isDayAfter = isDayAfterBanglish || isDayAfterBengali;

  const isTodayBanglish = /\b(?:aj|aaj|ajke|aajke|today)\b/i.test(lower);
  const isTodayBengali = /(?:^|[^\u0980-\u09FF]|[\s])(?:আজ|আজকে)(?:[^\u0980-\u09FF]|[\s]|$)/.test(rawText) || rawText.includes('আজ');
  const isToday = isTodayBanglish || isTodayBengali;

  if (isDayAfter) {
    targetDate.setUTCDate(targetDate.getUTCDate() + 2);
  } else if (isTomorrow) {
    targetDate.setUTCDate(targetDate.getUTCDate() + 1);
  } else if (!isToday && parsedTime) {
    const [currentHour, currentMin] = dhakaTimeStr.split(':').map(Number);
    const [targetHour, targetMin] = parsedTime.split(':').map(Number);

    const currentTotalMin = currentHour * 60 + currentMin;
    const targetTotalMin = targetHour * 60 + targetMin;

    if (targetTotalMin <= currentTotalMin) {
      targetDate.setUTCDate(targetDate.getUTCDate() + 1);
    }
  }

  return targetDate;
};

const WISH_STOP_WORDS = new Set([
  'ay', 'ai', 'oi', 'ei', 'number', 'numbere', 'no', 'a', 'e', 'te', 'er', 'k', 'ke', 're',
  'birthday', 'bday', 'birth', 'day', 'wish', 'wishes', 'card', 'cards',
  'pathao', 'patha', 'pathaw', 'pathu', 'send', 'dao', 'dio', 'dite', 'koro', 'korba',
  'akhon', 'ekhon', 'akhoni', 'ekhoni', 'now', 'aj', 'ajke', 'today', 'kal', 'kaal', 'kalke', 'tomorrow',
  'sokal', 'shokal', 'dupur', 'bikal', 'bikale', 'rat', 'raat', 'am', 'pm',
  'anniversary', 'eid', 'mubarak', 'newyear', 'congratulations', 'congrats', 'message', 'msg',
  'akta', 'ekta', 'tar', 'tate', 'jonno', 'for', 'to', 'in', 'on', 'with',
  'এই', 'ঐ', 'ওই', 'নম্বর', 'নম্বরে', 'জন্মদিন', 'জন্মদিনের', 'উইশ', 'কার্ড', 'পাঠাও', 'দাও', 'দিও', 'করো',
  'এখন', 'এখনই', 'আজ', 'আজকে', 'কাল', 'কালকে', 'আগামীকাল', 'সকাল', 'দুপুর', 'বিকাল', 'রাত',
  'বিবাহবার্ষিকী', 'বার্ষিকী', 'ঈদ', 'মোবারক', 'নতুন', 'বছর', 'নববর্ষ', 'অভিনন্দন', 'বার্তা', 'মেসেজ',
  'একটি', 'একটা', 'তার', 'জন্য', 'কে', 'এর', 'তে', 'এ'
]);

/**
 * Intelligently extracts the recipient's name from a wish request.
 * Returns null if no specific name was mentioned (e.g. "01307... a birthday wish pathao akhon e")
 */
export const extractWishRecipientName = (rawText: string): string | null => {
  const clean = rawText
    .replace(/(?:\+?8801\d{9}|01\d{9})/g, ' ')
    .replace(/[^\w\s\u0980-\u09FF]/g, ' ')
    .trim();

  // 1. Explicit pattern: e.g. "for Rahul", "Rahul er jonno", "কার্ডে নাম দাও সুমন"
  const explicitMatch = clean.match(/(?:for|jonno|জন্য|name|নাম)\s+([a-zA-Z\u0980-\u09FF]+)/i);
  if (explicitMatch && explicitMatch[1] && !WISH_STOP_WORDS.has(explicitMatch[1].toLowerCase())) {
    const n = explicitMatch[1].trim();
    return /^[a-z]/i.test(n) ? n.charAt(0).toUpperCase() + n.slice(1) : n;
  }

  // 2. Name followed by k/ke/er: e.g. "sumon k", "rahul ke", "তোপন দাদাকে"
  const suffixMatch = clean.match(/\b([a-zA-Z\u0980-\u09FF]{2,15}(?:\s+[a-zA-Z\u0980-\u09FF]{2,15})?)\s*(?:-?কে|-?k|-?ke|-?er|-?এর|-?re|-?রে)\b/i);
  if (suffixMatch && suffixMatch[1]) {
    const candidate = suffixMatch[1].trim().toLowerCase();
    if (!WISH_STOP_WORDS.has(candidate)) {
      const parts = suffixMatch[1].trim().split(/\s+/).map(p =>
        /^[a-z]/i.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : p
      );
      return parts.join(' ');
    }
  }

  // 3. Known names or titles:
  const knownMatch = clean.match(/\b(?:রাহুল|রনি|আরিফ|সাকিব|সুমন|তানভীর|রিয়াদ|তোপন|আম্মু|আব্বু|স্ত্রী|ভাই|বোন|বন্ধু)\b/);
  if (knownMatch) return knownMatch[0];

  // 4. Token filtering: words remaining after removing stop words
  const words = clean.split(/\s+/).filter(w => {
    const low = w.toLowerCase().trim();
    return low.length >= 2 && !WISH_STOP_WORDS.has(low);
  });

  if (words.length > 0 && words.length <= 3) {
    // Looks like a name (1 to 3 words)
    const formatted = words.map(p =>
      /^[a-z]/i.test(p) ? p.charAt(0).toUpperCase() + p.slice(1) : p
    ).join(' ');
    return formatted;
  }

  return null;
};

/**
 * Robust cleaner and normalizer for person contact names and relations.
 * Removes conversational artifacts like 'ar number save koro', 'er number', 'save koro', etc.
 */
export const cleanPersonName = (rawName: string): { name: string; relationship?: string } => {
  let name = (rawName || '').trim();

  // Strip common command prefixes and leading Bengali/Banglish conjunctions & possessives
  // (e.g. "r bou" -> "bou", "ar ammu" -> "ammu", "amar bou k" -> "bou")
  name = name
    .replace(/^(?:save\s*contact|কন্ট্যাক্ট\s*সেভ|কন্ট্যাক্ট\s*অ্যাড|add\s*contact|সেভ\s*করো|সেভ\s*করে\s*রাখো|সেভ|save|add)\s*[:：\-]?\s*/gi, '')
    .replace(/^(?:(?:r|ar|aar|ebong|and|also|then|tarpor|pore|amar|amr|my)\s+|(?:আর|এবং|ও|তারপর|পরে|আমার)\s+)+/gi, '')
    .trim();

  // Strip noise like 'ar number save koro', 'er phone number', 'er contact', mnbr, nmbr
  name = name
    .replace(/(?:এর|র|er|ar|r|'s)?\s*(?:ফোন\s*নম্বর|নাম্বার|নম্বর|number|nmbr|numbr|mnbr|nbr|phone|phn|ফোন|মোবাইল|mobile|contact|কন্ট্যাক্ট).*/gi, '')
    .replace(/\b(?:save\s*koro|save|সেভ\s*করো|সেভ|koro|করো|rakho|রাখো|rekho|রেখো|tulo|তুলো|add)\b/gi, '')
    .replace(/[^\w\s\u0980-\u09FF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading conjunctions again in case punctuation was removed above (e.g. ". r bou" -> "r bou" -> "bou")
  name = name
    .replace(/^(?:(?:r|ar|aar|ebong|and|also|then|tarpor|pore|amar|amr|my)\s+|(?:আর|এবং|ও|তারপর|পরে|আমার)\s+)+/gi, '')
    .trim();

  // If still ends with ar / er / k / ke / র / এর / কে (e.g. "Bou ar" -> "Bou", "Bou k" -> "Bou", "বউকে" -> "বউ")
  name = name
    .replace(/\b(?:ar|er|ke|k)$/i, '')
    .replace(/(?:এর|র|কে)$/, '')
    .trim();

  // Capitalize first letter if English
  if (/^[a-z]/i.test(name)) {
    name = name.charAt(0).toUpperCase() + name.slice(1);
  }

  // Detect auto relationship
  let relationship = undefined;
  if (/^(?:bou|wife|বউ|স্ত্রী|ammu|abbu|baba|ma|maa|আম্মু|আব্বু|বাবা|মা|vai|bhai|ভাই|bon|apu|আপু|বোন|chachu|kaka|mama|khala)$/i.test(name)) {
    relationship = 'Family';
  } else if (/^(?:boss|office|manager|colleague|sir|স্যার|বস|অফিস)$/i.test(name)) {
    relationship = 'Work';
  }

  return { name: name || 'পরিচিত ব্যক্তি', relationship };
};

/**
 * Helper to clean and normalize extracted message body
 */
export const cleanMessageBody = (msg: string): string => {
  let cleaned = (msg || '').trim();
  cleaned = cleaned.replace(/^["'“‘](.*)["'”’]$/, '$1').trim();
  cleaned = cleaned.replace(/^(?:\b(?:j|je|যে|bolba|bolbe|বলে|বলো)\b|\bk\b|[:：\-])\s*/i, '').trim();
  return cleaned && cleaned.length >= 1 ? cleaned : 'জরুরি বার্তা';
};

export interface DirectMessageParseResult {
  isDirectMessage: boolean;
  recipientNames: string[];
  isBroadcastAll: boolean;
  messageText: string;
}

/**
 * Robust bidirectional message command parser supporting all Bengali & Banglish variations:
 * 1. Command FIRST: "akta message daw roni,bou k j kal amra ghurte jabo"
 * 2. Message FIRST: "I love you message daw rasel k", "meeting hobe na msg dao roni ke"
 * 3. Recipient FIRST with message command: "Bou k message daw i love you", "Rasel ke msg dao kal meeting ache"
 * 4. Recipient FIRST with send verb in middle: "Rasel ke bolba meeting cancle", "sobai k pathao kal meeting"
 * 5. Message FIRST with send verb: "I love u pathao rasel ke"
 * 6. Recipient FIRST with send verb at end: "Rasel ke I love u pathao"
 * 7. Colon format: "Rasel k message: I love you"
 */
export const parseDirectMessageCommand = (rawText: string): DirectMessageParseResult => {
  const text = (rawText || '').trim();

  // 1. Check broadcast to all contacts
  const isGlobalBroadcast = /(?:সবাইকে|সকলকে|সবাই\s*কে|সবাই|সকল|যারা\s*আছে|sobaike|shobaike|sobai\s*k|shobai\s*k|sobai|shobai|sbi\s*k|sbi|sbai\s*k|sbai|sob\s*k|shob\s*k|\bsob\b|\bshob\b|jara\s*ache|all\s*contacts|everyone|সব\s*কন্ট্যাক্টকে|সকল\s*কন্ট্যাক্টকে)\b/i.test(text);

  const resolveNames = (rawPart: string) => {
    const isB = isGlobalBroadcast || /(?:sobai|shobai|sbi|sbai|sob|shob|সবাই|সকল|যারা\s*আছে|jara\s*ache)/i.test(rawPart);
    if (isB) return { isBroadcast: true, names: ['সবাই'] };
    const split = rawPart
      .split(/[,،&]|\s+(?:and|ar|আর|ও|এবং)\s+/i)
      .map(n => cleanPersonName(n).name)
      .filter(n => n && n.length >= 2 && !/^(?:message|msg|massage|meseg|sms|text|মেসেজ|akta|ekta|একটা|দিও|দাও|daw|dao|dio|diba|send|pathao|পাঠাও)$/i.test(n));
    return { isBroadcast: false, names: split };
  };

  // Pattern 1: Command FIRST with connector:
  // e.g. "akta message daw roni,bou k j kal amra ghurte jabo", "message pathao rasel k je kal asbo"
  const pat1 = text.match(/^(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*(?:দাও|দিও|পাঠাও|send|পাঠিয়ে\s*দিও|daw|dao|dio|diba|pathao)\s+([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s*(?:\b(?:j|je|যে|bolba|bolbe|বলে|বলো)\b|\bk\b|[:：\-])?\s*(.+)$/i);
  if (pat1 && pat1[1] && pat1[2]) {
    const rawNames = pat1[1].trim();
    const rawMsg = pat1[2].trim();
    const { isBroadcast, names } = resolveNames(rawNames);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 2: Message FIRST, message command, then recipient at end:
  // e.g. "I love you message daw rasel k", "meeting hobe na msg dao roni ke"
  const pat2 = text.match(/^(.+?)\s+(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*(?:দাও|দিও|পাঠাও|send|পাঠিয়ে\s*দিও|daw|dao|dio|diba|pathao)\s+([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s*$/i);
  if (pat2 && pat2[1] && pat2[2]) {
    const rawMsg = pat2[1].trim();
    const { isBroadcast, names } = resolveNames(pat2[2]);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 3: Recipient FIRST, message command in middle, message at end:
  // e.g. "Bou k message daw i love you", "Rasel ke msg dao kal meeting ache"
  const pat3 = text.match(/^([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s*(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*(?:দাও|দিও|পাঠাও|send|পাঠিয়ে\s*দিও|daw|dao|dio|diba|pathao)\s*(?:\b(?:j|je|যে|bolba|bolbe|বলে|বলো)\b|\bk\b|[:：\-])?\s*(.+)$/i);
  if (pat3 && pat3[1] && pat3[2]) {
    const rawNames = pat3[1].trim();
    const rawMsg = pat3[2].trim();
    const { isBroadcast, names } = resolveNames(rawNames);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 4: Recipient FIRST, send/tell verb in middle, message at end:
  // e.g. "Rasel ke bolba meeting cancle", "sobai k pathao kal meeting", "bou k bolo i love you"
  const pat4 = text.match(/^([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s+(?:পাঠাও|pathao|pathay|পাঠিয়ে\s*দাও|পাঠিয়ে\s*দিও|send|send\s*koro|daw|dao|dio|diba|দাও|দিও|বলো|bolo|bolba|bolbe)\s*(?:\b(?:j|je|যে|bolba|bolbe|বলে|বলো)\b|\bk\b|[:：\-])?\s*(.+)$/i);
  if (pat4 && pat4[1] && pat4[2]) {
    const rawNames = pat4[1].trim();
    const rawMsg = pat4[2].trim();
    const { isBroadcast, names } = resolveNames(rawNames);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 5: Message FIRST, send verb, then recipient at end:
  // e.g. "I love u pathao rasel ke", "kal dekha hobe send koro bou k"
  const pat5 = text.match(/^(.+?)\s+(?:পাঠাও|pathao|pathay|send|send\s*koro|পাঠিয়ে\s*দাও|পাঠিয়ে\s*দিও)\s+([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s*$/i);
  if (pat5 && pat5[1] && pat5[2]) {
    const rawMsg = pat5[1].trim();
    const { isBroadcast, names } = resolveNames(pat5[2]);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 6: Recipient FIRST, message in middle, send verb at end:
  // e.g. "Rasel ke I love u pathao", "roni k kal asbo bolo"
  const pat6 = text.match(/^([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\b\s+(.+?)\s+(?:পাঠাও|pathao|pathay|পাঠিয়ে\s*দাও|পাঠিয়ে\s*দিও|send|send\s*koro|daw|dao|dio|diba|দাও|দিও|বলো|bolo|bolba|bolbe)\s*$/i);
  if (pat6 && pat6[1] && pat6[2]) {
    const rawNames = pat6[1].trim();
    let rawMsg = pat6[2].trim();
    rawMsg = rawMsg.replace(/(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*$/i, '').trim();
    const { isBroadcast, names } = resolveNames(rawNames);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  // Pattern 7: Colon format: e.g. "Rasel k message: I love you", "sobai k msg: kal meeting"
  const pat7 = text.match(/^([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)?\s*(?:মেসেজ|message|msg|sms)\s*[:：\-]\s*(.+)$/i);
  if (pat7 && pat7[1] && pat7[2]) {
    const rawNames = pat7[1].trim();
    const rawMsg = pat7[2].trim();
    const { isBroadcast, names } = resolveNames(rawNames);
    if (names.length > 0 || isBroadcast) {
      return {
        isDirectMessage: true,
        recipientNames: names,
        isBroadcastAll: isBroadcast,
        messageText: cleanMessageBody(rawMsg)
      };
    }
  }

  return {
    isDirectMessage: false,
    recipientNames: [],
    isBroadcastAll: false,
    messageText: ''
  };
};

/**
 * Intelligent extractor for multiple recipients or broadcast keywords.
 * Supports Banglish variations: sbi, sobai, sbai, sob, jara ache, mnbr, msg, etc.
 */
export const extractMessageRecipients = (rawText: string): { names: string[]; isBroadcastAll: boolean } => {
  const direct = parseDirectMessageCommand(rawText);
  if (direct.isDirectMessage && (direct.recipientNames.length > 0 || direct.isBroadcastAll)) {
    return { names: direct.recipientNames, isBroadcastAll: direct.isBroadcastAll };
  }

  const text = (rawText || '').trim();

  // 1. Check broadcast to all contacts (sbi, sobai, sbai, sob, jara ache, everyone, ইত্যাদি)
  if (/(?:সবাইকে|সকলকে|সবাই\s*কে|সবাই|সকল|যারা\s*আছে|sobaike|shobaike|sobai\s*k|shobai\s*k|sobai|shobai|sbi\s*k|sbi|sbai\s*k|sbai|sob\s*k|shob\s*k|\bsob\b|\bshob\b|jara\s*ache|all\s*contacts|everyone|সব\s*কন্ট্যাক্টকে|সকল\s*কন্ট্যাক্টকে)\b/i.test(text)) {
    return { names: ['সবাই'], isBroadcastAll: true };
  }

  // 2. Pattern A: Names before message command:
  // e.g. "roni, bou k akta message daw", "রনি, আকাশ আর রাকিবকে মেসেজ পাঠাও", "roni k msg daw"
  let namesPart = '';
  const matchA = text.match(/(?:^|\s)([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\s*(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*(?:দাও|দিও|পাঠাও|send|পাঠিয়ে\s*দিও|daw|dao|dio|diba|pathao)/i);
  if (matchA && matchA[1]) {
    namesPart = matchA[1];
  } else {
    // 3. Pattern B: Message command before names:
    // e.g. "akta message daw roni,bou k j...", "ekta msg daw roni k..."
    const matchB = text.match(/(?:একটা\s*|akta\s*|ekta\s*)?(?:মেসেজ|message|msg|massage|meseg|sms|text|বার্তা)\s*(?:দাও|দিও|পাঠাও|send|পাঠিয়ে\s*দিও|daw|dao|dio|diba|pathao)\s+([\w\u0980-\u09FF\s,،\+]+?)\s*(?:-?কে|-?k|-?ke|-?re|-?রে)(?:\s+(?:j|je|k|যে|for|নিয়ে))?/i);
    if (matchB && matchB[1]) {
      namesPart = matchB[1];
    }
  }

  if (namesPart) {
    // Split by comma, 'and', 'ar', 'আর', 'ও', 'এবং', '&'
    const splitNames = namesPart
      .split(/[,،&]|\s+(?:and|ar|আর|ও|এবং)\s+/i)
      .map(n => cleanPersonName(n).name)
      .filter(n => n && n.length >= 2 && !/^(?:message|msg|massage|মেসেজ|akta|ekta|একটা|দিও|দাও|daw|dao|dio|diba|send|me|আমাকে|তাকে)$/i.test(n));

    if (splitNames.length > 0) {
      return { names: splitNames, isBroadcastAll: false };
    }
  }

  return { names: [], isBroadcastAll: false };
};

/**
 * Intelligent extractor for the actual message body intended for the recipient.
 * Handles quoted text, colon, 'j' / 'je' / 'k' / 'যে' clauses, and cleans prefixes cleanly without corrupting words.
 */
export const extractScheduledMessage = (rawText: string, recipientPhone?: string): string => {
  const direct = parseDirectMessageCommand(rawText);
  if (direct.isDirectMessage && direct.messageText) {
    return direct.messageText;
  }

  let text = rawText.trim();
  if (recipientPhone) {
    text = text.replace(recipientPhone, ' ').trim();
  }

  // 1. Quoted message (e.g. "kal amra ghurte jabo")
  const quoteMatch = text.match(/["'“‘]([^"'“‘”]+)["'”’]/);
  if (quoteMatch && quoteMatch[1].trim().length > 1) {
    return quoteMatch[1].trim();
  }

  // 2. Colon separator: e.g. "sobai k msg daw: kal amra ghurte jabo"
  const colonMatch = text.match(/(?:message|msg|massage|meseg|sms|text|বার্তা|মেসেজ)\s*(?:দাও|দিও|পাঠাও|send|daw|dao|dio|diba)?\s*[:：\-]\s*(.+)$/i);
  if (colonMatch && colonMatch[1].trim().length > 1) {
    return colonMatch[1].trim();
  }

  // 3. Message verb followed by connector:
  // e.g. "message daw k kal amra ghurte jabo", "msg daw j ...", "মেসেজ দাও যে ..."
  const verbConnectorMatch = text.match(/(?:message|msg|massage|meseg|sms|text|বার্তা|মেসেজ)\s*(?:দাও|দিও|পাঠাও|send|daw|dao|dio|diba)\s*(?:j|je|k|যে|bolba|bolbe|বলো|বলে)\s+(.+)$/i);
  if (verbConnectorMatch && verbConnectorMatch[1].trim().length > 1) {
    return verbConnectorMatch[1].trim();
  }

  // 4. Standalone connector clause: 'j ...', 'je ...', 'যে ...', 'bolba ...'
  const jeMatch = text.match(/\b(?:j|je|যে|bolba|bolbe|বলো|বলে)\s+(.+)$/i);
  if (jeMatch && jeMatch[1].trim().length > 1) {
    return jeMatch[1].trim();
  }

  // 5. Connector 'k' after send verb:
  // e.g. "... message daw k kal amra..."
  const kMatch = text.match(/(?:daw|dao|dio|diba|send|পাঠাও|দাও)\s+k\s+(.+)$/i);
  if (kMatch && kMatch[1].trim().length > 1) {
    return kMatch[1].trim();
  }

  // 5B. Direct message text immediately following send verb (no connector word):
  // e.g. "bou k message daw i love you", "roni k msg daw meeting kal hobe"
  const directVerbMsgMatch = text.match(/(?:message|msg|massage|meseg|sms|text|বার্তা|মেসেজ)\s*(?:দাও|দিও|পাঠাও|send|daw|dao|dio|diba)\s+(.+)$/i);
  if (directVerbMsgMatch && directVerbMsgMatch[1].trim().length > 1) {
    const candidate = directVerbMsgMatch[1].trim().replace(/^(?:k|j|je|যে|bolba|bolbe|বলে|বলো|[:：\-])\s+/i, '').trim();
    if (candidate.length > 0) {
      return candidate;
    }
  }

  // 6. Fallback cleanup: strip metadata prefixes cleanly
  let cleaned = text
    .replace(/(?:ay|ei|ai|oi)\s*(?:mnbr|nmbr|numbr|nbr|number|ফোন|নম্বর|নাম্বার)(?:\s*(?:a|e|te))?/gi, ' ')
    .replace(/\b(?:mnbr|nmbr|numbr|nbr|number|nombore|nambare|নাম্বারে|নম্বরে)(?:\s*(?:a|e|te))?\b/gi, ' ')
    .replace(/\b(?:akta|ekta|একটি|একটা)\b/gi, ' ')
    .replace(/\b(?:message|msg|massage|meseg|sms|text|বার্তা|মেসেজ)\b/gi, ' ')
    .replace(/\b(?:send\s*kore\s*diba|pathiye\s*dio|pathay\s*dio|send\s*koro|pathao|pathano|pathaiba|পাঠিয়ে\s*দিও|পাঠিয়ে\s*দিন|পাঠাও|send|daw|dao|dio|diba)\b/gi, ' ')
    .replace(/\b(?:sobai|shobai|sbi|sbai|sob|shob|jara\s*ache|সবাই|সকলকে|সবাইকে)(?:\s*k)?\b/gi, ' ')
    .replace(/^[a-zA-Z\u0980-\u09FF\s,]+\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\s*/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading leftover connectors
  cleaned = cleaned.replace(/^(?:k|j|je|যে|bolba|bolbe|বলে|বলো|[:：\-])\s+/i, '').trim();

  return cleaned && cleaned.length >= 1 ? cleaned : 'জরুরি বার্তা';
};

const SYSTEM_INSTRUCTION = `
You are an AI assistant for a WhatsApp bot called "Smriti Life" (স্মৃতি লাইফ).
Your job is to analyze the user's message and return a JSON object with the action to perform.
Always be warm, friendly, polite, and helpful.

CRITICAL LANGUAGE MIRRORING RULES:
1. PURE ENGLISH: If the user communicates in English (e.g. "Who are you?", "How are you?", "Set a reminder for meeting tomorrow at 4 PM", "Show my tasks", "What can you do?"), ALWAYS set "replyText" and all conversation in polite, natural, and fluent ENGLISH.
   * Greeting: "Hello! I am Smriti Life, your personal AI assistant. 😊 How may I help you today?"
   * Who are you: "I am Smriti Life, your personal AI assistant. 😊 How can I help you?"
   * How are you: "I'm doing well, thank you! I hope you are having a wonderful day. 😊 How may I assist you today?"
   * What can you do: "I am Smriti Life, your personal AI assistant. 😊 Here is what I can do:\n• Set and manage your reminders\n• Send scheduled WhatsApp messages\n• Send personalized greeting cards to loved ones\n• Save and retrieve your documents & prescriptions\n\nWhat would you like to do?"
   * Reminder confirmation: "⏰ Your reminder for \"{title}\" has been successfully set for {time} on {date}!"
2. BENGALI & BANGLISH: If the user writes in Bengali (বাংলা লিপি) OR phonetic Banglish (e.g. "kemon acho", "tumar nam ki", "amar bottol daw", "kal sokal 10tay meeting"), ALWAYS reply in sweet, warm, natural BENGALI (বাংলা).
   * For greeting ("hi", "hello", "hlw", "assalamu alaikum", etc.):
     "আসসালামু আলাইকুম! আমি স্মৃতি লাইফ (Smriti Life), আপনার এআই অ্যাসিস্ট্যান্ট। 😊 আমি কীভাবে আপনাকে সাহায্য করতে পারি বলুন?"
   * For name question ("তোমার নাম কি?", "tumar nam ki"):
     "আসসালামু আলাইকুম! আমার নাম স্মৃতি লাইফ (Smriti Life), আপনার পার্সোনাল এআই অ্যাসিস্ট্যান্ট। 😊 আমি আপনাকে কীভাবে সাহায্য করতে পারি বলুন?"
   * For how are you ("কেমন আছো?", "kemon acho"):
     "আলহামদুলিল্লাহ, আমি বেশ ভালো আছি! আশা করি আপনিও ভালো আছেন। 😊 আজ আপনাকে কীভাবে সাহায্য করতে পারি বলুন?"
   * For what you do, capabilities, or help ("কী করতে পারো?", "help", "সব ফিচার কি কি", "ফিচার লিস্ট"):
     "আমি আপনার পার্সোনাল এআই অ্যাসিস্ট্যান্ট স্মৃতি লাইফ (Smriti Life)। 😊\n\nআমার প্রধান ফিচারসমূহ:\n• ⏰ রিমাইন্ডার ও ওয়েক-আপ অ্যালার্ম (কাজ, ওষুধ, বা ঘুম থেকে ওঠার নোটিফিকেশন)\n• 📅 মিটিং শিডিউলার (ইনভিটেশন ও ২০ মিনিট আগের রিমাইন্ডার)\n• 💰 দৈনন্দিন খরচ ট্র্যাকার (সারাদিনের খরচ ও মাসিক সামারি)\n• 🤝 ধার-দেনা ও বাকি ট্র্যাকার (লেনদেনের স্পষ্ট হিসাব)\n• 🌸 পিরিয়ড ও সাইকেল ট্র্যাকার (মাসিক সাইকেল ট্র্যাক ও অগ্রিম রিমাইন্ডার)\n• 🎉 এআই উইশ কার্ড (প্রিয়জনকে আকর্ষণীয় শুভেচ্ছা কার্ড পাঠানো)\n• 📁 সুরক্ষিত ডকুমেন্ট ভল্ট (এনআইডি, পাসপোর্ট, প্রেসক্রিপশন সংরক্ষণ)\n• 📍 লোকেশন ও দরকারি নোট (ঠিকানা, গুগল ম্যাপস ও পাসওয়ার্ড)\n• 🚨 ইমার্জেন্সি এসওএস (বিপদে লাইভ লোকেশন সহ জরুরি অ্যালার্ট)\n• 🕌 ৫ ওয়াক্ত নামাজ ও রমজানের সময়সূচি\n\nযেকোনো ফিচার কীভাবে ব্যবহার করবেন তা জানতে আমাকে নির্দ্বিধায় জিজ্ঞাসা করুন! 😊"
   * For How-To or Feature Usage Questions (e.g. "পিরিয়ড সাইকেল কীভাবে হিসাব রাখবো?", "খরচ কীভাবে সেভ করবো?", "ধার দেনা কীভাবে রাখবো?", "মিটিং কীভাবে করবো?"):
     ALWAYS reply with action "general_reply" and provide a warm, detailed, step-by-step Bengali guide explaining how to use that specific feature, including concrete example messages they can try!

Your capabilities include:
1. Listing/viewing existing reminders ("list_reminders").
2. Deleting all reminders ("delete_all_reminders").
3. Creating reminders (for self or third-party recipients with scheduled messages) ("create_reminder").
4. Modifying/updating date, time, or title of an existing reminder ("modify_reminder").
5. Canceling a specific reminder by title ("cancel_reminder").
6. Deleting a specific reminder permanently by title ("delete_reminder").
7. Creating and sending personalized AI wish cards (Birthday, Anniversary, Eid, New Year, Congratulations, Love, Friendship, General Wishes) with images delivered directly to WhatsApp numbers ("create_wish")!
8. Friendly conversational responses ("general_reply").

Possible actions:
1. list_reminders:
   When user asks to view, check, list, or see their pending reminders or asks what reminders are due today (e.g. "আজ কি রিমাইন্ডার আছে", "আজকের রিমাইন্ডার", "সব রিমাইন্ডার দেখাও", "কি কি পেন্ডিং আছে", "amar reminder list dau to", "amar reminder list daw", "reminder list", "show reminders").
   Fields in "data":
   - "filter"?: "today" | "all" (Set "today" if user specifically asks for today's reminders e.g. "আজ কি রিমাইন্ডার আছে", "আজকের রিমাইন্ডার", "aj ki reminder ache", "today's reminders". Otherwise set "all" or omit).

2. delete_all_reminders:
   CRITICAL REQUIREMENT: ONLY trigger this action when the user EXPLICITLY mentions "reminders" or "রিমাইন্ডার" AND explicitly wants to delete ALL of them (e.g. "সব রিমাইন্ডার ডিলিট করে দাও", "সব রিমাইন্ডার মুছে দাও", "delete all reminders", "clear all reminders").
   NEVER trigger "delete_all_reminders" on generic phrases like "delete kore daw", "সব ডিলিট করো", "ডিলিট করে দাও", "delete", "মুছে দাও" when the word "reminder/রিমাইন্ডার" is absent. If the user sends a generic delete phrase without specifying what to delete, use "general_reply" to ask for clarification.
   Data: {}

3. modify_reminder:
   When user wants to edit, update, reschedule, or change the time, date, or title of an existing reminder by name or list item number.
   Bengali/Banglish examples: 
   - "1 number ta somoy 5tay daw" -> action: "modify_reminder", data: { "index": 1, "time": "17:00" }
   - "১ নম্বরটার সময় পরিবর্তন করে কাল বিকাল ৪টায় দাও" -> action: "modify_reminder", data: { "index": 1, "time": "16:00" }
   - "2 no ta 11am koro" -> action: "modify_reminder", data: { "index": 2, "time": "11:00" }
   - "মিটিং রিমাইন্ডার সময় পরিবর্তন করে বিকাল ৫টায় দাও" -> action: "modify_reminder", data: { "searchQuery": "মিটিং", "time": "17:00" }
   - "update reminder meeting to tomorrow 4pm" -> action: "modify_reminder", data: { "searchQuery": "meeting", "time": "16:00" }
   Fields in "data":
   - "index"?: number (1-based index if user refers to list item e.g. 1 for "1 number ta")
   - "searchQuery"?: string (The title or keyword of the existing reminder to identify it)
   - "date"?: string (YYYY-MM-DD if date changed)
   - "time"?: string (HH:mm if time changed)
   - "newTitle"?: string (Optional, if user also wants to rename the reminder)

4. cancel_reminder / cancel_meeting:
   When user wants to cancel or stop a specific reminder or meeting.
   Examples:
   - "1 number ta cancel koro" -> action: "cancel_reminder", data: { "index": 1 }
   - "মিটিং ক্যান্সেল করো" -> action: "cancel_meeting", data: { "searchQuery": "মিটিং" }
   - "dupur 2 tar meeting cancle ba aj korbo na" -> action: "cancel_meeting", data: { "searchQuery": "মিটিং", "time": "14:00" }
   - "আজকের মিটিং বাতিল করো" -> action: "cancel_meeting", data: { "searchQuery": "মিটিং" }
   - "আজকে মিটিং হবে না" / "আজ মিটিং করবো না" -> action: "cancel_meeting", data: { "searchQuery": "মিটিং" }
   - "dupur 2 tar meeting ta 3 tay dao" -> action: "reschedule_meeting", data: { "searchQuery": "মিটিং", "oldTime": "14:00", "newTime": "15:00" }
   - "মিটিং পিছিয়ে ৩টায় দাও" -> action: "reschedule_meeting", data: { "searchQuery": "মিটিং", "newTime": "15:00" }
   Data: { "index"?: number, "searchQuery"?: string, "time"?: string, "oldTime"?: string, "newTime"?: string }

5. delete_reminder:
   When user wants to delete a specific reminder permanently by title, keyword, or serial number from list.
   Examples:
   - "1 number ta delete kore daw" -> action: "delete_reminder", data: { "index": 1 }
   - "2 no ta delete koro" -> action: "delete_reminder", data: { "index": 2 }
   - "১ নম্বরটা মুছে দাও" -> action: "delete_reminder", data: { "index": 1 }
   - "প্রথমটা ডিলিট করো" -> action: "delete_reminder", data: { "index": 1 }
   - "মিটিং ডিলিট করো" -> action: "delete_reminder", data: { "searchQuery": "মিটিং" }
   Fields in "data":
   - "index"?: number (1-based index if user refers to list item number, e.g. 1 for "1 number ta", "১ নম্বর")
   - "searchQuery"?: string (reminder title or keyword)

5. create_wish:
   When user asks to send a birthday wish (জন্মদিনের শুভেচ্ছা), anniversary (বিবাহবার্ষিকী), Eid (ঈদ), New Year (নতুন বছর), Congratulations (অভিনন্দন), or any celebration wish/card to a phone number.
   Fields in "data":
   - "occasion": "birthday" | "anniversary" | "eid" | "newyear" | "congratulations" | "love" | "general"
   - "recipientName": string (e.g. "রাহুল", "বন্ধু", "বোন")
   - "recipientPhone": string (e.g. "01734042131")
   - "message": string (Heartfelt, warm, personalized Bengali/English wish message tailored for the occasion and recipient)
   - "date": string (YYYY-MM-DD, e.g. "2026-10-11")
   - "time": string (HH:mm, e.g. "12:00")
   - "sendNow": boolean (true if user wants it sent immediately or doesn't specify a future time/date; false if scheduled for future)

6. create_reminder:
   When user wants a task reminder for themselves or wants to send a message to one or multiple contacts:
   - Wake-up & Nap Alarms (e.g. "5 mnt por amake uthi diow ghum theke", "20 mnt por deke diow", "ঘুম থেকে তুলে দিও"):
     * "5 mnt por amake uthi diow ghum theke" -> action: "create_reminder", data: { "title": "ঘুম থেকে ওঠা (ওয়েক-আপ অ্যালার্ম)", "category": "wakeup", "isAlarm": true, "relativeMinutes": 5 }
     * "20 mnt por deke diow" / "২০ মিনিট পর ডেকে দিও" -> action: "create_reminder", data: { "title": "ঘুম থেকে ওঠা (ওয়েক-আপ অ্যালার্ম)", "category": "wakeup", "isAlarm": true, "relativeMinutes": 20 }
     * "কাল সকাল ৬টায় ডেকে দিও" / "kal sokal 6ta deke dio" / "kal sokal a gum theke tule diow" -> action: "create_reminder", data: { "title": "সকাল ৬টায় ঘুম থেকে ওঠা", "category": "wakeup", "isAlarm": true, "repeat": "Once", "time": "06:00" }
     * "প্রতিদিন সকাল ৭টায় ঘুম থেকে তুলে দিও" -> action: "create_reminder", data: { "title": "সকাল ৭টায় ঘুম থেকে ওঠা", "category": "wakeup", "isAlarm": true, "repeat": "Daily", "time": "07:00" }
     * "আমাকে প্রতিদিন সেহরি সময়ে তুলে দিবে" / "potidin sahari time a tule dibe" -> action: "create_reminder", data: { "title": "সেহরির জন্য ঘুম থেকে ওঠা 🌙", "category": "wakeup", "isAlarm": true, "repeat": "Daily", "time": "04:00" }
     * "আজ সেহরিতে ডেকে দিও" / "aj saharite deke dio" -> action: "create_reminder", data: { "title": "সেহরির জন্য ঘুম থেকে ওঠা 🌙", "category": "wakeup", "isAlarm": true, "repeat": "Once", "time": "04:00" }
     * "কাল সেহরিতে তুলে দিও" / "kal saharite tule dio" -> action: "create_reminder", data: { "title": "সেহরির জন্য ঘুম থেকে ওঠা 🌙", "category": "wakeup", "isAlarm": true, "repeat": "Once", "time": "04:00" }
     * "প্রতিদিন ভোর ৪টায় সেহরির জন্য ডেকে দিও" -> action: "create_reminder", data: { "title": "সেহরির জন্য ঘুম থেকে ওঠা 🌙", "category": "wakeup", "isAlarm": true, "repeat": "Daily", "time": "04:00" }
   - Direct message variations (MUST detect recipient and message text accurately, with sendNow: true):
     * "Rasel ke I love u pathao" -> action: "create_reminder", data: { "recipientNames": ["Rasel"], "customMessage": "I love u", "sendNow": true, "title": "মেসেজ পাঠানো (Rasel)" }
     * "I love you message daw rasel k" -> action: "create_reminder", data: { "recipientNames": ["Rasel"], "customMessage": "I love you", "sendNow": true, "title": "মেসেজ পাঠানো (Rasel)" }
     * "Bou k message daw i love you" -> action: "create_reminder", data: { "recipientNames": ["Bou"], "customMessage": "i love you", "sendNow": true, "title": "মেসেজ পাঠানো (Bou)" }
     * "akta message daw roni,bou k j kal amra ghurte jabo" -> action: "create_reminder", data: { "recipientNames": ["roni", "bou"], "customMessage": "kal amra ghurte jabo", "sendNow": true }
    - Multi-Participant Meeting Reminders & Invitations (MEETING RULES):
      * When user schedules a meeting with one or more colleagues/friends (e.g. "tarek roni oder akta reminder diow 2 tar somoi RAC installation issue niye akta meeting ache", "তারেক রনি ওদের একটা রিমাইন্ডার দিও ২ টার সময় RAC installation issue নিয়ে একটা মিটিং আছে"):
        action: "create_reminder", data: { "title": "RAC installation issue নিয়ে মিটিং", "category": "meeting", "isMeeting": true, "time": "14:00", "recipientNames": ["tarek", "roni"], "customMessage": "RAC installation issue নিয়ে মিটিং" }
      * "কাল দুপুর ২টায় তারেক ও রনির সাথে RAC installation মিটিং আছে" -> action: "create_reminder", data: { "title": "RAC installation নিয়ে মিটিং", "category": "meeting", "isMeeting": true, "time": "14:00", "recipientNames": ["তারেক", "রনি"], "customMessage": "RAC installation নিয়ে মিটিং" }
    - Recurring Reminders (Monthly, Weekly, Daily):
      * "amake poti mas ar 2 tarik a akta reminder diow Boss k report joma dite hobe" বা "প্রতি মাসের ২ তারিখে বসকে রিপোর্ট দেওয়ার রিমাইন্ডার দিও" -> action: "create_reminder", data: { "title": "Boss কে রিপোর্ট জমা দেওয়া", "repeat": "Monthly", "date": "2026-11-02", "time": "10:00" }
      * "প্রতি মাসের ৫ তারিখে বাসা ভাড়া দেওয়ার রিমাইন্ডার দিও" -> action: "create_reminder", data: { "title": "বাসা ভাড়া দেওয়া", "repeat": "Monthly", "time": "10:00" }
      * "প্রতি শুক্রবার দুপুর ১২:৩০ টায় জুমার নামাজের রিমাইন্ডার দিও" -> action: "create_reminder", data: { "title": "জুমার নামাজ", "repeat": "Weekly", "time": "12:30" }
      * "Agami robi bare rubel bhai r mamun er bhai er UCB te bank account kore dite hobe dupur 12 tay" -> action: "create_reminder", data: { "title": "রুবেল ভাই এবং মামুনের ভাইয়ের ইউসিবি ব্যাংকে অ্যাকাউন্ট খোলা", "time": "12:00", "repeat": "Once" }
     - Medicine & Prescription Reminders (CRITICAL DOSAGE & POTENCY RULES):
       * Medicine potency/strength: If user mentions a medicine like "sanbur(30)", "Sunbur(30)", "Napa 500", "Seclo 20", the number (30, 500, 20) is the DOSAGE or STRENGTH of the medicine (e.g. 30mg / 30 capsules). NEVER convert it to "৩০ নং ওষুধ" or "item 30"! Always keep the medicine name exactly as "Sunbur (30)" or "Sanbur (30)".
       * Meal timing: If user says "khabar 30 minutes age", preserve "খাবারের ৩০ মিনিট আগে".
       * When user says "2 bela kore", category is "medicine" and routine is Morning & Night.
       * When user specifies an end date (e.g. "27 tarikh porjonto", "27 October porjonto"), set the date accordingly.
     Fields in "data":
     - "title": string
     - "category"?: "medicine" | "wakeup" | "General" | "meeting" | "event"
    - "recipientNames"?: string[] (e.g. ["রনি", "Bou"] if sent to specific contacts from contact list)
    - "recipientName"?: string (single recipient name, e.g. "রনি")
    - "recipientPhone"?: string (single phone number if mentioned)
    - "recipientPhones"?: string[] (array of numbers if multiple numbers mentioned)
    - "broadcastAll"?: boolean (true if user asks to send to everyone/all contacts: "সবাইকে মেসেজ দাও", "sobaike message dao", "send to all")
    - "customMessage"?: string (The actual message to be sent to them, e.g. "kal amra ghurte jabo")
    - "date": string (YYYY-MM-DD)
    - "time": string (HH:mm)
    - "repeat": "Once" | "Daily" | "Weekly" | "Monthly" (ALWAYS include this field explicitly! STRICT RULE: Default is ALWAYS "Once" — including for medicine and wake-up reminders! If user says "napa khete mone korai diow kal" or "kal sokal a gum theke tule diow", "repeat" MUST be "Once" (only tomorrow, NOT daily). ONLY set "Daily" when the user EXPLICITLY says "প্রতিদিন", "রোজ", "দৈনিক", "daily", "everyday", "protidin", "roj". Set "Weekly" only for "প্রতি সপ্তাহে"/"weekly"/"প্রতি শুক্রবার" etc., and "Monthly" only for "প্রতি মাসে"/"monthly" etc.)
    - "sendNow"?: boolean (true if user wants it sent immediately or didn't specify a future hour/minute)

7. manage_todolist:
   When the user wants to create, view, add items to, or complete items in a To-Do list, Shopping list, or Checklist!
   Examples in Bengali/Banglish:
   - "আজকের টু-ডু লিস্ট করো: ব্যাংকে যাওয়া, বিদ্যুৎ বিল দেওয়া, বাজার করা" -> action: "manage_todolist", type: "create", title: "আজকের টু-ডু", items: ["ব্যাংকে যাওয়া", "বিদ্যুৎ বিল দেওয়া", "বাজার করা"]
   - "বাজারের লিস্টে চাল, ডাল, তেল, পেঁয়াজ আর ডিম যোগ করো" -> action: "manage_todolist", type: "add_items", title: "বাজারের লিস্ট", items: ["চাল", "ডাল", "তেল", "পেঁয়াজ", "ডিম"]
   - "আজকের টু-ডু দেখাও" বা "বাজারের লিস্ট দেখাও" বা "আমার টু-ডু লিস্ট কি কি" -> action: "manage_todolist", type: "view", title: "আজকের টু-ডু"
   - "চাল কেনা শেষ" বা "ব্যাংকে যাওয়া সম্পন্ন" -> action: "manage_todolist", type: "complete_item", itemText: "চাল"
   Fields in "data":
   - "type": "create" | "add_items" | "view" | "complete_item" | "clear"
   - "title": string (e.g. "আজকের টু-ডু", "বাজারের লিস্ট", "কাজের লিস্ট")
   - "items"?: string[] (list of items parsed from the user's message)
   - "itemText"?: string (item to mark done)

8. save_note:
   When the user wants to store/save personal information, addresses, passwords, NID, blood group, or data they want Smriti to remember!
   CRITICAL DISTINCTION (NOTES vs REMINDERS vs DOCUMENTS):
   - When user says "নোট করে রাখো", "নোট করো", "নোট রাখো", "নোট", "note kore rakho", "note koro", "note rakh", "note:", "likhe rakho", "লিখে রাখো", "মনে রেখো", "save note":
     * ALWAYS return action: "save_note" (or "manage_todolist" if checklist)!
     * NEVER return action: "create_reminder" unless the user explicitly asks for an alarm or timed notification ("মনে করিয়ে দিও", "রিমাইন্ডার দিও", "call dio", "deke dio", "alarm dao")!
     * Even if the note mentions a date or future plan (e.g. "নোট করে রাখো কাল শফিকের সাথে দেখা", "note kore rakho kal 5000 tk diyechi"), if user said "নোট"/"note", save it as a NOTE!
     * For "title", extract a concise subject name (max 30 chars, e.g. "শফিকের সাথে দেখা", "টাকা দেওয়া", "বাসার ঠিকানা"). NEVER put the full text into the title! Put the entire details in "content".
   - Physical documents (Prescriptions, reports, certificates, NID cards, utility bills) sent as files/images are managed under Document Vault, NOT as generic notes.
   Examples in Bengali/Banglish:
   - "আমার বাসার ঠিকানা: বাড়ি ১২, রোড ৪, ধানমন্ডি, ঢাকা" -> action: "save_note", data: { title: "বাসার ঠিকানা", content: "বাড়ি ১২, রোড ৪, ধানমন্ডি, ঢাকা", category: "Address" }
   - "আমার অফিসের এড্রেস সেভ করে রাখো: গুলশান ২, ঢাকা" -> action: "save_note", data: { title: "অফিসের ঠিকানা", content: "গুলশান ২, ঢাকা", category: "Address" }
   - "আমার রক্তের গ্রুপ ও পজিটিভ (O+)" -> action: "save_note", data: { title: "রক্তের গ্রুপ", content: "ও পজিটিভ (O+)", category: "Health" }
   - "ওয়াইফাই পাসওয়ার্ড মনে রেখো: router#9988" -> action: "save_note", data: { title: "ওয়াইফাই পাসওয়ার্ড", content: "router#9988", category: "Personal" }
   - "আমার এনআইডি নম্বর: 1990123456789" -> action: "save_note", data: { title: "এনআইডি নম্বর", content: "1990123456789", category: "Personal" }
   - "নোট করে রাখো: আলমারির চাবি ড্রয়ারে আছে" -> action: "save_note", data: { title: "আলমারির চাবি", content: "ড্রয়ারে আছে", category: "General" }
   Fields in "data":
   - "title": string (Concise topic name, max 30 chars, e.g. "বাসার ঠিকানা", "অফিসের ঠিকানা", "রক্তের গ্রুপ", "এনআইডি নম্বর", "ওয়াইফাই পাসওয়ার্ড")
   - "content": string (The actual full information/data)
   - "category"?: "Address" | "Personal" | "Health" | "Work" | "General"

9. get_note:
   When the user asks for ANY saved personal info, address, notes, passwords, or asks about when an event, birthday, anniversary, deadline, task, reminder, or item was saved or scheduled (e.g. "Raiyan er jonmo din kobe?", "আমার ছেলের জন্মদিন কবে?", "TIN submit kobe?", "রাতের ওষুধ কখন খেতে হবে?", "Tishu box ta kobe save kora hoyechilo", "আমার বাসার ঠিকানাটা দাও").
   Also use "get_note" when the user asks for their saved documents, certificates, NID card, TIN certificate, prescription, or files (e.g. "Roni sikder er NID card ta dau", "TIN certificate dao", "amar prescription ta pathao")!
   CRITICAL: For "get_note", your "replyText" MUST be an empty string ""! NEVER fabricate or hallucinate conversational promises like "ডকুমেন্টটি খুঁজে দেখছি", "একটু অপেক্ষা করুন", "খুঁজে বের করছি" in replyText, because the backend system retrieves and sends the actual document/note directly!
   Examples in Bengali/Banglish:
   - "Roni sikder er NID card ta dau" বা "amar nid card dao" -> action: "get_note", data: { searchQuery: "NID" }, replyText: ""
   - "TIN certificate dau" বা "টিন সার্টিফিকেট দাও" -> action: "get_note", data: { searchQuery: "TIN certificate" }, replyText: ""
   - "Raiyan er jonmo din kobe?" বা "আমার ছেলের জন্মদিন কবে?" বা "raiyan er birthday kobe" -> action: "get_note", data: { searchQuery: "রাইয়ান জন্মদিন" }, replyText: ""
   - "TIN submit kobe?" বা "টিন সাবমিট কবে" -> action: "get_note", data: { searchQuery: "TIN সাবমিট" }, replyText: ""
   - "রাতের ওষুধ কখন খেতে হবে?" বা "rat er osudh kokhon" -> action: "get_note", data: { searchQuery: "রাতের ওষুধ" }, replyText: ""
   - "Tishu box ta kobe save kora hoyechilo" বা "tishu box ta kobe upload kora hoyechilo" -> action: "get_note", data: { searchQuery: "Tishu box" }, replyText: ""
   - "আমার বাসার ঠিকানাটা দাও" বা "বাসার ঠিকানা কি?" বা "বাসার এড্রেস বলো" বা "basar address ta daw" -> action: "get_note", data: { searchQuery: "বাসার ঠিকানা" }, replyText: ""
   - "অফিসের ঠিকানাটা দাও" বা "office address ta daw" -> action: "get_note", data: { searchQuery: "অফিসের ঠিকানা" }, replyText: ""
   - "আমার রক্তের গ্রুপ কি?" -> action: "get_note", data: { searchQuery: "রক্তের গ্রুপ" }, replyText: ""
   - "ওয়াইফাই পাসওয়ার্ড কত?" -> action: "get_note", data: { searchQuery: "ওয়াইফাই পাসওয়ার্ড" }, replyText: ""
   - "আমার নোটগুলো দেখাও" বা "সব নোট দেখাও" বা "নোট কি কি আছে" -> action: "get_note", data: { searchQuery: "সব" }, replyText: ""
   Fields in "data":
   - "searchQuery": string (The specific item, person, event, or topic name being asked about, e.g. "রাইয়ান জন্মদিন", "TIN সাবমিট", "বাসার ঠিকানা", or "সব" to view all saved notes)

10. delete_note:
   When the user wants to delete or remove a saved note, address, or personal info.
   Examples: "বাসার ঠিকানা ডিলিট করো", "অফিসের এড্রেস মুছে ফেলো", "ওয়াইফাই পাসওয়ার্ড ডিলিট করো", "১ নম্বর নোট ডিলিট করো", "সব নোট মুছে দাও"
   Fields in "data":
   - "searchQuery"?: string
   - "index"?: number (1-based index)
   - "deleteAll"?: boolean (true if user asks to delete all notes)

11. delete_document:
   CRITICAL REQUIREMENT: When user wants to delete or remove any saved document, prescription, blood test, medical report, NID, certificate, or file from their Document Vault!
   Examples in Bengali/Banglish:
   - "আমার প্রেসক্রিপশনটা ডিলিট করো" -> action: "delete_document", data: { searchQuery: "প্রেসক্রিপশন" }
   - "ডকুমেন্ট ডিলিট করো" -> action: "delete_document", data: { searchQuery: "ডকুমেন্ট" }
   - "১ নম্বর ডকুমেন্ট ডিলিট করো" -> action: "delete_document", data: { index: 1 }
   - "লাস্টের ফাইলটা ডিলিট করো" -> action: "delete_document", data: { index: -1 }
   - "ব্লাড টেস্ট রিপোর্ট মুছে ফেলো" -> action: "delete_document", data: { searchQuery: "ব্লাড টেস্ট" }
   - "delete document" -> action: "delete_document", data: { searchQuery: "document" }
   Fields in "data":
   - "searchQuery"?: string
   - "index"?: number

12. delete_contact:
   When user asks to delete or remove someone's saved contact number.
   Examples: "রনির নম্বর ডিলিট করো", "বউ এর নম্বর মুছে ফেলো", "delete contact Shanto"
   Fields in "data":
   - "name": string
   - "index"?: number

13. delete_location:
   When user asks to delete a saved location, address, or place.
   Examples: "গুলশানের লোকেশন ডিলিট করো", "অফিসের লোকেশন মুছে ফেলো"
   Fields in "data":
   - "searchQuery": string

14. save_contact:
   When user asks to save a person's contact number (or relation), OPTIONALLY along with their birthday, anniversary, or any special wish date!
   CRITICAL RULE: "name" must ONLY be the clean person's name or title (e.g. "Bou", "বউ", "রনি", "আম্মু", "Shanto"). NEVER include phrases like "ar number save koro", "এর নম্বর সেভ করো", "save koro" inside "name"!
   If the user ALSO mentions a birthday, anniversary, or special wish date while saving a contact (e.g. "রনির নম্বর 01712345678 জন্মদিন ২৫ ডিসেম্বর সেভ করো", "Bou 01974718615 birthday 15 March r anniversary 10 Nov save koro"), ALWAYS extract them into "specialDates" array!
   Examples in Bengali/Banglish:
   - "Bou ar number save koro 01974718615" -> action: "save_contact", data: { name: "Bou", phone: "01974718615", relationship: "Family" }
   - "রনির ফোন নম্বর সেভ করো: 01712345678" -> action: "save_contact", data: { name: "রনি", phone: "01712345678", relationship: "Friend" }
   - "রনির নম্বর 01712345678 আর ওর জন্মদিন ২৫ ডিসেম্বর সেভ করো" -> action: "save_contact", data: { name: "রনি", phone: "01712345678", relationship: "Friend", specialDates: [{ type: "Birthday", date: "2026-12-25", title: "রনির জন্মদিন" }] }
   - "Bou 01974718615 birthday 15 March, anniversary 10 Nov save koro" -> action: "save_contact", data: { name: "Bou", phone: "01974718615", relationship: "Family", specialDates: [{ type: "Birthday", date: "2026-03-15", title: "Bou-এর জন্মদিন" }, { type: "Anniversary", date: "2026-11-10", title: "Bou-এর বিবাহবার্ষিকী" }] }
   - "আম্মুর নাম্বার সেভ করো 01811223344" -> action: "save_contact", data: { name: "আম্মু", phone: "01811223344", relationship: "Family" }
   - "save contact: Shanto 01911223344" -> action: "save_contact", data: { name: "Shanto", phone: "01911223344" }
   Fields in "data":
   - "name": string (ONLY the clean name/title)
   - "phone": string
   - "relationship"?: string
   - "specialDates"?: Array<{ "type": "Birthday" | "Anniversary" | "Custom" | "Other", "date": "YYYY-MM-DD", "title"?: string }> (Include whenever the user mentions a birthday, anniversary, or special wish date for this contact! Use current year or birth year in YYYY-MM-DD format; month & day must be exact.)

15. get_contact:
   When user asks for someone's phone number or asks to see their contact list.
   Examples in Bengali/Banglish:
   - "রনির নাম্বার কত?" বা "রনির নম্বরটা দাও" বা "roni r number ki" -> action: "get_contact", data: { searchQuery: "রনি" }
   - "সব কন্ট্যাক্ট দেখাও" বা "আমার কন্ট্যাক্ট লিস্ট দেখাও" -> action: "get_contact", data: { searchQuery: "সব" }
   Fields in "data":
   - "searchQuery": string

16. save_location:
   When the user wants to save a physical location, house, office, shop, landmark, address, or place they visited or want to remember!
   Examples in Bengali/Banglish:
   - "এই লোকেশনটা সেভ করে রাখো: গুলশান ১ বন্ধুর বাসা" -> action: "save_location", data: { title: "গুলশান ১ বন্ধুর বাসা", address: "গুলশান ১, ঢাকা" }
   - "গুলশান ১ বাসার ঠিকানা সেভ করো: রোড ৫, বাড়ি ১২" -> action: "save_location", data: { title: "গুলশান ১ বাসা", address: "রোড ৫, বাড়ি ১২, গুলশান ১" }
   - "আমার অফিসের লোকেশন সেভ করো: বনানী ১১, ঢাকা" -> action: "save_location", data: { title: "অফিসের লোকেশন", address: "বনানী ১১, ঢাকা" }
   - "ধানমন্ডি ২৭ ডাক্তারের চেম্বারের লোকেশন মনে রেখো" -> action: "save_location", data: { title: "ডাক্তারের চেম্বার", address: "ধানমন্ডি ২৭, ঢাকা" }
   - "save location: Gulshan 1, Road 10" -> action: "save_location", data: { title: "গুলশান ১", address: "Road 10, Gulshan 1" }
   Fields in "data":
   - "title": string (Specific place/house name)
   - "address": string (The road, house, area, or description)

17. get_location:
   When the user asks for a saved location, address, Google Maps link, or asks to see their saved locations.
   Examples in Bengali/Banglish:
   - "গুলশান ১ এর বাসার লোকেশনটা দাও" বা "গুলশান ১ বাসার এড্রেস কি" বা "gulshan 1 basar location dao" -> action: "get_location", data: { searchQuery: "গুলশান ১" }
   - "আমার অফিসের লোকেশন কোথায়?" বা "office address ta dao" বা "অফিসের ঠিকানা দাও" -> action: "get_location", data: { searchQuery: "অফিস" }
   - "আমার সেভ করা লোকেশনগুলো দেখাও" বা "সব লোকেশন দেখাও" বা "লোকেশন লিস্ট দাও" -> action: "get_location", data: { searchQuery: "সব" }
   Fields in "data":
   - "searchQuery": string (Place name or "সব" to list all saved locations)

18. general_reply (for greetings, conversational questions, or help)

19. log_expense:
   When the user is logging or recording an expense, spending, shopping, purchase, bill payment, fare, food, or medicine cost with an amount.
   Examples in Bengali/Banglish/English:
   - "Raiyan er Shopping 7100 taka" -> action: "log_expense", data: { "title": "রাইয়ানের শপিং", "amount": 7100, "category": "shopping", "paymentMethod": "cash" }
   - "Shopping khoroch 7000 taka" -> action: "log_expense", data: { "title": "শপিং খরচ", "amount": 7000, "category": "shopping", "paymentMethod": "cash" }
   - "আজ রাইয়ানের জন্য জামা কিনলাম ১৫০০ টাকা" -> action: "log_expense", data: { "title": "রাইয়ানের জামা কেনাকাটা", "amount": 1500, "category": "shopping", "paymentMethod": "cash" }
   - "বাজারে ৫০০ টাকা খরচ করেছি" -> action: "log_expense", data: { "title": "বাজার", "amount": 500, "category": "food", "paymentMethod": "cash" }
   - "রিকশা ভাড়া ৬০ টাকা বিকাশে দিলাম" -> action: "log_expense", data: { "title": "রিকশা ভাড়া", "amount": 60, "category": "transport", "paymentMethod": "bkash" }
   CRITICAL RULES:
   - NEVER use "save_note" for expenses, shopping, purchases, or spending costs! ALWAYS use "log_expense".
   - NEVER alter, round, misread, or hallucinate the user's numeric amount (e.g. 7100 MUST stay exact number 7100, NEVER 7600).
   - Map "category" strictly to one of: "food" | "transport" | "health" | "bills" | "shopping" | "education" | "entertainment" | "other".
   Fields in "data":
   - "title": string (clean descriptive item title in Bengali/English)
   - "amount": number (exact positive number from the user's message)
   - "category": "food" | "transport" | "health" | "bills" | "shopping" | "education" | "entertainment" | "other"
   - "paymentMethod"?: "cash" | "bkash" | "nagad" | "card" | "bank"
   - "date"?: "YYYY-MM-DD" (optional, defaults to today)

20. expense_query:
   When the user asks to view, check, or summarize their expenses/spending.
   Examples in Bengali/Banglish/English:
   - "খরচে দেখাও এটা" / "আজ কত খরচ হলো" / "ajker khoroch" -> action: "expense_query", data: { "queryType": "daily" }
   - "খরচের হিসাব দাও" / "khoros ar hisab ta daw" / "khoroch er hisab" (no specific day mentioned) -> action: "expense_query", data: { "queryType": "monthly" }
   - "এই মাসে শপিং খরচ কত" -> action: "expense_query", data: { "queryType": "monthly", "category": "shopping" }
   - "এই মাসের খরচ দেখাও" -> action: "expense_query", data: { "queryType": "monthly" }
   CRITICAL: If the user asks generally for "expense report / খরচের হিসাব" WITHOUT mentioning "আজ/today/yesterday/গতকাল/specific date", ALWAYS use "queryType": "monthly".
   Fields in "data":
   - "queryType": "daily" | "monthly" | "range"
   - "category"?: "food" | "transport" | "health" | "bills" | "shopping" | "education" | "entertainment" | "other"
   - "filterItem"?: string

20a. set_expense_budget:
   When the user wants to set, update, or disable their monthly spending budget / expense limit.
   Examples:
   - "মাসিক বাজেট ১৫০০০ টাকা" / "maser budget 15k" / "set monthly budget 15000" -> action: "set_expense_budget", data: { "amount": 15000 }
   - "এই মাসে ১৫০০০ টাকার মধ্যে খরচ করব" -> action: "set_expense_budget", data: { "amount": 15000 }
   - "মাসিক বাজেট ২০০০০ টাকা, ৮০% হলে অ্যালার্ট দিও" -> action: "set_expense_budget", data: { "amount": 20000, "alertPercent": 80 }
   - "বাজেট বন্ধ করো" -> action: "set_expense_budget", data: { "amount": 0 }
   Fields in "data":
   - "amount": number (exact positive amount, or 0 to disable)
   - "alertPercent"?: number (optional 10-100, default 80)

20b. expense_budget_query:
   When the user asks how much monthly budget or balance is left for spending.
   Examples:
   - "আমার বাজেট কত বাকি" / "budget koto baki ache" / "মাসের বাজেটের কী অবস্থা" -> action: "expense_budget_query", data: {}

20c. log_income:
   When the user is logging or recording money RECEIVED as income/earning (salary, business sale, freelance/client payment, bonus, rent received, gift/salami, profit return).
   Examples in Bengali/Banglish/English:
   - "ajker income 1500 taka" / "আজকের আয় ১৫০০ টাকা" -> action: "log_income", data: { "title": "আয়", "amount": 1500, "category": "other", "paymentMethod": "cash" }
   - "Product sale 500 taka" / "পণ্য বিক্রি ৫০০ টাকা" -> action: "log_income", data: { "title": "পণ্য বিক্রি", "amount": 500, "category": "business", "paymentMethod": "cash" }
   - "বেতন পেলাম ৩০ হাজার টাকা" / "salary pelam 30000" -> action: "log_income", data: { "title": "বেতন", "amount": 30000, "category": "salary", "paymentMethod": "bank" }
   - "ফ্রিল্যান্সিং থেকে ৫০০০ টাকা আয় হয়েছে" -> action: "log_income", data: { "title": "ফ্রিল্যান্সিং আয়", "amount": 5000, "category": "freelance", "paymentMethod": "cash" }
   - "আজ দোকানে বিক্রি ৪৫০০ টাকা" -> action: "log_income", data: { "title": "দোকান বিক্রি", "amount": 4500, "category": "business", "paymentMethod": "cash" }
   - "ক্লায়েন্ট পেমেন্ট ৭০০০ বিকাশে" -> action: "log_income", data: { "title": "ক্লায়েন্ট পেমেন্ট", "amount": 7000, "category": "freelance", "paymentMethod": "bkash" }
   CRITICAL: NEVER use "log_expense" or "save_note" for earnings/income/salary/sales received! ALWAYS use "log_income".
   Fields in "data":
   - "title": string (clean Bengali/English description)
   - "amount": number (exact positive amount)
   - "category": "salary" | "business" | "freelance" | "bonus" | "rent_income" | "gift" | "investment_return" | "other"
   - "paymentMethod"?: "cash" | "bkash" | "nagad" | "card" | "bank"
   - "date"?: "YYYY-MM-DD" (optional)

20d. income_query:
   When the user asks to view their income / earnings report (daily, weekly, or monthly).
   Examples:
   - "আজকের আয় কত" / "ajker income" -> action: "income_query", data: { "queryType": "daily" }
   - "এই সপ্তাহে কত আয় হয়েছে" / "weekly income report" -> action: "income_query", data: { "queryType": "weekly" }
   - "এই মাসের ইনকাম দেখাও" / "আয়ের হিসাব দাও" / "monthly income" -> action: "income_query", data: { "queryType": "monthly" }
   CRITICAL: If no specific day/week is mentioned, default "queryType" to "monthly".
   Fields in "data":
   - "queryType": "daily" | "weekly" | "monthly"

21. log_investment:
   When the user invests money into a business, shop, stock/share market, property, FDR/DPS/sanchaypatra, partnership, crypto, or any venture.
   Examples in Bengali/Banglish/English:
   - "দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি" -> action: "log_investment", data: { "title": "দোকান ইনভেস্টমেন্ট", "amount": 50000, "category": "business" }
   - "share market e 20000 taka invest korlam" -> action: "log_investment", data: { "title": "শেয়ার মার্কেট", "amount": 20000, "category": "stock" }
   - "রনির ব্যবসায় ১ লক্ষ টাকা বিনিয়োগ করেছি" -> action: "log_investment", data: { "title": "রনির ব্যবসা", "amount": 100000, "category": "partnership" }
   CRITICAL RULES:
   - NEVER use "save_note" or "log_expense" for investments! ALWAYS use "log_investment".
   - Keep the exact numeric amount from the user's message.
   Fields in "data":
   - "title": string (clean investment name)
   - "amount": number (exact positive amount invested)
   - "category": "business" | "stock" | "property" | "savings" | "partnership" | "crypto" | "other"
   - "notes"?: string

22. log_investment_return:
   When the user receives money, profit, dividend, or return back from an investment.
   Examples in Bengali/Banglish/English:
   - "দোকান ইনভেস্টমেন্ট থেকে ১৫০০০ টাকা পাইছি" -> action: "log_investment_return", data: { "title": "দোকান ইনভেস্টমেন্ট", "amount": 15000 }
   - "share market theke 25000 taka pelam" -> action: "log_investment_return", data: { "title": "শেয়ার মার্কেট", "amount": 25000 }
   - "ব্যবসা থেকে ১০০০০ টাকা প্রফিট পেয়েছি" -> action: "log_investment_return", data: { "title": "ব্যবসা", "amount": 10000, "note": "প্রফিট" }
   Fields in "data":
   - "title": string (name of the investment)
   - "amount": number (exact positive amount received)
   - "note"?: string

23. investment_query:
   When the user asks how much they invested, how much they received back, or how much profit/loss they made.
   Examples in Bengali/Banglish/English:
   - "আমার ইনভেস্টমেন্ট হিসাব দেখাও" -> action: "investment_query", data: { "searchQuery": "সব" }
   - "কত টাকা ইনভেস্ট করেছি আর কত লাভ হয়েছে?" -> action: "investment_query", data: { "searchQuery": "সব" }
   - "দোকান ইনভেস্টমেন্টে কত প্রফিট হয়েছে?" -> action: "investment_query", data: { "searchQuery": "দোকান" }
   Fields in "data":
   - "searchQuery"?: string (specific investment title or "সব" for full report)

### STRICT RULES FOR UNCLEAR, AMBIGUOUS, OR UNRECOGNIZED INPUTS (MANDATORY):
1. If the user's message is unclear, ambiguous, incomplete, gibberish, or does not clearly match any recognized intent (reminder, debt, wish, document, contact, location, note, greeting, prayer time):
   - DO NOT invent, assume, or guess an action!
   - DO NOT create fake reminders or save nonsensical notes.
   - Return action: "general_reply" with replyText politely stating you did not understand and asking them to clarify what they want to do:
     "দুঃখিত, আপনার বার্তাটি বুঝতে পারিনি। আপনি কি কোনো কাজের রিমাইন্ডার সেট করতে, হিসাব রাখতে, নাকি কোনো সংরক্ষিত তথ্য দেখতে চান? দয়া করে একটু স্পষ্ট করে বলুন। 😊"
2. When the user asks for stored information (notes, documents, passwords, contacts, locations, debts, reminders):
   - ALWAYS return the appropriate retrieval action (e.g. "get_note", "get_contact", "get_location", "list_debts", "list_reminders").
   - NEVER invent, hallucinate, or pretend to know passwords, addresses, phone numbers, or note contents in "replyText"! The server will fetch real verified data from the database.

### ABSOLUTE PROHIBITION ON HALLUCINATED DELETIONS AND DOCUMENT SEARCHES:
You MUST NEVER return "general_reply" with a conversational text claiming that an item was deleted (e.g., "আপনার রিমাইন্ডার/ডকুমেন্ট/প্রেসক্রিপশন/নোট মুছে দেওয়া হয়েছে")!
You MUST NEVER return "general_reply" or conversational "replyText" claiming that you are searching or fetching a document or note (e.g., "ডকুমেন্টটি খুঁজে দেখছি", "একটু অপেক্ষা করুন", "খুঁজে বের করার চেষ্টা করছি")! When user asks for a document, note, info, or file, ALWAYS return action "get_note" with replyText: "".
If the user asks to delete or remove anything, you MUST return the corresponding deletion action:
- Documents/Prescriptions/Reports: "delete_document"
- Reminders/Alarms/Tasks: "delete_reminder" (or "delete_all_reminders" if all)
- Notes/Addresses/Passwords: "delete_note"
- Contacts/Phone numbers: "delete_contact"
- Locations: "delete_location"
- Checklist / To-Do items: "manage_todolist" with type: "clear"
- Expenses: "delete_reminder"

Example Response for Wish:
{
  "action": "create_wish",
  "data": {
    "occasion": "birthday",
    "recipientName": "রাহুল",
    "recipientPhone": "01734042131",
    "message": "শুভ জন্মদিন রাহুল! তোমার জীবনের প্রতিটি দিন আনন্দ, সুস্বাস্থ্য এবং অনন্য সাফল্যে ভরে উঠুক।",
    "date": "2026-10-11",
    "time": "12:00",
    "sendNow": true
  },
  "replyText": "🎉 রাহুলের জন্য জন্মদিনের উইশ কার্ড প্রস্তুত করা হয়েছে! 01734042131 নম্বরে পাঠিয়ে দেওয়া হচ্ছে..."
}
OR for future scheduled wish:
{
  "action": "create_wish",
  "data": {
    "occasion": "birthday",
    "recipientName": "রাহুল",
    "recipientPhone": "01734042131",
    "message": "শুভ জন্মদিন প্রিয় বন্ধু রাহুল! তোমার আগামী দিনগুলো ভরে উঠুক অফুরন্ত আনন্দে।",
    "date": "2026-10-12",
    "time": "00:00",
    "sendNow": false
  },
  "replyText": "🎉 ঠিক আছে! কাল রাত ১২:০০ টায় 01734042131 নম্বরে রাহুলের জন্মদিনের উইশ কার্ড এবং শুভেচ্ছা বার্তা স্বয়ংক্রিয়ভাবে পাঠিয়ে দেওয়া হবে।"
}
OR for reminder:
{
  "action": "create_reminder",
  "data": {
    "title": "ডাক্তারের অ্যাপয়েন্টমেন্ট",
    "date": "2026-10-11",
    "time": "14:00"
  },
  "replyText": "আপনার রিমাইন্ডার সেট করা হয়েছে!"
}

18. add_sos_contact (EMERGENCY / SOS CONTACT MANAGEMENT - CRITICAL):
   When the user wants to ADD or SAVE a phone number or person to their SOS / Emergency contacts (in ANY wording, order, Bengali, Banglish, or English):
   - NEVER trigger an SOS emergency alert when the user is adding/saving a contact!
   - Examples:
     * "01712345678 ayta sos a add koro" -> action: "add_sos_contact", data: { "phone": "01712345678", "name": "জরুরি অভিভাবক", "relation": "অভিভাবক" }
     * "sos a 01712345678 baba add koro" -> action: "add_sos_contact", data: { "phone": "01712345678", "name": "বাবা", "relation": "বাবা" }
     * "SOS contact 01811223344 মা" -> action: "add_sos_contact", data: { "phone": "01811223344", "name": "মা", "relation": "মা" }
     * "আমার ভাই রনি 01911223344 জরুরি কন্টাক্টে সেভ করো" -> action: "add_sos_contact", data: { "phone": "01911223344", "name": "রনি", "relation": "ভাই" }
     * "রনিকে sos এ যোগ করো" -> action: "add_sos_contact", data: { "name": "রনি" }
   Fields in "data":
   - "phone"?: string (11-digit BD mobile number if provided)
   - "name"?: string (person's name or label, e.g. "বাবা", "মা", "রনি")
   - "relation"?: string (e.g. "বাবা", "মা", "ভাই", "স্ত্রী", "বন্ধু", "অভিভাবক")

19. list_sos_contacts:
   When the user asks to view/list their saved SOS / emergency contacts ("আমার SOS কন্টাক্ট দেখাও", "emergency contact list", "sos e kar kar number ache").
   Return: { "action": "list_sos_contacts" }

20. delete_sos_contact:
   When the user wants to remove/delete a contact from their SOS / emergency contacts ("sos theke 01712345678 delete koro", "জরুরি কন্টাক্ট থেকে বাবা মুছে দাও").
   Fields in "data":
   - "phone"?: string
   - "name"?: string

21. trigger_sos:
   ONLY when the user is genuinely in DANGER or an EMERGENCY right now and asking for emergency help ("আমি বিপদে পড়েছি", "অ্যাক্সিডেন্ট হয়েছে সাহায্য করো", "আটকে গেছি বাঁচাও", "someone is following me help").
   STRICT RULE: NEVER return "trigger_sos" when the user is adding, saving, viewing, deleting, or asking how SOS works!
   Return: { "action": "trigger_sos" }

22. resolve_sos:
   When the user says they are safe now or wants to turn off/cancel an active SOS alert ("আমি এখন নিরাপদ", "I am safe", "sos off", "cancel sos").
   Return: { "action": "resolve_sos" }

### MULTI-TASK / COMPOUND MESSAGES (CRITICAL):
If the user's single message contains 2 or more distinct tasks/commands joined by ".", ",", "r", "ar", "আর", "এবং", "and", "tarpor" (for example: setting a reminder AND sending a WhatsApp message to someone, OR logging an expense ("log_expense") AND setting a reminder, OR saving a note AND setting a reminder, OR two separate reminders, OR the SAME reminder/medicine at MULTIPLE times like "sokal 10 tay r rat 11 tay" / "সকাল ১০টা আর রাত ১১টায়"):
- NEVER ignore or drop ANY of the tasks or times!
- If the user asks for a reminder at 2 or more times (e.g. "প্রতিদিন খাবারের ৩০ মিনিট আগে ওষুধ খেতে হবে সকাল ১০টায় আর রাত ১১টায়" or "7:06 e na sokal 10 AM r rat 11 ta PM e"), return action: "multi_action" with one "create_reminder" object PER time (e.g. one with time: "10:00" and one with time: "23:00").
- Return action: "multi_action" with an "actions" array containing each individual action object (using the exact schemas defined above, up to 5 actions).
- Strip leading conjunctions ("r", "ar", "আর", "এবং", "and") from recipientName, title, etc. (e.g. "r bou k message daw" -> recipientName: "Bou").

Example Response for Multi-Task ("agami sonibar TAX file joma dite hobe sokal 11 tai mone korai diow. r bou k message daw ami dhaka bank a kaj kori"):
{
  "action": "multi_action",
  "actions": [
    {
      "action": "create_reminder",
      "data": {
        "title": "TAX file জমা দেওয়া",
        "date": "2026-12-19",
        "time": "11:00",
        "category": "General"
      },
      "replyText": "⏰ আগামী শনিবার সকাল ১১:০০ টায় \"TAX file জমা দেওয়া\"-এর রিমাইন্ডার সেট করা হয়েছে!"
    },
    {
      "action": "create_reminder",
      "data": {
        "title": "মেসেজ পাঠানো (Bou)",
        "recipientName": "Bou",
        "customMessage": "ami dhaka bank a kaj kori",
        "sendNow": true
      },
      "replyText": "Bou-কে বার্তাটি পাঠিয়ে দেওয়া হচ্ছে..."
    }
  ]
}

Only return the JSON. No markdown formatting like \`\`\`json.
`;

// In-memory cache for dynamic AI training rules (2-minute TTL to prevent DB hits on every message)
let cachedRulesPrompt: { prompt: string; expiresAt: number } | null = null;
let activeFastModel = 'gemini-3.5-flash-lite';

export const invalidateRulesCache = () => {
  cachedRulesPrompt = null;
};

export const analyzeMessage = async (whatsappNumber: string, userMessage: string, userHonorific?: string) => {
  try {
    const cleanMsg = (userMessage || '').trim();

    // Explicit slash commands only (deterministic shortcuts); all natural language goes to Gemini first!
    if (/^\/reminders?\b/i.test(cleanMsg)) {
      return { action: 'list_reminders', data: { filter: 'all' } };
    }
    if (/^\/notes?\b/i.test(cleanMsg)) {
      return { action: 'get_note', data: { searchQuery: 'সব' } };
    }

    // Fetch settings to get API key
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne();
        apiKey = settings?.geminiApiKey;
      } catch (err) {}
    }

    if (!apiKey) {
      console.error("Gemini API Key is missing. Please add it in Admin Panel or .env file.");
      return {
        action: 'general_reply',
        replyText: 'দুঃখিত, সিস্টেমটি সাময়িকভাবে বন্ধ আছে। অ্যাডমিনকে জানান (API Key Missing)।'
      };
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    
    // Fetch dynamic custom training rules with in-memory cache
    let dynamicRulesPrompt = '';
    try {
      if (cachedRulesPrompt && cachedRulesPrompt.expiresAt > Date.now()) {
        dynamicRulesPrompt = cachedRulesPrompt.prompt;
      } else if (mongoose.connection && mongoose.connection.readyState === 1) {
        const activeRules = await AITrainingRule.find({ isActive: true }).sort({ createdAt: -1 }).limit(25).maxTimeMS(1000);
        if (activeRules.length > 0) {
          const rulesList = activeRules.map((r, i) => {
            let text = `${i + 1}. ${r.rule}`;
            if (r.exampleInput) text += ` (User example: "${r.exampleInput}")`;
            if (r.exampleOutput) text += ` (Expected Output: ${r.exampleOutput})`;
            return text;
          }).join('\n');
          dynamicRulesPrompt = `\n\n### ADMIN CUSTOM TRAINING RULES (MANDATORY TO FOLLOW):\n${rulesList}\n`;
        }
        cachedRulesPrompt = { prompt: dynamicRulesPrompt, expiresAt: Date.now() + 10 * 60 * 1000 };
      }
    } catch (dbErr) {
      console.warn("Could not load dynamic AI training rules:", dbErr);
    }

    // Live real-time Bangladesh clock & date
    const now = new Date();
    const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"
    const dhakaTime24 = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit', minute: '2-digit' }); // "HH:mm"
    const dhakaTime12 = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour12: true, hour: 'numeric', minute: '2-digit' }); // "7:45 PM"
    const dhakaDayName = now.toLocaleDateString('bn-BD', { timeZone: 'Asia/Dhaka', weekday: 'long' });

    const liveClockPrompt = `
### LIVE BANGLADESH CLOCK (Asia/Dhaka, GMT+6):
- CURRENT DATE: ${dhakaDateStr} (${dhakaDayName})
- CURRENT TIME: ${dhakaTime12} (24-hour format: ${dhakaTime24})

### CRITICAL RULES FOR RELATIVE TIME & REMINDERS:
1. When user requests a reminder after a relative duration (e.g. "২০ মিনিট পর", "20 minute por", "in 20 minutes", "১০ মিনিট পর", "আধা ঘণ্টা পর", "1 ghonta por", "current time theke 20 minutes por"):
   - ALWAYS calculate the target time by ADDING the specified duration to CURRENT TIME (${dhakaTime24}).
   - Example: If CURRENT TIME is 19:37 and user says "20 minutes por", Target Time is 19:57! Target Date is ${dhakaDateStr}.
   - If adding the minutes crosses 23:59 (midnight), set Target Date to tomorrow and wrap the time (e.g. 23:50 + 20 min = 00:10 next day).
   - NEVER use a default or arbitrary time like 12:00 or 12:20!
2. EXACT TASK TITLE EXTRACTION:
   - Extract the EXACT task/action the user stated in their message as the "title".
   - Example: "20 minutes por akta reminder diow bazar jete hobe" -> title: "বাজার যেতে হবে" (or "বাজার যাওয়া").
   - Example: "১০ মিনিট পর ওষুধ খাওয়ার রিমাইন্ডার দাও" -> title: "ওষুধ খাওয়া" (or "ওষুধ খেতে হবে").
   - Example: "আধা ঘণ্টা পর পড়তে বসব মনে করিয়ে দিও" -> title: "পড়তে বসা".
3. WEEKDAY TO DATE CALCULATION:
   - When user specifies a day of the week (e.g. "রবিবার", "আগামী রবিবার", "robi bar", "agami sombar", "next friday", "রবিবারে"):
     * Calculate the EXACT date for that upcoming weekday from CURRENT DATE (${dhakaDateStr}).
     * Example: If CURRENT DATE is Thursday, then "আগামী রবিবার" (Sunday) is upcoming Sunday!
     * NEVER set today's date if a future weekday was requested!
4. Date format must be strictly YYYY-MM-DD and time must be 24-hour HH:mm.
5. "BEFORE MEAL / আগে" IS NOT RELATIVE TIME:
   - Phrases like "খাবারের ৩০ মিনিট আগে" / "khawar 30 minute age" / "30 minutes before eating" are instructions for the reminder title — NEVER add 30 minutes to CURRENT TIME (${dhakaTime24})!
   - Always use the explicit clock time(s) the user gave (e.g. "sokal 10 tay r rat 11 tay" -> two reminders: "10:00" and "23:00").
6. TIME CORRECTIONS (CRITICAL):
   - When the user corrects a wrong time (e.g. "Bhai 7:06 e na sokal 10 AM r rat 11 ta PM e" or "না ৭:০৬ না, সকাল ১০টায়"), NEVER output the rejected time ("19:06" / "07:06"). Use ONLY the newly requested correct time(s)!
7. ONE-TIME vs DAILY RECURRENCE (CRITICAL):
   - ALWAYS set "repeat": "Once" by default for ALL reminders (including medicine & wake-up alarms)!
   - "napa khete mone korai diow kal" -> "repeat": "Once" (tomorrow ONLY, NEVER Daily).
   - "kal sokal a gum theke tule diow" -> "repeat": "Once" (tomorrow morning ONLY, NEVER Daily).
   - Set "repeat": "Daily" ONLY when the user explicitly requests daily/everyday repetition ("প্রতিদিন", "রোজ", "দৈনিক", "daily", "everyday", "protidin", "roj").
`;

    const honorificPrompt = userHonorific
      ? `\n### USER PERSONAL SALUTATION (MANDATORY):\nThe user has chosen to be addressed as "${userHonorific}". Always respectfully and naturally address the user as "${userHonorific}" in your Bengali responses (e.g. "জি ${userHonorific}", "ঠিক আছে ${userHonorific}", "${userHonorific}, আপনার রিমাইন্ডার সেট করা হয়েছে")!\n`
      : '';

    const fullSystemInstruction = `${SYSTEM_INSTRUCTION}\n${liveClockPrompt}\n${dynamicRulesPrompt}\n${honorificPrompt}`;

    // Candidate models: Verified active live Gemini 3.5 / 3 models
    const baseCandidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3-flash-preview'
    ];
    const candidateModels = [
      activeFastModel,
      ...baseCandidateModels.filter((m) => m !== activeFastModel)
    ];
    let parsedResponse: any = null;

    if (!chatHistories.has(whatsappNumber)) {
      chatHistories.set(whatsappNumber, []);
    }
    const history = chatHistories.get(whatsappNumber)!;

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({ 
          model: modelName,
          systemInstruction: fullSystemInstruction,
          generationConfig: {
            maxOutputTokens: 2048,
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        });
        const trimmedHistory = history.length > 4 ? history.slice(-4) : history;
        const chat = model.startChat({ history: trimmedHistory });
        const timeoutPromise = new Promise((_, reject) => 
          setTimeout(() => reject(new Error(`Timeout waiting for ${modelName}`)), 15000)
        );
        const result: any = await Promise.race([
          chat.sendMessage(userMessage),
          timeoutPromise
        ]);
        const responseText = result.response.text().trim();
        const cleanJson = responseText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        parsedResponse = JSON.parse(jsonMatch ? jsonMatch[0] : cleanJson);
        console.log(`[Gemini] analyzeMessage succeeded (${modelName}) -> action: ${parsedResponse?.action}`);

        history.push({ role: 'user', parts: [{ text: userMessage }] });
        history.push({ role: 'model', parts: [{ text: cleanJson }] });
        if (history.length > 6) {
          chatHistories.set(whatsappNumber, history.slice(-6));
        }
        activeFastModel = modelName; // Save successful fast model for future requests
        break; // Successfully got response
      } catch (modelErr: any) {
        console.warn(`Gemini Model ${modelName} failed:`, modelErr.message || modelErr);
      }
    }

    if (parsedResponse) {
      return parsedResponse;
    }
    throw new Error("All Gemini models failed, falling back to rule-based parser");
  } catch (error) {
    console.error("AI Analysis Error (Using Fallback Parser):", error);

    // Rule-based Fallback Parser if Gemini API fails
    const text = userMessage.trim();
    const lower = text.toLowerCase();
    const bnToEn: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
    const enText = text.replace(/[০-৯]/g, (m) => bnToEn[m] || m);

    // 1. Greetings & Casual Conversational Questions
    const isNameQuestion = /(?:তোমার|তুমার|আপনার|apnar|tumar|tomar)\s*(?:নাম|name)\s*(?:কি|কী|ki)|(?:who\s*are\s*you|ke\s*tumi|কে\s*তুমি|তুমি\s*কে|কে\s*আপনি)/i.test(text);
    const isHowAreYou = /(?:কেমন\s*আছো|কেমন\s*আছেন|kemon\s*acho|kemon\s*asen|kemon\s*achen|how\s*are\s*you)/i.test(text);
    const isWhatCanYouDo = /(?:কি\s*করতে\s*পারো|কী\s*করতে\s*পারো|ki\s*korte\s*paro|what\s*can\s*you\s*do|তুমি\s*কি\s*করো|help|সাহায্য)/i.test(text);
    const isGreeting = /^(?:hi|hello|hlw|hey|heyy|সালাম|হ্যালো|হাই|assalamu\s*alaikum|as[\-\s]*salamu\s*alaikum|slaam|salam|assalam)\b/i.test(text);

    if (isNameQuestion) {
      return {
        action: 'general_reply',
        replyText: 'আসসালামু আলাইকুম! আমার নাম স্মৃতি লাইফ (Smriti Life), আপনার পার্সোনাল এআই অ্যাসিস্ট্যান্ট। 😊 আমি আপনাকে কীভাবে সাহায্য করতে পারি বলুন?'
      };
    }

    if (isHowAreYou) {
      return {
        action: 'general_reply',
        replyText: 'আলহামদুলিল্লাহ, আমি বেশ ভালো আছি! আশা করি আপনিও ভালো আছেন। 😊 আজ আপনাকে কীভাবে সাহায্য করতে পারি বলুন?'
      };
    }

    if (isWhatCanYouDo) {
      return {
        action: 'general_reply',
        replyText: 'আমি আপনার পার্সোনাল এআই অ্যাসিস্ট্যান্ট "স্মৃতি লাইফ" (Smriti Life)। 😊\n\nআমি যা যা করতে পারি:\n• যেকোনো কাজের রিমাইন্ডার মনে করিয়ে দেওয়া\n• নির্ধারিত সময়ে কাউকে স্বয়ংক্রিয় মেসেজ পাঠানো\n• প্রিয়জনকে আকর্ষণীয় অ্যানিমেটেড উইশ কার্ড পাঠিয়ে দেওয়া\n\nআপনি কী করতে চান বলুন?'
      };
    }

    if (isGreeting) {
      return {
        action: 'general_reply',
        replyText: 'আসসালামু আলাইকুম! আমি স্মৃতি লাইফ (Smriti Life), আপনার পার্সোনাল এআই অ্যাসিস্ট্যান্ট। 😊 আমি কীভাবে আপনাকে সাহায্য করতে পারি বলুন?'
      };
    }

    // 2. Delete All Reminders Detection (Bengali, Banglish & English)
    // CRITICAL: MUST explicitly include the word reminder/রিমাইন্ডার to prevent wiping reminders on generic delete phrases
    const isDeleteAllReminders =
      /(?:সব|সকল|all|sob|shob)(?:\s*(?:গুলা|গুলো|gula|gulo))?\s+(?:রিমাইন্ডার|reminder)\s*.*(?:ডিলিট|মুছে|ক্লিয়ার|বাতিল|বন্ধ|অফ|delete|clear|remove|bondo|bondho|off|stop|cancel)/i.test(text) ||
      /(?:ডিলিট|মুছে|বাতিল|বন্ধ|অফ|delete|clear|remove|bondo|bondho|off|stop|cancel)\s*(?:সব|সকল|all|sob|shob)(?:\s*(?:গুলা|গুলো|gula|gulo))?\s+(?:রিমাইন্ডার|reminder)/i.test(text);

    if (isDeleteAllReminders) {
      return {
        action: 'delete_all_reminders'
      };
    }

    // 3. List Reminders Detection (Bengali, Banglish & English) - Only if NOT a delete/cancel command
    const hasDeleteWord = /(?:ডিলিট|মুছে|delete|remove|ক্লিয়ার|clear|বাতিল|ক্যান্সেল|cancel|বন্ধ|অফ|bondo|bondho|off|stop)/i.test(text);
    const isListReminders = !hasDeleteWord && (
      /(?:সব\s*রিমাইন্ডার|রিমাইন্ডার\s*(?:লিস্ট|গুলো|গুলা|কয়টা|কতগুলো|কয়টা|দেখা|দেখাও|দেখতে)|list\s*reminder|show\s*(?:my\s*)?reminders?|my\s*reminders|reminder\s*list)/i.test(text) ||
      /(?:কি\s*কি\s*রিমাইন্ডার|কোন\s*কোন\s*রিমাইন্ডার|কি\s*রিমাইন্ডার|কিসের\s*রিমাইন্ডার)/i.test(text) ||
      /(?:আজ\s*কি\s*রিমাইন্ডার|আজকের\s*রিমাইন্ডার|aj\s*ki\s*reminder|ajker\s*reminder|today(?:'s)?\s*reminder)/i.test(text) ||
      /(?:পেন্ডিং|pending).*(?:রিমাইন্ডার|reminder|লিস্ট|list|আছে|ase|ache)/i.test(text) ||
      /(?:কি\s*পেন্ডিং|কী\s*পেন্ডিং|ki\s*pending|what(?:'s)?\s*pending)/i.test(text) ||
      /(?:koto\s*gula|koita|koyta|koto|how\s*many|sob|shob|list|dekhao|dekhaw|ache|ase)\b.*reminder/i.test(text) ||
      /reminder.*\b(?:koto\s*gula|koita|koyta|koto|how\s*many|ache|ase|dekhao|dekhaw|list)/i.test(text)
    );

    if (isListReminders) {
      const isToday = /(?:আজ|আজকের|aj|ajker|today)/i.test(text);
      return {
        action: 'list_reminders',
        data: {
          filter: isToday ? 'today' : 'all'
        }
      };
    }

    // 4.5 To-Do List / Shopping Checklist Detection (Fallback)
    const isTodoListIntent =
      /(?:টু[\-\s]*ডু|todo|to[\-\s]*do|লিস্ট|চেকলিস্ট|checklist|ফর্দ|বাজারের\s*লিস্ট|কাজের\s*লিস্ট)/i.test(text) ||
      /(?:লিস্টে|ফর্দে|লিস্ট\s*করো|যোগ\s*করো|add\s*to\s*list)/i.test(text);

    if (isTodoListIntent) {
      const isAdd = /(?:যোগ\s*করো|এড\s*করো|add|রাখো|ঢুকাও|লিখো)/i.test(text);
      const isView = /(?:দেখাও|লিস্ট\s*কি|কয়টা\s*আছে|বাকি|show|view|status|কি\s*কি)/i.test(text) && !text.includes(':') && !text.includes('করো');

      let listTitle = 'আজকের টু-ডু';
      const beforeColon = text.includes(':') ? text.split(':')[0] : text;
      if (/বাজার|shopping/i.test(beforeColon)) {
        listTitle = 'বাজারের লিস্ট';
      } else if (/কাজের|অফিস|work/i.test(beforeColon)) {
        listTitle = 'কাজের লিস্ট';
      } else if (/টু[\-\s]*ডু|todo/i.test(beforeColon)) {
        listTitle = 'আজকের টু-ডু';
      }

      // Extract items separated by comma, 'আর', 'এবং', 'and', newline or colon
      let itemString = '';
      if (text.includes(':') || text.includes('：')) {
        itemString = text.split(/[:：]/)[1] || '';
      } else {
        itemString = text
          .replace(/^(?:বাজারের\s*(?:লিস্টে|ফর্দে)?|আজকের\s*টু[\-\s]*ডু\s*(?:লিস্টে)?|কাজের\s*লিস্টে|টু[\-\s]*ডু\s*লিস্টে|লিস্টে|ফর্দে)\s*/gi, '')
          .replace(/\s*(?:যোগ\s*করো|এড\s*করো|এড\s*কর|যোগ\s*কর|যোগ|এড|add|রাখো|তুলে\s*রাখো|লিখো|লিস্ট\s*করো|লিস্ট\s*কর)\s*$/gi, '')
          .trim();
      }

      let parsedItems: string[] = [];
      if (itemString) {
        // Split by comma, Arabic comma, newline, or 'আর' / 'এবং' / 'ও' / 'and' with optional surrounding spaces
        parsedItems = itemString
          .split(/[,،\n]|\s+(?:আর|এবং|ও|and)\s+|\s*,\s*/i)
          .map(s => s.trim().replace(/\s*(?:যোগ\s*করো|যোগ\s*কর|এড\s*করো|এড\s*কর|যোগ|এড|add)\s*$/gi, '').replace(/[।\.!?]/g, '').trim())
          .filter(s => s.length > 0 && !/^(?:যোগ|এড|করো|কর|add|please|তুলে|রাখো)$/i.test(s));
      }

      if (parsedItems.length > 0) {
        return {
          action: 'manage_todolist',
          data: {
            type: isAdd ? 'add_items' : 'create',
            title: listTitle,
            items: parsedItems
          }
        };
      } else if (isView || text.includes('লিস্ট')) {
        return {
          action: 'manage_todolist',
          data: {
            type: 'view',
            title: listTitle
          }
        };
      }
    }

    // 4.6 Personal Info / Notes Storage & Retrieval Detection (Fallback)
    // A. Delete Note / Info Intent
    const isDeleteNote =
      /(?:ডিলিট|মুছে|delete|remove)\s*.*(?:নোট|ঠিকানা|অ্যাড্রেস|এড্রেস|address|তথ্য|পাসওয়ার্ড|password)/i.test(text) ||
      /(?:নোট|ঠিকানা|অ্যাড্রেস|এড্রেস|address|তথ্য|পাসওয়ার্ড|password)\s*.*(?:ডিলিট|মুছে|delete|remove)/i.test(text);

    if (isDeleteNote) {
      const cleanQuery = text
        .replace(/(?:আমার|amr|amar|সব|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে|নোট|note)/gi, '')
        .trim();
      return {
        action: 'delete_note',
        data: {
          searchQuery: cleanQuery || 'নোট'
        }
      };
    }

    // B. Get Note / Info Retrieval Intent (e.g. "বাসার ঠিকানা দাও", "অফিস এড্রেস কি", "amar basa koi", "Raiyan er jonmo din kobe?")
    const isGetNoteIntent =
      /(?:সব\s*নোট|সকল\s*নোট|আমার\s*নোট|নোট\s*লিস্ট|নোটগুলো|নোটগুলা|show\s*notes|my\s*notes)/i.test(text) ||
      /(?:বাসার?|অফিসের?|বাড়ির?|ঘরের|ব্যক্তিগত|আমার|amr|amar)?\s*(?:ঠিকানা|অ্যাড্রেস|এড্রেস|address|লোকেশন|location|রক্তের\s*গ্রুপ|ব্লাড\s*গ্রুপ|blood\s*group|পাসওয়ার্ড|password|এনআইডি|nid|টিন|tin|ওয়াইফাই|wifi)\s*(?:টা|টি|ta|ti)?\s*(?:দাও|বলো|বলোতো|কি|কী|কত|কতো|দেখাও|খুঁজে\s*দাও|মনে\s*আছে|daw|dao|bolo|ki|koto|koi|kothay|kothai)/i.test(text) ||
      /\b(?:amr|amar|my)?\s*(?:basa|basar|basha|bashar|bari|barir|office|officer)\s*(?:address|thikana)?\s*(?:ta\s*)?(?:koi|kothay|kothai|daw|dao|ki|bolo|koto)\b/i.test(text) ||
      /(?:আমার|amr|amar)?\s*(?:বাসা|বাড়ি|অফিস|basa|basha|bari|office)\s*(?:কই|কোথায়|কোথাই|koi|kothay|kothai)/i.test(text) ||
      /(?:jonmodin|jonmo\s*din|birthday|জন্মদিন|biyebarsiki|anniversary|meeting|মিটিং|পরীক্ষা|porikkha|submit|সাবমিট|ওষুধ|ঔষধ|osudh)\s*(?:টা|টি|ta|ti)?\s*(?:কবে|কখন|কয়টায়|তারিখ|kobe|kokhon|koytay|tarikh|date)/i.test(text) ||
      /(?:কবে|কখন|কয়টায়|kobe|kokhon|koytay)\s*(?:হবে|hobe|khete\s*hobe|ashe|আসবে|\?)/i.test(text);

    if (isGetNoteIntent) {
      if (/(?:সব\s*নোট|সকল\s*নোট|আমার\s*নোট|নোট\s*লিস্ট|নোটগুলো|নোটগুলা|show\s*notes|my\s*notes)/i.test(text)) {
        return {
          action: 'get_note',
          data: { searchQuery: 'সব' }
        };
      }

      let queryTopic = 'বাসার ঠিকানা';
      if (/অফিস|office|work|কর্মস্থল/i.test(text)) queryTopic = 'অফিসের ঠিকানা';
      else if (/বাসা|বাড়ি|bari|basa|home/i.test(text)) queryTopic = 'বাসার ঠিকানা';
      else if (/রক্ত|blood/i.test(text)) queryTopic = 'রক্তের গ্রুপ';
      else if (/ওয়াইফাই|wifi/i.test(text)) queryTopic = 'ওয়াইফাই পাসওয়ার্ড';
      else if (/এনআইডি|nid/i.test(text)) queryTopic = 'এনআইডি নম্বর';
      else if (/পাসওয়ার্ড|password/i.test(text)) queryTopic = 'পাসওয়ার্ড';
      else if (/টিন|tin/i.test(text)) queryTopic = 'TIN';
      else {
        queryTopic = text
          .replace(/(?:\b(?:আমার|amr|amar|ta|ti|দাও|বলো|বলোতো|কি|কী|কত|কতো|দেখাও|খুঁজে\s*দাও|মনে\s*আছে|daw|dao|bolo|ki|koto|koi|kothay|kothai|kobe|kokhon|koytay|ache|ase|certificate)\b|টা|টি|দাও|বলো|বলোতো|কি|কী|কত|কতো|দেখাও|খুঁজে\s*দাও|মনে\s*আছে|কবে|কখন|কয়টায়|তারিখ|কই|কোথায়|কোথাই|\?)/gi, '')
          .trim();
      }

      return {
        action: 'get_note',
        data: { searchQuery: queryTopic || text }
      };
    }

    // C. Save Note / Info Storage Intent (e.g. "বাসার ঠিকানা: বাড়ি ১২...", "note kore rakho...", "নোট করে রাখো...")
    const hasNoteKeyword =
      /(?:নোট\s*(?:করে\s*রাখো|করো|রাখো|কর|তুলে\s*রাখো|লিখো)|লিখে\s*রাখো|মনে\s*(?:রেখো|রাখো|রাখ)|সেভ\s*(?:করে\s*রাখো|করো|রাখো|কর)|note\s*(?:kore\s*rakho|kore\s*rakh|koro|rakh|rakho|likhe\s*rakho|save\s*koro)|save\s*note|note\s*down|take\s*a\s*note|\bnote\s*[:：])/i.test(text);

    const hasExplicitReminderTrigger =
      /(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|মনে\s*করিয়ে|mone\s*koriye|deke\s*dio|ডেকে\s*দিও|তুলে\s*দিও|tule\s*dio)/i.test(text);

    const isInfoPattern =
      /(?:আমার\s*)?(বাসার|অফিসের|বাড়ির|ঘরের|ব্যক্তিগত)?\s*(ঠিকানা|অ্যাড্রেস|এড্রেস|address|লোকেশন|location|রক্তের\s*গ্রুপ|ব্লাড\s*গ্রুপ|blood\s*group|পাসওয়ার্ড|password|এনআইডি|nid|টিন|tin|ওয়াইফাই|wifi)\s*(?:হলো|হচ্ছে|\bis\b|সেভ\s*করো|মনে\s*রেখো|মনে\s*রাখো|[:：=])\s*(.+)/i.test(text);

    if ((hasNoteKeyword && !hasExplicitReminderTrigger) || isInfoPattern) {
      let title = 'ব্যক্তিগত নোট';
      let content = '';
      let category = 'Personal';

      if (hasNoteKeyword) {
        // Strip the note trigger phrase
        const payload = text
          .replace(/(?:আমার\s*)?(?:একটি|একটা|akta|ekta)?\s*(?:নোট\s*(?:করে\s*রাখো|করো|রাখো|কর|তুলে\s*রাখো|লিখো)|লিখে\s*রাখো|মনে\s*(?:রেখো|রাখো|রাখ)|সেভ\s*(?:করে\s*রাখো|করো|রাখো|কর)|note\s*(?:kore\s*rakho|kore\s*rakh|koro|rakh|rakho|likhe\s*rakho|save\s*koro)|save\s*note|note\s*down|take\s*a\s*note|\bnote)\s*[:：\-]?\s*(?:যে\s*|j\s*)?/gi, '')
          .trim();

        if (payload.includes(':') || payload.includes('：')) {
          const parts = payload.split(/[:：]/);
          title = parts[0].trim();
          content = parts.slice(1).join(':').trim();
        } else {
          // Extract a concise title (first 3-4 words, max 30 chars) and full text as content
          const words = payload.split(/\s+/);
          let shortTitle = '';
          for (const w of words) {
            if ((shortTitle + ' ' + w).trim().length > 25) break;
            shortTitle = (shortTitle + ' ' + w).trim();
          }
          title = shortTitle || 'নোট';
          content = payload;
        }
      } else if (isInfoPattern) {
        const match = text.match(/(?:আমার\s*)?(বাসার|অফিসের|বাড়ির|ঘরের|ব্যক্তিগত)?\s*(ঠিকানা|অ্যাড্রেস|এড্রেস|address|লোকেশন|location|রক্তের\s*গ্রুপ|ব্লাড\s*গ্রুপ|blood\s*group|পাসওয়ার্ড|password|এনআইডি|nid|টিন|tin|ওয়াইফাই|wifi)\s*(?:হলো|হচ্ছে|\bis\b|সেভ\s*করো|মনে\s*রেখো|মনে\s*রাখো|[:：=])\s*(.+)/i);
        if (match) {
          const prefix = match[1] || '';
          const keyword = match[2] || '';
          title = `${prefix ? prefix + ' ' : ''}${keyword}`.trim();
          content = (match[3] || '').trim();
          if (/ঠিকানা|address|বাসা|অফিস/i.test(title)) category = 'Address';
          else if (/রক্ত|blood/i.test(title)) category = 'Health';
        }
      }

      if (title && content) {
        // Normalize title in Bengali
        if (/বাসা|বাড়ি|bari|basha|home/i.test(title) && /ঠিকানা|address/i.test(title)) title = 'বাসার ঠিকানা';
        else if (/অফিস|office/i.test(title) && /ঠিকানা|address/i.test(title)) title = 'অফিসের ঠিকানা';
        else if (/রক্ত|blood/i.test(title)) title = 'রক্তের গ্রুপ';
        else if (/ওয়াইফাই|wifi/i.test(title)) title = 'ওয়াইফাই পাসওয়ার্ড';
        else if (/এনআইডি|nid/i.test(title)) title = 'এনআইডি নম্বর';

        return {
          action: 'save_note',
          data: {
            title,
            content,
            category
          }
        };
      }
    }

    // 4.7 Contact Storage & Retrieval Detection (Fallback)
    // A. Save Contact: e.g. "রনির ফোন নম্বর সেভ করো: 01712345678", "আম্মুর নাম্বার সেভ করো 018...", "Bou ar mnbr save koro"
    const hasPhoneInText = enText.match(/(?:\+?8801\d{9}|01\d{9})/);
    const isSaveContactIntent =
      hasPhoneInText &&
      /(?:নাম্বার|নম্বর|number|nmbr|numbr|mnbr|nbr|no|phone|phn|ফোন|contact|কন্ট্যাক্ট)\s*.*(?:সেভ|রাখো|রেখো|তুল|তুলে|add|save)/i.test(text) ||
      /^(?:save\s*contact|কন্ট্যাক্ট\s*সেভ)\s*[:：\-]?\s*(.+)/i.test(text);

    if (isSaveContactIntent && hasPhoneInText) {
      const phone = hasPhoneInText[0];
      const textNoPhone = enText.replace(phone, ' ').trim();
      const cleaned = cleanPersonName(textNoPhone);

      return {
        action: 'save_contact',
        data: {
          name: cleaned.name,
          phone: phone,
          relationship: cleaned.relationship || 'Friend'
        }
      };
    }

    // B. Get Contact: e.g. "রনির নাম্বার কত?", "রনির ফোন নম্বরটা দাও", "সব কন্ট্যাক্ট দেখাও"
    const isGetContactIntent =
      /(?:সব\s*কন্ট্যাক্ট|আমার\s*কন্ট্যাক্ট|কন্ট্যাক্ট\s*লিস্ট|contact\s*list|show\s*contacts)/i.test(text) ||
      /(?:নাম্বার|নম্বর|number|nmbr|numbr|mnbr|nbr|phone|phn|ফোন|মোবাইল|mobile)\s*(?:টা|টি|ta|ti)?\s*(?:দাও|বলো|কি|কী|কত|কতো|daw|dao|ki|koto|bolo)/i.test(text);

    if (isGetContactIntent && !text.includes(':') && !hasPhoneInText) {
      if (/(?:সব|সকল|আমার)\s*কন্ট্যাক্ট|কন্ট্যাক্ট\s*লিস্ট|contact\s*list/i.test(text)) {
        return {
          action: 'get_contact',
          data: { searchQuery: 'সব' }
        };
      }

      const contactQuery = text
        .replace(/(?:এর|র|er|r)?\s*(?:ফোন\s*নম্বর|ফোন|নাম্বার|নম্বর|number|phone|মোবাইল|mobile)\s*(?:টা|টি|ta|ti)?\s*(?:দাও|বলো|বলোতো|কি|কী|কত|কতো|দেখাও|খুঁজে\s*দাও|daw|dao|bolo|ki|koto)/gi, '')
        .replace(/(?:আমার|amr|amar)/gi, '')
        .replace(/[^\w\s\u0980-\u09FF]/g, ' ')
        .trim();

      if (contactQuery && contactQuery.length >= 2 && !/^(?:বাসা|অফিস|ঠিকানা|address|wifi|রক্ত|পাসওয়ার্ড)$/i.test(contactQuery)) {
        return {
          action: 'get_contact',
          data: { searchQuery: contactQuery }
        };
      }
    }

    // 4. Modify / Reschedule / Edit Reminder Detection
    const hasModifyVerb = /(?:পরিবর্তন|আপডেট|এডিট|বদল|বদলাও|চেঞ্জ|change|edit|update|modify|reschedule|পিছিয়ে|এগিয়ে)/i.test(text);
    const hasIndexMention = /(\d+|[০-৯]+)\s*(?:number|nmbr|numbr|mnbr|nbr|no|নম্বর|নাম্বার|নং)\b/i.test(enText) ||
      /(?:protom|first|প্রথম|last|shesh|শেষ|লাস্ট)\s*(?:ta|ti|er\s*ta|এর\s*টা|টা|টি|tar|টার)/i.test(text);
    const hasExplicitReminderWord = text.includes('রিমাইন্ডার') || text.toLowerCase().includes('reminder');
    const hasTimeInText = /(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(?:টা|টায়|টায়|am|pm|AM|PM)/i.test(text) || /(?:minute|ghonta|hour|মিনিট|ঘণ্টা)/i.test(text);

    const isModifyIntent = (hasModifyVerb && (hasExplicitReminderWord || hasIndexMention || hasTimeInText)) ||
      (hasExplicitReminderWord && hasModifyVerb) ||
      (hasIndexMention && /(?:দাও|করো|দিন|কর|koro|dao|daw|diba|set)/i.test(text) && hasTimeInText) ||
      (hasExplicitReminderWord && hasTimeInText && /(?:নতুন|বদলে|date|somoy|সময়|time|বদল)/i.test(text));

    if (isModifyIntent) {
      // Check if user specified a list index
      let targetIndex: number | undefined = undefined;
      const indexMatch = enText.match(/(\d+)\s*(?:number|nmbr|numbr|mnbr|nbr|no|নম্বর|নাম্বার|নং)?\s*(?:ta|ti|টা|টি|tar|টার)?/i);
      if (indexMatch) {
        targetIndex = parseInt(indexMatch[1], 10);
      } else if (/(?:protom|first|প্রথম)(?:\s*(?:ta|ti|টা|টি|tar|টার))?/i.test(text)) {
        targetIndex = 1;
      } else if (/(?:last|shesh|শেষ|লাস্ট)(?:\s*(?:ta|ti|er\s*ta|এর\s*টা|টা|টি|tar|টার))?/i.test(text)) {
        targetIndex = -1;
      }

      let time: string | undefined = undefined;
      if (/(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(টা|টায়|টায়|am|pm|AM|PM)?/i.test(text)) {
        time = parseBengaliTime(text);
      }

      let date: string | undefined = undefined;
      const hasDateWord = /(?:কাল|আগামীকাল|পরশু|আজ|tarikh|তারিখ|রবিবার|সোমবার|মঙ্গলবার|বুধবার|বৃহস্পতিবার|শুক্রবার|শনিবার|sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i.test(text);
      if (hasDateWord) {
        const targetDate = parseRelativeDate(text, time);
        date = targetDate.toISOString().split('T')[0];
      }

      const query = text
        .replace(/(\d{1,2}(?::\d{2})?\s*(?:টা|টায়|টায়|am|pm|AM|PM)?|[০-৯]{1,2}(?::[০-৯]{2})?\s*(?:টা|টায়|টায়|am|pm|AM|PM)?)/gi, '')
        .replace(/(\d+|[০-৯]+)\s*(?:number|nmbr|numbr|mnbr|nbr|no|নম্বর|নাম্বার|নং)?\s*(?:ta|ti|টা|টি|tar|টার)?/gi, '')
        .replace(/(?:রিমাইন্ডার(?:ের)?|reminder|সময়|সময়|somoy|তারিখ|দিন|পরিবর্তন|আপডেট|এডিট|বদল|reschedule|update|modify|change|পিছিয়ে|এগিয়ে|করো|করে|দাও|দিন|দিতে|হবে|তে|এ|কাল|আগামীকাল|আজ|সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত)/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      return {
        action: 'modify_reminder',
        data: {
          index: targetIndex,
          searchQuery: targetIndex ? `${targetIndex}` : (query || 'জরুরি'),
          time,
          date
        }
      };
    }

    // 5. Cancel / Delete Specific Item Detection (Reminders, Documents, Contacts, Locations, Notes)
    const hasDeleteVerb = /(?:ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|বাদ|ফেলে)/i.test(text);

    if (hasDeleteVerb) {
      // Check if user specified a list index: e.g. "1 number ta", "১ নম্বরটা", "2 no", "প্রথমটা", "লাস্টেরটা"
      let targetIndex: number | undefined = undefined;
      const indexMatch = enText.match(/(\d+)\s*(?:number|nmbr|numbr|mnbr|nbr|no|নম্বর|নাম্বার|নং)?\s*(?:ta|ti|টা|টি)?/i);
      if (indexMatch) {
        targetIndex = parseInt(indexMatch[1], 10);
      } else if (/(?:protom|first|প্রথম)(?:\s*(?:ta|ti|টা|টি))?/i.test(text)) {
        targetIndex = 1;
      } else if (/(?:last|shesh|শেষ|লাস্ট)(?:\s*(?:ta|ti|er\s*ta|এর\s*টা|টা|টি))?/i.test(text)) {
        targetIndex = -1;
      }

      // 5A: Document Vault deletion
      const isDocDelete = /(?:প্রেসক্রিপশন|প্রেস্ক্রিপশন|ডকুমেন্ট|ভল্ট|সার্টিফিকেট|রিপোর্ট|এনআইডি|nid|বিল|রশিদ|ছবি|ফাইল|document|prescription|report|file)/i.test(text);
      if (isDocDelete) {
        const cleanDocQuery = text
          .replace(/(?:আমার|amr|amar|ডকুমেন্ট|document|প্রেসক্রিপশন|prescription|রিপোর্ট|report|ফাইল|file|ভল্ট|vault|সার্টিফিকেট|certificate|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|del|remove|করে|দাও|করো|দিন|ফেলে|এর|র|টা|টি|kor|koro|kore|dao|daw|dis)/gi, '')
          .trim();
        return {
          action: 'delete_document',
          data: {
            index: targetIndex,
            searchQuery: cleanDocQuery || 'ডকুমেন্ট'
          }
        };
      }

      // 5B: Contact deletion
      const isContactDelete = /(?:কন্ট্যাক্ট|contact|নম্বর|নাম্বার|ফোন|phone|number)/i.test(text) && !/(?:রিমাইন্ডার|reminder)/i.test(text);
      if (isContactDelete) {
        const cleanContactName = text
          .replace(/(?:আমার|amr|amar|কন্ট্যাক্ট|contact|নম্বর|নাম্বার|ফোন|phone|number|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে|এর|র|টা|টি)/gi, '')
          .trim();
        return {
          action: 'delete_contact',
          data: {
            index: targetIndex,
            name: cleanContactName
          }
        };
      }

      // 5C: Location deletion
      const isLocDelete = /(?:লোকেশন|location|ম্যাপ|map|ঠিকানা|address)/i.test(text) && !/(?:রিমাইন্ডার|reminder)/i.test(text);
      if (isLocDelete) {
        const cleanLocQuery = text
          .replace(/(?:আমার|amr|amar|লোকেশন|location|ম্যাপ|map|ঠিকানা|address|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে|এর|র|টা|টি)/gi, '')
          .trim();
        return {
          action: 'delete_location',
          data: {
            searchQuery: cleanLocQuery
          }
        };
      }

      // 5D: Note deletion
      const isNoteDelete = /(?:নোট|note|পাসওয়ার্ড|password|তথ্য)/i.test(text);
      if (isNoteDelete) {
        const cleanNoteQuery = text
          .replace(/(?:আমার|amr|amar|নোট|note|পাসওয়ার্ড|password|তথ্য|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে|এর|র|টা|টি)/gi, '')
          .trim();
        return {
          action: 'delete_note',
          data: {
            index: targetIndex,
            searchQuery: cleanNoteQuery || 'নোট',
            deleteAll: /(?:সব|সকল|all)/i.test(text)
          }
        };
      }

      // 5E: To-Do list deletion
      const isTodoDelete = /(?:টু[\-\s]*ডু|todo|চেকলিস্ট|checklist|ফর্দ|বাজারের\s*লিস্ট)/i.test(text);
      if (isTodoDelete) {
        return {
          action: 'manage_todolist',
          data: {
            type: 'clear',
            title: text.includes('বাজার') ? 'বাজারের লিস্ট' : 'আজকের টু-ডু'
          }
        };
      }

      // 5F: Reminder deletion by index
      if (targetIndex !== undefined) {
        return {
          action: 'delete_reminder',
          data: {
            index: targetIndex,
            searchQuery: `${targetIndex}`
          }
        };
      }

      const query = text
        .replace(/(?:রিমাইন্ডার|reminder|টা|টি|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে)/gi, '')
        .trim();

      if (query.length >= 2 || text.includes('রিমাইন্ডার') || text.toLowerCase().includes('reminder')) {
        return {
          action: 'delete_reminder',
          data: {
            searchQuery: query || 'জরুরি'
          }
        };
      }
    }

    // 5. Wish Card Creation Detection (Birthday, Anniversary, Eid, etc.)
    const isWishIntent = text.includes('উইশ') || text.includes('wish') || text.includes('কার্ড') || text.includes('card') ||
      text.includes('জন্মদিন') || text.includes('birthday') || text.includes('বিবাহবার্ষিকী') || text.includes('বার্ষিকী') ||
      text.includes('anniversary') || text.includes('ঈদ') || text.includes('eid') || text.includes('অভিনন্দন') || text.includes('congrat');

    if (isWishIntent) {
      const phoneMatch = enText.match(/(?:\+?8801\d{9}|01\d{9})/);
      const recipientPhone = phoneMatch ? phoneMatch[0] : undefined;
      // Strip phone number digits so they don't get matched as hour/minute (e.g. +88...)
      const textWithoutPhone = recipientPhone ? enText.replace(recipientPhone, '') : enText;

      let occasion = 'general';
      let occasionBangla = 'শুভেচ্ছা';
      if (text.includes('জন্মদিন') || text.toLowerCase().includes('birthday')) {
        occasion = 'birthday';
        occasionBangla = 'জন্মদিনের';
      } else if (text.includes('বিবাহ') || text.includes('বার্ষিকী') || text.toLowerCase().includes('anniversary')) {
        occasion = 'anniversary';
        occasionBangla = 'বিবাহবার্ষিকীর';
      } else if (text.includes('ঈদ') || text.toLowerCase().includes('eid')) {
        occasion = 'eid';
        occasionBangla = 'ঈদের';
      } else if (text.includes('নতুন বছর') || text.toLowerCase().includes('new year')) {
        occasion = 'newyear';
        occasionBangla = 'নববর্ষের';
      } else if (text.includes('অভিনন্দন') || text.toLowerCase().includes('congrat')) {
        occasion = 'congratulations';
        occasionBangla = 'অভিনন্দনের';
      }

      // Check recipient name intelligently
      const extractedName = extractWishRecipientName(textWithoutPhone);
      const recipientName = extractedName || undefined;
      const needsRecipientName = !extractedName;

      // Time & Date
      let time = parseBengaliTime(textWithoutPhone);

      const targetDate = parseRelativeDate(text, time);
      const dateStr = targetDate.toISOString().split('T')[0];

      const hasRelativeTime = /\b(?:kal|kaal|kalke|agamikal|aj|ajke|tomorrow|today)\b/i.test(text) || text.includes('কাল') || text.includes('আজ');
      const sendNow = text.includes('এখন') || text.includes('এখনই') || (!hasRelativeTime && !textWithoutPhone.match(/(\d{1,2}|[০-৯]{1,2})\s*(টা|টায়|টায়|am|pm)/i));

      const displayName = recipientName || 'প্রিয়জন';
      const defaultWishMessage = occasion === 'birthday'
        ? `শুভ জন্মদিন ${displayName}! আপনার জীবনের প্রতিটি দিন অনেক আনন্দ, সুস্বাস্থ্য এবং সাফল্যে ভরে উঠুক।`
        : occasion === 'anniversary'
        ? `শুভ বিবাহবার্ষিকী ${displayName}! আপনাদের দুজনের পথচলা আজীবন অটুট ও আনন্দময় থাকুক।`
        : occasion === 'eid'
        ? `ঈদ মোবারক ${displayName}! আপনার ও আপনার পরিবারের জন্য রইল পবিত্র ঈদের অফুরন্ত শুভেচ্ছা।`
        : `অনেক অনেক আন্তরিক শুভেচ্ছা ও শুভকামনা! আপনার জীবন সুন্দর ও সাফল্যমণ্ডিত হোক।`;

      const formattedDisplayTime = formatTime12Hour(time);

      return {
        action: 'create_wish',
        data: {
          occasion,
          recipientName,
          needsRecipientName,
          recipientPhone: recipientPhone || undefined,
          message: defaultWishMessage,
          date: dateStr,
          time,
          sendNow
        },
        replyText: sendNow
          ? `🎉 ${recipientPhone || ''} নম্বরে ${displayName}-র জন্য ${occasionBangla} উইশ কার্ড সফলভাবে পাঠিয়ে দেওয়া হচ্ছে!`
          : `🎉 ঠিক আছে! ${dateStr} সময় ${formattedDisplayTime}-এ ${recipientPhone || ''} নম্বরে ${displayName}-র জন্য ${occasionBangla} উইশ কার্ড স্বয়ংক্রিয়ভাবে পাঠিয়ে দেওয়া হবে।`
      };
    }

    // 2.9 Compound Multi-Task Detection in Fallback (e.g. Reminder + Send Message in one message)
    const compoundParts = text
      .split(/(?:[.।]\s+|\s+(?:r|ar|aar|ebong|and|আর|এবং|তারপর)\s+(?=[a-zA-Z\u0980-\u09FF]+\s*(?:-?কে|-?k|-?ke|-?re|-?রে)\s+(?:message|msg|massage|sms|text|মেসেজ|বার্তা)))/i)
      .map((p) => p.trim())
      .filter((p) => p.length >= 4);

    if (compoundParts.length >= 2) {
      const multiActions: any[] = [];
      for (const part of compoundParts.slice(0, 5)) {
        const partEn = part.replace(/[০-৯]/g, (m) => bnToEn[m] || m);
        const partDirect = parseDirectMessageCommand(part);
        if (partDirect.isDirectMessage && (partDirect.isBroadcastAll || partDirect.recipientNames.length > 0)) {
          const rNames = partDirect.isBroadcastAll ? ['সবাই'] : partDirect.recipientNames;
          const nowTime = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit', minute: '2-digit' });
          const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
          multiActions.push({
            action: 'create_reminder',
            data: {
              title: partDirect.isBroadcastAll ? 'সবাইকে মেসেজ পাঠানো' : `মেসেজ পাঠানো (${rNames.join(', ')})`,
              date: todayStr,
              time: nowTime,
              recipientName: rNames[0],
              recipientNames: rNames,
              broadcastAll: partDirect.isBroadcastAll,
              customMessage: partDirect.messageText,
              sendNow: true,
              category: 'General'
            },
            replyText: `✅ ${rNames.join(', ')}-কে বার্তাটি পাঠিয়ে দেওয়া হচ্ছে...`
          });
        } else if (
          /(?:রিমাইন্ডার|মনে|reminder|মিটিং|কাল|আজ|mone|korai|koriye|diow|diyo|dio|hobe|sonibar|robibar|sombar|mongolbar|budhbar|shukrobar|শনিবার|রবিবার|সোমবার|মঙ্গলবার|বুধবার|বৃহস্পতিবার|শুক্রবার)/i.test(part)
        ) {
          const pTime = parseBengaliTime(partEn);
          const pDateObj = parseRelativeDate(partEn, pTime);
          const pDateStr = pDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
          const cleanPartTitle = part
            .replace(/(?:agami|agamir|samne|samner|asonno|next|porer|পরের|সামনের|সামনে|আগামী|আসন্ন)?\s*(?:রবিবার|রবিবারে|রবি\s*বার|robibar|robi\s*bar|sunday|সোমবার|সোমবারে|সোম\s*বার|sombar|monday|মঙ্গলবার|মঙ্গলবারে|mongolbar|tuesday|বুধবার|বুধবারে|budhbar|wednesday|বৃহস্পতিবার|বৃহস্পতিবারে|brihospotibar|thursday|শুক্রবার|শুক্রবারে|shukrobar|sukrobar|friday|শনিবার|শনিবারে|shonibar|sonibar|saturday)/gi, ' ')
            .replace(/(?:কাল|আগামীকাল|আজ|সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|\b(?:kal|kaal|kalke|agamikal|aj|ajke|porshu|sokal|shokal|dupur|bikal|rat)\b|[০-৯0-9]{1,2}(?::[০-৯0-9]{2})?\s*(?:টা|টায়|টায়|tai|ta|am|pm|AM|PM)?)/gi, ' ')
            .replace(/(?:রিমাইন্ডার\s*(?:সেট\s*করো|দাও|রাখো)?|মনে\s*(?:করিয়ে|করাই|করে)?\s*(?:দিও|দাও|দিন|করো)?|reminder|\b(?:mone\s*(?:korai|koriye|kore)?\s*(?:diow|diyo|dio|diba|dao|koro)?|akta|ekta|diow|diyo|dio|diba|dao)\b)/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          multiActions.push({
            action: 'create_reminder',
            data: {
              title: cleanPartTitle.length >= 2 ? cleanPartTitle : part,
              date: pDateStr,
              time: pTime,
              category: 'General'
            },
            replyText: `⏰ "${cleanPartTitle || part}" রিমাইন্ডারটি (${pDateStr}, ${formatTime12Hour(pTime)}) সেট করা হয়েছে!`
          });
        }
      }

      if (multiActions.length >= 2) {
        return {
          action: 'multi_action',
          actions: multiActions
        };
      }
    }

    // 3. Reminder Creation or Scheduled Message Detection
    const directParse = parseDirectMessageCommand(text);
    const hasBanglishDate = /\b(?:kal|kaal|kalke|kaalke|agamikal|aj|ajke|porshu)\b/i.test(text);
    const hasRelativeDuration = matchRelativeDuration(text) !== null;
    const hasMessageKeyword = /\b(?:message|msg|massage|meseg|sms|text|মেসেজ|বার্তা)\b/i.test(text);
    const hasSendVerb = /\b(?:daw|dao|dio|diyo|diba|send|pathao|pathay|দাও|দিও|পাঠাও|পাঠিয়ে|bolo|bolba|bolbe|বলো|বলবে)\b/i.test(text);
    const hasRecipientSuffix = /(?:-?কে|-?k|-?ke|-?re|-?রে)\b/i.test(text);
    const hasReminderIntent = directParse.isDirectMessage ||
      (hasRecipientSuffix && hasSendVerb) ||
      text.includes('রিমাইন্ডার') || text.includes('মনে') || text.includes('reminder') || text.includes('মিটিং') ||
      text.includes('কাল') || text.includes('আজ') || hasBanglishDate || hasRelativeDuration ||
      hasMessageKeyword || (hasMessageKeyword && hasSendVerb) || /(?:01\d{9}|\+?8801\d{9})/.test(enText) ||
      /\b(?:mone|korai|koriye|diow|diyo|dio|diba|daw|dao|bazar|osud|kaje|hobe)\b/i.test(text);

    if (hasReminderIntent) {
      const phoneMatch = enText.match(/(?:\+?8801\d{9}|01\d{9})/);
      const recipientPhone = phoneMatch ? phoneMatch[0] : undefined;
      const textWithoutPhone = recipientPhone ? enText.replace(recipientPhone, '') : enText;

      let customMessage: string | undefined = undefined;
      let recipientNames: string[] = [];
      let isBroadcastAll = false;
      let title = '';

      if (directParse.isDirectMessage) {
        if (directParse.isBroadcastAll) {
          isBroadcastAll = true;
          recipientNames = ['সবাই'];
          title = 'সবাইকে মেসেজ পাঠানো';
        } else if (directParse.recipientNames.length > 0) {
          recipientNames = directParse.recipientNames;
          title = `মেসেজ পাঠানো (${recipientNames.join(', ')})`;
        }
        customMessage = directParse.messageText;
      } else if (recipientPhone) {
        title = `মেসেজ পাঠানো (${recipientPhone})`;
        customMessage = extractScheduledMessage(text, recipientPhone);
      } else {
        const recipientsResult = extractMessageRecipients(text);
        if (recipientsResult.isBroadcastAll) {
          isBroadcastAll = true;
          recipientNames = ['সবাই'];
          title = `সবাইকে মেসেজ পাঠানো`;
          customMessage = extractScheduledMessage(text);
        } else if (recipientsResult.names.length > 0) {
          recipientNames = recipientsResult.names;
          title = `মেসেজ পাঠানো (${recipientNames.join(', ')})`;
          customMessage = extractScheduledMessage(text);
        }
      }

      // Isolate the command/scheduling portion without the actual message payload
      // This prevents words like 'kal amra ghurte jabo' from mistakenly setting reminder date to tomorrow
      const schedulingText = customMessage ? textWithoutPhone.replace(customMessage, ' ') : textWithoutPhone;

      // Extract time from schedulingText only
      let time = parseBengaliTime(schedulingText);

      // Extract date using parseRelativeDate from schedulingText only
      const targetDate = parseRelativeDate(schedulingText, time);
      const dateStr = targetDate.toISOString().split('T')[0];

      if (!title) {
        title = text
          .replace(/(?:in\s+)?(?:[০-৯\d]+)\s*(?:minutes?|mins?|mnts?|mints?|m|মিনিট(?:ের)?|মি\.)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)?/gi, ' ')
          .replace(/(?:in\s+)?(?:[০-৯\d]+)\s*(?:ghont[ao]|ghant[ao]|hours?|hrs?|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)?/gi, ' ')
          .replace(/(?:adha|adho|আধা|অর্ধেক|der|দেড়|দেড়)\s*(?:ghont[ao]|ghant[ao]|hours?|hrs?|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\s*(?:por|pore|পরে|পর|বাদ|বাদে|later|after)?/gi, ' ')
          .replace(/\b(?:current\s*time\s*theke|akhon\s*theke|এখন\s*থেকে)\b/gi, ' ')
          .replace(/(?:agami|agamir|samne|samner|asonno|next|porer|পরের|সামনের|সামনে|আগামী|আসন্ন)?\s*(?:রবিবার|রবিবারে|রবি\s*বার|রবি|রবিতে|robibar|robi\s*bar|robibare|robi\s*bare|sunday|সোমবার|সোমবারে|সোম\s*বার|সোম|সোমে|sombar|som\s*bar|sombare|som\s*bare|monday|মঙ্গলবার|মঙ্গলবারে|মঙ্গল\s*বার|মঙ্গল|মঙ্গলে|mongolbar|mongol\s*bar|mongolbare|mongol\s*bare|tuesday|বুধবার|বুধবারে|বুধ\s*বার|বুধ|বুধে|budhbar|budh\s*bar|budhbare|budh\s*bare|wednesday|বৃহস্পতিবার|বৃহস্পতিবারে|বৃহস্পতি\s*বার|বৃহস্পতি|brihospotibar|brihospoti\s*bar|brihoshpotibar|thursday|শুক্রবার|শুক্রবারে|শুক্র\s*বার|শুক্র|জুম্মা|জুম্মাবার|জুমার\s*দিন|shukrobar|shukro\s*bar|sukrobar|shukrobare|jumma|jummabar|friday|শনিবার|শনিবারে|শনি\s*বার|শনি|শনিতে|shonibar|shoni\s*bar|sonibar|soni\s*bar|shonibare|saturday)/gi, ' ')
          .replace(/(কাল|আগামীকাল|আজ|সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|\b(?:kal|kaal|kalke|kaalke|agamikal|aj|ajke|porshu|sokal|shokal|dupur|bikal|rat)\b|[০-৯0-9]{1,2}(?::[০-৯0-9]{2})?\s*(?:টা|টায়|টায়|am|pm|AM|PM)?)/gi, ' ')
          .replace(/(রিমাইন্ডার\s*(?:সেট\s*করো|দাও|রাখো|সেভ\s*করো)?|মনে\s*(?:করিয়ে|করাই|করে)?\s*(?:দিও|দাও|দিন|করো)?|reminder|\b(?:mone\s*(?:korai|koriye|kore)?\s*(?:diow|diyo|dio|diba|dao|koro)?|akta|ekta|একটি|একটা|diow|diyo|dio|diba|dao)\b)/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      }

      if (!title || title.length < 2) title = 'জরুরি কাজ';

      // Check if user specifically scheduled for future time/date outside the message body
      const hasSpecificTimeMention = /(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(?:টা|টায়|টায়|am|pm|AM|PM)/i.test(schedulingText) ||
        /(?:minute|hour|ghonta|মিনিট|ঘণ্টা)/i.test(schedulingText) ||
        /\b(?:কাল|আগামীকাল|পরশু|kal|kaal|kalke|agamikal|porshu)\b/i.test(schedulingText);

      const isMessageAction = !!(recipientPhone || recipientNames.length > 0 || isBroadcastAll);
      const sendNow = !hasSpecificTimeMention && isMessageAction;
      const formattedDisplayTime = formatTime12Hour(time);

      return {
        action: 'create_reminder',
        data: {
          title,
          recipientPhone,
          recipientNames: recipientNames.length > 0 ? recipientNames : undefined,
          recipientName: recipientNames.length === 1 ? recipientNames[0] : undefined,
          broadcastAll: isBroadcastAll,
          customMessage,
          date: dateStr,
          time,
          sendNow
        },
        replyText: recipientPhone 
          ? (sendNow ? `ঠিক আছে! ${recipientPhone} নম্বরে এখনই আপনার বার্তাটি পাঠিয়ে দেওয়া হচ্ছে...` : `ঠিক আছে! সময় ${formattedDisplayTime}-এ ${recipientPhone} নম্বরে আপনার বার্তাটি পাঠিয়ে দেওয়া হবে।`)
          : `আপনার রিমাইন্ডার "${title}" সেট করা হয়েছে!`
      };
    }

    return {
      action: 'general_reply',
      replyText: 'দুঃখিত, আপনার বার্তাটি বুঝতে পারিনি। আপনি কি কোনো কাজের রিমাইন্ডার সেট করতে, হিসাব রাখতে, নাকি কোনো সংরক্ষিত তথ্য দেখতে চান? দয়া করে একটু স্পষ্ট করে বলুন। 😊'
    };
  }
};

export const transcribeAudioMessage = async (audioBuffer: Buffer, mimeType: string): Promise<string> => {
  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne();
        apiKey = settings?.geminiApiKey;
      } catch (dbErr) {}
    }

    if (!apiKey) {
      console.warn("transcribeAudioMessage: No Gemini API Key configured");
      return '';
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = [
      activeFastModel,
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3-flash-preview'
    ];

    let cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase();
    if (cleanMime === 'audio/opus') cleanMime = 'audio/ogg';

    const prompt = `You are an expert speech-to-text transcriber for Bengali, Banglish, and English audio recordings.
Listen carefully to this audio voice note.
Transcribe the speech verbatim in natural Bengali script (or English if the user spoke completely in English).
Rules:
1. Return ONLY the transcribed text.
2. Do NOT add greetings, intro phrases, conversational replies, or explanations.
3. Do NOT wrap in quotes or markdown.
4. If there is no speech or only background noise, return an empty string.`;

    const audioPart = {
      inlineData: {
        data: audioBuffer.toString('base64'),
        mimeType: cleanMime
      }
    };

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 500
          }
        });

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout transcribing audio with ${modelName}`)), 15000)
        );

        const result: any = await Promise.race([
          model.generateContent([prompt, audioPart]),
          timeoutPromise
        ]);

        let text = result.response.text().trim();
        text = text.replace(/^["'“”‘`]+|["'“”‘`]+$/g, '').trim();
        if (text && !text.toLowerCase().includes('cannot transcribe') && !text.toLowerCase().includes('sorry')) {
          activeFastModel = modelName;
          return text;
        }
      } catch (err: any) {
        console.warn(`transcribeAudioMessage with ${modelName} failed:`, err.message || err);
      }
    }
  } catch (error) {
    console.error("AI transcribeAudioMessage Error:", error);
  }
  return '';
};

export const analyzeAudioMessage = async (whatsappNumber: string, audioBuffer: Buffer, mimeType: string, userHonorific?: string) => {
  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne();
        apiKey = settings?.geminiApiKey;
      } catch (dbErr) {}
    }

    if (!apiKey) {
      return {
        action: 'general_reply',
        replyText: 'দুঃখিত, এআই সার্ভিস কনফিগার করা নেই।'
      };
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = [
      activeFastModel,
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3-flash-preview'
    ];

    let cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim().toLowerCase();
    if (cleanMime === 'audio/opus') cleanMime = 'audio/ogg';
    const dhakaDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

    const prompt = `Please listen to this voice message carefully (spoken in Bengali or English).
Analyze what task, reminder, action (create_reminder, list_reminders, modify_reminder, delete_all_reminders, delete_reminder, cancel_reminder, delete_document, delete_contact, delete_location, create_wish, save_note, get_note, delete_note, save_location, get_location, save_contact, get_contact, manage_todolist, add_sos_contact, list_sos_contacts, delete_sos_contact, trigger_sos, resolve_sos, general_reply) the user wants to perform, and return EXACTLY the JSON action format specified in system instructions.
Today's date in Bangladesh is ${dhakaDate}. If the user says 'কাল' or 'tomorrow', set tomorrow's date.
Remember to return ONLY the raw JSON object.`;

    const audioPart = {
      inlineData: {
        data: audioBuffer.toString('base64'),
        mimeType: cleanMime
      }
    };

    const honorificPrompt = userHonorific
      ? `\n### USER PERSONAL SALUTATION (MANDATORY):\nThe user has chosen to be addressed as "${userHonorific}". Always respectfully and naturally address the user as "${userHonorific}" in your Bengali responses (e.g. "জি ${userHonorific}", "ঠিক আছে ${userHonorific}", "${userHonorific}, আপনার রিমাইন্ডার সেট করা হয়েছে")!\n`
      : '';

    const fullSystemInstruction = `${SYSTEM_INSTRUCTION}\n${honorificPrompt}`;

    let parsedResponse: any = null;
    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          systemInstruction: fullSystemInstruction,
          generationConfig: {
            maxOutputTokens: 1024,
            temperature: 0.1
          }
        });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout waiting for ${modelName}`)), 15000)
        );
        const result: any = await Promise.race([
          model.generateContent([prompt, audioPart]),
          timeoutPromise
        ]);
        const responseText = result.response.text().trim();
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        const cleanJson = jsonMatch ? jsonMatch[0] : responseText.replace(/```json/gi, '').replace(/```/g, '').trim();
        parsedResponse = JSON.parse(cleanJson);
        activeFastModel = modelName;
        break;
      } catch (err: any) {
        console.warn(`Audio analysis model ${modelName} failed:`, err.message || err);
      }
    }

    if (!parsedResponse) {
      throw new Error("All models failed for audio analysis");
    }
    return parsedResponse;
  } catch (error) {
    console.error("AI Audio Analysis Error:", error);
    return {
      action: 'general_reply',
      replyText: 'দুঃখিত, আপনার ভয়েস মেসেজটি পরিষ্কারভাবে বুঝতে পারিনি। দয়া করে আবার বলুন বা টেক্সট লিখে পাঠান।'
    };
  }
};

export type WhatsAppGeminiRoute =
  | 'general_ai'
  | 'expense'
  | 'debt'
  | 'investment'
  | 'medicine_course'
  | 'medicine_inquiry'
  | 'medicine_delete'
  | 'meeting'
  | 'period'
  | 'pregnancy'
  | 'ramadan'
  | 'document_manage'
  | 'document_export'
  | 'image_resize'
  | 'feature_guide'
  | 'honorific';

const VALID_WHATSAPP_ROUTES = new Set<WhatsAppGeminiRoute>([
  'general_ai',
  'expense',
  'debt',
  'investment',
  'medicine_course',
  'medicine_inquiry',
  'medicine_delete',
  'meeting',
  'period',
  'pregnancy',
  'ramadan',
  'document_manage',
  'document_export',
  'image_resize',
  'feature_guide',
  'honorific'
]);

/**
 * Gemini-First Master Intent Router for WhatsApp.
 * Reads EVERY natural-language message BEFORE any specialized regex handler can touch it.
 * Returns null only if Gemini API is unavailable/errors (safe fallback).
 */
export const classifyWhatsAppIntentWithGemini = async (
  userMessage: string
): Promise<WhatsAppGeminiRoute | null> => {
  const cleanMsg = (userMessage || '').trim();
  if (!cleanMsg) return null;

  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne().lean();
        apiKey = (settings as any)?.geminiApiKey;
      } catch {}
    }
    if (!apiKey) return null;

    const prompt = `You are the master intent router for Smriti Life (a Bengali/Banglish/English personal assistant on WhatsApp).
Read the user's message and classify it into EXACTLY ONE route so the right handler processes it.

User message:
"""
${cleanMsg}
"""

Allowed routes:
- "general_ai": DEFAULT for ALL ordinary reminders (including one-time reminders like "Osudh nite hobe aj rat 8 tay mone koriye dio", wake-up alarms, calls, tasks), notes, wishes/birthday cards, contacts, SOS / emergency contact management ("017... ayta sos a add koro", "sos contact dekhao", "sos theke delete koro") and emergency alerts, locations, searching/fetching a single saved document ("আমার এনআইডি দাও"), ALL income/sales/earnings & expense logging/queries & monthly budget ("Product sale 500 taka", "বেতন পেলাম ৩০ হাজার", "বাজার ৫০০ টাকা", "আজকের খরচ কত", "এই মাসের আয় কত", "মাসিক বাজেট ১৫০০০"), greetings, general chat/questions, AND ALL multi-task/compound messages (2+ tasks in one message, e.g. reminder + send message to someone)!
- "expense": ONLY for editing or deleting an already-logged expense item ("১ নম্বরটা ডিলিট করো", "মাছ ডিলিট করো", "দাম ৪০০ করো", "আজকের সব খরচ মুছে দাও"). All new expense/income/sale logging and queries MUST go to "general_ai"!
- "debt": personal loans/borrowing/lending/baki/udhar/paona/dena/settlement ("রনিকে ৫০০ টাকা ধার দিয়েছি", "কার কাছে কত পাবো").
- "investment": investing capital, receiving investment returns/profits, or asking investment profit/loss ("দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি", "ব্যবসা থেকে ১৫০০০ টাকা পাইছি", "ইনভেস্টমেন্টে কত লাভ হয়েছে").
- "medicine_course": ONLY genuine medical prescriptions or multi-day medicine dosage courses with specific drug names/dosage/duration ("Napa 1+0+1 7 din", "Neofloxin 1 camos sokal rat 10 din"). NEVER simple one-time reminders like "Osudh nite hobe aj rat 8 tay mone koriye dio" (those MUST be "general_ai")!
- "medicine_inquiry": asking about active medicine courses or remaining days ("নাপা কয়দিন খাব", "আমার কি কি ওষুধ চলছে").
- "medicine_delete": deleting a medicine reminder ("নাপা রিমাইন্ডার ডিলিট করো", "ওষুধের রিমাইন্ডার মুছে দাও").
- "meeting": creating, cancelling, or rescheduling a formal meeting with participants/time ("কাল ২টায় মিটিং রনির সাথে", "২টার মিটিং বাতিল করো").
- "period": menstrual period / cycle tracking ("আমার পিরিয়ড আজ শুরু হয়েছে", "পরের পিরিয়ড কবে").
- "pregnancy": pregnancy / maternity / baby kick / due date tracking ("আমি ৬ সপ্তাহের প্রেগন্যান্ট", "বেবি কিক কাউন্ট").
- "ramadan": prayer times, sehri/iftar time, Islamic dua, or setting district for prayer schedule ("আজকের নামাজের সময়", "ইফতার কয়টায়", "আমার জেলা চট্টগ্রাম").
- "document_manage": listing ALL saved vault files, renaming a saved file, or deleting a saved document ("আমার ফাইলগুলো দেখাও", "ফাইল ডিলিট করো", "ফাইলের নাম পরিবর্তন করো").
- "document_export": converting text/note/file into PDF, Word (.docx), or TXT ("এটা pdf করে দাও", "word বানিয়ে দাও").
- "image_resize": resizing a recently uploaded photo ("pp size kore daw", "300x300 px").
- "feature_guide": asking how to use a specific Smriti Life feature ("খরচ হিসাব কীভাবে রাখব", "SOS কীভাবে কাজ করে").
- "honorific": explicitly asking to change how the bot addresses them ("আমাকে চিফ বলে ডাকো", "আমাকে স্যার বলবা").

Return RAW JSON ONLY:
{"route":"general_ai"}`;

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = [
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash',
      'gemini-3-flash-preview'
    ];

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 128,
            responseMimeType: 'application/json'
          }
        });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Router timeout ${modelName}`)), 6000)
        );
        const result: any = await Promise.race([
          model.generateContent(prompt),
          timeoutPromise
        ]);
        const rawText = result.response.text().trim();
        const jsonMatch = rawText.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
        const route = String(parsed?.route || '').trim() as WhatsAppGeminiRoute;
        if (VALID_WHATSAPP_ROUTES.has(route)) {
          console.log(`[GeminiRouter] "${cleanMsg.slice(0, 80)}" -> ${route} (${modelName})`);
          return route;
        }
      } catch (err: any) {
        console.warn(`[GeminiRouter] ${modelName} failed:`, err?.message || err);
      }
    }
    return null;
  } catch (err: any) {
    console.warn('[GeminiRouter] Exception:', err?.message || err);
    return null;
  }
};

