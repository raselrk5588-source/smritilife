import User, { IUser, IEmergencyContact } from '../models/User';
import SosAlert, { ISosAlert, ISosContactNotification } from '../models/SosAlert';
import { sendMetaWhatsAppMessage } from '../controllers/whatsappController';
import { sendMetaWhatsAppTemplate } from './wishDeliveryService';
import { triggerAwajSosVoiceCalls } from './voiceCallService';
import { normalizeMobile } from '../utils/subscriptionHelper';

export interface TriggerSosParams {
  userId: string;
  source: 'whatsapp' | 'web';
  latitude?: number;
  longitude?: number;
  address?: string;
  note?: string;
}

export interface TriggerSosResult {
  success: boolean;
  alertId?: string;
  contactsNotifiedCount: number;
  callsPlacedCount: number;
  totalContacts: number;
  contacts: ISosContactNotification[];
  message: string;
}

/**
 * Triggers an SOS Emergency Alert for a user.
 * - Collects user info, blood group, medical notes, GPS coordinates
 * - Sends urgent WhatsApp alerts to all saved emergency contacts
 * - Logs the alert in database
 */
export async function triggerSosAlert(params: TriggerSosParams): Promise<TriggerSosResult> {
  const { userId, source, latitude, longitude, address, note } = params;

  const user = await User.findById(userId);
  if (!user) {
    return {
      success: false,
      contactsNotifiedCount: 0,
      callsPlacedCount: 0,
      totalContacts: 0,
      contacts: [],
      message: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।'
    };
  }

  const userPhone = user.whatsapp || user.mobile || '';
  const userName = user.name || 'স্মৃতি ব্যবহারকারী';
  const bloodGroup = user.bloodGroup || '';
  const medicalNotes = user.medicalNotes || '';
  const contacts = user.emergencyContacts || [];

  // Prevent duplicate SOS dispatches within 15 seconds for the same user
  const recentAlert = await SosAlert.findOne({
    userId: user._id,
    createdAt: { $gte: new Date(Date.now() - 15 * 1000) }
  });
  if (recentAlert) {
    console.log(`[SOS] Duplicate SOS trigger suppressed for user ${userId} within 15s`);
    const prevCallsCount = (recentAlert.emergencyContactsNotified || []).filter(c => c.callStatus === 'sent').length;
    return {
      success: true,
      alertId: recentAlert._id.toString(),
      contactsNotifiedCount: recentAlert.emergencyContactsNotified?.length || 0,
      callsPlacedCount: prevCallsCount,
      totalContacts: contacts.length,
      contacts: recentAlert.emergencyContactsNotified || [],
      message: '🚨 জরুরি অ্যালার্ট ইতিমধ্যে পাঠানো হয়েছে।'
    };
  }

  // Generate Google Maps URL if coordinates provided
  let mapUrl = '';
  if (latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null) {
    mapUrl = `https://maps.google.com/?q=${latitude},${longitude}`;
  }

  const notifications: ISosContactNotification[] = [];
  let notifiedCount = 0;

  // Format emergency message for contacts
  const buildContactAlertMessage = (contactName: string) => {
    const now = new Date();
    const formattedDateTime = now.toLocaleDateString('bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) + ' | ' + now.toLocaleTimeString('bn-BD', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

    let locationText = mapUrl;
    if (!locationText) {
      if (address) {
        locationText = address;
      } else if (user.district) {
        locationText = `${user.district}, বাংলাদেশ`;
      } else {
        locationText = 'অবস্থান পাওয়া যায়নি (ডিভাইস জিপিএস অফ ছিল)';
      }
    }

    let msg = `🚨 *SMRITILIFE SOS EMERGENCY ALERT*\n\n`;
    msg += `👤 *সাহায্য প্রার্থীর তথ্য:*\nনাম: *${userName}*\nমোবাইল: *${userPhone}*\n\n`;
    msg += `⚠️ *তিনি বর্তমানে জরুরি পরিস্থিতিতে রয়েছেন। তাঁর দ্রুত আপনার সাহায্য প্রয়োজন। অনুগ্রহ করে দ্রুত তাঁর সঙ্গে যোগাযোগ করুন।*\n\n`;
    msg += `📍 *বর্তমান অবস্থান:*\n${locationText}\n\n`;
    if (bloodGroup) {
      msg += `🩸 *রক্তের গ্রুপ:* ${bloodGroup}\n`;
    }
    if (medicalNotes) {
      msg += `🩺 *মেডিকেল নোট:* ${medicalNotes}\n`;
    }
    if (note && note.trim() && !/^(?:sos|এসওএস|বাঁচাও|বাচাও|বাঁচান|বাচান|bachao|help|help\s*me|হেল্প|সাহায্য)[!.\s\?।]*$/i.test(note.trim())) {
      msg += `📝 *বার্তা:* "${note.trim()}"\n`;
    }
    if (bloodGroup || medicalNotes || (note && note.trim() && !/^(?:sos|এসওএস|বাঁচাও|বাচাও|বাঁচান|বাচান|bachao|help|help\s*me|হেল্প|সাহায্য)[!.\s\?।]*$/i.test(note.trim()))) {
      msg += `\n`;
    }
    msg += `🕒 *SOS পাঠানোর সময়:* ${formattedDateTime}\n\n`;
    msg += `_SmritiLife Emergency Alert_`;

    return msg;
  };

  // Deduplicate contact phone numbers before dispatching
  const uniqueContacts: Array<{ name: string; phone: string }> = [];
  const dispatchedPhones = new Set<string>();
  for (const contact of contacts) {
    const cleanPhone = normalizeMobile(contact.phone);
    if (!cleanPhone || dispatchedPhones.has(cleanPhone)) continue;
    dispatchedPhones.add(cleanPhone);
    uniqueContacts.push({ name: contact.name, phone: cleanPhone });
  }

  // Cooldown check: avoid duplicate outbound voice calls within 60s for the same user
  const recentCallAlert = await SosAlert.findOne({
    userId: user._id,
    createdAt: { $gte: new Date(Date.now() - 60 * 1000) },
    'emergencyContactsNotified.callStatus': 'sent'
  }).select('_id').lean();

  const shouldPlaceVoiceCalls = uniqueContacts.length > 0 && !recentCallAlert;
  const locationHint = address || (user.district ? `${user.district}` : undefined);

  // Dispatch WhatsApp alerts AND AwajDigital SOS Voice Calls in parallel for minimum latency!
  const sosTemplateName = process.env.WHATSAPP_SOS_TEMPLATE_NAME || 'smriti_sos_emergency';
  const sosTemplateLang = process.env.WHATSAPP_SOS_TEMPLATE_LANG || 'en';
  const sosHeaderImageUrl =
    (process.env.WHATSAPP_SOS_HEADER_IMAGE_URL || 'https://smritilife.com/robot-icon.png').trim();

  const normalizedUserDigits = normalizeMobile(userPhone) || userPhone.replace(/\D/g, '');
  const buttonPhoneSlug = normalizedUserDigits.startsWith('88')
    ? normalizedUserDigits
    : normalizedUserDigits.startsWith('01')
      ? `88${normalizedUserDigits}`
      : normalizedUserDigits;
  const displayUserPhone = buttonPhoneSlug ? `+${buttonPhoneSlug}` : (userPhone || 'উপলব্ধ নয়');

  const locationParam = (() => {
    if (address && mapUrl) return `${address} (${mapUrl})`;
    if (mapUrl) return mapUrl;
    if (address) return address;
    if (user.district) return `${user.district}, বাংলাদেশ`;
    return 'লোকেশন দেওয়া হয়নি';
  })();

  const sosNow = new Date();
  const templateTimeParam =
    sosNow.toLocaleDateString('bn-BD', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) +
    ', ' +
    sosNow.toLocaleTimeString('bn-BD', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });

  const extraInfoParts: string[] = [];
  if (bloodGroup) extraInfoParts.push(`রক্তের গ্রুপ: ${bloodGroup}`);
  if (medicalNotes) extraInfoParts.push(medicalNotes);
  if (
    note &&
    note.trim() &&
    !/^(?:sos|এসওএস|বাঁচাও|বাচাও|বাঁচান|বাচান|bachao|help|help\s*me|হেল্প|সাহায্য)[!.\s\?।]*$/i.test(note.trim())
  ) {
    extraInfoParts.push(note.trim());
  }
  const extraInfoParam = extraInfoParts.length > 0 ? extraInfoParts.join(' | ') : 'জরুরি সাহায্য প্রয়োজন';
  const templateBodyParams = [userName, displayUserPhone, locationParam, extraInfoParam, templateTimeParam];

  const whatsappPromise = (async () => {
    for (const contact of uniqueContacts) {
      const alertText = buildContactAlertMessage(contact.name);
      try {
        // 1. Try Meta Utility Template first (bypasses 24-hour customer window)
        // First with Image Header + Dynamic Call URL Button, then without Image Header if needed
        let sent = false;
        if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
          sent = await sendMetaWhatsAppTemplate(
            contact.phone,
            sosTemplateName,
            templateBodyParams,
            sosTemplateLang,
            buttonPhoneSlug || undefined,
            sosHeaderImageUrl || undefined
          );
          if (!sent && sosHeaderImageUrl) {
            sent = await sendMetaWhatsAppTemplate(
              contact.phone,
              sosTemplateName,
              templateBodyParams,
              sosTemplateLang,
              buttonPhoneSlug || undefined
            );
          }
        }

        // 2. Fallback to direct WhatsApp text if template is pending approval or fails
        if (!sent) {
          sent = await sendMetaWhatsAppMessage(contact.phone, alertText);
        }

        if (sent) {
          notifications.push({
            name: contact.name,
            phone: contact.phone,
            status: 'sent'
          });
          notifiedCount++;
        } else {
          notifications.push({
            name: contact.name,
            phone: contact.phone,
            status: 'failed',
            error: 'WhatsApp dispatch failed'
          });
        }
      } catch (err: any) {
        notifications.push({
          name: contact.name,
          phone: contact.phone,
          status: 'failed',
          error: err.message || 'Unknown error'
        });
      }
    }
  })();

  const voiceCallPromise = shouldPlaceVoiceCalls
    ? triggerAwajSosVoiceCalls({
        phones: uniqueContacts.map(c => c.phone),
        userName,
        userPhone,
        locationHint,
        note
      }).catch(err => ({
        success: false,
        calledPhones: [] as string[],
        failedPhones: uniqueContacts.map(c => c.phone),
        reason: err?.message || 'voice_call_exception'
      }))
    : Promise.resolve({
        success: false,
        calledPhones: [] as string[],
        failedPhones: [] as string[],
        reason: recentCallAlert ? 'cooldown_60s' : 'no_contacts'
      });

  const [, voiceCallResult] = await Promise.all([whatsappPromise, voiceCallPromise]);

  const calledSet = new Set(voiceCallResult.calledPhones || []);
  const failedCallSet = new Set(voiceCallResult.failedPhones || []);
  let callsPlacedCount = 0;

  for (const notif of notifications) {
    if (calledSet.has(notif.phone)) {
      notif.callStatus = 'sent';
      callsPlacedCount++;
    } else if (failedCallSet.has(notif.phone)) {
      notif.callStatus = 'failed';
      notif.callError = voiceCallResult.reason || 'call_failed';
    } else {
      notif.callStatus = 'skipped';
    }
  }

  // Create SOS Alert Record
  const alert = await SosAlert.create({
    userId: user._id,
    userName,
    userPhone,
    source,
    location: {
      latitude,
      longitude,
      address,
      mapUrl
    },
    note,
    bloodGroup,
    medicalNotes,
    emergencyContactsNotified: notifications,
    status: 'active'
  });

  let summaryMessage = '🚨 আপনার কোনো জরুরি কন্টাক্ট সেভ করা নেই। অবিলম্বে জাতীয় জরুরি সেবা ৯৯৯ এ কল করুন!';
  if (contacts.length > 0) {
    if (callsPlacedCount > 0) {
      summaryMessage = `🚨 আপনার SOS সতর্কবার্তা ${notifiedCount} জন জরুরি কন্টাক্টকে হোয়াটসঅ্যাপে এবং ${callsPlacedCount} জনকে সরাসরি ভয়েস কলের মাধ্যমে পাঠানো হয়েছে!`;
    } else {
      summaryMessage = `🚨 আপনার SOS সতর্কবার্তা ${notifiedCount} জন জরুরি কন্টাক্টকে পাঠানো হয়েছে!`;
    }
  }

  return {
    success: true,
    alertId: alert._id.toString(),
    contactsNotifiedCount: notifiedCount,
    callsPlacedCount,
    totalContacts: contacts.length,
    contacts: notifications,
    message: summaryMessage
  };
}

