import mongoose from 'mongoose';
import ErrorLog from '../models/ErrorLog';
import { formatTextForBanglaSpeech } from './voiceReplyService';

const recordVoiceCallDiagnostic = async (message: string, details?: any) => {
  try {
    if (mongoose.connection.readyState === 1) {
      await ErrorLog.create({
        source: 'Backend',
        path: '/services/voiceCallService',
        message,
        stack: details ? JSON.stringify(details).slice(0, 1500) : undefined
      });
    }
  } catch {
    // non-blocking
  }
};

const AWAJ_BASE_URL = (process.env.AWAJ_API_BASE_URL || 'https://api.awajdigital.com/api').replace(/\/+$/, '');
const SENDER_CACHE_TTL_MS = 10 * 60 * 1000;

let cachedSender: { value: string; expiresAt: number } | null = null;

export interface AlarmVoiceCallParams {
  phone: string;
  title: string;
  userName?: string;
  honorific?: string;
  reminderId?: string;
  isSehri?: boolean;
  isMeeting?: boolean;
  isWakeup?: boolean;
  category?: string;
}

export interface AlarmVoiceCallResult {
  success: boolean;
  sender?: string;
  recipient?: string;
  requestId?: string;
  scriptText?: string;
  reason?: string;
  responseData?: any;
}

/**
 * Normalize Bangladeshi mobile number to 11-digit local format (01XXXXXXXXX).
 */
export const normalizeBDCallNumber = (rawPhone: string): string | null => {
  if (!rawPhone) return null;
  let digits = rawPhone.trim().replace(/[^\d]/g, '');

  if (digits.startsWith('8801') && digits.length === 13) {
    digits = digits.slice(2); // 01XXXXXXXXX
  } else if (digits.startsWith('880') && digits.length >= 13) {
    digits = '0' + digits.slice(3);
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = '0' + digits;
  }

  if (!/^01[3-9]\d{8}$/.test(digits)) {
    return null;
  }
  return digits;
};

/**
 * Build a crisp, speech-friendly Bengali script for wakeup/alarm phone calls.
 */
export const buildAlarmVoiceScript = (params: {
  title: string;
  userName?: string;
  honorific?: string;
  isSehri?: boolean;
  isMeeting?: boolean;
  isWakeup?: boolean;
  category?: string;
}): string => {
  const salutationRaw = params.honorific || (params.userName ? params.userName.trim().split(/\s+/)[0] : '');
  const cleanSalutation = formatTextForBanglaSpeech(salutationRaw);
  const salutationClause = cleanSalutation ? ` ${cleanSalutation}` : '';

  const cleanTitle = formatTextForBanglaSpeech(params.title || '');
  const genericWakeupOnly = /^(?:ঘুম\s*থেকে\s*ওঠা(?:\s*\(?ওয়েক[\s-]*আপ\s*অ্যালার্ম\)?)?|ওয়েক[\s-]*আপ\s*অ্যালার্ম|ঘুম\s*ভাঙানো|wake\s*up|alarm|অ্যালার্ম|সেহরি|sehri|রিমাইন্ডার)$/i.test(cleanTitle);

  if (params.isSehri) {
    return `আসসালামু আলাইকুম${salutationClause}। আমি স্মৃতি লাইফ থেকে বলছি। এখন আপনার সেহরির ওয়েক আপ অ্যালার্ম। রোজা রাখার প্রস্তুতির জন্য দয়া করে এখনই ঘুম থেকে উঠুন। ধন্যবাদ।`;
  }

  if (params.isMeeting) {
    return cleanTitle
      ? `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার মিটিং রিমাইন্ডার কল। আপনার এখন মিটিং রয়েছে, ${cleanTitle}। দয়া করে মিটিংয়ের প্রস্তুতি নিন। ধন্যবাদ।`
      : `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার মিটিং রিমাইন্ডার কল। এখন আপনার নির্ধারিত মিটিংয়ের সময় হয়েছে। ধন্যবাদ।`;
  }

  if (params.category === 'medicine') {
    return cleanTitle
      ? `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার ওষুধ খাওয়ার রিমাইন্ডার কল। এখন আপনার ${cleanTitle} খাওয়ার সময় হয়েছে। সুস্থ থাকতে সময়মতো ওষুধ খেয়ে নিন। ধন্যবাদ।`
      : `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার ওষুধ খাওয়ার রিমাইন্ডার কল। এখন আপনার ওষুধ খাওয়ার নির্ধারিত সময় হয়েছে। ধন্যবাদ।`;
  }

  if (params.isWakeup) {
    if (cleanTitle && !genericWakeupOnly) {
      return `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার ঘুম ভাঙানোর অ্যালার্ম কল। আপনার রিমাইন্ডার হলো, ${cleanTitle}। দয়া করে এখনই ঘুম থেকে উঠুন। ধন্যবাদ।`;
    }
    return `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার ঘুম ভাঙানোর অ্যালার্ম কল। নির্ধারিত সময় হয়েছে, অনুগ্রহ করে এখনই ঘুম থেকে উঠুন। ধন্যবাদ।`;
  }

  return cleanTitle
    ? `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার রিমাইন্ডার কল। আপনার নির্ধারিত কাজ, ${cleanTitle}, করার সময় হয়েছে। দয়া করে বিষয়টি খেয়াল রাখুন। ধন্যবাদ।`
    : `আসসালামু আলাইকুম${salutationClause}। স্মৃতি লাইফ থেকে আপনার রিমাইন্ডার কল। আপনার নির্ধারিত কাজের সময় হয়েছে। দয়া করে বিষয়টি খেয়াল রাখুন। ধন্যবাদ।`;
};

