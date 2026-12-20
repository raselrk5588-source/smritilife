import fs from 'fs';
import path from 'path';
import Wish, { IWish } from '../models/Wish';
import User from '../models/User';
import ErrorLog from '../models/ErrorLog';

const headerMediaCache = new Map<string, { mediaId: string; expiresAt: number }>();

const pendingTemplateFallbacks = new Map<
  string,
  { to: string; templateName: string; fallbackText: string; expiresAt: number }
>();

export const consumeTemplateFallback = (
  wamid: string
): { to: string; templateName: string; fallbackText: string } | null => {
  const now = Date.now();
  for (const [key, val] of pendingTemplateFallbacks.entries()) {
    if (val.expiresAt <= now) pendingTemplateFallbacks.delete(key);
  }
  const entry = pendingTemplateFallbacks.get(wamid);
  if (!entry) return null;
  pendingTemplateFallbacks.delete(wamid);
  if (entry.expiresAt <= now) return null;
  return { to: entry.to, templateName: entry.templateName, fallbackText: entry.fallbackText };
};

const sanitizeTemplateParam = (val: any): string => {
  const cleaned = String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{4,}/g, '   ')
    .trim();
  return cleaned || '-';
};

const getOrUploadMetaHeaderMediaId = async (
  headerImageUrl: string,
  phoneNumberId: string,
  token: string
): Promise<string | null> => {
  const cacheKey = `${phoneNumberId}:${headerImageUrl}`;
  const cached = headerMediaCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.mediaId;
  }

  try {
    let buffer: Buffer | null = null;
    let mimeType = 'image/png';
    let filename = 'header.png';

    // Prefer local robot-icon.png on disk if available to avoid loopback latency
    if (/\/robot-icon\.png(?:\?|$)/i.test(headerImageUrl)) {
      const localCandidates = [
        path.resolve(__dirname, '../../../client/public/robot-icon.png'),
        path.resolve(process.cwd(), 'client/public/robot-icon.png'),
        path.resolve(process.cwd(), '../client/public/robot-icon.png')
      ];
      for (const p of localCandidates) {
        if (fs.existsSync(p)) {
          buffer = await fs.promises.readFile(p);
          break;
        }
      }
    }

    if (!buffer) {
      const imgRes = await fetch(headerImageUrl, { signal: AbortSignal.timeout(10000) });
      if (!imgRes.ok) {
        console.warn(`[WishDelivery] Failed to download header image (${imgRes.status}): ${headerImageUrl}`);
        return null;
      }
      const ct = imgRes.headers.get('content-type');
      if (ct) mimeType = ct.split(';')[0].trim();
      if (mimeType.includes('jpeg') || mimeType.includes('jpg')) filename = 'header.jpg';
      const arr = await imgRes.arrayBuffer();
      buffer = Buffer.from(arr);
    }

    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mimeType);
    form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);

    const uploadRes = await fetch(`https://graph.facebook.com/v22.0/${phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(15000)
    });

    const uploadData: any = await uploadRes.json().catch(() => ({}));
    if (uploadRes.ok && uploadData?.id) {
      const mediaId = String(uploadData.id);
      headerMediaCache.set(cacheKey, { mediaId, expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
      console.log(`✅ [WishDelivery] Uploaded Meta template header media ID: ${mediaId} (${headerImageUrl})`);
      return mediaId;
    }

    console.warn(`[WishDelivery] Meta header media upload failed (${uploadRes.status}):`, uploadData);
    return null;
  } catch (err: any) {
    console.warn('[WishDelivery] Meta header media upload exception:', err?.message || err);
    return null;
  }
};

export const formatBangladeshPhone = (phone: string): string => {
  let cleaned = (phone || '').replace(/[\s\-\(\)]/g, '').trim();
  if (cleaned.startsWith('+')) {
    cleaned = cleaned.substring(1);
  } else if (cleaned.startsWith('01')) {
    cleaned = `88${cleaned}`;
  }
  return cleaned;
};

export const getOccasionImageUrl = (occasion: string): string => {
  const occ = (occasion || '').toLowerCase().trim();
  if (occ.includes('birth') || occ.includes('জন্মদিন')) {
    return 'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?fm=jpg&w=800&fit=max';
  }
  if (occ.includes('anniversary') || occ.includes('বিবাহ') || occ.includes('বার্ষিকী')) {
    return 'https://images.unsplash.com/photo-1518199266791-5375a83190b7?fm=jpg&w=800&fit=max';
  }
  if (occ.includes('eid') || occ.includes('ঈদ')) {
    return 'https://images.unsplash.com/photo-1585036156171-384164a8c675?fm=jpg&w=800&fit=max';
  }
  if (occ.includes('new') || occ.includes('বছর') || occ.includes('নববর্ষ') || occ.includes('year')) {
    return 'https://images.unsplash.com/photo-1467810563316-b5476525c0f9?fm=jpg&w=800&fit=max';
  }
  if (occ.includes('congrat') || occ.includes('অভিনন্দন') || occ.includes('সাফল্য')) {
    return 'https://images.unsplash.com/photo-1527529482837-4698179dc6ce?fm=jpg&w=800&fit=max';
  }
  if (occ.includes('love') || occ.includes('valentine') || occ.includes('ভালোবাসা')) {
    return 'https://images.unsplash.com/photo-1518199266791-5375a83190b7?fm=jpg&w=800&fit=max';
  }
  return 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?fm=jpg&w=800&fit=max';
};

export const getOccasionTitle = (occasion: string): string => {
  const occ = (occasion || '').toLowerCase().trim();
  if (occ.includes('birth') || occ.includes('জন্মদিন')) return 'শুভ জন্মদিন';
  if (occ.includes('anniversary') || occ.includes('বিবাহ') || occ.includes('বার্ষিকী')) return 'শুভ বিবাহ বার্ষিকী';
  if (occ.includes('eid') || occ.includes('ঈদ')) return 'ঈদ মোবারক';
  if (occ.includes('new') || occ.includes('বছর') || occ.includes('নববর্ষ')) return 'শুভ নববর্ষ';
  if (occ.includes('congrat') || occ.includes('অভিনন্দন')) return 'আন্তরিক অভিনন্দন';
  if (occ.includes('love') || occ.includes('ভালোবাসা')) return 'ভালোবাসা ও শুভেচ্ছা';
  return 'আন্তরিক শুভেচ্ছা ও শুভকামনা';
};

export const sendMetaWhatsAppImage = async (to: string, imageUrl: string, caption: string): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('[WishDelivery] Meta WhatsApp credentials missing');
    return false;
  }

  const formattedTo = formatBangladeshPhone(to);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: formattedTo,
          type: 'image',
          image: {
            link: imageUrl,
            caption: caption
          }
        }),
        signal: AbortSignal.timeout(15000)
      });

      const data = await response.json();
      if (!response.ok) {
        console.error(`[WishDelivery] Attempt ${attempt} error sending Meta image:`, data);
        if (attempt === 2) return false;
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.log(`✅ [WishDelivery] Meta Wish Image sent successfully to ${formattedTo}!`);
        return true;
      }
    } catch (error) {
      console.error(`[WishDelivery] Attempt ${attempt} network exception:`, error);
      if (attempt === 2) return false;
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  return false;
};

export const sendMetaWhatsAppText = async (to: string, text: string): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('[WishDelivery] Meta WhatsApp credentials missing');
    return false;
  }

  const formattedTo = formatBangladeshPhone(to);

  try {
    const response = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: formattedTo,
        type: 'text',
        text: { body: text }
      }),
      signal: AbortSignal.timeout(10000)
    });

    const data = await response.json();
    if (!response.ok) {
      console.error('[WishDelivery] Error sending Meta text message:', data);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[WishDelivery] Error sending Meta text message:', error);
    return false;
  }
};

export const getOccasionWishPhrase = (occasion: string): string => {
  const occ = (occasion || '').toLowerCase().trim();
  if (occ.includes('birth') || occ.includes('জন্মদিন')) return 'জন্মদিনের শুভেচ্ছা';
  if (occ.includes('anniversary') || occ.includes('বিবাহ') || occ.includes('বার্ষিকী')) return 'বিবাহবার্ষিকীর শুভেচ্ছা';
  if (occ.includes('eid') || occ.includes('ঈদ')) return 'ঈদের শুভেচ্ছা';
  if (occ.includes('new') || occ.includes('বছর') || occ.includes('নববর্ষ') || occ.includes('year')) return 'নতুন বছরের শুভেচ্ছা';
  if (occ.includes('congrat') || occ.includes('অভিনন্দন') || occ.includes('সাফল্য')) return 'অভিনন্দন';
  if (occ.includes('love') || occ.includes('valentine') || occ.includes('ভালোবাসা')) return 'ভালোবাসার শুভেচ্ছা';
  return 'শুভেচ্ছা';
};

export const sendMetaWhatsAppTemplate = async (
  to: string,
  templateName: string,
  parameters: string[],
  languageCode: string = 'bn',
  buttonUrlSlug?: string,
  headerImageUrl?: string,
  fallbackTextOnAsyncFailure?: string
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('[WishDelivery] Meta WhatsApp credentials missing');
    return false;
  }

  const formattedTo = formatBangladeshPhone(to);

  const components: any[] = [];

  if (headerImageUrl) {
    const mediaId = await getOrUploadMetaHeaderMediaId(headerImageUrl, phoneNumberId, token);
    components.push({
      type: 'header',
      parameters: [
        {
          type: 'image',
          image: mediaId ? { id: mediaId } : { link: headerImageUrl }
        }
      ]
    });
  }

  components.push({
    type: 'body',
    parameters: parameters.map(p => ({ type: 'text', text: sanitizeTemplateParam(p) }))
  });

  if (buttonUrlSlug) {
    components.push({
      type: 'button',
      sub_type: 'url',
      index: '0',
      parameters: [
        {
          type: 'text',
          text: sanitizeTemplateParam(buttonUrlSlug)
        }
      ]
    });
  }

  const languagesToTry = [languageCode];
  if (languageCode === 'bn') languagesToTry.push('en');
  else if (languageCode === 'en') languagesToTry.push('bn');

  let lastErrorData: any = null;
  let lastStatus = 0;
  let lastLang = languageCode;

  for (let langIdx = 0; langIdx < languagesToTry.length; langIdx++) {
    const lang = languagesToTry[langIdx];
    lastLang = lang;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(`https://graph.facebook.com/v22.0/${phoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: formattedTo,
            type: 'template',
            template: {
              name: templateName,
              language: { code: lang },
              components
            }
          }),
          signal: AbortSignal.timeout(10000)
        });

        const data: any = await response.json().catch(() => ({}));
        if (!response.ok) {
          lastErrorData = data;
          lastStatus = response.status;
          const errCode = data?.error?.code;
          console.warn(`[WishDelivery] Attempt ${attempt} template "${templateName}" (${lang}) error (${response.status}):`, data);

          // If translation/language not found (132001), switch immediately to alternate language
          if (errCode === 132001 && langIdx + 1 < languagesToTry.length) {
            break;
          }

          if (attempt === 2) {
            // Do not keep trying another language unless error was 132001
            ErrorLog.create({
              source: 'Backend',
              message: `Meta Template "${templateName}" (${lang}) failed (${response.status}) for ${formattedTo}`,
              stack: JSON.stringify(data),
              path: '/services/wishDeliveryService'
            }).catch(() => {});
            return false;
          }
          await new Promise(r => setTimeout(r, 800));
        } else {
          const wamid = data?.messages?.[0]?.id ? String(data.messages[0].id) : '';
          if (wamid && fallbackTextOnAsyncFailure) {
            pendingTemplateFallbacks.set(wamid, {
              to: formattedTo,
              templateName,
              fallbackText: fallbackTextOnAsyncFailure,
              expiresAt: Date.now() + 10 * 60 * 1000
            });
          }
          console.log(`✅ [WishDelivery] Meta Template "${templateName}" (${lang}) sent successfully to ${formattedTo}!${wamid ? ` (wamid: ${wamid})` : ''}`);
          return true;
        }
      } catch (error: any) {
        console.error(`[WishDelivery] Attempt ${attempt} network error for template "${templateName}" (${lang}):`, error);
        if (attempt === 2) {
          ErrorLog.create({
            source: 'Backend',
            message: `Meta Template "${templateName}" (${lang}) network error for ${formattedTo}`,
            stack: error?.message || String(error),
            path: '/services/wishDeliveryService'
          }).catch(() => {});
          return false;
        }
        await new Promise(r => setTimeout(r, 800));
      }
    }
  }

  if (lastErrorData) {
    ErrorLog.create({
      source: 'Backend',
      message: `Meta Template "${templateName}" (${lastLang}) failed (${lastStatus}) for ${formattedTo}`,
      stack: JSON.stringify(lastErrorData),
      path: '/services/wishDeliveryService'
    }).catch(() => {});
  }
  return false;
};

