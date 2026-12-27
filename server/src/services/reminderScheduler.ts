import mongoose from 'mongoose';
import Reminder from '../models/Reminder';
import Wish from '../models/Wish';
import User from '../models/User';
import Contact from '../models/Contact';
import SpecialDate from '../models/SpecialDate';
import { deliverWishCard, sendMetaWhatsAppTemplate, getOccasionImageUrl, getOccasionTitle } from './wishDeliveryService';
import { formatTime12Hour } from './aiWhatsAppService';
import { sendMetaWhatsAppButtons, userReminderState, userSpecialDateWishPromptState } from '../controllers/whatsappController';
import { getRamadanTimes, RAMADAN_DUAS } from './ramadanService';
import { sendMeetingPreReminder, sendMeetingFinalAlert } from './meetingService';
import Pregnancy from '../models/Pregnancy';
import { computePregnancyStats } from './pregnancyService';
import { enToBnDigits } from './expenseService';
import { triggerAwajAlarmVoiceCall } from './voiceCallService';
import { processDuePendingSosCalls } from './sosService';
import Debt from '../models/Debt';
import { sendDebtPaymentReminder } from './debtService';

export interface ActiveAlarmRinger {
  reminderId: string;
  userId: string;
  phone: string;
  callPhone?: string;
  userName?: string;
  honorific?: string;
  title: string;
  isSehri: boolean;
  ringCount: number;
  maxRings: number;
  nextRingAt: number;
  awaitingFinalCall?: boolean;
  isProcessing?: boolean;
}

export interface PendingFinalCallCheck {
  reminderId: string;
  userId: string;
  phone: string;
  callPhone: string;
  userName?: string;
  honorific?: string;
  title: string;
  isMeeting: boolean;
  category?: string;
  triggerCallAt: number;
  isProcessing?: boolean;
}

export const activeAlarmRingers = new Map<string, ActiveAlarmRinger>();
export const pendingFinalCallChecks = new Map<string, PendingFinalCallCheck>();

export const hasActiveAlarmOrCall = (idOrPhone: string): boolean => {
  for (const val of activeAlarmRingers.values()) {
    if (val.reminderId === idOrPhone || val.userId === idOrPhone || val.phone === idOrPhone || val.callPhone === idOrPhone) {
      return true;
    }
  }
  for (const val of pendingFinalCallChecks.values()) {
    if (val.reminderId === idOrPhone || val.userId === idOrPhone || val.phone === idOrPhone || val.callPhone === idOrPhone) {
      return true;
    }
  }
  return false;
};

export const cancelAlarmRinger = (idOrPhone: string) => {
  for (const [key, val] of activeAlarmRingers.entries()) {
    if (
      val.reminderId === idOrPhone ||
      val.userId === idOrPhone ||
      val.phone === idOrPhone ||
      val.callPhone === idOrPhone ||
      key === idOrPhone
    ) {
      activeAlarmRingers.delete(key);
      console.log(`[AlarmRinger] Alarm ringer & pending voice call cancelled for reminder ${val.reminderId} / user ${val.userId}`);
    }
  }
  for (const [key, val] of pendingFinalCallChecks.entries()) {
    if (
      val.reminderId === idOrPhone ||
      val.userId === idOrPhone ||
      val.phone === idOrPhone ||
      val.callPhone === idOrPhone ||
      key === idOrPhone
    ) {
      pendingFinalCallChecks.delete(key);
      console.log(`[AlarmRinger] Pending final-reminder call cancelled (user responded) for reminder ${val.reminderId} / user ${val.userId}`);
    }
  }
};

// Send message via Meta WhatsApp API
const sendWhatsAppAlert = async (to: string, message: string) => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('[ReminderScheduler] WhatsApp credentials missing');
    return false;
  }

  // Ensure phone number format (e.g. 88018...)
  let formattedTo = to.trim();
  if (formattedTo.startsWith('+')) {
    formattedTo = formattedTo.substring(1);
  } else if (formattedTo.startsWith('01')) {
    formattedTo = `88${formattedTo}`;
  }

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
        text: { body: message }
      }),
      signal: AbortSignal.timeout(10000)
    });

    const data = await response.json();
    if (!response.ok) {
      console.error('[ReminderScheduler] Error sending reminder:', data);
      return false;
    }

    console.log(`✅ [ReminderScheduler] Alert sent successfully to ${formattedTo}: "${message}"`);
    return true;
  } catch (error) {
    console.error('[ReminderScheduler] Fetch error:', error);
    return false;
  }
};

