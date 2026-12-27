import mongoose from 'mongoose';
import ErrorLog from '../models/ErrorLog';
import SystemSettings from '../models/SystemSettings';
import VoiceCallAudio, { VoiceCallCategory } from '../models/VoiceCallAudio';
import { formatTextForBanglaSpeech, synthesizeBanglaFemaleVoice } from './voiceReplyService';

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

/**
 * Helper to POST to AwajDigital with automatic retry on HTTP 429 (Too Many Requests).
 */
async function postAwajWith429Retry(
  url: string,
  apiToken: string,
  bodyObj: Record<string, any>,
  maxAttempts: number = 3
): Promise<{ res: Response; data: any }> {
  let lastRes!: Response;
  let lastData: any = {};

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(30000)
    });

    const data = (await res.json().catch(() => ({}))) as any;
    lastRes = res;
    lastData = data;

    if (res.status === 429 && attempt < maxAttempts) {
      const retrySec = Number(data?.errors?.[0]?.retryAfter ?? data?.retryAfter ?? 2);
      const waitMs = Math.min(10000, Math.max(1500, Math.ceil((isNaN(retrySec) ? 2 : retrySec) * 1000) + 600 * attempt));
      console.warn(`[VoiceCallService] AwajDigital 429 rate-limited (attempt ${attempt}/${maxAttempts}), retrying in ${waitMs}ms...`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    return { res, data };
  }

  return { res: lastRes, data: lastData };
}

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
  forceAudioUrl?: string;
  forceScriptText?: string;
}

export interface AlarmVoiceCallResult {
  success: boolean;
  sender?: string;
  recipient?: string;
  requestId?: string;
  scriptText?: string;
  audioUrl?: string;
  deliveryMethod?: 'direct_audio_url' | 'direct_tts';
  reason?: string;
  responseData?: any;
}

export const getPublicVoiceAudioUrl = (clipId: string): string => {
  const publicBase = (
    process.env.BACKEND_PUBLIC_URL ||
    process.env.PUBLIC_URL ||
    'https://smritilife.com'
  ).replace(/\/+$/, '');
  return `${publicBase}/api/voice-audio/clip/${clipId}.mp3`;
};