export const deliverWishCard = async (wish: IWish, senderName: string, senderWhatsApp?: string): Promise<boolean> => {
  if (!wish.recipientContact) {
    console.warn(`[WishDelivery] Wish ${wish._id} has no recipientContact`);
    return false;
  }

  const smartCardId = wish.smartCardId || wish._id.toString();
  const smartCardUrl = `https://smritilife.com/w/${smartCardId}`;
  const sender = (wish.cardData?.senderName || senderName || 'আপনার শুভাকাঙ্ক্ষী').trim();
  const wishPhrase = getOccasionWishPhrase(wish.occasion);

  // Short, clean wish notification with the interactive card link
  const recipientGreeting = (wish.recipientName && wish.recipientName !== 'প্রিয়জন')
    ? `প্রিয় ${wish.recipientName},\n`
    : '';
  const conciseMessage = `${recipientGreeting}🎉 ${sender} আপনাকে ${wishPhrase} জানিয়েছেন!\n\n👉 ${smartCardUrl}`;

  // 1. Deliver the wish: Try template first to bypass Meta 24-hour customer window
  const templateName = process.env.WHATSAPP_WISH_TEMPLATE_NAME || 'wish_card_notification';
  const templateLang = process.env.WHATSAPP_WISH_TEMPLATE_LANG || 'bn';
  const wishHeaderImageUrl = (
    process.env.WHATSAPP_WISH_HEADER_IMAGE_URL || 'https://smritilife.com/robot-icon.png'
  ).trim();

  // First try with Image Header + 2-param body + dynamic URL button
  let textDelivered = await sendMetaWhatsAppTemplate(
    wish.recipientContact,
    templateName,
    [sender, wishPhrase],
    templateLang,
    smartCardId,
    wishHeaderImageUrl || undefined
  );

  // Fallback A: without Image Header (in case template was modified without header)
  if (!textDelivered && wishHeaderImageUrl) {
    textDelivered = await sendMetaWhatsAppTemplate(
      wish.recipientContact,
      templateName,
      [sender, wishPhrase],
      templateLang,
      smartCardId
    );
  }

  // Fallback B: 3-param body format without button [sender, wishPhrase, smartCardUrl]
  if (!textDelivered) {
    textDelivered = await sendMetaWhatsAppTemplate(
      wish.recipientContact,
      templateName,
      [sender, wishPhrase, smartCardUrl],
      templateLang,
      undefined,
      wishHeaderImageUrl || undefined
    );
  }

  // If template delivery failed (e.g., template not yet created/approved on Meta), fallback to direct text
  if (!textDelivered) {
    console.log(`[WishDelivery] Template not delivered, attempting direct text message fallback for ${wish.recipientContact}`);
    textDelivered = await sendMetaWhatsAppText(wish.recipientContact, conciseMessage);
  }

  console.log(`[WishDelivery] Final wish delivery status to ${wish.recipientContact}: ${textDelivered}`);

  // 2. Confirm to sender
  if (textDelivered && senderWhatsApp) {
    const occasionTitle = getOccasionTitle(wish.occasion);
    await sendMetaWhatsAppText(
      senderWhatsApp,
      `✅ আসসালামু আলাইকুম! ${wish.recipientContact} নম্বরে আপনার নির্ধারিত ${occasionTitle} কার্ডটি সফলভাবে পৌঁছে দেওয়া হয়েছে।`
    );
  }

  return textDelivered;
};
