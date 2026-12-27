import User, { IUser, IEmergencyContact } from '../models/User';
import SosAlert, { ISosAlert, ISosContactNotification } from '../models/SosAlert';
import { sendMetaWhatsAppMessage } from '../controllers/whatsappController';
import { sendMetaWhatsAppTemplate } from './wishDeliveryService';
import { triggerAwajSosVoiceCalls } from './voiceCallService';
import { normalizeMobile } from '../utils/subscriptionHelper';

interface PendingSosContactCall {
  alertId: string;
  contactName: string;
  contactPhone: string;
  userName: string;
  userPhone: string;
  senderWhatsApp?: string;
  locationHint?: string;
  note?: string;
  timer: NodeJS.Timeout;
  createdAt: number;
}

// Tracks emergency contacts who received an SOS WhatsApp message and are awaiting response
// Keyed by normalized 11-digit BD mobile (e.g. "01711000000")
const pendingSosCalls = new Map<string, PendingSosContactCall>();

const SOS_CALL_DELAY_SECONDS = Math.max(15, Number(process.env.SOS_CALL_DELAY_SECONDS || 120));

/**
 * Called whenever ANY incoming WhatsApp message/button arrives from a phone number.
 * If that number has a pending SOS voice call escalation, cancels the outbound call,
 * marks it acknowledged in MongoDB, and notifies both the contact and the SOS sender.
 */
export async function acknowledgeSosContactResponse(fromPhone: string): Promise<boolean> {
  const normalized = normalizeMobile(fromPhone);
  if (!normalized) return false;

  const pending = pendingSosCalls.get(normalized);
  if (pending) {
    clearTimeout(pending.timer);
    pendingSosCalls.delete(normalized);
  }

  // Also check MongoDB so acknowledgement works even after a server restart
  const dbAlert = await SosAlert.findOne({
    status: 'active',
    emergencyContactsNotified: {
      $elemMatch: {
        phone: normalized,
        callStatus: 'pending'
      }
    }
  }).sort({ createdAt: -1 });

  if (!pending && !dbAlert) return false;

  const alertId = pending?.alertId || dbAlert!._id.toString();
  const dbContact = dbAlert?.emergencyContactsNotified?.find((c) => normalizeMobile(c.phone) === normalized);
  const contactName = pending?.contactName || dbContact?.name || 'জরুরি কন্টাক্ট';
  const contactPhone = pending?.contactPhone || dbContact?.phone || normalized;
  const userName = pending?.userName || dbAlert?.userName || 'আপনার প্রিয়জন';
  const userPhone = pending?.userPhone || dbAlert?.userPhone || '';

  let senderWhatsApp = pending?.senderWhatsApp;
  if (!senderWhatsApp && dbAlert?.userId) {
    const senderUser = await User.findById(dbAlert.userId).select('whatsapp mobile').lean().catch(() => null);
    senderWhatsApp = (senderUser as any)?.whatsapp || (senderUser as any)?.mobile || userPhone;
  }

  console.log(
    `✅ [SOS-Escalation] Contact ${contactName} (${normalized}) responded on WhatsApp -> Cancelled pending Awaj voice call (Alert ${alertId})`
  );

  // Atomically update SosAlert record in DB
  await SosAlert.updateOne(
    { _id: alertId, 'emergencyContactsNotified.phone': contactPhone, 'emergencyContactsNotified.callStatus': 'pending' },
    {
      $set: {
        'emergencyContactsNotified.$.callStatus': 'skipped',
        'emergencyContactsNotified.$.callError': 'contact_responded_whatsapp'
      }
    }
  ).catch((err) => console.warn('[SOS-Escalation] Failed to update acknowledged status:', err?.message || err));

  // Confirm to the emergency contact
  sendMetaWhatsAppMessage(
    fromPhone,
    `✅ ধন্যবাদ ${contactName}! *${userName}*-এর SOS সতর্কবার্তায় আপনার সাড়া পাওয়া গেছে (তাই আপনার ফোনে জরুরি কল বন্ধ করা হয়েছে)।\n\n📞 অনুগ্রহ করে দ্রুত *${userName}* (${userPhone})-এর সাথে যোগাযোগ করুন।`
  ).catch(() => {});

  // Notify the SOS sender that this emergency contact responded
  if (senderWhatsApp) {
    sendMetaWhatsAppMessage(
      senderWhatsApp,
      `✅ *SOS আপডেট:* আপনার জরুরি কন্টাক্ট *${contactName}* (${contactPhone}) আপনার SOS বার্তায় সাড়া দিয়েছেন!`
    ).catch(() => {});
  }

  return true;
}