/**
 * Update user's emergency profile (emergency contacts, blood group, medical notes)
 */
export async function updateEmergencyProfile(
  userId: string,
  data: {
    bloodGroup?: string;
    emergencyContacts?: IEmergencyContact[];
    medicalNotes?: string;
  }
): Promise<{ success: boolean; user?: IUser; message: string }> {
  const user = await User.findById(userId);
  if (!user) {
    return { success: false, message: 'User not found' };
  }

  if (data.bloodGroup !== undefined) {
    user.bloodGroup = String(data.bloodGroup).trim();
  }
  if (data.medicalNotes !== undefined) {
    user.medicalNotes = String(data.medicalNotes).trim();
  }
  if (Array.isArray(data.emergencyContacts)) {
    // Validate and clean contacts (limit to max 5)
    const cleaned = data.emergencyContacts
      .slice(0, 5)
      .map(c => ({
        name: String(c.name || '').trim(),
        phone: normalizeMobile(String(c.phone || '')),
        relation: String(c.relation || 'অভিভাবক').trim()
      }))
      .filter(c => c.name && /^01[3-9]\d{8}$/.test(c.phone));

    user.emergencyContacts = cleaned;
  }

  await user.save();
  return { success: true, user, message: 'জরুরি কন্টাক্ট ও মেডিকেল তথ্য সফলভাবে আপডেট হয়েছে।' };
}

/**
 * Resolves an active SOS alert ("I am safe now")
 */
export async function resolveSosAlert(userId: string, alertId?: string): Promise<boolean> {
  const query: any = { userId, status: 'active' };
  if (alertId) {
    query._id = alertId;
  }

  const activeAlerts = await SosAlert.find(query);
  if (activeAlerts.length === 0) return false;

  for (const alert of activeAlerts) {
    alert.status = 'resolved';
    alert.resolvedAt = new Date();
    await alert.save();

    // Notify contacts that the user is now safe
    const user = await User.findById(userId);
    const safeText = `✅ *আপডেট: আপনার প্রিয়জন ${alert.userName} এখন নিরাপদ!* 🤲\n\nস্মৃতি লাইফ থেকে প্রেরিত পূর্ববর্তী জরুরি অ্যালার্টটি সম্পন্ন হয়েছে। সাথে থাকার জন্য ধন্যবাদ।`;
    for (const c of alert.emergencyContactsNotified) {
      if (c.status === 'sent') {
        try {
          await sendMetaWhatsAppMessage(c.phone, safeText);
        } catch (_) {}
      }
    }
  }

  return true;
}