export const resolveVoiceCallCategory = (params: {
  isSehri?: boolean;
  isMeeting?: boolean;
  isWakeup?: boolean;
  category?: string;
}): VoiceCallCategory => {
  if (params.isSehri) return 'sehri';
  if (params.isMeeting || params.category === 'meeting') return 'meeting';
  if (params.category === 'medicine') return 'medicine';
  if (params.isWakeup || params.category === 'wakeup' || params.category === 'alarm') return 'wakeup';
  return 'general';
};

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
 * Build a crisp, speech-friendly Bengali script for wakeup/alarm/reminder phone calls.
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
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[VoiceCallService] Failed to fetch Awaj senders (${res.status}): ${errText}`);
      return null;
    }

    const payload = (await res.json()) as any;
    const senders: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.senders)
          ? payload.senders
          : [];

    const active = senders.find((s) => s?.isActive === true) || senders[0];
    const callingNumber = active?.callingNumber || active?.calling_number || active?.number || active?.sender;

    if (callingNumber && typeof callingNumber === 'string') {
      cachedSender = {
        value: callingNumber.trim(),
        expiresAt: Date.now() + SENDER_CACHE_TTL_MS
      };
      return cachedSender.value;
    }

    console.warn('[VoiceCallService] No active callingNumber returned by GET /api/senders:', JSON.stringify(payload));
    return null;
  } catch (err: any) {
    console.error('[VoiceCallService] Error fetching Awaj senders:', err?.message || err);
    return null;
  }
};

/**
 * Resolve free audio URL (Admin static clip if pinned, otherwise free Edge-TTS dynamic MP3)
 * so AwajDigital never charges per-call AI TTS generation fees.
 */
const resolveFreeCallAudio = async (params: AlarmVoiceCallParams): Promise<{
  audioUrl?: string;
  scriptText: string;
  mode: 'forced_url' | 'admin_static' | 'edge_dynamic' | 'awaj_direct_tts';
}> => {
  const fallbackScript = params.forceScriptText || buildAlarmVoiceScript({
    title: params.title,
    userName: params.userName,
    honorific: params.honorific,
    isSehri: params.isSehri,
    isMeeting: params.isMeeting,
    isWakeup: params.isWakeup,
    category: params.category
  });

  if (params.forceAudioUrl) {
    return {
      audioUrl: params.forceAudioUrl,
      scriptText: fallbackScript,
      mode: 'forced_url'
    };
  }

  let voiceCallMode: 'edge_dynamic' | 'admin_static_only' | 'awaj_direct_tts' = 'edge_dynamic';
  try {
    if (mongoose.connection.readyState === 1) {
      const settings = await SystemSettings.findOne().select('voiceCallMode').lean();
      if (settings?.voiceCallMode) {
        voiceCallMode = settings.voiceCallMode;
      }
    }
  } catch {
    // default edge_dynamic
  }

  if (voiceCallMode === 'awaj_direct_tts') {
    return { scriptText: fallbackScript, mode: 'awaj_direct_tts' };
  }

  const callCategory = resolveVoiceCallCategory(params);

  // 1. Check if Admin activated a reusable static audio clip for this category
  try {
    if (mongoose.connection.readyState === 1) {
      let staticClip = await VoiceCallAudio.findOne({
        callCategory,
        isActiveForCategory: true,
        isDynamicTemp: false
      })
        .select('_id title scriptText')
        .sort({ updatedAt: -1 })
        .lean();

      if (!staticClip && voiceCallMode === 'admin_static_only' && callCategory !== 'general') {
        staticClip = await VoiceCallAudio.findOne({
          callCategory: 'general',
          isActiveForCategory: true,
          isDynamicTemp: false
        })
          .select('_id title scriptText')
          .sort({ updatedAt: -1 })
          .lean();
      }

      if (staticClip) {
        return {
          audioUrl: getPublicVoiceAudioUrl(staticClip._id.toString()),
          scriptText: staticClip.scriptText || fallbackScript,
          mode: 'admin_static'
        };
      }
    }
  } catch (err: any) {
    console.warn('[VoiceCallService] Admin static clip lookup error:', err?.message || err);
  }

  // 2. Generate personalized Bengali MP3 for FREE using Edge-TTS (or Google TTS fallback) and host at public URL
  try {
    const synth = await synthesizeBanglaFemaleVoice(fallbackScript);
    if (synth && synth.buffer && synth.buffer.length > 256 && mongoose.connection.readyState === 1) {
      const tempDoc = await VoiceCallAudio.create({
        title: `Auto Call (${callCategory})`,
        callCategory,
        scriptText: synth.speechText || fallbackScript,
        voiceName: 'bn-BD-NabanitaNeural',
        sourceType: 'edge-tts',
        audioBase64: synth.buffer.toString('base64'),
        mimeType: synth.mimeType || 'audio/mpeg',
        fileSizeBytes: synth.buffer.length,
        engine: synth.engine,
        isActiveForCategory: false,
        isDynamicTemp: true,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      });

      return {
        audioUrl: getPublicVoiceAudioUrl(tempDoc._id.toString()),
        scriptText: synth.speechText || fallbackScript,
        mode: 'edge_dynamic'
      };
    }
  } catch (err: any) {
    console.warn('[VoiceCallService] Free Edge-TTS audio generation failed:', err?.message || err);
  }

  return { scriptText: fallbackScript, mode: 'awaj_direct_tts' };
};

/**
 * Trigger an outbound AwajDigital voice call.
 * Uses free Edge-TTS / Admin static audio via POST /api/broadcasts/direct (audio_url)
 * so no Awaj TTS generation fee is billed, falling back to /direct-tts only if URL broadcast fails.
 */
export const triggerAwajAlarmVoiceCall = async (params: AlarmVoiceCallParams): Promise<AlarmVoiceCallResult> => {
  const apiToken = (process.env.AWAJ_API_TOKEN || '').trim();
  if (!apiToken) {
    console.log('[VoiceCallService] AWAJ_API_TOKEN not set - skipping voice call.');
    await recordVoiceCallDiagnostic('AwajDigital alarm voice call skipped: AWAJ_API_TOKEN is missing in .env');
    return { success: false, reason: 'missing_api_token' };
  }

  const recipient = normalizeBDCallNumber(params.phone);
  if (!recipient) {
    console.warn(`[VoiceCallService] Invalid BD phone number for voice call: "${params.phone}"`);
    await recordVoiceCallDiagnostic(`AwajDigital alarm voice call skipped: invalid BD phone (${params.phone})`);
    return { success: false, reason: 'invalid_phone' };
  }

  const sender = await getActiveAwajSender(apiToken);
  if (!sender) {
    console.warn('[VoiceCallService] Skipping voice call - no active sender found.');
    await recordVoiceCallDiagnostic('AwajDigital alarm voice call skipped: no active callingNumber returned by GET /api/senders');
    return { success: false, reason: 'no_active_sender' };
  }

  const resolvedAudio = await resolveFreeCallAudio(params);
  const rawReqId = `smriti_alarm_${params.reminderId || 'adhoc'}_${Date.now()}`;
  const requestId = rawReqId.length >= 16 ? rawReqId : rawReqId.padEnd(16, '0');

  // Primary: POST /api/broadcasts/direct with free Edge-TTS / Admin static audio_url
  if (resolvedAudio.audioUrl) {
    try {
      const directRes = await fetch(`${AWAJ_BASE_URL}/broadcasts/direct`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          request_id: requestId,
          audio_url: resolvedAudio.audioUrl,
          sender,
          phone_numbers: [recipient]
        }),
        signal: AbortSignal.timeout(30000)
      });

      const directData = (await directRes.json().catch(() => ({}))) as any;
      const isDirectSoftError =
        directData?.success === false ||
        Boolean(directData?.error) ||
        directData?.status === 'failed' ||
        directData?.status === 'rejected';

      if (directRes.ok && !isDirectSoftError) {
        console.log(
          `📞 [VoiceCallService] Free-audio voice call queued via /broadcasts/direct (${resolvedAudio.mode}) to ${recipient} (Sender: ${sender}, Audio: ${resolvedAudio.audioUrl})`
        );
        return {
          success: true,
          sender,
          recipient,
          requestId,
          scriptText: resolvedAudio.scriptText,
          audioUrl: resolvedAudio.audioUrl,
          deliveryMethod: 'direct_audio_url',
          responseData: directData
        };
      }

      console.warn(
        `[VoiceCallService] Awaj /broadcasts/direct failed (${directRes.status}) for ${recipient}:`,
        JSON.stringify(directData)
      );
      await recordVoiceCallDiagnostic(
        `AwajDigital /broadcasts/direct failed (${directRes.status}) for ${recipient} (${resolvedAudio.audioUrl})`,
        directData
      );

      if (params.forceAudioUrl) {
        return {
          success: false,
          sender,
          recipient,
          requestId,
          scriptText: resolvedAudio.scriptText,
          audioUrl: resolvedAudio.audioUrl,
          deliveryMethod: 'direct_audio_url',
          reason: `http_${directRes.status}`,
          responseData: directData
        };
      }
    } catch (directErr: any) {
      console.error(`[VoiceCallService] Awaj /broadcasts/direct exception for ${recipient}:`, directErr?.message || directErr);
      await recordVoiceCallDiagnostic(
        `AwajDigital /broadcasts/direct exception for ${recipient}: ${directErr?.message || directErr}`
      );
      if (params.forceAudioUrl) {
        return {
          success: false,
          sender,
          recipient,
          requestId,
          scriptText: resolvedAudio.scriptText,
          audioUrl: resolvedAudio.audioUrl,
          deliveryMethod: 'direct_audio_url',
          reason: directErr?.message || 'network_error'
        };
      }
    }
  }

  // Fallback: POST /api/broadcasts/direct-tts
  const fallbackReqId = `${requestId}_tts`;
  try {
    const { res, data } = await postAwajWith429Retry(
      `${AWAJ_BASE_URL}/broadcasts/direct-tts`,
      apiToken,
      {
        request_id: fallbackReqId,
        sender,
        phone_numbers: [recipient],
        texts: [resolvedAudio.scriptText]
      },
      3
    );
    const isSoftError = data?.success === false || Boolean(data?.error);

    if (!res.ok || isSoftError) {
      console.warn(
        `[VoiceCallService] Awaj direct-tts failed (${res.status}) for ${recipient}:`,
        JSON.stringify(data)
      );
      await recordVoiceCallDiagnostic(`AwajDigital direct-tts failed (${res.status}) for ${recipient}`, data);
      return {
        success: false,
        sender,
        recipient,
        requestId: fallbackReqId,
        scriptText: resolvedAudio.scriptText,
        deliveryMethod: 'direct_tts',
        reason: isSoftError ? String(data?.error || data?.message || 'api_soft_error') : `http_${res.status}`,
        responseData: data
      };
    }

    console.log(`📞 [VoiceCallService] Voice call queued via /broadcasts/direct-tts fallback to ${recipient} (Sender: ${sender}, Req: ${fallbackReqId}, Resp: ${JSON.stringify(data).slice(0, 300)})`);
    return {
      success: true,
      sender,
      recipient,
      requestId: fallbackReqId,
      scriptText: resolvedAudio.scriptText,
      deliveryMethod: 'direct_tts',
      responseData: data
    };
  } catch (err: any) {
    console.error(`[VoiceCallService] Awaj direct-tts exception for ${recipient}:`, err?.message || err);
    await recordVoiceCallDiagnostic(`AwajDigital direct-tts exception for ${recipient}: ${err?.message || err}`);
    return {
      success: false,
      sender,
      recipient,
      requestId: fallbackReqId,
      scriptText: resolvedAudio.scriptText,
      deliveryMethod: 'direct_tts',
      reason: err?.message || 'network_error'
    };
  }
};

export interface SosVoiceCallParams {
  phones: string[];
  userName: string;
  userPhone?: string;
  locationHint?: string;
  note?: string;
  alertId?: string;
}

export interface SosVoiceCallResult {
  success: boolean;
  calledPhones: string[];
  failedPhones: string[];
  sender?: string;
  requestId?: string;
  scriptText?: string;
  audioUrl?: string;
  deliveryMethod?: 'direct_audio_url' | 'direct_tts';
  reason?: string;
  responseData?: any;
}

/**
 * Build an urgent, clear Bengali emergency voice script for SOS phone calls.
 */
export const buildSosVoiceScript = (params: {
  userName: string;
  locationHint?: string;
  note?: string;
}): string => {
  const cleanName = formatTextForBanglaSpeech(params.userName || '') || 'আপনার প্রিয়জন';
  const cleanLocation = params.locationHint ? formatTextForBanglaSpeech(params.locationHint).slice(0, 80) : '';
  const rawNote = (params.note || '').trim();
  const isGenericSosNote = /^(?:sos|এসওএস|বাঁচাও|বাচাও|বাঁচান|বাচান|bachao|help|help\s*me|help\s*koro|হেল্প|হেল্প\s*(?:করো|করুন|মি)|সাহায্য|সাহায্য\s*(?:করো|করুন|চাই)|বিপদ|জরুরি|ইমার্জেন্সি|emergency)[!.\s\?।]*$/i.test(rawNote);
  const cleanNote = rawNote && !isGenericSosNote ? formatTextForBanglaSpeech(rawNote).slice(0, 80) : '';

  let script = `জরুরি সতর্কতা! আমি স্মৃতি লাইফ থেকে বলছি। ${cleanName} এই মুহূর্তে বিপদে আছেন এবং আপনার জরুরি সাহায্য প্রয়োজন।`;
  if (cleanLocation) {
    script += ` তাঁর অবস্থান, ${cleanLocation}।`;
  }
  if (cleanNote) {
    script += ` তাঁর বার্তা, ${cleanNote}।`;
  }
  script += ` দয়া করে এখনই তাঁর সঙ্গে যোগাযোগ করুন এবং হোয়াটসঅ্যাপে পাঠানো লোকেশনটি দেখুন। আবার বলছি, ${cleanName} জরুরি সাহায্য চেয়েছেন।`;
  return script;
};

/**
 * Trigger outbound AwajDigital SOS emergency voice calls to multiple guardians simultaneously.
 * Generates ONE free Edge-TTS Bengali emergency audio clip and dispatches to all valid phones in a single broadcast.
 */
export const triggerAwajSosVoiceCalls = async (params: SosVoiceCallParams): Promise<SosVoiceCallResult> => {
  const apiToken = (process.env.AWAJ_API_TOKEN || '').trim();
  if (!apiToken) {
    console.log('[VoiceCallService] AWAJ_API_TOKEN not set - skipping SOS voice calls.');
    return { success: false, calledPhones: [], failedPhones: params.phones, reason: 'missing_api_token' };
  }

  // Deduplicate and normalize to 11-digit BD numbers (max 3 emergency contacts per SOS to protect call balance)
  const validPhones: string[] = [];
  const seen = new Set<string>();
  for (const raw of params.phones || []) {
    const normalized = normalizeBDCallNumber(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      validPhones.push(normalized);
      if (validPhones.length >= 3) break;
    }
  }

  if (validPhones.length === 0) {
    return { success: false, calledPhones: [], failedPhones: [], reason: 'no_valid_phones' };
  }

  const sender = await getActiveAwajSender(apiToken);
  if (!sender) {
    console.warn('[VoiceCallService] Skipping SOS voice calls - no active sender found.');
    await recordVoiceCallDiagnostic('AwajDigital SOS voice calls skipped: no active callingNumber from GET /api/senders');
    return { success: false, calledPhones: [], failedPhones: validPhones, reason: 'no_active_sender' };
  }

  const scriptText = buildSosVoiceScript({
    userName: params.userName,
    locationHint: params.locationHint,
    note: params.note
  });

  // Respect SystemSettings.voiceCallMode (same as working alarm voice calls!)
  let voiceCallMode: 'edge_dynamic' | 'admin_static_only' | 'awaj_direct_tts' = 'edge_dynamic';
  try {
    if (mongoose.connection.readyState === 1) {
      const settings = await SystemSettings.findOne().select('voiceCallMode').lean();
      if (settings?.voiceCallMode) {
        voiceCallMode = settings.voiceCallMode;
      }
    }
  } catch {}

  // Generate personalized Bengali emergency MP3 using Admin static 'sos' clip if configured, else free Edge-TTS
  let audioUrl: string | undefined;
  let finalScriptText = scriptText;

  if (voiceCallMode !== 'awaj_direct_tts') {
    try {
      if (mongoose.connection.readyState === 1) {
        const staticSosClip = await VoiceCallAudio.findOne({
          callCategory: 'sos',
          isActiveForCategory: true,
          isDynamicTemp: false
        })
          .select('_id scriptText')
          .sort({ updatedAt: -1 })
          .lean();
        if (staticSosClip) {
          audioUrl = getPublicVoiceAudioUrl(staticSosClip._id.toString());
          finalScriptText = staticSosClip.scriptText || scriptText;
        }
      }
    } catch {}

    if (!audioUrl && voiceCallMode !== 'admin_static_only') {
      try {
        const synth = await synthesizeBanglaFemaleVoice(scriptText);
        if (synth && synth.buffer && synth.buffer.length > 256 && mongoose.connection.readyState === 1) {
          const tempDoc = await VoiceCallAudio.create({
            title: `SOS Alert (${params.userName || 'User'})`,
            callCategory: 'sos',
            scriptText: synth.speechText || scriptText,
            voiceName: 'bn-BD-NabanitaNeural',
            sourceType: 'edge-tts',
            audioBase64: synth.buffer.toString('base64'),
            mimeType: synth.mimeType || 'audio/mpeg',
            fileSizeBytes: synth.buffer.length,
            engine: synth.engine,
            isActiveForCategory: false,
            isDynamicTemp: true,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
          });
          audioUrl = getPublicVoiceAudioUrl(tempDoc._id.toString());
          finalScriptText = synth.speechText || scriptText;
        }
      } catch (synthErr: any) {
        console.warn('[VoiceCallService] SOS Edge-TTS generation failed, will fallback to direct-tts:', synthErr?.message || synthErr);
      }
    }
  }

  const rawReqId = `smriti_sos_${params.alertId || 'urgent'}_${Date.now()}`;
  const requestId = rawReqId.length >= 16 ? rawReqId : rawReqId.padEnd(16, '0');

  // Primary: POST /api/broadcasts/direct with free Edge-TTS audio_url to all guardians at once
  if (audioUrl) {
    try {
      const { res: directRes, data: directData } = await postAwajWith429Retry(
        `${AWAJ_BASE_URL}/broadcasts/direct`,
        apiToken,
        {
          request_id: requestId,
          audio_url: audioUrl,
          sender,
          phone_numbers: validPhones
        },
        3
      );
      const isDirectSoftError =
        directData?.success === false ||
        Boolean(directData?.error) ||
        directData?.status === 'failed' ||
        directData?.status === 'rejected';

      if (directRes.ok && !isDirectSoftError) {
        console.log(`🚨📞 [VoiceCallService] SOS voice call queued via /broadcasts/direct to ${validPhones.join(', ')} (Sender: ${sender}, Resp: ${JSON.stringify(directData).slice(0, 200)})`);
        return {
          success: true,
          calledPhones: validPhones,
          failedPhones: [],
          sender,
          requestId,
          scriptText: finalScriptText,
          audioUrl,
          deliveryMethod: 'direct_audio_url',
          responseData: directData
        };
      }

      console.warn(`[VoiceCallService] Awaj SOS /broadcasts/direct failed (${directRes.status}):`, JSON.stringify(directData));
      await recordVoiceCallDiagnostic(`AwajDigital SOS /broadcasts/direct failed (${directRes.status})`, directData);
    } catch (directErr: any) {
      console.error('[VoiceCallService] Awaj SOS /broadcasts/direct exception:', directErr?.message || directErr);
      await recordVoiceCallDiagnostic(`AwajDigital SOS /broadcasts/direct exception: ${directErr?.message || directErr}`);
    }
  }

  // Fallback: POST /api/broadcasts/direct-tts
  const fallbackReqId = `${requestId}_tts`;
  try {
    const { res, data } = await postAwajWith429Retry(
      `${AWAJ_BASE_URL}/broadcasts/direct-tts`,
      apiToken,
      {
        request_id: fallbackReqId,
        sender,
        phone_numbers: validPhones,
        texts: validPhones.map(() => finalScriptText)
      },
      3
    );
    const isSoftError =
      data?.success === false ||
      Boolean(data?.error) ||
      data?.status === 'failed' ||
      data?.status === 'rejected';

    await recordVoiceCallDiagnostic(
      `AwajDigital SOS direct-tts response (${res.status}) for ${validPhones.join(',')}`,
      data
    );

    if (res.ok && !isSoftError) {
      console.log(`🚨📞 [VoiceCallService] SOS voice call queued via /broadcasts/direct-tts fallback to ${validPhones.join(', ')} (Resp: ${JSON.stringify(data).slice(0, 300)})`);
      return {
        success: true,
        calledPhones: validPhones,
        failedPhones: [],
        sender,
        requestId: fallbackReqId,
        scriptText: finalScriptText,
        deliveryMethod: 'direct_tts',
        responseData: data
      };
    }

    console.warn(`[VoiceCallService] Awaj SOS direct-tts failed (${res.status}):`, JSON.stringify(data));
    await recordVoiceCallDiagnostic(`AwajDigital SOS direct-tts failed (${res.status})`, data);
    return {
      success: false,
      calledPhones: [],
      failedPhones: validPhones,
      sender,
      requestId: fallbackReqId,
      scriptText: finalScriptText,
      deliveryMethod: 'direct_tts',
      reason: isSoftError ? String(data?.error || data?.message || data?.status || 'api_soft_error') : `http_${res.status}`,
      responseData: data
    };
  } catch (err: any) {
    console.error('[VoiceCallService] Awaj SOS direct-tts exception:', err?.message || err);
    await recordVoiceCallDiagnostic(`AwajDigital SOS direct-tts exception: ${err?.message || err}`);
    return {
      success: false,
      calledPhones: [],
      failedPhones: validPhones,
      sender,
      requestId: fallbackReqId,
      scriptText: finalScriptText,
      deliveryMethod: 'direct_tts',
      reason: err?.message || 'network_error'
    };
  }
};