const dispatchSinglePendingSosCall = async (entry: {
  alertId: string;
  contactName: string;
  contactPhone: string;
  userName: string;
  userPhone: string;
  senderWhatsApp?: string;
  locationHint?: string;
  note?: string;
}): Promise<void> => {
  const key = normalizeMobile(entry.contactPhone);
  const existing = pendingSosCalls.get(key);
  if (existing) {
    clearTimeout(existing.timer);
    pendingSosCalls.delete(key);
  }

  // Atomic claim in MongoDB so the call never fires twice (timer + poller + restart safe)
  const claimed = await SosAlert.findOneAndUpdate(
    {
      _id: entry.alertId,
      status: 'active',
      emergencyContactsNotified: {
        $elemMatch: {
          phone: entry.contactPhone,
          callStatus: 'pending'
        }
      }
    },
    {
      $set: { 'emergencyContactsNotified.$.callStatus': 'calling' }
    },
    { new: true }
  );

  if (!claimed) {
    return;
  }

  console.log(
    `📞 [SOS-Escalation] No WhatsApp response from ${entry.contactName} (${key}) after ${SOS_CALL_DELAY_SECONDS}s -> Placing Awaj SOS voice call (Alert ${entry.alertId})`
  );

  try {
    const callResult = await triggerAwajSosVoiceCalls({
      alertId: entry.alertId,
      phones: [entry.contactPhone],
      userName: entry.userName,
      userPhone: entry.userPhone,
      locationHint: entry.locationHint,
      note: entry.note
    });

    const normalizedCalled = (callResult.calledPhones || []).map((p) => normalizeMobile(p));
    const wasCalled = callResult.success && (normalizedCalled.includes(key) || (callResult.calledPhones || []).includes(entry.contactPhone));

    await SosAlert.updateOne(
      { _id: entry.alertId, 'emergencyContactsNotified.phone': entry.contactPhone },
      {
        $set: {
          'emergencyContactsNotified.$.callStatus': wasCalled ? 'sent' : 'failed',
          'emergencyContactsNotified.$.callError': wasCalled ? undefined : (callResult.reason || 'call_failed')
        }
      }
    ).catch(() => {});

    if (wasCalled) {
      console.log(`✅ [SOS-Escalation] Awaj SOS voice call placed to ${entry.contactName} (${key}) via ${callResult.deliveryMethod}`);
      let senderWhatsApp = entry.senderWhatsApp;
      if (!senderWhatsApp && claimed.userId) {
        const senderUser = await User.findById(claimed.userId).select('whatsapp mobile').lean().catch(() => null);
        senderWhatsApp = (senderUser as any)?.whatsapp || (senderUser as any)?.mobile || entry.userPhone;
      }
      if (senderWhatsApp && normalizeMobile(senderWhatsApp) !== key) {
        const minsLabel = SOS_CALL_DELAY_SECONDS >= 60
          ? `${Math.round(SOS_CALL_DELAY_SECONDS / 60)} মিনিটের`
          : `${SOS_CALL_DELAY_SECONDS} সেকেন্ডের`;
        sendMetaWhatsAppMessage(
          senderWhatsApp,
          `📞 *SOS কল আপডেট:* ${minsLabel} মধ্যে কোনো সাড়া না পাওয়ায় আপনার জরুরি কন্টাক্ট *${entry.contactName}* (${entry.contactPhone})-এর ফোনে স্বয়ংক্রিয়ভাবে জরুরি ভয়েস কল পাঠানো হয়েছে!`
        ).catch(() => {});
      }
    } else {
      console.error(`❌ [SOS-Escalation] Awaj SOS voice call FAILED for ${entry.contactName} (${key}): ${callResult.reason}`);
    }
  } catch (err: any) {
    console.error(`[SOS-Escalation] Delayed Awaj call error for ${key}:`, err?.message || err);
    await SosAlert.updateOne(
      { _id: entry.alertId, 'emergencyContactsNotified.phone': entry.contactPhone },
      {
        $set: {
          'emergencyContactsNotified.$.callStatus': 'failed',
          'emergencyContactsNotified.$.callError': err?.message || 'call_exception'
        }
      }
    ).catch(() => {});
  }
};

