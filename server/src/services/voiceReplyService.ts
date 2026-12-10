import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import * as googleTTS from 'google-tts-api';

const BANGLA_FEMALE_VOICE = 'bn-BD-NabanitaNeural';

export interface SynthesizedVoiceResult {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  speechText: string;
  engine: 'edge-neural' | 'google-tts';
}

/**
 * Clean Markdown, emojis, currency symbols, URLs, and English tokens
 * into natural, speech-friendly Bengali text for TTS engines.
 */
export const formatTextForBanglaSpeech = (rawText: string): string => {
  if (!rawText) return '';

  let text = rawText.trim();

  // Strip echoed user voice transcript header ("🎤 _"... "_ ") so bot doesn't repeat the user's question
  text = text.replace(/^🎤\s*_?"[^"\n]*"_?\s*/u, '');

  // Convert "বিস্তারিত ...: https://..." lines before removing raw URLs
  text = text.replace(/(?:🌐\s*)?(?:বিস্তারিত(?:\s+খাতা|\s+দেখুন|\s+তালিকা)?|লিংক|লিঙ্ক)\s*:\s*https?:\/\/\S+/gi, '');
  text = text.replace(/https?:\/\/\S+/gi, '');

  // Strip commas inside Bengali/English numbers (e.g. ১,৫০০ -> ১৫০০)
  text = text.replace(/([০-৯0-9]),([০-৯0-9])/g, '$1$2');
  text = text.replace(/([০-৯0-9]),([০-৯0-9])/g, '$1$2');

  // Convert currency symbols cleanly into spoken "টাকা"
  text = text.replace(/৳\s*([০-৯0-9]+(?:\.[০-৯0-9]+)?)/g, '$1 টাকা');
  text = text.replace(/৳/g, ' টাকা ');

  // Replace strikethrough change patterns ("~700 টাকা~ → 600 টাকা") smoothly
  text = text.replace(/~([^~]+)~\s*→\s*/g, '$1 থেকে ');
  text = text.replace(/→/g, ' থেকে ');

  // Normalize brand & common terms for clear Bengali pronunciation
  text = text
    .replace(/smritilife|smriti\s*life/gi, 'স্মৃতি লাইফ')
    .replace(/whatsapp/gi, 'হোয়াটসঅ্যাপ')
    .replace(/\bpdf\b/gi, 'পিডিএফ')
    .replace(/\bdocx?\b/gi, 'ওয়ার্ড')
    .replace(/\bsos\b/gi, 'এস ও এস')
    .replace(/(\d{1,2}:\d{2})\s*am\b/gi, '$1 এ এম')
    .replace(/(\d{1,2}:\d{2})\s*pm\b/gi, '$1 পি এম');

  // Remove markdown formatting tokens (*, _, ~, `)
  text = text.replace(/[*_~`#>]/g, '');

  // Replace bullet markers with natural pauses
  text = text.replace(/^\s*[•\-–—]\s+/gm, '। ');
  text = text.replace(/([a-zA-Z\u0980-\u09FF]+)\/([a-zA-Z\u0980-\u09FF]+)/g, '$1 ও $2');

  // Strip pictographic emojis & variation selectors
  text = text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu, ' ')
    .replace(/[✅❌⚠️🗑️✏️📋📊📅💰💊🚕🛒💡🛍️🎤📄📁🤝🔒🔔🌙⏰⏳]/g, ' ');

  // Turn line breaks into sentence pauses
  text = text
    .replace(/\r?\n+/g, '। ')
    .replace(/[।.]{2,}/g, '। ')
    .replace(/\s*।\s*/g, '। ')
    .replace(/\s+/g, ' ')
    .replace(/^[।\s,:\-]+/, '')
    .trim();

  // Keep spoken audio concise so WhatsApp voice replies remain fast and crisp
  const MAX_SPEECH_CHARS = 850;
  if (text.length > MAX_SPEECH_CHARS) {
    const truncated = text.slice(0, MAX_SPEECH_CHARS);
    const lastStop = Math.max(truncated.lastIndexOf('।'), truncated.lastIndexOf('.'), truncated.lastIndexOf(' '));
    const cut = lastStop > 200 ? truncated.slice(0, lastStop) : truncated;
    text = `${cut.trim()}। বিস্তারিত টেক্সট মেসেজে পাঠানো হয়েছে।`;
  }

  return text;
};

/**
 * Determine whether text should ALSO be sent alongside the voice note
 * (e.g., actionable URLs, long reports/lists, or login/OTP messages).
 */
export const shouldAlsoSendTextAlongsideVoice = (rawText: string): boolean => {
  if (!rawText) return false;
  if (/https?:\/\//i.test(rawText)) return true;
  if (rawText.length > 650) return true;
  const numberedLines = (rawText.match(/^\s*[০-৯0-9]+[.)]/gm) || []).length;
  if (numberedLines >= 4) return true;
  if (/\bLOGIN\b|\bOTP\b|পিন\s*কোড|ভেরিফিকেশন/i.test(rawText)) return true;
  return false;
};

const synthesizeWithEdgeNeural = async (
  speechText: string,
  timeoutMs: number = 8500,
  voiceName: string = BANGLA_FEMALE_VOICE
): Promise<Buffer> => {
  const tts = new MsEdgeTTS();

  const runPromise = (async () => {
    await tts.setMetadata(voiceName || BANGLA_FEMALE_VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(speechText);
    const chunks: Buffer[] = [];

    return await new Promise<Buffer>((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve(Buffer.concat(chunks));
      };

      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('end', () => done());
      audioStream.on('close', () => done());
      audioStream.on('error', (err: Error) => done(err));
    });
  })();

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Edge TTS timeout')), timeoutMs);
  });

  try {
    const buffer = await Promise.race([runPromise, timeoutPromise]);
    if (!buffer || buffer.length < 256) {
      throw new Error('Edge TTS returned empty audio');
    }
    return buffer;
  } finally {
    try {
      tts.close();
    } catch {
      // ignore close errors
    }
  }
};

const synthesizeWithGoogleTTS = async (speechText: string): Promise<Buffer> => {
  const segments = await googleTTS.getAllAudioBase64(speechText, {
    lang: 'bn',
    slow: false,
    timeout: 8000
  });

  if (!segments || segments.length === 0) {
    throw new Error('Google TTS returned no audio segments');
  }

  const buffer = Buffer.concat(segments.map(seg => Buffer.from(seg.base64, 'base64')));
  if (buffer.length < 256) {
    throw new Error('Google TTS returned empty audio');
  }
  return buffer;
};

/**
 * Generate a natural Bangladeshi Bengali female voice reply MP3 buffer.
 * Primary: Microsoft Edge Neural TTS (bn-BD-NabanitaNeural).
 * Fallback: Google Translate Bengali Female TTS (bn).
 */
export const synthesizeBanglaFemaleVoice = async (
  rawText: string,
  voiceName: string = BANGLA_FEMALE_VOICE
): Promise<SynthesizedVoiceResult | null> => {
  const speechText = formatTextForBanglaSpeech(rawText);
  if (speechText.length < 2) return null;

  try {
    const buffer = await synthesizeWithEdgeNeural(speechText, 8500, voiceName);
    return {
      buffer,
      mimeType: 'audio/mpeg',
      filename: `smriti_voice_${Date.now()}.mp3`,
      speechText,
      engine: 'edge-neural'
    };
  } catch (edgeErr: any) {
    console.warn('[VoiceReplyService] Edge Neural TTS failed, falling back to Google Bangla TTS:', edgeErr?.message || edgeErr);
  }

  try {
    const buffer = await synthesizeWithGoogleTTS(speechText);
    return {
      buffer,
      mimeType: 'audio/mpeg',
      filename: `smriti_voice_${Date.now()}.mp3`,
      speechText,
      engine: 'google-tts'
    };
  } catch (gErr: any) {
    console.error('[VoiceReplyService] All TTS engines failed:', gErr?.message || gErr);
    return null;
  }
};

const formatWhatsAppRecipient = (to: string): string => {
  let formattedTo = to.trim().replace(/[^\d]/g, '');
  if (formattedTo.startsWith('880')) {
    return formattedTo;
  }
  if (formattedTo.startsWith('01')) {
    return `88${formattedTo}`;
  }
  if (formattedTo.length === 10 && formattedTo.startsWith('1')) {
    return `880${formattedTo}`;
  }
  return formattedTo;
};

/**
 * Upload audio buffer to Meta WhatsApp Cloud API and deliver as an audio/voice message.
 */
export const sendMetaWhatsAppAudioBuffer = async (
  to: string,
  audioBuffer: Buffer,
  mimeType: string = 'audio/mpeg',
  filename: string = 'smriti_reply.mp3'
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('[VoiceReplyService] WhatsApp API credentials missing in .env');
    return false;
  }

  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
    formData.append('file', blob, filename);
    formData.append('type', mimeType);
    formData.append('messaging_product', 'whatsapp');

    const uploadRes = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/media`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`
      },
      body: formData,
      signal: AbortSignal.timeout(20000)
    });

    const uploadData = (await uploadRes.json()) as any;
    if (!uploadRes.ok || !uploadData?.id) {
      console.error('[VoiceReplyService] Meta audio upload failed:', JSON.stringify(uploadData));
      return false;
    }

    const formattedTo = formatWhatsAppRecipient(to);
    const sendRes = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: formattedTo,
        type: 'audio',
        audio: { id: uploadData.id }
      }),
      signal: AbortSignal.timeout(15000)
    });

    const sendData = (await sendRes.json()) as any;
    if (!sendRes.ok) {
      console.error('[VoiceReplyService] Meta audio send failed:', JSON.stringify(sendData));
      return false;
    }

    console.log(`🔊 Meta WhatsApp Female Voice Reply sent to ${formattedTo} (${audioBuffer.length} bytes)`);
    return true;
  } catch (err: any) {
    console.error('[VoiceReplyService] sendMetaWhatsAppAudioBuffer error:', err?.message || err);
    return false;
  }
};