/**
 * Fetch active caller sender number from AwajDigital GET /api/senders (cached).
 */
export const getActiveAwajSender = async (apiToken: string, forceRefresh: boolean = false): Promise<string | null> => {
  const envSender = (process.env.AWAJ_SENDER_NUMBER || '').trim();
  if (envSender) {
    return envSender;
  }

  if (!forceRefresh && cachedSender && cachedSender.expiresAt > Date.now()) {
    return cachedSender.value;
  }

  try {
    const res = await fetch(`${AWAJ_BASE_URL}/senders`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(10000)
    });

    const json = (await res.json()) as any;
    if (!res.ok) {
      console.warn('[VoiceCallService] GET /senders failed:', res.status, JSON.stringify(json));
      return null;
    }

    const rawList: any[] = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.senders)
        ? json.senders
        : Array.isArray(json)
          ? json
          : [];

    if (rawList.length === 0) {
      console.warn('[VoiceCallService] No senders returned by GET /senders:', JSON.stringify(json));
      return null;
    }

    const activeEntry =
      rawList.find(item => String(item?.status || '').toLowerCase() === 'active' || item?.is_active === true) ||
      rawList[0];

    const senderVal =
      typeof activeEntry === 'string'
        ? activeEntry.trim()
        : String(
            activeEntry?.callingNumber ||
              activeEntry?.sender ||
              activeEntry?.number ||
              activeEntry?.phone ||
              activeEntry?.caller_id ||
              ''
          ).trim();

    if (!senderVal) {
      console.warn('[VoiceCallService] Could not extract sender field from:', JSON.stringify(activeEntry));
      return null;
    }

    cachedSender = {
      value: senderVal,
      expiresAt: Date.now() + SENDER_CACHE_TTL_MS
    };
    return senderVal;
  } catch (err: any) {
    console.error('[VoiceCallService] Error fetching Awaj senders:', err?.message || err);
    return null;
  }
};

/**
 * Place an automated Bengali Direct-TTS Voice Call via AwajDigital for wakeup / alarm reminders.
 */
export const triggerAwajAlarmVoiceCall = async (
  params: AlarmVoiceCallParams
): Promise<AlarmVoiceCallResult> => {
  const apiToken = (process.env.AWAJ_API_TOKEN || '').trim();
  if (!apiToken) {
    console.warn('[VoiceCallService] Skipping voice call - AWAJ_API_TOKEN is missing in server .env');
    await recordVoiceCallDiagnostic('AwajDigital alarm voice call skipped: AWAJ_API_TOKEN is missing in .env');
    return { success: false, reason: 'missing_api_token' };
  }

  const recipient = normalizeBDCallNumber(params.phone);
  if (!recipient) {
    console.warn(`[VoiceCallService] Skipping voice call - invalid BD number: ${params.phone}`);
    await recordVoiceCallDiagnostic(`AwajDigital alarm voice call skipped: invalid BD phone (${params.phone})`);
    return { success: false, reason: 'invalid_phone' };
  }

  const sender = await getActiveAwajSender(apiToken);
  if (!sender) {
    console.warn('[VoiceCallService] Skipping voice call - no active sender found.');
    await recordVoiceCallDiagnostic('AwajDigital alarm voice call skipped: no active callingNumber returned by GET /api/senders');
    return { success: false, reason: 'no_active_sender' };
  }

  const scriptText = buildAlarmVoiceScript({
    title: params.title,
    userName: params.userName,
    honorific: params.honorific,
    isSehri: params.isSehri,
    isMeeting: params.isMeeting,
    isWakeup: params.isWakeup,
    category: params.category
  });

  const rawReqId = `smriti_alarm_${params.reminderId || 'adhoc'}_${Date.now()}`;
  const requestId = rawReqId.length >= 16 ? rawReqId : rawReqId.padEnd(16, '0');

  try {
    const res = await fetch(`${AWAJ_BASE_URL}/broadcasts/direct-tts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        request_id: requestId,
        sender,
        phone_numbers: [recipient],
        texts: [scriptText]
      }),
      signal: AbortSignal.timeout(12000)
    });

    const data = (await res.json().catch(() => ({}))) as any;

    if (!res.ok) {
      console.warn(
        `[VoiceCallService] Awaj direct-tts failed (${res.status}) for ${recipient}:`,
        JSON.stringify(data)
      );
      await recordVoiceCallDiagnostic(`AwajDigital direct-tts failed (${res.status}) for ${recipient}`, data);
      return {
        success: false,
        sender,
        recipient,
        requestId,
        scriptText,
        reason: `http_${res.status}`,
        responseData: data
      };
    }

    console.log(`📞 [VoiceCallService] Alarm voice call queued via AwajDigital to ${recipient} (Sender: ${sender}, Req: ${requestId})`);
    return {
      success: true,
      sender,
      recipient,
      requestId,
      scriptText,
      responseData: data
    };
  } catch (err: any) {
    console.error(`[VoiceCallService] Awaj direct-tts exception for ${recipient}:`, err?.message || err);
    await recordVoiceCallDiagnostic(`AwajDigital direct-tts exception for ${recipient}: ${err?.message || err}`);
    return {
      success: false,
      sender,
      recipient,
      requestId,
      scriptText,
      reason: err?.message || 'network_error'
    };
  }
};