function schedulePendingSosVoiceCall(
  entry: Omit<PendingSosContactCall, 'timer' | 'createdAt'>,
  extraDelayMs: number = 0
): void {
  const key = normalizeMobile(entry.contactPhone);
  if (!key) return;

  const existing = pendingSosCalls.get(key);
  if (existing) {
    clearTimeout(existing.timer);
    pendingSosCalls.delete(key);
  }

  const delayMs = SOS_CALL_DELAY_SECONDS * 1000 + Math.max(0, extraDelayMs);
  const timer = setTimeout(() => {
    dispatchSinglePendingSosCall(entry).catch((err) => {
      console.error('[SOS-Escalation] Timer dispatch error:', err?.message || err);
    });
  }, delayMs);

  pendingSosCalls.set(key, {
    ...entry,
    timer,
    createdAt: Date.now()
  });
}

/**
 * MongoDB-backed poller invoked every 15s by reminderScheduler.
 * Guarantees pending 2-minute SOS calls fire even if the server restarts/redeploys.
 */
export async function processDuePendingSosCalls(): Promise<void> {
  try {
    const dueAlerts = await SosAlert.find({
      status: 'active',
      pendingCallAt: { $lte: new Date() },
      'emergencyContactsNotified.callStatus': 'pending'
    }).limit(10);

    let dispatchedInTick = 0;
    for (const alert of dueAlerts) {
      const locationHint = alert.location?.address || undefined;
      for (const c of alert.emergencyContactsNotified) {
        if (c.callStatus === 'pending') {
          if (dispatchedInTick > 0) {
            await new Promise((r) => setTimeout(r, 2500));
          }
          await dispatchSinglePendingSosCall({
            alertId: alert._id.toString(),
            contactName: c.name,
            contactPhone: c.phone,
            userName: alert.userName,
            userPhone: alert.userPhone,
            locationHint,
            note: alert.note
          });
          dispatchedInTick++;
        }
      }
    }
  } catch (err: any) {
    console.warn('[SOS-Escalation] processDuePendingSosCalls error:', err?.message || err);
  }
}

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
        let templateDelivered = false;
        if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
          templateDelivered = await sendMetaWhatsAppTemplate(
            contact.phone,
            sosTemplateName,
            templateBodyParams,
            sosTemplateLang,
            buttonPhoneSlug || undefined,
            sosHeaderImageUrl || undefined,
            alertText
          );
          if (!templateDelivered && sosHeaderImageUrl) {
            templateDelivered = await sendMetaWhatsAppTemplate(
              contact.phone,
              sosTemplateName,
              templateBodyParams,
              sosTemplateLang,
              buttonPhoneSlug || undefined,
              undefined,
              alertText
            );
          }
          sent = templateDelivered;
        }

        // 2. Fallback to direct WhatsApp text if template is pending approval or fails
        if (!sent) {
          sent = await sendMetaWhatsAppMessage(contact.phone, alertText);
        }

        if (sent) {
          notifications.push({
            name: contact.name,
            phone: contact.phone,
            status: 'sent',
            templateDelivered
          });
          notifiedCount++;
        } else {
          notifications.push({
            name: contact.name,
            phone: contact.phone,
            status: 'failed',
            templateDelivered: false,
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

  // 1. Send SOS WhatsApp alerts first to all emergency contacts
  await whatsappPromise;

  // 2. If WhatsApp delivery FAILED for any contact, call those failed contacts immediately.
  //    For contacts who RECEIVED the WhatsApp alert, wait SOS_CALL_DELAY_SECONDS (default 60s)
  //    and place an AwajDigital SOS voice call ONLY if they do NOT respond on WhatsApp!
  const failedWhatsAppPhones = notifications
    .filter((n) => n.status === 'failed')
    .map((n) => n.phone);

  let callsPlacedCount = 0;
  if (shouldPlaceVoiceCalls && failedWhatsAppPhones.length > 0) {
    const immediateCallResult = await triggerAwajSosVoiceCalls({
      phones: failedWhatsAppPhones,
      userName,
      userPhone,
      locationHint,
      note
    }).catch((err) => ({
      success: false,
      calledPhones: [] as string[],
      failedPhones: failedWhatsAppPhones,
      reason: err?.message || 'voice_call_exception'
    }));

    const calledSet = new Set(immediateCallResult.calledPhones || []);
    const failedCallSet = new Set(immediateCallResult.failedPhones || []);
    for (const notif of notifications) {
      if (calledSet.has(notif.phone)) {
        notif.callStatus = 'sent';
        callsPlacedCount++;
      } else if (failedCallSet.has(notif.phone)) {
        notif.callStatus = 'failed';
        notif.callError = immediateCallResult.reason || 'call_failed';
      }
    }
  }

  for (const notif of notifications) {
    if (!notif.callStatus) {
      notif.callStatus = shouldPlaceVoiceCalls ? 'pending' : 'skipped';
    }
  }

  // Create SOS Alert Record (with MongoDB-backed pendingCallAt so 5-min escalation survives restarts)
  const hasPendingCalls = shouldPlaceVoiceCalls && notifications.some((n) => n.callStatus === 'pending');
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
    status: 'active',
    pendingCallAt: hasPendingCalls ? new Date(Date.now() + SOS_CALL_DELAY_SECONDS * 1000) : undefined
  });

  // Schedule delayed AwajDigital voice calls ONLY for contacts who received WhatsApp and haven't responded yet
  // Stagger each contact by 3 seconds so AwajDigital's 1 req/sec rate limit (HTTP 429) is never hit!
  if (shouldPlaceVoiceCalls) {
    const senderWhatsApp = user.whatsapp || user.mobile;
    let staggerIdx = 0;
    for (const notif of notifications) {
      if (notif.status === 'sent') {
        schedulePendingSosVoiceCall(
          {
            alertId: alert._id.toString(),
            contactName: notif.name,
            contactPhone: notif.phone,
            userName,
            userPhone,
            senderWhatsApp,
            locationHint,
            note
          },
          staggerIdx * 3000
        );
        staggerIdx++;
      }
    }
  }

  const delayLabelBn =
    SOS_CALL_DELAY_SECONDS >= 60
      ? `${Math.round(SOS_CALL_DELAY_SECONDS / 60)} মিনিটের`
      : `${SOS_CALL_DELAY_SECONDS} সেকেন্ডের`;

  let summaryMessage = '🚨 আপনার কোনো জরুরি কন্টাক্ট সেভ করা নেই। অবিলম্বে জাতীয় জরুরি সেবা ৯৯৯ এ কল করুন!';
  if (contacts.length > 0) {
    if (notifiedCount > 0 && shouldPlaceVoiceCalls) {
      summaryMessage = `🚨 আপনার SOS সতর্কবার্তা ${notifiedCount} জন জরুরি কন্টাক্টকে হোয়াটসঅ্যাপে পাঠানো হয়েছে!\n\n📞 আগামী ${delayLabelBn} মধ্যে যেসব নম্বর থেকে সাড়া আসবে না, তাদের ফোনে স্বয়ংক্রিয়ভাবে জরুরি ভয়েস কল চলে যাবে।`;
    } else if (callsPlacedCount > 0) {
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
    // Cancel any pending 5-min outbound SOS calls for this alert
    for (const c of alert.emergencyContactsNotified) {
      const key = normalizeMobile(c.phone);
      const pending = pendingSosCalls.get(key);
      if (pending && pending.alertId === alert._id.toString()) {
        clearTimeout(pending.timer);
        pendingSosCalls.delete(key);
      }
      if (c.callStatus === 'pending') {
        c.callStatus = 'skipped';
        c.callError = 'user_marked_safe';
      }
    }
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