export const startReminderScheduler = () => {
  console.log('⏰ Starting Smriti Reminder Scheduler (Clock-aligned to exact :00 minute boundaries)...');

  const checkAndDispatchReminders = async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      // Current Bangladesh Time (Asia/Dhaka)
      const now = new Date();
      const dhakaTimeStr = now.toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Dhaka',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit'
      }); // Format: "HH:mm" e.g. "12:15"

      const dhakaDateStr = now.toLocaleDateString('en-CA', {
        timeZone: 'Asia/Dhaka'
      }); // Format: "YYYY-MM-DD" e.g. "2026-10-11"

      // Today's start and end date for comparison in Bangladesh Time (UTC+6)
      const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
      const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

      // --- Pre-reminder dispatch for upcoming meetings (e.g. 20 mins before) ---
      const [curH, curM] = dhakaTimeStr.split(':').map(Number);
      const currentMinutes = curH * 60 + curM;

      const preDueReminders = await Reminder.find({
        status: 'Pending',
        preReminderMinutes: { $gt: 0 },
        date: { $lte: todayEnd, $gte: todayStart },
        time: { $gt: dhakaTimeStr },
        isPreReminderSent: { $ne: true },
        preReminderDispatchedDate: { $ne: dhakaDateStr }
      });

      if (preDueReminders.length > 0) {
        for (const rem of preDueReminders) {
          const [rH, rM] = (rem.time || '').split(':').map(Number);
          if (isNaN(rH) || isNaN(rM)) continue;
          const reminderMinutes = rH * 60 + rM;
          const diffMinutes = reminderMinutes - currentMinutes;
          const windowMins = rem.preReminderMinutes || 20;

          if (diffMinutes > 0 && diffMinutes <= windowMins) {
            const claimedPre = await Reminder.findOneAndUpdate(
              { _id: rem._id, isPreReminderSent: { $ne: true }, preReminderDispatchedDate: { $ne: dhakaDateStr } },
              { $set: { isPreReminderSent: true, preReminderDispatchedDate: dhakaDateStr } }
            );
            if (!claimedPre) continue;

            const remUser = await User.findById(rem.userId);
            const targetPhone = remUser?.whatsapp || remUser?.mobile;
            if (!targetPhone) continue;

            const salutation = remUser?.honorific ? ` ${remUser.honorific}` : (remUser?.name ? ` ${remUser.name.split(' ')[0]}` : '');
            const displayTime = formatTime12Hour(rem.time);
            const descLine = rem.description && rem.description !== rem.title && !rem.title.includes(rem.description) && !/(?:bolo|bolba|k\s*bolo|reminder|রিমাইন্ডার)/i.test(rem.description) ? `\n📝 বিবরণ: ${rem.description}` : '';

            const preAlertBody = `👋 আসসালামু আলাইকুম${salutation}!\n\n⏳ আর ঠিক *${diffMinutes} মিনিট পর* (${displayTime}-এ) আপনার একটি মিটিং রয়েছে:\n📌 *"${rem.title}"*${descLine}`;

            await sendWhatsAppAlert(targetPhone, preAlertBody);
            console.log(`[ReminderScheduler] Dispatched gentle pre-reminder for "${rem.title}" (${displayTime}) to ${targetPhone}`);

            // Also dispatch gentle pre-reminder to all meeting participants!
            if (rem.participants && rem.participants.length > 0) {
              const hostDisplayName = rem.hostName || remUser?.name || 'হোস্ট';
              for (const p of rem.participants) {
                if (p.phone && !p.preReminderSent) {
                  await sendMeetingPreReminder(hostDisplayName, rem, p, diffMinutes);
                  p.preReminderSent = true;
                }
              }
              await Reminder.updateOne(
                { _id: rem._id },
                { $set: { participants: rem.participants } }
              );
              console.log(`[ReminderScheduler] Dispatched gentle pre-reminder to ${rem.participants.length} meeting participants for "${rem.title}"`);
            }
          }
        }
      }

      // Find pending reminders due for today with time <= currentTime and not already dispatched today
      const dueReminders = await Reminder.find({
        status: 'Pending',
        date: { $lte: todayEnd },
        time: { $lte: dhakaTimeStr },
        lastDispatchedDate: { $ne: dhakaDateStr }
      });

      if (dueReminders.length > 0) {
        for (const reminder of dueReminders) {
          const isSelf = !reminder.recipientPhone;
          // Atomically claim the reminder and lock against duplicate dispatch on the same day
          const claimed = await Reminder.findOneAndUpdate(
            { _id: reminder._id, status: 'Pending', lastDispatchedDate: { $ne: dhakaDateStr } },
            { $set: { status: isSelf ? 'Snoozed' : 'Completed', lastDispatchedDate: dhakaDateStr } }
          );
          if (!claimed) continue;

          const user = await User.findById(reminder.userId);
          const senderName = user?.name || 'আপনার পরিচিত জন';
          const senderNumber = user?.whatsapp || user?.mobile;

          if (reminder.recipientPhone) {
            // Scheduled message to someone else
            const messageBody = reminder.description || reminder.title;
            
            // Check if recipient is already registered in Smriti
            const cleanRecipientNumber = reminder.recipientPhone.replace(/\D/g, '');
            const shortRecipientNumber = cleanRecipientNumber.length > 10 ? cleanRecipientNumber.slice(-10) : cleanRecipientNumber;
            const recipientUser = await User.findOne({
              $or: [
                { whatsapp: { $regex: new RegExp(shortRecipientNumber + '$') } },
                { mobile: { $regex: new RegExp(shortRecipientNumber + '$') } }
              ]
            });

            const combinedText = `${reminder.title || ''} ${reminder.description || ''} ${reminder.category || ''}`.toLowerCase();
            const isAllowedForUnregistered = /মিটিং|meeting|অ্যাপয়েন্টমেন্ট|appointment|অনুষ্ঠান|event|দাওয়াত|dawat|ইনভাইটেশন|invitation|কনফারেন্স|conference|বিয়ে|biye|সেমিনার|seminar|শুভেচ্ছা|wish|শুভ|ঈদ|eid|birthday|জন্মদিন/.test(combinedText);

            if (!recipientUser && !isAllowedForUnregistered) {
              console.warn(`[ReminderScheduler] Blocked third-party message to unregistered number ${reminder.recipientPhone} (not an allowed meeting/wish/event category).`);
              if (senderNumber) {
                await sendWhatsAppAlert(senderNumber, `⚠️ আপনার নির্ধারিত বার্তাটি (${reminder.recipientPhone}) নম্বরে পাঠানো যায়নি, কারণ নম্বরটি স্মৃতি লাইফে নিবন্ধিত নয়। অনিবন্ধিত নম্বরে শুধুমাত্র মিটিং ও শুভেচ্ছা বার্তা অনুমোদিত।`);
              }
              continue;
            }

            let promoSection = '';
            if (!recipientUser) {
              promoSection = `\n\n✨ আপনিও কি স্মৃতি লাইফ (Smriti Life) প্ল্যাটফর্ম ব্যবহার করে স্বয়ংক্রিয় রিমাইন্ডার ও বার্তা পাঠাতে চান?\nএখনই রেজিস্ট্রেশন করুন: https://smritilife.com/auth`;
            } else if (!recipientUser.isSubscribed) {
              promoSection = `\n\n✨ আপনার স্মৃতি লাইফ (Smriti Life) অ্যাকাউন্টটি সক্রিয় রাখতে সাবস্ক্রাইব করুন:\nhttps://smritilife.com/paywall`;
            }

            const isWish = /(?:শুভেচ্ছা|wish|birthday|জন্মদিন|anniversary|বিবাহবার্ষিকী|ঈদ|eid)/i.test(
              `${reminder.title || ''} ${messageBody} ${reminder.category || ''}`
            );

            if (isWish) {
              let wishDoc = await Wish.findOne({
                userId: reminder.userId,
                recipientContact: reminder.recipientPhone,
                status: { $in: ['Scheduled', 'Pending'] }
              });

              if (!wishDoc) {
                const smartCardId = Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
                let occ = 'birthday';
                if (/বিবাহ|বার্ষিকী|anniversary/i.test(`${reminder.title} ${messageBody}`)) occ = 'anniversary';
                else if (/ঈদ|eid/i.test(`${reminder.title} ${messageBody}`)) occ = 'eid';
                else if (/নতুন\s*বছর|new\s*year/i.test(`${reminder.title} ${messageBody}`)) occ = 'newyear';
                else if (/অভিনন্দন|congrat/i.test(`${reminder.title} ${messageBody}`)) occ = 'congratulations';
                else if (/ভালোবাসা|love|valentine/i.test(`${reminder.title} ${messageBody}`)) occ = 'love';

                wishDoc = await Wish.create({
                  userId: reminder.userId,
                  recipientContact: reminder.recipientPhone,
                  occasion: occ,
                  message: messageBody,
                  isSmartCard: true,
                  smartCardId,
                  cardData: {
                    image: getOccasionImageUrl(occ),
                    title: getOccasionTitle(occ),
                    senderName: senderName || 'আপনার শুভাকাঙ্ক্ষী',
                    animation: 'envelope'
                  },
                  scheduledAt: new Date(),
                  deliveryMethod: ['WhatsApp'],
                  status: 'Sending'
                });
              }

              const wishSent = await deliverWishCard(wishDoc, senderName, senderNumber);
              await Wish.findByIdAndUpdate(wishDoc._id, { status: wishSent ? 'Sent' : 'Failed' });
              console.log(`[ReminderScheduler] Dispatched Wish Card to ${reminder.recipientPhone} (Sent: ${wishSent})`);
              continue;
            }

            const thirdPartyAlert = `🔔 আসসালামু আলাইকুম!\n\n${senderName} (${senderNumber || ''}) আপনাকে একটি বার্তা পাঠিয়েছেন:\n\n💬 "${messageBody}"\n\n(বার্তাটি স্মৃতি লাইফ প্ল্যাটফর্মের মাধ্যমে স্বয়ংক্রিয়ভাবে প্রেরিত)${promoSection}`;

            // Try template first to bypass Meta 24-hour customer window for third-party numbers
            const templateName = process.env.WHATSAPP_REMINDER_TEMPLATE_NAME || 'smriti_schedule_reminder';
            const templateLang = process.env.WHATSAPP_REMINDER_TEMPLATE_LANG || 'en';
            const displayTime = formatTime12Hour(reminder.time);
            const dStr = reminder.date ? new Date(reminder.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }) : 'আজ';
            const formattedTimeDate = `${displayTime} (${dStr})`;
            const senderDisplay = senderNumber ? `${senderName} (${senderNumber})` : senderName;
            const topicDisplay = reminder.title || 'বার্তা';

            let deliveredViaTemplate = false;
            if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) {
              // 4 parameters: {{1}}=Sender, {{2}}=Topic/Title, {{3}}=Time/Date, {{4}}=Message Body
              // Template has HEADER: IMAGE + static URL button (no dynamic button slug)
              const reminderHeaderImageUrl = (
                process.env.WHATSAPP_REMINDER_HEADER_IMAGE_URL || 'https://smritilife.com/robot-icon.png'
              ).trim();
              deliveredViaTemplate = await sendMetaWhatsAppTemplate(
                reminder.recipientPhone,
                templateName,
                [senderDisplay, topicDisplay, formattedTimeDate, messageBody],
                templateLang,
                undefined,
                reminderHeaderImageUrl || undefined
              );
              if (!deliveredViaTemplate && reminderHeaderImageUrl) {
                deliveredViaTemplate = await sendMetaWhatsAppTemplate(
                  reminder.recipientPhone,
                  templateName,
                  [senderDisplay, topicDisplay, formattedTimeDate, messageBody],
                  templateLang
                );
              }
            }

            // Fallback to direct text alert if template is not yet approved on Meta or delivery failed
            if (!deliveredViaTemplate) {
              await sendWhatsAppAlert(reminder.recipientPhone, thirdPartyAlert);
            }
            console.log(`[ReminderScheduler] Dispatched third-party message to ${reminder.recipientPhone} (TemplateDelivered: ${deliveredViaTemplate}, Registered: ${!!recipientUser})`);

            // Also confirm to the sender that their message was delivered
            if (senderNumber) {
              await sendWhatsAppAlert(senderNumber, `✅ আসসালামু আলাইকুম! ${reminder.recipientPhone} নম্বরে আপনার নির্ধারিত বার্তাটি সফলভাবে পাঠিয়ে দেওয়া হয়েছে:\n"${messageBody}"`);
            }
          } else {
            if (senderNumber) {
              const displayTime = formatTime12Hour(reminder.time);
              const isWakeup = reminder.category === 'wakeup' || reminder.category === 'alarm' || !!reminder.isAlarm;
              const isSehri = isWakeup && (
                /সেহরি|সাহরি|সেহেরি|সাহেরি|রোজা|রমজান|sehri|sahari|seheri|saheri|romjan|ramadan/i.test(reminder.title || '') ||
                /সেহরি|সাহরি|সেহেরি|সাহেরি|রোজা|রমজান|sehri|sahari|seheri|saheri|romjan|ramadan/i.test(reminder.category || '')
              );

              // Prevent duplicate Sehri alarms on the same morning
              if (isSehri) {
                const alreadyAlertedToday = (
                  user?.ramadanAlerts?.lastSehriAlertDate === dhakaDateStr ||
                  await Reminder.exists({
                    userId: reminder.userId,
                    _id: { $ne: reminder._id },
                    title: { $regex: /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i },
                    lastDispatchedDate: dhakaDateStr
                  })
                );

                if (alreadyAlertedToday) {
                  console.log(`🌙 [ReminderScheduler] Suppressed duplicate Sehri alert for user ${reminder.userId} - already alerted or awake today.`);
                  if (reminder.repeat && reminder.repeat !== 'Once') {
                    const nextDate = new Date(reminder.date || new Date());
                    nextDate.setDate(nextDate.getDate() + 1);
                    await Reminder.findByIdAndUpdate(reminder._id, {
                      date: nextDate,
                      status: 'Pending',
                      lastDispatchedDate: dhakaDateStr
                    });
                  } else {
                    await Reminder.findByIdAndUpdate(reminder._id, {
                      status: 'Completed',
                      lastDispatchedDate: dhakaDateStr
                    });
                  }
                  continue;
                }
              }

              const categoryMap: Record<string, string> = {
                wakeup: isSehri ? '🌙 সেহরি ওয়েক-আপ' : '⏰ ওয়েক-আপ অ্যালার্ম',
                alarm: isSehri ? '🌙 সেহরি ওয়েক-আপ' : '⏰ ওয়েক-আপ অ্যালার্ম',
                medicine: '💊 ওষুধ',
                work: '💼 কাজ/মিটিং',
                shopping: '🛒 শপিং/বাজার',
                bill: '💳 বিল পেমেন্ট',
                event: '🎁 অনুষ্ঠান',
                other: '📌 অন্যান্য'
              };
              const catLabel = categoryMap[reminder.category] || '';
              const catText = catLabel ? `\n🏷️ ক্যাটাগরি: ${catLabel}` : '';
              const salutation = user?.honorific ? ` ${user.honorific}` : (user?.name ? ` ${user.name.split(' ')[0]}` : '');
              
              // Contextual time-of-day greeting for wake-up alarms (Morning vs Afternoon nap vs Evening rest)
              const getWakeupGreeting = (tStr: string) => {
                const [hStr] = (tStr || '08:00').split(':');
                const h = parseInt(hStr, 10);
                if (h >= 4 && h < 6) return `🌸 শুভ ভোর${salutation}! ভোরের আলো ফুটেছে, ঘুম থেকে উঠুন!`;
                if (h >= 6 && h < 12) return `☀️ শুভ সকাল${salutation}! নতুন দিন শুরু করার জন্য ঘুম থেকে উঠুন!`;
                if (h >= 12 && h < 16) return `☕ আসসালামু আলাইকুম${salutation}! দুপুরের বিশ্রামের সময় শেষ, ঘুম থেকে উঠুন!`;
                if (h >= 16 && h < 19) return `🌅 শুভ বিকাল${salutation}! বিকালের বিশ্রামের সময় শেষ, ঘুম থেকে উঠুন!`;
                return `⏰ আসসালামু আলাইকুম${salutation}! আপনার নির্ধারিত বিশ্রামের সময় শেষ হয়েছে, ঘুম থেকে উঠুন!`;
              };

              let alertBody = '';
              if (isSehri) {
                alertBody = `🌙🔔⏰ আসসালামু আলাইকুম${salutation}! সেহরির সময় হয়েছে! ঘুম থেকে উঠুন! (রিং ১/৩)\n\n📌 বিষয়: ${reminder.title}\n⏰ সময়: ${displayTime}\n\nরোজা রাখার প্রস্তুতি নিতে এবং বরকতময় সেহরি খেতে নিচের বাটনে চাপ দিন:`;
              } else if (isWakeup) {
                const greetingText = getWakeupGreeting(reminder.time);
                alertBody = `⏰🔔⏰ ${greetingText} (রিং ১/৩)\n\n📌 বিষয়: ${reminder.title}\n⏰ সময়: ${displayTime}\n\nআপনার ঘুম ভাঙলে নিচের বাটনে চাপ দিন:`;
              } else if (reminder.category === 'medicine') {
                const now = new Date();
                const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
                const toBnNum = (n: number) => n.toString().replace(/\d/g, d => bnDigits[d] || d);

                let medicineListSection = '';
                if (reminder.medicines && reminder.medicines.length > 0) {
                  // Filter medicines active for today
                  const activeMeds = reminder.medicines.filter(m => {
                    const start = m.startDate ? new Date(m.startDate) : new Date(0);
                    start.setHours(0, 0, 0, 0);
                    const end = m.endDate ? new Date(m.endDate) : new Date(Date.now() + 365 * 86400000);
                    end.setHours(23, 59, 59, 999);
                    return now >= start && now <= end;
                  });

                  if (activeMeds.length === 0) {
                    await Reminder.findByIdAndUpdate(reminder._id, { status: 'Completed' });
                    continue;
                  }

                  const medLines = activeMeds.map((m, idx) => {
                    const mealStr = m.mealTiming === 'before' ? 'খাবারের আগে' : 'খাবারের পরে';
                    const end = m.endDate ? new Date(m.endDate) : null;
                    const diffDays = end ? Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0;
                    const daysLeft = diffDays > 0 ? ` (বাকি ${toBnNum(diffDays)} দিন)` : '';
                    return `  ${toBnNum(idx + 1)}. 💊 *${m.name}* - ${mealStr}${daysLeft}`;
                  });

                  medicineListSection = `\n\n📋 আজকের ওষুধের তালিকা:\n${medLines.join('\n')}`;
                }

                const slotTitle = reminder.medicineRoutine ? `${reminder.medicineRoutine}ের ওষুধ` : reminder.title;
                const descText = reminder.description && (!reminder.medicines || reminder.medicines.length === 0) ? `\n📝 বিবরণ: ${reminder.description}` : '';

                alertBody = `🔔 আসসালামু আলাইকুম${salutation}!\nআপনার *${slotTitle}* খাওয়ার সময় হয়েছে:\n🏷️ ক্যাটাগরি: 💊 ওষুধ\n⏰ সময়: ${displayTime}${descText}${medicineListSection}\n\nসুস্থ থাকতে নিয়ম মেনে সময়মতো ওষুধ খেয়ে নিন! 🩺`;
              } else {
                alertBody = `🔔 আসসালামু আলাইকুম${salutation}! এটি আপনার স্মৃতির রিমাইন্ডার:${catText}\n📌 বিষয়: ${reminder.title}\n⏰ নির্ধারিত সময়: ${displayTime}`;
              }

              // Track in active state for tracking response
              userReminderState.set(reminder.userId.toString(), {
                reminderId: reminder._id.toString(),
                title: reminder.title,
                waitingForTime: false,
                expiresAt: Date.now() + 4 * 60 * 60 * 1000
              });

              // Register multi-ring loop for Wake-up / Sehri alarms (rings every 60s up to 3 times; calls ONLY if user still doesn't respond after Final Ring 3)
              const callPhone = user?.mobile || senderNumber;
              if (isWakeup) {
                cancelAlarmRinger(reminder.userId.toString());
                activeAlarmRingers.set(reminder._id.toString(), {
                  reminderId: reminder._id.toString(),
                  userId: reminder.userId.toString(),
                  phone: senderNumber,
                  callPhone,
                  userName: user?.name,
                  honorific: user?.honorific,
                  title: reminder.title,
                  isSehri,
                  ringCount: 1,
                  maxRings: 3,
                  nextRingAt: Date.now() + 60 * 1000, // Ring 2 fires in 60s
                  awaitingFinalCall: false,
                  isProcessing: false
                });
              } else {
                // For ALL other reminders (meetings, general reminders, medicine, bills, etc.):
                // after final reminder on WhatsApp, wait 60s; call ONLY if user doesn't respond
                if (callPhone) {
                  pendingFinalCallChecks.set(reminder._id.toString(), {
                    reminderId: reminder._id.toString(),
                    userId: reminder.userId.toString(),
                    phone: senderNumber,
                    callPhone,
                    userName: user?.name,
                    honorific: user?.honorific,
                    title: reminder.title,
                    isMeeting: reminder.category === 'meeting' || !!reminder.isMeeting,
                    category: reminder.category,
                    triggerCallAt: Date.now() + 60 * 1000,
                    isProcessing: false
                  });
                }
              }

              const buttons = isWakeup
                ? [
                    { id: `rem_done_${reminder._id}`, title: isSehri ? 'জেগে গেছি 🤲' : 'জেগে গেছি ✅' },
                    { id: `rem_reschedule_${reminder._id}`, title: '৫ মিনিট স্নুজ 💤' }
                  ]
                : reminder.category === 'medicine'
                ? [
                    { id: `rem_done_${reminder._id}`, title: 'ওষুধ খেয়েছি ✅' },
                    { id: `rem_reschedule_${reminder._id}`, title: '১৫ মিনিট পর ⏰' }
                  ]
                : reminder.category === 'prayer'
                ? [
                    { id: `rem_done_${reminder._id}`, title: 'নামাজ পড়েছি 🤲' },
                    { id: `rem_reschedule_${reminder._id}`, title: '১৫ মিনিট পর ⏰' }
                  ]
                : [
                    { id: `rem_done_${reminder._id}`, title: 'হ্যাঁ, করেছি ✅' },
                    { id: `rem_reschedule_${reminder._id}`, title: 'না, পুনঃনির্ধারণ ⏰' }
                  ];

              const buttonsSent = await sendMetaWhatsAppButtons(senderNumber, alertBody, buttons);
              if (!buttonsSent) {
                // Fallback to text message with instructions
                const fallbackText = reminder.category === 'medicine'
                  ? `${alertBody}\n\n👉 ওষুধ খাওয়া সম্পন্ন হলে লিখুন: "হ্যাঁ" বা "খেয়েছি"\n👉 একটু পরে খেতে চাইলে লিখুন: "না" বা সময় (যেমন: "১৫ মিনিট পর")`
                  : `${alertBody}\n\n👉 সম্পন্ন হলে লিখুন: "হ্যাঁ" বা "Yes"\n👉 পুনঃনির্ধারণ করতে লিখুন: "না" বা নতুন সময় (যেমন: "আজ বিকাল ৫টায়")`;
                await sendWhatsAppAlert(senderNumber, fallbackText);
              }
              console.log(`[ReminderScheduler] Interactive prompt sent for "${reminder.title}" to ${senderNumber}`);

              // If this is a meeting with participants, dispatch final meeting alert to all participants!
              if (reminder.participants && reminder.participants.length > 0) {
                const hostDisplayName = reminder.hostName || user?.name || 'হোস্ট';
                for (const p of reminder.participants) {
                  if (p.phone && !p.finalReminderSent) {
                    await sendMeetingFinalAlert(hostDisplayName, reminder, p);
                    p.finalReminderSent = true;
                  }
                }
                await Reminder.updateOne(
                  { _id: reminder._id },
                  { $set: { participants: reminder.participants } }
                );
                console.log(`[ReminderScheduler] Dispatched final meeting alert to ${reminder.participants.length} participants for "${reminder.title}"`);
              }
            }
          }

          // Handle recurring reminders (Daily, Weekly, Monthly, Yearly)
          if (reminder.repeat && reminder.repeat !== 'Once') {
            const nextDate = new Date(reminder.date || new Date());

            if (reminder.repeat === 'Daily' || reminder.category === 'medicine') {
              nextDate.setDate(nextDate.getDate() + 1);
            } else if (reminder.repeat === 'Weekly') {
              nextDate.setDate(nextDate.getDate() + 7);
            } else if (reminder.repeat === 'Monthly') {
              const currentDay = nextDate.getDate();
              nextDate.setMonth(nextDate.getMonth() + 1);
              // Handle months with fewer days (e.g. 31st to 30th/28th)
              if (nextDate.getDate() !== currentDay) {
                nextDate.setDate(0);
              }
            } else if (reminder.repeat === 'Yearly') {
              nextDate.setFullYear(nextDate.getFullYear() + 1);
            }

            // Check if reminder duration / course has finished
            let isCourseEnded = false;
            if (reminder.category === 'medicine') {
              if (reminder.medicines && reminder.medicines.length > 0) {
                const hasAnyActiveMed = reminder.medicines.some(m => {
                  if (!m.endDate) return true;
                  const end = new Date(m.endDate);
                  end.setHours(23, 59, 59, 999);
                  return nextDate <= end;
                });
                isCourseEnded = !hasAnyActiveMed;
              } else if (reminder.endDate) {
                const end = new Date(reminder.endDate);
                end.setHours(23, 59, 59, 999);
                isCourseEnded = nextDate > end;
              }
            } else if (reminder.endDate) {
              const end = new Date(reminder.endDate);
              end.setHours(23, 59, 59, 999);
              isCourseEnded = nextDate > end;
            }

            if (isCourseEnded) {
              await Reminder.findByIdAndUpdate(reminder._id, {
                status: 'Completed'
              });
              console.log(`✅ [ReminderScheduler] Reminder course/duration completed for "${reminder.title}"`);
            } else {
              await Reminder.findByIdAndUpdate(reminder._id, {
                date: nextDate,
                status: 'Pending',
                isPreReminderSent: false
              });
              console.log(`🔄 [ReminderScheduler] Recurring (${reminder.repeat}) reminder "${reminder.title}" advanced to: ${nextDate.toISOString().split('T')[0]}`);
            }
          } else if (reminder.category === 'medicine') {
            const nextDate = new Date(reminder.date || new Date());
            nextDate.setDate(nextDate.getDate() + 1);

            let isCourseEnded = false;
            if (reminder.medicines && reminder.medicines.length > 0) {
              const hasAnyActiveMed = reminder.medicines.some(m => {
                if (!m.endDate) return true;
                const end = new Date(m.endDate);
                end.setHours(23, 59, 59, 999);
                return nextDate <= end;
              });
              isCourseEnded = !hasAnyActiveMed;
            } else if (reminder.endDate) {
              isCourseEnded = nextDate > new Date(reminder.endDate);
            }

            if (isCourseEnded) {
              await Reminder.findByIdAndUpdate(reminder._id, {
                status: 'Completed'
              });
              console.log(`💊✅ [ReminderScheduler] Medicine course completed for "${reminder.title}"`);
            } else {
              await Reminder.findByIdAndUpdate(reminder._id, {
                date: nextDate,
                status: 'Pending'
              });
            }
          }
        }
      }

      // Check and dispatch due wishes (birthday, anniversary, eid, etc.)
      const dueWishes = await Wish.find({
        status: { $in: ['Scheduled', 'Processing'] },
        scheduledAt: { $lte: new Date() }
      });

      if (dueWishes.length > 0) {
        console.log(`[ReminderScheduler] Found ${dueWishes.length} due wishes to dispatch as image cards.`);

        for (const wish of dueWishes) {
          // Atomically claim the wish so it cannot be processed more than once
          const claimed = await Wish.findOneAndUpdate(
            { _id: wish._id, status: { $in: ['Scheduled', 'Processing'] } },
            { $set: { status: 'Sent' } }
          );
          if (!claimed) continue;

          const sender = await User.findById(wish.userId);
          const senderName = sender?.name || 'আপনার শুভাকাঙ্ক্ষী';
          const senderWhatsApp = sender?.whatsapp || sender?.mobile;

          try {
            await deliverWishCard(wish, senderName, senderWhatsApp);
            console.log(`✅ [ReminderScheduler] Wish card dispatched to ${wish.recipientContact}`);
          } catch (wishErr) {
            console.error(`[ReminderScheduler] Error delivering wish card ${wish._id}:`, wishErr);
          }
        }
      }
    } catch (error) {
      console.error('[ReminderScheduler] Error checking reminders/wishes:', error);
    }
  };

  // Proactive Nightly Follow-up Check-in (Between 20:30 and 21:30 Bangladesh Time)
  const checkAndSendNightlyFollowUp = async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const now = new Date();
      const dhakaHour = parseInt(now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', hour12: false }), 10);
      const dhakaMinute = parseInt(now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', minute: '2-digit', hour12: false }), 10);
      const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"

      // Strictly run between 20:30 (8:30 PM) and 21:30 (9:30 PM) Bangladesh time
      const isNightlyWindow = (dhakaHour === 20 && dhakaMinute >= 30) || (dhakaHour === 21 && dhakaMinute <= 30);
      if (!isNightlyWindow) return;

      const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
      const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

      const eligibleUsers = await User.find({
        isSubscribed: true,
        lastFollowUpDate: { $ne: dhakaDateStr },
        $or: [
          { whatsapp: { $exists: true, $ne: '' } },
          { mobile: { $exists: true, $ne: '' } }
        ]
      });

      for (const user of eligibleUsers) {
        const targetNumber = user.whatsapp || user.mobile;
        if (!targetNumber) continue;

        // 1. Check if user already interacted today
        if (user.lastActiveAt) {
          const lastActiveDateStr = new Date(user.lastActiveAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
          if (lastActiveDateStr === dhakaDateStr) {
            await User.findByIdAndUpdate(user._id, { lastFollowUpDate: dhakaDateStr });
            continue;
          }
        }

        // 2. Check if user had any reminder activities today
        const todayRemindersCount = await Reminder.countDocuments({
          userId: user._id,
          $or: [
            { createdAt: { $gte: todayStart, $lte: todayEnd } },
            { date: { $gte: todayStart, $lte: todayEnd } }
          ]
        });

        if (todayRemindersCount > 0) {
          await User.findByIdAndUpdate(user._id, { lastFollowUpDate: dhakaDateStr });
          continue;
        }

        // Mark as sent today
        await User.findByIdAndUpdate(user._id, { lastFollowUpDate: dhakaDateStr });

        const salutation = user.honorific || (user.name ? user.name.split(' ')[0] : 'সুপ্রিয় গ্রাহক');
        const promptBody = `🌙 আসসালামু আলাইকুম ${salutation}!\nআশা করি আপনার আজকের দিনটি সুন্দর কেটেছে। 😊\n\nকালকের জন্য কি কোনো জরুরি কাজ, মিটিং বা ওষুধের রিমাইন্ডার সেট করে রাখতে চান? আমাকে শুধু লিখে বা মুখে বলে দিন, আমি মনে করিয়ে দেব!`;

        const buttons = [
          { id: 'followup_set_reminder', title: 'রিমাইন্ডার দেব ⏰' },
          { id: 'followup_not_today', title: 'আজকে লাগবে না 👍' }
        ];

        const buttonsSent = await sendMetaWhatsAppButtons(targetNumber, promptBody, buttons);
        if (!buttonsSent) {
          const fallbackText = `${promptBody}\n\n👉 রিমাইন্ডার দিতে লিখুন: যেমন "কাল সকাল ৯টায় মিটিং"\n👉 আজ কিছু না থাকলে লিখুন: "না" বা "লাগবে না"`;
          await sendWhatsAppAlert(targetNumber, fallbackText);
        }

        console.log(`🌙 [NightlyFollowUp] Proactive check-in dispatched to ${targetNumber} (${user.name})`);
      }
    } catch (err) {
      console.error('[NightlyFollowUp] Error running nightly follow-up:', err);
    }
  };

  // Urgent ringer loop: Fires Ring 2 and Final Ring 3; calls ONLY if user did not respond after Final Reminder!
  const checkAndFireAlarmRingers = async () => {
    if (mongoose.connection.readyState !== 1) return;

    const now = Date.now();

    // A. Wake-up / Sehri multi-ring escalation -> Voice call only if NO response after Final Ring 3
    for (const [remId, ringer] of activeAlarmRingers.entries()) {
      if (ringer.isProcessing) continue;

      if (now >= ringer.nextRingAt) {
        ringer.isProcessing = true;

        try {
          // Verify reminder status in database (if user already responded -> Completed/Cancelled/Pending-snoozed, abort!)
          const reminder = await Reminder.findById(ringer.reminderId);
          if (!reminder || reminder.status === 'Completed' || reminder.status === 'Cancelled') {
            activeAlarmRingers.delete(remId);
            continue;
          }

          // Phase 2: 60s elapsed AFTER Final Ring 3 and user STILL has not responded -> place AwajDigital call!
          if (ringer.awaitingFinalCall) {
            activeAlarmRingers.delete(remId);
            await Reminder.findByIdAndUpdate(ringer.reminderId, { status: 'Snoozed' });
            const targetCallPhone = ringer.callPhone || ringer.phone;
            if (targetCallPhone) {
              triggerAwajAlarmVoiceCall({
                phone: targetCallPhone,
                title: ringer.title,
                userName: ringer.userName,
                honorific: ringer.honorific,
                reminderId: ringer.reminderId,
                isSehri: ringer.isSehri,
                isWakeup: true
              }).catch(callErr => {
                console.warn('[AlarmRinger] Post-final Awaj call error:', callErr?.message || callErr);
              });
            }
            console.log(`📞 [AlarmRinger] User did not respond after Final Ring 3 -> Triggered Awaj voice call for reminder ${ringer.reminderId}`);
            continue;
          }

          // Phase 1: Dispatch Ring 2 and Final Ring 3
          if (ringer.ringCount >= (ringer.maxRings || 3)) {
            activeAlarmRingers.delete(remId);
            continue;
          }

          ringer.ringCount += 1;
          const currentRing = ringer.ringCount;
          const totalRings = ringer.maxRings || 3;

          let ringMsg = '';
          if (ringer.isSehri) {
            if (currentRing === 2) {
              ringMsg = `🚨🌙 (রিং ২/৩) সেহরির অ্যালার্ম! ঘুম ভাঙার সময় হয়ে গেছে! সেহরির শেষ সময় আর বেশি বাকি নেই! ⏰⏰\n\n📌 বিষয়: ${ringer.title}\nঅনুগ্রহ করে এখনই বিছানা ছাড়ুন ও খাবার গ্রহণ করুন! 🤲`;
            } else {
              ringMsg = `🚨🚨🚨 (চূড়ান্ত রিং ৩/৩) সেহরির চূড়ান্ত অ্যালার্ম! আপনি এখনও ঘুম থেকে ওঠেননি! ⏰📢\n\nসময় দ্রুত শেষ হচ্ছে, এখনই সেহরি খেয়ে রোজা রাখুন! 🌙\n\n⏳ ১ মিনিটের মধ্যে সাড়া না দিলে আপনার ফোনে অ্যালার্ম কল যাবে 📞`;
            }
          } else {
            if (currentRing === 2) {
              ringMsg = `🚨🔔 (রিং ২/৩) ওয়েক-আপ অ্যালার্ম! ঘুম থেকে ওঠার জরুরি সংকেত! ⏰⏰\n\n📌 বিষয়: ${ringer.title}\nঅনুগ্রহ করে জেগে উঠুন!`;
            } else {
              ringMsg = `🚨🚨🚨 (চূড়ান্ত রিং ৩/৩) চূড়ান্ত ওয়েক-আপ সংকেত! আপনার গুরুত্বপূর্ণ কাজ অপেক্ষা করছে, আর দেরি না করে এখনই উঠে পড়ুন! ☀️\n\n⏳ ১ মিনিটের মধ্যে সাড়া না দিলে আপনার ফোনে অ্যালার্ম কল যাবে 📞`;
            }
          }

          const buttons = [
            { id: `rem_done_${ringer.reminderId}`, title: ringer.isSehri ? 'জেগে গেছি 🤲' : 'জেগে গেছি ✅' },
            { id: `rem_reschedule_${ringer.reminderId}`, title: '৫ মিনিট স্নুজ 💤' }
          ];

          const sent = await sendMetaWhatsAppButtons(ringer.phone, ringMsg, buttons);
          if (!sent) {
            await sendWhatsAppAlert(ringer.phone, `${ringMsg}\n\n👉 জেগে গেলে লিখুন: "জেগে গেছি" বা "উঠেছি"`);
          }

          console.log(`🔔 [AlarmRinger] Dispatched ring ${currentRing}/${totalRings} for reminder ${ringer.reminderId} to ${ringer.phone}`);

          if (currentRing >= totalRings) {
            // Reached Final Ring (3/3): give user 60s window to respond; if no reply, call fires!
            ringer.awaitingFinalCall = true;
            ringer.nextRingAt = Date.now() + 60 * 1000;
          } else {
            ringer.nextRingAt = Date.now() + 60 * 1000; // Next ring in 60s
          }
        } catch (err) {
          console.error(`[AlarmRinger] Error processing ring for ${remId}:`, err);
          activeAlarmRingers.delete(remId);
        } finally {
          ringer.isProcessing = false;
        }
      }
    }

    // B. Meeting / Critical Final-Reminder escalation -> Call ONLY if no response within 60s
    for (const [remId, pending] of pendingFinalCallChecks.entries()) {
      if (pending.isProcessing) continue;
      if (now >= pending.triggerCallAt) {
        pending.isProcessing = true;
        try {
          pendingFinalCallChecks.delete(remId);
          const reminder = await Reminder.findById(pending.reminderId);
          if (!reminder || reminder.status === 'Completed' || reminder.status === 'Cancelled') {
            continue;
          }
          if (pending.callPhone) {
            triggerAwajAlarmVoiceCall({
              phone: pending.callPhone,
              title: pending.title,
              userName: pending.userName,
              honorific: pending.honorific,
              reminderId: pending.reminderId,
              isMeeting: pending.isMeeting,
              category: pending.category
            }).catch(callErr => {
              console.warn('[ReminderScheduler] Post-final meeting call error:', callErr?.message || callErr);
            });
            console.log(`📞 [ReminderScheduler] No response to final reminder -> Triggered Awaj voice call for "${pending.title}" (${pending.reminderId})`);
          }
        } catch (err) {
          console.error(`[ReminderScheduler] Error checking pending call ${remId}:`, err);
          pendingFinalCallChecks.delete(remId);
        } finally {
          pending.isProcessing = false;
        }
      }
    }
  };

  // Automated Ramadan Sehri & Iftar Tracker for 64 Districts
  const checkAndDispatchRamadanAlerts = async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const now = new Date();
      const dhakaTimeStr = now.toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Dhaka',
        hour12: false,
        hour: '2-digit',
        minute: '2-digit'
      }); // Format: "HH:mm"
      const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"
      const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
      const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

      const users = await User.find({
        isSubscribed: true,
        'ramadanAlerts.enabled': true,
        $or: [
          { whatsapp: { $exists: true, $ne: '' } },
          { mobile: { $exists: true, $ne: '' } }
        ]
      });

      for (const u of users) {
        const targetNumber = u.whatsapp || u.mobile;
        if (!targetNumber) continue;

        const district = u.district || 'Dhaka';
        const times = getRamadanTimes(district, now);
        const salutation = u.honorific || (u.name ? u.name.split(' ')[0] : 'সুপ্রিয় গ্রাহক');

        // Helper: subtract minutes from "HH:mm"
        const subMinutes = (timeStr: string, mins: number): string => {
          const [h, m] = timeStr.split(':').map(Number);
          const total = h * 60 + m - mins;
          const normalized = ((total % 1440) + 1440) % 1440;
          return `${Math.floor(normalized / 60).toString().padStart(2, '0')}:${(normalized % 60).toString().padStart(2, '0')}`;
        };

        const sehriMinsBefore = u.ramadanAlerts?.sehriMinutesBefore || 40;
        const sehriAlarmTime = subMinutes(times.sehriEnd, sehriMinsBefore);
        const iftarNoticeTime = subMinutes(times.iftar, 15);
        const iftarExactTime = times.iftar;

        // 1. Sehri Wake-up Multi-Ring Alarm
        if (u.ramadanAlerts?.sehriAlert === true && dhakaTimeStr === sehriAlarmTime && u.ramadanAlerts?.lastSehriAlertDate !== dhakaDateStr) {
          await User.findByIdAndUpdate(u._id, { 'ramadanAlerts.lastSehriAlertDate': dhakaDateStr });

          let sehriRem = await Reminder.findOne({
            userId: u._id,
            category: 'wakeup',
            date: { $gte: todayStart, $lte: todayEnd },
            title: { $regex: /সেহরি|সাহরি|sehri/i }
          });

          if (!sehriRem) {
            sehriRem = await Reminder.create({
              userId: u._id,
              title: `সেহরির অ্যালার্ম (${times.districtBn} জেলা)`,
              date: new Date(`${dhakaDateStr}T00:00:00.000Z`),
              time: dhakaTimeStr,
              priority: 'Urgent',
              category: 'wakeup',
              repeat: 'Once', // Use 'Once' so it never creates ghost daily recurring records
              status: 'Snoozed',
              lastDispatchedDate: dhakaDateStr,
              isAlarm: true
            });
          } else {
            await Reminder.findByIdAndUpdate(sehriRem._id, {
              status: 'Snoozed',
              lastDispatchedDate: dhakaDateStr
            });
          }

          const alertBody = `🌙🔔⏰ আসসালামু আলাইকুম ${salutation}! সেহরির সময় হয়েছে! ঘুম থেকে উঠুন! (রিং ১/৩)\n\n📍 আপনার জেলা: ${times.districtBn}\n⏳ সেহরি শেষ: ${times.sehriFormatted} (আর ${sehriMinsBefore} মিনিট বাকি)\n\nরোজা রাখার প্রস্তুতি নিতে এবং বরকতময় সেহরি খেতে নিচের বাটনে চাপ দিন:`;

          const buttons = [
            { id: `rem_done_${sehriRem._id}`, title: 'জেগে গেছি 🤲' },
            { id: `rem_reschedule_${sehriRem._id}`, title: '৫ মিনিট স্নুজ 💤' }
          ];

          cancelAlarmRinger(u._id.toString());
          activeAlarmRingers.set(sehriRem._id.toString(), {
            reminderId: sehriRem._id.toString(),
            userId: u._id.toString(),
            phone: targetNumber,
            callPhone: u.mobile || targetNumber,
            userName: u.name,
            honorific: u.honorific,
            title: sehriRem.title,
            isSehri: true,
            ringCount: 1,
            maxRings: 3,
            nextRingAt: Date.now() + 60 * 1000, // Ring 2 fires in 60s
            awaitingFinalCall: false,
            isProcessing: false
          });

          const sent = await sendMetaWhatsAppButtons(targetNumber, alertBody, buttons);
          if (!sent) {
            await sendWhatsAppAlert(targetNumber, `${alertBody}\n\n👉 ঘুম ভাঙলে লিখুন: "জেগে গেছি" বা "উঠেছি"`);
          }
          console.log(`🌙 [RamadanScheduler] Automated Sehri alarm dispatched to ${targetNumber} (${times.districtBn})`);
        }

        // 2. Iftar 15-Minute Preparation Notice & Dua
        if (u.ramadanAlerts?.iftarAlert === true && dhakaTimeStr === iftarNoticeTime && u.ramadanAlerts?.lastIftarNoticeDate !== dhakaDateStr) {
          await User.findByIdAndUpdate(u._id, { 'ramadanAlerts.lastIftarNoticeDate': dhakaDateStr });

          const iftarNoticeMsg = `🤲🌙 আসসালামু আলাইকুম ${salutation}!\nইফতারের আর মাত্র ১৫ মিনিট বাকি (${times.districtBn} জেলায় ${times.iftarFormatted} এ)।\n\nইফতারের প্রস্তুতি নিন এবং বেশি বেশি দোয়া ও ইস্তিগফার করুন। রাসূলুল্লাহ (সা.) বলেছেন: "ইফতারের সময় রোজাদারের দোয়া আল্লাহ কখনো ফিরিয়ে দেন না।"\n\n🍽️ ইফতারের দোয়া:\n"${RAMADAN_DUAS.iftarDua.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.iftarDua.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.iftarDua.meaning}"`;

          await sendWhatsAppAlert(targetNumber, iftarNoticeMsg);
          console.log(`🌙 [RamadanScheduler] Iftar 15-min notice dispatched to ${targetNumber} (${times.districtBn})`);
        }

        // 3. Exact Iftar Moment Alert
        if (u.ramadanAlerts?.iftarAlert === true && dhakaTimeStr === iftarExactTime && u.ramadanAlerts?.lastIftarAlertDate !== dhakaDateStr) {
          await User.findByIdAndUpdate(u._id, { 'ramadanAlerts.lastIftarAlertDate': dhakaDateStr });

          const iftarMomentMsg = `🔔🌙 মাগরিবের আজান হয়েছে! ইফতারের সময় হয়ে গেছে (${times.districtBn} জেলা)!\n\nসুন্নাহ অনুযায়ী দ্রুত খেজুর বা পানি দিয়ে ইফতার সম্পন্ন করুন।\n\n🤲 ইফতারের পরের সুন্নাহ দোয়া:\n"${RAMADAN_DUAS.iftarSunnahDua.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.iftarSunnahDua.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.iftarSunnahDua.meaning}"\n\nআল্লাহ আপনার আজকের সিয়াম কবুল করুন। আমিন! 🤲`;

          await sendWhatsAppAlert(targetNumber, iftarMomentMsg);
          console.log(`🌙 [RamadanScheduler] Exact Iftar moment alert dispatched to ${targetNumber} (${times.districtBn})`);
        }
      }
    } catch (err) {
      console.error('[RamadanScheduler] Error checking Ramadan alerts:', err);
    }
  };

  // Weekly Pregnancy Care Milestone WhatsApp Alert (fires once per new week at >= 09:00 AM Dhaka time)
  const checkAndDispatchPregnancyAlerts = async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const now = new Date();
      const dhakaHour = parseInt(
        now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit' }),
        10
      );
      if (isNaN(dhakaHour) || dhakaHour < 9 || dhakaHour > 21) return;

      const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const activePregnancies = await Pregnancy.find({
        status: 'active',
        weeklyReminderEnabled: true
      });

      for (const preg of activePregnancies) {
        if (preg.lastWeeklyAlertDate === dhakaDateStr) continue;
        const stats = computePregnancyStats(preg);
        if (preg.lastWeeklyAlertWeek && preg.lastWeeklyAlertWeek >= stats.currentWeek) continue;

        const u = await User.findById(preg.userId);
        const targetNumber = u?.whatsapp || u?.mobile;
        if (!u || !targetNumber) continue;

        const m = stats.milestone;
        const salutation = u.honorific ? ` ${u.honorific}` : '';
        const alertMsg =
          `🌸 *শুভ নতুন সপ্তাহ${salutation}!* 🤰\n\n` +
          `🎉 আপনার সোনামণি (${preg.babyNickname || 'সোনামণি'}) এখন *${enToBnDigits(stats.currentWeek)} সপ্তাহে* পা রাখল!\n\n` +
          `${m.fruitEmoji} *বাচ্চার আকার:* ${m.sizeComparison} (${m.lengthApprox}, ~${m.weightApprox})\n` +
          `✨ *বিকাশ:* ${m.babyDevelopment}\n` +
          `🩺 *মায়ের যত্ন ও পরামর্শ:* ${m.tips}\n\n` +
          `⏳ সম্ভাব্য ডেলিভারির আর *${enToBnDigits(stats.daysRemaining)} দিন* বাকি। ভালো থাকুন, নিজের যত্ন নিন! 💕`;

        const claimed = await Pregnancy.findOneAndUpdate(
          { _id: preg._id, lastWeeklyAlertDate: { $ne: dhakaDateStr } },
          { $set: { lastWeeklyAlertWeek: stats.currentWeek, lastWeeklyAlertDate: dhakaDateStr } }
        );
        if (!claimed) continue;

        await sendWhatsAppAlert(targetNumber, alertMsg);
        console.log(`🤰 [PregnancyScheduler] Sent Week ${stats.currentWeek} milestone update to ${targetNumber}`);
      }
    } catch (err) {
      console.error('[PregnancyScheduler] Error checking weekly pregnancy alerts:', err);
    }
  };

  // 1-Day-Before Special Date (Birthday / Anniversary) Reminder with Wish Scheduling Offer
  const checkAndSendSpecialDatePreReminders = async () => {
    if (mongoose.connection.readyState !== 1) return;

    try {
      const now = new Date();
      const dhakaHour = parseInt(
        now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit' }),
        10
      );
      // Send pre-reminders during daytime hours (9:00 AM - 10:00 PM Bangladesh Time)
      if (isNaN(dhakaHour) || dhakaHour < 9 || dhakaHour > 22) return;

      // Compute tomorrow's date in Asia/Dhaka
      const todayDhakaStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const [tY, tM, tD] = todayDhakaStr.split('-').map(Number);
      const tomorrowUtc = new Date(Date.UTC(tY, tM - 1, tD + 1, 0, 0, 0));
      const tomorrowYear = tomorrowUtc.getUTCFullYear();
      const tomorrowMonth = tomorrowUtc.getUTCMonth() + 1; // 1-12
      const tomorrowDay = tomorrowUtc.getUTCDate(); // 1-31
      const tomorrowDateStr = `${tomorrowYear}-${String(tomorrowMonth).padStart(2, '0')}-${String(tomorrowDay).padStart(2, '0')}`;
      const tomorrowBnDate = tomorrowUtc.toLocaleDateString('bn-BD', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
      });

      const candidates = await SpecialDate.find({
        lastRemindedYear: { $ne: tomorrowYear }
      }).lean();

      for (const sd of candidates) {
        if (!sd.date) continue;
        const d = new Date(sd.date);
        if (isNaN(d.getTime())) continue;

        const sdMonth = d.getUTCMonth() + 1;
        const sdDay = d.getUTCDate();
        const sdYear = d.getUTCFullYear();

        const isMatch = sd.recurring !== false
          ? (sdMonth === tomorrowMonth && sdDay === tomorrowDay)
          : (sdYear === tomorrowYear && sdMonth === tomorrowMonth && sdDay === tomorrowDay);

        if (!isMatch) continue;

        // Atomically claim so this reminder only fires ONCE per year even across restarts
        const claimed = await SpecialDate.findOneAndUpdate(
          { _id: sd._id, lastRemindedYear: { $ne: tomorrowYear } },
          { $set: { lastRemindedYear: tomorrowYear } }
        );
        if (!claimed) continue;

        const u = await User.findById(sd.userId);
        const targetNumber = u?.whatsapp || u?.mobile;
        if (!u || !targetNumber) continue;

        const linkedContact = sd.contactId ? await Contact.findById(sd.contactId).lean().catch(() => null) : null;
        const contactName = linkedContact?.name || sd.title.replace(/(?:-এর|এর)?\s*(?:জন্মদিন|বিবাহবার্ষিকী|বিশেষ দিন|birthday|anniversary)$/i, '').trim() || sd.title;
        const contactPhone = linkedContact?.phone || undefined;

        const sdTypeLower = String(sd.type || 'Birthday').toLowerCase();
        const occasion: 'birthday' | 'anniversary' | 'custom' =
          sdTypeLower === 'birthday' ? 'birthday' :
          sdTypeLower === 'anniversary' ? 'anniversary' : 'custom';
        const occasionLabelBn =
          occasion === 'birthday' ? 'জন্মদিন 🎂' :
          occasion === 'anniversary' ? 'বিবাহবার্ষিকী 💍' : 'বিশেষ দিন 🎉';

        const salutation = u.honorific ? ` ${u.honorific}` : '';
        const preMsg =
          `🎉 *আগামীকাল বিশেষ দিন${salutation}!* 🗓️\n\n` +
          `আগামীকাল *${contactName}*-এর *${occasionLabelBn}* (${tomorrowBnDate})!\n` +
          (contactPhone ? `📞 নম্বর: ${contactPhone}\n` : '') +
          `\n💌 আপনি কি তার জন্য এখনই একটি অ্যানিমেটেড উইশ কার্ড সেট করে রাখতে চান? তাহলে আমি সময়মতো স্বয়ংক্রিয়ভাবে পাঠিয়ে দেব!\n\n` +
          `👉 *"হ্যাঁ"* লিখলে আগামীকাল রাত ১২:০০ টায় সেট করে রাখব (অথবা সময় বলুন, যেমন: *"হ্যাঁ, সকাল ৯টায় পাঠিও"*)। না চাইলে *"না"* লিখুন।`;

        // Store 24h pending wish offer state so user's simple reply ("হ্যাঁ" / "হ্যাঁ সকাল ৯টায়") schedules the Wish!
        userSpecialDateWishPromptState.set(u._id.toString(), {
          specialDateId: String(sd._id),
          contactId: linkedContact ? String(linkedContact._id) : undefined,
          contactName,
          contactPhone,
          occasion,
          occasionLabelBn,
          eventDateStr: tomorrowDateStr,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000
        });

        await sendWhatsAppAlert(targetNumber, preMsg);
        console.log(`🎂 [SpecialDateScheduler] Sent 1-day-before reminder for "${sd.title}" to ${targetNumber}`);
      }
    } catch (err) {
      console.error('[SpecialDateScheduler] Error checking 1-day-before special date reminders:', err);
    }
  };

  // Automated polite WhatsApp assistant reminders for receivable debts (পাওনা) on their due date
  // Sends only during polite daytime hours in Dhaka (10:00 AM - 8:00 PM) and once per due date
  const checkAndSendDebtDueReminders = async () => {
    try {
      const now = new Date();
      const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const dhakaHour = parseInt(
        new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', hour: '2-digit', hour12: false }).format(now),
        10
      );

      if (dhakaHour < 10 || dhakaHour >= 20) {
        return;
      }

      const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
      const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

      const dueDebts = await Debt.find({
        type: 'lent',
        status: { $in: ['pending', 'partial'] },
        autoReminderEnabled: { $ne: false },
        personPhone: { $exists: true, $nin: ['', null] },
        dueDate: { $gte: startOfDay, $lte: endOfDay },
        reminderSentDate: { $ne: dhakaDateStr }
      }).limit(25);

      for (const candidate of dueDebts) {
        const remaining = (candidate.amount || 0) - (candidate.paidAmount || 0);
        if (remaining <= 0) continue;

        // Atomic claim to prevent duplicate WhatsApp reminders across ticks/restarts
        const claimed = await Debt.findOneAndUpdate(
          {
            _id: candidate._id,
            status: { $in: ['pending', 'partial'] },
            reminderSentDate: { $ne: dhakaDateStr }
          },
          { $set: { reminderSentDate: dhakaDateStr } },
          { new: true }
        );
        if (!claimed) continue;

        const result = await sendDebtPaymentReminder(claimed, { isAuto: true });
        if (result.success) {
          console.log(`💰📩 [DebtReminderScheduler] Sent polite due-date reminder to ${claimed.personName} (${result.sentTo}) for debt ${claimed._id}`);
        } else {
          // Roll back claim so the next tick can retry if transient failure
          await Debt.updateOne({ _id: claimed._id, reminderSentDate: dhakaDateStr }, { $unset: { reminderSentDate: 1 } }).catch(() => {});
          console.warn(`[DebtReminderScheduler] Failed for debt ${claimed._id}: ${result.reason}`);
        }
      }
    } catch (err) {
      console.error('[DebtReminderScheduler] Error checking due debt reminders:', err);
    }
  };

  // Run on startup
  setTimeout(checkAndDispatchReminders, 2000);
  setTimeout(checkAndSendNightlyFollowUp, 10000);
  setTimeout(checkAndDispatchRamadanAlerts, 3000);
  setTimeout(checkAndDispatchPregnancyAlerts, 15000);
  setTimeout(checkAndSendSpecialDatePreReminders, 12000);
  setTimeout(checkAndSendDebtDueReminders, 20000);

  // Clock-aligned dispatcher: Synchronized strictly to clock boundaries (:00.000, :15.000, :30.000, :45.000)
  // Guarantees that at the exact minute turnover (e.g. 12:00:00), reminders fire immediately with zero second delay!
  const scheduleClockAlignedTicks = () => {
    const now = Date.now();
    const msUntilNextMark = 15000 - (now % 15000);

    setTimeout(() => {
      checkAndDispatchReminders();
      checkAndDispatchRamadanAlerts();
      processDuePendingSosCalls().catch(() => {});
      scheduleClockAlignedTicks();
    }, msUntilNextMark);
  };

  scheduleClockAlignedTicks();

  // Check nightly follow-up every 2 minutes
  setInterval(checkAndSendNightlyFollowUp, 120000);
  // Check weekly pregnancy milestones every 15 minutes
  setInterval(checkAndDispatchPregnancyAlerts, 15 * 60 * 1000);
  // Check 1-day-before birthday/anniversary reminders every 15 minutes
  setInterval(checkAndSendSpecialDatePreReminders, 15 * 60 * 1000);
  // Check due-date receivable debt reminders every 15 minutes
  setInterval(checkAndSendDebtDueReminders, 15 * 60 * 1000);
  // Check active alarm ringers every 5 seconds (for rapid 15s rings)
  setInterval(checkAndFireAlarmRingers, 5000);
};
