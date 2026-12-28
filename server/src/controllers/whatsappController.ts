import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import jwt from 'jsonwebtoken';
import { Request, Response } from 'express';
import { GoogleGenerativeAI } from '@google/generative-ai';
import User from '../models/User';
import OtpToken from '../models/OtpToken';
import Reminder from '../models/Reminder';
import Wish from '../models/Wish';
import TodoList from '../models/TodoList';
import Note from '../models/Note';
import Contact from '../models/Contact';
import SpecialDate from '../models/SpecialDate';
import AITrainingRule from '../models/AITrainingRule';
import UserDocument from '../models/UserDocument';
import SystemSettings from '../models/SystemSettings';
import Debt from '../models/Debt';
import Expense from '../models/Expense';
import UserUsageLog from '../models/UserUsageLog';
import { checkUserAccess, normalizeMobile } from '../utils/subscriptionHelper';
import { getMaintenanceStatus, updateMaintenanceCache } from '../services/maintenanceService';
import { triggerSosAlert, updateEmergencyProfile, resolveSosAlert, acknowledgeSosContactResponse } from '../services/sosService';
import { analyzeMessage, analyzeAudioMessage, transcribeAudioMessage, classifyWhatsAppIntentWithGemini, WhatsAppGeminiRoute, formatTime12Hour, parseBengaliTime, parseRelativeDate, matchRelativeDuration, cleanPersonName, hasExplicitDateOrDay, invalidateRulesCache, getLastUserTurn } from '../services/aiWhatsAppService';
import { searchReminders, formatReminderMatchMessage, formatMultipleRemindersMessage } from '../services/memoryRetrievalService';
import { deliverWishCard, getOccasionImageUrl, getOccasionTitle, consumeTemplateFallback } from '../services/wishDeliveryService';
import ErrorLog from '../models/ErrorLog';
import {
  resolveMeetingParticipants,
  sendMeetingInvitation,
  sendMeetingPreReminder,
  sendMeetingFinalAlert,
  sendMeetingCancellationNotice,
  sendMeetingRescheduledNotice,
  parseMeetingIntent,
  extractMeetingTopic
} from '../services/meetingService';
import { cancelAlarmRinger, hasActiveAlarmOrCall } from '../services/reminderScheduler';
import {
  synthesizeBanglaFemaleVoice,
  sendMetaWhatsAppAudioBuffer,
  shouldAlsoSendTextAlongsideVoice
} from '../services/voiceReplyService';
import { getRamadanTimes, matchDistrict, RAMADAN_DUAS, formatBanglaTime, BD_DISTRICTS } from '../services/ramadanService';
import {
  parseExpenseInput,
  parseIncomeInput,
  recordExpense,
  recordIncome,
  getExpenseSummary,
  getIncomeSummaryForDate,
  getIncomeSummaryForRange,
  getIncomeSummaryForMonth,
  getIncomeCategoryById,
  buildIncomeLoggedMessage,
  buildDailyIncomeQueryMessage,
  buildRangeIncomeQueryMessage,
  buildMonthlyIncomeQueryMessage,
  getUserBudgetStatus,
  computeExpenseBudgetStatus,
  formatBudgetAlertBlock,
  getExpenseSummaryForDate,
  getExpenseSummaryForMonth,
  getExpenseSummaryForRange,
  detectExpenseCategory,
  getExpenseCategoryById,
  buildExpenseLoggedMessage,
  buildDailyExpenseQueryMessage,
  buildMonthlyExpenseQueryMessage,
  buildRangeExpenseQueryMessage,
  deleteExpenseByIndex,
  deleteExpenseByTitle,
  deleteLastExpense,
  deleteAllExpensesForDate,
  buildExpenseDeletedMessage,
  buildExpenseDeleteChoiceMessage,
  parseExpenseEditIntent,
  updateExpenseByIndex,
  updateExpenseByTitle,
  updateLastExpense,
  buildExpenseUpdatedMessage,
  buildFilteredExpenseQueryMessage,
  filterExpensesByKeyword,
  enToBnDigits,
  formatTaka,
  bnToEnDigits
} from '../services/expenseService';
import {
  recordInvestment,
  recordInvestmentReturn,
  getInvestmentSummary,
  findInvestmentByQuery,
  buildInvestmentLoggedMessage,
  buildInvestmentReturnMessage,
  buildInvestmentSummaryMessage,
  buildSingleInvestmentMessage
} from '../services/investmentService';
import {
  parseDebtInput,
  parseDebtWithAI,
  looksDebtRelated,
  cleanPersonName as cleanDebtPersonName,
  parseSingleDebtLine,
  recordDebt,
  deleteDebts,
  settleDebtByPerson,
  getDebtSummary,
  getPersonDebtSummary,
  buildDebtLoggedMessage,
  buildMultipleDebtsLoggedMessage,
  buildDebtSettledMessage,
  buildDebtDeletedMessage,
  buildDebtSummaryMessage,
  buildPersonDebtMessage,
  ParsedDebt,
  ParsedDebtItem
} from '../services/debtService';
import { handleWhatsAppPeriodCommand, looksPeriodRelated } from '../services/periodService';
import { handleWhatsAppPregnancyCommand, looksPregnancyRelated } from '../services/pregnancyService';
import { detectFeatureGuide } from '../services/featureGuideService';
import {
  ExportFormat,
  GeneratedExportFile,
  convertAnyTextByFormat,
  convertFileBufferByFormat,
  detectDocumentExportIntent,
  isConvertibleFileToPdf
} from '../services/textToPdfService';
import {
  ParsedImageResizeIntent,
  detectImageResizeIntent,
  isGenericResizePrompt,
  resizeImageBuffer,
  detectMultiImagePdfIntent,
  buildImagesToPdfBuffer
} from '../services/imageProcessingService';
import { detectDocumentCategory, saveFileToDisk, uploadBufferToMeta, findMatchingDocument, findMatchingDocumentWithVersion, convertEnglishDigitsToBengali, formatDocumentListMessage, calculateItemDuration, getDocumentBuffer, extractCleanDocumentTitleAndNotes, analyzeDocumentWithAI, isConsumableItem, extractNewDocumentTitle } from '../services/documentService';

export interface ReminderActionState {
  reminderId: string;
  title: string;
  waitingForTime: boolean;
  expiresAt: number;
}

export interface WishPendingState {
  recipientPhone?: string;
  occasion: string;
  message?: string;
  date?: string;
  time?: string;
  sendNow?: boolean;
  waitingForName: boolean;
  expiresAt: number;
}

export interface DocumentPendingState {
  mediaId: string;
  mimeType: string;
  filename: string;
  buffer: Buffer;
  isImage: boolean;
  expiresAt: number;
}

export interface PendingReminderState {
  title: string;
  time: string;
  formattedTime: string;
  category?: string;
  customMessage?: string;
  expiresAt: number;
}

export interface ExpenseContextState {
  targetDate: Date;
  dateLabelBn: string;
  expenses: Array<{ id: string; title: string; amount: number }>;
  expiresAt: number;
}

export interface SpecialDateWishPromptState {
  specialDateId: string;
  contactId?: string;
  contactName: string;
  contactPhone?: string;
  occasion: 'birthday' | 'anniversary' | 'custom';
  occasionLabelBn: string;
  eventDateStr: string;
  expiresAt: number;
}

// In-memory state tracking for active reminder prompts, wish prompts, pending document uploads, and expense context
export const userReminderState = new Map<string, ReminderActionState>();
export const userWishState = new Map<string, WishPendingState>();
export const userSpecialDateWishPromptState = new Map<string, SpecialDateWishPromptState>();
export const userDocPendingState = new Map<string, DocumentPendingState>();
export const userDocSelectPendingState = new Map<
  string,
  { docs: Array<{ id: string; title: string }>; expiresAt: number }
>();
export const userLastMediaContext = new Map<string, { buffer: Buffer; mimeType: string; filename: string; expiresAt: number }>();
export const userLastTextContext = new Map<string, { text: string; expiresAt: number }>();
export const userTextToPdfPendingState = new Map<string, { targets: ExportFormat[]; expiresAt: number }>();
export const userRecentImagesContext = new Map<string, Array<{ buffer: Buffer; mimeType: string; filename: string; receivedAt: number }>>();
export const userImageResizePendingState = new Map<string, { intent?: ParsedImageResizeIntent; expiresAt: number }>();

interface IncomingImageBatchItem {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  mediaId: string;
  caption: string;
}

interface IncomingImageBatchState {
  items: IncomingImageBatchItem[];
  inFlight: number;
  timer: NodeJS.Timeout | null;
  userId: string;
  salutation: string;
}

const userIncomingImageBatch = new Map<string, IncomingImageBatchState>();
const IMAGE_ALBUM_BATCH_WAIT_MS = 2200;

const RECENT_IMAGE_TTL_MS = 15 * 60 * 1000;

function getRecentImagesForUser(fromNumber: string) {
  const now = Date.now();
  const list = (userRecentImagesContext.get(fromNumber) || []).filter(item => now - item.receivedAt <= RECENT_IMAGE_TTL_MS);
  if (list.length === 0) {
    userRecentImagesContext.delete(fromNumber);
  } else {
    userRecentImagesContext.set(fromNumber, list);
  }
  return list;
}

function pushRecentImageForUser(fromNumber: string, item: { buffer: Buffer; mimeType: string; filename: string }) {
  const existing = getRecentImagesForUser(fromNumber);
  existing.push({ ...item, receivedAt: Date.now() });
  const trimmed = existing.slice(-10);
  userRecentImagesContext.set(fromNumber, trimmed);
  return trimmed;
}

async function deliverResizedImageToWhatsApp(
  fromNumber: string,
  sourceBuffer: Buffer,
  sourceFilename: string,
  intent: ParsedImageResizeIntent,
  salutation: string
): Promise<void> {
  try {
    const result = await resizeImageBuffer(sourceBuffer, {
      widthPx: intent.widthPx,
      heightPx: intent.heightPx,
      dpi: intent.dpi,
      maxKb: intent.maxKb,
      fit: intent.fit,
      format: intent.format,
      label: intent.label,
      baseFilename: sourceFilename,
      presetId: intent.presetId
    });
    const sent = await sendMetaWhatsAppFile(fromNumber, result.buffer, result.filename, result.mimeType, undefined, true);
    if (!sent) {
      await sendMetaWhatsAppMessage(fromNumber, '⚠️ ছবিটি রিসাইজ হয়েছে কিন্তু WhatsApp-এ পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }
  } catch (err: any) {
    console.error('[ImageResize] Error:', err);
    await sendMetaWhatsAppMessage(fromNumber, `⚠️ ছবিটি রিসাইজ করা সম্ভব হয়নি: ${err?.message || 'অজানা ত্রুটি'}`);
  }
}

async function deliverMultiImagePdfToWhatsApp(
  fromNumber: string,
  images: Array<{ buffer: Buffer; mimeType: string; filename: string }>,
  salutation: string,
  options?: { isNid?: boolean; title?: string }
): Promise<void> {
  try {
    const pdfResult = await buildImagesToPdfBuffer(images, {
      layout: options?.isNid ? 'nid' : 'auto',
      title: options?.title || (options?.isNid ? 'NID_Card_1Page' : 'Smriti_Images_PDF'),
      smartCrop: true
    });
    const kbText = (pdfResult.buffer.length / 1024).toFixed(1);
    const caption = `✅ *আপনার ${pdfResult.imageCount}টি ছবি সুন্দরভাবে ক্রপ ও সাজিয়ে ${pdfResult.pageCount}টি A4 পেজে (উপর-নিচ) PDF তৈরি করা হয়েছে${salutation}!* 📄\n📦 *ফাইল সাইজ:* ${kbText} KB`;
    const sent = await sendMetaWhatsAppFile(fromNumber, pdfResult.buffer, pdfResult.filename, pdfResult.mimeType, caption, true);
    if (sent) {
      userRecentImagesContext.delete(fromNumber);
    } else {
      await sendMetaWhatsAppMessage(fromNumber, '⚠️ PDF তৈরি হয়েছে কিন্তু WhatsApp-এ পাঠাতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }
  } catch (err: any) {
    console.error('[MultiImagePdf] Error:', err);
    await sendMetaWhatsAppMessage(fromNumber, `⚠️ ছবিগুলো দিয়ে PDF তৈরি করা সম্ভব হয়নি: ${err?.message || 'অজানা ত্রুটি'}`);
  }
}

async function flushIncomingImageBatch(fromNumber: string): Promise<void> {
  const batch = userIncomingImageBatch.get(fromNumber);
  if (!batch) return;
  if (batch.inFlight > 0) return; // Wait until remaining parallel downloads finish
  userIncomingImageBatch.delete(fromNumber);

  const items = batch.items;
  if (items.length === 0) return;

  const salutation = batch.salutation;
  const userId = batch.userId;

  // Push all received batch images into recent queue and update last media context
  let recentImages = getRecentImagesForUser(fromNumber);
  for (const item of items) {
    recentImages = pushRecentImageForUser(fromNumber, {
      buffer: item.buffer,
      mimeType: item.mimeType,
      filename: item.filename
    });
    userLastMediaContext.set(fromNumber, {
      buffer: item.buffer,
      mimeType: item.mimeType,
      filename: item.filename,
      expiresAt: Date.now() + 30 * 60 * 1000
    });
  }

  // WhatsApp attaches an album caption to the FIRST image (or any image in the batch)
  const combinedCaption = items
    .map(i => (i.caption || '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();

  const lastItem = items[items.length - 1];

  // 1. Multi-image album sent together (2+ images at once!)
  if (items.length >= 2) {
    if (combinedCaption) {
      const multiPdfIntent = detectMultiImagePdfIntent(combinedCaption);
      const exportIntent = detectDocumentExportIntent(combinedCaption);

      if (multiPdfIntent.isMultiImagePdf || (exportIntent && exportIntent.targets.includes('pdf'))) {
        await sendMetaWhatsAppMessage(
          fromNumber,
          `📄 ঠিক আছে${salutation}! আপনার ${items.length}টি ছবি সুন্দরভাবে ক্রপ ও সাজিয়ে ১ পেজে (উপর-নিচ) PDF তৈরি করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
        );
        await deliverMultiImagePdfToWhatsApp(fromNumber, items, salutation, {
          isNid: multiPdfIntent.isNidOrCard || items.length === 2
        });
        return;
      }

      const resizeIntent = detectImageResizeIntent(combinedCaption);
      if (resizeIntent) {
        await sendMetaWhatsAppMessage(
          fromNumber,
          `🖼️ ঠিক আছে${salutation}! আপনার ${items.length}টি ছবি *${resizeIntent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
        );
        for (const item of items) {
          await deliverResizedImageToWhatsApp(fromNumber, item.buffer, item.filename, resizeIntent, salutation);
        }
        return;
      }

      if (exportIntent && exportIntent.targets.length > 0) {
        const labelsText = exportIntent.targets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');
        await sendMetaWhatsAppMessage(
          fromNumber,
          `📄 ঠিক আছে${salutation}! আপনার ছবিটি *${labelsText}* ফরম্যাটে রূপান্তর করা হচ্ছে... ⏳`
        );
        await deliverExportedFormatsToWhatsApp(fromNumber, exportIntent.targets, salutation, fmt =>
          convertFileBufferByFormat(fmt, lastItem.buffer, lastItem.mimeType, lastItem.filename)
        );
        return;
      }

      // Save all album images to vault with caption
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const aiAnalysis = await analyzeDocumentWithAI({
          rawText: combinedCaption,
          buffer: item.buffer,
          mimeType: item.mimeType,
          filename: item.filename,
          isImage: true
        });
        const diskResult = await saveFileToDisk(item.buffer, item.filename, item.mimeType);
        await UserDocument.create({
          userId,
          mobile: fromNumber,
          title: items.length > 1 ? `${aiAnalysis.title} (${idx + 1})` : aiAnalysis.title,
          fileName: diskResult.fileName,
          fileUrl: diskResult.fileUrl,
          fileSize: diskResult.fileSize,
          mimeType: item.mimeType,
          category: aiAnalysis.category,
          tags: aiAnalysis.tags,
          notes: aiAnalysis.notes || undefined,
          metaMediaId: item.mediaId,
          fileData: item.buffer.toString('base64')
        });
      }
      await sendMetaWhatsAppMessage(
        fromNumber,
        `✅ *আপনার ${items.length}টি ছবি সফলভাবে মেমোরিতে সংরক্ষণ করেছি${salutation}!* 📁\n\n💡 এক পেজে উপর-নিচ PDF বানাতে চাইলে লিখুন: *"pdf করে দাও"*`
      );
      return;
    }

    // Multiple images sent together WITHOUT caption -> prompt ONCE clearly
    userDocPendingState.set(fromNumber, {
      mediaId: lastItem.mediaId,
      mimeType: lastItem.mimeType,
      filename: lastItem.filename,
      buffer: lastItem.buffer,
      isImage: true,
      expiresAt: Date.now() + 10 * 60 * 1000
    });
    await sendMetaWhatsAppMessage(
      fromNumber,
      `🪪 *আসসালামু আলাইকুম${salutation}! আপনার ${items.length}টি ছবি পেয়েছি।*\n\n• এক পেজে উপর-নিচ (NID স্টাইল ক্রপ করে) PDF বানাতে লিখুন: *"pdf করে দাও"*\n• পাসপোর্ট/কাস্টম সাইজে রিসাইজ করতে লিখুন: *"pp size"* বা *"300x300 px"*\n• স্মৃতিতে সেভ করতে ফাইলের নাম লিখে পাঠান।`
    );
    return;
  }

  // 2. Single image in batch
  const single = items[0];

  // Pending resize flow (user previously typed "pp size" and now sent the image)
  if (!combinedCaption && userImageResizePendingState.has(fromNumber)) {
    const pendingResize = userImageResizePendingState.get(fromNumber)!;
    userImageResizePendingState.delete(fromNumber);
    if (Date.now() <= pendingResize.expiresAt && pendingResize.intent) {
      await sendMetaWhatsAppMessage(
        fromNumber,
        `🖼️ ঠিক আছে${salutation}! আপনার ছবিটি *${pendingResize.intent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
      );
      await deliverResizedImageToWhatsApp(fromNumber, single.buffer, single.filename, pendingResize.intent, salutation);
      return;
    }
  }

  if (combinedCaption) {
    const captionResizeIntent = detectImageResizeIntent(combinedCaption);
    if (captionResizeIntent) {
      await sendMetaWhatsAppMessage(
        fromNumber,
        `🖼️ ঠিক আছে${salutation}! আপনার ছবিটি *${captionResizeIntent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
      );
      await deliverResizedImageToWhatsApp(fromNumber, single.buffer, single.filename, captionResizeIntent, salutation);
      return;
    }

    const captionMultiPdf = detectMultiImagePdfIntent(combinedCaption);
    const captionExport = detectDocumentExportIntent(combinedCaption);
    if (
      recentImages.length >= 2 &&
      (captionMultiPdf.isMultiImagePdf || (captionExport && captionExport.targets.includes('pdf')))
    ) {
      await sendMetaWhatsAppMessage(
        fromNumber,
        `📄 ঠিক আছে${salutation}! আপনার ${recentImages.length}টি ছবি সুন্দরভাবে ক্রপ ও সাজিয়ে ১ পেজে (উপর-নিচ) PDF তৈরি করা হচ্ছে... ⏳`
      );
      await deliverMultiImagePdfToWhatsApp(fromNumber, recentImages, salutation, {
        isNid: captionMultiPdf.isNidOrCard || recentImages.length === 2
      });
      return;
    }

    if (captionExport && captionExport.targets.length > 0) {
      const convertibleTargets = captionExport.targets.filter(fmt => {
        if (fmt === 'pdf') return isConvertibleFileToPdf(single.mimeType, single.filename);
        return true;
      });
      if (convertibleTargets.length === 0) {
        await sendMetaWhatsAppMessage(fromNumber, '⚠️ দুঃখিত, এই ফাইলটি আপনার চাওয়া ফরম্যাটে রূপান্তর করা যাচ্ছে না।');
        return;
      }
      const labelsText = convertibleTargets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');
      await sendMetaWhatsAppMessage(
        fromNumber,
        `📄 ঠিক আছে${salutation}! আপনার "${single.filename}" ফাইলটি *${labelsText}* ফরম্যাটে রূপান্তর করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
      );
      await deliverExportedFormatsToWhatsApp(fromNumber, convertibleTargets, salutation, fmt =>
        convertFileBufferByFormat(fmt, single.buffer, single.mimeType, single.filename)
      );
      return;
    }

    const aiAnalysis = await analyzeDocumentWithAI({
      rawText: combinedCaption,
      buffer: single.buffer,
      mimeType: single.mimeType,
      filename: single.filename,
      isImage: true
    });
    const diskResult = await saveFileToDisk(single.buffer, single.filename, single.mimeType);
    await UserDocument.create({
      userId,
      mobile: fromNumber,
      title: aiAnalysis.title,
      fileName: diskResult.fileName,
      fileUrl: diskResult.fileUrl,
      fileSize: diskResult.fileSize,
      mimeType: single.mimeType,
      category: aiAnalysis.category,
      tags: aiAnalysis.tags,
      notes: aiAnalysis.notes || undefined,
      metaMediaId: single.mediaId,
      fileData: single.buffer.toString('base64')
    });
    const categoryLine = aiAnalysis.category && aiAnalysis.category !== 'Other' ? `\n📂 *ক্যাটাগরি:* ${aiAnalysis.category}` : '';
    const cleanDisplayNotes =
      aiAnalysis.notes && !/(?:save\s*kore\s*rakho|save\s*koro|সেভ\s*করে\s*রাখো|সেভ\s*করো)/i.test(aiAnalysis.notes)
        ? `\n📝 *নোট:* ${aiAnalysis.notes}`
        : '';
    await sendMetaWhatsAppMessage(
      fromNumber,
      `✅ *আপনার ফাইলটি সফলভাবে মেমোরিতে সংরক্ষণ করেছি${salutation}!* 📁\n\n📄 *ফাইলের নাম:* ${aiAnalysis.title}${categoryLine}\n📅 *তারিখ:* ${new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })}${cleanDisplayNotes}`
    );
    return;
  }

  // Single image WITHOUT caption
  userDocPendingState.set(fromNumber, {
    mediaId: single.mediaId,
    mimeType: single.mimeType,
    filename: single.filename,
    buffer: single.buffer,
    isImage: true,
    expiresAt: Date.now() + 10 * 60 * 1000
  });
  const multiImgHint =
    recentImages.length >= 2
      ? `\n\n🪪 *মোট ${recentImages.length}টি ছবি পেয়েছি!* এক পেজে উপর-নিচ (NID স্টাইল) PDF বানাতে লিখুন: *"pdf করে দাও"*`
      : `\n💡 পাসপোর্ট/কাস্টম সাইজে রিসাইজ করতে লিখুন: *"pp size"* বা *"300x300 px"*`;
  await sendMetaWhatsAppMessage(
    fromNumber,
    `📄 *আসসালামু আলাইকুম${salutation}! আপনার ছবিটি পেয়েছি।*\n\nএই ফাইলটি স্মৃতিতে কি নামে সেভ করে রাখবো?\n(যেমন লিখে পাঠান: *"আমার প্রেসক্রিপশন"*, *"এনআইডি কার্ড"*)${multiImgHint}\n💡 Word (.docx) বানাতে চাইলে লিখুন: *"word করে দাও"*${recentImages.length < 2 ? `\n💡 PDF ফাইল বানাতে চাইলে লিখুন: *"pdf করে দাও"*` : ''}`
  );
}

const EXPORT_FORMAT_LABELS: Record<ExportFormat, { label: string; icon: string }> = {
  pdf: { label: 'PDF', icon: '📄' },
  word: { label: 'Word (.docx)', icon: '📝' },
  txt: { label: 'TXT (.txt)', icon: '📃' }
};

async function deliverExportedFormatsToWhatsApp(
  fromNumber: string,
  targets: ExportFormat[],
  salutation: string,
  generator: (fmt: ExportFormat) => Promise<GeneratedExportFile>
): Promise<void> {
  const uniqueTargets = Array.from(new Set(targets));
  for (const fmt of uniqueTargets) {
    const info = EXPORT_FORMAT_LABELS[fmt];
    try {
      const generated = await generator(fmt);
      const sent = await sendMetaWhatsAppFile(
        fromNumber,
        generated.buffer,
        generated.filename,
        generated.mimeType,
        `✅ আপনার ${info.label} ফাইল প্রস্তুত${salutation}! ${info.icon}`
      );
      if (!sent) {
        await sendMetaWhatsAppMessage(fromNumber, `⚠️ ${info.label} তৈরি হয়েছে, কিন্তু হোয়াটসঅ্যাপে পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।`);
      }
    } catch (err: any) {
      console.error(`[WhatsAppDoc] Export (${fmt}) error:`, err?.message || err);
      await sendMetaWhatsAppMessage(fromNumber, `⚠️ দুঃখিত, ${info.label} ফাইলে রূপান্তর করতে সমস্যা হয়েছে।`);
    }
  }
}
export const userPendingReminderState = new Map<string, PendingReminderState>();
export const lastRescheduledReminder = new Map<string, { reminderId: string; title: string; updatedAt: number }>();
export const userExpenseContext = new Map<string, ExpenseContextState>();
export const userReminderEditState = new Map<string, { reminderId: string; title: string; expiresAt: number }>();
export const userReminderListContext = new Map<string, number>();

/**
 * Extract 1-based item index (or -1 for last) from Bengali, Banglish, or English text/voice commands
 * e.g. "1 number delete koro", "এক নাম্বারটা ডিলিট করো", "দুই নম্বর বাদ দাও", "একটা ডিলিট করো", "প্রথমটা মুছে ফেলো"
 */
export const extractDeleteTargetIndex = (rawText: string): number | undefined => {
  if (!rawText) return undefined;
  let normalized = bnToEnDigits(rawText.trim())
    // Normalize Bengali spoken number words (standalone or attached to টা/টি/নম্বর/নাম্বার/তম)
    .replace(/(?:প্রথম|১ম|এক)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '1 ')
    .replace(/(?:দ্বিতীয়|দ্বিতীয়|২য়|২য়|দুই|দুটো)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '2 ')
    .replace(/(?:তৃতীয়|তৃতীয়|৩য়|৩য়|তিন|তিনটে)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '3 ')
    .replace(/(?:চতুর্থ|৪র্থ|চার|চারটে)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '4 ')
    .replace(/(?:পঞ্চম|৫ম|পাঁচ|পাচ)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '5 ')
    .replace(/(?:ষষ্ঠ|৬ষ্ঠ|ছয়|ছয়)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '6 ')
    .replace(/(?:সপ্তম|৭ম|সাত)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '7 ')
    .replace(/(?:অষ্টম|৮ম|আট)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '8 ')
    .replace(/(?:নবম|৯ম|নয়|নয়)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '9 ')
    .replace(/(?:দশম|১০ম|দশ)(?=\s*(?:নম্বর|নাম্বার|নং|number|nmbr|numbr|no|টা|টি|ের|ta|ti)|\s|$)/gi, '10 ')
    // Normalize Banglish/English spoken number words
    .replace(/\b(?:ek|ak|one|first|1st|protom|prothom)(?:ta|ti)?\b/gi, '1 ')
    .replace(/\b(?:dui|duto|two|second|2nd|ditiyo)(?:ta|ti)?\b/gi, '2 ')
    .replace(/\b(?:tin|teen|three|third|3rd|tritiyo)(?:ta|ti)?\b/gi, '3 ')
    .replace(/\b(?:char|chaar|car|four|fourth|4th)(?:ta|ti)?\b/gi, '4 ')
    .replace(/\b(?:pach|paach|panch|five|fifth|5th)(?:ta|ti)?\b/gi, '5 ')
    .replace(/\b(?:choy|six|sixth|6th)(?:ta|ti)?\b/gi, '6 ')
    .replace(/\b(?:sat|shat|seven|seventh|7th)(?:ta|ti)?\b/gi, '7 ')
    .replace(/\b(?:at|aat|eight|eighth|8th)(?:ta|ti)?\b/gi, '8 ')
    .replace(/\b(?:noy|nine|ninth|9th)(?:ta|ti)?\b/gi, '9 ')
    .replace(/\b(?:dosh|ten|tenth|10th)(?:ta|ti)?\b/gi, '10 ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Explicit "X number / নম্বর / নাম্বার"
  const explicitIndexMatch = normalized.match(/(?:^|\s)(\d{1,2})\s*(?:number|nmbr|numbr|no|নম্বর|নাম্বার|নং|তম)(?:ের|er)?\s*(?:ta|ti|টা|টি)?/i);
  if (explicitIndexMatch) {
    return parseInt(explicitIndexMatch[1], 10);
  }

  // 2. Bare "X ta delete koro" (without currency words)
  const bareIndexMatch = normalized.match(/^\s*(\d{1,2})\s*(?:ta|ti|টা|টি)?\s*(?:delete|dlt|del|remove|ডিলিট|মুছে|মুছ|বাদ|সরাই|সরিয়ে|সরাও|কেটে|বাতিল|ফেলে|ফেলো)/i);
  if (bareIndexMatch && !/(?:টাকা|taka|takar|tk|৳)/i.test(rawText)) {
    return parseInt(bareIndexMatch[1], 10);
  }

  // 3. Last / শেষেরটা
  if (/(?:last|shesh|sesh|শেষ|শেষের|লাস্ট|লাস্টের)(?:\s*(?:ta|ti|er\s*ta|এর\s*টা|টা|টি))?/i.test(rawText)) {
    return -1;
  }

  return undefined;
};

export interface PendingMedicineItem {
  name: string;
  routine: string[];
  mealTiming: string;
  durationDays: number;
  customTimes?: Record<string, string>;
  endDate?: Date;
  mealTimingText?: string;
}

export interface PendingMedicineState {
  medicines: PendingMedicineItem[];
  expiresAt: number;
}

export const userPendingMedicineState = new Map<string, PendingMedicineState>();

/**
 * Auto-migrate legacy notes where debts were accidentally saved as a Note instead of in Debt collection
 */
export const ensureLegacyDebtNotesMigrated = async (userId: any): Promise<number> => {
  try {
    const debtCount = await Debt.countDocuments({ userId });
    if (debtCount > 0) return 0;

    const candidateNotes = await Note.find({
      userId,
      $or: [
        { title: /(?:পাওনা|দেনা|ধার|বাকি|পাওয়া)/i },
        { content: /(?:কাছে\s*পাবো|kache\s*pabo|ধার\s*দেনা|টাকা\s*পাব|ar\s*kache\s*taka\s*pabo)/i }
      ]
    });

    let migratedCount = 0;
    for (const cNote of candidateNotes) {
      const lines = (cNote.content || '').split(/\r?\n+/).map((l: string) => l.trim()).filter(Boolean);
      let migratedFromThisNote = false;
      for (const l of lines) {
        const parsed = parseSingleDebtLine(l);
        if (parsed) {
          await recordDebt(userId, parsed.personName, parsed.amount, parsed.type, { notes: 'Auto-migrated from note' });
          migratedCount++;
          migratedFromThisNote = true;
        }
      }
      if (migratedFromThisNote) {
        await Note.deleteOne({ _id: cNote._id });
      }
    }
    return migratedCount;
  } catch (err) {
    console.error('Error auto-migrating legacy debt notes:', err);
    return 0;
  }
};

/**
 * Clean up accidental expenses created from debt sentences and sanitize dirty Debt personNames
 */
export const cleanupAccidentalDebtExpenses = async (userId: any): Promise<number> => {
  try {
    const res = await Expense.deleteMany({
      userId,
      $or: [
        { title: /(?:kache\s*pabo|কাছে\s*পাবো|pabo\s*ami|\bpabo\b|পাবো|পাব)/i },
        { title: /(?:asad\s*ar\s*kache|manik\s*vai|pias\s*ar\s*kache)/i }
      ]
    });

    const dirtyDebts = await Debt.find({ userId });
    for (const d of dirtyDebts) {
      const cleaned = cleanDebtPersonName(d.personName);
      if (cleaned && cleaned !== d.personName) {
        d.personName = cleaned;
        await d.save();
      }
    }

    // Also clean up any accidental Note created from a debt settlement sentence (e.g. "পিয়াস টাকা দিয়েছে", "পিয়াসের টাকা দেওয়া", "পিয়াসের টাকা পরিশোধ")
    await Note.deleteMany({
      userId,
      $or: [
        { title: /(?:টাকা\s*দিয়েছে|টাকা\s*দিয়ে\s*দিয়েছে|টাকা\s*দিছে|টাকা\s*দেওয়া|টাকা\s*পরিশোধ|পাওনা\s*পরিশোধ|taka\s*diye\s*diche)/i },
        { content: /(?:পাওনা\s*পরিশোধ\s*হয়েছে|পিয়াস\s*[৩3]\s*হাজার\s*দিয়েছে)/i }
      ]
    });

    // Reconcile if Pias has accidental duplicate lent entries of 4000 and 3000 created from "pias ar kache 4 k taka petam o 3 k back diche"
    const piasDebts = await Debt.find({
      userId,
      personName: { $regex: /^(?:পিয়াস|পিয়াস|pias|piyas)$/i },
      type: 'lent',
      status: { $in: ['pending', 'partial'] }
    }).sort({ createdAt: 1 });
    if (piasDebts.length >= 2) {
      const has4k = piasDebts.some(d => d.amount === 4000 && d.paidAmount === 0);
      const has3k = piasDebts.some(d => d.amount === 3000 && d.paidAmount === 0);
      if (has4k && has3k) {
        await settleDebtByPerson(userId, 'পিয়াস', 3000, 'received', 4000);
      }
    }

    return res.deletedCount || 0;
  } catch (err) {
    console.error('Error cleaning accidental debt expenses:', err);
    return 0;
  }
};

export async function parseMedicinePrescriptionText(text: string): Promise<{
  medicines: PendingMedicineItem[];
  hasStartDate: boolean;
  startDate?: Date;
  startDateLabel?: string;
} | null> {
  if (!text || typeof text !== 'string') return null;
  const raw = text.trim();
  const lower = raw.toLowerCase();

  // If user has delete/cancel intent or is asking a question/inquiry, NEVER parse as new prescription
  if (/(?:delete|remove|del|ডিলিট|মুছে|মুছ|বাতিল|cancel|ক্যান্সেল|ফেলে|বাদ)\b/i.test(lower)) {
    return null;
  }
  if (
    raw.endsWith('?') ||
    /\b(?:ki\s*ki|কি\s*কি|কী\s*কী|kon\s*kon|কোন\s*কোন|ki\s+osud|ki\s+osudh|কি\s+ওষুধ|কী\s+ওষুধ|kono\s*list|কোনো\s*লিস্ট|list\s*ache|list\s*axhe|list\s*ase|লিস্ট\s*আছে|তালিকা\s*আছে|ache\s*kina|axhe\s*kina|ase\s*kina|আছে\s*কিনা|jante\s*caichi|jante\s*chai|জানতে\s*চাই|জানতে\s*চাচ্ছি|koy\s*din|koi\s*din|koto\s*din|কয়দিন|কতদিন|বাকি\s*আছে|baki\s*ache|baki\s*ase|কখন\s*খাব|kokhon\s*khabo)\b/i.test(lower)
  ) {
    return null;
  }

  const hasSpecificDrugName = /(?:নাপা|napa|প্যারাসিটামল|paracetamol|সেক্লো|seclo|অ্যান্টাসিড|antacid|ফ্ল্যাজিল|flagyl|অ্যামোক্সিসিলিন|amoxicillin|এজিথ্রোমাইসিন|azithromycin|ম্যাক্সপ্রো|maxpro|সারজেল|sergel|প্যানটনিক|pantonic|প্যানটোপ্রাজল|pantoprazole|অমিপ্রাজল|omeprazole|মন্টিন|montene|মোন্টাস|montas|হিস্টাসিন|histasin|ফেভেক্স|fexofenadine|ফেক্সো|ক্যালসিয়াম|calcium|ভিটামিন|vitamin|ইনসুলিন|insulin|neofloxin|zis|enterogermina|cefixime|alastrol|ebat|ebastine|torax|\bace\b|h\+)/i.test(lower);

  const hasMedKeyword = hasSpecificDrugName || /(?:ওষুধ|ঔষধ|মেডিসিন|tablet|medicine|capsule|ট্যাবলেট|ক্যাপসুল|ডাক্তার|প্রেসক্রিপশন|osudh|osud|ousodh|ousud|oshudh|oshud|গ্যাস্ট্রিক|গ্যাস|gas|gastric|প্রেসার|ডায়াবেটিস|সিরাপ|syrup)/i.test(lower);

  const hasExplicitDosage = /(?:১\+১\+১|1\+1\+1|১\+০\+১|1\+0\+1|০\+১\+১|0\+1\+1|১\+০\+০|1\+0\+0|০\+০\+১|0\+0\+1|\b[১-৩1-3]\s*বেলা\b|\b[১-৩1-3]\s*bela\b|\b[১-৩1-3]\s*bar\b|\b[১-৩1-3]\s*times\b|camos|চামচ|spoon|tablets?|টা\s*kore|capsules?|ড্রপ|drops?|খাবারের\s*আগে|খাবারের\s*পরে|khabar\s*age|khabar\s*pore|ভরা\s*পেটে|খালি\s*পেটে)/i.test(lower);

  const hasMorningSlot = /(?:সকাল|sokal|shokal|morning)/i.test(lower);
  const hasNoonSlot = /(?:দুপুর|dupur|noon|lunch)/i.test(lower);
  const hasNightSlot = /(?:রাত|rat|raat|night|dinner)/i.test(lower);
  const slotCount = [hasMorningSlot, hasNoonSlot, hasNightSlot].filter(Boolean).length;
  const hasMultipleSlots = slotCount >= 2;

  const hasClockTime = /(?:\d{1,2}|[০-৯]{1,2})(?::(?:\d{2}|[০-৯]{2}))?\s*(?:tay|tai|ta|টায়|টায়|টা|am|pm)/i.test(lower);
  const isBuyOrFetchTask = /(?:নিতে\s*হবে|কিনতে\s*হবে|আনতে\s*হবে|আনব|কিনব|নিব|nite\s*hobe|kinte\s*hobe|ante\s*hobe|buy|pick\s*up)/i.test(lower);

  const hasDuration = /(?:[০-৯\d]+)\s*(?:দিন|din|days?|সপ্তাহ|weeks?|মাস|months?)|(?:[০-৯\d]+)\s*(?:তারিখ|তারিখে|tarik|tarikh|october|november|december|january|february|march|april|may|june|july|august|september|অক্টোবর|নভেম্বর|ডিসেম্বর|জানুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর)?\s*(?:পর্যন্ত|porjonto|porjanto|till|until)|(?:পর্যন্ত|porjonto|porjanto|till|until)\s*(\d{1,2}|[০-৯]{1,2})/i.test(lower);

  // Simple one-time reminders (e.g. "Osudh nite hobe aj rat 8 tay mone koriye dio") must go to Gemini's create_reminder, NOT prescription parser!
  if (isBuyOrFetchTask && !hasExplicitDosage && !hasDuration) {
    return null;
  }
  if (hasClockTime && !hasExplicitDosage && !hasDuration && !hasMultipleSlots) {
    return null;
  }

  const isRealCourse =
    hasExplicitDosage ||
    (hasMedKeyword && hasDuration) ||
    (hasSpecificDrugName && hasMultipleSlots) ||
    (hasMultipleSlots && hasDuration);

  if (!isRealCourse) {
    return null;
  }

  const bnToEnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  const toBn = (n: number | string) => n.toString().replace(/\d/g, d => bnDigits[d] || d);

  // Live Bangladesh Date
  const now = new Date();
  const dhakaStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [curYear, curMonth, curDay] = dhakaStr.split('-').map(Number);
  const todayDhaka = new Date(Date.UTC(curYear, curMonth - 1, curDay, 0, 0, 0));

  // Detect explicit start date
  let hasStartDate = false;
  let startDate: Date = todayDhaka;
  let startDateLabel = 'আজ';

  if (/\b(?:আজ|আজকে|aj|ajke|today|এখন|akhon)\s*(?:থেকে|theke)?\b/i.test(lower)) {
    hasStartDate = true;
    startDate = todayDhaka;
    startDateLabel = 'আজ';
  } else if (/\b(?:কাল|কালকে|আগামীকাল|kal|kalke|agamikal|tomorrow)\s*(?:থেকে|theke)?\b/i.test(lower)) {
    hasStartDate = true;
    const tomorrow = new Date(todayDhaka);
    tomorrow.setDate(tomorrow.getDate() + 1);
    startDate = tomorrow;
    startDateLabel = 'আগামীকাল';
  } else if (/\b(?:পরশু|পরশুদিন|porshu)\s*(?:থেকে|theke)?\b/i.test(lower)) {
    hasStartDate = true;
    const porshu = new Date(todayDhaka);
    porshu.setDate(porshu.getDate() + 2);
    startDate = porshu;
    startDateLabel = 'পরশু';
  } else {
    const dateMatch = lower.match(/(\d{1,2}|[০-৯]{1,2})\s*(?:তারিখ|তারিখে|tarik|tarikh)\s*(?:থেকে|theke)?/i);
    if (dateMatch) {
      const dNum = parseInt(dateMatch[1].replace(/[০-৯]/g, m => bnDigits[m] || m), 10);
      if (dNum >= 1 && dNum <= 31) {
        hasStartDate = true;
        let tMonth = curMonth - 1;
        let tYear = curYear;
        if (dNum < curDay) {
          tMonth += 1;
          if (tMonth > 11) { tMonth = 0; tYear += 1; }
        }
        startDate = new Date(Date.UTC(tYear, tMonth, dNum, 0, 0, 0));
        startDateLabel = `${dNum} তারিখ`;
      }
    }
  }

  // Detect target End Date (e.g. "27 tarikh porjonto", "27 October porjonto", "আগামী ২৭ তারিখ পর্যন্ত")
  let explicitEndDate: Date | undefined = undefined;
  const endMatch = lower.match(/(\d{1,2}|[০-৯]{1,2})\s*(?:তারিখ|তারিখে|tarik|tarikh|october|november|december|january|february|march|april|may|june|july|august|september|অক্টোবর|নভেম্বর|ডিসেম্বর|জানুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর)?\s*(?:পর্যন্ত|porjonto|porjanto|till|until)/i)
    || lower.match(/(?:পর্যন্ত|porjonto|porjanto|till|until)\s*(\d{1,2}|[০-৯]{1,2})/i);

  if (endMatch) {
    const dNum = parseInt(endMatch[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m), 10);
    if (dNum >= 1 && dNum <= 31) {
      let tMonth = curMonth - 1;
      let tYear = curYear;
      if (dNum < curDay) {
        tMonth += 1;
        if (tMonth > 11) { tMonth = 0; tYear += 1; }
      }
      explicitEndDate = new Date(Date.UTC(tYear, tMonth, dNum, 0, 0, 0, 0));
      hasStartDate = true;
    }
  }

  // --- METHOD 1: AI Prescription & Routine Parser (Gemini 2.5 Flash) ---
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const genAI = new GoogleGenerativeAI(apiKey);
      const prompt = `You are an expert medical prescription and reminder parser for Smriti Life (a personal assistant in Bangladesh).
A user sent the following medicine prescription / routine text (in Bengali, English, or Banglish):
"""
${raw}
"""

CURRENT BANGLADESH DATE: ${dhakaStr}

TASK:
Extract all medicine items, their doses/instructions, daily routine slot times, meal timing, duration, and start date.

CRITICAL RULES:
0. If the message is just a simple one-time reminder (e.g. "Osudh nite hobe aj rat 8 tay mone koriye dio", "babar osudh kinte hobe") without specific medicine names or a multi-day dosage course, return { "hasStartDate": false, "medicines": [] }! NEVER invent verb phrases like "Nite hobe", "Khete hobe", "Kinte hobe" as medicine names!
1. Ignore conversational commands and instruction lines like "reminder diow aj theke", "reminder dao", "mone koriye dio", "please", "আজ থেকে রিমাইন্ডার দিও". These are COMMANDS, NEVER medicines! NEVER include "reminder diow" or "reminder" as a medicine!
2. Each medicine name must be clean and include dose/strength if specified (e.g., "Neofloxin 1 চামচ", "Zis DS 1 চামচ", "Enterogermina 1টি").
3. Routine array MUST contain ONLY these exact slot strings:
   - "সকাল" (morning / sokal / sokale / breakfast / 1+0+0)
   - "দুপুর" (noon / dupur / dupure / lunch / 0+1+0)
   - "রাত" (night / rat / rate / raat / dinner / 0+0+1)
   Examples:
   - "sokal r rat a" -> ["সকাল", "রাত"]
   - "dupure 10 din" -> ["দুপুর"]
   - "3 bela" / "sokal dupur rat" -> ["সকাল", "দুপুর", "রাত"]
4. Meal timing:
   - "before" if before food ("খাবারের আগে", "khabar age", "before meal", or gastric antacids)
   - "after" if after food ("খাবারের পরে", "khabar pore", or default)
5. Duration:
   - Number of days. If one item specifies duration (e.g. "10 din") and others don't, apply the 10 days duration across all medicines from the same prescription unless specified otherwise. Default is 7 days.
6. Start Date:
   - "aj theke" / "আজ থেকে" -> hasStartDate: true, startDate: "${dhakaStr}"
   - "kal theke" / "কাল থেকে" -> hasStartDate: true, startDate: tomorrow
   - If user gave start date, set hasStartDate: true. Otherwise false.

Return JSON ONLY with this exact schema:
{
  "hasStartDate": true,
  "startDate": "YYYY-MM-DD",
  "medicines": [
    {
      "name": "Neofloxin 1 চামচ",
      "routine": ["সকাল", "রাত"],
      "mealTiming": "after",
      "durationDays": 10
    },
    {
      "name": "Zis DS 1 চামচ",
      "routine": ["সকাল", "রাত"],
      "mealTiming": "after",
      "durationDays": 10
    },
    {
      "name": "Enterogermina 1টি",
      "routine": ["দুপুর"],
      "mealTiming": "after",
      "durationDays": 10
    }
  ]
}`;

      const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash-preview'];
      let geminiResponded = false;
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
            setTimeout(() => reject(new Error(`Timeout ${modelName}`)), 7000)
          );
          const result: any = await Promise.race([
            model.generateContent([prompt]),
            timeoutPromise
          ]);
          const responseText = result.response.text();
          const parsed = JSON.parse(responseText.trim());

          if (parsed && Array.isArray(parsed.medicines)) {
            geminiResponded = true;
            const validMeds: PendingMedicineItem[] = [];
            for (const item of parsed.medicines) {
              const name = (item.name || '').trim();
              // Strict exclusion of command words & verb phrases as medicine
              if (
                !name ||
                /^(?:reminder|reminder\s*diow|diow|রিমাইন্ডার|দিও|osudh|medicine|ওষুধ|ঔষধ)$/i.test(name) ||
                /^(?:nite|kinte|ante|khete|khaite|khawa|neya|kena)\s*(?:hobe|hbe)?$/i.test(name) ||
                /^(?:নিতে|কিনতে|আনতে|খেতে|খাওয়া|নেওয়া|কেনা)\s*(?:হবে)?$/i.test(name)
              ) {
                continue;
              }
              const routine: string[] = [];
              const rawRoutines = Array.isArray(item.routine) ? item.routine : [item.routine];
              for (const r of rawRoutines) {
                const rStr = String(r).toLowerCase();
                if (rStr.includes('সকাল') || rStr.includes('morning') || rStr.includes('sokal')) routine.push('সকাল');
                else if (rStr.includes('দুপুর') || rStr.includes('noon') || rStr.includes('afternoon') || rStr.includes('dupur')) routine.push('দুপুর');
                else if (rStr.includes('রাত') || rStr.includes('night') || rStr.includes('rat') || rStr.includes('raat')) routine.push('রাত');
              }
              if (routine.length === 0) routine.push('সকাল', 'রাত');

              const durationDays = Number(item.durationDays) || 7;
              const mealTiming = item.mealTiming === 'before' ? 'before' : 'after';
              const mealTimingText = mealTiming === 'before' ? 'খাবারের আগে' : 'খাবারের পরে';

              validMeds.push({
                name,
                routine,
                mealTiming,
                mealTimingText,
                durationDays,
                customTimes: {},
                endDate: explicitEndDate
              });
            }

            if (validMeds.length > 0) {
              let finalStartDate = startDate;
              let finalHasStart = hasStartDate;
              if (parsed.hasStartDate && parsed.startDate) {
                const parts = parsed.startDate.split('-').map(Number);
                if (parts.length === 3) {
                  finalStartDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0));
                  finalHasStart = true;
                }
              }
              return {
                medicines: validMeds,
                hasStartDate: finalHasStart,
                startDate: finalStartDate,
                startDateLabel: startDateLabel || (finalHasStart ? 'আজ' : undefined)
              };
            }

            if (geminiResponded) {
              // Gemini explicitly said there are no real prescription medicines -> NEVER fall back to regex!
              return null;
            }
          }
        } catch (e) {
          // try next candidate model
        }
      }
    } catch (err) {
      console.warn('[parseMedicinePrescriptionText] Gemini parser error, using regex fallback:', err);
    }
  }

  // --- METHOD 2: Enhanced Robust Regex Fallback ---
  let rawSegments = raw
    .replace(/^(?:ডাক্তার|doctor|প্রেসক্রিপশন|prescription)[^\n:;,]*[:;,-]?\s*/i, '')
    .split(/(?:\r?\n|;|(?<=\b(?:দিন|din|days?))\s*[,&]\s*|(?<=\b(?:দিন|din|days?))\s+(?:আর|এবং|and)\s+|(?<=\b(?:খাব|হবে|khete\s*hbe))\s*[,&]\s*|\b[১-৯\d]+\.\s+)/i)
    .map(s => s.trim())
    .filter(s => s.length > 2);

  // Filter out pure command/instruction lines
  rawSegments = rawSegments.filter(s => {
    const sLower = s.toLowerCase().trim();
    if (/^(?:reminder|remindar|রিমাইন্ডার|alarm|অ্যালার্ম)\s*(?:diow|dio|dao|diyo|diben|den|set|koro|করো|দিও|দাও|দেন)?\s*(?:aj|ajke|kal|kalke|আজ|আজকে|কাল|কালকে)?\s*(?:theke|থেকে)?$/i.test(sLower)) return false;
    if (/^(?:aj|ajke|kal|kalke|আজ|আজকে|কাল|কালকে)\s*(?:theke|থেকে)$/i.test(sLower)) return false;
    if (/^(?:mone\s*koriye\s*di[ow]|মনে\s*করিয়ে\s*দিও)$/i.test(sLower)) return false;
    return true;
  });

  if (rawSegments.length === 0) rawSegments = [raw];

  // Scan across entire text for max duration (so all medicines in same prescription share the course duration)
  let maxDetectedDuration = 7;
  for (const s of rawSegments) {
    const dM = s.match(/([০-৯\d]+)\s*(?:দিন|din|days?)/i);
    if (dM) {
      const numStr = dM[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m);
      const parsedDays = parseInt(numStr, 10);
      if (parsedDays > maxDetectedDuration) maxDetectedDuration = parsedDays;
    }
  }

  const medicines: PendingMedicineItem[] = [];

  for (const seg of rawSegments) {
    const segLower = seg.toLowerCase();

    // Duration extraction
    let durationDays = maxDetectedDuration;
    const durMatch = segLower.match(/([০-৯\d]+)\s*(?:দিন|din|days?)/i);
    const weekMatch = segLower.match(/([০-৯\d]+)\s*(?:সপ্তাহ|weeks?)/i);
    const monthMatch = segLower.match(/([০-৯\d]+)\s*(?:মাস|months?)/i);

    if (durMatch) {
      const numStr = durMatch[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m);
      durationDays = parseInt(numStr, 10) || maxDetectedDuration;
    } else if (weekMatch) {
      const numStr = weekMatch[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m);
      durationDays = (parseInt(numStr, 10) || 1) * 7;
    } else if (monthMatch) {
      const numStr = monthMatch[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m);
      durationDays = (parseInt(numStr, 10) || 1) * 30;
    } else if (explicitEndDate) {
      durationDays = Math.max(1, Math.round((explicitEndDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1);
    }

    // Routine & custom slot times extraction
    let routine: string[] = [];
    const customTimes: Record<string, string> = {};

    if (/১\+১\+১|1\+1\+1|৩\s*বেলা|3\s*bela|সকাল.*দুপুর.*রাত|sokal.*dupur.*rat|তিন\s*বেলা/i.test(segLower)) {
      routine = ['সকাল', 'দুপুর', 'রাত'];
    } else if (/১\+০\+১|1\+0\+1|২\s*বেলা|2\s*bela|সকাল.*রাত|sokal.*rat|দুই\s*বেলা/i.test(segLower)) {
      routine = ['সকাল', 'রাত'];
    } else if (/সকাল.*দুপুর|sokal.*dupur|১\+১\+০|1\+1\+0/i.test(segLower)) {
      routine = ['সকাল', 'দুপুর'];
    } else if (/দুপুর.*রাত|dupur.*rat|০\+১\+১|0\+1\+1/i.test(segLower)) {
      routine = ['দুপুর', 'রাত'];
    } else if (/০\+০\+১|0\+0\+1|\b(?:রাত|রাতে|rate|raate|rat\s*e|rat\s*a)\b/i.test(segLower)) {
      routine = ['রাত'];
    } else if (/১\+০\+০|1\+0\+0|\b(?:সকাল|সকালে|sokal|shokal|sokale|sokal\s*e|sokal\s*a)\b/i.test(segLower)) {
      routine = ['সকাল'];
    } else if (/০\+১\+০|0\+1\+0|\b(?:দুপুর|দুপুরে|dupur|dupure|dupur\s*e|dupur\s*a)\b/i.test(segLower)) {
      routine = ['দুপুর'];
    } else {
      routine = ['সকাল', 'রাত'];
    }

    // Specific slot time overrides (e.g. "sokal 10 tay", "রাত ৯টায়")
    const sokalTime = segLower.match(/(?:sokal|shokal|সকাল)\s*(\d{1,2}|[০-৯]{1,2})/i);
    if (sokalTime) {
      const h = parseInt(sokalTime[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m), 10);
      if (h >= 1 && h <= 12) {
        customTimes['সকাল'] = `${h.toString().padStart(2, '0')}:00`;
      }
    }
    const ratTime = segLower.match(/(?:rat|raat|rate|রাত|রাতে)\s*(\d{1,2}|[০-৯]{1,2})/i);
    if (ratTime) {
      let h = parseInt(ratTime[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m), 10);
      if (h < 12 && h >= 1) h += 12;
      customTimes['রাত'] = `${h.toString().padStart(2, '0')}:00`;
    }

    // Meal timing extraction with minutes
    let mealTiming = 'after';
    let mealTimingText = 'খাবারের পরে';
    const isBefore = /(?:খাবারের\s*আগে|খাওয়ার\s*আগে|khabarer\s*age|khawar\s*age|khabar\s*.*age|khawar\s*.*age|before\s*(?:food|meal))/i.test(segLower) ||
                     /(?:গ্যাস্ট্রিক|গ্যাস|seclo|সেক্লো|সারজেল|sergel|maxpro|ম্যাক্সপ্রো|pantoprazole|প্যানটনিক)/i.test(segLower);

    const minMatch = segLower.match(/(\d{1,2}|[০-৯]{1,2})\s*(?:minute|minutes|min|mins|mnt|মিনিট)\s*(?:age|pore|আগে|পরে)/i)
      || segLower.match(/(?:age|pore|আগে|পরে)\s*(\d{1,2}|[০-৯]{1,2})\s*(?:minute|min|মিনিট)/i);

    if (minMatch) {
      const mNum = parseInt(minMatch[1].replace(/[০-৯]/g, m => bnToEnMap[m] || m), 10);
      if (mNum > 0 && mNum <= 120) {
        mealTiming = isBefore ? `before:${mNum}` : `after:${mNum}`;
        mealTimingText = isBefore ? `খাবারের ${toBn(mNum)} মিনিট আগে` : `খাবারের ${toBn(mNum)} মিনিট পরে`;
      }
    } else if (isBefore) {
      mealTiming = 'before';
      mealTimingText = 'খাবারের আগে';
    }

    // Clean medicine name preserving strength/dosage
    let cleanName = seg;
    cleanName = cleanName.replace(/mone\s*koriye\s*di[ow]|মনে\s*করিয়ে\s*দিও/gi, '');
    cleanName = cleanName.replace(/\b(?:reminder|remindar|রিমাইন্ডার)\s*(?:diow|dio|dao|diyo|diben|den|set|koro|করো|দিও|দাও|দেন)?\b/gi, '');
    cleanName = cleanName.replace(/\b(?:aj\s*thake|আজ\s*থেকে|aj\s*theke|আজকে\s*থেকে)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:aj|ajke|kal|kalke|আজ|আজকে|কাল|কালকে)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:agami|আগামী)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:\d{1,2}|[০-৯]{1,2})\s*(?:tarikh|tarik|তারিখ|তারিখে|october|november|december|january|february|march|april|may|june|july|august|september|অক্টোবর|নভেম্বর|ডিসেম্বর|জানুয়ারি|ফেব্রুয়ারি|মার্চ|এপ্রিল|মে|জুন|জুলাই|আগস্ট|সেপ্টেম্বর)?\s*(?:porjonto|porjanto|পর্যন্ত)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:khete\s*hobe|খেতে\s*হবে|khete\s*hbe|khawa\s*lagbe|খাওয়া\s*লাগবে)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:khabar|khabarer|khawar|খাবারের|খাওয়ার)\s*(?:\d{1,2}|[০-৯]{1,2})?\s*(?:minutes?|mins?|মিনিট)?\s*(?:age|pore|আগে|পরে)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:before|after)\s*(?:food|meal)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:sokal|dupur|rat|shokal|raat|সকাল|দুপুর|রাত)\s*(?:e|a|এ|য়)?\s*(?:\d{1,2}|[০-৯]{1,2})?\s*(?:tay|ta|টায়|টায়)?\b/gi, '');
    cleanName = cleanName.replace(/\b(?:\d{1,2}|[০-৯]{1,2})\s*(?:tay|ta|টায়|টায়)\b/gi, '');
    cleanName = cleanName.replace(/\b[১-৩1-3]\s*(?:bela|বেলা)\s*(?:kore|করে)?\b/gi, '');
    cleanName = cleanName.replace(/\b(?:ey|ei|এই)?\s*(?:osudh|osud|oshudh|oshud|ওষুধ|ঔষধ|medicine|tablet|ট্যাবলেট)\s*(?:ta|টি|টা)?\b/gi, '');
    cleanName = cleanName.replace(/\b(?:r|ar|এবং|আর)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:doctor|ডাক্তার|আমাকে|আমারে|আমার|দিছে|দিয়েছে)\b/gi, '');
    cleanName = cleanName.replace(/\b(?:10|7|[০-৯\d]+)\s*(?:din|দিন|days?)\b/gi, '');
    cleanName = cleanName.replace(/\s+(?:kore|kore\s*a|kore\s*e|করে)\s*$/gi, '');
    cleanName = cleanName.replace(/[.,:;!\?_]+/g, ' ').replace(/\s+/g, ' ').trim();
    cleanName = cleanName.replace(/([a-zA-Z\u0980-\u09FF]+)\((\d+)\)/g, '$1 ($2)');
    if (cleanName.length > 0) cleanName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);

    // Reject non-medicine junk names or question words
    if (
      !cleanName ||
      cleanName.length < 2 ||
      /^(?:reminder|reminder\s*diow|diow|রিমাইন্ডার|দিও|osudh|osud|medicine|ওষুধ|ঔষধ|ki|ki\s*ki|কি|কি\s*কি|কী|কী\s*কী|list|লিস্ট)$/i.test(cleanName.trim()) ||
      /\b(?:jante|caichi|chaichi|kono\s*list|ache\s*kina|axhe\s*kina|khite\s*hobe|khete\s*hobe|জানতে|চাইছি|লিস্ট\s*আছে)\b/i.test(cleanName)
    ) {
      continue;
    }

    medicines.push({
      name: cleanName,
      routine,
      mealTiming,
      mealTimingText,
      durationDays,
      customTimes,
      endDate: explicitEndDate
    });
  }

  if (medicines.length === 0) return null;

  return {
    medicines,
    hasStartDate,
    startDate,
    startDateLabel
  };
}

export async function createMedicineRemindersFromPending(
  userId: any,
  medicines: PendingMedicineItem[],
  startDate: Date
): Promise<{ count: number; startDateBn: string; routineSummary: string }> {
  // Purge any accidental "Reminder diow" or "reminder" items from existing user medicine reminders
  try {
    await Reminder.updateMany(
      { userId, category: 'medicine' },
      { $pull: { medicines: { name: { $regex: /^(?:reminder|reminder\s*diow|রিমাইন্ডার)/i } } } }
    );
  } catch (e) {}

  const routineTimes: Record<string, string> = {
    'সকাল': '08:30',
    'Morning': '08:30',
    'দুপুর': '13:30',
    'Afternoon': '13:30',
    'রাত': '21:00',
    'Night': '21:00'
  };

  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  const toBn = (n: number | string) => n.toString().replace(/\d/g, d => bnDigits[d] || d);

  const slotMedsMap: Record<string, Array<{
    name: string;
    mealTiming: string;
    durationDays: number;
    startDate: Date;
    endDate: Date;
    customTime?: string;
  }>> = {
    'সকাল': [],
    'দুপুর': [],
    'রাত': []
  };

  let maxDuration = 7;
  let overallEndDate: Date | null = null;

  for (const med of medicines) {
    // Strictly skip command words
    if (/^(?:reminder|reminder\s*diow|রিমাইন্ডার)/i.test(med.name.trim())) {
      continue;
    }

    const duration = med.durationDays || 7;
    if (duration > maxDuration) maxDuration = duration;

    const startD = new Date(startDate);
    startD.setHours(0, 0, 0, 0);

    const endD = med.endDate ? new Date(med.endDate) : new Date(startD);
    if (!med.endDate) {
      endD.setDate(endD.getDate() + duration - 1);
    }
    endD.setHours(0, 0, 0, 0);
    if (!overallEndDate || endD > overallEndDate) {
      overallEndDate = endD;
    }

    for (const rItem of med.routine) {
      const slotKey = rItem.includes('সকাল') || rItem.toLowerCase().includes('morning') ? 'সকাল'
        : rItem.includes('দুপুর') || rItem.toLowerCase().includes('afternoon') ? 'দুপুর'
        : 'রাত';

      const customTime = med.customTimes?.[slotKey];

      // Check if already in slot
      const existing = slotMedsMap[slotKey].find(m => m.name.toLowerCase() === med.name.toLowerCase());
      if (existing) {
        existing.mealTiming = med.mealTiming || 'after';
        existing.durationDays = duration;
        existing.startDate = startD;
        existing.endDate = endD;
        if (customTime) existing.customTime = customTime;
      } else {
        slotMedsMap[slotKey].push({
          name: med.name,
          mealTiming: med.mealTiming || 'after',
          durationDays: duration,
          startDate: startD,
          endDate: endD,
          customTime
        });
      }
    }
  }

  // Live Bangladesh Date and Time
  const nowDhaka = new Date();
  const currentDhakaTime = nowDhaka.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Dhaka',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit'
  }); // Format "HH:mm" e.g. "23:20"

  const currentDhakaDate = nowDhaka.toLocaleDateString('en-CA', {
    timeZone: 'Asia/Dhaka'
  }); // Format "YYYY-MM-DD" e.g. "2026-11-05"

  const startDStr = startDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

  // Create or merge slot reminders
  let totalSlots = 0;
  const slotSummaries: string[] = [];

  const slotIcons: Record<string, string> = {
    'সকাল': '🌅',
    'দুপুর': '☀️',
    'রাত': '🌙'
  };

  for (const slotKey of ['সকাল', 'দুপুর', 'রাত'] as const) {
    let medsForSlot = slotMedsMap[slotKey].filter(m => !/^(?:reminder|reminder\s*diow|রিমাইন্ডার)/i.test(m.name.trim()));
    if (medsForSlot.length === 0) continue;

    const slotTitle = `${slotKey}ের ওষুধ`;
    const slotCustomTime = medsForSlot.find(m => m.customTime)?.customTime;
    const slotTime = slotCustomTime || routineTimes[slotKey] || '08:30';

    // If start date is today and slot time has ALREADY passed for today (e.g. creating 8:30 AM / 9:00 PM reminder at 11:20 PM):
    // Mark lastDispatchedDate as today so it DOES NOT dispatch immediately in the middle of the night!
    const isSlotPassedForToday = (startDStr === currentDhakaDate && slotTime <= currentDhakaTime);

    const existing = await Reminder.findOne({
      userId,
      category: 'medicine',
      medicineRoutine: slotKey,
      status: { $in: ['Pending', 'Snoozed'] }
    });

    if (existing) {
      let combined = (existing.medicines || []).filter(item => !/^(?:reminder|reminder\s*diow|রিমাইন্ডার)/i.test(item.name.trim()));
      for (const m of medsForSlot) {
        const idx = combined.findIndex(item => item.name.toLowerCase() === m.name.toLowerCase());
        if (idx >= 0) combined[idx] = m;
        else combined.push(m);
      }
      existing.medicines = combined;
      existing.status = 'Pending';
      existing.time = slotTime;
      existing.date = startDate;
      if (isSlotPassedForToday) {
        existing.lastDispatchedDate = currentDhakaDate;
      }
      await existing.save();
      totalSlots++;
    } else {
      await Reminder.create({
        userId,
        title: slotTitle,
        category: 'medicine',
        description: `${slotKey}ের ওষুধের তালিকা (${medsForSlot.length}টি)`,
        date: startDate,
        time: slotTime,
        repeat: 'Daily',
        medicineRoutine: slotKey,
        medicines: medsForSlot,
        status: 'Pending',
        isAlarm: false,
        lastDispatchedDate: isSlotPassedForToday ? currentDhakaDate : undefined
      });
      totalSlots++;
    }

    const itemsText = medsForSlot.map(m => {
      let timing = 'খাবারের পরে';
      if (m.mealTiming?.includes(':')) {
        const [dir, mins] = m.mealTiming.split(':');
        timing = dir === 'before' ? `খাবারের ${toBn(mins)} মিনিট আগে` : `খাবারের ${toBn(mins)} মিনিট পরে`;
      } else if (m.mealTiming === 'before') {
        timing = 'খাবারের আগে';
      }
      return `   • ${m.name} (${toBn(m.durationDays)} দিন, ${timing})`;
    }).join('\n');

    slotSummaries.push(`${slotIcons[slotKey]} *${slotTitle}* (⏰ ${formatTime12Hour(slotTime)}):\n${itemsText}`);
  }

  const startDayBn = startDate.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
    timeZone: 'Asia/Dhaka'
  });

  const endDayBn = overallEndDate ? overallEndDate.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Dhaka'
  }) : '';

  const startDateBn = endDayBn
    ? `${startDayBn} (মেয়াদ: ${toBn(maxDuration)} দিন, ${endDayBn} পর্যন্ত)`
    : startDayBn;

  return {
    count: totalSlots,
    startDateBn,
    routineSummary: slotSummaries.join('\n\n')
  };
}

export interface AggregatedMedicine {
  name: string;
  durationDays: number;
  startDate?: Date;
  endDate?: Date;
  routines: Array<{
    slot: string;
    time: string;
    mealTiming: string;
  }>;
  status: string;
}

/**
 * Phonetic Romanization helper for Bengali text to enable cross-script matching (e.g. "নাপা" <-> "napa")
 */
export function romanizeBengali(str: string): string {
  if (!str) return '';
  const map: Record<string, string> = {
    'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri',
    'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
    'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng',
    'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
    'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n',
    'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
    'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
    'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
    'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't',
    'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri',
    'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
    '্': '', 'ং': 'ng', 'ঃ': '', 'ঁ': ''
  };
  return str.split('').map(ch => map[ch] !== undefined ? map[ch] : ch).join('').toLowerCase();
}

/**
 * Levenshtein distance for typo tolerance
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
    }
  }
  return d[m][n];
}

/**
 * Match a medicine query against user's saved medicine names with fuzzy/typo/anagram/romanization tolerance (e.g. "pana" -> "napa", "নাপা" -> "napa")
 */
export function matchMedicineName(query: string, candidateNames: string[]): string | null {
  const cleanQ = query.toLowerCase().replace(/[^a-z0-9\u0980-\u09FF\s]/g, ' ');
  const romanQ = romanizeBengali(cleanQ);
  const words = cleanQ.split(/\s+/).filter(w => w.length >= 2);

  // Stopwords to ignore when extracting medicine tokens
  const stopWords = new Set([
    'koi', 'koto', 'koy', 'din', 'baki', 'khabo', 'khete', 'hobe', 'hbe', 'lagbe',
    'sokal', 'dupur', 'rat', 'rate', 'sokale', 'dupure', 'camos', 'chamoch', 'spoon',
    'kore', 'ta', 'ti', 'ar', 'r', 'theke', 'aj', 'ajke', 'kal', 'kalke', 'reminder',
    'osudh', 'medicine', 'tablet', 'কয়দিন', 'কতদিন', 'বাকি', 'খাব', 'খাবো', 'খেতে', 'হবে',
    'লাগবে', 'সকাল', 'দুপুর', 'রাত', 'চামচ', 'করে', 'টা', 'টি', 'আর', 'থেকে', 'আজ', 'কাল', 'রিমাইন্ডার'
  ]);

  for (const name of candidateNames) {
    const cleanName = name.toLowerCase().trim();
    if (!cleanName) continue;
    const romanName = romanizeBengali(cleanName);

    // 1. Direct substring in query or romanized query
    if (cleanQ.includes(cleanName) || (romanName && romanQ.includes(romanName))) {
      return name;
    }

    // 2. Extract core name of candidate (e.g. "Neofloxin 1 চামচ" -> "neofloxin", "Zis DS 1 চামচ" -> "zis ds")
    const cleanCandWords = cleanName.split(/\s+/).filter(w => !stopWords.has(w) && !/^\d+$/.test(w));
    const coreCandName = cleanCandWords.join(' ');
    const romanCoreName = romanizeBengali(coreCandName);

    if (coreCandName && (cleanQ.includes(coreCandName) || (romanCoreName && romanQ.includes(romanCoreName)))) {
      return name;
    }

    // 3. Check individual words of candidate against meaningful query words
    const queryMeaningfulWords = words.filter(w => !stopWords.has(w));

    for (const cw of cleanCandWords) {
      const romanCw = romanizeBengali(cw);
      const candVars = Array.from(new Set([cw, romanCw].filter(Boolean)));

      for (const qw of queryMeaningfulWords) {
        const romanQw = romanizeBengali(qw);
        const queryVars = Array.from(new Set([qw, romanQw].filter(Boolean)));

        for (const qv of queryVars) {
          for (const cv of candVars) {
            // Exact word match (e.g. "neofloxin" === "neofloxin")
            if (qv === cv) return name;

            // Substring if word is long enough
            if (qv.length >= 4 && cv.length >= 4) {
              if (qv.includes(cv) || cv.includes(qv)) return name;
            }

            // Anagram match (e.g. "pana" vs "napa")
            if (qv.length >= 3 && cv.length >= 3 && Math.abs(qv.length - cv.length) <= 1) {
              const sortedQ = qv.split('').sort().join('');
              const sortedC = cv.split('').sort().join('');
              if (sortedQ === sortedC) return name;
            }

            // Levenshtein edit distance
            if (cv.length >= 4 && qv.length >= 4 && Math.abs(cv.length - qv.length) <= 2) {
              const dist = levenshteinDistance(qv, cv);
              if (cv.length <= 5 && dist <= 1) return name;
              if (cv.length > 5 && dist <= 2) return name;
            }
          }
        }
      }
    }
  }
  return null;
}

/**
 * Fetch and aggregate all distinct medicines for a user from their active and past reminders
 */
export async function getAggregatedMedicines(userId: any): Promise<AggregatedMedicine[]> {
  const reminders = await Reminder.find({ userId, category: 'medicine' }).sort({ date: 1 });
  const map = new Map<string, AggregatedMedicine>();

  for (const rem of reminders) {
    const slot = rem.medicineRoutine || (
      rem.time < '12:00' ? 'সকাল' : rem.time < '17:00' ? 'দুপুর' : 'রাত'
    );
    const time = rem.time || '08:30';

    if (rem.medicines && Array.isArray(rem.medicines) && rem.medicines.length > 0) {
      for (const m of rem.medicines) {
        const key = m.name.toLowerCase().trim();
        const timing = m.mealTiming || rem.mealTiming || 'after';
        const existing = map.get(key);

        if (existing) {
          if (!existing.routines.some(r => r.slot === slot)) {
            existing.routines.push({ slot, time, mealTiming: timing });
          }
          if (m.endDate && (!existing.endDate || new Date(m.endDate) > new Date(existing.endDate))) {
            existing.endDate = m.endDate;
          }
          if (m.durationDays && m.durationDays > existing.durationDays) {
            existing.durationDays = m.durationDays;
          }
        } else {
          map.set(key, {
            name: m.name.trim(),
            durationDays: m.durationDays || 7,
            startDate: m.startDate,
            endDate: m.endDate,
            routines: [{ slot, time, mealTiming: timing }],
            status: rem.status
          });
        }
      }
    } else {
      // Legacy single medicine reminder
      const cleanName = rem.title ? rem.title.replace(/\s*\([^)]*\)/g, '').trim() : 'ওষুধ';
      const key = cleanName.toLowerCase().trim();
      const timing = rem.mealTiming || 'after';
      const existing = map.get(key);

      if (existing) {
        if (!existing.routines.some(r => r.slot === slot)) {
          existing.routines.push({ slot, time, mealTiming: timing });
        }
        if (rem.endDate && (!existing.endDate || new Date(rem.endDate) > new Date(existing.endDate))) {
          existing.endDate = rem.endDate;
        }
      } else {
        map.set(key, {
          name: cleanName,
          durationDays: rem.durationDays || 7,
          startDate: rem.startDate || rem.date,
          endDate: rem.endDate,
          routines: [{ slot, time, mealTiming: timing }],
          status: rem.status
        });
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Handle user questions about medicine duration and remaining days ("নাপা আর কয়দিন খাব?", "pana koi din ache", "khabo r koto din")
 */
export async function handleMedicineInquiry(userId: any, queryText: string, userHonorific?: string): Promise<string | null> {
  const clean = queryText.toLowerCase().trim();

  // If user has delete/cancel intent, do not handle as status/list inquiry
  if (/(?:delete|remove|del|ডিলিট|মুছে|মুছ|বাতিল|cancel|ক্যান্সেল|ফেলে|বাদ)\b/i.test(clean)) {
    return null;
  }

  // Check if intent is inquiring about duration / remaining days / medicine list / routine status
  const hasDurationIntent = /(?:কয়দিন|কদ্দিন|কতদিন|কত\s*দিন|কয়\s*দিন|koi\s*din|koto\s*din|koy\s*din|koddin|how\s*many\s*days|শেষ\s*হবে|বাকি|baki|চলবে|খাব|খাবো|khabo|খেতে\s*হবে|khete\s*hobe|khite\s*hobe|khete\s*hbe|খাওয়া\s*লাগবে|খাবো\s*আর|খাব\s*আর|khabo\s*ar|রিমাইন্ডার\s*কি|কখন\s*খাব|কখন\s*খাবো|ki\s*ki|কি\s*কি|কী\s*কী|kon\s*kon|কোন\s*কোন|ki\s+osud|ki\s+osudh|কি\s+ওষুধ|কী\s+ওষুধ|লিস্ট|তালিকা|list|ache\s*kina|axhe\s*kina|ase\s*kina|আছে\s*কিনা|jante|জানতে|দেখাও|dekhao|বলো|bolo)/i.test(clean) || clean.endsWith('?');
  const hasMedicineIntent = /(?:ওষুধ|ঔষধ|মেডিসিন|medicine|med|osudh|osud|ousodh|ousud|oshudh|oshud|ট্যাবলেট|tablet|ক্যাপসুল|capsule|সিরাপ|syrup|কোর্স|course)/i.test(clean);
  const hasDirectRemainingIntent = /(?:khabo\s*r\s*koto\s*din|r\s*koto\s*din\s*khabo|r\s*koy\s*din\s*khabo|r\s*koi\s*din\s*khabo|khete\s*hobe\s*r\s*(?:koto|koi|koy)\s*din|r\s*(?:koto|koi|koy)\s*din\s*khete\s*hobe|আর\s*কত\s*দিন\s*খাব|আর\s*কয়\s*দিন\s*খাব|কত\s*দিন\s*খেতে\s*হবে|কয়\s*দিন\s*খেতে\s*হবে|আর\s*কত\s*দিন\s*খেতে\s*হবে|আর\s*কয়\s*দিন\s*খেতে\s*হবে|r\s*(?:koto|koi|koy)\s*din\s*baki|আর\s*কত\s*দিন\s*বাকি|আর\s*কয়\s*দিন\s*বাকি)/i.test(clean);

  const aggregated = await getAggregatedMedicines(userId);
  const candidateNames = aggregated.map(m => m.name);
  const matchedMedName = matchMedicineName(clean, candidateNames);

  // If neither medicine word, matched medicine name, nor direct remaining course question is present, return null
  if (!matchedMedName && !hasMedicineIntent && !hasDirectRemainingIntent) {
    return null;
  }

  // Must have an inquiry or status intent
  const isAskingForStatus = hasDurationIntent || hasDirectRemainingIntent || clean.includes('status') || /^(?:আমার\s*)?(?:ওষুধ|ঔষধ|মেডিসিন|osud|osudh|medicine)(?:ের)?\s*(?:রিমাইন্ডার|তালিকা|লিস্ট|list|reminder)?$/i.test(clean);
  if (!isAskingForStatus) {
    return null;
  }

  // Clear any accidental pending medicine prompt if user is asking an inquiry
  userPendingMedicineState.delete(userId.toString());

  const isEng = isPureEnglishText(queryText);
  const salutation = userHonorific ? ` ${userHonorific}` : '';
  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  const toBn = (n: number) => n.toString().replace(/\d/g, d => bnDigits[d] || d);
  const slotIcons: Record<string, string> = { 'সকাল': '🌅', 'দুপুর': '☀️', 'রাত': '🌙' };

  if (aggregated.length === 0) {
    return isEng
      ? `💊 You currently don't have any medicine reminders saved${salutation}.`
      : `💊 আপনার কোনো ওষুধের রিমাইন্ডার বর্তমানে সেভ করা নেই${salutation}।`;
  }

  // Check if user is asking about a specific time slot (e.g. "sokal a ki ki osud khete hobe")
  const isAskingMorning = /\b(?:সকাল|সকালে|সকালের|sokal|shokal|sokale|shokale|morning)\b/i.test(clean);
  const isAskingNoon = /\b(?:দুপুর|দুপুরে|দুপুরের|dupur|dupure|noon)\b/i.test(clean);
  const isAskingNight = /\b(?:রাত|রাতে|রাতের|rat|raat|rate|raate|night)\b/i.test(clean);
  const targetSlot = isAskingMorning && !isAskingNoon && !isAskingNight ? 'সকাল'
                   : isAskingNoon && !isAskingMorning && !isAskingNight ? 'দুপুর'
                   : isAskingNight && !isAskingMorning && !isAskingNoon ? 'রাত'
                   : null;

  if (targetSlot && !matchedMedName) {
    const now = new Date();
    const slotMeds = aggregated.filter(m => {
      let end = m.endDate ? new Date(m.endDate) : null;
      if (!end && m.startDate) {
        end = new Date(m.startDate);
        end.setDate(end.getDate() + (m.durationDays || 7) - 1);
      }
      const diffDays = end ? Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 1;
      const isEnded = (end && diffDays <= 0) || m.status === 'Completed';
      return !isEnded && m.routines.some(r => r.slot === targetSlot);
    });

    if (slotMeds.length === 0) {
      return `💊 বর্তমানে *${targetSlot}*-বেলা খাওয়ার জন্য কোনো সক্রিয় ওষুধের রিমাইন্ডার নেই${salutation}।`;
    }

    const slotLines = slotMeds.map((m, idx) => {
      const r = m.routines.find(rt => rt.slot === targetSlot) || m.routines[0];
      const mealStr = r?.mealTiming === 'before' ? 'খাবারের আগে' : 'খাবারের পরে';
      return `${toBn(idx + 1)}. 💊 *${m.name}* (${mealStr})`;
    }).join('\n');

    return `${slotIcons[targetSlot] || '💊'} *${targetSlot}-বেলার ওষুধের তালিকা${salutation}:*\n\n${slotLines}`;
  }

  // Determine target medicine: either explicitly matched (e.g. "pana", "napa") OR if user only has 1 medicine registered
  const targetMed = matchedMedName
    ? aggregated.find(m => m.name.toLowerCase() === matchedMedName.toLowerCase())
    : (aggregated.length === 1 ? aggregated[0] : null);

  // Case 1: Specific single medicine requested or only 1 medicine exists -> answer ONLY for that medicine
  if (targetMed) {
    const now = new Date();
    let end = targetMed.endDate ? new Date(targetMed.endDate) : null;
    if (!end && targetMed.startDate) {
      end = new Date(targetMed.startDate);
      end.setDate(end.getDate() + (targetMed.durationDays || 7) - 1);
    }
    const diffDays = end ? Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0;
    const isEnded = (end && diffDays <= 0) || targetMed.status === 'Completed';

    if (isEnded) {
      return isEng
        ? `💊 *${targetMed.name}*: The ${targetMed.durationDays}-day course for this medicine is already completed! ✅`
        : `💊 আপনার *${targetMed.name}* ওষুধের ${toBn(targetMed.durationDays)} দিনের কোর্স ইতিমধ্যে শেষ হয়ে গেছে! ✅`;
    }

    const endBnDate = end ? end.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', timeZone: 'Asia/Dhaka' }) : '';
    const endEnDate = end ? end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }) : '';

    const routinesText = targetMed.routines.map(r => {
      const tLabel = r.mealTiming === 'before' ? (isEng ? 'Before food' : 'খাবারের আগে') : (isEng ? 'After food' : 'খাবারের পরে');
      return `  • ${slotIcons[r.slot] || '⏰'} *${r.slot}* (${formatTime12Hour(r.time)}) - ${tLabel}`;
    }).join('\n');

    return isEng
      ? `💊 *${targetMed.name}* Medicine Reminder${salutation}:\n\n⏱️ *Remaining:* ${diffDays > 0 ? diffDays : 1} day(s) ${endEnDate ? `(Ends: ${endEnDate})` : ''}\n📅 *Total Course:* ${targetMed.durationDays} days\n\n⏰ *Routine:*\n${routinesText}`
      : `💊 আপনার *${targetMed.name}* ওষুধের তথ্য${salutation}:\n\n⏱️ *বাকি আছে:* আর *${toBn(diffDays > 0 ? diffDays : 1)} দিন* ${endBnDate ? `(শেষ হবে: ${endBnDate})` : ''}\n📅 *মোট কোর্স:* ${toBn(targetMed.durationDays)} দিন\n\n⏰ *খাওয়ার রুটিন:*\n${routinesText}`;
  }

  // Case 2: General medicine query with multiple medicines (e.g. "আমার ওষুধ আর কয়দিন বাকি?", "khabo r koto din")
  const now = new Date();
  const lines = aggregated.map((m, idx) => {
    let end = m.endDate ? new Date(m.endDate) : null;
    if (!end && m.startDate) {
      end = new Date(m.startDate);
      end.setDate(end.getDate() + (m.durationDays || 7) - 1);
    }
    const diffDays = end ? Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0;
    const isEnded = (end && diffDays <= 0) || m.status === 'Completed';
    const endBnDate = end ? end.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }) : '';
    const statusStr = isEnded ? '✓ কোর্স সম্পন্ন' : `বাকি ${toBn(diffDays > 0 ? diffDays : 1)} দিন (শেষ: ${endBnDate})`;
    const routineStr = m.routines.map(r => `${r.slot} [${r.mealTiming === 'before' ? 'আগে' : 'পরে'}]`).join(', ');

    return `${toBn(idx + 1)}. 💊 *${m.name}* - ${statusStr}\n   ⏰ রুটিন: ${routineStr}`;
  }).join('\n\n');

  return `📋 আপনার চলমান ওষুধের রিমাইন্ডার তালিকা${salutation}:\n\n${lines}\n\n💡 নির্দিষ্ট কোনো ওষুধ সম্পর্কে জানতে নাম লিখে জিজ্ঞেস করতে পারেন (যেমন: *"নাপা আর কয়দিন খাব?"*)।`;
}

/**
 * Helper to detect if a message is written in pure English (not Bangla or phonetic Banglish)
 */
export const isPureEnglishText = (text: string): boolean => {
  if (!text) return false;
  // If text contains Bengali script characters (0980-09FF), it's Bengali
  if (/[\u0980-\u09FF]/.test(text)) return false;

  const clean = text.toLowerCase().trim();

  // Common Banglish markers
  const banglishMarkers = /\b(?:kemon|acho|aso|achen|asen|bhalo|valo|tumi|apni|tumar|tomar|apnar|amar|amr|amake|koro|korun|dao|daw|pathao|pathan|dekhaw|dekhan|chai|khuje|mone|koriye|dio|diyo|shokal|sokal|dupur|bikal|bikele|sondha|shondha|raat|rat|pore|por|aj|aaj|ajke|aajke|kal|kaal|kalke|porshu|kothay|ase|ache|nai|hobena|hobe|bhai|vai|apu|bhaiya|chif|chief|seheri|sehri|sahari|romjan|ramadan|iftar|baki|khata|hisab|taka|poisa|ghonta|ghinta|ghanta|gonta|ginta|boro|choto|eta|oita|aita|brta)\b/i;
  if (banglishMarkers.test(clean)) return false;

  const englishWords = clean.match(/\b[a-z]{2,}\b/g) || [];
  if (englishWords.length === 0) return false;

  const commonEnglish = new Set([
    'hi', 'hello', 'hey', 'good', 'morning', 'afternoon', 'evening', 'night',
    'how', 'are', 'you', 'who', 'what', 'can', 'do', 'help', 'set', 'reminder',
    'alarm', 'meeting', 'tomorrow', 'today', 'tonight', 'for', 'at', 'pm', 'am',
    'please', 'thank', 'thanks', 'show', 'list', 'my', 'all', 'tasks', 'notes',
    'send', 'message', 'to', 'call', 'is', 'the', 'and', 'with', 'in', 'on',
    'about', 'cancel', 'delete', 'modify', 'update', 'time', 'date', 'wish',
    'birthday', 'happy', 'document', 'documents', 'prescription', 'file', 'files',
    'vault', 'card', 'download', 'view', 'need', 'want', 'wake', 'up'
  ]);

  const matchedEnglish = englishWords.filter((w) => commonEnglish.has(w));
  return matchedEnglish.length >= 1 && matchedEnglish.length / englishWords.length >= 0.5;
};

export interface WhatsAppReplyButton {
  id: string;
  title: string;
}

// Function to send interactive buttons via Meta API
export const sendMetaWhatsAppButtons = async (
  to: string,
  bodyText: string,
  buttons: Array<{ id: string; title: string }>,
  footerText?: string,
  headerText?: string,
  fallbackText?: string
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) return false;

  let formattedTo = to.trim();
  if (formattedTo.startsWith('+')) formattedTo = formattedTo.substring(1);
  else if (formattedTo.startsWith('01')) formattedTo = `88${formattedTo}`;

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
          recipient_type: 'individual',
          to: formattedTo,
          type: 'interactive',
          interactive: {
            type: 'button',
            ...(headerText ? { header: { type: 'text', text: headerText.substring(0, 60) } } : {}),
            body: { text: bodyText.substring(0, 1024) },
            ...(footerText ? { footer: { text: footerText.substring(0, 60) } } : {}),
            action: {
              buttons: buttons.slice(0, 3).map(b => ({
                type: 'reply',
                reply: {
                  id: b.id.substring(0, 256),
                  title: b.title.substring(0, 20)
                }
              }))
            }
          }
        }),
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      if (!response.ok) {
        console.warn(`[WhatsAppButtons] Attempt ${attempt} button error:`, data);
        if (attempt === 2) {
          if (fallbackText) {
            return await sendMetaWhatsAppMessage(to, fallbackText);
          }
          return false;
        }
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.log(`✅ [WhatsAppButtons] Interactive buttons sent successfully to ${formattedTo}`);
        return true;
      }
    } catch (err) {
      console.error(`[WhatsAppButtons] Network exception attempt ${attempt}:`, err);
      if (attempt === 2) {
        if (fallbackText) {
          return await sendMetaWhatsAppMessage(to, fallbackText);
        }
        return false;
      }
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  return false;
};

/**
 * Helper to detect user honorific/salutation choice in Bengali or English
 */
export const extractHonorificChoice = (text: string, isAlreadySet: boolean = false): string | null => {
  if (!text) return null;
  const clean = text.trim();
  const cmdMatch = clean.match(/^(?:\/title|\/honorific|\/callme|\/সম্বোধন)\s+(.+)$/i);
  const target = (cmdMatch ? cmdMatch[1] : clean).trim().toLowerCase();

  // 1. Explicit title instruction/phrase:
  // Requires explicit words like "আমাকে এখন থেকে বস বলবা", "আমাকে বস ডাকবেন", "আমাকে স্যার বলবেন", "এখন থেকে বস বলবেন", "call me boss", "vai bolben"
  const phraseMatch = target.match(/(?:(?:আমাকে|আমায়|amake|amay)\s*(?:এখন\s*থেকে|akhon\s*theke)?|(?:এখন\s*থেকে|akhon\s*theke)\s*(?:আমাকে|আমায়|amake|amay)?)\s+(চিফ|chief|chife|cheif|স্যার|sir|shir|স্যর|সার|বস|boss|bos|ভাই|ভাইয়া|ভায়া|ভাইরে|ভাইজান|vai|vaia|vaiya|vhai|vhaia|bhai|bhaiya|bhaia|bro|brother|আপু|আপি|আপা|আপ্পি|apu|api|apa|apuu|appu|sis|sister|ম্যাডাম|মেডাম|madam|ma'am|mam|medam)(?:\s*(?:বলে|হিসেবে))?\s*(?:ডাকবেন|সম্বোধন\s*করবেন|বলবেন|ডাকো|বলো|ডাকিস|বলিস|বলবা|ডাকবা|dakben|dakba|bolben|bolba)?/i) ||
    target.match(/(?:call\s+me)\s+(chief|sir|boss|bhai|vai|apu|madam)/i) ||
    target.match(/(চিফ|chief|chife|cheif|স্যার|sir|shir|স্যর|সার|বস|boss|bos|ভাই|ভাইয়া|ভায়া|ভাইরে|ভাইজান|vai|vaia|vaiya|vhai|vhaia|bhai|bhaiya|bhaia|bro|brother|আপু|আপি|আপা|আপ্পি|apu|api|apa|apuu|appu|sis|sister|ম্যাডাম|মেডাম|madam|ma'am|mam|medam)\s+(?:বলে|হিসেবে)\s+(?:ডাকবেন|সম্বোধন\s*করবেন|বলবেন|ডাকো|বলো|ডাকিস|বলিস|বলবা|ডাকবা|dakben|dakba|bolben|bolba)/i);

  if (phraseMatch || cmdMatch) {
    const raw = (cmdMatch ? cmdMatch[1] : phraseMatch ? (phraseMatch[1] || phraseMatch[2]) : '').toLowerCase();
    if (/চিফ|chief|chife|cheif/.test(raw)) return 'চিফ';
    if (/স্যার|sir|shir|স্যর|সার/.test(raw)) return 'স্যার';
    if (/বস|boss|bos/.test(raw)) return 'বস';
    if (/ভাই|ভাইয়া|ভায়া|vai|vaia|vaiya|vhai|vhaia|bhai|bhaiya|bro|brother/.test(raw)) return 'ভাই';
    if (/আপু|আপি|আপা|apu|api|apa|sis|sister/.test(raw)) return 'আপু';
    if (/ম্যাডাম|madam|ma'am|mam/.test(raw)) return 'ম্যাডাম';
  }

  // CRITICAL: If honorific is ALREADY SET, a standalone word (like "boss", "vai", "sir") MUST NEVER CHANGE it!
  // It ONLY changes if the user explicitly commanded above (e.g. "আমাকে এখন থেকে বস বলবা" or "/callme boss").
  if (isAlreadySet) {
    return null;
  }

  // 2. ONLY during initial onboarding (!isAlreadySet), accept standalone title words:
  // e.g. "vai", "vaia", "ভাই", "sir", "chief", "chife", "boss", "apu"
  const exactSingle = target.replace(/[।.,!?🎖️👔👑❤️🌸✨🤝\s]/g, '');
  if (/^(?:চিফ|chief|chife|cheif)$/i.test(exactSingle)) return 'চিফ';
  if (/^(?:স্যার|স্যর|সার|sir|shir)$/i.test(exactSingle)) return 'স্যার';
  if (/^(?:বস|boss|bos)$/i.test(exactSingle)) return 'বস';
  if (/^(?:ভাই|ভাইয়া|ভায়া|ভাইরে|ভাইজান|vai|vaia|vaiya|vhai|vhaia|bhai|bhaiya|bhaia|bro|brother)$/i.test(exactSingle)) return 'ভাই';
  if (/^(?:আপু|আপি|আপা|আপ্পি|apu|api|apa|apuu|appu|sis|sister)$/i.test(exactSingle)) return 'আপু';
  if (/^(?:ম্যাডাম|মেডাম|madam|ma'am|mam|medam)$/i.test(exactSingle)) return 'ম্যাডাম';

  // 3. Also during initial onboarding, accept conversational phrases like:
  // "vai bolchi", "vai bolbo", "vaiya bolben", "chife dakben", "sir dako"
  const notAction = !/\b(?:reminder|রিমাইন্ডার|ওষুধ|মিটিং|meeting|note|নোট|wish|উইশ|card|কার্ড|todo|টুডু)\b/i.test(target);
  if (notAction) {
    if (/\b(?:vai|vaia|vaiya|vhai|vhaia|bhai|bhaiya|bhaia|ভাই|ভাইয়া|ভায়া|ভাইরে)\b/i.test(target)) return 'ভাই';
    if (/\b(?:apu|api|apa|আপু|আপি|আপা)\b/i.test(target)) return 'আপু';
    if (/\b(?:চিফ|chief|chife|cheif)\b/i.test(target)) return 'চিফ';
    if (/^(?:স্যার|স্যর|সার|sir|shir)\b/i.test(target)) return 'স্যার';
    if (/^(?:বস|boss|bos)\b/i.test(target)) return 'বস';
    if (/^(?:ম্যাডাম|মেডাম|madam|ma'am|mam)\b/i.test(target)) return 'ম্যাডাম';
  }

  return null;
};

// Function to send an interactive CTA URL button via Meta API (opens website link in browser)
export const sendMetaWhatsAppCtaUrl = async (
  to: string,
  bodyText: string,
  displayText: string,
  url: string,
  headerText?: string,
  footerText?: string
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) return false;

  let formattedTo = to.trim();
  if (formattedTo.startsWith('+')) formattedTo = formattedTo.substring(1);
  else if (formattedTo.startsWith('01')) formattedTo = `88${formattedTo}`;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const interactivePayload: any = {
        type: 'cta_url',
        body: { text: bodyText },
        action: {
          name: 'cta_url',
          parameters: {
            display_text: displayText.substring(0, 20),
            url: url
          }
        }
      };

      if (headerText) {
        interactivePayload.header = {
          type: 'text',
          text: headerText.substring(0, 60)
        };
      }
      if (footerText) {
        interactivePayload.footer = {
          text: footerText.substring(0, 60)
        };
      }

      const response = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: formattedTo,
          type: 'interactive',
          interactive: interactivePayload
        }),
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      if (!response.ok) {
        console.warn(`[WhatsAppCtaUrl] Attempt ${attempt} error:`, data);
        if (attempt === 2) return false;
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.log(`✅ [WhatsAppCtaUrl] CTA URL button sent successfully to ${formattedTo}`);
        return true;
      }
    } catch (err) {
      console.error(`[WhatsAppCtaUrl] Network exception attempt ${attempt}:`, err);
      if (attempt === 2) return false;
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  return false;
};

// Function to send interactive list menu via Meta API (Bottom-sheet native selector)
export const sendMetaWhatsAppListMenu = async (
  to: string,
  bodyText: string,
  buttonTitle: string,
  sectionTitle: string,
  rows: Array<{ id: string; title: string; description?: string }>
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId || rows.length === 0) return false;

  let formattedTo = to.trim();
  if (formattedTo.startsWith('+')) formattedTo = formattedTo.substring(1);
  else if (formattedTo.startsWith('01')) formattedTo = `88${formattedTo}`;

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
          recipient_type: 'individual',
          to: formattedTo,
          type: 'interactive',
          interactive: {
            type: 'list',
            body: { text: bodyText },
            action: {
              button: buttonTitle.substring(0, 20),
              sections: [
                {
                  title: sectionTitle.substring(0, 24),
                  rows: rows.slice(0, 10).map(r => ({
                    id: r.id,
                    title: r.title.substring(0, 24),
                    description: r.description ? r.description.substring(0, 72) : undefined
                  }))
                }
              ]
            }
          }
        }),
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      if (!response.ok) {
        console.warn(`[WhatsAppListMenu] Attempt ${attempt} list menu error:`, data);
        if (attempt === 2) return false;
        await new Promise(r => setTimeout(r, 1000));
      } else {
        console.log(`✅ [WhatsAppListMenu] Interactive list menu sent successfully to ${formattedTo}`);
        return true;
      }
    } catch (err) {
      console.error(`[WhatsAppListMenu] Network exception attempt ${attempt}:`, err);
      if (attempt === 2) return false;
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  return false;
};

const voiceReplyStorage = new AsyncLocalStorage<{
  replyWithVoice: boolean;
  targetNumber: string;
}>();

// Function to send a message via Meta API
export const sendMetaWhatsAppMessage = async (to: string, text: string): Promise<boolean> => {
  const voiceCtx = voiceReplyStorage.getStore();
  if (voiceCtx?.replyWithVoice && voiceCtx.targetNumber === to && text && text.trim().length > 0) {
    const includeText = shouldAlsoSendTextAlongsideVoice(text);
    const synth = await synthesizeBanglaFemaleVoice(text);
    if (synth) {
      const audioSent = await sendMetaWhatsAppAudioBuffer(to, synth.buffer, synth.mimeType, synth.filename);
      if (audioSent && !includeText) {
        return true;
      }
      // If includeText is true (e.g. URL/long list/OTP), fall through to also send readable text alongside voice
      if (audioSent && includeText) {
        // Proceed below to deliver the text version as well
      }
    }
  }

  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) {
    console.error('WhatsApp API credentials missing in .env');
    return false;
  }

  let formattedTo = to.trim().replace(/[^\d]/g, '');
  if (formattedTo.startsWith('880')) {
    // Already in 880XXXXXXXXXX format
  } else if (formattedTo.startsWith('01')) {
    formattedTo = `88${formattedTo}`;
  } else if (formattedTo.length === 10 && formattedTo.startsWith('1')) {
    formattedTo = `880${formattedTo}`;
  }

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
          type: 'text',
          text: { body: text }
        }),
        signal: AbortSignal.timeout(10000)
      });
      
      const data = await response.json();
      if (!response.ok) {
        console.error('Error sending Meta message:', JSON.stringify(data));
        if (attempt === 2) return false;
      } else {
        console.log(`✅ Meta WhatsApp Reply sent to ${formattedTo}: "${text}"`);
        return true;
      }
    } catch (error) {
      console.error(`Attempt ${attempt} error sending Meta message:`, error);
      if (attempt === 2) return false;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  return false;
};



// Function to download any media (audio, voice, image, document) from Meta API
export const downloadMetaMedia = async (mediaId: string): Promise<{ buffer: Buffer; mimeType: string } | null> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!token) return null;

  try {
    const metaRes = await fetch(`https://graph.facebook.com/v25.0/${mediaId}`, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(10000)
    });
    if (!metaRes.ok) {
      console.error('Failed to get Meta media URL:', await metaRes.text());
      return null;
    }
    const metaData = (await metaRes.json()) as any;
    const mediaUrl = metaData.url;
    const mimeType = metaData.mime_type || 'application/octet-stream';

    const fileRes = await fetch(mediaUrl, {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: AbortSignal.timeout(20000)
    });
    if (!fileRes.ok) {
      console.error('Failed to download media bytes:', fileRes.status);
      return null;
    }
    const arrayBuffer = await fileRes.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), mimeType };
  } catch (error) {
    console.error('Error downloading Meta media file:', error);
    return null;
  }
};
const downloadMetaAudio = downloadMetaMedia;

// Function to send a document or image to WhatsApp via Meta API
export const sendMetaWhatsAppFile = async (
  to: string,
  buffer: Buffer,
  filename: string,
  mimeType: string,
  caption?: string,
  forceDocument: boolean = false
): Promise<boolean> => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId) return false;

  let formattedTo = to.trim();
  if (formattedTo.startsWith('+')) formattedTo = formattedTo.substring(1);
  else if (formattedTo.startsWith('01')) formattedTo = `88${formattedTo}`;

  const mediaId = await uploadBufferToMeta(buffer, filename, mimeType);
  if (!mediaId) {
    console.error('[WhatsAppFile] Failed to upload buffer to Meta');
    return false;
  }

  const isImage = !forceDocument && mimeType.startsWith('image/');
  const type = isImage ? 'image' : 'document';
  const bodyPayload: any = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: formattedTo,
    type
  };

  if (isImage) {
    bodyPayload.image = {
      id: mediaId,
      ...(caption ? { caption: caption.substring(0, 1024) } : {})
    };
  } else {
    bodyPayload.document = {
      id: mediaId,
      filename: filename.substring(0, 255),
      ...(caption ? { caption: caption.substring(0, 1024) } : {})
    };
  }

  try {
    const res = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyPayload),
      signal: AbortSignal.timeout(15000)
    });

    const data = (await res.json()) as any;
    if (res.ok) {
      console.log(`✅ [WhatsAppFile] Sent ${type} (${filename}) to ${formattedTo}`);
      return true;
    } else {
      console.error(`[WhatsAppFile] Error response from Meta:`, data);
      return false;
    }
  } catch (err) {
    console.error(`[WhatsAppFile] Network error:`, err);
    return false;
  }
};

// Function to trigger native WhatsApp "typing..." indicator and mark message as read
const sendMetaTypingIndicator = (messageId: string) => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (!token || !phoneNumberId || !messageId) return;

  try {
    fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: {
          type: 'text'
        }
      }),
      signal: AbortSignal.timeout(5000)
    })
      .then(res => res.json())
      .then(data => {
        if (data?.success) {
          console.log(`💬 [WhatsAppTyping] Typing indicator active for message: ${messageId}`);
        } else {
          console.log(`💬 [WhatsAppTyping] Response for message ${messageId}:`, data);
        }
      })
      .catch(err => {
        console.warn('[WhatsAppTyping] Non-blocking indicator error:', err?.message || err);
      });
  } catch (err) {
    // Non-blocking
  }
};

// Webhook Verification (Required by Meta)
export const verifyWebhook = (req: Request, res: Response) => {
  const verify_token = process.env.WHATSAPP_VERIFY_TOKEN;

  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === verify_token) {
      console.log('WEBHOOK_VERIFIED');
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  } else {
    res.sendStatus(400);
  }
};

// Handle Incoming Messages
export const receiveWebhook = async (req: Request, res: Response) => {
  // Always return 200 OK immediately to WhatsApp to prevent retries
  res.sendStatus(200);

  try {
    const body = req.body;
    console.log('--- INCOMING WEBHOOK ---');
    console.dir(body, { depth: null });

    if (body.object === 'whatsapp_business_account') {
      const entry = body.entry?.[0];
      const changes = entry?.changes?.[0];
      const value = changes?.value;
      const messages = value?.messages;
      const statuses = value?.statuses;

      // Log delivery statuses (especially failures due to 24h window, billing 131042, or invalid number)
      if (statuses && statuses.length > 0) {
        for (const st of statuses) {
          if (st.status === 'failed') {
            console.warn(`[Meta Webhook] WhatsApp message ${st.id} FAILED to deliver to ${st.recipient_id}:`, JSON.stringify(st.errors));
            ErrorLog.create({
              source: 'Backend',
              message: `Meta Webhook Delivery FAILED to ${st.recipient_id} (wamid: ${st.id})`,
              stack: JSON.stringify(st.errors || st),
              path: '/whatsapp/webhook/status'
            }).catch(() => {});

            const fb = st.id ? consumeTemplateFallback(String(st.id)) : null;
            if (fb) {
              console.warn(`[Meta Webhook] Template "${fb.templateName}" failed async for ${st.recipient_id} -> sending plain-text fallback!`);
              await sendMetaWhatsAppMessage(st.recipient_id || fb.to, fb.fallbackText).catch(() => {});
            }
          }
        }
      }

      if (messages && messages.length > 0) {
        const message = messages[0];
        const fromNumber = message.from; // Sender's phone number
        await voiceReplyStorage.run({ replyWithVoice: false, targetNumber: fromNumber }, async () => {
        
        let userMessage = '';
        let buttonId = '';
        let isAudio = false;
        let audioMediaId = '';
        let audioMimeType = 'audio/ogg';

        let isMediaDoc = false;
        let isImage = false;
        let isDocument = false;
        let mediaDocId = '';
        let mediaDocMimeType = '';
        let mediaDocFilename = '';
        let mediaDocCaption = '';

        if (message.type === 'text') {
          userMessage = message.text?.body || '';
        } else if (message.type === 'interactive') {
          if (message.interactive?.type === 'button_reply') {
            buttonId = message.interactive.button_reply?.id || '';
            userMessage = message.interactive.button_reply?.title || '';
          } else if (message.interactive?.type === 'list_reply') {
            buttonId = message.interactive.list_reply?.id || '';
            userMessage = message.interactive.list_reply?.title || '';
          }
        } else if (message.type === 'button') {
          buttonId = message.button?.payload || '';
          userMessage = message.button?.text || '';
        } else if (message.type === 'audio' || message.type === 'voice') {
          isAudio = true;
          audioMediaId = message.audio?.id || message.voice?.id || '';
          audioMimeType = message.audio?.mime_type || message.voice?.mime_type || 'audio/ogg';
        } else if (message.type === 'image') {
          isMediaDoc = true;
          isImage = true;
          mediaDocId = message.image?.id || '';
          mediaDocMimeType = message.image?.mime_type || 'image/jpeg';
          mediaDocCaption = (message.image?.caption || '').trim();
          mediaDocFilename = `image_${Date.now()}.jpg`;
          userMessage = mediaDocCaption;
        } else if (message.type === 'document') {
          isMediaDoc = true;
          isDocument = true;
          mediaDocId = message.document?.id || '';
          mediaDocMimeType = message.document?.mime_type || 'application/pdf';
          mediaDocFilename = message.document?.filename || `doc_${Date.now()}.pdf`;
          mediaDocCaption = (message.document?.caption || '').trim();
          userMessage = mediaDocCaption;
        }

        if (!fromNumber || (!userMessage && !isAudio && !isMediaDoc && !buttonId && message.type !== 'contacts' && message.type !== 'location')) return;

        // Check Maintenance Mode
        const maintStatus = await getMaintenanceStatus();
        if (maintStatus.isMaintenanceMode) {
          const rawTrim = (userMessage || '').trim();
          if (/^\/maint(?:enance)?\s+off$/i.test(rawTrim)) {
            updateMaintenanceCache({ isMaintenanceMode: false });
            await SystemSettings.updateOne({}, { $set: { isMaintenanceMode: false } });
            await sendMetaWhatsAppMessage(fromNumber, '✅ মেইনটেন্যান্স মোড সফলভাবে বন্ধ করা হয়েছে। স্মৃতি এখন সবার জন্য পুরোদমে লাইভ!');
            return;
          }

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🛠️ *${maintStatus.maintenanceTitle}*\n\n${maintStatus.maintenanceMessage}\n\n⏳ *আনুমানিক সময়:* ${maintStatus.maintenanceEstimatedTime}\n\nসিস্টেম সচল হওয়া মাত্রই আপনি পুনরায় সব ফিচার স্বাভাবিকভাবে ব্যবহার করতে পারবেন। আপনার সহযোগিতার জন্য ধন্যবাদ! 🙏`
          );
          return;
        }

        // Show native WhatsApp "typing..." status & read receipt while AI processes the request
        if (message.id) {
          sendMetaTypingIndicator(message.id);
        }

        // Normalize sender number cleanFrom
        let cleanFrom = fromNumber.replace(/[^\d]/g, '');
        if (cleanFrom.startsWith('880')) {
          cleanFrom = cleanFrom.substring(2);
        } else if (cleanFrom.startsWith('88')) {
          cleanFrom = cleanFrom.substring(2);
        }
        if (!cleanFrom.startsWith('0') && cleanFrom.length === 10) {
          cleanFrom = '0' + cleanFrom;
        }

        // 1-Click WhatsApp Instant Login / Interactive Approval Buttons
        let targetSessionId = '';
        let isRejection = false;

        const approveButtonMatch = (buttonId || '').match(/^AUTH_APPROVE_([A-Za-z0-9]{4,8})$/i);
        const rejectButtonMatch = (buttonId || '').match(/^AUTH_REJECT_([A-Za-z0-9]{4,8})$/i);

        if (approveButtonMatch) {
          targetSessionId = approveButtonMatch[1].toUpperCase();
        } else if (rejectButtonMatch) {
          targetSessionId = rejectButtonMatch[1].toUpperCase();
          isRejection = true;
        } else {
          // Check text message (e.g. user sends "LOGIN 9369EB", "9369EB", "হ্যাঁ", "না", etc.)
          const trimmedRawMsg = (userMessage || '').trim();
          const sessionMatch = trimmedRawMsg.match(/^(?:login|verify|স্মৃতি|log)\s*([a-f0-9]{6})$/i)
            || trimmedRawMsg.match(/^([a-f0-9]{6})$/i);

          if (sessionMatch) {
            targetSessionId = sessionMatch[1].toUpperCase();
          } else if (/^(?:হ্যাঁ|ha|hae|yes|y|approve|অনুমোদন|লগইন)$/i.test(trimmedRawMsg)) {
            // User texted "হ্যাঁ" or "yes" -> find latest pending session for this number
            const pendingSession = await OtpToken.findOne({
              mobile: cleanFrom,
              verified: false,
              expiresAt: { $gt: new Date() }
            }).sort({ createdAt: -1 });
            if (pendingSession && pendingSession.authSessionId) {
              targetSessionId = pendingSession.authSessionId;
            }
          } else if (/^(?:না|na|no|n|reject|বাতিল)$/i.test(trimmedRawMsg)) {
            // User texted "না" or "no" -> find latest pending session and reject
            const pendingSession = await OtpToken.findOne({
              mobile: cleanFrom,
              verified: false,
              expiresAt: { $gt: new Date() }
            }).sort({ createdAt: -1 });
            if (pendingSession && pendingSession.authSessionId) {
              targetSessionId = pendingSession.authSessionId;
              isRejection = true;
            }
          }
        }

        if (targetSessionId && isRejection) {
          await OtpToken.deleteMany({ authSessionId: targetSessionId });
          console.log(`[Auth-Instant] Session ${targetSessionId} REJECTED by WhatsApp ${cleanFrom}`);
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🛡️ *স্মৃতি লাইফ সুরক্ষা সতর্কতা*\n\nলগইন অনুরোধটি বাতিল করা হয়েছে। যদি এই অনুরোধটি আপনি না করে থাকেন, তবে নিশ্চিত থাকুন আপনার অ্যাকাউন্ট সুরক্ষিত রয়েছে। কেউ আপনার অ্যাকাউন্টে প্রবেশ করতে পারবে না।`
          );
          return;
        }

        if (targetSessionId && !isRejection) {
          const session = await OtpToken.findOne({
            authSessionId: targetSessionId,
            expiresAt: { $gt: new Date() }
          });

          if (session) {
            // CHECK: Is it the SAME WhatsApp number as the portal login number?
            if (cleanFrom === session.mobile) {
              // SAME WHATSAPP -> Instant 1-Click login without OTP!
              let authUser = await User.findOne({ mobile: cleanFrom });
              if (!authUser) {
                if (cleanFrom === '01734042131' || cleanFrom === '01747718615') {
                  authUser = new User({
                    name: cleanFrom === '01734042131' ? 'Roni Sikder' : 'Demo Tester',
                    email: cleanFrom === '01734042131' ? 'ronisikder49@gmail.com' : `${cleanFrom}@smritilife.com`,
                    mobile: cleanFrom,
                    whatsapp: cleanFrom,
                    isSubscribed: true,
                    deviceIds: []
                  });
                } else {
                  authUser = new User({
                    name: 'নতুন ব্যবহারকারী',
                    mobile: cleanFrom,
                    whatsapp: cleanFrom,
                    email: `${cleanFrom}@smritilife.com`,
                    isSubscribed: false,
                    deviceIds: []
                  });
                }
                await authUser.save();
              }

              const JWT_SECRET = process.env.JWT_SECRET || 'smriti_secret_key_2026';
              const token = jwt.sign({ id: authUser._id }, JWT_SECRET, { expiresIn: '30d' });

              session.verified = true;
              session.verifiedToken = token;
              const authAccess = checkUserAccess(authUser);
              session.verifiedUser = {
                id: authUser._id,
                name: authUser.name || 'ব্যবহারকারী',
                mobile: authUser.mobile || cleanFrom,
                isSubscribed: Boolean(authUser.isSubscribed),
                trialStartDate: authUser.trialStartDate,
                trialEndDate: authUser.trialEndDate,
                isTrialActive: authAccess.isTrial,
                hasAccess: authAccess.hasAccess,
                status: authAccess.status
              };
              await session.save();

              console.log(`[Auth-Instant] Session ${targetSessionId} verified by SAME WhatsApp ${cleanFrom}. Instant login granted!`);

              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ *স্মৃতি লাইফ লগইন সফল হয়েছে!*\n\nআপনার লগইন সফলভাবে অনুমোদিত হয়েছে। ব্রাউজারে কোনো ওটিপি ছাড়াই স্বয়ংক্রিয়ভাবে প্রবেশ সম্পন্ন হয়েছে। 🎉`
              );
              return;
            } else {
              // DIFFERENT WHATSAPP -> Reject instant bypass! Must use standard OTP
              console.warn(`[Auth-Instant] Session ${targetSessionId} attempt from DIFFERENT WhatsApp ${cleanFrom} (Portal mobile: ${session.mobile}). Rejected!`);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `⚠️ *ভেরিফিকেশন ব্যর্থ!*\n\nআপনার এই WhatsApp নম্বরটি (${cleanFrom}) পোর্টালে দেওয়া নম্বরের (${session.mobile}) সাথে মিলছে না।\n\nনিরাপত্তার স্বার্থে আসল নম্বরের WhatsApp-এ পাঠানো ৪ ডিজিটের OTP কোডটি পোর্টালে টাইপ করে লগইন করুন।`
              );
              return;
            }
          }
        }

        // Direct WhatsApp OTP request handler (User texted "OTP", "লগইন", "কোড", etc. or clicked website OTP link)
        const rawOtpCheck = (userMessage || '').trim().toLowerCase();
        const isOtpRequest = (
          rawOtpCheck === 'otp' ||
          rawOtpCheck === '/otp' ||
          rawOtpCheck === 'code' ||
          rawOtpCheck === '/code' ||
          rawOtpCheck === 'লগইন' ||
          rawOtpCheck === 'login' ||
          rawOtpCheck === 'ওটিপি' ||
          rawOtpCheck === 'কোড' ||
          rawOtpCheck.startsWith('/start otp') ||
          rawOtpCheck.includes('login otp') ||
          rawOtpCheck.includes('লগইন ওটিপি')
        );

        if (isOtpRequest) {
          let cleanFrom = fromNumber.replace(/[^\d]/g, '');
          if (cleanFrom.startsWith('880')) {
            cleanFrom = cleanFrom.substring(2);
          } else if (cleanFrom.startsWith('88')) {
            cleanFrom = cleanFrom.substring(2);
          }
          if (!cleanFrom.startsWith('0') && cleanFrom.length === 10) {
            cleanFrom = '0' + cleanFrom;
          }

          const dynamicOtp = String(crypto.randomInt(1000, 10000));
          const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

          await OtpToken.deleteMany({ mobile: cleanFrom });
          await OtpToken.create({
            mobile: cleanFrom,
            otp: dynamicOtp,
            expiresAt
          });

          console.log(`[WhatsApp-Webhook] Dynamic OTP ${dynamicOtp} generated via incoming WhatsApp message for ${cleanFrom}`);

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🔐 *স্মৃতি লাইফ (Smriti Life) লগইন ওটিপি*\n\nআপনার ওয়ান-টাইম লগইন কোড: *${dynamicOtp}*\n\n⏱ কোডটি আগামী ৫ মিনিট কার্যকর থাকবে। নিরাপত্তার স্বার্থে এটি কাউকে শেয়ার করবেন না।\n\n👉 স্মৃতি লাইফ ওয়েবসাইটে গিয়ে লগইন ফর্মে এই কোডটি দিয়ে প্রবেশ সম্পন্ন করুন:\nhttps://smritilife.com/auth`
          );
          return;
        }

        // Emergency SOS Contact Acknowledgement:
        // If this phone number received an SOS WhatsApp alert and is awaiting voice call escalation,
        // any reply cancels the pending outbound call (works even for non-Smriti contacts!).
        const wasSosAck = await acknowledgeSosContactResponse(fromNumber);
        if (wasSosAck) {
          return;
        }

        // WhatsApp cloud API sends number with country code without +
        // Using a regex to match the end of the number is safer to find the user
        const shortNumber = fromNumber.length > 10 ? fromNumber.slice(-10) : fromNumber;
        let user = await User.findOne({
          $or: [
            { whatsapp: { $regex: new RegExp(shortNumber + '$') } },
            { mobile: { $regex: new RegExp(shortNumber + '$') } }
          ]
        });

        let access = checkUserAccess(user);

        // Auto-start 3-day free trial immediately when a new user messages on WhatsApp
        if (!user || (!access.hasAccess && !access.isExpired)) {
          const sysSettings = await SystemSettings.findOne().select('isTrialEnabled trialDays').lean();
          const isTrialEnabled = sysSettings?.isTrialEnabled !== false;
          const trialDays = Number(sysSettings?.trialDays) > 0 ? Number(sysSettings?.trialDays) : 3;

          if (isTrialEnabled) {
            const waProfileName = String(value?.contacts?.[0]?.profile?.name || '').trim();
            const cleanLocalMobile = normalizeMobile(fromNumber) || cleanFrom;
            const trialStart = new Date();
            const trialEnd = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);

            if (!user) {
              try {
                user = await User.create({
                  name: waProfileName || 'নতুন ব্যবহারকারী',
                  mobile: cleanLocalMobile,
                  whatsapp: fromNumber,
                  email: `${cleanLocalMobile}@smritilife.com`,
                  isSubscribed: false,
                  isProfileCompleted: false,
                  isTrialUsed: true,
                  trialStartDate: trialStart,
                  trialEndDate: trialEnd,
                  deviceIds: []
                });
              } catch (createErr: any) {
                // Handle concurrent webhook race cleanly
                user = await User.findOne({
                  $or: [
                    { whatsapp: { $regex: new RegExp(shortNumber + '$') } },
                    { mobile: { $regex: new RegExp(shortNumber + '$') } }
                  ]
                });
                if (!user) throw createErr;
              }
            } else {
              user.trialStartDate = trialStart;
              user.trialEndDate = trialEnd;
              user.isTrialUsed = true;
              if (!user.whatsapp) user.whatsapp = fromNumber;
              if (!user.mobile && cleanLocalMobile) user.mobile = cleanLocalMobile;
              if ((!user.name || user.name === 'নতুন ব্যবহারকারী') && waProfileName) {
                user.name = waProfileName;
              }
              await user.save();
            }

            access = checkUserAccess(user);
            console.log(`🎉 [WhatsApp-Onboarding] Auto-started ${trialDays}-day free trial for ${fromNumber} (${cleanLocalMobile})`);

            const trimmedInitialMsg = (userMessage || '').trim();
            const isStarterGreeting =
              !isAudio &&
              !isMediaDoc &&
              !buttonId &&
              (!trimmedInitialMsg ||
                /^\/(?:start|help)(?:\s+smritilife)?$/i.test(trimmedInitialMsg) ||
                /^(?:হ্যালো(?:\s*স্মৃতি)?|হেলো(?:\s*স্মৃতি)?|হাই|হায়|সালাম|আসসালামু\s*আলাইকুম(?:[,\s]*আমি\s*স্মৃতি\s*লাইফ\s*শুরু\s*করতে\s*চাই)?|শুরু(?:\s*করতে\s*চাই)?|hi|hello(?:\s*smriti)?|hey|hlw|hlo|start|get\s*started|salam|assalamu\s*alaikum)(?:\s+(?:smritilife|স্মৃতি(?:\s*লাইফ)?))?[!।.\s]*$/i.test(
                  trimmedInitialMsg
                ));

            if (isStarterGreeting) {
              const greetingName = waProfileName ? ` ${waProfileName}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🎉 *স্মৃতি লাইফে (Smriti Life) স্বাগতম${greetingName}!* 🤖\n\nআপনার *${trialDays} দিনের ফ্রি ট্রায়াল* এখনই স্বয়ংক্রিয়ভাবে শুরু হয়ে গেছে! ✅\n\nআগামী ${trialDays} দিন কোনো ফর্ম পূরণ ছাড়াই WhatsApp থেকেই সব AI সুবিধা ফ্রি ব্যবহার করতে পারবেন। মেয়াদ শেষে চালিয়ে যেতে চাইলে পেমেন্ট করে প্রোফাইল সম্পন্ন করলেই হবে।\n\n✨ *এখনই লিখে বা ভয়েস পাঠিয়ে বলুন:*\n• ⏰ "সকাল ৬টায় ঘুম থেকে তুলে দিও"\n• 💼 "কাল বিকাল ৪টায় মিটিং রিমাইন্ডার দাও"\n• 💰 "আজ বাজারে ৫০০ টাকা খরচ হলো"\n• 📝 "নোট: জরুরি কাগজপত্র আলমারিতে আছে"\n• 📄 যেকোনো PDF/ছবি পাঠিয়ে বলুন *"word করে দাও"* বা সেভ করুন\n\nবলুন, আজ কীভাবে সাহায্য করতে পারি? 😊`
              );
              return;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🎉 *স্মৃতি লাইফে স্বাগতম!* আপনার *${trialDays} দিনের ফ্রি ট্রায়াল* এখনই শুরু হয়েছে। আপনার অনুরোধটি দেখা হচ্ছে... ⏳`
              );
            }
          }
        }

        if (!user || !access.hasAccess) {
          const cleanPayPhone = normalizeMobile(user?.mobile || user?.whatsapp || fromNumber);
          const paywallUrl = /^01[3-9]\d{8}$/.test(cleanPayPhone)
            ? `https://smritilife.com/paywall?phone=${cleanPayPhone}`
            : 'https://smritilife.com/paywall';

          if (user && access.isExpired) {
            // 3-Day Free Trial Expired -> Require bKash payment & profile completion afterwards
            const expiredMsg =
              '⚠️ *আপনার ৩ দিনের ফ্রি ট্রায়ালের মেয়াদ শেষ হয়ে গেছে!*\n\nস্মৃতি লাইফের AI রিমাইন্ডার, ভয়েস কল, হিসাব খাতা ও সকল ফিচার নিরবচ্ছিন্নভাবে চালিয়ে যেতে মাত্র ১৯০ টাকায় বিকাশ দিয়ে পেমেন্ট করুন এবং আপনার প্রোফাইলটি সম্পন্ন করুন।';
            const sent = await sendMetaWhatsAppCtaUrl(
              fromNumber,
              expiredMsg,
              'বিকাশ পেমেন্ট করুন',
              paywallUrl,
              'স্মৃতি লাইফ (SmritiLife)',
              'পেমেন্ট ও প্রোফাইল সম্পন্ন করে চালু রাখুন'
            );

            if (!sent) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `${expiredMsg}\n\n👉 পেমেন্ট করতে ক্লিক করুন: ${paywallUrl}`
              );
            }
            return;
          }

          // Fallback when global free trial is disabled by Admin
          const newMsg =
            'স্বাগতম স্মৃতি লাইফে (Smriti Life)! 🤖\n\nস্মৃতি লাইফের সকল AI ফিচার চালু করতে নিচের বাটনে ক্লিক করে সাবস্ক্রিপশন ও প্রোফাইল সম্পন্ন করুন:';
          const sent = await sendMetaWhatsAppCtaUrl(
            fromNumber,
            newMsg,
            'সাবস্ক্রাইব করুন',
            paywallUrl,
            'স্মৃতি লাইফ (SmritiLife)',
            'সাবস্ক্রাইব করে স্মৃতি লাইফ শুরু করুন'
          );

          if (!sent) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `${newMsg}\n\n👉 শুরু করতে ক্লিক করুন: ${paywallUrl}`
            );
          }
          return;
        }

        // Update user activity timestamp & daily usage log (non-blocking for returning users)
        const nowActivity = new Date();
        const dhakaDateStr = nowActivity.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        const msgSnippet = (userMessage || `[${message.type || 'media'}]`).trim().slice(0, 140);

        user.lastActiveAt = nowActivity;
        user.lastWhatsAppAt = nowActivity;
        if (!user.whatsapp) {
          user.whatsapp = fromNumber;
          user.whatsappMessageCount = (user.whatsappMessageCount || 0) + 1;
          await user.save();
        } else {
          User.updateOne(
            { _id: user._id },
            {
              $set: { lastActiveAt: nowActivity, lastWhatsAppAt: nowActivity },
              $inc: { whatsappMessageCount: 1 }
            }
          ).catch(() => {});
        }

        UserUsageLog.updateOne(
          { userId: user._id, dateStr: dhakaDateStr },
          {
            $inc: { whatsappCount: 1 },
            $set: { lastWhatsAppAt: nowActivity },
            $push: { recentMessages: { $each: [{ text: msgSnippet, at: nowActivity }], $slice: -10 } }
          },
          { upsert: true }
        ).catch(() => {});

        // Any WhatsApp response (text, voice, or button click) cancels active alarm repeat ringers
        // and any pending post-final-reminder AwajDigital phone call escalation.
        if (hasActiveAlarmOrCall(user._id.toString()) || hasActiveAlarmOrCall(fromNumber)) {
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);
          console.log(`🔕 Pending alarm/final-call check cancelled on user WhatsApp response (${fromNumber})`);
        }

        // --- STEP 0A: Handle WhatsApp Shared Contact Card (vCard) ---
        if (message.type === 'contacts' && message.contacts && message.contacts.length > 0) {
          const c = message.contacts[0];
          const contactName = c.name?.formatted_name || c.name?.first_name || 'পরিচিত ব্যক্তি';
          const rawPhone = c.phones?.[0]?.phone || c.phones?.[0]?.wa_id || '';
          const contactPhone = rawPhone.replace(/[^\d+]/g, '');
          const contactEmail = c.emails?.[0]?.email || '';

          let savedContact = null;
          if (contactPhone) {
            const shortContactPhone = contactPhone.length > 10 ? contactPhone.slice(-10) : contactPhone;
            savedContact = await Contact.findOne({
              userId: user._id,
              phone: { $regex: new RegExp(shortContactPhone + '$') }
            });
          }
          if (!savedContact) {
            savedContact = await Contact.findOne({
              userId: user._id,
              name: { $regex: new RegExp('^' + contactName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i') }
            });
          }

          if (savedContact) {
            savedContact.name = contactName;
            if (contactPhone) savedContact.phone = contactPhone;
            if (contactEmail) savedContact.email = contactEmail;
            await savedContact.save();
          } else {
            savedContact = await Contact.create({
              userId: user._id,
              name: contactName,
              phone: contactPhone,
              email: contactEmail,
              relationship: 'Other'
            });
          }

          await sendMetaWhatsAppMessage(
            fromNumber,
            `📇 আপনার শেয়ার করা কন্ট্যাক্ট কার্ড থেকে *${contactName}* এর তথ্য সেভ করা হয়েছে!\n\n📞 ফোন: ${contactPhone || 'দেওয়া নেই'}${contactEmail ? `\n✉️ ইমেইল: ${contactEmail}` : ''}\n\n💡 এখন থেকে আপনি সরাসরি বলতে পারেন:\n_"${contactName}কে মেসেজ দাও যে কালকের মিটিং বাতিল"_\nস্মৃতি স্বয়ংক্রিয়ভাবে তার এই নম্বরে মেসেজ পাঠাবে!`
          );
          return;
        }

        // --- STEP 0B: Handle WhatsApp Native Shared Location Pin (message.type === 'location') ---
        if (message.type === 'location' && message.location) {
          const loc = message.location;
          const lat = loc.latitude;
          const lng = loc.longitude;
          const locName = (loc.name || '').trim();
          const locAddress = (loc.address || '').trim();
          const googleMapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;

          const title = locName || (locAddress ? locAddress.split(',')[0].trim() : 'সংরক্ষিত লোকেশন');
          const addressText = locAddress || `${lat}, ${lng}`;

          const cleanTitleRegex = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
          let note = await Note.findOne({ userId: user._id, title: cleanTitleRegex });

          if (note) {
            note.content = `${title}\n${addressText}\n📍 Google Maps: ${googleMapsUrl}`;
            note.category = 'Location';
            note.type = 'Location';
            note.location = { latitude: lat, longitude: lng, address: addressText, mapUrl: googleMapsUrl };
            await note.save();
          } else {
            await Note.create({
              userId: user._id,
              title,
              content: `${title}\n${addressText}\n📍 Google Maps: ${googleMapsUrl}`,
              category: 'Location',
              type: 'Location',
              location: { latitude: lat, longitude: lng, address: addressText, mapUrl: googleMapsUrl }
            });
          }

          const salutation = user.honorific ? ` ${user.honorific}` : '';
          const cardBody = `📍 আসসালামু আলাইকুম${salutation}!\nআপনার শেয়ার করা লোকেশন পিন সফলভাবে স্মৃতিতে সংরক্ষণ করে রেখেছি:\n\n📌 নাম: *${title}*${locAddress ? `\n🗺️ ঠিকানা: ${locAddress}` : ''}\n\n💡 পরবর্তীতে এই লোকেশন বা ম্যাপ পেতে লিখুন:\n"${title} দাও" বা "সব লোকেশন দেখাও"`;

          const sent = await sendMetaWhatsAppCtaUrl(
            fromNumber,
            cardBody,
            'ম্যাপ ওপেন করুন 🗺️',
            googleMapsUrl,
            `📍 ${title.substring(0, 50)}`,
            'ট্যাপ করে সরাসরি গুগল ম্যাপসে রুট দেখুন'
          );

          if (!sent) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `${cardBody}\n\n🔗 গুগল ম্যাপস লিঙ্ক:\n${googleMapsUrl}`
            );
          }
          return;
        }

        // --- STEP 0C: Handle WhatsApp Native Document & Image Storage / PDF-to-Word / Resize / Multi-Image NID PDF ---
        if (isMediaDoc && mediaDocId) {
          // For images: use album batching (debounced 2.2s + in-flight tracking) so when user sends 2+ images together
          // (e.g. NID Front & Back with caption "pdf kore daw"), ALL images arrive before processing!
          if (isImage) {
            const salutation = user.honorific ? ` ${user.honorific}` : '';
            let batch = userIncomingImageBatch.get(fromNumber);
            if (!batch) {
              batch = {
                items: [],
                inFlight: 0,
                timer: null,
                userId: user._id.toString(),
                salutation
              };
              userIncomingImageBatch.set(fromNumber, batch);
            }
            batch.inFlight += 1;
            if (batch.timer) {
              clearTimeout(batch.timer);
              batch.timer = null;
            }

            try {
              const media = await downloadMetaMedia(mediaDocId);
              if (media && media.buffer) {
                batch.items.push({
                  buffer: media.buffer,
                  mimeType: media.mimeType || mediaDocMimeType,
                  filename: mediaDocFilename,
                  mediaId: mediaDocId,
                  caption: mediaDocCaption || ''
                });
              } else if (batch.items.length === 0 && batch.inFlight <= 1) {
                await sendMetaWhatsAppMessage(fromNumber, 'দুঃখিত, ছবিটি ডাউনলোড করা সম্ভব হয়নি। অনুগ্রহ করে আবার পাঠান।');
              }
            } finally {
              batch.inFlight = Math.max(0, batch.inFlight - 1);
              if (batch.inFlight === 0) {
                batch.timer = setTimeout(() => {
                  flushIncomingImageBatch(fromNumber).catch(err =>
                    console.error('[ImageBatchFlush] Error:', err)
                  );
                }, IMAGE_ALBUM_BATCH_WAIT_MS);
              }
            }
            return;
          }

          const media = await downloadMetaMedia(mediaDocId);
          if (!media || !media.buffer) {
            await sendMetaWhatsAppMessage(fromNumber, 'দুঃখিত, ফাইলটি ডাউনলোড করা সম্ভব হয়নি। অনুগ্রহ করে আবার পাঠান।');
            return;
          }

          const effectiveMime = media.mimeType || mediaDocMimeType;
          const isConvertibleToWord = effectiveMime.toLowerCase().includes('pdf') || effectiveMime.toLowerCase().startsWith('image/');

          // Cache latest received file briefly so follow-up "word করে দাও" commands work immediately
          userLastMediaContext.set(fromNumber, {
            buffer: media.buffer,
            mimeType: effectiveMime,
            filename: mediaDocFilename,
            expiresAt: Date.now() + 30 * 60 * 1000
          });

          // Track recent images in queue so 2+ images (e.g. NID Front & Back) can be combined onto 1 A4 page PDF
          const recentImages = isImage
            ? pushRecentImageForUser(fromNumber, {
                buffer: media.buffer,
                mimeType: effectiveMime,
                filename: mediaDocFilename
              })
            : [];

          // Check if user previously requested an image resize and is now sending the image
          if (isImage && !mediaDocCaption && userImageResizePendingState.has(fromNumber)) {
            const pendingResize = userImageResizePendingState.get(fromNumber)!;
            userImageResizePendingState.delete(fromNumber);
            if (Date.now() <= pendingResize.expiresAt && pendingResize.intent) {
              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🖼️ ঠিক আছে${salutation}! আপনার ছবিটি *${pendingResize.intent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
              );
              await deliverResizedImageToWhatsApp(fromNumber, media.buffer, mediaDocFilename, pendingResize.intent, salutation);
              return;
            }
          }

          if (mediaDocCaption && mediaDocCaption.trim()) {
            const salutation = user.honorific ? ` ${user.honorific}` : '';

            // 1. Check if image caption requests resizing (e.g. "pp size", "passport size", "300x300 px", "100kb")
            if (isImage) {
              const captionResizeIntent = detectImageResizeIntent(mediaDocCaption);
              if (captionResizeIntent) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `🖼️ ঠিক আছে${salutation}! আপনার ছবিটি *${captionResizeIntent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
                );
                await deliverResizedImageToWhatsApp(fromNumber, media.buffer, mediaDocFilename, captionResizeIntent, salutation);
                return;
              }
            }

            // 2. Check if caption requests multi-image / NID 1-page PDF when 2+ images were just sent
            const captionMultiPdf = detectMultiImagePdfIntent(mediaDocCaption);
            const captionExport = detectDocumentExportIntent(mediaDocCaption);
            if (
              isImage &&
              recentImages.length >= 2 &&
              (captionMultiPdf.isMultiImagePdf || (captionExport && captionExport.targets.includes('pdf')))
            ) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📄 ঠিক আছে${salutation}! আপনার ${recentImages.length}টি ছবি সুন্দরভাবে সাজিয়ে এক পেজে (উপর-নিচ) PDF তৈরি করা হচ্ছে... ⏳`
              );
              await deliverMultiImagePdfToWhatsApp(fromNumber, recentImages, salutation, {
                isNid: captionMultiPdf.isNidOrCard
              });
              return;
            }

            if (captionExport && captionExport.targets.length > 0) {
              const convertibleTargets = captionExport.targets.filter(fmt => {
                if (fmt === 'pdf') return !effectiveMime.toLowerCase().includes('pdf') && isConvertibleFileToPdf(effectiveMime, mediaDocFilename);
                if (fmt === 'word') return isConvertibleToWord || effectiveMime.toLowerCase().startsWith('text/') || /\.(?:txt|md|csv|log)$/i.test(mediaDocFilename);
                return true; // 'txt' works on PDF, Image, DOCX, or text files
              });

              if (convertibleTargets.length === 0) {
                await sendMetaWhatsAppMessage(fromNumber, '⚠️ দুঃখিত, এই ফাইলটি আপনার চাওয়া ফরম্যাটে রূপান্তর করা যাচ্ছে না।');
                return;
              }

              const labelsText = convertibleTargets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📄 ঠিক আছে${salutation}! আপনার "${mediaDocFilename}" ফাইলটি *${labelsText}* ফরম্যাটে রূপান্তর করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
              );
              await deliverExportedFormatsToWhatsApp(fromNumber, convertibleTargets, salutation, fmt =>
                convertFileBufferByFormat(fmt, media.buffer, effectiveMime, mediaDocFilename)
              );
              return;
            }

            const aiAnalysis = await analyzeDocumentWithAI({
              rawText: mediaDocCaption,
              buffer: media.buffer,
              mimeType: effectiveMime,
              filename: mediaDocFilename,
              isImage
            });

            const title = aiAnalysis.title;
            const category = aiAnalysis.category;
            const tags = aiAnalysis.tags;
            const notes = aiAnalysis.notes;
            const isConsumable = aiAnalysis.isConsumable;

            const diskResult = await saveFileToDisk(media.buffer, mediaDocFilename, effectiveMime);

            await UserDocument.create({
              userId: user._id,
              mobile: fromNumber,
              title,
              fileName: diskResult.fileName,
              fileUrl: diskResult.fileUrl,
              fileSize: diskResult.fileSize,
              mimeType: effectiveMime,
              category,
              tags,
              notes: notes || undefined,
              metaMediaId: mediaDocId,
              fileData: media.buffer.toString('base64')
            });

            const categoryLine = category && category !== 'Other' ? `\n📂 *ক্যাটাগরি:* ${category}` : '';
            const cleanDisplayNotes = notes && !/(?:save\s*kore\s*rakho|save\s*koro|সেভ\s*করে\s*রাখো|সেভ\s*করো)/i.test(notes) ? `\n📝 *নোট:* ${notes}` : '';

            await sendMetaWhatsAppMessage(
              fromNumber,
              `✅ *আপনার ফাইলটি সফলভাবে মেমোরিতে সংরক্ষণ করেছি${salutation}!* 📁\n\n📄 *ফাইলের নাম:* ${title}${categoryLine}\n📅 *তারিখ:* ${new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })}${cleanDisplayNotes}`
            );
            return;
          } else {
            userDocPendingState.set(fromNumber, {
              mediaId: mediaDocId,
              mimeType: effectiveMime,
              filename: mediaDocFilename,
              buffer: media.buffer,
              isImage,
              expiresAt: Date.now() + 10 * 60 * 1000
            });

            const canPdfConvert = !effectiveMime.toLowerCase().includes('pdf') && isConvertibleFileToPdf(effectiveMime, mediaDocFilename);
            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const multiImgHint =
              isImage && recentImages.length >= 2
                ? `\n\n🪪 *${recentImages.length}টি ছবি পেয়েছি!* এক পেজে উপর-নিচ (NID স্টাইল) PDF বানাতে লিখুন: *"pdf করে দাও"*`
                : isImage
                  ? `\n💡 পাসপোর্ট/কাস্টম সাইজে রিসাইজ করতে লিখুন: *"pp size"* বা *"300x300 px"*`
                  : '';
            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 *আসসালামু আলাইকুম${salutation}! আপনার ${isImage ? 'ছবিটি' : 'ডকুমেন্টটি'} পেয়েছি।*\n\nএই ফাইলটি স্মৃতিতে কি নামে সেভ করে রাখবো?\n(যেমন লিখে পাঠান: *"আমার প্রেসক্রিপশন"*, *"এনআইডি কার্ড"*)${multiImgHint}${isConvertibleToWord ? `\n💡 Word (.docx) বানাতে চাইলে লিখুন: *"word করে দাও"*` : ''}${canPdfConvert && recentImages.length < 2 ? `\n💡 PDF ফাইল বানাতে চাইলে লিখুন: *"pdf করে দাও"*` : ''}`
            );
            return;
          }
        }

        // --- STEP 0.5: Audio / Voice Note Real-Time Speech-to-Text ---
        let isVoiceNote = false;
        let voiceTranscribedText = '';

        if (isAudio && audioMediaId) {
          isVoiceNote = true;
          const vStore = voiceReplyStorage.getStore();
          if (vStore) vStore.replyWithVoice = true;
          console.log(`🎤 Received WhatsApp Voice Note from ${fromNumber}. Downloading audio bytes...`);
          const audioData = await downloadMetaAudio(audioMediaId);
          if (audioData && audioData.buffer && audioData.buffer.length > 0) {
            try {
              voiceTranscribedText = await transcribeAudioMessage(audioData.buffer, audioData.mimeType);
              if (voiceTranscribedText) {
                userMessage = voiceTranscribedText;
                console.log(`🎤 Successfully Transcribed Voice Note from ${fromNumber}: "${userMessage}"`);
              }
            } catch (err: any) {
              console.warn(`Voice transcription error for ${fromNumber}:`, err.message || err);
            }
          }

          if (!userMessage) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              'দুঃখিত, আপনার ভয়েস মেসেজটি পরিষ্কারভাবে বুঝতে পারিনি। দয়া করে একটু স্পষ্ট করে আবার বলুন অথবা লিখে পাঠান।'
            );
            return;
          }
        }

        const cleanText = (userMessage || '').trim();

        // Remember substantial pasted texts briefly so two-step ("paste text" -> "txt, pdf, word করে দাও") works
        if (cleanText.length >= 40 && !cleanText.startsWith('/') && !detectDocumentExportIntent(cleanText)) {
          userLastTextContext.set(fromNumber, {
            text: cleanText,
            expiresAt: Date.now() + 15 * 60 * 1000
          });
        }

        // If user is in pending Text-to-File (PDF / Word / TXT) state waiting for body text:
        if (userTextToPdfPendingState.has(fromNumber)) {
          const pendingExport = userTextToPdfPendingState.get(fromNumber)!;
          if (Date.now() > pendingExport.expiresAt) {
            userTextToPdfPendingState.delete(fromNumber);
          } else if (cleanText && !cleanText.startsWith('/')) {
            userTextToPdfPendingState.delete(fromNumber);

            if (/^(?:বাতিল|ক্যান্সেল|cancel|না|থাক|no)$/i.test(cleanText)) {
              await sendMetaWhatsAppMessage(fromNumber, 'ফাইল তৈরির প্রক্রিয়া বাতিল করা হয়েছে।');
              return;
            }

            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const inlineOverride = detectDocumentExportIntent(cleanText);
            const activeTargets = (inlineOverride?.targets && inlineOverride.targets.length > 0)
              ? inlineOverride.targets
              : pendingExport.targets;
            const labelsText = activeTargets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');

            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 ঠিক আছে${salutation}! আপনার লেখাটি *${labelsText}* ফাইলে রূপান্তর করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
            );

            await deliverExportedFormatsToWhatsApp(fromNumber, activeTargets, salutation, fmt =>
              convertAnyTextByFormat(fmt, { rawInput: cleanText })
            );
            return;
          }
        }

        // If user just sent images without caption and immediately sent a text command (e.g. "pdf kore daw")
        // before the 2.2s album batch timer fired, absorb those images into recent context right now!
        if (userIncomingImageBatch.has(fromNumber) && cleanText) {
          const pendingBatch = userIncomingImageBatch.get(fromNumber)!;
          if (pendingBatch.items.length > 0) {
            if (pendingBatch.timer) {
              clearTimeout(pendingBatch.timer);
              pendingBatch.timer = null;
            }
            for (const item of pendingBatch.items) {
              pushRecentImageForUser(fromNumber, {
                buffer: item.buffer,
                mimeType: item.mimeType,
                filename: item.filename
              });
              userLastMediaContext.set(fromNumber, {
                buffer: item.buffer,
                mimeType: item.mimeType,
                filename: item.filename,
                expiresAt: Date.now() + 30 * 60 * 1000
              });
            }
            userIncomingImageBatch.delete(fromNumber);
          }
        }

        // If user was shown a numbered list of related documents and replies with a number (1, ২, "1 no") or title:
        if (userDocSelectPendingState.has(fromNumber) && cleanText && !cleanText.startsWith('/')) {
          const selectState = userDocSelectPendingState.get(fromNumber)!;
          if (Date.now() > selectState.expiresAt) {
            userDocSelectPendingState.delete(fromNumber);
          } else {
            const bnToEnDigits: Record<string, string> = { '০':'0','১':'1','২':'2','৩':'3','৪':'4','৫':'5','৬':'6','৭':'7','৮':'8','৯':'9' };
            const normSelect = cleanText.replace(/[০-৯]/g, d => bnToEnDigits[d] || d).trim();
            let chosenEntry: { id: string; title: string } | null = null;

            const numMatch = normSelect.match(/^(\d{1,2})\s*(?:\.|no\.?|number|নাম্বার|নম্বর|নং|টা|টি|ta|ti)?(?:\s*(?:দাও|দেখাও|পাঠাও|দিন|দেন|daw|dao|show|send))?$/i);
            if (numMatch) {
              const idx = parseInt(numMatch[1], 10) - 1;
              if (idx >= 0 && idx < selectState.docs.length) {
                chosenEntry = selectState.docs[idx];
              }
            }

            if (!chosenEntry) {
              const strippedTitle = normSelect
                .replace(/\b(?:show|send|give|get|daw|dao|de|den|dekhao|pathao)\b/gi, ' ')
                .replace(/(?:দাও|দেখাও|পাঠাও|দিন|দেন|টা|টি)/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
              if (strippedTitle.length >= 2) {
                chosenEntry =
                  selectState.docs.find(d => d.title.toLowerCase() === strippedTitle) ||
                  selectState.docs.find(
                    d => d.title.toLowerCase().includes(strippedTitle) || strippedTitle.includes(d.title.toLowerCase())
                  ) ||
                  null;
              }
            }

            userDocSelectPendingState.delete(fromNumber);

            if (chosenEntry) {
              const selectedDoc = await UserDocument.findOne({ _id: chosenEntry.id, userId: user._id });
              if (selectedDoc) {
                const fileBuffer = await getDocumentBuffer(selectedDoc);
                const duration = calculateItemDuration(selectedDoc.createdAt);
                if (fileBuffer) {
                  const caption = `📸 ${selectedDoc.title} • সেভ: ${duration.savedDateBn}`;
                  await sendMetaWhatsAppFile(
                    fromNumber,
                    fileBuffer,
                    selectedDoc.fileName || `${selectedDoc.title}.jpg`,
                    selectedDoc.mimeType || 'image/jpeg',
                    caption
                  );
                } else {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `📁 *${selectedDoc.title}* (সেভ: ${duration.savedDateBn}) খুঁজে পাওয়া গেছে, কিন্তু ফাইলটি এই মুহূর্তে লোড করা যায়নি।`
                  );
                }
                return;
              }
            }
          }
        }

        // If user had uploaded a document earlier and was asked for a title:
        if (userDocPendingState.has(fromNumber)) {
          const pending = userDocPendingState.get(fromNumber)!;
          if (Date.now() > pending.expiresAt) {
            userDocPendingState.delete(fromNumber);
          } else if (cleanText && !cleanText.startsWith('/')) {
            const salutation = user.honorific ? ` ${user.honorific}` : '';

            // Check if follow-up text requests resizing the pending image
            if (pending.isImage) {
              const pendingResizeIntent = detectImageResizeIntent(cleanText);
              if (pendingResizeIntent) {
                userDocPendingState.delete(fromNumber);
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `🖼️ ঠিক আছে${salutation}! আপনার ছবিটি *${pendingResizeIntent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
                );
                await deliverResizedImageToWhatsApp(fromNumber, pending.buffer, pending.filename, pendingResizeIntent, salutation);
                return;
              }
            }

            const pendingMultiPdf = detectMultiImagePdfIntent(cleanText);
            const pendingDocExport = detectDocumentExportIntent(cleanText);
            const recentImgsForPending = getRecentImagesForUser(fromNumber);

            if (
              pending.isImage &&
              recentImgsForPending.length >= 2 &&
              (pendingMultiPdf.isMultiImagePdf || (pendingDocExport && pendingDocExport.targets.includes('pdf')))
            ) {
              userDocPendingState.delete(fromNumber);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📄 ঠিক আছে${salutation}! আপনার ${recentImgsForPending.length}টি ছবি সুন্দরভাবে সাজিয়ে এক পেজে (উপর-নিচ) PDF তৈরি করা হচ্ছে... ⏳`
              );
              await deliverMultiImagePdfToWhatsApp(fromNumber, recentImgsForPending, salutation, {
                isNid: pendingMultiPdf.isNidOrCard
              });
              return;
            }

            if (pendingDocExport && pendingDocExport.targets.length > 0) {
              userDocPendingState.delete(fromNumber);
              const labelsText = pendingDocExport.targets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📄 ঠিক আছে${salutation}! আপনার "${pending.filename}" ফাইলটি *${labelsText}* ফরম্যাটে রূপান্তর করা হচ্ছে... ⏳`
              );
              await deliverExportedFormatsToWhatsApp(fromNumber, pendingDocExport.targets, salutation, fmt =>
                convertFileBufferByFormat(fmt, pending.buffer, pending.mimeType, pending.filename)
              );
              return;
            }

            const aiAnalysis = await analyzeDocumentWithAI({
              rawText: cleanText,
              buffer: pending.buffer,
              mimeType: pending.mimeType,
              filename: pending.filename,
              isImage: pending.isImage
            });

            const title = aiAnalysis.title;
            const category = aiAnalysis.category;
            const tags = aiAnalysis.tags;
            const notes = aiAnalysis.notes;
            const isConsumable = aiAnalysis.isConsumable;

            const diskResult = await saveFileToDisk(pending.buffer, pending.filename, pending.mimeType);

            await UserDocument.create({
              userId: user._id,
              mobile: fromNumber,
              title,
              fileName: diskResult.fileName,
              fileUrl: diskResult.fileUrl,
              fileSize: diskResult.fileSize,
              mimeType: pending.mimeType,
              category,
              tags,
              notes: notes || undefined,
              metaMediaId: pending.mediaId,
              fileData: pending.buffer.toString('base64')
            });

            userDocPendingState.delete(fromNumber);

            const categoryLine = category && category !== 'Other' ? `\n📂 *ক্যাটাগরি:* ${category}` : '';
            const cleanDisplayNotes = notes && !/(?:save\s*kore\s*rakho|save\s*koro|সেভ\s*করে\s*রাখো|সেভ\s*করো)/i.test(notes) ? `\n📝 *নোট:* ${notes}` : '';

            await sendMetaWhatsAppMessage(
              fromNumber,
              `✅ *আপনার ফাইলটি "${title}" নামে সফলভাবে ডকুমেন্ট ভল্টে সেভ করা হয়েছে${salutation}!* 📁${categoryLine}\n📅 *তারিখ:* ${new Date().toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })}${cleanDisplayNotes}`
            );
            return;
          }
        }

        // If user is currently in active Reminder Edit mode:
        if (userReminderEditState.has(fromNumber)) {
          const editState = userReminderEditState.get(fromNumber)!;
          if (Date.now() > editState.expiresAt) {
            userReminderEditState.delete(fromNumber);
          } else if (cleanText && !cleanText.startsWith('/')) {
            const hasCancelWord = /(?:বাতিল|ক্যান্সেল|cancel|না|থাক)/i.test(cleanText);
            if (hasCancelWord) {
              userReminderEditState.delete(fromNumber);
              await sendMetaWhatsAppMessage(fromNumber, 'রিমাইন্ডার এডিট প্রক্রিয়াটি বাতিল করা হয়েছে।');
              return;
            }

            const targetReminder = await Reminder.findOne({ _id: editState.reminderId, userId: user._id });
            if (targetReminder) {
              const newTime = parseBengaliTime(cleanText);
              const hasDateMention = /(?:কাল|আগামীকাল|পরশু|আজ|তারিখ|tarikh|রবিবার|সোমবার|মঙ্গলবার|বুধবার|বৃহস্পতিবার|শুক্রবার|শনিবার)/i.test(cleanText);
              const targetDate = hasDateMention ? parseRelativeDate(cleanText, newTime) : null;

              if (newTime) targetReminder.time = newTime;
              if (targetDate) targetReminder.date = targetDate;
              targetReminder.status = 'Pending';
              await targetReminder.save();

              userReminderEditState.delete(fromNumber);

              const formattedTime = formatTime12Hour(targetReminder.time);
              const dStr = targetReminder.date ? new Date(targetReminder.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }) : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✏️ আপনার *"${targetReminder.title}"* রিমাইন্ডারটি সফলভাবে আপডেট করা হয়েছে!\n⏰ নতুন সময়: ${formattedTime} (${dStr})`
              );
              return;
            } else {
              userReminderEditState.delete(fromNumber);
            }
          }
        }

        // --- STEP 0C-1: Handle /start smritilife or initial onboarding greetings ---
        const isStartCommand =
          /^\/(?:start|help)(?:\s+smritilife)?$/i.test(cleanText) ||
          cleanText.toLowerCase() === '/start smritilife' ||
          /^(?:hi|hello|hey|start|শুরু|হেলো|হাই|সালাম|আসসালামু\s*আলাইকুম)\s*(?:smritilife|স্মৃতি|life)?$/i.test(cleanText);

        if (isStartCommand) {
          const userName = user.name && user.name !== 'নতুন ব্যবহারকারী' ? user.name : '';
          const greetingName = userName ? ` ${userName}` : '';
          const userAccess = checkUserAccess(user);

          let startMsg = '';
          if (userAccess.isTrial) {
            const daysLeft = userAccess.trialRemainingDays || 3;
            startMsg = `🎉 *আসসালামু আলাইকুম${greetingName}! স্মৃতি লাইফে স্বাগতম!* 🤖\n\nআপনার *৩ দিনের ফ্রি ট্রায়াল* সফলভাবে শুরু হয়েছে! আগামী ${daysLeft} দিন আপনি রিমাইন্ডার, দৈনিক খরচ ও ধার-দেনার হিসাব খাতা এবং নোটের সকল সুবিধা সম্পূর্ণ ফ্রিতে ব্যবহার করতে পারবেন।\n\n👉 *পরীক্ষা করতে এখনই বাংলায় লিখে বা মুখে বলে একটি ভয়েস মেসেজ পাঠান:*\n• *"কাল সকাল ৮টায় অফিসে যাওয়ার রিমাইন্ডার দাও"*\n• *"রিকশা ভাড়া ৫০ টাকা আর বাজার ৭০০ টাকা সেভ করো"*\n• *"আজকের খরচের হিসাব কত?"*\n\nআমি সবসময় আপনার পাশে আছি! 😊`;
          } else {
            startMsg = `🎉 *আসসালামু আলাইকুম${greetingName}! স্মৃতি লাইফে স্বাগতম!* 🤖\n\nআমি আপনার ব্যক্তিগত এআই অ্যাসিস্ট্যান্ট। রিমাইন্ডার, দৈনিক খরচ বা নোট রাখতে যেকোনো সময় সরাসরি মেসেজ বা ভয়েস পাঠান।\n\nকথা শুরু করতে যেকোনো কিছু লিখে বা মুখে বলে পাঠান! 😊`;
          }

          await sendMetaWhatsAppMessage(fromNumber, startMsg);
          return;
        }

        // --- STEP 0-SOS: Ultra-Strict Fast-Path ONLY for Standalone Emergency Cries & Safe Resolution ---
        // All natural-language SOS contact management ("017... ayta sos a add koro", "sos a baba ke add koro",
        // "sos contact dekhao", "sos theke delete koro") and nuanced emergency messages are handled by Gemini!
        const hasPhoneInText = /(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/.test(cleanText);
        const hasSosManageOrInfoWord = /(?:add|save|যোগ|সেভ|রাখো|রাখ|এড|লিখো|ডিলিট|মুছে|বাদ\s*দাও|delete|remove|list|দেখাও|লিস্ট|contact|কন্টাক্ট|নম্বর|নাম্বার|number|কীভাবে|কিভাবে|kivabe|how\s+to|কি\s+করে)/i.test(cleanText);

        const isStandaloneSosCry = !hasPhoneInText && !hasSosManageOrInfoWord && cleanText.length <= 45 && (
          /^(?:sos|এসওএস|বাঁচাও|বাচাও|বাঁচান|বাচান|bachao|bachan|emergency|বিপদে\s*পড়েছি|বিপদে\s*পড়েছি|বিপদে\s*আছি|bipode\s*(?:achi|asi|porechi|poresi)|help\s*me|save\s*me|আমাকে\s*বাঁচাও|আমাকে\s*বাঁচান)[!.\s\?।]*$/i.test(cleanText)
        );

        const isSosSafe = /^(?:আমি\s*এখন\s*নিরাপদ|আমি\s*ভালো\s*আছি|সব\s*ঠিক\s*আছে|নিরাপদে\s*আছি|i\s*am\s*safe|im\s*safe|cancel\s*sos|sos\s*off)[!.\s\?।]*$/i.test(cleanText);

        if (isSosSafe) {
          const resolved = await resolveSosAlert(user._id.toString());
          if (resolved) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `✅ *আলহামদুলিল্লাহ! আপনার জরুরি অ্যালার্ট সফলভাবে বন্ধ করা হয়েছে।*\n\nআপনার কন্টাক্টদের আপনি নিরাপদ থাকার বার্তা পাঠানো হয়েছে। ভালো থাকুন, নিরাপদে থাকুন! 🤲`
            );
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `✅ আপনার কোনো সক্রিয় SOS অ্যালার্ট নেই। আপনি নিরাপদ থাকায় আমরা আনন্দিত! 😊`
            );
          }
          return;
        }

        if (isStandaloneSosCry) {
          const sosResult = await triggerSosAlert({
            userId: user._id.toString(),
            source: 'whatsapp',
            note: cleanText
          });

          if (sosResult.totalContacts > 0) {
            const isSelfContact = (user.emergencyContacts || []).some(c => normalizeMobile(c.phone) === normalizeMobile(fromNumber));
            if (!isSelfContact) {
              const contactNames = (user.emergencyContacts || []).map(c => `${c.name} (${c.phone})`).join('\n• ');
              const voiceCallLine = sosResult.callsPlacedCount > 0
                ? `\n📞 *${sosResult.callsPlacedCount} জন জরুরি কন্টাক্টকে সরাসরি ভয়েস কলও পাঠানো হয়েছে!*`
                : sosResult.contactsNotifiedCount > 0
                  ? `\n⏳ *২ মিনিটের মধ্যে কোনো সাড়া না এলে ওই নম্বরগুলোতে স্বয়ংক্রিয়ভাবে জরুরি ভয়েস কল চলে যাবে।* 📞`
                  : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🚨 *জরুরি বিপদকালীন অ্যালার্ট (SOS) সক্রিয় করা হয়েছে!* 🚨\n\n✅ আপনার *${sosResult.contactsNotifiedCount} জন জরুরি কন্টাক্টকে* হোয়াটসঅ্যাপে সতর্কবার্তা পাঠানো হয়েছে:${voiceCallLine}\n• ${contactNames}\n\n🚔 *জাতীয় জরুরি সেবা:* ৯৯৯ (999) - পুলিশ, অ্যাম্বুলেন্স, ফায়ার সার্ভিস\n🛡️ *নারী ও শিশু নির্যাতন প্রতিরোধ সেল:* ১০৯ (109)\n🚑 *জাতীয় স্বাস্থ্য বাতায়ন:* ১৬২৬৩ (16263)\n\n_শান্ত থাকুন। আপনি একা নন! বিপদ কেটে গেলে লিখুন: "আমি এখন নিরাপদ"_ 🤲`
              );
            }
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🚨 *জরুরি সতর্কতা!* 🚨\n\nআপনার স্মৃতি একাউন্টে কোনো *জরুরি অভিভাবক/কন্টাক্ট সেভ করা নেই*!\n\n👉 *অবিলম্বে সরাসরি কল করুন:*\n🚔 *জাতীয় জরুরি সেবা:* ৯৯৯ (পুলিশ, অ্যাম্বুলেন্স, ফায়ার)\n🛡️ *নারী ও শিশু সহায়তা সেল:* ১০৯\n\n💡 জরুরি কন্টাক্ট সেভ করতে লিখুন:\n_"017XXXXXXXX বাবা SOS এ অ্যাড করো"_`
            );
          }
          return;
        }

        // =========================================================================
        // GEMINI-FIRST MASTER INTENT ROUTER
        // Every natural-language message is read by Gemini BEFORE any specialized
        // pre-handler regex (medicine, expense, debt, document, ramadan, meeting,
        // period, pregnancy, etc.) can touch it!
        // =========================================================================
        const isExplicitSlashCmd = /^\/(?:teach|train|rule|rules|listrules|unlearn|removerule|delete_rule|docs|files|reminders?|notes?|start|help|otp|code)\b/i.test(cleanText);
        const activeRemStateForRouter = userReminderState.get(user._id.toString());
        const activeWishForRouter = userWishState.get(user._id.toString());
        const activeSpecialDateWishForRouter = userSpecialDateWishPromptState.get(user._id.toString());
        const activeMedForRouter = userPendingMedicineState.get(user._id.toString());
        const activeDocSelForRouter = userDocSelectPendingState.get(fromNumber);
        const activeTxtPdfForRouter = userTextToPdfPendingState.get(fromNumber);
        const activeRemEditForRouter = userReminderEditState.get(fromNumber);
        const hasActivePendingState =
          Boolean(activeRemStateForRouter && activeRemStateForRouter.expiresAt > Date.now() && activeRemStateForRouter.waitingForTime) ||
          Boolean(activeWishForRouter && activeWishForRouter.expiresAt > Date.now() && activeWishForRouter.waitingForName) ||
          Boolean(activeSpecialDateWishForRouter && activeSpecialDateWishForRouter.expiresAt > Date.now()) ||
          Boolean(activeMedForRouter && activeMedForRouter.expiresAt > Date.now()) ||
          Boolean(activeDocSelForRouter && activeDocSelForRouter.expiresAt > Date.now()) ||
          Boolean(activeTxtPdfForRouter && activeTxtPdfForRouter.expiresAt > Date.now()) ||
          Boolean(activeRemEditForRouter && activeRemEditForRouter.expiresAt > Date.now());

        let geminiRoute: WhatsAppGeminiRoute | null = null;
        if (!buttonId && !isExplicitSlashCmd && !hasActivePendingState && cleanText.trim().length > 0) {
          geminiRoute = await classifyWhatsAppIntentWithGemini(cleanText);
        }
        const allowRoute = (target: WhatsAppGeminiRoute): boolean =>
          geminiRoute === null || geminiRoute === target;

        // --- STEP 0D: Handle Image Resize, Document Export (PDF / Word / TXT), Retrieval, Deletion & Modification ---
        const userDocsCount = (allowRoute('document_manage') || allowRoute('document_export'))
          ? await UserDocument.countDocuments({ userId: user._id })
          : 0;

        // STEP 0D-A: Direct Image Resize command (e.g. "pp size kore daw", "300x300 px", "stamp size 100kb")
        const directResizeIntent = allowRoute('image_resize') ? detectImageResizeIntent(cleanText) : null;
        if (directResizeIntent) {
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          const cachedMedia = userLastMediaContext.get(fromNumber);
          if (cachedMedia && cachedMedia.expiresAt > Date.now() && cachedMedia.mimeType.toLowerCase().startsWith('image/')) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🖼️ ঠিক আছে${salutation}! আপনার আগের পাঠানো ছবিটি *${directResizeIntent.label}* সাইজে রিসাইজ করা হচ্ছে... ⏳`
            );
            await deliverResizedImageToWhatsApp(fromNumber, cachedMedia.buffer, cachedMedia.filename, directResizeIntent, salutation);
            return;
          }

          // No recent image yet -> remember requested size and ask user to send the image!
          userImageResizePendingState.set(fromNumber, {
            intent: directResizeIntent,
            expiresAt: Date.now() + 10 * 60 * 1000
          });
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🖼️ অবশ্যই${salutation}! যে ছবিটি *${directResizeIntent.label}* সাইজে রিসাইজ করতে চান, সেটি এখন পাঠান।`
          );
          return;
        }

        if (allowRoute('image_resize') && isGenericResizePrompt(cleanText)) {
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🖼️ অবশ্যই${salutation}! যেকোনো ছবি পাঠিয়ে ক্যাপশনে সাইজ লিখে দিন, আমি সাথে সাথে রিসাইজ করে দেব!\n\n💡 *উদাহরণ:*\n• *"pp size"* / *"পাসপোর্ট সাইজ"* (BD 40×50 mm @ 300 DPI)\n• *"stamp size"* (20×25 mm)\n• *"300x300 px 100kb"* (চাকরির ফর্মের ছবি)\n• *"signature"* (300×80 px)\n• *"35x45 mm"* বা *"2x2 inch"*\n\n🪪 *NID বা ২ পাশের ছবি ১ পেজে PDF করতে:* ২টি ছবি পাঠিয়ে লিখুন *"pdf করে দাও"*!`
          );
          return;
        }

        // STEP 0D-0: Universal Text / Note / File / Multi-Image -> PDF, Word (.docx), TXT Export (runs BEFORE delete/rename so long pasted text never misfires)
        const multiImagePdfIntent = allowRoute('document_export') ? detectMultiImagePdfIntent(cleanText) : { isMultiImagePdf: false, isNidOrCard: false };
        const docExportIntent = allowRoute('document_export') ? detectDocumentExportIntent(cleanText) : null;
        if (
          (multiImagePdfIntent.isMultiImagePdf || (docExportIntent && docExportIntent.targets.includes('pdf'))) &&
          cleanText.length < 160
        ) {
          const recentImgs = getRecentImagesForUser(fromNumber);
          if (recentImgs.length >= 2) {
            const salutation = user.honorific ? ` ${user.honorific}` : '';
            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 ঠিক আছে${salutation}! আপনার ${recentImgs.length}টি ছবি সুন্দরভাবে সাজিয়ে এক পেজে (উপর-নিচ) PDF তৈরি করা হচ্ছে... ⏳`
            );
            await deliverMultiImagePdfToWhatsApp(fromNumber, recentImgs, salutation, {
              isNid: multiImagePdfIntent.isNidOrCard
            });
            return;
          }
        }

        if (docExportIntent && (!detectFeatureGuide(cleanText) || cleanText.length > 120)) {
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          const targets = docExportIntent.targets;
          const labelsText = targets.map(t => EXPORT_FORMAT_LABELS[t].label).join(', ');
          const bodyTrimmed = docExportIntent.bodyText.trim();

          // 1. Direct pasted / inline text OR AI compose prompt ("txt, pdf, word এ দাও: ...", "<pasted text>\nword করে দাও")
          const looksLikeFileOrNoteReference =
            !docExportIntent.isComposeRequest &&
            bodyTrimmed.length < 90 &&
            /(?:নোট|note|ফাইল|ডকুমেন্ট|প্রেসক্রিপশন|রিপোর্ট|file|doc|document|শেষ|লাস্ট|সর্বশেষ|last|latest|recent|এটা|এইটা|ayta|eta|ei\s*ta|উপরের)/i.test(bodyTrimmed);

          if ((bodyTrimmed.length >= 15 && !looksLikeFileOrNoteReference) || docExportIntent.isComposeRequest) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 ঠিক আছে${salutation}! আপনার লেখাটি *${labelsText}* ফাইলে রূপান্তর করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
            );
            await deliverExportedFormatsToWhatsApp(fromNumber, targets, salutation, fmt =>
              convertAnyTextByFormat(fmt, {
                rawInput: bodyTrimmed,
                explicitTitle: docExportIntent.title,
                alreadyCleanBody: !docExportIntent.isComposeRequest
              })
            );
            return;
          }

          // 2. Check if user wants to convert an existing saved Note ("আমার নোটটা pdf, word, txt করো")
          if (/(?:নোট|note)\b/i.test(cleanText) && cleanText.length < 150) {
            const noteSearch = cleanText
              .replace(/(?:\bms\s*word\b|\bword\b|\bdocx?\b|\bpdf\b|\btxt\b|\btext\b|পিডিএফ|ওয়ার্ড|ওয়ার্ড|নোটটা|নোটটি|নোট|note|কনভার্ট|রূপান্তর|বানাও|বানিয়ে|করে|দাও|দে|দিন|দেন|করো|convert|to|kore|daw|dao|bana[ow]|আমার|amr|amar|টা|টি)/gi, ' ')
              .replace(/\s+/g, ' ')
              .trim();

            let matchedNote = null;
            if (noteSearch && noteSearch.length >= 2) {
              matchedNote = await Note.findOne({
                userId: user._id,
                title: { $regex: new RegExp(noteSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
              });
            }
            if (!matchedNote) {
              matchedNote = await Note.findOne({ userId: user._id }).sort({ updatedAt: -1 });
            }

            if (matchedNote) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📄 ঠিক আছে${salutation}! আপনার *"${matchedNote.title}"* নোটটি *${labelsText}* ফাইলে রূপান্তর করা হচ্ছে... ⏳`
              );
              await deliverExportedFormatsToWhatsApp(fromNumber, targets, salutation, fmt =>
                convertAnyTextByFormat(fmt, {
                  rawInput: matchedNote!.content,
                  explicitTitle: matchedNote!.title,
                  alreadyCleanBody: true
                })
              );
              return;
            }
          }

          // 3. Check recently pasted long text (2-message flow: user sent long text first, then said "txt, pdf, word দাও")
          const recentPastedText = userLastTextContext.get(fromNumber);
          const prefersRecentFile = /(?:ফাইল|ডকুমেন্ট|ছবি|প্রেসক্রিপশন|রিপোর্ট|file|doc|document|pdf|image|pic|photo)/i.test(bodyTrimmed);
          if (recentPastedText && recentPastedText.expiresAt > Date.now() && !prefersRecentFile) {
            userLastTextContext.delete(fromNumber);
            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 ঠিক আছে${salutation}! আপনার আগের পাঠানো লেখাটি *${labelsText}* ফাইলে রূপান্তর করা হচ্ছে... ⏳`
            );
            await deliverExportedFormatsToWhatsApp(fromNumber, targets, salutation, fmt =>
              convertAnyTextByFormat(fmt, {
                rawInput: recentPastedText.text,
                alreadyCleanBody: true
              })
            );
            return;
          }

          // 4. Check recent uploaded media OR matching saved vault Document (PDF / Image / DOCX / TXT)
          const cleanedSearch = cleanText
            .replace(/(?:\bms\s*word\b|\bword\b|\bdocx?\b|\bpdf\b|\btxt\b|\btext\b|পিডিএফ|ওয়ার্ড|ওয়ার্ড|কনভার্ট|রূপান্তর|বানাও|বানিয়ে|করে|দাও|দে|দিন|দেন|করো|convert|to|into|make|kore|daw|dao|bana[ow]|ফাইলটা|ফাইল|ডকুমেন্ট|আমার|amr|amar|এটা|এইটা|ayta|eta|টা|টি|a|e)/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          const refersToLatestOrCurrent =
            /^(?:|শেষ|লাস্ট|সর্বশেষ|last|latest|current|recent)$/i.test(cleanedSearch) ||
            /(?:এটা|এইটা|ayta|eta|ei\s*ta|শেষ|লাস্ট|last)/i.test(cleanText);

          let targetBuffer: Buffer | null = null;
          let targetMime = 'application/pdf';
          let targetFilename = 'document.pdf';
          let targetCustomTitle: string | undefined;

          const cachedMedia = userLastMediaContext.get(fromNumber);
          if (cachedMedia && cachedMedia.expiresAt > Date.now() && (refersToLatestOrCurrent || !cleanedSearch)) {
            targetBuffer = cachedMedia.buffer;
            targetMime = cachedMedia.mimeType;
            targetFilename = cachedMedia.filename;
          } else if (cleanedSearch && cleanedSearch.length >= 2 && userDocsCount > 0) {
            const matched = await findMatchingDocumentWithVersion(user._id.toString(), cleanedSearch);
            if (matched?.doc) {
              targetBuffer = await getDocumentBuffer(matched.doc);
              targetMime = matched.doc.mimeType || 'application/pdf';
              targetFilename = matched.doc.fileName || `${matched.doc.title}.pdf`;
              targetCustomTitle = matched.doc.title;
            }
          }

          if (!targetBuffer && cachedMedia && cachedMedia.expiresAt > Date.now()) {
            targetBuffer = cachedMedia.buffer;
            targetMime = cachedMedia.mimeType;
            targetFilename = cachedMedia.filename;
          }
          if (!targetBuffer && userDocsCount > 0 && prefersRecentFile) {
            const latestDoc = await UserDocument.findOne({ userId: user._id }).sort({ createdAt: -1 });
            if (latestDoc) {
              targetBuffer = await getDocumentBuffer(latestDoc);
              targetMime = latestDoc.mimeType || 'application/pdf';
              targetFilename = latestDoc.fileName || `${latestDoc.title}.pdf`;
              targetCustomTitle = latestDoc.title;
            }
          }

          if (targetBuffer) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `📄 ঠিক আছে${salutation}! আপনার ফাইলটি *${labelsText}* ফরম্যাটে রূপান্তর করা হচ্ছে... অনুগ্রহ করে কয়েক সেকেন্ড অপেক্ষা করুন। ⏳`
            );
            await deliverExportedFormatsToWhatsApp(fromNumber, targets, salutation, fmt =>
              convertFileBufferByFormat(fmt, targetBuffer!, targetMime, targetFilename, targetCustomTitle)
            );
            return;
          }

          // 5. No pasted text or recent file yet -> prompt user and wait in pending state!
          userTextToPdfPendingState.set(fromNumber, {
            targets,
            expiresAt: Date.now() + 10 * 60 * 1000
          });
          await sendMetaWhatsAppMessage(
            fromNumber,
            `📄 অবশ্যই${salutation}! যে লেখাটি দিয়ে *${labelsText}* ফাইল বানাতে চান, সেটি এখন লিখে বা কপি-পেস্ট করে পাঠান।\n\n💡 *টিপস:*\n• প্রথম লাইনে *"শিরোনাম: ..."* লিখলে সেটি ফাইলের নাম হবে।\n• অথবা ফাইল (PDF/ছবি/Word) পাঠিয়ে বলুন কোন ফরম্যাটে লাগবে!`
          );
          return;
        }

        const isDeleteIntent = /(?:delete|remove|del|ডিলিট|মুছে|মুছ|বাতিল|cancel|ক্যান্সেল|ফেলে|বাদ)\b/i.test(cleanText);

        const isDocTarget = /(?:file|doc|document|prescription|report|vault|ফাইল|ডকুমেন্ট|প্রেসক্রিপশন|প্রেস্ক্রিপশন|রিপোর্ট|ভল্ট|কাগজ|রশিদ|ছবি)/i.test(cleanText);

        const isDocUpdateIntent =
          /(?:update|modify|rename|change|edit|আপডেট|মডিফাই|রিনেম|পরিবর্তন|এডিট|সংশোধন|নামকরণ|বদলাও|ভুল\s*(?:হয়েছে|হইছে|হয়ে\s*গেছে)|vul\s*hoye(?:che|se)|name\s*vul)\b/i.test(cleanText) &&
          /(?:file|doc|document|prescription|report|নাম|name|ফাইল|ডকুমেন্ট|প্রেসক্রিপশন|রিপোর্ট|টাইটেল|title)/i.test(cleanText);

        // STEP 0D-1: Document Deletion Handler ("delete kor unayes doctor prescription", "প্রেসক্রিপশন ডিলিট করো", "ফাইল ডিলিট করো")
        if (allowRoute('document_manage') && userDocsCount > 0 && isDeleteIntent && isDocTarget) {
          console.log(`[WhatsAppDoc] Document Delete intent detected: "${cleanText}"`);
          let docToDelete: any = null;

          // Check for index reference ("১ নম্বর", "1st", "last ta", etc.)
          const indexMatch = cleanText.match(/(?:(\d+)\s*(?:number|no|নং|নম্বর|তম)|(?:প্রথম|১ম|first|protom)|(?:লাস্ট|শেষ|last|shesh))/i);
          if (indexMatch) {
            const allDocs = await UserDocument.find({ userId: user._id }).sort({ createdAt: -1 });
            if (/(?:লাস্ট|শেষ|last|shesh)/i.test(indexMatch[0]) && allDocs.length > 0) {
              docToDelete = allDocs[0];
            } else if (/(?:প্রথম|১ম|first|protom)/i.test(indexMatch[0]) && allDocs.length > 0) {
              docToDelete = allDocs[allDocs.length - 1];
            } else if (indexMatch[1]) {
              const idx = parseInt(indexMatch[1], 10);
              if (idx >= 1 && idx <= allDocs.length) {
                docToDelete = allDocs[idx - 1];
              }
            }
          }

          if (!docToDelete) {
            const cleanDocSearch = cleanText
              .replace(/(?:delete|remove|del|ডিলিট|মুছে|মুছ|বাতিল|cancel|ক্যান্সেল|ফেলে|বাদ|করে|কর|করো|দিন|দাও|দিস|dao|daw|koro|kor|kore|আমার|amr|amar|টা|টি|file|doc|document|prescription|report|vault|ফাইল|ডকুমেন্ট|প্রেসক্রিপশন|প্রেস্ক্রিপশন|রিপোর্ট|ভল্ট|কাগজ)/gi, ' ')
              .trim();

            if (cleanDocSearch) {
              const matchedRes = await findMatchingDocumentWithVersion(user._id.toString(), cleanDocSearch);
              if (matchedRes && matchedRes.doc) {
                docToDelete = matchedRes.doc;
              }
            }
          }

          if (!docToDelete) {
            const matchedRes = await findMatchingDocumentWithVersion(user._id.toString(), cleanText);
            if (matchedRes && matchedRes.doc) {
              docToDelete = matchedRes.doc;
            }
          }

          // Fallback: If no specific doc matched by keyword, fallback to most recent uploaded document
          if (!docToDelete) {
            docToDelete = await UserDocument.findOne({ userId: user._id }).sort({ createdAt: -1 });
          }

          if (docToDelete) {
            await UserDocument.findByIdAndDelete(docToDelete._id);
            if (docToDelete.fileUrl) {
              try {
                const diskPath = path.join(__dirname, '../../uploads/documents', path.basename(docToDelete.fileUrl));
                if (fs.existsSync(diskPath)) {
                  await fs.promises.unlink(diskPath);
                }
              } catch (e) {
                console.warn('Could not unlink doc file from disk:', e);
              }
            }
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🗑️ আপনার সংরক্ষিত "*${docToDelete.title}*" (${docToDelete.category}) সফলভাবে স্মৃতি ভল্ট থেকে ডিলিট করা হয়েছে!`
            );
            return;
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `⚠️ দুঃখিত, আপনার উল্লেখিত কোনো ফাইল বা ডকুমেন্ট স্মৃতি ভল্টে খুঁজে পাওয়া যায়নি।`
            );
            return;
          }
        }

        // STEP 0D-2: Document Rename / Modify Handler ("Unayed hoye geche ayta update kore unayes koro", "modify korte bolechi file name ... thek unayes doctors prescription hobe")
        if (allowRoute('document_manage') && userDocsCount > 0 && isDocUpdateIntent) {
          console.log(`[WhatsAppDoc] Document Rename/Modify intent detected: "${cleanText}"`);
          let targetDoc: any = null;

          const matchedRes = await findMatchingDocumentWithVersion(user._id.toString(), cleanText);
          if (matchedRes && matchedRes.doc) {
            targetDoc = matchedRes.doc;
          }

          if (!targetDoc) {
            targetDoc = await UserDocument.findOne({ userId: user._id }).sort({ createdAt: -1 });
          }

          if (targetDoc) {
            const newTitle = await extractNewDocumentTitle(targetDoc.title, cleanText);
            if (newTitle && newTitle.toLowerCase() !== targetDoc.title.toLowerCase()) {
              const oldTitle = targetDoc.title;
              await UserDocument.findByIdAndUpdate(targetDoc._id, {
                title: newTitle,
                updatedAt: new Date()
              });
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✏️ আপনার ফাইলের নাম সফলভাবে সংশোধন করা হয়েছে!\n\n📋 *পূর্বের নাম:* ${oldTitle}\n✨ *নতুন নাম:* ${newTitle}`
              );
              return;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `ℹ️ ফাইলের নতুন নামটি বুঝতে পারিনি। দয়া করে এভাবে লিখুন:\n"ফাইল নাম পরিবর্তন করে [নতুন নাম] হবে"`
              );
              return;
            }
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `⚠️ দুঃখিত, পরিবর্তন করার মতো কোনো সংরক্ষিত ফাইল পাওয়া যায়নি।`
            );
            return;
          }
        }

        // (Document conversion & export already handled cleanly in STEP 0D-0 above)

        // STEP 0D-3: Document List Query (works for both typed Banglish/English AND Bengali voice transcripts — no ASCII \b after Bengali!)
        const isDocListQuery =
          /^(?:\/docs|\/files)\b/i.test(cleanText) ||
          /^(?:আমার|amr|amar)?\s*(?:সব|সকল|all|list)?\s*(?:ফাইলগুলো|ফাইলগুলা|ডকুমেন্টগুলো|ডকুমেন্টগুলা|সব\s*ফাইল|সব\s*ডকুমেন্ট|লিস্ট\s*ফাইল|ডকুমেন্ট\s*লিস্ট)(?:\s+(?:দেখাও|দেখান|দাও|দিন|বলো|আছে))?[!.\s?।]*$/i.test(cleanText) ||
          /(?:আমার|amr|amar)?\s*(?:কি\s*কি|কী\s*কী|কোন\s*কোন|সব|সকল|list)\s*(?:ফাইল|ডকুমেন্ট|ডকুমেন্টস|কাগজ|কাগজপত্র|প্রেসক্রিপশন|রিপোর্ট|file|files|doc|docs|document|documents)\s*(?:গুলো|গুলা)?\s*(?:আছে|দেখাও|দেখান|দাও|দিন|বলো|লিস্ট|list|সব\s*দেখাও)?/i.test(cleanText) ||
          /(?:আমার|amr|amar)\s*(?:ফাইল|ডকুমেন্ট|ডকুমেন্টস|কাগজপত্র|file|files|document|documents)(?:গুলো|গুলা)?\s*(?:দেখাও|দেখান|দাও|দিন|লিস্ট|list|দেখতে\s*চাই)/i.test(cleanText);

        if ((allowRoute('document_manage') || /^\/(?:docs|files)\b/i.test(cleanText)) && isDocListQuery) {
          const docs = await UserDocument.find({ userId: user._id })
            .select('-fileData')
            .sort({ createdAt: -1 })
            .lean();
          const listMsg = formatDocumentListMessage(docs as any);
          if (docs.length > 0) {
            userDocSelectPendingState.set(fromNumber, {
              docs: docs.slice(0, 15).map((d: any) => ({ id: String(d._id), title: d.title })),
              expiresAt: Date.now() + 10 * 60 * 1000
            });
          }
          await sendMetaWhatsAppMessage(fromNumber, listMsg);
          return;
        }

        // STEP 0D-4: Document Retrieval is intentionally delegated to Gemini-first analysis (STEP 3 -> analyzeMessage -> get_note -> findMatchingDocumentWithVersion)
        // so natural-language reminders/messages mentioning words like "TAX file" or "daw" are never hijacked by pre-AI regexes.

        // --- STEP 0E.0: Handle Medicine Reminder Deletion ("delete kore daw medecin reminder gula", "Neofloxin delete kore daw", "ওষুধের রিমাইন্ডার ডিলিট করো") ---
        const isMedDeleteIntent = /(?:delete|remove|del|ডিলিট|মুছে|মুছ|বাতিল|cancel|ক্যান্সেল|ফেলে|বাদ)\b/i.test(cleanText);
        const hasMedWord = /(?:medecin|medicine|মেডিসিন|ওষুধ|ঔষধ|osud|osudh|ousodh|ট্যাবলেট|tablet)/i.test(cleanText);

        if (allowRoute('medicine_delete') && isMedDeleteIntent) {
          const userMedReminders = await Reminder.find({ userId: user._id, category: 'medicine' });
          if (userMedReminders.length > 0) {
            // Cancel any pending medicine confirmation
            userPendingMedicineState.delete(user._id.toString());

            // Check if user specifically mentioned one of their saved medicine names
            const aggregatedMeds = await getAggregatedMedicines(user._id);
            const medNames = aggregatedMeds.map(m => m.name);
            let targetMatchedMed = matchMedicineName(cleanText.toLowerCase(), medNames);

            // Substring/word check if matchMedicineName didn't catch multi-word raw titles like "Neofloxin 1 camos kore a"
            if (!targetMatchedMed) {
              const lowerQ = cleanText.toLowerCase();
              for (const name of medNames) {
                const words = name.toLowerCase().split(/\s+/).filter(w => w.length >= 3 && !/^(?:kore|din|camos|chobi|tablets?)$/i.test(w));
                if (words.some(w => lowerQ.includes(w))) {
                  targetMatchedMed = name;
                  break;
                }
              }
            }

            // Case A: Specific medicine matched to delete
            if (targetMatchedMed) {
              let deletedCount = 0;
              for (const rem of userMedReminders) {
                if (rem.medicines && rem.medicines.length > 0) {
                  const initialLen = rem.medicines.length;
                  const targetLower = targetMatchedMed.toLowerCase();
                  rem.medicines = rem.medicines.filter((m: any) => {
                    const mNameLower = (m.name || '').toLowerCase();
                    return mNameLower !== targetLower &&
                      !mNameLower.includes(targetLower) &&
                      !targetLower.includes(mNameLower);
                  });

                  if (rem.medicines.length < initialLen) {
                    deletedCount += (initialLen - rem.medicines.length);
                    if (rem.medicines.length === 0) {
                      await Reminder.findByIdAndDelete(rem._id);
                    } else {
                      await rem.save();
                    }
                  }
                } else if (rem.title && rem.title.toLowerCase().includes(targetMatchedMed.toLowerCase())) {
                  await Reminder.findByIdAndDelete(rem._id);
                  deletedCount++;
                }
              }

              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🗑️ আপনার ওষুধের রিমাইন্ডার থেকে "*${targetMatchedMed}*" সফলভাবে মুছে ফেলা হয়েছে${salutation}!`
              );
              return;
            }

            // Case B: General deletion of all medicine reminders (ONLY when medicine keyword is explicitly mentioned)
            if (hasMedWord) {
              await Reminder.deleteMany({ userId: user._id, category: 'medicine' });
              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🗑️ আপনার সব ওষুধের রিমাইন্ডার সফলভাবে ডিলিট করা হয়েছে${salutation}!`
              );
              return;
            }
          }
        }

        // --- STEP 0E.1: Handle Medicine Duration / Remaining Days Inquiry ("নাপা কয়দিন খাব", "pana koi din ache", "khabo r koto din") ---
        const medicineAnswer = allowRoute('medicine_inquiry')
          ? await handleMedicineInquiry(user._id, cleanText, user.honorific)
          : null;
        if (medicineAnswer) {
          await sendMetaWhatsAppMessage(fromNumber, medicineAnswer);
          return;
        }

        // --- STEP 0E.2: Handle Medicine Course Reminder ("নাপা সকাল দুপুর রাত ৭ দিন", "সেক্লো সকাল রাত খাবারের আগে ৭ দিন") ---
        const medParseResult = allowRoute('medicine_course')
          ? await parseMedicinePrescriptionText(cleanText)
          : null;
        if (medParseResult && medParseResult.medicines.length > 0) {
          if (medParseResult.hasStartDate && medParseResult.startDate) {
            const result = await createMedicineRemindersFromPending(user._id, medParseResult.medicines, medParseResult.startDate);
            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const confirmMsg = `✅ আলহামদুলিল্লাহ${salutation}! আপনার ওষুধের রিমাইন্ডার সফলভাবে সেট করা হয়েছে!\n\n📅 *কোর্স শুরুর তারিখ:* ${result.startDateBn}\n\n${result.routineSummary}\n\nসুস্থ থাকতে নিয়ম মেনে সময়মতো ওষুধ খেয়ে নিন! স্মৃতি লাইফ আপনাকে প্রতিটি সময়ে স্মরণ করিয়ে দেবে। 🌸🩺`;
            await sendMetaWhatsAppMessage(fromNumber, confirmMsg);
            return;
          } else {
            userPendingMedicineState.set(user._id.toString(), {
              medicines: medParseResult.medicines,
              expiresAt: Date.now() + 30 * 60 * 1000
            });

            const medListPreview = medParseResult.medicines.map((m, idx) => {
              const mealLabel = m.mealTiming === 'before' ? 'খাবারের আগে' : 'খাবারের পরে';
              return `${idx + 1}. 💊 *${m.name}* (${m.durationDays} দিন • ${m.routine.join(', ')}) [${mealLabel}]`;
            }).join('\n');

            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const askStartDateMsg = `💊 আপনার ওষুধের বিবরণ পেয়েছি${salutation}:\n\n${medListPreview}\n\n📅 *আপনি কবে থেকে ওষুধ খাওয়া শুরু করবেন?*\n👉 লিখে জানান: *"আজ থেকে"*, *"কাল থেকে"*, অথবা নির্দিষ্ট তারিখ যেমন *"১৮ তারিখ"*`;

            await sendMetaWhatsAppMessage(fromNumber, askStartDateMsg);
            return;
          }
        }

        // --- STEP 0: Handle WhatsApp Chat AI Training (/teach, /train, /rules, /unlearn) ---
        const teachMatch = cleanText.match(/^(?:\/teach|\/train|\/rule|ট্রেন|শেখাও|রুল)\s+(.+)$/is);
        const isListRules = /^(?:\/rules|\/listrules|নিয়মগুলো|রুলস|কি কি শিখেছো)\b/i.test(cleanText);
        const unlearnMatch = cleanText.match(/^(?:\/unlearn|\/removerule|\/delete_rule)\s+(.+)$/is);

        if (teachMatch || isListRules || unlearnMatch) {
          // Authorized Trainer Numbers: 01844697056, 01307065500, 01734042131
          const AUTHORIZED_TRAINERS = ['01844697056', '01307065500', '01734042131'];
          const cleanSender = fromNumber.replace(/\D/g, '');
          const isAuthorizedTrainer = AUTHORIZED_TRAINERS.some(num => {
            const shortNum = num.replace(/\D/g, '').slice(-10);
            return cleanSender.endsWith(shortNum);
          });

          if (!isAuthorizedTrainer) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `⛔ দুঃখিত, আপনি স্মৃতিকে নতুন নিয়ম শেখানোর অনুমোদিত অ্যাডমিন নন। শুধুমাত্র নির্দিষ্ট অ্যাডমিন নম্বর থেকেই AI ট্রেইনিং কমান্ড কার্যকর হবে।`
            );
            return;
          }
        }

        if (teachMatch) {
          const ruleContent = teachMatch[1].trim();
          if (ruleContent.length < 3) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `⚠️ অনুগ্রহ করে নিয়মটি স্পষ্টভাবে লিখুন। যেমন:\n/teach যখন ইউজার বলবে সালাম, তখন 'ওয়ালাইকুম আসসালাম' বলবে।`
            );
            return;
          }

          // Parse optional example: "Rule... Example: user -> output"
          const newRule = await AITrainingRule.create({
            rule: ruleContent,
            addedBy: fromNumber,
            isActive: true
          });
          invalidateRulesCache();

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🧠 আলহামদুলিল্লাহ! স্মৃতি এই নতুন নিয়মটি সফলভাবে শিখে নিয়েছে:\n\n📌 "${ruleContent}"\n\nএখন থেকে আপনার AI স্বয়ংক্রিয়ভাবে এই নিয়ম মেনে উত্তর ও অ্যাকশন পরিচালনা করবে!`
          );
          return;
        }

        if (isListRules) {
          const rules = await AITrainingRule.find({ isActive: true }).sort({ createdAt: -1 }).limit(10);
          if (rules.length === 0) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🧠 বর্তমানে কোনো কাস্টম শেখানো নিয়ম নেই। নতুন নিয়ম শেখাতে লিখুন:\n/teach [আপনার নিয়ম]`
            );
          } else {
            const listText = rules.map((r, i) => `${i + 1}. ${r.rule}`).join('\n\n');
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🧠 স্মৃতিকে শেখানো বর্তমান নিয়মসমূহ (${rules.length}টি):\n\n${listText}\n\n💡 কোনো নিয়ম মুছে ফেলতে লিখুন:\n/unlearn [নিয়মের শব্দ/সংখ্যা]`
            );
          }
          return;
        }

        if (unlearnMatch) {
          const target = unlearnMatch[1].trim();
          const deleted = await AITrainingRule.findOneAndDelete({
            $or: [
              { rule: { $regex: new RegExp(target, 'i') } },
              { _id: target.length === 24 ? target : undefined }
            ]
          });

          if (deleted) {
            invalidateRulesCache();
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🗑️ নিয়মটি সফলভাবে স্মৃতি থেকে মুছে ফেলা হয়েছে:\n"${deleted.rule}"`
            );
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `দুঃখিত, "${target}" মেলানো কোনো নিয়ম খুঁজে পাওয়া যায়নি। নিয়মগুলো দেখতে /rules লিখুন।`
            );
          }
          return;
        }

        // --- STEP 1: Handle Interactive Button / List Menu Clicks ---
        if (buttonId.startsWith('honorific_')) {
          let chosen = '';
          if (buttonId === 'honorific_chief') chosen = 'চিফ';
          else if (buttonId === 'honorific_sir') chosen = 'স্যার';
          else if (buttonId === 'honorific_boss') chosen = 'বস';
          else if (buttonId === 'honorific_bhai') chosen = 'ভাই';
          else if (buttonId === 'honorific_apu') chosen = 'আপু';
          else if (buttonId === 'honorific_madam') chosen = 'ম্যাডাম';

          if (chosen) {
            user.honorific = chosen;
            await user.save();
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🎉 অনেক ধন্যবাদ ${chosen}! এখন থেকে আমি আপনাকে সবসময় "${chosen}" বলেই সম্বোধন করব। 🤝\n\nবলুন ${chosen}, আজকে আপনাকে কীভাবে সাহায্য করতে পারি? যেমন:\n• রিমাইন্ডার বা অ্যালার্ম সেট করতে (লিখে বা ভয়েস পাঠিয়ে)\n• জন্মদিনের শুভেচ্ছা বা উইশ কার্ড পাঠাতে\n• কেনাকাটার তালিকা বা নোট সেভ করতে`
            );
            return;
          }
        }

        if (buttonId.startsWith('todo_toggle_')) {
          // Format: todo_toggle_{listId}_{itemId}
          const parts = buttonId.replace('todo_toggle_', '').split('_');
          const listId = parts[0];
          const itemId = parts[1];

          const todoList = await TodoList.findById(listId);
          if (todoList) {
            if (itemId === 'all') {
              // Mark all remaining items as completed
              todoList.items.forEach(it => {
                it.completed = true;
                it.completedAt = new Date();
              });
              await todoList.save();

              let listText = `🎉 দারুণ! *${todoList.title}*-এর সব কাজ সম্পন্ন হয়েছে!\n\n`;
              listText += `📋 *${todoList.title}*   (সব সম্পন্ন)\n`;
              listText += `─────────────────\n`;
              todoList.items.forEach(it => {
                listText += `☑️ ~${it.text}~\n`;
              });
              await sendMetaWhatsAppMessage(fromNumber, listText.trim());
              return;
            }

            const item = todoList.items.find(i => i.id === itemId);
            if (item) {
              item.completed = !item.completed;
              if (item.completed) item.completedAt = new Date();
              await todoList.save();

              const remaining = todoList.items.filter(i => !i.completed).length;
              const remainingText = `${remaining}টি বাকি`;
              let listText = `📋 *${todoList.title}*   (${remainingText})\n`;
              listText += `─────────────────\n`;
              todoList.items.forEach(it => {
                const box = it.completed ? '☑️' : '◻️';
                const textFormatted = it.completed ? `~${it.text}~` : it.text;
                listText += `${box} ${textFormatted}\n`;
              });

              const uncheckedItems = todoList.items.filter(i => !i.completed);
              if (uncheckedItems.length > 0) {
                // Interactive List Menu: Native Bottom Sheet Selector with all pending items!
                const rows = uncheckedItems.slice(0, 9).map(it => ({
                  id: `todo_toggle_${todoList._id}_${it.id}`,
                  title: `☑️ ${it.text.substring(0, 20)}`,
                  description: 'ট্যাপ করে সম্পন্ন করুন'
                }));

                // Add an option to complete all if more than 1 item
                if (uncheckedItems.length > 1) {
                  rows.push({
                    id: `todo_toggle_${todoList._id}_all`,
                    title: '✅ সবগুলো সম্পন্ন করুন',
                    description: 'একসাথে সব আইটেম টিক দিন'
                  });
                }

                const listSent = await sendMetaWhatsAppListMenu(
                  fromNumber,
                  listText.trim(),
                  'আইটেম সম্পন্ন করুন 📋',
                  'বাকি থাকা আইটেমসমূহ',
                  rows
                );

                if (!listSent) {
                  await sendMetaWhatsAppMessage(fromNumber, listText.trim());
                }
              } else {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `${listText.trim()}\n\n🎉 অসাধারণ! "${todoList.title}"-এর সব কাজ সম্পন্ন হয়েছে!`
                );
              }
              return;
            }
          }
        }

        if (buttonId === 'followup_set_reminder') {
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `📝 জি${salutation}, বলুন! কাল কয়টায় কী মনে করিয়ে দিতে হবে? যেমন: "কাল সকাল ৯টায় মিটিং" বা "রাত ১০টায় ওষুধ খাওয়া"। আপনি লিখে বা অডিও পাঠিয়ে দিতে পারেন।`
          );
          return;
        }

        if (buttonId === 'followup_not_today') {
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🌙 চমৎকার${salutation}! কোনো প্রয়োজন হলে যেকোনো সময় জানাবেন। শুভ রাত্রি, ভালো থাকবেন! 🌟`
          );
          return;
        }

        if (buttonId.startsWith('rem_done_')) {
          const remId = buttonId.replace('rem_done_', '');
          cancelAlarmRinger(remId);
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);
          const reminder = await Reminder.findById(remId);
          if (reminder && reminder.repeat && reminder.repeat !== 'Once') {
            await Reminder.findByIdAndUpdate(remId, { status: 'Pending' });
          } else {
            await Reminder.findByIdAndUpdate(remId, { status: 'Completed' });
          }
          userReminderState.delete(user._id.toString());
          const title = reminder?.title || 'কাজটি';
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          const isSehri = /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i.test(title);

          const now = new Date();
          const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

          if (isSehri) {
            // CRITICAL FIX: Silence all same-morning Sehri reminders for this user
            await Reminder.updateMany(
              {
                userId: user._id,
                title: { $regex: /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i },
                lastDispatchedDate: { $ne: dhakaDateStr }
              },
              { $set: { lastDispatchedDate: dhakaDateStr } }
            );

            // Also mark user's ramadanAlerts to avoid automated alert re-triggering
            await User.findByIdAndUpdate(user._id, {
              'ramadanAlerts.lastSehriAlertDate': dhakaDateStr
            });

            await sendMetaWhatsAppMessage(
              fromNumber,
              `🤲 মাশাআল্লাহ${salutation}! সেহরির খাবার খেয়ে রোজা রাখার নিয়ত করে নিন। আল্লাহ আপনার রোজা কবুল করুন। আজকের মতো সেহরির অ্যালার্ম সমাপ্ত করা হলো। 🌙`
            );
          } else if (reminder?.category === 'wakeup' || reminder?.isAlarm) {
            const dhakaH = parseInt(now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', hour12: false }), 10);
            let ackMsg = `☀️ শুভ সকাল${salutation}! আপনার ঘুম ভাঙার সংকেত নিশ্চিত করা হলো। দিনটি সফল ও সুন্দর হোক!`;
            if (dhakaH >= 12 && dhakaH < 16) {
              ackMsg = `☕ আপনার দুপুরের বিশ্রামের সংকেত নিশ্চিত করা হলো${salutation}! বাকি দিনটি সুন্দর ও কর্মচঞ্চল কাটুক!`;
            } else if (dhakaH >= 16 && dhakaH < 19) {
              ackMsg = `🌅 শুভ বিকাল${salutation}! আপনার বিশ্রামের সংকেত নিশ্চিত করা হলো। আনন্দময় সন্ধ্যা কাটুক!`;
            } else if (dhakaH >= 19 || dhakaH < 4) {
              ackMsg = `🌙 আপনার ঘুম ভাঙার সংকেত নিশ্চিত করা হলো${salutation}! আপনার রাতের সময় শুভ হোক!`;
            } else if (dhakaH >= 4 && dhakaH < 6) {
              ackMsg = `🌸 শুভ ভোর${salutation}! আপনার ঘুম ভাঙার সংকেত নিশ্চিত করা হলো। দিনটি বরকতময় হোক!`;
            }
            await sendMetaWhatsAppMessage(fromNumber, ackMsg);
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🎉 দারুণ${salutation}! "${title}" সফলভাবে সম্পন্ন হিসেবে মার্ক করা হলো। আপনার দিনটি শুভ হোক!`
            );
          }
          return;
        }

        if (buttonId.startsWith('rem_reschedule_')) {
          const remId = buttonId.replace('rem_reschedule_', '');
          cancelAlarmRinger(remId);
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);
          const reminder = await Reminder.findById(remId);

          const isWakeup = reminder?.category === 'wakeup' || reminder?.category === 'alarm' || !!reminder?.isAlarm;
          if (isWakeup && reminder) {
            // Automatic 5-minute snooze for wake-up and Sehri alarms
            const now = new Date();
            const dhakaNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
            dhakaNow.setMinutes(dhakaNow.getMinutes() + 5);
            const newHours = dhakaNow.getHours().toString().padStart(2, '0');
            const newMins = dhakaNow.getMinutes().toString().padStart(2, '0');
            const newTime = `${newHours}:${newMins}`;

            await Reminder.findByIdAndUpdate(remId, {
              date: dhakaNow,
              time: newTime,
              status: 'Pending',
              $unset: { lastDispatchedDate: 1 }
            });
            userReminderState.delete(user._id.toString());

            await sendMetaWhatsAppMessage(
              fromNumber,
              `💤 অ্যালার্মটি ৫ মিনিটের জন্য স্নুজ করা হলো (পরবর্তী অ্যালার্ম: ${formatTime12Hour(newTime)})। ঠিক ৫ মিনিট পর আপনাকে আবার ডাকা হবে!`
            );
            return;
          }

          userReminderState.set(user._id.toString(), {
            reminderId: remId,
            title: reminder?.title || 'রিমাইন্ডারটি',
            waitingForTime: true,
            expiresAt: Date.now() + 2 * 60 * 60 * 1000
          });
          await sendMetaWhatsAppMessage(
            fromNumber,
            `⏰ কোনো সমস্যা নেই! আপনি কখন বা কোন সময়ে এটি পুনঃনির্ধারণ করতে চান বলুন (যেমন: "আজ বিকাল ৫টায়" বা "কাল সকাল ১০টায়")।`
          );
          return;
        }

        if (buttonId.startsWith('pre_rem_ready_')) {
          const remId = buttonId.replace('pre_rem_ready_', '');
          const reminder = await Reminder.findById(remId);
          const title = reminder?.title || 'মিটিং';
          const displayTime = reminder?.time ? formatTime12Hour(reminder.time) : '';
          const salutation = user.honorific ? ` ${user.honorific}` : '';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🌟 দারুণ${salutation}! আপনার "${title}" মিটিংয়ের প্রস্তুতি সম্পূর্ণ জেনে খুব ভালো লাগলো।\nঠিক ${displayTime}-এ চূড়ান্ত রিমাইন্ডার অ্যালার্ট পৌঁছে যাবে। সফল মিটিংয়ের শুভকামনা! 🎯`
          );
          return;
        }

        if (buttonId.startsWith('pre_rem_delay_')) {
          const remId = buttonId.replace('pre_rem_delay_', '');
          const reminder = await Reminder.findById(remId);
          if (reminder && reminder.time) {
            const [h, m] = reminder.time.split(':').map(Number);
            if (!isNaN(h) && !isNaN(m)) {
              const totalM = h * 60 + m + 10;
              const newH = Math.floor((totalM % 1440) / 60);
              const newM = totalM % 60;
              const newTimeStr = `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`;
              await Reminder.findByIdAndUpdate(remId, { time: newTimeStr });
              const newDisplay = formatTime12Hour(newTimeStr);
              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `⏱️ ঠিক আছে${salutation}! মিটিংয়ের রিমাইন্ডারটি ১০ মিনিট পিছিয়ে *${newDisplay}*-এ পুনঃনির্ধারণ করা হলো। নির্দিষ্ট সময়ে আপনাকে চূড়ান্ত অ্যালার্ট দেওয়া হবে! 👍`
              );
              return;
            }
          }
        }

        // --- STEP 2: Handle Pending Wish Name Response ---
        const activeWishState = userWishState.get(user._id.toString());
        if (activeWishState && activeWishState.expiresAt > Date.now() && activeWishState.waitingForName) {
          const isCancel = /^(?:cancel|বাতিল|না|থাক|দরকার\s*নাই|লাগবে\s*না)\b/i.test(cleanText.trim());
          if (isCancel) {
            userWishState.delete(user._id.toString());
            await sendMetaWhatsAppMessage(fromNumber, 'উইশ পাঠানোর অনুরোধ বাতিল করা হয়েছে।');
            return;
          }

          // If user sends a completely new action command or phone number, cancel the pending wish and proceed with the new command
          const isNewAction = /(?:\+?8801\d{9}|01\d{9})/.test(cleanText) ||
            /\b(?:reminder|রিমাইন্ডার|মিটিং|meeting|note|নোট|todo|টুডু|checklist|লোকেশন|location)\b/i.test(cleanText) ||
            (/\b(?:wish|উইশ|birthday|জন্মদিন)\b/i.test(cleanText) && /\b(?:send|pathao|পাঠাও|দাও|daw|dao|pathu)\b/i.test(cleanText));

          if (isNewAction) {
            userWishState.delete(user._id.toString());
            // Fall through to process as a fresh command!
          } else {
            let extractedName = cleanText
              .replace(/^(?:তার\s*নাম|নাম|recipient|name(?:\s+is)?|it(?:\s+is)?|for)\s*[:=]?\s*/i, '')
              .replace(/^(?:হলো|হল|হচ্ছে)\s*[:=]?\s*/i, '')
              .replace(/[।\.,!?]/g, '')
              .trim();

            if (/^(?:skip|no|নাই)\b/i.test(extractedName) || !extractedName || extractedName.length < 2) {
              extractedName = 'প্রিয়জন';
            } else {
              // Capitalize first letter of each word if English
              if (/^[a-z]/i.test(extractedName)) {
                extractedName = extractedName
                  .split(/\s+/)
                  .map(w => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(' ');
              }
            }

            userWishState.delete(user._id.toString());

            const occasion = activeWishState.occasion || 'birthday';
            const occasionTitle = getOccasionTitle(occasion);
            const recipientPhone = activeWishState.recipientPhone;
            const sendNow = activeWishState.sendNow !== false;

            let message = activeWishState.message;
            if (!message || message.includes('প্রিয়জন')) {
              message = occasion === 'birthday'
                ? `শুভ জন্মদিন ${extractedName}! আপনার জীবনের প্রতিটি দিন অনেক আনন্দ, সুস্বাস্থ্য এবং সাফল্যে ভরে উঠুক।`
                : occasion === 'anniversary'
                ? `শুভ বিবাহবার্ষিকী ${extractedName}! আপনাদের দুজনের পথচলা আজীবন অটুট ও আনন্দময় থাকুক।`
                : occasion === 'eid'
                ? `ঈদ মোবারক ${extractedName}! আপনার ও আপনার পরিবারের জন্য রইল পবিত্র ঈদের অফুরন্ত শুভেচ্ছা।`
                : `অনেক অনেক আন্তরিক শুভেচ্ছা ও শুভকামনা, ${extractedName}! আপনার জীবন সুন্দর ও সাফল্যমণ্ডিত হোক।`;
            } else {
              message = message.replace(/প্রিয়জন/g, extractedName);
            }

            const smartCardId = Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
            const imageUrl = getOccasionImageUrl(occasion);

            let scheduledAt = new Date();
            if (!sendNow && activeWishState.date) {
              const timeStr = activeWishState.time || '10:00';
              const bdIso = `${activeWishState.date}T${timeStr}:00+06:00`;
              const parsedDate = new Date(bdIso);
              if (!isNaN(parsedDate.getTime())) scheduledAt = parsedDate;
            }

            const newWish = await Wish.create({
              userId: user._id,
              recipientName: extractedName,
              recipientContact: recipientPhone,
              occasion,
              message,
              isSmartCard: true,
              smartCardId,
              cardData: {
                image: imageUrl,
                title: occasionTitle,
                senderName: user.name || 'আপনার শুভাকাঙ্ক্ষী',
                animation: 'envelope'
              },
              scheduledAt,
              deliveryMethod: ['WhatsApp'],
              status: sendNow ? 'Sent' : 'Scheduled'
            });

            if (sendNow && recipientPhone) {
              await deliverWishCard(newWish, user.name || 'আপনার শুভাকাঙ্ক্ষী');
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🎉 ঠিক আছে! ${recipientPhone} নম্বরে ${extractedName}-র জন্য ${occasionTitle} কার্ড এবং শুভেচ্ছা বার্তা সফলভাবে পাঠিয়ে দেওয়া হয়েছে!`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🎉 ঠিক আছে! ${extractedName}-র জন্য ${occasionTitle} কার্ডটি নির্ধারিত সময়ে ${recipientPhone || ''} নম্বরে স্বয়ংক্রিয়ভাবে পাঠিয়ে দেওয়া হবে।`
              );
            }
            return;
          }
        }

        // --- STEP 2B: Handle Reply to 1-Day-Before Special Date (Birthday / Anniversary) Wish Offer ---
        const activeSdPrompt = userSpecialDateWishPromptState.get(user._id.toString());
        if (activeSdPrompt && activeSdPrompt.expiresAt > Date.now() && cleanText && !cleanText.startsWith('/')) {
          const isDecline = /^(?:না|নাহ|নো|থাক|দরকার\s*নাই|লাগবে\s*না|বাতিল|no|nah|cancel|skip)\b/i.test(cleanText.trim());
          const isAccept = /^(?:হ্যাঁ|হ্যা|হাঁ|হুম|জি|জী|অবশ্যই|সেট\s*করো|পাঠাও|পাঠিও|রাখো|yes|yeah|yep|ok|okay|sure|ha|haa|han|ji|jii|set\s*kor|pathao|pathio)\b/i.test(cleanText.trim()) ||
            /(?:উইশ\s*সেট|wish\s*set|সেট\s*করে\s*রাখ|set\s*kore\s*rakh|পাঠিয়ে\s*দিও|পাঠিও|রাত\s*১২|সকাল\s*\d+|দুপুর\s*\d+|বিকাল\s*\d+|সন্ধ্যা\s*\d+)/i.test(cleanText);

          if (isDecline) {
            userSpecialDateWishPromptState.delete(user._id.toString());
            await sendMetaWhatsAppMessage(fromNumber, `ঠিক আছে! *${activeSdPrompt.contactName}*-এর জন্য কোনো উইশ সেট করা হলো না। প্রয়োজন হলে পরে জানাবেন। 😊`);
            return;
          }

          if (isAccept) {
            userSpecialDateWishPromptState.delete(user._id.toString());

            // Check if user also gave a phone number in reply if contact didn't have one
            const phoneInReply = cleanText.match(/(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/)?.[0];
            const recipientPhone = activeSdPrompt.contactPhone || (phoneInReply ? normalizeMobile(phoneInReply) : '');

            if (!recipientPhone) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📞 *${activeSdPrompt.contactName}*-এর কোনো WhatsApp নম্বর সেভ করা নেই। দয়া করে তার নম্বরসহ লিখুন:\n_"${activeSdPrompt.contactName} 017XXXXXXXX কে কাল ${activeSdPrompt.occasion === 'anniversary' ? 'বিবাহবার্ষিকীর' : 'জন্মদিনের'} উইশ পাঠাও"_`
              );
              return;
            }

            // Detect if user specified a custom time (otherwise default to 00:00 midnight on event day)
            const hasExplicitTime = /(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(?:টা|টায়|টায়|ta|tay|am|pm)|(?:সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|sokal|dupur|bikal|sondha|rat)\s*(?:\d{1,2}|[০-৯]{1,2})/i.test(cleanText);
            const wishTime24 = hasExplicitTime ? parseBengaliTime(cleanText) : '00:00';
            const scheduledAt = new Date(`${activeSdPrompt.eventDateStr}T${wishTime24}:00+06:00`);

            const occasion = activeSdPrompt.occasion;
            const occasionTitle = getOccasionTitle(occasion);
            const wishMessage =
              occasion === 'birthday'
                ? `শুভ জন্মদিন ${activeSdPrompt.contactName}! আপনার জীবনের প্রতিটি দিন অনেক আনন্দ, সুস্বাস্থ্য এবং সাফল্যে ভরে উঠুক। 🎂✨`
                : occasion === 'anniversary'
                ? `শুভ বিবাহবার্ষিকী ${activeSdPrompt.contactName}! আপনাদের দুজনের পথচলা আজীবন অটুট ও আনন্দময় থাকুক। 💍❤️`
                : `অনেক অনেক আন্তরিক শুভেচ্ছা ও শুভকামনা, ${activeSdPrompt.contactName}! আপনার জীবন সুন্দর ও সাফল্যমণ্ডিত হোক। 🎉`;

            const smartCardId = Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
            const imageUrl = getOccasionImageUrl(occasion);

            await Wish.create({
              userId: user._id,
              contactId: activeSdPrompt.contactId || undefined,
              recipientName: activeSdPrompt.contactName,
              recipientContact: recipientPhone,
              occasion,
              message: wishMessage,
              isSmartCard: true,
              smartCardId,
              cardData: {
                image: imageUrl,
                title: occasionTitle,
                senderName: user.name || 'আপনার শুভাকাঙ্ক্ষী',
                animation: 'envelope'
              },
              scheduledAt,
              deliveryMethod: ['WhatsApp'],
              status: 'Scheduled'
            });

            const formattedWishTime = formatTime12Hour(wishTime24);
            const dateBn = scheduledAt.toLocaleDateString('bn-BD', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: 'Asia/Dhaka'
            });

            await sendMetaWhatsAppMessage(
              fromNumber,
              `🎉 *দারুণ!* *${activeSdPrompt.contactName}*-এর জন্য *${occasionTitle}* অ্যানিমেটেড উইশ কার্ড সফলভাবে সেট করা হয়েছে!\n\n📞 *প্রাপক:* ${activeSdPrompt.contactName} (${recipientPhone})\n📅 *তারিখ:* ${dateBn}\n⏰ *সময়:* ${formattedWishTime}\n\nনির্ধারিত সময়ে স্মৃতি স্বয়ংক্রিয়ভাবে সুন্দর উইশ কার্ডটি পাঠিয়ে দেবে! ✨`
            );
            return;
          }

          // Unrelated message: clear prompt so normal command processing proceeds uninterrupted
          userSpecialDateWishPromptState.delete(user._id.toString());
        }

        // --- STEP 2.5: Handle Conversational Yes / No / Reschedule for Active Reminders ---
        let activeState = userReminderState.get(user._id.toString());

        // If not in memory state, check if there is a recently alerted/snoozed reminder in DB
        if (!activeState || activeState.expiresAt < Date.now()) {
          const recentSnoozed = await Reminder.findOne({
            userId: user._id,
            status: 'Snoozed'
          }).sort({ updatedAt: -1 });

          if (recentSnoozed) {
            activeState = {
              reminderId: recentSnoozed._id.toString(),
              title: recentSnoozed.title,
              waitingForTime: false,
              expiresAt: Date.now() + 2 * 60 * 60 * 1000
            };
            userReminderState.set(user._id.toString(), activeState);
          }
        }

        const isWakeupAckIntent = /(?:জেগে\s*গেছি|জেগেছি|উঠেছি|উঠে\s*গেছি|উঠেগেছি|উঠে\s*পড়েছি|উঠে\s*পরছি|উঠে\s*পড়লাম|\b(?:jegechi|jege\s*gechi|uthechi|uthe\s*gechi|uthe\s*gesi|uthegechi|uthesi|uthsi|uthlam|awake|woke\s*up|wake\s*up)\b)/i.test(cleanText);
        const isYesIntent = /^(?:হ্যাঁ|হ্যা|হাঁ|হুম|জি|করেছি|করছি|হয়ে\s*গেছে|হয়েগেছে|সম্পন্ন|yes|done|completed|yep|yeah|koresi|hoise|join\s*koresi)\b/i.test(cleanText);
        const hasNewAlarmOrReminderAction = /(?:তুল(?:ে|ো|বা|বি|ুন)|ডেক(?:ে|ো)|ডাক(?:বে|বা|বি)|সেট|রাখো|কর(?:ো|বে)|(?:দিও|দাও|দিন)(?!\s*$)|মনে\s*করি|tule|tul(?:o|ba|bi)|deke|dak(?:be|ba|bi)|dio|diow|daw|dao|set|remind|wake\s*me|ghum|ঘুম)/i.test(cleanText);
        const isSnoozeIntent = !hasNewAlarmOrReminderAction && /^(?:স্নুজ|snooze|৫\s*মিনিট(?:\s*(?:স্নুজ|পরে))?|5\s*(?:mnt|min(?:ute)?s?)(?:\s*(?:snooze|por|later))?|পরে\s*ডাকো|pore\s*dako)(?:[\s।!.]*)$/i.test(cleanText);
        const isNoIntent = /^(?:না|নো|না\s*করিনি|না\s*করি\s*নাই|করি\s*নাই|করিনি|no|nope|reschedule|kori\s*ni|hoy\s*ni|join\s*kori\s*ni)\b/i.test(cleanText);

        if (isWakeupAckIntent) {
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);
          if (activeState) {
            cancelAlarmRinger(activeState.reminderId);
          }

          const now = new Date();
          const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
          const dhakaH = parseInt(now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', hour12: false }), 10);
          const salutation = user.honorific ? ` ${user.honorific}` : '';

          if (activeState) {
            const activeRem = await Reminder.findById(activeState.reminderId);
            if (activeRem && activeRem.repeat && activeRem.repeat !== 'Once') {
              await Reminder.findByIdAndUpdate(activeState.reminderId, { status: 'Pending' });
            } else {
              await Reminder.findByIdAndUpdate(activeState.reminderId, { status: 'Completed' });
            }
            userReminderState.delete(user._id.toString());
          }

          const isSehriContext = (dhakaH >= 2 && dhakaH < 6) || (activeState && /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i.test(activeState.title));

          if (isSehriContext) {
            await Reminder.updateMany(
              {
                userId: user._id,
                title: { $regex: /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i },
                lastDispatchedDate: { $ne: dhakaDateStr }
              },
              { $set: { lastDispatchedDate: dhakaDateStr } }
            );

            await User.findByIdAndUpdate(user._id, {
              'ramadanAlerts.lastSehriAlertDate': dhakaDateStr
            });

            await sendMetaWhatsAppMessage(
              fromNumber,
              `🤲 মাশাআল্লাহ${salutation}! সেহরির খাবার খেয়ে রোজা রাখার নিয়ত করে নিন। আল্লাহ আপনার রোজা কবুল করুন। আজকের মতো সেহরির অ্যালার্ম সমাপ্ত করা হলো। 🌙`
            );
            return;
          } else {
            await Reminder.updateMany(
              {
                userId: user._id,
                category: { $in: ['wakeup', 'alarm'] },
                lastDispatchedDate: { $ne: dhakaDateStr }
              },
              { $set: { lastDispatchedDate: dhakaDateStr } }
            );

            let ackMsg = `☀️ শুভ সকাল${salutation}! আপনার ঘুম ভাঙার সংকেত নিশ্চিত করা হলো। দিনটি সফল ও সুন্দর হোক!`;
            if (dhakaH >= 12 && dhakaH < 16) {
              ackMsg = `☕ আপনার দুপুরের বিশ্রামের সংকেত নিশ্চিত করা হলো${salutation}! বাকি দিনটি সুন্দর ও কর্মচঞ্চল কাটুক!`;
            } else if (dhakaH >= 16 && dhakaH < 19) {
              ackMsg = `🌅 শুভ বিকাল${salutation}! আপনার বিশ্রামের সংকেত নিশ্চিত করা হলো। আনন্দময় সন্ধ্যা কাটুক!`;
            } else if (dhakaH >= 19 || dhakaH < 2) {
              ackMsg = `🌙 আপনার ঘুম ভাঙার সংকেত নিশ্চিত করা হলো${salutation}! আপনার রাতের সময় শুভ হোক!`;
            }
            await sendMetaWhatsAppMessage(fromNumber, ackMsg);
            return;
          }
        }

        if (activeState && isYesIntent) {
          cancelAlarmRinger(activeState.reminderId);
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);
          const activeRem = await Reminder.findById(activeState.reminderId);
          if (activeRem && activeRem.repeat && activeRem.repeat !== 'Once') {
            await Reminder.findByIdAndUpdate(activeState.reminderId, { status: 'Pending' });
          } else {
            await Reminder.findByIdAndUpdate(activeState.reminderId, { status: 'Completed' });
          }
          userReminderState.delete(user._id.toString());
          const isSehri = /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i.test(activeState.title);
          if (isSehri) {
            const now = new Date();
            const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
            await Reminder.updateMany(
              {
                userId: user._id,
                title: { $regex: /সেহরি|সাহরি|রোজা|রমজান|sehri|sahari|ramadan/i },
                lastDispatchedDate: { $ne: dhakaDateStr }
              },
              { $set: { lastDispatchedDate: dhakaDateStr } }
            );
            await User.findByIdAndUpdate(user._id, {
              'ramadanAlerts.lastSehriAlertDate': dhakaDateStr
            });
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🤲 মাশাআল্লাহ! সেহরির খাবার খেয়ে রোজা রাখার নিয়ত করে নিন। আল্লাহ আপনার রোজা কবুল করুন। আজকের মতো সেহরির অ্যালার্ম সমাপ্ত করা হলো। 🌙`
            );
          } else {
            await sendMetaWhatsAppMessage(
              fromNumber,
              `🎉 চমৎকার! "${activeState.title}" সফলভাবে সম্পন্ন হিসেবে মার্ক করা হলো!`
            );
          }
          return;
        }

        if (activeState && isSnoozeIntent) {
          cancelAlarmRinger(activeState.reminderId);
          const now = new Date();
          const dhakaNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
          dhakaNow.setMinutes(dhakaNow.getMinutes() + 5);
          const newHours = dhakaNow.getHours().toString().padStart(2, '0');
          const newMins = dhakaNow.getMinutes().toString().padStart(2, '0');
          const newTime = `${newHours}:${newMins}`;

          await Reminder.findByIdAndUpdate(activeState.reminderId, {
            date: dhakaNow,
            time: newTime,
            status: 'Pending',
            $unset: { lastDispatchedDate: 1 }
          });
          userReminderState.delete(user._id.toString());

          await sendMetaWhatsAppMessage(
            fromNumber,
            `💤 অ্যালার্মটি ৫ মিনিটের জন্য স্নুজ করা হলো (পরবর্তী অ্যালার্ম: ${formatTime12Hour(newTime)})। ঠিক ৫ মিনিট পর আপনাকে আবার ডাকা হবে!`
          );
          return;
        }

        // --- Handle Pre-Reminder textual replies ("আমি প্রস্তুত" / "১০ মিনিট পেছাও") ---
        const isPreReadyIntent = /^(?:আমি\s*প্রস্তুত|প্রস্তুত|রেডি|ready|আমি\s*রেডি|all\s*ready|prepared|prep\s*done)\b/i.test(cleanText.trim());
        const isPreDelayIntent = /(?:১০\s*মিনিট\s*পেছাও|১০\s*মিনিট\s*পিছাও|১০\s*মি\s*পেছাও|10\s*min\s*delay|delay\s*10|10\s*mnt\s*pore|১০\s*মিনিট\s*পরে|10\s*মিনিট\s*পেছাও)/i.test(cleanText.trim());

        if (isPreReadyIntent || isPreDelayIntent) {
          const nowPre = new Date();
          const dhakaDateStr = nowPre.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
          const dhakaTimeStr = nowPre.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false, hour: '2-digit', minute: '2-digit' });
          const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
          const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

          const upcomingPreReminder = await Reminder.findOne({
            userId: user._id,
            status: 'Pending',
            isPreReminderSent: true,
            date: { $lte: todayEnd, $gte: todayStart },
            time: { $gt: dhakaTimeStr }
          }).sort({ time: 1 });

          if (upcomingPreReminder) {
            const salutation = user.honorific ? ` ${user.honorific}` : '';
            if (isPreReadyIntent) {
              const displayTime = formatTime12Hour(upcomingPreReminder.time);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🌟 দারুণ${salutation}! আপনার "${upcomingPreReminder.title}" মিটিংয়ের প্রস্তুতি সম্পূর্ণ জেনে খুব ভালো লাগলো।\nঠিক ${displayTime}-এ চূড়ান্ত রিমাইন্ডার পৌঁছে যাবে। শুভকামনা! 🎯`
              );
              return;
            } else if (isPreDelayIntent && upcomingPreReminder.time) {
              const [h, m] = upcomingPreReminder.time.split(':').map(Number);
              if (!isNaN(h) && !isNaN(m)) {
                const totalM = h * 60 + m + 10;
                const newH = Math.floor((totalM % 1440) / 60);
                const newM = totalM % 60;
                const newTimeStr = `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`;
                await Reminder.findByIdAndUpdate(upcomingPreReminder._id, { time: newTimeStr });
                const newDisplay = formatTime12Hour(newTimeStr);
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `⏱️ ঠিক আছে${salutation}! মিটিংয়ের রিমাইন্ডারটি ১০ মিনিট পিছিয়ে *${newDisplay}*-এ পুনঃনির্ধারণ করা হলো। নির্দিষ্ট সময়ে আপনাকে চূড়ান্ত অ্যালার্ট দেওয়া হবে! 👍`
                );
                return;
              }
            }
          }
        }

        // Check if user has an active reminder waiting for time OR if user is correcting a recently rescheduled/alerted reminder
        const recentRescheduled = lastRescheduledReminder.get(user._id.toString());
        const isRecentCorrection = !!(
          recentRescheduled &&
          Date.now() - recentRescheduled.updatedAt < 15 * 60 * 1000 &&
          /^(?:না|নো|আরে\s*না|এটা\s*না|ওটা\s*না|ভুল\s*হয়েছে|ভুল|সংশোধন|change|na|no|are\s*eta\s*na|eta\s*na|oita\s*na|vul|bhul|mistake)\b/i.test(cleanText)
        );

        const targetState = activeState || (isRecentCorrection ? {
          reminderId: recentRescheduled!.reminderId,
          title: recentRescheduled!.title,
          waitingForTime: true,
          expiresAt: Date.now() + 15 * 60 * 1000
        } : null);

        if (targetState && (isNoIntent || isRecentCorrection || targetState.waitingForTime)) {
          const relDuration = matchRelativeDuration(cleanText);
          const hasTimeMatch = cleanText.match(/(?:(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(?:টা|টায়|টায়|am|pm|AM|PM)?)/i);

          if (relDuration !== null || (hasTimeMatch && hasTimeMatch[1])) {
            const parsedTime = parseBengaliTime(cleanText);
            const targetDate = parseRelativeDate(cleanText, parsedTime);

            await Reminder.findByIdAndUpdate(targetState.reminderId, {
              time: parsedTime,
              date: targetDate,
              status: 'Pending'
            });

            // Clean up any accidental dummy reminder (like "নির্ধারিত কাজ") created within the last 5 minutes
            await Reminder.deleteMany({
              userId: user._id,
              title: /নির্ধারিত কাজ/i,
              createdAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) }
            });

            // Remember for 15 minutes so immediate corrections ("না এটা না...") continue to target this reminder
            lastRescheduledReminder.set(user._id.toString(), {
              reminderId: targetState.reminderId,
              title: targetState.title,
              updatedAt: Date.now()
            });

            userReminderState.delete(user._id.toString());

            const isEng = isPureEnglishText(cleanText);
            if (isEng) {
              const dStrEng = targetDate.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ All set! Your reminder "${targetState.title}" has been rescheduled:\n⏰ New Time: ${formatTime12Hour(parsedTime)} (${dStrEng})`
              );
            } else {
              const dStr = targetDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' });
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ ঠিক আছে! "${targetState.title}" রিমাইন্ডারটি পুনঃনির্ধারণ করা হলো:\n⏰ নতুন সময়: ${formatTime12Hour(parsedTime)} (${dStr})`
              );
            }
            return;
          }

          // If no time is provided yet, prompt for time
          targetState.waitingForTime = true;
          userReminderState.set(user._id.toString(), targetState);
          const isEng = isPureEnglishText(cleanText);
          await sendMetaWhatsAppMessage(
            fromNumber,
            isEng
              ? `⏰ No problem! When would you like to reschedule this reminder? (e.g., "in 1 hour", "today at 5 PM", or "tomorrow at 10 AM")`
              : `⏰ কোনো সমস্যা নেই! আপনি কখন বা কোন সময়ে রিমাইন্ডারটি পুনঃনির্ধারণ করতে চান বলুন (যেমন: "১ ঘণ্টা পর", "আজ বিকাল ৫টায়" বা "কাল সকাল ১০টায়")।`
          );
          return;
        }

        // Check if user was asked for a date/day for a pending reminder
        if (userPendingReminderState.has(user._id.toString())) {
          const pending = userPendingReminderState.get(user._id.toString())!;
          if (Date.now() > pending.expiresAt) {
            userPendingReminderState.delete(user._id.toString());
          } else if (cleanText && !cleanText.startsWith('/')) {
            let reminderTime = pending.time;
            const hasNewTime = cleanText.match(/(?:(\d{1,2}|[০-৯]{1,2})(?::(\d{2}|[০-৯]{2}))?\s*(?:টা|টায়|টায়|am|pm|AM|PM)?)/i);
            if (hasNewTime && hasNewTime[1]) {
              reminderTime = parseBengaliTime(cleanText);
            }

            const targetDate = parseRelativeDate(cleanText, reminderTime);

            await Reminder.create({
              userId: user._id,
              title: pending.title,
              description: pending.customMessage,
              date: targetDate,
              time: reminderTime,
              priority: 'Medium',
              category: pending.category || 'General',
              repeat: 'Once',
              status: 'Pending',
              isAlarm: false
            });

            userPendingReminderState.delete(user._id.toString());

            const formattedTime = formatTime12Hour(reminderTime);
            const isEng = isPureEnglishText(cleanText);
            const dateStrBn = targetDate.toLocaleDateString('bn-BD', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
              timeZone: 'Asia/Dhaka'
            });
            const dateStrEn = targetDate.toLocaleDateString('en-US', {
              weekday: 'long',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Dhaka'
            });

            const confirmMsg = isEng
              ? `⏰ Your reminder *"${pending.title}"* has been successfully set!\n📅 *Date:* ${dateStrEn}\n⏰ *Time:* ${formattedTime}`
              : `⏰ আপনার রিমাইন্ডার *"${pending.title}"* সফলভাবে সেট করা হয়েছে!\n📅 *তারিখ:* ${dateStrBn}\n⏰ *সময়:* ${formattedTime}`;

            await sendMetaWhatsAppMessage(fromNumber, confirmMsg);
            return;
          }
        }

        // Check if user is responding to a pending medicine prescription course question ("কবে থেকে ওষুধ শুরু করবেন?")
        if (userPendingMedicineState.has(user._id.toString())) {
          const pendingMed = userPendingMedicineState.get(user._id.toString())!;
          if (Date.now() > pendingMed.expiresAt) {
            userPendingMedicineState.delete(user._id.toString());
          } else if (cleanText && !cleanText.startsWith('/')) {
            const isCancel = /^(?:না|নো|থাক|বাতিল|cancel|দরকার\s*নাই|লাগবে\s*না)\b/i.test(cleanText.trim());
            if (isCancel) {
              userPendingMedicineState.delete(user._id.toString());
              await sendMetaWhatsAppMessage(fromNumber, 'ওষুধের রিমাইন্ডার সেট করার অনুরোধ বাতিল করা হয়েছে।');
              return;
            }

            // Determine start date from user's response
            const now = new Date();
            const dhakaStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
            const [curYear, curMonth, curDay] = dhakaStr.split('-').map(Number);
            const todayDhaka = new Date(Date.UTC(curYear, curMonth - 1, curDay, 0, 0, 0));

            let startDate = todayDhaka;
            const lowerResp = cleanText.toLowerCase();

            if (/\b(?:কাল|কালকে|আগামীকাল|kal|kalke|agamikal|tomorrow)\b/i.test(lowerResp)) {
              const tomorrow = new Date(todayDhaka);
              tomorrow.setDate(tomorrow.getDate() + 1);
              startDate = tomorrow;
            } else if (/\b(?:পরশু|পরশুদিন|porshu)\b/i.test(lowerResp)) {
              const porshu = new Date(todayDhaka);
              porshu.setDate(porshu.getDate() + 2);
              startDate = porshu;
            } else {
              const dateMatch = lowerResp.match(/(\d{1,2}|[০-৯]{1,2})\s*(?:তারিখ|তারিখে|tarik|tarikh)?/i);
              if (dateMatch) {
                const bnDigits: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
                const dNum = parseInt(dateMatch[1].replace(/[০-৯]/g, m => bnDigits[m] || m), 10);
                if (dNum >= 1 && dNum <= 31) {
                  let tMonth = curMonth - 1;
                  let tYear = curYear;
                  if (dNum < curDay) {
                    tMonth += 1;
                    if (tMonth > 11) { tMonth = 0; tYear += 1; }
                  }
                  startDate = new Date(Date.UTC(tYear, tMonth, dNum, 0, 0, 0));
                }
              }
            }

            const result = await createMedicineRemindersFromPending(user._id, pendingMed.medicines, startDate);
            userPendingMedicineState.delete(user._id.toString());

            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const confirmMsg = `✅ আলহামদুলিল্লাহ${salutation}! আপনার ওষুধের রিমাইন্ডার সফলভাবে সেট করা হয়েছে!\n\n📅 *কোর্স শুরুর তারিখ:* ${result.startDateBn}\n\n${result.routineSummary}\n\nসুস্থ থাকতে নিয়ম মেনে সময়মতো ওষুধ খেয়ে নিন! স্মৃতি লাইফ আপনাকে প্রতিটি সময়ে স্মরণ করিয়ে দেবে। 🌸🩺`;

            await sendMetaWhatsAppMessage(fromNumber, confirmMsg);
            return;
          }
        }

        // --- STEP 2.8: Handle User Honorific/Salutation (Explicit Change or Initial Onboarding) ---
        const selectedTitle = (allowRoute('honorific') || !user.honorific)
          ? extractHonorificChoice(cleanText, !!user.honorific)
          : null;
        if (selectedTitle) {
          user.honorific = selectedTitle;
          await user.save();
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🎉 অনেক ধন্যবাদ ${selectedTitle}! এখন থেকে আমি আপনাকে সবসময় "${selectedTitle}" বলেই সম্বোধন করব। 🤝\n\nবলুন ${selectedTitle}, আজকে আপনাকে কীভাবে সাহায্য করতে পারি? যেমন:\n• রিমাইন্ডার বা অ্যালার্ম সেট করতে (লিখে বা ভয়েস পাঠিয়ে)\n• জন্মদিনের শুভেচ্ছা বা উইশ কার্ড পাঠাতে\n• কেনাকাটার তালিকা বা নোট সেভ করতে`
          );
          return;
        }

        // If user has not chosen an honorific yet, check if they sent a direct command or just a greeting
        if (!user.honorific && !buttonId) {
          const isExplicitCommand = looksPeriodRelated(cleanText) || looksPregnancyRelated(cleanText) || !!detectDocumentExportIntent(cleanText) || !!detectFeatureGuide(cleanText) || /ঘুম|ghum|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|উঠি|uthi|utha|uthe|uthai|তুলে|tule|তুলে দাও|তুলে দিও|ডেকে|deke|ডাকা|dake|ডাকবা|dakba|ডেকে দিও|ডেকে দাও|mnt|min|minute|মিনিট|ঘণ্টা|ghonta|ghanta|মনে|mone|রিমাইন্ডার|reminder|নোট|note|লিস্ট|list|বাজার|মিটিং|meeting|ওষুধ|medicine|উইশ|wish|কার্ড|card|রমজান|romjan|ramadan|সেহরি|সাহরি|sehri|sahari|ইফতার|iftar|পিরিয়ড|period|priod|মাসিক|প্রেগন্যান্সি|pregnancy|গর্ভবতী|কিক|kick|খরচ|khoroch|ধার|dhar/i.test(cleanText);

          if (!isExplicitCommand) {
            const onboardingPrompt = `আসসালামু আলাইকুম! স্মৃতি লাইফে (Smriti Life) আপনাকে স্বাগতম। 🌸\n\nআমি আপনার সার্বক্ষণিক এআই পার্সোনাল অ্যাসিস্ট্যান্ট। আমি আপনাকে কীভাবে সম্বোধন করব? অনুগ্রহ করে নিচের যেকোনো একটি সিলেক্ট করুন বা লিখে জানান:`;
            const buttons = [
              { id: 'honorific_chief', title: 'চিফ (Chief) 🎖️' },
              { id: 'honorific_sir', title: 'স্যার (Sir) 👔' },
              { id: 'honorific_bhai', title: 'ভাই (Bhai) 🤝' }
            ];
            const buttonsSent = await sendMetaWhatsAppButtons(
              fromNumber,
              onboardingPrompt,
              buttons,
              'অথবা বস / আপু লিখে জানান'
            );
            if (!buttonsSent) {
              const fallbackText = `${onboardingPrompt}\n\n• চিফ (Chief)\n• স্যার (Sir)\n• ভাই (Bhai)\n• বস (Boss)\n• আপু (Apu)\n\n👉 যেকোনো একটি লিখে রিপ্লাই দিন।`;
              await sendMetaWhatsAppMessage(fromNumber, fallbackText);
            }
            return;
          } else {
            user.honorific = 'ভাই';
            await user.save();
          }
        }

        // --- STEP 2.8: Ramadan & Islamic Fast-Path (Gated by Gemini Router) ---
        if (allowRoute('ramadan')) {
        // 1. District Setup / Update
        const districtMatch = cleanText.match(/(?:আমার\s*জেলা|জেলা|district|location|লোকেশন|আমি\s*আছি|ami\s*achi|বাসা)\s*[:=]?\s*([a-zA-Z\u0980-\u09FF\s]+)/i);
        if (districtMatch && districtMatch[1] && districtMatch[1].trim().length >= 3 && !/কখন|সময়|time|কবে|আজ|কাল/i.test(districtMatch[1])) {
          const matchedD = matchDistrict(districtMatch[1].trim());
          user.district = matchedD.nameEn;
          await user.save();

          const times = getRamadanTimes(matchedD.nameEn);
          await sendMetaWhatsAppMessage(
            fromNumber,
            `📍 আলহামদুলিল্লাহ! আপনার জেলা *${matchedD.nameBn}* সফলভাবে সেট করা হলো। 🌙\n\nআজকের সময়সূচি:\n⏰ সেহরি শেষ সময়: *${times.sehriFormatted}*\n🍽️ ইফতারের সময়: *${times.iftarFormatted}*\n\n💡 রিমাইন্ডার পেতে লিখুন: "সেহরি ও ইফতারের রিমাইন্ডার দাও" বা "আজকের নামাজের রিমাইন্ডার দাও" 🤲`
          );
          return;
        }

        // --- 1.2. Cancellation of Islamic / Ramadan / Prayer reminders (Bengali & Banglish) ---
        const bnCancelRegex = /(?:বন্ধ|বাতিল|ডিলিট|মুছে|ফেলে|বাদ|কেটে|অফ|স্টপ|ক্যানসেল|লাগবে\s*না|দরকার\s*(?:নাই|নেই)|চাই\s*না|(?:আর\s*)?দিও\s*না|(?:আর\s*)?দিবা\s*না|(?:আর\s*)?দিবেন\s*না|পাঠিও\s*না|থামো)/;
        const enCancelRegex = /\b(?:bondo|bondho|bontho|bondhu|bond|bnd|bndh|off|turn\s*off|stop|stopp|stope|cancel|cancle|kancel|kancle|delete|dlt|del|remove|muche|mucho|muce|bad|batil|kete|lagbe\s*na|lagbena|lagbo\s*na|lagbona|dorkar\s*(?:nai|nei)|drkr\s*(?:nai|nei)|chai\s*na|chaina|cai\s*na|caina|(?:ar\s*)?dio\s*na|(?:ar\s*)?diona|(?:ar\s*)?diba\s*na|(?:ar\s*)?diben\s*na|pathio\s*na)\b/i;

        const hasCancelIntent = bnCancelRegex.test(cleanText) || enCancelRegex.test(cleanText);

        const prayerPattern = /(?:নামাজ|ওয়াক্ত|ওয়াক্ত|সালাত|ফজর|জোহর|যোহর|আসর|মাগরিব|এশা|\b(?:namaj|namaz|prayer|salat|waqt|oakt|owakt|fajr|fojor|fazr|dhuhr|zuhr|zohar|johor|asr|asor|maghrib|magrib|isha)\b)/i;
        const sehriPattern = /(?:সেহরি|সাহরি|সেহেরি|সাহেরি|\b(?:sehri|sahari|seheri|saheri)\b)/i;
        const iftarPattern = /(?:ইফতার|\b(?:iftar|iftaar)\b)/i;
        const islamicAllPattern = /(?:রমজান|রোজা|ইসলামিক|\b(?:romjan|ramadan|roja|islamic)\b)/i;

        const isIslamicTopic = prayerPattern.test(cleanText) || sehriPattern.test(cleanText) || iftarPattern.test(cleanText) || islamicAllPattern.test(cleanText);

        // A. General "All Reminders" Cancellation (e.g. "সব রিমাইন্ডার বন্ধ করো", "all reminder off koro", "shob reminder cancel")
        const isAllGeneralCancel = hasCancelIntent &&
          (/(?:সব|সকল|সকলগুলো|সবগুলো|\b(?:shob|sob|all)\b)\s*(?:রিমাইন্ডার|reminder|alarm|অ্যালার্ম)/i.test(cleanText) ||
           /(?:রিমাইন্ডার|reminder|alarm|অ্যালার্ম)\s*.*(?:সব|সকল|\b(?:shob|sob|all)\b)/i.test(cleanText)) &&
          !isIslamicTopic;

        if (isAllGeneralCancel) {
          await Reminder.updateMany(
            { userId: user._id, status: { $in: ['Pending', 'Snoozed'] } },
            { $set: { status: 'Cancelled' } }
          );
          if (user.ramadanAlerts) {
            user.ramadanAlerts.enabled = false;
            user.ramadanAlerts.sehriAlert = false;
            user.ramadanAlerts.iftarAlert = false;
            await user.save();
          }
          cancelAlarmRinger(user._id.toString());
          cancelAlarmRinger(fromNumber);

          const salutation = user.honorific ? ` ${user.honorific}` : '';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `✅ আসসালামু আলাইকুম${salutation}! আপনার সকল সক্রিয় রিমাইন্ডার সফলভাবে বন্ধ (Stop) করা হয়েছে।`
          );
          return;
        }

        // B. Islamic / Prayer / Sehri / Iftar Cancellation
        if (hasCancelIntent && isIslamicTopic) {
          const isCancelPrayer = prayerPattern.test(cleanText);
          const isCancelSehri = sehriPattern.test(cleanText);
          const isCancelIftar = iftarPattern.test(cleanText);
          const isCancelAllIslamic = (!isCancelPrayer && !isCancelSehri && !isCancelIftar) || /(?:সব|সকল|\b(?:shob|sob|all)\b)/i.test(cleanText);

          const queryParts: any[] = [];
          const cancelledNames: string[] = [];

          if (isCancelPrayer || isCancelAllIslamic) {
            const specificWaqt = [
              { nameBn: 'ফজর', regex: /(?:ফজর|\b(?:fajr|fojor|fazr)\b)/i },
              { nameBn: 'জোহর', regex: /(?:জোহর|যোহর|\b(?:dhuhr|zuhr|zohar|johor)\b)/i },
              { nameBn: 'আসর', regex: /(?:আসর|\b(?:asr|asor)\b)/i },
              { nameBn: 'মাগরিব', regex: /(?:মাগরিব|\b(?:maghrib|magrib)\b)/i },
              { nameBn: 'এশা', regex: /(?:এশা|এশার|\b(?:isha|eshar)\b)/i },
            ].filter(w => w.regex.test(cleanText));

            if (specificWaqt.length > 0 && !isCancelAllIslamic && !/(?:সব|সকল|৫\s*ওয়াক্ত|পাঁচ|\b(?:shob|sob|all)\b)/i.test(cleanText)) {
              for (const w of specificWaqt) {
                queryParts.push({ title: { $regex: new RegExp(w.nameBn, 'i') } });
                cancelledNames.push(`${w.nameBn} নামাজের`);
              }
            } else {
              queryParts.push({ category: 'prayer' });
              queryParts.push({ title: { $regex: /নামাজ|namaj|namaz|ওয়াক্ত|ওয়াক্ত|prayer|সালাত|salat|ফজর|fajr|জোহর|যোহর|dhuhr|zuhr|আসর|asr|মাগরিব|maghrib|এশা|isha/i } });
              cancelledNames.push('নামাজের');
            }
          }

          if (isCancelSehri || isCancelAllIslamic) {
            queryParts.push({ category: 'wakeup', title: { $regex: /সেহরি|সাহরি|sehri|sahari/i } });
            queryParts.push({ title: { $regex: /সেহরি|সাহরি|sehri|sahari/i } });
            cancelledNames.push('সেহরির');
          }

          if (isCancelIftar || isCancelAllIslamic) {
            queryParts.push({ category: 'event', title: { $regex: /ইফতার|iftar/i } });
            queryParts.push({ title: { $regex: /ইফতার|iftar/i } });
            cancelledNames.push('ইফতারের');
          }

          if (queryParts.length > 0) {
            await Reminder.updateMany(
              {
                userId: user._id,
                status: { $in: ['Pending', 'Snoozed'] },
                $or: queryParts
              },
              { $set: { status: 'Cancelled' } }
            );
          }

          if (isCancelSehri || isCancelAllIslamic) {
            if (user.ramadanAlerts) {
              user.ramadanAlerts.sehriAlert = false;
            }
            cancelAlarmRinger(user._id.toString());
            cancelAlarmRinger(fromNumber);
          }
          if (isCancelIftar || isCancelAllIslamic) {
            if (user.ramadanAlerts) {
              user.ramadanAlerts.iftarAlert = false;
            }
          }
          if (isCancelAllIslamic && user.ramadanAlerts) {
            user.ramadanAlerts.enabled = false;
          }
          await user.save();

          const salutation = user.honorific ? ` ${user.honorific}` : '';
          const itemText = cancelledNames.length > 0 ? cancelledNames.join(', ') : 'ইসলামিক';
          await sendMetaWhatsAppMessage(
            fromNumber,
            `✅ আসসালামু আলাইকুম${salutation}! আপনার ${itemText} রিমাইন্ডার সফলভাবে বন্ধ (Stop) করা হয়েছে। এখন থেকে আর এ বিষয়ে কোনো অ্যালার্ট পাঠানো হবে না।\n\n💡 পুনরায় চালু করতে চাইলে যেকোনো সময় বলুন: "নামাজের রিমাইন্ডার দাও" বা "সেহরি অ্যালার্ম সেট করো"।`
          );
          return;
        }

        // --- 1.3. Setting Islamic Reminders (Sehri, Iftar, 5-Waqt Namaz / Specific Prayer) ---
        const hasReminderIntent = /(?:রিমাইন্ডার|reminder|মনে\s*করিয়ে|ডাকবে|ডাকবা|ডাকবি|তুলে\s*দিও|তুলে\s*দেও|তুলে\s*দাও|ডেকে\s*দিও|ডেকে\s*দাও|অ্যালার্ম|alarm|alert|দেও|দাও|দিন|উঠা|উঠিয়ে|\b(?:dio|diow|diyo|daw|dao|wake|tule|deke|dakbe|dakba|dakbi|utha|uthai|utho|ghum|call|set)\b|কল)/i.test(cleanText);
        const mentionsSehri = sehriPattern.test(cleanText);
        const mentionsIftar = iftarPattern.test(cleanText);
        const mentionsPrayer = prayerPattern.test(cleanText);

        if (!hasCancelIntent && hasReminderIntent && (mentionsSehri || mentionsIftar || mentionsPrayer)) {
          const userDist = user.district || 'Dhaka';

          // Duration detection: e.g. "aj", "আজকে", "1 din", "7 din", "১০ দিন", "3 days", "১ সপ্তাহ", "10 din", "১০ দিনের জন্য"
          let durationDays: number | null = null;
          const isTodayOnly = /(?:^|[\s,!?\-।])(?:আজ(?:কে|কের)?(?:\s*জন্য)?|aj(?:ke|ker)?(?:\s*jonno)?|1\s*দিন|১\s*দিন|1\s*din|1\s*day|only\s*today)(?:$|[\s,!?\-।])/i.test(cleanText);
          const isTomorrow = /(?:^|[\s,!?\-।])(?:কাল(?:কে|কের)?(?:\s*জন্য)?|আগামীকাল|tomorrow|agamikal|kal(?:ke|ker)?(?:\s*jonno)?)(?:$|[\s,!?\-।])/i.test(cleanText);

          const multiDayMatch = cleanText.match(
            /(?:(\d+|[০-৯]+)\s*(?:দিন(?:ের)?|din(?:er)?|days?))|(?:(\d+|[০-৯]+)\s*(?:সপ্তাহ(?:ের)?|weeks?))|(?:(\d+|[০-৯]+)\s*(?:মাস(?:ের)?|months?|mash))/i
          );

          if (multiDayMatch) {
            if (multiDayMatch[1]) {
              durationDays = parseInt(bnToEnDigits(multiDayMatch[1]), 10);
            } else if (multiDayMatch[2]) {
              durationDays = parseInt(bnToEnDigits(multiDayMatch[2]), 10) * 7;
            } else if (multiDayMatch[3]) {
              durationDays = parseInt(bnToEnDigits(multiDayMatch[3]), 10) * 30;
            }
          } else if (/(?:১\s*সপ্তাহ|এক\s*সপ্তাহ|1\s*week)/i.test(cleanText)) {
            durationDays = 7;
          } else if (/(?:১\s*মাস|এক\s*মাস|1\s*month)/i.test(cleanText)) {
            durationDays = 30;
          } else if (isTodayOnly || isTomorrow) {
            durationDays = 1;
          }

          const isExplicitDaily = /(?:প্রতিদিন|প্রতি\s*দিন|daily|roj|protidin|shob\s*din|সব\s*দিন|সবসময়|সবসময়|always)/i.test(cleanText);
          const isRecurring = (durationDays !== null && durationDays > 1) || isExplicitDaily || (!durationDays && !isTodayOnly && !isTomorrow);

          // Bangladesh current time
          const nowDhaka = new Date();
          const dhakaTimeStr = nowDhaka.toLocaleTimeString('en-GB', {
            timeZone: 'Asia/Dhaka',
            hour12: false,
            hour: '2-digit',
            minute: '2-digit'
          }); // "HH:mm"
          const dhakaDateStr = nowDhaka.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"

          const baseDate = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
          const targetDateObj = new Date(baseDate);
          if (isTomorrow) {
            targetDateObj.setDate(targetDateObj.getDate() + 1);
          }
          const times = getRamadanTimes(userDist, targetDateObj);

          let endDateObj: Date | undefined = undefined;
          if (durationDays && durationDays > 1) {
            endDateObj = new Date(targetDateObj);
            endDateObj.setDate(endDateObj.getDate() + (durationDays - 1));
            endDateObj.setHours(23, 59, 59, 999);
          }

          // Helper: subtract minutes from "HH:mm"
          const subMinutes = (timeStr: string, mins: number): string => {
            const [h, m] = timeStr.split(':').map(Number);
            const total = h * 60 + m - mins;
            const normalized = ((total % 1440) + 1440) % 1440;
            return `${Math.floor(normalized / 60).toString().padStart(2, '0')}:${(normalized % 60).toString().padStart(2, '0')}`;
          };

          const createdSummary: string[] = [];

          // A. Sehri Reminder / Wake-up Alarm
          if (mentionsSehri) {
            const sehriMinsBefore = user.ramadanAlerts?.sehriMinutesBefore || 40;
            const sehriAlarmTime = subMinutes(times.sehriEnd, sehriMinsBefore);

            const sehriDate = new Date(targetDateObj);
            if (!isTomorrow && sehriAlarmTime <= dhakaTimeStr) {
              sehriDate.setDate(sehriDate.getDate() + 1);
            }

            await Reminder.deleteMany({
              userId: user._id,
              category: 'wakeup',
              title: { $regex: /সেহরি|সাহরি|sehri/i }
            });

            await Reminder.create({
              userId: user._id,
              title: `সেহরি ওয়েক-আপ অ্যালার্ম (${times.districtBn} জেলা)`,
              description: `সেহরি শেষ হতে ${sehriMinsBefore} মিনিট বাকি (${times.sehriFormatted})। রোজা রাখতে এখনই সেহরি খাবার গ্রহণ করুন। 🤲`,
              date: sehriDate,
              time: sehriAlarmTime,
              priority: 'Urgent',
              category: 'wakeup',
              repeat: isRecurring ? 'Daily' : 'Once',
              startDate: targetDateObj,
              endDate: (durationDays && durationDays > 1) ? endDateObj : undefined,
              durationDays: durationDays || undefined,
              status: 'Pending',
              isAlarm: true
            });

            createdSummary.push(`⏰ *সেহরি অ্যালার্ম:* ভোর ${formatBanglaTime(sehriAlarmTime)} (সেহরি শেষ: ${times.sehriFormatted})`);
          }

          // B. Iftar Reminder
          if (mentionsIftar) {
            const iftarDate = new Date(targetDateObj);
            if (!isTomorrow && times.iftar <= dhakaTimeStr) {
              iftarDate.setDate(iftarDate.getDate() + 1);
            }

            await Reminder.deleteMany({
              userId: user._id,
              category: 'event',
              title: { $regex: /ইফতার|iftar/i }
            });

            await Reminder.create({
              userId: user._id,
              title: `ইফতারের রিমাইন্ডার (${times.districtBn} জেলা)`,
              description: `ইফতারের সময় হয়েছে (${times.iftarFormatted})। দোয়া পড়ে সুন্নাহ অনুযায়ী রোজা সম্পন্ন করুন। 🤲`,
              date: iftarDate,
              time: times.iftar,
              priority: 'High',
              category: 'event',
              repeat: isRecurring ? 'Daily' : 'Once',
              startDate: targetDateObj,
              endDate: (durationDays && durationDays > 1) ? endDateObj : undefined,
              durationDays: durationDays || undefined,
              status: 'Pending',
              isAlarm: false
            });

            createdSummary.push(`🍽️ *ইফতারের রিমাইন্ডার:* ${times.iftarFormatted}`);
          }

          // C. Prayer Reminders (5 Waqt / Specific Prayer)
          if (mentionsPrayer) {
            const isAllPrayersExplicit = /(?:সব\s*ওয়াক্ত|সকল\s*ওয়াক্ত|৫\s*ওয়াক্ত|পাঁচ\s*ওয়াক্ত|সবগুলো\s*ওয়াক্ত|সব\s*নামাজ|shob\s*namaj|sob\s*namaj|all\s*namaz|all\s*prayer|all\s*namaj|shob\s*namaz|সব\s*নামাজের|5\s*oakt|5\s*waqt)/i.test(cleanText);

            const candidatePrayers = [
              { key: 'fajr', nameBn: 'ফজর', time: times.prayers.fajr, formatted: times.prayers.fajrFormatted, pattern: /(?:ফজর|fajr|fazr|fojor)(?:-?এর|-?er|-?ar|র|ের)?(?:\b|[\s,!?\-।]|$)/i },
              { key: 'dhuhr', nameBn: 'জোহর', time: times.prayers.dhuhr, formatted: times.prayers.dhuhrFormatted, pattern: /(?:জোহর|যোহর|dhuhr|zuhr|zohar|johor|জুমা|জুম্মা|juma|jummah)(?:-?এর|-?er|-?ar|র|ের)?(?:\b|[\s,!?\-।]|$)/i },
              { key: 'asr', nameBn: 'আসর', time: times.prayers.asr, formatted: times.prayers.asrFormatted, pattern: /(?:আসর|asr|asor)(?:-?এর|-?er|-?ar|র|ের)?(?:\b|[\s,!?\-।]|$)/i },
              { key: 'maghrib', nameBn: 'মাগরিব', time: times.prayers.maghrib, formatted: times.prayers.maghribFormatted, pattern: /(?:মাগরিব|maghrib|magrib)(?:-?এর|-?er|-?ar|র|ের)?(?:\b|[\s,!?\-।]|$)/i },
              { key: 'isha', nameBn: 'এশা', time: times.prayers.isha, formatted: times.prayers.ishaFormatted, pattern: /(?:এশা|ইশা|isha|esha)(?:-?এর|-?er|-?ar|র|ের)?(?:\b|[\s,!?\-।]|$)/i },
            ];

            const matchedSpecificPrayers = candidatePrayers.filter(p => p.pattern.test(cleanText));

            const selectedPrayers = (!isAllPrayersExplicit && matchedSpecificPrayers.length > 0)
              ? matchedSpecificPrayers
              : candidatePrayers;

            // Clear existing active prayer reminders for the selected waqts so they don't duplicate
            for (const p of selectedPrayers) {
              await Reminder.deleteMany({
                userId: user._id,
                category: 'prayer',
                title: { $regex: new RegExp(`${p.nameBn}\\s*নামাজ`, 'i') }
              });
            }

            for (const p of selectedPrayers) {
              const pDate = new Date(targetDateObj);
              const isPassed = !isTomorrow && p.time <= dhakaTimeStr;
              if (isPassed) {
                pDate.setDate(pDate.getDate() + 1);
              }

              await Reminder.create({
                userId: user._id,
                title: `${p.nameBn} নামাজের রিমাইন্ডার (${times.districtBn} জেলা)`,
                description: `${p.nameBn} নামাজের ওয়াক্ত হয়েছে (${p.formatted})। ওযু করে জামাতে নামাজ আদায়ের প্রস্তুতি নিন। 🕌`,
                date: pDate,
                time: p.time,
                priority: 'High',
                category: 'prayer',
                repeat: isRecurring ? 'Daily' : 'Once',
                startDate: targetDateObj,
                endDate: (durationDays && durationDays > 1) ? endDateObj : undefined,
                durationDays: durationDays || undefined,
                status: 'Pending',
                isAlarm: false
              });

              const passedNote = (isPassed && isTodayOnly) ? ' (আজকের ওয়াক্ত পার হয়ে গেছে, কাল থেকে চালু)' : '';
              createdSummary.push(`🕌 *${p.nameBn} নামাজ:* ${p.formatted}${passedNote}`);
            }
          }

          if (createdSummary.length > 0) {
            let durationSummary = '';
            if (durationDays === 1) {
              durationSummary = isTomorrow ? 'আগামীকালের জন্য' : 'আজকের জন্য';
            } else if (durationDays && durationDays > 1 && endDateObj) {
              const endFormatted = endDateObj.toLocaleDateString('bn-BD', {
                day: 'numeric',
                month: 'long',
                timeZone: 'Asia/Dhaka'
              });
              durationSummary = `পরবর্তী ${convertEnglishDigitsToBengali(durationDays)} দিনের জন্য (মেয়াদ শেষ: ${endFormatted})`;
            } else {
              durationSummary = 'প্রতিদিন চলমান (যতদিন না বন্ধ করবেন)';
            }

            const isOnlySpecificPrayer = mentionsPrayer && !mentionsSehri && !mentionsIftar;
            let prayerWaqtName = '';
            if (isOnlySpecificPrayer) {
              const candidatePrayers = [
                { nameBn: 'ফজর', pattern: /(?:ফজর|fajr|fazr|fojor)/i },
                { nameBn: 'জোহর', pattern: /(?:জোহর|যোহর|dhuhr|zuhr|zohar|johor|জুমা|জুম্মা|juma|jummah)/i },
                { nameBn: 'আসর', pattern: /(?:আসর|asr|asor)/i },
                { nameBn: 'মাগরিব', pattern: /(?:মাগরিব|maghrib|magrib)/i },
                { nameBn: 'এশা', pattern: /(?:এশা|এশার|isha|eshar)/i },
              ];
              const matched = candidatePrayers.filter(p => p.pattern.test(cleanText));
              const isAll = /(?:সব|সকল|৫|পাঁচ|shob|sob|all)/i.test(cleanText) || matched.length === 0;
              prayerWaqtName = isAll ? '৫ ওয়াক্ত নামাজের ' : `${matched.map(m => m.nameBn).join(' ও ')} নামাজের `;
            }

            const confirmMsg = `🤲 আলহামদুলিল্লাহ! আপনার ${prayerWaqtName}রিমাইন্ডার সফলভাবে সেট করা হয়েছে:\n` +
              `📍 জেলা: *${times.districtBn}*\n` +
              `⏱️ সময়সীমা: *${durationSummary}*\n\n` +
              createdSummary.map(s => `• ${s}`).join('\n') +
              `\n\nনির্ধারিত ওয়াক্ত ও সময়ে আপনাকে WhatsApp-এ স্বয়ংক্রিয়ভাবে স্মরণ করিয়ে দেওয়া হবে।` +
              `\n\n💡 রিমাইন্ডার বন্ধ করতে চাইলে লিখুন: "${prayerWaqtName ? prayerWaqtName : 'নামাজের '}রিমাইন্ডার বন্ধ করো"`;

            await sendMetaWhatsAppMessage(fromNumber, confirmMsg);
            return;
          }
        }

        // 2. Iftar Time Query
        const isIftarQuery = /(?:ইফতার|iftar)\s*(?:কখন|কবে|time|সময়|somoy|koytay|kobe|আজ|aj|আজকে|ajke)/i.test(cleanText) ||
                             /(?:আজ|আজকে|aj|ajke)?\s*(?:ইফতারের\s*সময়|iftar\s*time|ইফতার\s*কখন)/i.test(cleanText);
        if (isIftarQuery) {
          const userDist = user.district || 'Dhaka';
          const times = getRamadanTimes(userDist);

          // Calculate remaining time
          const now = new Date();
          const currentDhakaTime = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour12: false });
          const [cH, cM] = currentDhakaTime.split(':').map(Number);
          const [iH, iM] = times.iftar.split(':').map(Number);
          const currentTotal = cH * 60 + cM;
          const iftarTotal = iH * 60 + iM;
          const diffMins = iftarTotal - currentTotal;

          let countdownText = '';
          if (diffMins > 0) {
            const leftH = Math.floor(diffMins / 60);
            const leftM = diffMins % 60;
            countdownText = `\n⏳ ইফতারের বাকি: *${leftH > 0 ? `${leftH} ঘণ্টা ` : ''}${leftM} মিনিট*`;
          } else if (diffMins >= -30) {
            countdownText = `\n🎉 আলহামদুলিল্লাহ! ইফতারের সময় চলছে, দ্রুত ইফতার সম্পন্ন করুন!`;
          }

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🌙 *আজকের ইফতারের সময়সূচি (${times.districtBn} জেলা):*\n\n🍽️ ইফতারের সময়: *${times.iftarFormatted}*${countdownText}\n\n🤲 *ইফতারের দোয়া:*\n"${RAMADAN_DUAS.iftarDua.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.iftarDua.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.iftarDua.meaning}"\n\n(জেলা পরিবর্তন করতে লিখুন: "আমার জেলা চট্টগ্রাম" বা আপনার জেলার নাম)`
          );
          return;
        }

        // 3. Sehri Time Query
        const isSehriQuery = /(?:সেহরি|সাহরি|সেহেরি|সাহেরি|\b(?:sehri|sahari|seheri|saheri)\b)\s*(?:কখন|কবে|time|সময়|somoy|koytay|kobe|শেষ|sesh)/i.test(cleanText) ||
                             /(?:সেহরির\s*সময়|সেহেরির\s*সময়|sehri\s*time|seheri\s*time|সেহরি\s*কখন|সাহরি\s*কখন)/i.test(cleanText);
        if (isSehriQuery && !cleanText.match(/তুলে|ডেকে|ডাকবে|ডাকবা|দেও|দাও|উঠা|alarm|অ্যালার্ম|\b(?:dio|diow|diyo|daw|dao|tule|deke|dakbe|dakba|dakbi|utha|wake|call)\b|কল/i)) {
          const userDist = user.district || 'Dhaka';
          const times = getRamadanTimes(userDist);

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🌙 *সেহরির সময়সূচি (${times.districtBn} জেলা):*\n\n⏰ সেহরি শেষ সময়: *${times.sehriFormatted}*\n🕌 ফজরের আজান: *${formatBanglaTime(times.fajr)}*\n\n🤲 *রোজার নিয়ত:*\n"${RAMADAN_DUAS.sehriNiyyat.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.sehriNiyyat.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.sehriNiyyat.meaning}"\n\n💡 সেহরিতে ওয়েক-আপ অ্যালার্ম দিতে বলুন: "প্রতিদিন সেহরিতে ডেকে দিও"`
          );
          return;
        }

        // 4. Ramadan Duas Query
        const isDuaQuery = /(?:রোজার\s*নিয়ত|সেহরির\s*দোয়া|ইফতারের\s*দোয়া|রোজার\s*দোয়া|sehri\s*dua|iftar\s*dua)/i.test(cleanText);
        if (isDuaQuery) {
          await sendMetaWhatsAppMessage(
            fromNumber,
            `🤲 *পবিত্র রমজানের প্রয়োজনীয় দোয়াসমূহ:*\n\n1️⃣ *${RAMADAN_DUAS.sehriNiyyat.title}:*\n"${RAMADAN_DUAS.sehriNiyyat.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.sehriNiyyat.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.sehriNiyyat.meaning}"\n\n2️⃣ *${RAMADAN_DUAS.iftarDua.title}:*\n"${RAMADAN_DUAS.iftarDua.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.iftarDua.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.iftarDua.meaning}"\n\n3️⃣ *${RAMADAN_DUAS.iftarSunnahDua.title}:*\n"${RAMADAN_DUAS.iftarSunnahDua.arabic}"\nউচ্চারণ: ${RAMADAN_DUAS.iftarSunnahDua.pronunciation}\nঅর্থ: "${RAMADAN_DUAS.iftarSunnahDua.meaning}"`
          );
          return;
        }

        // 5. 5 Daily Prayer Times Query (Year-round for all 64 districts)
        const isPrayerQuery = /(?:নামাজের?\s*সময়|নামাজের?\s*ওয়াক্ত|namaj|namaz|prayer\s*time|ওয়াক্তের?\s*সময়|আজকের\s*নামাজ|আজকে\s*নামাজ|আজ\s*নামাজ|ফজর\s*কখন|জোহর\s*কখন|আসর\s*কখন|মাগরিব\s*কখন|এশা\s*কখন|পাঁচ\s*ওয়াক্ত)/i.test(cleanText) &&
                              !cleanText.match(/মনে|রিমাইন্ডার|reminder|লিস্ট|ডাক|তুলে|alarm/i);
        if (isPrayerQuery) {
          const userDist = user.district || 'Dhaka';
          const times = getRamadanTimes(userDist);

          await sendMetaWhatsAppMessage(
            fromNumber,
            `🕌 *আজকের ৫ ওয়াক্ত নামাজের সময়সূচি*\n📍 জেলা: *${times.districtBn}*\n📅 ${times.hijriDay} ${times.hijriMonthName} ${times.hijriYear} হিজরি\n\n• ফজর: *${times.prayers.fajrFormatted}* (সেহরি শেষ: ${times.sehriFormatted})\n• সূর্যোদয়: *${times.prayers.sunriseFormatted}*\n• জোহর: *${times.prayers.dhuhrFormatted}*\n• আসর: *${times.prayers.asrFormatted}*\n• মাগরিব: *${times.prayers.maghribFormatted}* (ইফতার)\n• এশা: *${times.prayers.ishaFormatted}*\n\n💡 জেলা পরিবর্তন করতে লিখুন: "আমার জেলা চট্টগ্রাম" বা আপনার জেলার নাম`
          );
          return;
        }
        } // end allowRoute('ramadan')

        // --- STEP 2.84: Feature Guides & How-To Inquiries ---
        const featureGuideReply = allowRoute('feature_guide') ? detectFeatureGuide(cleanText, user.honorific) : null;
        if (featureGuideReply) {
          await sendMetaWhatsAppMessage(
            fromNumber,
            (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${featureGuideReply}` : featureGuideReply
          );
          return;
        }

        // --- STEP 2.85: Pregnancy & Maternity Care Tracker (check before Period so "LMP / শেষ পিরিয়ড দিয়ে প্রেগন্যান্সি" routes cleanly) ---
        if (allowRoute('pregnancy') && looksPregnancyRelated(cleanText)) {
          const pregnancyReply = await handleWhatsAppPregnancyCommand(user._id, cleanText, user.honorific);
          if (pregnancyReply) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${pregnancyReply}` : pregnancyReply
            );
            return;
          }
        }

        // --- STEP 2.86: Period & Cycle Day Count Tracker ---
        if (allowRoute('period') && looksPeriodRelated(cleanText)) {
          const periodReply = await handleWhatsAppPeriodCommand(user._id, cleanText);
          if (periodReply) {
            await sendMetaWhatsAppMessage(
              fromNumber,
              (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${periodReply}` : periodReply
            );
            return;
          }
        }

        // --- STEP 2.9: Udhar / Debt Tracker (AI-Powered + Fast Regex Fallback) ---
        const isReminderAction = /মনে\s*করিয়ে|ডাকবে|তুলে\s*দিও|wake\s*me|অ্যালার্ম|alarm/i.test(cleanText);
        if (!isReminderAction && allowRoute('debt') && looksDebtRelated(cleanText)) {
          let parsedDebt: ParsedDebt | null = await parseDebtWithAI(cleanText, user._id);
          if (parsedDebt && parsedDebt.notes === '__NOT_DEBT__') {
            parsedDebt = null;
          } else if (!parsedDebt) {
            parsedDebt = parseDebtInput(cleanText);
          }
          if (parsedDebt) {
            await cleanupAccidentalDebtExpenses(user._id);
            if (parsedDebt.isQuery) {
              await ensureLegacyDebtNotesMigrated(user._id);
              if (parsedDebt.queryType === 'person' && parsedDebt.personName) {
                const personSummary = await getPersonDebtSummary(user._id, parsedDebt.personName);
                if (personSummary) {
                  const reply = buildPersonDebtMessage(personSummary);
                  await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
                } else {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `👤 *${parsedDebt.personName}*-এর সাথে কোনো আগের ধার-দেনা বা বাকি লেনদেন পাওয়া যায়নি।`
                  );
                }
              } else {
                // Overall summary
                const overallSummary = await getDebtSummary(user._id);
                const reply = buildDebtSummaryMessage(overallSummary, parsedDebt.queryScope);
                await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              }
              return;
            } else if (parsedDebt.isDelete) {
              const delResult = await deleteDebts(user._id, parsedDebt.deleteScope || 'all', parsedDebt.personName);
              const reply = buildDebtDeletedMessage(delResult.deletedCount, delResult.scope as any, delResult.personName);
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            } else if (parsedDebt.multipleDebts && parsedDebt.multipleDebts.length > 0) {
              for (const item of parsedDebt.multipleDebts) {
                await recordDebt(
                  user._id,
                  item.personName,
                  item.amount,
                  item.type,
                  { notes: item.notes }
                );
              }
              const overallSummary = await getDebtSummary(user._id);
              const reply = buildMultipleDebtsLoggedMessage(parsedDebt.multipleDebts, overallSummary);
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            } else if (parsedDebt.isSettlement && parsedDebt.personName) {
              // Settle repayment / refund (0 amount means full settlement of person's remaining debt)
              const settlementResult = await settleDebtByPerson(
                user._id,
                parsedDebt.personName,
                parsedDebt.amount || 0,
                parsedDebt.settlementType || 'received',
                parsedDebt.initialAmount
              );
              const reply = buildDebtSettledMessage(
                settlementResult.personName,
                settlementResult.settledTotal,
                parsedDebt.settlementType || 'received',
                settlementResult.remainingForPerson
              );
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            } else if (parsedDebt.type && parsedDebt.personName && parsedDebt.amount) {
              // New debt entry (lent or borrowed)
              const savedDebt = await recordDebt(
                user._id,
                parsedDebt.personName,
                parsedDebt.amount,
                parsedDebt.type,
                { notes: parsedDebt.notes }
              );
              // Calculate updated person balance
              const personSummary = await getPersonDebtSummary(user._id, parsedDebt.personName);
              const remaining = parsedDebt.type === 'lent'
                ? (personSummary?.totalLentRemaining || parsedDebt.amount)
                : (personSummary?.totalBorrowedRemaining || parsedDebt.amount);

              const reply = buildDebtLoggedMessage(
                savedDebt.personName,
                savedDebt.amount,
                savedDebt.type,
                remaining
              );
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            }
          }
        }

        // --- STEP 2.10: Daily Expense Tracker (Gated by Gemini Router) ---
        // Allow expense commands, queries and deletions (yesterday, day before yesterday, specific dates like '10 oct', months)
        if (!isReminderAction && allowRoute('expense')) {
          // 2.10A: Expense Deletion Handling (Explicit expense delete, Active expense context delete, or Direct item delete)
          const hasDeleteVerb = /(?:ডিলিট|মুছে|মুছ|বাদ|ফেলে|ফেলো|ফেল|সরাই|সরায়|সরিয়ে|সরাও|কেটে|বাতিল|ক্লিয়ার|লাগবে\s*না|দরকার\s*(?:নাই|নেই)|\b(?:delete|dlt|del|remove|remv|cancel|clear|muche|mucho|muco|muce|felo|fele|fela|bad|baad|sorai|shorai|soriye|shoriye|sorao|shorao|kete|lagbe\s*na|lagbena|dorkar\s*(?:nai|nei))\b)/i.test(cleanText);
          const hasExplicitReminder = /(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|সেহরি|সাহরি|রোজা)/i.test(cleanText);
          const hasExplicitNote = /(?:নোট|note|ঠিকানা|address|ডকুমেন্ট|document|ভল্ট|vault)/i.test(cleanText);
          const hasExplicitContact = /(?:কন্ট্যাক্ট|contact|(?:ফোন|মোবাইল|phone|mobile)\s*(?:নম্বর|নাম্বার|number))/i.test(cleanText);
          const hasExplicitTodo = /(?:টু-ডু|todo|চেকলিস্ট|checklist)/i.test(cleanText);
          const hasExplicitExpense = /(?:খরচ|খরচের|খরচা|khoroch|khoroc|khoros|khoroa|cost|costs|expense|expenses|ব্যয়|ব্যায়|খাতা|হিসাবের?|\b(?:hisab|hishab)\b)/i.test(cleanText)
            && !/\b(?:hisabe|hisebe)\b/i.test(cleanText)
            && !/(?:হিসাবে|হিসেবে)/.test(cleanText);

          const expContext = userExpenseContext.get(user._id.toString());
          const isExpContextActive = !!(expContext && expContext.expiresAt > Date.now() && expContext.expenses.length > 0);
          const remListExpiresAt = userReminderListContext.get(user._id.toString()) || 0;
          const isRemListContextActive = remListExpiresAt > Date.now();

          // 2.10A-EDIT: Expense Editing / Updating Handling (by index, item title, or last entry)
          const parsedExpenseEdit = parseExpenseEditIntent(cleanText);
          if (
            parsedExpenseEdit &&
            !hasExplicitReminder &&
            !hasExplicitNote &&
            !hasExplicitContact &&
            !hasExplicitTodo &&
            !(parsedExpenseEdit.targetType === 'index' && isRemListContextActive && !isExpContextActive && !hasExplicitExpense)
          ) {
            const editUpdates: { title?: string; amount?: number; paymentMethod?: string } = {};
            if (parsedExpenseEdit.newTitle) editUpdates.title = parsedExpenseEdit.newTitle;
            if (parsedExpenseEdit.newAmount !== undefined) editUpdates.amount = parsedExpenseEdit.newAmount;
            if (parsedExpenseEdit.newPaymentMethod) editUpdates.paymentMethod = parsedExpenseEdit.newPaymentMethod;

            let editResult = null;
            if (parsedExpenseEdit.targetType === 'index' && parsedExpenseEdit.targetIndex !== undefined) {
              const targetDate = parsedExpenseEdit.targetDate || expContext?.targetDate || new Date();
              editResult = await updateExpenseByIndex(
                user._id,
                targetDate,
                parsedExpenseEdit.targetIndex,
                editUpdates,
                !parsedExpenseEdit.targetDate && isExpContextActive ? expContext?.expenses : undefined
              );
            } else if (parsedExpenseEdit.targetType === 'last') {
              if (parsedExpenseEdit.targetIndex === -1 && isExpContextActive && expContext) {
                editResult = await updateExpenseByIndex(
                  user._id,
                  parsedExpenseEdit.targetDate || expContext.targetDate,
                  -1,
                  editUpdates,
                  !parsedExpenseEdit.targetDate ? expContext.expenses : undefined
                );
              } else {
                editResult = await updateLastExpense(user._id, editUpdates);
              }
            } else if (parsedExpenseEdit.targetType === 'title' && parsedExpenseEdit.targetTitle) {
              editResult = await updateExpenseByTitle(user._id, parsedExpenseEdit.targetTitle, editUpdates, {
                targetDate: parsedExpenseEdit.targetDate || (isExpContextActive ? expContext?.targetDate : undefined),
                strictDateOnly: !!parsedExpenseEdit.targetDate,
                oldAmount: parsedExpenseEdit.oldAmount
              });
            }

            if (editResult) {
              userReminderListContext.delete(user._id.toString());
              userExpenseContext.set(user._id.toString(), {
                targetDate: editResult.updatedExpense.date,
                dateLabelBn: parsedExpenseEdit.dateLabelBn || expContext?.dateLabelBn || 'আজকের',
                expenses: editResult.dateExpenses.map(e => ({
                  id: e._id.toString(),
                  title: e.title,
                  amount: e.amount
                })),
                expiresAt: Date.now() + 15 * 60 * 1000
              });
              const reply = buildExpenseUpdatedMessage(editResult, parsedExpenseEdit.dateLabelBn);
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            } else if (
              hasExplicitExpense ||
              isExpContextActive ||
              parsedExpenseEdit.targetType === 'index' ||
              parsedExpenseEdit.targetType === 'last' ||
              parsedExpenseEdit.newAmount !== undefined
            ) {
              const targetLabel =
                parsedExpenseEdit.targetTitle ||
                (parsedExpenseEdit.targetIndex === -1
                  ? 'সর্বশেষ'
                  : parsedExpenseEdit.targetIndex
                    ? `${enToBnDigits(parsedExpenseEdit.targetIndex)} নম্বরে`
                    : 'এই');
              await sendMetaWhatsAppMessage(
                fromNumber,
                `❌ দুঃখিত, আপনার হিসাব খাতায় "${targetLabel}" কোনো খরচের এন্ট্রি খুঁজে পাওয়া যায়নি।\n\n💡 "আজকের খরচ" বা "সর্বশেষ খরচ" লিখে তালিকা দেখে তারপর এডিট করতে পারেন (যেমন: "১ নম্বরটার দাম ৪০০ করো" অথবা "মাছ ৬০০ টাকা হবে")।`
              );
              return;
            }
          }

          if (hasDeleteVerb && !hasExplicitReminder && !hasExplicitNote && !hasExplicitContact && !hasExplicitTodo) {
            const targetIndex = extractDeleteTargetIndex(cleanText);

            if (hasExplicitExpense || isExpContextActive || (targetIndex !== undefined && !isRemListContextActive)) {
              // 1. Delete ALL expenses for date
              if (/(?:সব|সকল|all|sob|shob)\s*(?:খরচ|খরচা|khoroch|khoroc|khoros|cost|expense)/i.test(cleanText)) {
                const targetDate = expContext?.targetDate || new Date();
                const dateLabel = expContext?.dateLabelBn || 'আজকের';
                const delRes = await deleteAllExpensesForDate(user._id, targetDate);
                userExpenseContext.delete(user._id.toString());
                if (delRes.deletedCount > 0) {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `🗑️ আপনার ${dateLabel} সব (${enToBnDigits(delRes.deletedCount)}টি) খরচের এন্ট্রি সফলভাবে মুছে ফেলা হয়েছে!\n\n📅 চলতি মাসের নতুন মোট: ${formatTaka(delRes.monthTotal)}`
                  );
                } else {
                  await sendMetaWhatsAppMessage(fromNumber, `আপনার ওই তারিখে কোনো খরচের এন্ট্রি ছিল না।`);
                }
                return;
              }

              // 2. Delete by Index (e.g. "1 number delete kore daw", "১ নম্বরটা ডিলিট করো", "এক নাম্বারটা ডিলিট করো", "শেষেরটা ডিলিট করো")
              if (targetIndex !== undefined) {
                const targetDate = expContext?.targetDate || new Date();
                const dateLabel = expContext?.dateLabelBn || 'আজকের';
                const result = await deleteExpenseByIndex(user._id, targetDate, targetIndex);
                if (result) {
                  if (result.remainingCount > 0) {
                    userExpenseContext.set(user._id.toString(), {
                      targetDate,
                      dateLabelBn: dateLabel,
                      expenses: result.remainingExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                      expiresAt: Date.now() + 15 * 60 * 1000
                    });
                  } else {
                    userExpenseContext.delete(user._id.toString());
                  }
                  const reply = buildExpenseDeletedMessage(
                    result.deletedExpense.title,
                    result.deletedExpense.amount,
                    result.dateTotal,
                    result.monthTotal,
                    dateLabel,
                    result.remainingExpenses
                  );
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                  );
                  return;
                } else if (hasExplicitExpense || isExpContextActive) {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `দুঃখিত, ${targetIndex === -1 ? 'সর্বশেষ' : enToBnDigits(targetIndex) + ' নম্বরে'} কোনো খরচের এন্ট্রি পাওয়া যায়নি।`
                  );
                  return;
                }
              }
            }

            // 3. Delete by Title/Keyword (e.g. "riksha vara delete kore daw", "riksha vara muche felo", "riksha vara bad daw", "riksha vara sorai daw", "riksha vara lagbe na")
            const cleanedQuery = cleanText
              .replace(/(?:[০-৯0-9]+(?:\.[০-৯0-9]+)?\s*(?:টাকার|টাকায়|টাকায়|টাকা|takar|takay|taka|tk|৳)?)/gi, '')
              .replace(/(?:আজকের?|আজকে?|আজ|ajker?|ajke?|গতকালকের?|গতকালের?|গতকাল|কালকের?|gotokalker|gotokaler|gotokal|খরচের|খরচ|খরচা|khoroch|khoroc|khoros|khoroa|cost|costs|expense|expenses|হিসাব|hisab|ব্যয়|ব্যয়|লিস্ট|list|থেকে|theke|টা|টি|\b(?:ta|ti|ar|er)\b|ডিলিট|মুছে|মুছ|বাদ|ফেলে|ফেলো|ফেল|সরাই|সরায়|সরিয়ে|সরাও|কেটে|ক্লিয়ার|বাতিল|লাগবে\s*না|দরকার\s*(?:নাই|নেই)|\b(?:delete|dlt|del|remove|remv|cancel|clear|muche|mucho|muco|muce|felo|fele|fela|bad|baad|sorai|shorai|soriye|shoriye|sorao|shorao|kete|lagbe\s*na|lagbena|dorkar\s*(?:nai|nei)|kore|koro|kor|daw|dao|deo|de|din)\b|করে|দাও|দেও|দে|করো|কর|দিন)/gi, ' ')
              .replace(/\s+/g, ' ')
              .trim();

            if (cleanedQuery.length >= 2) {
              const escapedNoteCheck = cleanedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const hasMatchingNote = (!hasExplicitExpense && !isExpContextActive)
                ? await Note.exists({ userId: user._id, title: new RegExp(`^${escapedNoteCheck}$`, 'i') })
                : null;

              if (!hasMatchingNote) {
                const targetDate = expContext?.targetDate || new Date();
                const result = await deleteExpenseByTitle(user._id, targetDate, cleanedQuery);
                if (result) {
                  if (result.remainingCount > 0) {
                    userExpenseContext.set(user._id.toString(), {
                      targetDate: result.deletedExpense.date || targetDate,
                      dateLabelBn: expContext?.dateLabelBn || 'আজকের',
                      expenses: result.remainingExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                      expiresAt: Date.now() + 15 * 60 * 1000
                    });
                  } else {
                    userExpenseContext.delete(user._id.toString());
                  }
                  const reply = buildExpenseDeletedMessage(
                    result.deletedExpense.title,
                    result.deletedExpense.amount,
                    result.dateTotal,
                    result.monthTotal,
                    expContext?.dateLabelBn || 'আজকের',
                    result.remainingExpenses
                  );
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                  );
                  return;
                }
              }
            }

            if (hasExplicitExpense || isExpContextActive) {
              // 4. Context is active and user sent generic delete command (like "delete kore daw", "muche felo", "bad daw")
              if (isExpContextActive && expContext) {
                if (expContext.expenses.length === 1) {
                  const result = await deleteExpenseByIndex(user._id, expContext.targetDate, 1);
                  if (result) {
                    userExpenseContext.delete(user._id.toString());
                    const reply = buildExpenseDeletedMessage(
                      result.deletedExpense.title,
                      result.deletedExpense.amount,
                      result.dateTotal,
                      result.monthTotal,
                      expContext.dateLabelBn,
                      result.remainingExpenses
                    );
                    await sendMetaWhatsAppMessage(
                      fromNumber,
                      (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                    );
                    return;
                  }
                } else if (expContext.expenses.length > 1) {
                  const choiceReply = buildExpenseDeleteChoiceMessage(expContext.expenses, expContext.dateLabelBn);
                  await sendMetaWhatsAppMessage(fromNumber, choiceReply);
                  return;
                }
              }

              // 5. Explicit "last expense" delete without active context
              if (hasExplicitExpense && /(?:last|shesh|লাস্ট|শেষ)/i.test(cleanText)) {
                const result = await deleteLastExpense(user._id);
                if (result) {
                  const reply = buildExpenseDeletedMessage(
                    result.deletedExpense.title,
                    result.deletedExpense.amount,
                    result.dateTotal,
                    result.monthTotal,
                    'আজকের',
                    result.remainingExpenses
                  );
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                  );
                  return;
                } else {
                  await sendMetaWhatsAppMessage(fromNumber, 'আপনার কোনো খরচের এন্ট্রি পাওয়া যায়নি।');
                  return;
                }
              }
            }
          }

          // 2.9A-Income: Deterministic Income Fallback (only if Gemini router is unavailable)
          const parsedIncome = geminiRoute === null ? parseIncomeInput(cleanText) : null;
          if (parsedIncome) {
            if (parsedIncome.isQuery) {
              const now = new Date();
              const nowDhaka = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
              const [year, month, day] = nowDhaka.split('-').map(Number);

              let reply = '';
              if (parsedIncome.queryType === 'daily') {
                const targetDate = parsedIncome.targetDate || now;
                const iSummary = await getIncomeSummaryForDate(user._id, targetDate, parsedIncome.dateLabelBn || 'আজকের');
                reply = buildDailyIncomeQueryMessage(
                  iSummary.dateIncomes,
                  iSummary.dateTotal,
                  iSummary.monthTotal,
                  iSummary.dateLabelBn
                );
              } else if (parsedIncome.queryType === 'weekly') {
                const weekStartDate = new Date(Date.UTC(year, month - 1, day - 6));
                const startDate = new Date(`${weekStartDate.toISOString().slice(0, 10)}T00:00:00.000+06:00`);
                const endDate = new Date(`${nowDhaka}T23:59:59.999+06:00`);
                const iSummary = await getIncomeSummaryForRange(user._id, startDate, endDate, 'এই সপ্তাহের (৭ দিন)');
                reply = buildRangeIncomeQueryMessage(
                  iSummary.rangeIncomes,
                  iSummary.rangeTotal,
                  iSummary.monthTotal,
                  iSummary.labelBn
                );
              } else {
                const iSummary = await getIncomeSummaryForMonth(user._id, year, month, 'এই মাসের');
                reply = buildMonthlyIncomeQueryMessage(
                  iSummary.monthTotal,
                  iSummary.monthCount,
                  iSummary.monthExpenseTotal,
                  iSummary.categoryBreakdown,
                  iSummary.monthLabelBn,
                  iSummary.monthIncomes
                );
              }
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            } else if (parsedIncome.title && parsedIncome.amount) {
              const incDate = parsedIncome.incomeDate || new Date();
              const saved = await recordIncome(user._id, parsedIncome.title, parsedIncome.amount, parsedIncome.paymentMethod, incDate);
              const iSummary = await getIncomeSummaryForDate(user._id, incDate, parsedIncome.dateLabelBn || 'আজকের');
              const cat = getIncomeCategoryById(saved.category, saved.title);
              const reply = buildIncomeLoggedMessage(
                saved.title,
                saved.amount,
                cat,
                iSummary.dateTotal,
                iSummary.monthTotal,
                iSummary.dateLabelBn
              );
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            }
          }

          // 2.9B: Standard Expense Fallback (only if Gemini router is unavailable; Gemini reads all normal income/expense/sales directly)
          const parsedExpense = geminiRoute === null ? parseExpenseInput(cleanText) : null;
          if (parsedExpense) {
            userReminderListContext.delete(user._id.toString());
            await Note.deleteMany({ userId: user._id, title: /(?:খরচ|khoroc|khoros|expense|cost)/i }).catch(() => {});
            if (parsedExpense.isQuery) {
              const isItemFiltered = !!(parsedExpense.filterItem || parsedExpense.filterCategory);
              const filterLabelBn = parsedExpense.filterLabelBn || parsedExpense.filterItem || 'খরচ';
              const filterIcon = parsedExpense.filterCategory === 'transport' ? '🚕' :
                                 parsedExpense.filterCategory === 'food' ? '🛒' :
                                 parsedExpense.filterCategory === 'health' ? '💊' :
                                 parsedExpense.filterCategory === 'bills' ? '💡' :
                                 parsedExpense.filterCategory === 'shopping' ? '🛍️' : '💰';

              if (parsedExpense.queryType === 'monthly') {
                const year = parsedExpense.monthYear?.year || new Date().getFullYear();
                const month = parsedExpense.monthYear?.month || (new Date().getMonth() + 1);
                const periodLabel = parsedExpense.monthYear?.monthLabelBn || 'সারামাসে';

                const mSummary = await getExpenseSummaryForMonth(
                  user._id,
                  year,
                  month,
                  periodLabel
                );

                let reply = '';
                if (isItemFiltered) {
                  const matching = filterExpensesByKeyword(mSummary.monthExpenses, parsedExpense.filterItem, parsedExpense.filterCategory);
                  const filteredTotal = matching.reduce((sum, item) => sum + item.amount, 0);
                  reply = buildFilteredExpenseQueryMessage(
                    mSummary.monthExpenses,
                    matching,
                    filteredTotal,
                    mSummary.monthTotal,
                    filterLabelBn,
                    periodLabel,
                    filterIcon
                  );
                } else {
                  const nowDhaka = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
                  const [curYear, curMonth] = nowDhaka.split('-').map(Number);
                  const budget = year === curYear && month === curMonth
                    ? await getUserBudgetStatus(user._id, mSummary.monthTotal)
                    : null;
                  reply = buildMonthlyExpenseQueryMessage(
                    mSummary.monthTotal,
                    mSummary.monthCount,
                    mSummary.categoryBreakdown,
                    periodLabel,
                    mSummary.monthExpenses,
                    budget
                  );
                }

                if (mSummary.monthExpenses.length > 0) {
                  userExpenseContext.set(user._id.toString(), {
                    targetDate: mSummary.monthExpenses[0].date,
                    dateLabelBn: periodLabel,
                    expenses: mSummary.monthExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                    expiresAt: Date.now() + 15 * 60 * 1000
                  });
                }

                await sendMetaWhatsAppMessage(
                  fromNumber,
                  (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                );
              } else if (parsedExpense.queryType === 'range' && parsedExpense.rangeDays) {
                const rSummary = await getExpenseSummaryForRange(
                  user._id,
                  parsedExpense.rangeDays.startDate,
                  parsedExpense.rangeDays.endDate,
                  parsedExpense.rangeDays.labelBn
                );

                let reply = '';
                if (isItemFiltered) {
                  const matching = filterExpensesByKeyword(rSummary.rangeExpenses, parsedExpense.filterItem, parsedExpense.filterCategory);
                  const filteredTotal = matching.reduce((sum, item) => sum + item.amount, 0);
                  reply = buildFilteredExpenseQueryMessage(
                    rSummary.rangeExpenses,
                    matching,
                    filteredTotal,
                    rSummary.rangeTotal,
                    filterLabelBn,
                    rSummary.labelBn,
                    filterIcon
                  );
                } else {
                  const budget = await getUserBudgetStatus(user._id, rSummary.monthTotal);
                  reply = buildRangeExpenseQueryMessage(
                    rSummary.rangeExpenses,
                    rSummary.rangeTotal,
                    rSummary.monthTotal,
                    rSummary.labelBn,
                    budget
                  );
                }

                userExpenseContext.set(user._id.toString(), {
                  targetDate: parsedExpense.rangeDays.endDate,
                  dateLabelBn: rSummary.labelBn,
                  expenses: rSummary.rangeExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                  expiresAt: Date.now() + 15 * 60 * 1000
                });

                await sendMetaWhatsAppMessage(
                  fromNumber,
                  (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                );
              } else {
                // Daily query (Today, Yesterday, Day before yesterday, Specific Date like 10 Oct)
                const targetDate = parsedExpense.targetDate || new Date();
                const dateLabel = parsedExpense.dateLabelBn || 'আজকের';
                const dSummary = await getExpenseSummaryForDate(
                  user._id,
                  targetDate,
                  dateLabel
                );

                let reply = '';
                if (isItemFiltered) {
                  const matching = filterExpensesByKeyword(dSummary.dateExpenses, parsedExpense.filterItem, parsedExpense.filterCategory);
                  const filteredTotal = matching.reduce((sum, item) => sum + item.amount, 0);
                  reply = buildFilteredExpenseQueryMessage(
                    dSummary.dateExpenses,
                    matching,
                    filteredTotal,
                    dSummary.dateTotal,
                    filterLabelBn,
                    dateLabel,
                    filterIcon
                  );
                } else {
                  const budget = await getUserBudgetStatus(user._id, dSummary.monthTotal, targetDate);
                  reply = buildDailyExpenseQueryMessage(
                    dSummary.dateExpenses,
                    dSummary.dateTotal,
                    dSummary.monthTotal,
                    dSummary.dateLabelBn,
                    budget
                  );
                }

                // Save conversation context for follow-up deletions or edits
                userExpenseContext.set(user._id.toString(), {
                  targetDate,
                  dateLabelBn: dSummary.dateLabelBn || dateLabel,
                  expenses: dSummary.dateExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                  expiresAt: Date.now() + 15 * 60 * 1000
                });

                await sendMetaWhatsAppMessage(
                  fromNumber,
                  (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                );
              }
              return;
            } else if (parsedExpense.title && parsedExpense.amount) {
              const expDate = parsedExpense.expenseDate || new Date();
              await recordExpense(user._id, parsedExpense.title, parsedExpense.amount, parsedExpense.paymentMethod, expDate);
              const dSummary = await getExpenseSummaryForDate(user._id, expDate, parsedExpense.dateLabelBn || 'আজকের');
              // Save conversation context for follow-up deletions or edits
              userExpenseContext.set(user._id.toString(), {
                targetDate: expDate,
                dateLabelBn: parsedExpense.dateLabelBn || 'আজকের',
                expenses: dSummary.dateExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                expiresAt: Date.now() + 15 * 60 * 1000
              });
              const cat = detectExpenseCategory(parsedExpense.title);
              const budget = await getUserBudgetStatus(user._id, dSummary.monthTotal, expDate);
              const reply = buildExpenseLoggedMessage(
                parsedExpense.title,
                parsedExpense.amount,
                cat,
                dSummary.dateTotal,
                dSummary.monthTotal,
                parsedExpense.dateLabelBn,
                budget
              );
              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              return;
            }
          }
        }

        // --- STEP 2.9: Meeting Management Handler (Gated by Gemini Router) ---
        const meetingIntent = allowRoute('meeting') ? parseMeetingIntent(cleanText) : { isMeeting: false } as any;

        if (meetingIntent.isMeeting) {
          // Case A: Meeting Cancellation ("dupur 2 tar meeting cancle ba aj korbo na", "২টার মিটিং বাতিল করো", "আজকের মিটিং ক্যানসেল")
          if (meetingIntent.intent === 'cancel') {
            console.log(`[MeetingHandler] Meeting cancel intent detected: "${cleanText}"`);
            let query: any = {
              userId: user._id,
              status: 'Pending',
              $or: [
                { isMeeting: true },
                { category: 'meeting' },
                { title: /(?:মিটিং|meeting)/i }
              ]
            };
            if (meetingIntent.targetTime) {
              query.time = meetingIntent.targetTime;
            }

            let meetingToCancel = await Reminder.findOne(query).sort({ date: 1, time: 1 });
            if (!meetingToCancel && meetingIntent.targetTime) {
              meetingToCancel = await Reminder.findOne({
                userId: user._id,
                status: 'Pending',
                $or: [
                  { isMeeting: true },
                  { category: 'meeting' },
                  { title: /(?:মিটিং|meeting)/i }
                ]
              }).sort({ date: 1, time: 1 });
            }

            if (meetingToCancel) {
              meetingToCancel.status = 'Cancelled';
              await meetingToCancel.save();

              const displayTime = formatTime12Hour(meetingToCancel.time);
              const hostDisplayName = meetingToCancel.hostName || user.name || 'হোস্ট';

              const participantNamesList: string[] = [];
              if (meetingToCancel.participants && meetingToCancel.participants.length > 0) {
                for (const p of meetingToCancel.participants) {
                  await sendMeetingCancellationNotice(hostDisplayName, meetingToCancel, p);
                  participantNamesList.push(p.name);
                }
              }

              let cancelReply = `✅ আপনার *"${meetingToCancel.title}"* (${displayTime}) মিটিংটি বাতিল করা হয়েছে!`;
              if (participantNamesList.length > 0) {
                cancelReply += `\n\n📩 অংশগ্রহণকারী (${participantNamesList.join(', ')})-দের হোয়াটসঅ্যাপে মিটিং বাতিলের নোটিশ পাঠিয়ে দেওয়া হয়েছে।`;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${cancelReply}` : cancelReply
              );
              return;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                '⚠️ দুঃখিত, আপনার বর্তমানে বাতিল করার মতো কোনো পেন্ডিং মিটিং শিডিউল পাওয়া যায়নি।'
              );
              return;
            }
          }

          // Case B: Meeting Reschedule ("dupur 2 tar meeting ta 3 tay dao", "২টার মিটিং পিছিয়ে ৩টায় দাও", "আজকের মিটিং ৩টায় রিশিডিউল করো")
          if (meetingIntent.intent === 'reschedule') {
            console.log(`[MeetingHandler] Meeting reschedule intent detected: "${cleanText}"`);
            let query: any = {
              userId: user._id,
              status: 'Pending',
              $or: [
                { isMeeting: true },
                { category: 'meeting' },
                { title: /(?:মিটিং|meeting)/i }
              ]
            };
            if (meetingIntent.targetTime) {
              query.time = meetingIntent.targetTime;
            }

            let meetingToReschedule = await Reminder.findOne(query).sort({ date: 1, time: 1 });
            if (!meetingToReschedule) {
              meetingToReschedule = await Reminder.findOne({
                userId: user._id,
                status: 'Pending',
                $or: [
                  { isMeeting: true },
                  { category: 'meeting' },
                  { title: /(?:মিটিং|meeting)/i }
                ]
              }).sort({ date: 1, time: 1 });
            }

            if (meetingToReschedule) {
              const oldTime = meetingToReschedule.time;
              const newTime = meetingIntent.newTime || '15:00';
              meetingToReschedule.time = newTime;
              meetingToReschedule.isPreReminderSent = false;
              meetingToReschedule.preReminderDispatchedDate = undefined;
              meetingToReschedule.lastDispatchedDate = undefined;
              await meetingToReschedule.save();

              const oldDisplayTime = formatTime12Hour(oldTime);
              const newDisplayTime = formatTime12Hour(newTime);
              const hostDisplayName = meetingToReschedule.hostName || user.name || 'হোস্ট';

              const participantNamesList: string[] = [];
              if (meetingToReschedule.participants && meetingToReschedule.participants.length > 0) {
                for (const p of meetingToReschedule.participants) {
                  await sendMeetingRescheduledNotice(hostDisplayName, meetingToReschedule, p, oldTime, newTime);
                  participantNamesList.push(p.name);
                }
              }

              let reschedReply = `✅ আপনার *"${meetingToReschedule.title}"* মিটিংটি সফলভাবে *${newDisplayTime}*-এ রিশিডিউল করা হয়েছে! (পূর্ববর্তী সময়: ${oldDisplayTime})`;
              if (participantNamesList.length > 0) {
                reschedReply += `\n\n📩 অংশগ্রহণকারী (${participantNamesList.join(', ')})-দের পরিবর্তিত নতুন সময়ের আপডেট মেসেজ পাঠানো হয়েছে।\n⏳ মিটিং শুরুর ২০ মিনিট পূর্বে সকলকে জেন্টল রিমাইন্ডার দেওয়া হবে।`;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reschedReply}` : reschedReply
              );
              return;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                '⚠️ দুঃখিত, রিশিডিউল করার মতো কোনো পেন্ডিং মিটিং পাওয়া যায়নি।'
              );
              return;
            }
          }

          // Case C: Meeting Creation with Participants directly detected
          if (meetingIntent.intent === 'create' && meetingIntent.participantNames.length > 0) {
            console.log(`[MeetingHandler] Meeting create intent with participants detected: "${cleanText}"`);
            const { resolved, notFound } = await resolveMeetingParticipants(user._id, meetingIntent.participantNames);

            if (resolved.length > 0) {
              const meetingDate = meetingIntent.date || new Date();
              const meetingTime = meetingIntent.time || '14:00';
              const meetingTitle = meetingIntent.topic || 'জরুরি মিটিং';
              const meetingDesc = meetingIntent.cleanTopic && meetingIntent.cleanTopic !== 'জরুরি মিটিং' ? meetingIntent.cleanTopic : '';
              const hostName = user.name || 'হোস্ট';
              const hostPhone = user.whatsapp || user.mobile || fromNumber;

              const participantsData = resolved.map(r => ({
                name: r.name,
                phone: r.phone,
                invited: true,
                preReminderSent: false,
                finalReminderSent: false,
                status: 'invited' as const
              }));

              await Reminder.create({
                userId: user._id,
                title: meetingTitle,
                description: meetingDesc,
                date: meetingDate,
                time: meetingTime,
                priority: 'High',
                category: 'meeting',
                repeat: 'Once',
                status: 'Pending',
                isMeeting: true,
                hostName,
                hostPhone,
                preReminderMinutes: 20,
                participants: participantsData
              });

              // Send immediate invitation to all participants
              for (const p of resolved) {
                await sendMeetingInvitation(
                  hostName,
                  hostPhone,
                  {
                    title: meetingTitle,
                    date: meetingDate,
                    time: meetingTime,
                    description: meetingDesc
                  },
                  p
                );
              }

              const displayTime = formatTime12Hour(meetingTime);
              const displayDate = meetingDate.toLocaleDateString('bn-BD', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'Asia/Dhaka'
              });

              let hostConfirm = `✅ আপনার মিটিং রিমাইন্ডার ও ইনভিটেশন সফলভাবে সেট করা হয়েছে!\n\n📌 *বিষয়:* ${meetingTitle}\n🕒 *সময়:* ${displayTime}\n📅 *তারিখ:* ${displayDate}\n👤 *হোস্ট:* ${hostName}\n\n👥 *অংশগ্রহণকারী (${resolved.length} জন):*\n`;
              resolved.forEach((r, idx) => {
                hostConfirm += `${idx + 1}. 👤 *${r.name}* (${r.phone})\n`;
              });

              hostConfirm += `\n📩 সকল অংশগ্রহণকারীকে এখনই ইনভিটেশন পাঠানো হয়েছে।\n⏳ মিটিং শুরুর ২০ মিনিট পূর্বে একটি জেন্টল রিমাইন্ডার এবং নির্ধারিত সময়ে ফাইনাল রিমাইন্ডার উভয় পক্ষকে পাঠানো হবে।`;

              if (notFound.length > 0) {
                hostConfirm += `\n\n⚠️ দ্রষ্টব্য: "${notFound.join(', ')}" নামে কোনো নম্বর আপনার কন্ট্যাক্ট লিস্টে পাওয়া যায়নি।`;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${hostConfirm}` : hostConfirm
              );
              return;
            }
          }
        }

        // --- STEP 3: Regular AI Message & Audio Analysis ---
        let aiResponse: any;

        if (isAudio && audioMediaId && !userMessage) {
          console.log(`🎤 Received WhatsApp Voice Note from ${fromNumber}. Downloading audio fallback...`);
          const audioData = await downloadMetaAudio(audioMediaId);
          if (audioData) {
            aiResponse = await analyzeAudioMessage(fromNumber, audioData.buffer, audioData.mimeType, user.honorific);
          } else {
            await sendMetaWhatsAppMessage(fromNumber, 'দুঃখিত, আপনার ভয়েস মেসেজটি ডাউনলোড করা যায়নি। দয়া করে আবার চেষ্টা করুন।');
            return;
          }
        } else {
          console.log(`📩 Processing ${isVoiceNote ? 'Transcribed Voice' : 'Text'} Message from ${fromNumber}: "${userMessage}"`);
          aiResponse = await analyzeMessage(fromNumber, userMessage, user.honorific);
        }

        if (aiResponse && aiResponse.replyText && isVoiceNote && voiceTranscribedText && !aiResponse.replyText.startsWith('🎤')) {
          aiResponse.replyText = `🎤 _"${voiceTranscribedText}"_\n\n${aiResponse.replyText}`;
        }

        const actionsToExecute: any[] =
          aiResponse?.action === 'multi_action' && Array.isArray(aiResponse?.actions) && aiResponse.actions.length > 0
            ? aiResponse.actions.slice(0, 5)
            : [aiResponse];

        for (const singleAiAction of actionsToExecute) {
          aiResponse = singleAiAction;
          if (!aiResponse || !aiResponse.action) continue;

          switch (aiResponse.action) {
          case 'create_wish':
            if (aiResponse.data) {
              const wishData = aiResponse.data;
              const recipientPhone = wishData.recipientPhone;
              const occasion = wishData.occasion || 'birthday';
              const occasionTitle = getOccasionTitle(occasion);
              const sendNow = wishData.sendNow !== false;

              if (!recipientPhone) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `দয়া করে যার জন্য ${occasionTitle} কার্ড পাঠাতে চান তার WhatsApp নম্বরটি উল্লেখ করুন (যেমন: "017XXXXXXXX নম্বরে জন্মদিনের শুভেচ্ছা পাঠাও")।`
                );
                break;
              }

              // If recipient name is missing or not provided, ask the user for recipient's name first!
              if (!wishData.recipientName || wishData.needsRecipientName || wishData.recipientName === 'প্রিয়জন') {
                userWishState.set(user._id.toString(), {
                  recipientPhone,
                  occasion,
                  message: wishData.message,
                  date: wishData.date,
                  time: wishData.time,
                  sendNow,
                  waitingForName: true,
                  expiresAt: Date.now() + 30 * 60 * 1000
                });

                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `🎉 আপনি কার জন্য ${occasionTitle} কার্ড পাঠাতে চান? কার্ডে নাম দেখানোর জন্য তার নামটি লিখুন (যেমন: "সুমন" বা "রাহুল")।`
                );
                break;
              }

              const recipientName = wishData.recipientName;
              const message = wishData.message || `শুভ ${occasionTitle}! আপনার জীবন সুন্দর ও আনন্দময় হোক।`;
              const imageUrl = wishData.imageUrl || getOccasionImageUrl(occasion);

              // Generate smart card ID for shareable animation link
              const smartCardId = Math.random().toString(36).substring(2, 12) + Date.now().toString(36);

              let scheduledAt = new Date();
              if (!sendNow && wishData.date) {
                const timeStr = wishData.time || '10:00';
                const bdIso = `${wishData.date}T${timeStr}:00+06:00`;
                const parsedDate = new Date(bdIso);
                if (!isNaN(parsedDate.getTime())) {
                  scheduledAt = parsedDate;
                }
              }

              const newWish = await Wish.create({
                userId: user._id,
                recipientName,
                recipientContact: recipientPhone,
                occasion,
                message,
                isSmartCard: true,
                smartCardId,
                cardData: {
                  image: imageUrl,
                  title: occasionTitle,
                  senderName: user.name || 'আপনার শুভাকাঙ্ক্ষী',
                  animation: 'envelope'
                },
                scheduledAt,
                deliveryMethod: ['WhatsApp'],
                status: sendNow ? 'Sent' : 'Scheduled'
              });

              if (sendNow && recipientPhone) {
                // Send wish card image to the recipient immediately!
                await deliverWishCard(newWish, user.name || 'আপনার শুভাকাঙ্ক্ষী');
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  aiResponse.replyText || `🎉 ${recipientPhone} নম্বরে ${recipientName}-র জন্য ${occasionTitle} কার্ড ও বার্তা সফলভাবে পাঠিয়ে দেওয়া হয়েছে!`
                );
              } else {
                // Scheduled for future delivery by reminderScheduler
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  aiResponse.replyText || `🎉 ঠিক আছে! নির্ধারিত সময়ে ${recipientPhone || ''} নম্বরে ${occasionTitle} কার্ড স্বয়ংক্রিয়ভাবে পাঠিয়ে দেওয়া হবে।`
                );
              }
            }
            break;

          case 'list_reminders': {
            const isToday = aiResponse.data?.filter === 'today';
            const searchQuery = (aiResponse.data?.searchQuery || '').trim();

            // Check if user is following up with phrases like "Reminder e dekho ache tottho"
            const isFollowupReminderCheck = /(?:reminder\s*e|remindere|রিমাইন্ডারে|রিমাইন্ডার\s*এ)\s*(?:dekho|ache|ase|check|দেখা|আছে|দেখো|খুঁজো|তথ্য)/i.test(cleanText);
            const prevUserMessage = getLastUserTurn(fromNumber);

            if ((isFollowupReminderCheck && prevUserMessage) || (searchQuery && searchQuery !== 'সব')) {
              const targetQuery = (searchQuery && searchQuery !== 'সব') ? searchQuery : (prevUserMessage || '');
              const remResult = await searchReminders(user._id.toString(), targetQuery, targetQuery);
              if (remResult.topReminder) {
                const reply = isFollowupReminderCheck
                  ? `🎂 পেয়েছি! আপনার রিমাইন্ডারে তথ্যটি সংরক্ষিত আছে:\n\n${formatReminderMatchMessage(remResult.topReminder, user.honorific)}`
                  : formatReminderMatchMessage(remResult.topReminder, user.honorific);
                await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
                break;
              }
            }

            const queryFilter: any = {
              userId: user._id,
              status: 'Pending'
            };

            if (isToday) {
              const dhakaDateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
              const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
              const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);
              queryFilter.date = { $gte: todayStart, $lte: todayEnd };
            }

            const reminders = await Reminder.find(queryFilter).sort({ date: 1, time: 1 });

            if (reminders.length === 0) {
              if (isToday) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  '📋 আজ আপনার কোনো পেন্ডিং রিমাইন্ডার নেই।\n\nনতুন রিমাইন্ডার সেট করতে বার্তা পাঠান (যেমন: "আজ বিকাল ৫টায় মিটিং রিমাইন্ডার")।'
                );
              } else {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  '📋 আপনার বর্তমানে কোনো পেন্ডিং রিমাইন্ডার নেই।\n\nনতুন রিমাইন্ডার সেট করতে বার্তা পাঠান (যেমন: "কাল সকাল ১০টায় মিটিং রিমাইন্ডার")।'
                );
              }
            } else {
              const headerTitle = isToday
                ? `📋 আজ আপনার *${reminders.length}টি* পেন্ডিং রিমাইন্ডার রয়েছে:`
                : `📋 আপনার মোট *${reminders.length}টি* পেন্ডিং রিমাইন্ডার রয়েছে:`;

              userReminderListContext.set(user._id.toString(), Date.now() + 15 * 60 * 1000);
              userExpenseContext.delete(user._id.toString());

              let text = `${headerTitle}\n\n`;
              reminders.forEach((r, idx) => {
                const dStr = r.date ? new Date(r.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                const timeStr = formatTime12Hour(r.time);
                text += `${idx + 1}. 📌 *${r.title}*\n   ⏰ সময়: ${timeStr} (${dStr})\n\n`;
              });
              text += `💡 *এডিট বা ডিলিট করতে:* নম্বর দিয়ে বলুন (যেমন: "১ নম্বর সময় ৫টায় দাও" বা "২ নম্বর ডিলিট করো")`;
              await sendMetaWhatsAppMessage(fromNumber, text.trim());
            }
            break;
          }

          case 'modify_reminder': {
            const data = aiResponse.data || {};
            const itemIndex = typeof data.index === 'number' ? data.index : undefined;
            const query = (data.searchQuery || '').trim();

            // If user did not specify new time or date yet:
            if (!data.time && !data.date && !data.newTitle) {
              let target: any = null;
              if (itemIndex !== undefined) {
                const pendingReminders = await Reminder.find({ userId: user._id, status: 'Pending' }).sort({ date: 1, time: 1 });
                if (itemIndex === -1 && pendingReminders.length > 0) {
                  target = pendingReminders[pendingReminders.length - 1];
                } else if (itemIndex >= 1 && itemIndex <= pendingReminders.length) {
                  target = pendingReminders[itemIndex - 1];
                }
              } else if (query && query !== 'জরুরি' && query.length >= 2) {
                target = await Reminder.findOne({
                  userId: user._id,
                  title: { $regex: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
                  status: { $ne: 'Cancelled' }
                }).sort({ date: 1, time: 1 });
              }

              if (target) {
                userReminderEditState.set(fromNumber, {
                  reminderId: target._id.toString(),
                  title: target.title,
                  expiresAt: Date.now() + 5 * 60 * 1000
                });
                const curTime = formatTime12Hour(target.time);
                const curDate = target.date ? new Date(target.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `✏️ আপনার *"${target.title}"* রিমাইন্ডারটির বর্তমান সময়: ${curTime} (${curDate})\n\nআপনি কোন নতুন সময় বা তারিখে দিতে চান লিখে পাঠান (যেমন: *"বিকাল ৫টায় দাও"*, *"কাল সকাল ১০টায় দাও"* ইত্যাদি)।`
                );
                break;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                `✏️ আপনি কোন রিমাইন্ডারটি এবং কী পরিবর্তন করতে চান বলুন (যেমন: *"১ নম্বরটা বিকাল ৫টায় দাও"* বা *"মিটিং কাল সকাল ১০টায় দাও"* ইত্যাদি)।`
              );
              break;
            }

            const updateFields: any = {};
            if (data.time) updateFields.time = data.time;
            if (data.date) updateFields.date = new Date(data.date);
            if (data.newTitle) updateFields.title = data.newTitle.trim();
            updateFields.status = 'Pending';

            let updatedReminder = null;

            if (itemIndex !== undefined) {
              const pendingReminders = await Reminder.find({ userId: user._id, status: 'Pending' }).sort({ date: 1, time: 1 });
              let target = null;
              if (itemIndex === -1 && pendingReminders.length > 0) {
                target = pendingReminders[pendingReminders.length - 1];
              } else if (itemIndex >= 1 && itemIndex <= pendingReminders.length) {
                target = pendingReminders[itemIndex - 1];
              }

              if (target) {
                updatedReminder = await Reminder.findByIdAndUpdate(target._id, updateFields, { new: true });
                if (updatedReminder) {
                  const dStr = updatedReminder.date ? new Date(updatedReminder.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                  const formattedTime = formatTime12Hour(updatedReminder.time);
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `✏️ আপনার ${itemIndex === -1 ? 'সর্বশেষ' : itemIndex + ' নম্বর'} রিমাইন্ডার "${updatedReminder.title}" সফলভাবে আপডেট করা হয়েছে!\n⏰ নতুন সময়: ${formattedTime} (${dStr})`
                  );
                  break;
                }
              } else {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `দুঃখিত, ${itemIndex} নম্বরে কোনো পেন্ডিং রিমাইন্ডার খুঁজে পাওয়া যায়নি।`
                );
                break;
              }
            }

            if (query && query !== 'জরুরি') {
              updatedReminder = await Reminder.findOneAndUpdate(
                {
                  userId: user._id,
                  title: { $regex: new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
                  status: { $ne: 'Cancelled' }
                },
                updateFields,
                { new: true }
              );

              if (updatedReminder) {
                const dStr = updatedReminder.date ? new Date(updatedReminder.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                const formattedTime = formatTime12Hour(updatedReminder.time);
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `✏️ "${updatedReminder.title}" রিমাইন্ডারটি সফলভাবে আপডেট করা হয়েছে!\n⏰ নতুন সময়: ${formattedTime} (${dStr})`
                );
              } else {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `দুঃখিত, "${query}" নামের কোনো রিমাইন্ডার খুঁজে পাওয়া যায়নি।`
                );
              }
            } else {
              // Try updating the latest pending reminder as fallback if only time/date was given
              const latestPending = await Reminder.findOne({ userId: user._id, status: 'Pending' }).sort({ createdAt: -1 });
              if (latestPending) {
                const updated = await Reminder.findByIdAndUpdate(latestPending._id, updateFields, { new: true });
                if (updated) {
                  const dStr = updated.date ? new Date(updated.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                  const formattedTime = formatTime12Hour(updated.time);
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `✏️ আপনার রিমাইন্ডার *"${updated.title}"* সফলভাবে আপডেট করা হয়েছে!\n⏰ নতুন সময়: ${formattedTime} (${dStr})`
                  );
                  break;
                }
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                'কোন রিমাইন্ডারটি এবং কী পরিবর্তন করতে চান তা উল্লেখ করুন (যেমন: "১ নম্বরটা বিকাল ৫টায় দাও" বা "মিটিং ৫টায় দাও")।'
              );
            }
            break;
          }

          case 'delete_all_reminders': {
            const hasExplicitReminder = /(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm)/i.test(cleanText);
            const hasAllWord = /(?:সব|সকল|all|sob|shob)/i.test(cleanText);

            // Safety Guard: NEVER delete all reminders on generic phrases without explicit reminder mention
            if (!hasExplicitReminder || !hasAllWord) {
              const expContext = userExpenseContext.get(user._id.toString());
              if (expContext && expContext.expiresAt > Date.now() && expContext.expenses.length > 0) {
                if (expContext.expenses.length === 1) {
                  const result = await deleteExpenseByIndex(user._id, expContext.targetDate, 1);
                  if (result) {
                    userExpenseContext.delete(user._id.toString());
                    const reply = buildExpenseDeletedMessage(
                      result.deletedExpense.title,
                      result.deletedExpense.amount,
                      result.dateTotal,
                      result.monthTotal,
                      expContext.dateLabelBn
                    );
                    await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
                    break;
                  }
                } else {
                  const choiceReply = buildExpenseDeleteChoiceMessage(expContext.expenses, expContext.dateLabelBn);
                  await sendMetaWhatsAppMessage(fromNumber, choiceReply);
                  break;
                }
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                '⚠️ আপনি কী ডিলিট করতে চান অনুগ্রহ করে স্পষ্ট করে বলুন (যেমন: "সব রিমাইন্ডার ডিলিট করো", "১ নম্বর রিমাইন্ডার ডিলিট করো" বা "১ নম্বর খরচ ডিলিট করো")।'
              );
              break;
            }

            const count = await Reminder.countDocuments({ userId: user._id });
            if (count === 0) {
              await sendMetaWhatsAppMessage(fromNumber, 'আপনার বর্তমানে কোনো রিমাইন্ডার সেভ করা নেই।');
            } else {
              await Reminder.deleteMany({ userId: user._id });
              await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার সব (${enToBnDigits(count)}টি) রিমাইন্ডার সফলভাবে মুছে ফেলা হয়েছে!`);
            }
            break;
          }

          case 'create_reminder':
            if (aiResponse.data) {
              const cleanTitle = (aiResponse.data.title || 'নতুন রিমাইন্ডার').trim();
              const customMsg = aiResponse.data.customMessage || aiResponse.data.description || '';

              // Safety Guard: If title or user message mentions expense/khoroc and no wake-up/alarm command, treat as expense query
              if (/(?:খরচ|khoroc|khoros|expense)/i.test(cleanTitle + ' ' + userMessage) && !/মনে|ডাক|তুলে|alarm|wake/i.test(userMessage)) {
                console.log(`[SafetyGuard] Redirecting misclassified expense query away from create_reminder: "${userMessage}"`);
                const summary = await getExpenseSummaryForDate(user._id, new Date(), 'আজকের');
                const budget = await getUserBudgetStatus(user._id, summary.monthTotal);
                const reply = buildDailyExpenseQueryMessage(summary.dateExpenses, summary.dateTotal, summary.monthTotal, 'আজকের', budget);
                await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
                break;
              }

              // Safety Guard: If title or user message is clearly asking for a reminder list
              if (
                /(?:reminder\s*list|reminders\s*list|রিমাইন্ডার\s*লিস্ট)/i.test(cleanTitle + ' ' + userMessage) ||
                /(?:^|\s)(?:list|লিস্ট)\s*(?:dau|daw|dao|dekhao|dekhaw|দাও|দেখাও|দেন|দিন)/i.test(userMessage) ||
                /(?:amar|আমার)\s*list\s*(?:dau|daw|dao|dekhao)/i.test(cleanTitle)
              ) {
                console.log(`[SafetyGuard] Redirecting misclassified list request away from create_reminder: "${userMessage}"`);
                const isToday = /(?:আজ|আজকে|আজকের|aj|ajke|ajker|today)/i.test(userMessage);
                const queryFilter: any = { userId: user._id, status: 'Pending' };
                if (isToday) {
                  const dhakaDateStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
                  const todayStart = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
                  const todayEnd = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);
                  queryFilter.date = { $gte: todayStart, $lte: todayEnd };
                }
                const reminders = await Reminder.find(queryFilter).sort({ date: 1, time: 1 });
                if (reminders.length === 0) {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    isToday ? '📋 আজ আপনার কোনো পেন্ডিং রিমাইন্ডার নেই।' : '📋 আপনার বর্তমানে কোনো পেন্ডিং রিমাইন্ডার নেই।'
                  );
                } else {
                  let text = `📋 আপনার মোট *${reminders.length}টি* পেন্ডিং রিমাইন্ডার রয়েছে:\n\n`;
                  reminders.forEach((r, idx) => {
                    const dStr = r.date ? new Date(r.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : '';
                    const timeStr = formatTime12Hour(r.time);
                    text += `${idx + 1}. 📌 *${r.title}*\n   ⏰ সময়: ${timeStr} (${dStr})\n\n`;
                  });
                  text += `💡 *এডিট বা ডিলিট করতে:* নম্বর দিয়ে বলুন (যেমন: "১ নম্বর সময় ৫টায় দাও" বা "২ নম্বর ডিলিট করো")`;
                  await sendMetaWhatsAppMessage(fromNumber, text.trim());
                }
                break;
              }

              const sendNow = !!aiResponse.data.sendNow;
              const rawAiDate = typeof aiResponse.data.date === 'string' ? aiResponse.data.date.trim() : '';
              const hasValidAiDate = /^\d{4}-\d{2}-\d{2}$/.test(rawAiDate);
              const reminderDate = hasValidAiDate
                ? (() => {
                    const [y, m, d] = rawAiDate.split('-').map(Number);
                    return new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
                  })()
                : new Date(aiResponse.data.date || new Date());

              // Trust Gemini's parsed time whenever it returns a valid HH:mm value.
              // Only fall back to local regex parser if Gemini omitted or returned an invalid time.
              const rawAiTime = typeof aiResponse.data.time === 'string' ? aiResponse.data.time.trim() : '';
              const aiTimeMatch = rawAiTime.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
              let reminderTime = aiTimeMatch
                ? `${aiTimeMatch[1].padStart(2, '0')}:${aiTimeMatch[2]}`
                : '';
              if (!reminderTime) {
                reminderTime = parseBengaliTime(cleanText) || '09:00';
              }
              let formattedTime = formatTime12Hour(reminderTime);

              // 1. Gather all target recipients (Multi-contact broadcast support)
              const resolvedRecipients: Array<{ name: string; phone: string }> = [];
              const notFoundNames: string[] = [];

              if (aiResponse.data.broadcastAll) {
                // Broadcast to all saved contacts
                const allContacts = await Contact.find({ userId: user._id, phone: { $exists: true, $ne: '' } });
                for (const c of allContacts) {
                  if (c.phone) {
                    const cleanP = c.phone.replace(/[\s\-\(\)]/g, '');
                    if (cleanP && !resolvedRecipients.some(r => r.phone === cleanP)) {
                      resolvedRecipients.push({ name: c.name, phone: cleanP });
                    }
                  }
                }

                if (resolvedRecipients.length === 0) {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    '⚠️ আপনার কনট্যাক্ট লিস্টে কোনো সংরক্ষিত নম্বর পাওয়া যায়নি। আগে কন্ট্যাক্ট সেভ করুন:\n"রনির নম্বর সেভ করো: 017XXXXXXXX"'
                  );
                  break;
                }
              } else {
                // Collect explicit phones
                const rawPhones: string[] = [];
                if (aiResponse.data.recipientPhone) rawPhones.push(aiResponse.data.recipientPhone);
                if (Array.isArray(aiResponse.data.recipientPhones)) {
                  rawPhones.push(...aiResponse.data.recipientPhones);
                }

                for (const p of rawPhones) {
                  const cleanP = p.replace(/[\s\-\(\)]/g, '');
                  if (cleanP && !resolvedRecipients.some(r => r.phone === cleanP)) {
                    resolvedRecipients.push({ name: cleanP, phone: cleanP });
                  }
                }

                // Collect names from recipientNames array or single recipientName
                const namesToLookup: string[] = [];
                if (Array.isArray(aiResponse.data.recipientNames)) {
                  namesToLookup.push(...aiResponse.data.recipientNames);
                } else if (aiResponse.data.recipientName) {
                  namesToLookup.push(...aiResponse.data.recipientName.split(/[,&]|\s+(?:and|ar|আর|ও|এবং)\s+/i));
                } else if (aiResponse.data.title?.includes('মেসেজ পাঠানো (')) {
                  const inTitle = aiResponse.data.title.match(/মেসেজ\s*পাঠানো\s*\(([^)]+)\)/)?.[1];
                  if (inTitle) namesToLookup.push(...inTitle.split(/[,&]|\s+(?:and|ar|আর|ও|এবং)\s+/i));
                }

                const relationAliases: string[][] = [
                  ['bou', 'bow', 'wife', 'বউ', 'স্ত্রী', 'সহধর্মিণী'],
                  ['ammu', 'amma', 'ma', 'maa', 'mom', 'mother', 'আম্মু', 'আম্মা', 'মা'],
                  ['abbu', 'abba', 'baba', 'dad', 'father', 'আব্বু', 'আব্বা', 'বাবা'],
                  ['bhai', 'vai', 'vaiya', 'bhaiya', 'brother', 'ভাই', 'ভাইয়া'],
                  ['bon', 'apu', 'apa', 'sister', 'বোন', 'আপু', 'আপা'],
                  ['boss', 'sir', 'বস', 'স্যার']
                ];

                for (const rawN of namesToLookup) {
                  const cleanedName = cleanPersonName(rawN).name;
                  if (!cleanedName || cleanedName.length < 2) continue;

                  const escapedName = cleanedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                  let matchedContact = await Contact.findOne({
                    userId: user._id,
                    $or: [
                      { name: { $regex: new RegExp(`^${escapedName}$`, 'i') } },
                      { nickname: { $regex: new RegExp(`^${escapedName}$`, 'i') } },
                      { name: { $regex: new RegExp(escapedName, 'i') } }
                    ]
                  });

                  // Fallback 1: Relation aliases (e.g. "bou" <-> "বউ" <-> "wife" <-> "স্ত্রী")
                  if (!matchedContact) {
                    const lowerClean = cleanedName.toLowerCase();
                    const aliasGroup = relationAliases.find((grp) => grp.includes(lowerClean));
                    if (aliasGroup) {
                      const aliasRegex = new RegExp(`^(?:${aliasGroup.join('|')})$`, 'i');
                      matchedContact = await Contact.findOne({
                        userId: user._id,
                        $or: [
                          { name: { $regex: aliasRegex } },
                          { nickname: { $regex: aliasRegex } }
                        ]
                      });
                    }
                  }

                  // Fallback 2: Multi-word token lookup (e.g., if a stray prefix still slipped in)
                  if (!matchedContact && cleanedName.includes(' ')) {
                    const tokens = cleanedName.split(/\s+/).filter((t) => t.length >= 2);
                    for (const tok of tokens) {
                      const escTok = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                      matchedContact = await Contact.findOne({
                        userId: user._id,
                        $or: [
                          { name: { $regex: new RegExp(`^${escTok}$`, 'i') } },
                          { nickname: { $regex: new RegExp(`^${escTok}$`, 'i') } }
                        ]
                      });
                      if (matchedContact) break;
                    }
                  }

                  if (matchedContact && matchedContact.phone) {
                    const cleanP = matchedContact.phone.replace(/[\s\-\(\)]/g, '');
                    if (cleanP && !resolvedRecipients.some(r => r.phone === cleanP)) {
                      resolvedRecipients.push({ name: matchedContact.name, phone: cleanP });
                    }
                  } else {
                    if (!notFoundNames.includes(cleanedName)) {
                      notFoundNames.push(cleanedName);
                    }
                  }
                }
              }

              // 2. If recipients were expected but none could be resolved:
              if (notFoundNames.length > 0 && resolvedRecipients.length === 0) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `⚠️ আপনার কনট্যাক্ট লিস্টে "${notFoundNames.join(', ')}" নামে কোনো নম্বর খুঁজে পাওয়া যায়নি।\n\n💡 আগে নম্বরটি সেভ করুন:\n"রনির নম্বর সেভ করো: 017XXXXXXXX"\nঅথবা সরাসরি নম্বর দিয়ে মেসেজ পাঠান (যেমন: "017XXXXXXXX নম্বরে মেসেজ দাও...")`
                );
                break;
              }

              // 3. If there are resolved recipients (Multi or Single Contact Message):
              if (resolvedRecipients.length > 0) {
                const senderName = user.name || 'আপনার পরিচিত জন';
                const senderNumber = user.whatsapp || user.mobile || '';

                // Check if message content qualifies as an allowed formal category for unregistered numbers
                const combinedText = `${cleanTitle || ''} ${customMsg || ''} ${cleanText || ''}`.toLowerCase();
                const isAllowedForUnregistered = /মিটিং|meeting|অ্যাপয়েন্টমেন্ট|appointment|অনুষ্ঠান|event|দাওয়াত|dawat|ইনভাইটেশন|invitation|কনফারেন্স|conference|বিয়ে|biye|সেমিনার|seminar|শুভেচ্ছা|wish|শুভ|ঈদ|eid|birthday|জন্মদিন/.test(combinedText);

                const allowedRecipients: Array<{ name: string; phone: string; isRegistered: boolean }> = [];
                const blockedRecipients: Array<{ name: string; phone: string }> = [];

                for (const target of resolvedRecipients) {
                  const cleanTargetPhone = target.phone.replace(/\D/g, '');
                  const shortTargetPhone = cleanTargetPhone.length > 10 ? cleanTargetPhone.slice(-10) : cleanTargetPhone;
                  const recipientUser = await User.findOne({
                    $or: [
                      { whatsapp: { $regex: new RegExp(shortTargetPhone + '$') } },
                      { mobile: { $regex: new RegExp(shortTargetPhone + '$') } }
                    ]
                  });

                  if (!recipientUser && !isAllowedForUnregistered) {
                    blockedRecipients.push(target);
                  } else {
                    allowedRecipients.push({ ...target, isRegistered: !!recipientUser });
                  }
                }

                // If all recipients are unregistered and message is NOT an allowed category (meeting/wish/event):
                if (allowedRecipients.length === 0 && blockedRecipients.length > 0) {
                  const blockedList = blockedRecipients.map(b => `*${b.name}* (${b.phone})`).join(', ');
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `⚠️ দুঃখিত! ${blockedList} নম্বরটি স্মৃতি লাইফে এখনও নিবন্ধিত (Registered) নয়।\n\nনিরাপত্তা ও অ্যান্টি-স্প্যাম পলিসি অনুযায়ী, অনিবন্ধিত নম্বরে শুধুমাত্র নির্ধারিত বার্তা (যেমন: মিটিং রিমাইন্ডার, শুভেচ্ছা বার্তা/উইশ বা অনুষ্ঠান) পাঠানো সম্ভব।\n\n💡 তাকে স্মৃতি লাইফে রেজিস্ট্রেশন করতে বলতে পারেন:\nhttps://smritilife.com/auth`
                  );
                  break;
                }

                const isWish = /(?:wish|শুভেচ্ছা|birthday|জন্মদিন|anniversary|বিবাহবার্ষিকী|ঈদ|eid|congrat|অভিনন্দন)/i.test(combinedText);
                let occasion = 'birthday';
                if (/বিবাহ|বার্ষিকী|anniversary/i.test(combinedText)) occasion = 'anniversary';
                else if (/ঈদ|eid/i.test(combinedText)) occasion = 'eid';
                else if (/নতুন\s*বছর|new\s*year/i.test(combinedText)) occasion = 'newyear';
                else if (/অভিনন্দন|congrat/i.test(combinedText)) occasion = 'congratulations';
                else if (/ভালোবাসা|love|valentine/i.test(combinedText)) occasion = 'love';
                const occasionTitle = getOccasionTitle(occasion);

                const isMeetingTarget = /মিটিং|meeting|অ্যাপয়েন্টমেন্ট|appointment|কনফারেন্স|conference/i.test(combinedText) || !!aiResponse.data.isMeeting || aiResponse.data.category === 'meeting';

                if (!isWish && isMeetingTarget) {
                  const extracted = extractMeetingTopic(cleanText, allowedRecipients.map(r => r.name));
                  const meetingTitle = extracted.title !== 'জরুরি মিটিং' ? extracted.title : (cleanTitle && !cleanTitle.startsWith('মেসেজ') ? cleanTitle : (customMsg || 'জরুরি মিটিং'));
                  const meetingDesc = extracted.cleanTopic && extracted.cleanTopic !== 'জরুরি মিটিং' ? extracted.cleanTopic : '';
                  const hostName = user.name || 'হোস্ট';
                  const hostPhone = user.whatsapp || user.mobile || fromNumber;

                  const participantsData = allowedRecipients.map(r => ({
                    name: r.name,
                    phone: r.phone,
                    invited: true,
                    preReminderSent: false,
                    finalReminderSent: false,
                    status: 'invited' as const
                  }));

                  await Reminder.create({
                    userId: user._id,
                    title: meetingTitle,
                    description: meetingDesc,
                    date: reminderDate,
                    time: reminderTime,
                    priority: 'High',
                    category: 'meeting',
                    repeat: 'Once',
                    status: 'Pending',
                    isMeeting: true,
                    hostName,
                    hostPhone,
                    preReminderMinutes: 20,
                    participants: participantsData
                  });

                  for (const p of allowedRecipients) {
                    await sendMeetingInvitation(
                      hostName,
                      hostPhone,
                      {
                        title: meetingTitle,
                        date: reminderDate,
                        time: reminderTime,
                        description: meetingDesc
                      },
                      p
                    );
                  }

                  const displayTime = formatTime12Hour(reminderTime);
                  const displayDate = reminderDate.toLocaleDateString('bn-BD', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'Asia/Dhaka'
                  });

                  let hostConfirm = `✅ আপনার মিটিং রিমাইন্ডার ও ইনভিটেশন সফলভাবে সেট করা হয়েছে!\n\n📌 *বিষয়:* ${meetingTitle}\n🕒 *সময়:* ${displayTime}\n📅 *তারিখ:* ${displayDate}\n👤 *হোস্ট:* ${hostName}\n\n👥 *অংশগ্রহণকারী (${allowedRecipients.length} জন):*\n`;
                  allowedRecipients.forEach((r, idx) => {
                    hostConfirm += `${idx + 1}. 👤 *${r.name}* (${r.phone})\n`;
                  });

                  hostConfirm += `\n📩 সকল অংশগ্রহণকারীকে এখনই ইনভিটেশন পাঠানো হয়েছে।\n⏳ মিটিং শুরুর ২০ মিনিট পূর্বে একটি জেন্টল রিমাইন্ডার এবং নির্ধারিত সময়ে ফাইনাল রিমাইন্ডার উভয় পক্ষকে পাঠানো হবে।`;

                  if (notFoundNames.length > 0) {
                    hostConfirm += `\n\n⚠️ দ্রষ্টব্য: "${notFoundNames.join(', ')}" নামে কোনো নম্বর আপনার কন্ট্যাক্ট লিস্টে পাওয়া যায়নি।`;
                  }

                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${hostConfirm}` : hostConfirm
                  );
                  break;
                }

                let firstSmartCardId = '';

                for (const target of allowedRecipients) {
                  if (isWish) {
                    const smartCardId = Math.random().toString(36).substring(2, 12) + Date.now().toString(36);
                    if (!firstSmartCardId) firstSmartCardId = smartCardId;

                    let scheduledAt = new Date();
                    if (!sendNow) {
                      const bdIso = `${reminderDate.toISOString().split('T')[0]}T${reminderTime}:00+06:00`;
                      const parsedDate = new Date(bdIso);
                      if (!isNaN(parsedDate.getTime())) scheduledAt = parsedDate;
                    }

                    const newWish = await Wish.create({
                      userId: user._id,
                      recipientName: target.name,
                      recipientContact: target.phone,
                      occasion,
                      message: customMsg || `শুভ জন্মদিন ${target.name}! আপনার জীবন আনন্দময় হোক।`,
                      isSmartCard: true,
                      smartCardId,
                      cardData: {
                        image: getOccasionImageUrl(occasion),
                        title: occasionTitle,
                        senderName: user.name || 'আপনার শুভাকাঙ্ক্ষী',
                        animation: 'envelope'
                      },
                      scheduledAt,
                      deliveryMethod: ['WhatsApp'],
                      status: sendNow ? 'Sent' : 'Scheduled'
                    });

                    if (sendNow) {
                      await deliverWishCard(newWish, user.name || 'আপনার শুভাকাঙ্ক্ষী', user.whatsapp || user.mobile);
                    }
                  } else {
                    // Regular contact message (meeting / notification)
                    if (sendNow && customMsg) {
                      let promoSection = '';
                      if (!target.isRegistered) {
                        promoSection = `\n\n✨ আপনিও কি স্মৃতি লাইফ (Smriti Life) ব্যবহার করে স্বয়ংক্রিয় রিমাইন্ডার ও বার্তা পাঠাতে চান?\nরেজিস্ট্রেশন করুন: https://smritilife.com/auth`;
                      }
                      const thirdPartyAlert = `🔔 আসসালামু আলাইকুম!\n\n${senderName} (${senderNumber}) আপনাকে একটি বার্তা পাঠিয়েছেন:\n\n💬 "${customMsg}"\n\n(বার্তাটি স্মৃতি লাইফ প্ল্যাটফর্মের মাধ্যমে স্বয়ংক্রিয়ভাবে প্রেরিত)${promoSection}`;
                      await sendMetaWhatsAppMessage(target.phone, thirdPartyAlert);
                    }

                    await Reminder.create({
                      userId: user._id,
                      title: `মেসেজ পাঠানো (${target.name})`,
                      description: customMsg,
                      recipientPhone: target.phone,
                      date: reminderDate,
                      time: reminderTime,
                      priority: 'Medium',
                      category: isAllowedForUnregistered ? 'meeting' : 'message',
                      repeat: 'Once',
                      status: sendNow ? 'Completed' : 'Pending'
                    });
                  }
                }

                // Compose confirmation message to sender
                const count = allowedRecipients.length;
                let replyMsg = '';
                if (isWish) {
                  if (sendNow) {
                    replyMsg = `🎉 আপনার কনট্যাক্ট লিস্ট থেকে ${count} জনকে এখনই ${occasionTitle} কার্ড ও বার্তাটি সফলভাবে পাঠিয়ে দেওয়া হয়েছে:\n\n`;
                  } else {
                    replyMsg = `🎉 আপনার কনট্যাক্ট লিস্ট থেকে ${count} জনকে সময় ${formattedTime}-এ ${occasionTitle} কার্ড পাঠানোর শিডিউল সেট করা হয়েছে:\n\n`;
                  }
                } else {
                  if (sendNow) {
                    replyMsg = `✅ আপনার কনট্যাক্ট লিস্ট থেকে ${count} জনকে এখনই বার্তাটি সফলভাবে পাঠিয়ে দেওয়া হয়েছে:\n\n`;
                  } else {
                    replyMsg = `✅ আপনার কনট্যাক্ট লিস্ট থেকে ${count} জনকে সময় ${formattedTime}-এ বার্তা পাঠানোর শিডিউল সেট করা হয়েছে:\n\n`;
                  }
                }

                allowedRecipients.forEach((r, idx) => {
                  replyMsg += `${idx + 1}. 👤 *${r.name}* (${r.phone})${r.isRegistered ? ' [স্মৃতি ইউজার]' : ''}\n`;
                });

                if (isWish && firstSmartCardId) {
                  replyMsg += `\n💌 স্মার্ট কার্ড লিংক: https://smritilife.com/w/${firstSmartCardId}`;
                }
                if (customMsg) {
                  replyMsg += `\n💬 বার্তা: "${customMsg}"`;
                }

                if (blockedRecipients.length > 0) {
                  const blockedNames = blockedRecipients.map(b => `${b.name} (${b.phone})`).join(', ');
                  replyMsg += `\n\n⚠️ দ্রষ্টব্য: ${blockedNames} নম্বরটি স্মৃতি লাইফে নিবন্ধিত না থাকায় বার্তা পাঠানো যায়নি (অনিবন্ধিত নম্বরে শুধুমাত্র মিটিং ও শুভেচ্ছা বার্তা অনুমোদিত)।`;
                }

                if (notFoundNames.length > 0) {
                  replyMsg += `\n\n⚠️ দ্রষ্টব্য: "${notFoundNames.join(', ')}" নামে কোনো নম্বর আপনার কন্ট্যাক্ট লিস্টে পাওয়া যায়নি।`;
                }

                await sendMetaWhatsAppMessage(fromNumber, replyMsg.trim());
              } else {
                // 4. Regular self-reminder
                const isMedicine = aiResponse.data.category === 'medicine' || 
                                   /ওষুধ|ঔষধ|মেডিসিন|tablet|medicine|capsule|নাপা|গ্যাস্ট্রিক|প্যারাসিটামল|প্রেসার|ডায়াবেটিস/i.test(cleanTitle) ||
                                   /ওষুধ|ঔষধ|মেডিসিন|tablet|medicine|capsule|নাপা|গ্যাস্ট্রিক|প্যারাসিটামল|প্রেসার|ডায়াবেটিস/i.test(customMsg || '') ||
                                   /ওষুধ|ঔষধ|মেডিসিন|tablet|medicine|capsule|নাপা|গ্যাস্ট্রিক|প্যারাসিটামল|প্রেসার|ডায়াবেটিস/i.test(cleanText);

                // Trust Gemini's explicit repeat decision ("Once" | "Daily" | "Weekly" | "Monthly") first!
                // NEVER force medicine or wake-up reminders to "Daily" unless the user explicitly asked for daily recurrence.
                const validRepeats = ['Once', 'Daily', 'Weekly', 'Monthly'];
                const aiRepeat = typeof aiResponse.data.repeat === 'string' && validRepeats.includes(aiResponse.data.repeat)
                  ? aiResponse.data.repeat
                  : null;

                let finalRepeat: string;
                if (aiRepeat) {
                  finalRepeat = aiRepeat;
                } else {
                  const isMonthlyFallback = /প্রতি\s*মাসের?|প্রতিমাস|মাসিক|monthly|every\s*month|poti\s*mas|proti\s*mas|poti\s*mash|proti\s*mash/i.test(cleanText);
                  const isWeeklyFallback = /প্রতি\s*সপ্তাহ|সাপ্তাহিক|weekly|every\s*week|protisoptaho|proti\s*shoptaho/i.test(cleanText);
                  const isDailyFallback = /প্রতিদিন|দৈনিক|রোজ|রোজই|daily|everyday|every\s*day|protidin|potidin|roj|sob\s*din|shob\s*din/i.test(cleanText);
                  finalRepeat = isMonthlyFallback ? 'Monthly' : (isWeeklyFallback ? 'Weekly' : (isDailyFallback ? 'Daily' : 'Once'));
                }

                const isMonthly = finalRepeat === 'Monthly';
                const isWeekly = finalRepeat === 'Weekly';
                const isDaily = finalRepeat === 'Daily';

                const isSehri = /সেহরি|সাহরি|সেহেরি|সাহেরি|রোজা|রমজান|sehri|sahari|seheri|saheri|romjan|ramadan/i.test(cleanTitle) ||
                                /সেহরি|সাহরি|সেহেরি|সাহেরি|রোজা|রমজান|sehri|sahari|seheri|saheri|romjan|ramadan/i.test(cleanText);

                const isWakeup = isSehri || aiResponse.data.category === 'wakeup' || aiResponse.data.category === 'alarm' || /ঘুম|ঘুমের|ঘুমিয়ে|ঘুমাবো|ঘুমাব|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|ডেকে|ডাকা|ডেকে দিও|ডেকে দাও|ডাকবা|উঠাবা|ঘুম ভাঙা|ঘুম ভাঙ্গানি/i.test(cleanTitle) || /ঘুম|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|ডেকে|ঘুম ভাঙা/i.test(cleanText);
                const finalCategory = isMedicine ? 'medicine' : (isWakeup ? 'wakeup' : (aiResponse.data.category || 'General'));

                let finalTitle = cleanTitle;
                if (isSehri && (!finalTitle || /^(সেহরি|সাহরি|রমজান|romjan|sahari|sehri)$/i.test(finalTitle.trim()) || finalTitle.length < 5)) {
                  finalTitle = 'সেহরির জন্য ঘুম থেকে ওঠা 🌙';
                }

                // Default Sehri time to 04:00 AM if no time was explicitly mentioned
                if (isSehri && reminderTime === '10:00' && !cleanText.match(/\b(?:10|১০|দশ)\b/)) {
                  reminderTime = '04:00';
                  formattedTime = '04:00 AM';
                } else if (isWakeup && (reminderTime === '10:00' || reminderTime === '09:00') && !cleanText.match(/\b(?:10|১০|দশ|9|৯|নয়|নয়)\b/)) {
                  reminderTime = '07:00';
                  formattedTime = '07:00 AM';
                }

                // 1. Detect if user explicitly stated a date, day of week, or relative day/duration in their text
                const hasDateOrDay = hasExplicitDateOrDay(cleanText);

                // 2. If no date/day/duration was mentioned, and it's a one-time general reminder (not recurring, not alarm/sehri, not immediate send):
                if (!hasDateOrDay && finalRepeat === 'Once' && !isWakeup && !isSehri && !sendNow && !aiResponse.data?.relativeMinutes) {
                  userPendingReminderState.set(user._id.toString(), {
                    title: finalTitle,
                    time: reminderTime,
                    formattedTime,
                    category: finalCategory,
                    customMessage: customMsg,
                    expiresAt: Date.now() + 15 * 60 * 1000
                  });

                  const isEng = isPureEnglishText(cleanText);
                  const askDateMsg = isEng
                    ? `⏰ Got it! The time is set to *${formattedTime}* for: *"${finalTitle}"*.\n\n📅 Which date or day would you like to set this reminder for?\n(e.g., *Today*, *Tomorrow*, *Next Sunday*, or *18 October*)`
                    : `⏰ আপনার *"${finalTitle}"* রিমাইন্ডারের সময় *${formattedTime}* পেয়েছি।\n\n📅 কিন্তু আপনি এটি **কোন দিন বা কোন বারে** সেট করতে চান?\n(যেমন লিখে জানান: *আজকে*, *আগামীকাল*, *আগামী রবিবার*, বা *১৮ তারিখ*)`;

                  await sendMetaWhatsAppMessage(fromNumber, askDateMsg);
                  break;
                }

                // 3. Trust Gemini's valid YYYY-MM-DD date first; only fall back to local parser if missing
                let calculatedDate = hasValidAiDate
                  ? reminderDate
                  : (hasDateOrDay ? parseRelativeDate(cleanText, reminderTime) : reminderDate);

                if (isMonthly) {
                  const bnToEnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
                  const textNormalized = cleanText.replace(/[০-৯]/g, (m) => bnToEnMap[m] || m);
                  const dayMatch = textNormalized.match(/(?:প্রতি\s*মাসের?|poti\s*mas(?:[\s_]*ar)?|proti\s*mas(?:[\s_]*er)?)\s*(\d{1,2})\s*(?:তারিখ|তারিখে|tarik|tarikh|date)?/i) ||
                                   textNormalized.match(/\b(\d{1,2})\s*(?:তারিখ|তারিখে|tarik|tarikh)\b/i);

                  const now = new Date();
                  const dhakaStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
                  const [curYear, curMonth, curDay] = dhakaStr.split('-').map(Number);

                  let targetDay = dayMatch ? parseInt(dayMatch[1], 10) : (reminderDate.getDate() || 1);
                  if (targetDay < 1 || targetDay > 31) targetDay = 1;

                  let targetMonth = curMonth - 1; // 0-indexed in JS Date
                  let targetYear = curYear;

                  // If this month's target day has already passed today, start from next month
                  if (targetDay < curDay) {
                    targetMonth += 1;
                    if (targetMonth > 11) {
                      targetMonth = 0;
                      targetYear += 1;
                    }
                  }

                  calculatedDate = new Date(Date.UTC(targetYear, targetMonth, targetDay, 0, 0, 0));
                }

                const isMeeting = /মিটিং|meeting|অ্যাপয়েন্টমেন্ট|appointment|ইন্টারভিউ|interview|ক্লায়েন্ট|client|কনফারেন্স|conference|সেমিনার|seminar|জুম|zoom|গুগল মিট|google meet|meet/i.test(`${finalTitle || ''} ${customMsg || ''} ${cleanText || ''}`);
                const preMins = isMeeting ? 20 : 0;

                await Reminder.create({
                  userId: user._id,
                  title: finalTitle,
                  description: customMsg,
                  date: calculatedDate,
                  time: reminderTime,
                  priority: 'Medium',
                  category: isMeeting ? 'meeting' : finalCategory,
                  repeat: finalRepeat,
                  status: 'Pending',
                  isAlarm: isWakeup,
                  preReminderMinutes: preMins
                });

                let reply = '';
                if (isSehri) {
                  const repeatStr = finalRepeat === 'Daily' ? 'প্রতিদিন ' : '';
                  reply = `🌙🔔 আপনার সেহরি ওয়েক-আপ অ্যালার্ম "${finalTitle}" ${repeatStr}ভোর ${formattedTime}-এ সফলভাবে সেট করা হয়েছে! নির্ধারিত সময়ে আপনাকে ঘুম থেকে তোলার জন্য উচ্চশব্দে রিং অ্যালার্ম বাজবে।`;
                } else {
                  const icon = isMedicine ? '💊' : (isWakeup ? '⏰🔔' : '⏰');
                  let repeatStr = '';
                  let dateInfo = '';

                  if (finalRepeat === 'Daily') {
                    repeatStr = 'প্রতিদিন ';
                  } else if (finalRepeat === 'Weekly') {
                    const weekdayName = calculatedDate.toLocaleDateString('bn-BD', { weekday: 'long', timeZone: 'Asia/Dhaka' });
                    repeatStr = `প্রতি সপ্তাহে (${weekdayName}) `;
                  } else if (finalRepeat === 'Monthly') {
                    const dNum = calculatedDate.getDate();
                    const dBn = dNum.toString().replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[parseInt(d, 10)]);
                    repeatStr = `প্রতি মাসের ${dBn} তারিখে `;
                    const firstDateBn = calculatedDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
                    dateInfo = `\n📅 *প্রথম রিমাইন্ডার:* ${firstDateBn}\n\n💡 স্মৃতি প্রতি মাসের নির্ধারিত তারিখে স্বয়ংক্রিয়ভাবে আপনাকে মনে করিয়ে দেবে।`;
                  } else {
                    const dateBn = calculatedDate.toLocaleDateString('bn-BD', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'Asia/Dhaka'
                    });
                    dateInfo = `\n📅 *তারিখ:* ${dateBn}`;
                  }

                  reply = `${icon} আপনার ${isMedicine ? 'ওষুধের ' : (isWakeup ? 'ওয়েক-আপ অ্যালার্ম ' : '')}রিমাইন্ডার *"${finalTitle}"* ${repeatStr}সময় *${formattedTime}*-এ সফলভাবে সেট করা হয়েছে!${dateInfo}`;
                  if (isMeeting) {
                    reply += `\n\n💡 *মিটিং নোটিস:* মিটিং শুরুর ২০ মিনিট আগে আপনাকে একটি জেন্টল প্রি-রিমাইন্ডার দেওয়া হবে।`;
                  }
                }

                await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
              }
            }
            break;

          case 'cancel_meeting': {
            let query: any = {
              userId: user._id,
              status: 'Pending',
              $or: [
                { isMeeting: true },
                { category: 'meeting' },
                { title: /(?:মিটিং|meeting)/i }
              ]
            };
            if (aiResponse.data?.time) {
              query.time = aiResponse.data.time;
            }

            let meetingToCancel = await Reminder.findOne(query).sort({ date: 1, time: 1 });
            if (!meetingToCancel) {
              meetingToCancel = await Reminder.findOne({
                userId: user._id,
                status: 'Pending',
                $or: [
                  { isMeeting: true },
                  { category: 'meeting' },
                  { title: /(?:মিটিং|meeting)/i }
                ]
              }).sort({ date: 1, time: 1 });
            }

            if (meetingToCancel) {
              meetingToCancel.status = 'Cancelled';
              await meetingToCancel.save();

              const displayTime = formatTime12Hour(meetingToCancel.time);
              const hostDisplayName = meetingToCancel.hostName || user.name || 'হোস্ট';

              const participantNamesList: string[] = [];
              if (meetingToCancel.participants && meetingToCancel.participants.length > 0) {
                for (const p of meetingToCancel.participants) {
                  await sendMeetingCancellationNotice(hostDisplayName, meetingToCancel, p);
                  participantNamesList.push(p.name);
                }
              }

              let cancelReply = `✅ আপনার *"${meetingToCancel.title}"* (${displayTime}) মিটিংটি বাতিল করা হয়েছে!`;
              if (participantNamesList.length > 0) {
                cancelReply += `\n\n📩 অংশগ্রহণকারী (${participantNamesList.join(', ')})-দের হোয়াটসঅ্যাপে মিটিং বাতিলের নোটিশ পাঠিয়ে দেওয়া হয়েছে।`;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${cancelReply}` : cancelReply
              );
              break;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                '⚠️ দুঃখিত, আপনার বর্তমানে বাতিল করার মতো কোনো পেন্ডিং মিটিং শিডিউল পাওয়া যায়নি।'
              );
              break;
            }
          }

          case 'reschedule_meeting': {
            let query: any = {
              userId: user._id,
              status: 'Pending',
              $or: [
                { isMeeting: true },
                { category: 'meeting' },
                { title: /(?:মিটিং|meeting)/i }
              ]
            };
            if (aiResponse.data?.oldTime) {
              query.time = aiResponse.data.oldTime;
            }

            let meetingToReschedule = await Reminder.findOne(query).sort({ date: 1, time: 1 });
            if (!meetingToReschedule) {
              meetingToReschedule = await Reminder.findOne({
                userId: user._id,
                status: 'Pending',
                $or: [
                  { isMeeting: true },
                  { category: 'meeting' },
                  { title: /(?:মিটিং|meeting)/i }
                ]
              }).sort({ date: 1, time: 1 });
            }

            if (meetingToReschedule) {
              const oldTime = meetingToReschedule.time;
              const newTime = aiResponse.data?.newTime || '15:00';
              meetingToReschedule.time = newTime;
              meetingToReschedule.isPreReminderSent = false;
              meetingToReschedule.preReminderDispatchedDate = undefined;
              meetingToReschedule.lastDispatchedDate = undefined;
              await meetingToReschedule.save();

              const oldDisplayTime = formatTime12Hour(oldTime);
              const newDisplayTime = formatTime12Hour(newTime);
              const hostDisplayName = meetingToReschedule.hostName || user.name || 'হোস্ট';

              const participantNamesList: string[] = [];
              if (meetingToReschedule.participants && meetingToReschedule.participants.length > 0) {
                for (const p of meetingToReschedule.participants) {
                  await sendMeetingRescheduledNotice(hostDisplayName, meetingToReschedule, p, oldTime, newTime);
                  participantNamesList.push(p.name);
                }
              }

              let reschedReply = `✅ আপনার *"${meetingToReschedule.title}"* মিটিংটি সফলভাবে *${newDisplayTime}*-এ রিশিডিউল করা হয়েছে! (পূর্ববর্তী সময়: ${oldDisplayTime})`;
              if (participantNamesList.length > 0) {
                reschedReply += `\n\n📩 অংশগ্রহণকারী (${participantNamesList.join(', ')})-দের পরিবর্তিত নতুন সময়ের আপডেট মেসেজ পাঠানো হয়েছে।\n⏳ মিটিং শুরুর ২০ মিনিট পূর্বে সকলকে জেন্টল রিমাইন্ডার দেওয়া হবে।`;
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reschedReply}` : reschedReply
              );
              break;
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                '⚠️ দুঃখিত, রিশিডিউল করার মতো কোনো পেন্ডিং মিটিং পাওয়া যায়নি।'
              );
              break;
            }
          }

          case 'cancel_reminder':
          case 'delete_reminder': {
            const data = aiResponse.data || {};
            const itemIndex = typeof data.index === 'number' ? data.index : extractDeleteTargetIndex(cleanText);
            const query = (data.searchQuery || '').trim();
            const cleanQuery = query
              .replace(/(?:আমার|amr|amar|রিমাইন্ডার(?:ের)?|reminder|এর|র|টা|টি|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে)/gi, '')
              .trim();

            const hasExplicitRemWord = /(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|সেহরি|সাহরি|রোজা)/i.test(cleanText);
            const remListExpiresAt = userReminderListContext.get(user._id.toString()) || 0;
            const isRemListActive = remListExpiresAt > Date.now();
            const expContext = userExpenseContext.get(user._id.toString());
            const isExpActive = !!(expContext && expContext.expiresAt > Date.now() && expContext.expenses.length > 0);

            let reminderToDelete: any = null;

            if (itemIndex !== undefined) {
              // SAFETY PRIORITY: If user did NOT explicitly say "reminder"/"রিমাইন্ডার" and is in active Expense context (or hasn't opened reminder list), check Expense deletion FIRST!
              if (!hasExplicitRemWord && (isExpActive || !isRemListActive)) {
                const targetDate = expContext?.targetDate || new Date();
                const dateLabel = expContext?.dateLabelBn || 'আজকের';
                const expRes = await deleteExpenseByIndex(user._id, targetDate, itemIndex);
                if (expRes) {
                  if (expRes.remainingCount > 0) {
                    userExpenseContext.set(user._id.toString(), {
                      targetDate,
                      dateLabelBn: dateLabel,
                      expenses: expRes.remainingExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                      expiresAt: Date.now() + 15 * 60 * 1000
                    });
                  } else {
                    userExpenseContext.delete(user._id.toString());
                  }
                  const reply = buildExpenseDeletedMessage(
                    expRes.deletedExpense.title,
                    expRes.deletedExpense.amount,
                    expRes.dateTotal,
                    expRes.monthTotal,
                    dateLabel,
                    expRes.remainingExpenses
                  );
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
                  );
                  break;
                }
              }

              // 1. Try pending reminders first
              let remindersList = await Reminder.find({ userId: user._id, status: 'Pending' }).sort({ date: 1, time: 1 });
              if (remindersList.length === 0) {
                // Fallback to all reminders
                remindersList = await Reminder.find({ userId: user._id }).sort({ date: 1, time: 1 });
              }

              if (itemIndex === -1 && remindersList.length > 0) {
                reminderToDelete = remindersList[remindersList.length - 1];
              } else if (itemIndex >= 1 && itemIndex <= remindersList.length) {
                reminderToDelete = remindersList[itemIndex - 1];
              }

              if (reminderToDelete) {
                await Reminder.findByIdAndDelete(reminderToDelete._id);
                // If it's a medicine reminder with multiple slot entries, clean them all up
                if (reminderToDelete.category === 'medicine' && reminderToDelete.medicineRoutine) {
                  await Reminder.deleteMany({
                    userId: user._id,
                    category: 'medicine',
                    medicineRoutine: reminderToDelete.medicineRoutine
                  });
                }

                const remDelMsg = `🗑️ আপনার ${itemIndex === -1 ? 'সর্বশেষ' : enToBnDigits(itemIndex) + ' নম্বর'} রিমাইন্ডার "${reminderToDelete.title}" সফলভাবে ডিলিট করা হয়েছে!`;
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${remDelMsg}` : remDelMsg
                );
                break;
              } else {
                // Check if user was referring to document by index
                const docToDelete = await UserDocument.findOne({ userId: user._id }).sort({ createdAt: -1 });
                if (docToDelete && (itemIndex === 1 || itemIndex === -1)) {
                  await UserDocument.findByIdAndDelete(docToDelete._id);
                  await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার ডকুমেন্ট "${docToDelete.title}" সফলভাবে ডিলিট করা হয়েছে!`);
                  break;
                }

                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `দুঃখিত, ${enToBnDigits(itemIndex)} নম্বরে কোনো রিমাইন্ডার বা তথ্য পাওয়া যায়নি।`
                );
                break;
              }
            }

            if (cleanQuery || query) {
              const targetQ = cleanQuery || query;
              const searchRegex = new RegExp(targetQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

              // 1. Search in Reminders (including medicines array)
              reminderToDelete = await Reminder.findOneAndDelete({
                userId: user._id,
                $or: [
                  { title: searchRegex },
                  { description: searchRegex },
                  { 'medicines.name': searchRegex },
                  { category: searchRegex }
                ]
              });

              if (reminderToDelete) {
                if (reminderToDelete.category === 'medicine' && reminderToDelete.medicineRoutine) {
                  await Reminder.deleteMany({
                    userId: user._id,
                    category: 'medicine',
                    medicineRoutine: reminderToDelete.medicineRoutine
                  });
                }
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ "${reminderToDelete.title}" রিমাইন্ডারটি সফলভাবে ডিলিট করা হয়েছে।`);
                break;
              }

              // 2. Check if query was referring to Document
              const docToDelete = await UserDocument.findOneAndDelete({
                userId: user._id,
                $or: [
                  { title: searchRegex },
                  { category: searchRegex },
                  { fileName: searchRegex },
                  { notes: searchRegex }
                ]
              });
              if (docToDelete) {
                try {
                  if (docToDelete.fileUrl) {
                    const diskPath = path.join(__dirname, '../../uploads/documents', path.basename(docToDelete.fileUrl));
                    if (fs.existsSync(diskPath)) {
                      await fs.promises.unlink(diskPath);
                    }
                  }
                } catch (e) {}
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ ডকুমেন্ট ভল্ট থেকে "${docToDelete.title}" সফলভাবে ডিলিট করা হয়েছে!`);
                break;
              }

              // 3. Check if query matches Note
              const noteToDelete = await Note.findOneAndDelete({
                userId: user._id,
                $or: [
                  { title: searchRegex },
                  { content: searchRegex }
                ]
              });
              if (noteToDelete) {
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার নোট "${noteToDelete.title}" সফলভাবে মুছে ফেলা হয়েছে!`);
                break;
              }

              // 4. Check if query matches Expense
              const expResult = await deleteExpenseByTitle(user._id, new Date(), targetQ);
              if (expResult) {
                const reply = buildExpenseDeletedMessage(
                  expResult.deletedExpense.title,
                  expResult.deletedExpense.amount,
                  expResult.dateTotal,
                  expResult.monthTotal,
                  'আজকের'
                );
                await sendMetaWhatsAppMessage(
                fromNumber,
                (isVoiceNote && voiceTranscribedText) ? `🎤 _"${voiceTranscribedText}"_\n\n${reply}` : reply
              );
                break;
              }

              // 5. Check if query matches Contact
              const conToDelete = await Contact.findOneAndDelete({
                userId: user._id,
                name: searchRegex
              });
              if (conToDelete) {
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ কনট্যাক্ট লিস্ট থেকে "${conToDelete.name}" সফলভাবে মুছে ফেলা হয়েছে।`);
                break;
              }

              await sendMetaWhatsAppMessage(fromNumber, `দুঃখিত, "${targetQ}" সম্পর্কিত কোনো রিমাইন্ডার বা তথ্য খুঁজে পাওয়া যায়নি।`);
            } else {
              // Delete most recent reminder as fallback if user just said "ডিলিট করো"
              const latestRem = await Reminder.findOneAndDelete({ userId: user._id }).sort({ createdAt: -1 });
              if (latestRem) {
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার সর্বশেষ রিমাইন্ডার "${latestRem.title}" সফলভাবে ডিলিট করা হয়েছে।`);
              } else {
                await sendMetaWhatsAppMessage(fromNumber, 'কোন রিমাইন্ডারটি ডিলিট করতে চান তার নম্বর বা নাম উল্লেখ করুন (যেমন: "১ নম্বরটা ডিলিট করো")।');
              }
            }
            break;
          }

          case 'delete_document': {
            const data = aiResponse.data || {};
            const itemIndex = typeof data.index === 'number' ? data.index : undefined;
            const query = (data.searchQuery || '').trim();
            const cleanQuery = query
              .replace(/(?:আমার|amr|amar|ডকুমেন্ট|document|প্রেসক্রিপশন|prescription|রিপোর্ট|report|ফাইল|file|ভল্ট|vault|সার্টিফিকেট|certificate|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে|এর|র|টা|টি)/gi, '')
              .trim();

            let docToDelete: any = null;

            if (itemIndex !== undefined) {
              const allDocs = await UserDocument.find({ userId: user._id }).sort({ createdAt: -1 });
              if (itemIndex === -1 && allDocs.length > 0) {
                docToDelete = allDocs[allDocs.length - 1];
              } else if (itemIndex >= 1 && itemIndex <= allDocs.length) {
                docToDelete = allDocs[itemIndex - 1];
              }
            }

            if (!docToDelete && (cleanQuery || query)) {
              const targetQ = cleanQuery || query;
              const searchRegex = new RegExp(targetQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
              docToDelete = await UserDocument.findOne({
                userId: user._id,
                $or: [
                  { title: searchRegex },
                  { category: searchRegex },
                  { fileName: searchRegex },
                  { notes: searchRegex }
                ]
              }).sort({ createdAt: -1 });

              if (!docToDelete) {
                const matchRes = await findMatchingDocumentWithVersion(user._id.toString(), targetQ);
                if (matchRes && matchRes.doc) {
                  docToDelete = matchRes.doc;
                }
              }
            }

            if (!docToDelete) {
              // Fallback to latest uploaded document
              docToDelete = await UserDocument.findOne({ userId: user._id }).sort({ createdAt: -1 });
            }

            if (docToDelete) {
              await UserDocument.findByIdAndDelete(docToDelete._id);
              try {
                if (docToDelete.fileUrl) {
                  const diskPath = path.join(__dirname, '../../uploads/documents', path.basename(docToDelete.fileUrl));
                  if (fs.existsSync(diskPath)) {
                    await fs.promises.unlink(diskPath);
                  }
                }
              } catch (e) {
                console.warn('Could not delete document file from disk:', e);
              }

              await sendMetaWhatsAppMessage(
                fromNumber,
                `🗑️ ডকুমেন্ট ভল্ট থেকে আপনার "${docToDelete.title}" সফলভাবে ডিলিট করা হয়েছে!`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `দুঃখিত, ${query ? `"${query}" নামের` : ''} কোনো সংরক্ষিত ডকুমেন্ট খুঁজে পাওয়া যায়নি।`
              );
            }
            break;
          }

          case 'delete_contact': {
            const data = aiResponse.data || {};
            const itemIndex = typeof data.index === 'number' ? data.index : undefined;
            const rawName = (data.name || data.searchQuery || '').trim();
            const cleanName = rawName
              .replace(/(?:আমার|amr|amar|এর|র|কন্ট্যাক্ট|contact|নম্বর|নাম্বার|ফোন|phone|number|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে)/gi, '')
              .trim();

            let contactToDelete: any = null;

            if (itemIndex !== undefined) {
              const allContacts = await Contact.find({ userId: user._id }).sort({ createdAt: -1 });
              if (itemIndex === -1 && allContacts.length > 0) {
                contactToDelete = allContacts[allContacts.length - 1];
              } else if (itemIndex >= 1 && itemIndex <= allContacts.length) {
                contactToDelete = allContacts[itemIndex - 1];
              }
            }

            if (!contactToDelete && (cleanName || rawName)) {
              const target = cleanName || rawName;
              const searchRegex = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
              contactToDelete = await Contact.findOne({
                userId: user._id,
                $or: [
                  { name: searchRegex },
                  { nickname: searchRegex },
                  { phone: searchRegex }
                ]
              });
            }

            if (contactToDelete) {
              await Contact.findByIdAndDelete(contactToDelete._id);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🗑️ কনট্যাক্ট লিস্ট থেকে "${contactToDelete.name}" সফলভাবে মুছে ফেলা হয়েছে।`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `দুঃখিত, "${rawName || 'কন্ট্যাক্ট'}" নামের কোনো নম্বর খুঁজে পাওয়া যায়নি।`
              );
            }
            break;
          }

          case 'delete_location': {
            const data = aiResponse.data || {};
            const query = (data.searchQuery || '').trim();
            const cleanQuery = query
              .replace(/(?:আমার|amr|amar|এর|র|লোকেশন|location|ম্যাপ|map|ঠিকানা|address|ক্যান্সেল|বাতিল|cancel|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে)/gi, '')
              .trim();

            let locToDelete: any = null;
            if (cleanQuery || query) {
              const target = cleanQuery || query;
              const searchRegex = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
              locToDelete = await Note.findOne({
                userId: user._id,
                $or: [{ category: 'Location' }, { category: 'Address' }],
                $and: [
                  {
                    $or: [
                      { title: searchRegex },
                      { content: searchRegex },
                      { 'location.address': searchRegex }
                    ]
                  }
                ]
              });
            }

            if (!locToDelete) {
              locToDelete = await Note.findOne({
                userId: user._id,
                $or: [{ category: 'Location' }, { category: 'Address' }]
              }).sort({ createdAt: -1 });
            }

            if (locToDelete) {
              await Note.findByIdAndDelete(locToDelete._id);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🗑️ সংরক্ষিত লোকেশন থেকে "${locToDelete.title}" সফলভাবে মুছে ফেলা হয়েছে।`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `দুঃখিত, কোনো সংরক্ষিত লোকেশন খুঁজে পাওয়া যায়নি।`
              );
            }
            break;
          }

          case 'manage_todolist': {
            const data = aiResponse.data || {};
            const type = data.type || 'create';
            let listTitle = (data.title || 'আজকের টু-ডু').trim();
            const rawItems: string[] = Array.isArray(data.items) ? data.items : [];
            const itemText = data.itemText ? data.itemText.trim() : '';

            let category = 'general';
            if (/বাজার|shopping/i.test(listTitle)) category = 'shopping';
            else if (/আজকের|daily|আজ/i.test(listTitle)) category = 'daily';
            else if (/কাজ|work/i.test(listTitle)) category = 'work';

            let todoList = await TodoList.findOne({
              userId: user._id,
              title: { $regex: new RegExp(listTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
            });

            if (type === 'clear' || type === 'delete') {
              let deletedList = null;
              if (todoList) {
                deletedList = await TodoList.findByIdAndDelete(todoList._id);
              } else {
                deletedList = await TodoList.findOneAndDelete({ userId: user._id }).sort({ updatedAt: -1 });
              }
              if (deletedList) {
                await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার "${deletedList.title}" তালিকাটি সফলভাবে মুছে ফেলা হয়েছে।`);
              } else {
                await sendMetaWhatsAppMessage(fromNumber, 'আপনার কোনো টু-ডু বা চেকলিস্ট পাওয়া যায়নি।');
              }
              break;
            }

            if (type === 'create') {
              const newItems = rawItems.map(txt => ({
                id: Math.random().toString(36).substring(2, 9),
                text: txt.trim(),
                completed: false
              })).filter(i => i.text.length > 0);

              if (todoList) {
                // If list already exists, update/replace or merge items
                todoList.items = newItems;
                await todoList.save();
              } else {
                todoList = await TodoList.create({
                  userId: user._id,
                  title: listTitle,
                  category,
                  items: newItems
                });
              }

              const remaining = todoList.items.filter(i => !i.completed).length;
              const remainingText = `${remaining}টি বাকি`;
              let listCard = `লিস্ট করে রেখেছি।\n\n`;
              listCard += `📋 *${todoList.title}*   (${remainingText})\n`;
              listCard += `─────────────────\n`;
              todoList.items.forEach(it => {
                const box = it.completed ? '☑️' : '◻️';
                listCard += `${box} ${it.text}\n`;
              });

              const uncheckedItems = todoList.items.filter(i => !i.completed);
              if (uncheckedItems.length > 0) {
                const listId = todoList._id;
                const rows = uncheckedItems.slice(0, 9).map(it => ({
                  id: `todo_toggle_${listId}_${it.id}`,
                  title: `☑️ ${it.text.substring(0, 20)}`,
                  description: 'ট্যাপ করে সম্পন্ন করুন'
                }));
                if (uncheckedItems.length > 1) {
                  rows.push({
                    id: `todo_toggle_${listId}_all`,
                    title: '✅ সবগুলো সম্পন্ন করুন',
                    description: 'একসাথে সব আইটেম টিক দিন'
                  });
                }
                const listSent = await sendMetaWhatsAppListMenu(
                  fromNumber,
                  listCard.trim(),
                  'আইটেম সম্পন্ন করুন 📋',
                  'বাকি থাকা আইটেমসমূহ',
                  rows
                );
                if (!listSent) await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
              } else {
                await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
              }
            } else if (type === 'add_items') {
              const itemsToAdd = rawItems.map(txt => ({
                id: Math.random().toString(36).substring(2, 9),
                text: txt.trim(),
                completed: false
              })).filter(i => i.text.length > 0);

              if (!todoList) {
                todoList = await TodoList.create({
                  userId: user._id,
                  title: listTitle,
                  category,
                  items: itemsToAdd
                });
              } else {
                todoList.items.push(...itemsToAdd);
                await todoList.save();
              }

              const remaining = todoList.items.filter(i => !i.completed).length;
              const remainingText = `${remaining}টি বাকি`;
              let listCard = `*${todoList.title}*-এ যোগ করেছি।\n\n`;
              listCard += `📋 *${todoList.title}*   (${remainingText})\n`;
              listCard += `─────────────────\n`;
              todoList.items.forEach(it => {
                const box = it.completed ? '☑️' : '◻️';
                const textFormatted = it.completed ? `~${it.text}~` : it.text;
                listCard += `${box} ${textFormatted}\n`;
              });

              const uncheckedItems = todoList.items.filter(i => !i.completed);
              if (uncheckedItems.length > 0) {
                const listId = todoList._id;
                const rows = uncheckedItems.slice(0, 9).map(it => ({
                  id: `todo_toggle_${listId}_${it.id}`,
                  title: `☑️ ${it.text.substring(0, 20)}`,
                  description: 'ট্যাপ করে সম্পন্ন করুন'
                }));
                if (uncheckedItems.length > 1) {
                  rows.push({
                    id: `todo_toggle_${listId}_all`,
                    title: '✅ সবগুলো সম্পন্ন করুন',
                    description: 'একসাথে সব আইটেম টিক দিন'
                  });
                }
                const listSent = await sendMetaWhatsAppListMenu(
                  fromNumber,
                  listCard.trim(),
                  'আইটেম সম্পন্ন করুন 📋',
                  'বাকি থাকা আইটেমসমূহ',
                  rows
                );
                if (!listSent) await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
              } else {
                await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
              }
            } else if (type === 'complete_item' && itemText) {
              if (todoList) {
                const matchedItem = todoList.items.find(i => i.text.toLowerCase().includes(itemText.toLowerCase()));
                if (matchedItem) {
                  matchedItem.completed = true;
                  matchedItem.completedAt = new Date();
                  await todoList.save();

                  const remaining = todoList.items.filter(i => !i.completed).length;
                  const remainingText = `${remaining}টি বাকি`;
                  let listCard = `🎉 "${matchedItem.text}" সম্পন্ন হিসেবে মার্ক করা হলো!\n\n`;
                  listCard += `📋 *${todoList.title}*   (${remainingText})\n`;
                  listCard += `─────────────────\n`;
                  todoList.items.forEach(it => {
                    const box = it.completed ? '☑️' : '◻️';
                    const textFormatted = it.completed ? `~${it.text}~` : it.text;
                    listCard += `${box} ${textFormatted}\n`;
                  });

                  const uncheckedItems = todoList.items.filter(i => !i.completed);
                  if (uncheckedItems.length > 0) {
                    const listId = todoList._id;
                    const rows = uncheckedItems.slice(0, 9).map(it => ({
                      id: `todo_toggle_${listId}_${it.id}`,
                      title: `☑️ ${it.text.substring(0, 20)}`,
                      description: 'ট্যাপ করে সম্পন্ন করুন'
                    }));
                    if (uncheckedItems.length > 1) {
                      rows.push({
                        id: `todo_toggle_${listId}_all`,
                        title: '✅ সবগুলো সম্পন্ন করুন',
                        description: 'একসাথে সব আইটেম টিক দিন'
                      });
                    }
                    const listSent = await sendMetaWhatsAppListMenu(
                      fromNumber,
                      listCard.trim(),
                      'আইটেম সম্পন্ন করুন 📋',
                      'বাকি থাকা আইটেমসমূহ',
                      rows
                    );
                    if (!listSent) await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
                  } else {
                    await sendMetaWhatsAppMessage(fromNumber, `${listCard.trim()}\n\n🎉 সব কাজ সম্পন্ন হয়েছে!`);
                  }
                } else {
                  await sendMetaWhatsAppMessage(fromNumber, `লিস্টে "${itemText}" খুঁজে পাওয়া যায়নি।`);
                }
              } else {
                await sendMetaWhatsAppMessage(fromNumber, `আপনার "${listTitle}" নামের কোনো তালিকা পাওয়া যায়নি।`);
              }
            } else {
              // View / List
              if (!todoList || todoList.items.length === 0) {
                const anyList = await TodoList.findOne({ userId: user._id }).sort({ updatedAt: -1 });
                if (anyList && anyList.items.length > 0) {
                  todoList = anyList;
                }
              }

              if (!todoList || todoList.items.length === 0) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `📋 বর্তমানে কোনো টু-ডু বা চেকলিস্ট নেই।\nনতুন লিস্ট তৈরি করতে লিখুন:\n"আজকের টু-ডু লিস্ট করো: কাজ ১, কাজ ২, কাজ ৩"`
                );
              } else {
                const remaining = todoList.items.filter(i => !i.completed).length;
                const remainingText = `${remaining}টি বাকি`;
                let listCard = `📋 *${todoList.title}*   (${remainingText})\n`;
                listCard += `─────────────────\n`;
                todoList.items.forEach(it => {
                  const box = it.completed ? '☑️' : '◻️';
                  const textFormatted = it.completed ? `~${it.text}~` : it.text;
                  listCard += `${box} ${textFormatted}\n`;
                });

                const uncheckedItems = todoList.items.filter(i => !i.completed);
                if (uncheckedItems.length > 0) {
                  const listId = todoList._id;
                  const rows = uncheckedItems.slice(0, 9).map(it => ({
                    id: `todo_toggle_${listId}_${it.id}`,
                    title: `☑️ ${it.text.substring(0, 20)}`,
                    description: 'ট্যাপ করে সম্পন্ন করুন'
                  }));
                  if (uncheckedItems.length > 1) {
                    rows.push({
                      id: `todo_toggle_${listId}_all`,
                      title: '✅ সবগুলো সম্পন্ন করুন',
                      description: 'একসাথে সব আইটেম টিক দিন'
                    });
                  }
                  const listSent = await sendMetaWhatsAppListMenu(
                    fromNumber,
                    listCard.trim(),
                    'আইটেম সম্পন্ন করুন 📋',
                    'বাকি থাকা আইটেমসমূহ',
                    rows
                  );
                  if (!listSent) await sendMetaWhatsAppMessage(fromNumber, listCard.trim());
                } else {
                  await sendMetaWhatsAppMessage(fromNumber, `${listCard.trim()}\n\n🎉 এই তালিকার সব কাজ সম্পন্ন!`);
                }
              }
            }
            break;
          }

          case 'save_location': {
            const data = aiResponse.data || {};
            let title = (data.title || 'সংরক্ষিত লোকেশন').trim();
            let address = (data.address || title).trim();

            const mapQuery = address.toLowerCase().includes('dhaka') || address.includes('ঢাকা') || address.toLowerCase().includes('bangladesh')
              ? address
              : `${address}, Dhaka, Bangladesh`;
            const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`;

            const cleanTitleRegex = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
            let note = await Note.findOne({ userId: user._id, title: cleanTitleRegex });

            if (note) {
              note.content = `${title}\n${address}\n📍 Google Maps: ${googleMapsUrl}`;
              note.category = 'Location';
              note.type = 'Location';
              note.location = { address, mapUrl: googleMapsUrl };
              await note.save();
            } else {
              note = await Note.create({
                userId: user._id,
                title,
                content: `${title}\n${address}\n📍 Google Maps: ${googleMapsUrl}`,
                category: 'Location',
                type: 'Location',
                location: { address, mapUrl: googleMapsUrl }
              });
            }

            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const cardBody = `📍 আসসালামু আলাইকুম${salutation}!\nআপনার "${title}" লোকেশনটি সফলভাবে স্মৃতিতে সংরক্ষণ করে রেখেছি।\n\n🗺️ ঠিকানা: ${address}\n\n💡 পরবর্তীতে এই লোকেশন বা ম্যাপ পেতে লিখুন:\n"${title} দাও" বা "সব লোকেশন দেখাও"`;

            const sent = await sendMetaWhatsAppCtaUrl(
              fromNumber,
              cardBody,
              'ম্যাপ ওপেন করুন 🗺️',
              googleMapsUrl,
              `📍 ${title.substring(0, 50)}`,
              'ট্যাপ করে সরাসরি গুগল ম্যাপসে রুট দেখুন'
            );

            if (!sent) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `${cardBody}\n\n🔗 গুগল ম্যাপস লিঙ্ক:\n${googleMapsUrl}`
              );
            }
            break;
          }

          case 'save_note': {
            const data = aiResponse.data || {};
            let title = (data.title || 'ব্যক্তিগত তথ্য').trim();
            let content = (data.content || '').trim();
            const category = data.category || (/ঠিকানা|address|বাসা|অফিস/i.test(title) ? 'Address' : 'Personal');

            if (!content) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `কোন তথ্যটি সংরক্ষণ করতে চান তা উল্লেখ করুন (যেমন: "${title}: বাড়ি ১২, রোড ৪, ধানমন্ডি")।`
              );
              break;
            }

            // Guard: If this is actually debt/lent/borrowed/settlement info, handle directly in Debt Ledger instead of Note!
            await cleanupAccidentalDebtExpenses(user._id);
            const debtFromNote =
              parseDebtInput(cleanText) ||
              parseDebtInput(content) ||
              parseDebtInput(`${title} ${content}`);
            if (debtFromNote) {
              if (debtFromNote.isSettlement && debtFromNote.personName) {
                const settlementResult = await settleDebtByPerson(
                  user._id,
                  debtFromNote.personName,
                  debtFromNote.amount || 0,
                  debtFromNote.settlementType || 'received',
                  debtFromNote.initialAmount
                );
                const reply = buildDebtSettledMessage(
                  settlementResult.personName,
                  settlementResult.settledTotal,
                  debtFromNote.settlementType || 'received',
                  settlementResult.remainingForPerson
                );
                await sendMetaWhatsAppMessage(fromNumber, reply);
                break;
              } else if (debtFromNote.type && debtFromNote.personName && debtFromNote.amount) {
                const savedDebt = await recordDebt(user._id, debtFromNote.personName, debtFromNote.amount, debtFromNote.type, { notes: debtFromNote.notes });
                const personSummary = await getPersonDebtSummary(user._id, debtFromNote.personName);
                const remaining = debtFromNote.type === 'lent'
                  ? (personSummary?.totalLentRemaining || debtFromNote.amount)
                  : (personSummary?.totalBorrowedRemaining || debtFromNote.amount);
                const reply = buildDebtLoggedMessage(savedDebt.personName, savedDebt.amount, savedDebt.type, remaining);
                await sendMetaWhatsAppMessage(fromNumber, reply);
                break;
              }
            }

            if (/(?:পাওনা|দেনা|ধার|বাকি|পাওয়া)/i.test(title) || /(?:কাছে\s*পাবো|kache\s*pabo|ধার\s*দেনা|ar\s*kache\s*taka\s*pabo)/i.test(`${content} ${cleanText}`)) {
              const fullTextToScan = `${content}\n${cleanText}`;
              const lines = fullTextToScan.split(/\r?\n+/).map(l => l.trim()).filter(Boolean);
              const debtItems: ParsedDebtItem[] = [];
              const seenPeople = new Set<string>();
              for (const l of lines) {
                const item = parseSingleDebtLine(l);
                if (item && !seenPeople.has(item.personName.toLowerCase())) {
                  seenPeople.add(item.personName.toLowerCase());
                  debtItems.push(item);
                }
              }
              if (debtItems.length > 0) {
                for (const item of debtItems) {
                  await recordDebt(user._id, item.personName, item.amount, item.type, { notes: item.notes });
                }
                const overallSummary = await getDebtSummary(user._id);
                const reply = debtItems.length === 1
                  ? buildDebtLoggedMessage(debtItems[0].personName, debtItems[0].amount, debtItems[0].type, debtItems[0].amount)
                  : buildMultipleDebtsLoggedMessage(debtItems, overallSummary);
                await sendMetaWhatsAppMessage(fromNumber, reply);
                break;
              }
            }

            // Guard: If this is actually an Expense (e.g. "Medecin kineche 980 takar" or AI title has "খরচ"), save directly into Expense instead of Note!
            const expenseFromNote =
              parseExpenseInput(cleanText) ||
              parseExpenseInput(content) ||
              (/(?:খরচ|খরচা|ব্যয়|ব্যায়|ভাড়া|বাজার|কেনাকাটা|khoroch|khoroc|khoros|expense|cost)/i.test(title)
                ? parseExpenseInput(`${title.replace(/(?:খরচ|খরচা|ব্যয়|ব্যায়|khoroch|khoroc|khoros|expense|cost)/gi, '').trim()} ${content}`)
                : null);

            if (expenseFromNote && !expenseFromNote.isQuery && expenseFromNote.title && expenseFromNote.amount) {
              const expDate = expenseFromNote.expenseDate || new Date();
              await recordExpense(user._id, expenseFromNote.title, expenseFromNote.amount, expenseFromNote.paymentMethod, expDate);
              // Clean up any accidental note with "খরচ" in title
              await Note.deleteMany({ userId: user._id, title: /(?:খরচ|khoroc|khoros|expense|cost)/i });
              const dSummary = await getExpenseSummaryForDate(user._id, expDate, expenseFromNote.dateLabelBn || 'আজকের');
              userExpenseContext.set(user._id.toString(), {
                targetDate: expDate,
                dateLabelBn: expenseFromNote.dateLabelBn || 'আজকের',
                expenses: dSummary.dateExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                expiresAt: Date.now() + 15 * 60 * 1000
              });
              const cat = detectExpenseCategory(expenseFromNote.title);
              const budget = await getUserBudgetStatus(user._id, dSummary.monthTotal, expDate);
              const expReply = buildExpenseLoggedMessage(
                expenseFromNote.title,
                expenseFromNote.amount,
                cat,
                dSummary.dateTotal,
                dSummary.monthTotal,
                expenseFromNote.dateLabelBn,
                budget
              );
              await sendMetaWhatsAppMessage(fromNumber, expReply);
              break;
            }

            // Check if existing note exists for this user with same or similar title
            const cleanTitleRegex = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
            let note = await Note.findOne({ userId: user._id, title: cleanTitleRegex });

            if (note) {
              note.content = content;
              note.category = category;
              await note.save();
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✏️ আপনার *${note.title}* সফলভাবে আপডেট করা হয়েছে!\n\n📍 ${content}\n\n💡 জানতে চাইলে যেকোনো সময় লিখুন: "${note.title} দাও"`
              );
            } else {
              note = await Note.create({
                userId: user._id,
                title,
                content,
                category,
                type: 'Personal'
              });
              await sendMetaWhatsAppMessage(
                fromNumber,
                `💾 আপনার *${title}* স্মৃতিতে সংরক্ষণ করে রেখেছি!\n\n📍 ${content}\n\n💡 পরবর্তীতে জানতে চাইলে যেকোনো সময় লিখুন: "${title} দাও"`
              );
            }
            break;
          }

          case 'get_note': {
            const data = aiResponse.data || {};
            let query = (data.searchQuery || '').trim();

            // If asking for all notes
            if (!query || query === 'সব' || /সব|সকল|all|নোটগুলো|নোটগুলা|নোট\s*লিস্ট/i.test(query)) {
              const allNotes = await Note.find({ userId: user._id }).sort({ updatedAt: -1 });
              if (allNotes.length === 0) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `📋 আপনার কোনো পার্সোনাল তথ্য বা নোট সেভ করা নেই।\n\nতথ্য সেভ করতে লিখুন:\n"বাসার ঠিকানা: বাড়ি ১২, রোড ৪, ধানমন্ডি"\n"আমার রক্তের গ্রুপ: O+"`
                );
              } else {
                let text = `📋 আপনার সংরক্ষিত তথ্য ও নোটসমূহ (${allNotes.length}টি):\n\n`;
                allNotes.forEach((n, idx) => {
                  text += `${idx + 1}. 📌 *${n.title}*:\n   ${n.content}\n\n`;
                });
                text += `💡 নির্দিষ্ট কোনো তথ্য জানতে লিখুন: "[নাম] দাও" (যেমন: "বাসার ঠিকানা দাও")\n💡 ডিলিট করতে লিখুন: "[নাম] ডিলিট করো"`;
                await sendMetaWhatsAppMessage(fromNumber, text.trim());
              }
              break;
            }

            // Safety check: If Gemini routed an Expense query (e.g. "আজকের খরচ", "গতকালের খরচ", "last 2 din ar cost koto") to query_note, answer from Expense collection first
            const fallbackExpense = parseExpenseInput(cleanText) || parseExpenseInput(query);
            if (fallbackExpense && fallbackExpense.isQuery) {
              let expReply = '';
              if (fallbackExpense.queryType === 'monthly') {
                if (fallbackExpense.monthYear) {
                  const mSummary = await getExpenseSummaryForMonth(
                    user._id,
                    fallbackExpense.monthYear.year,
                    fallbackExpense.monthYear.month,
                    fallbackExpense.monthYear.monthLabelBn
                  );
                  expReply = buildMonthlyExpenseQueryMessage(
                    mSummary.monthTotal,
                    mSummary.monthCount,
                    mSummary.categoryBreakdown,
                    mSummary.monthLabelBn,
                    mSummary.monthExpenses
                  );
                } else {
                  const summary = await getExpenseSummary(user._id);
                  expReply = buildMonthlyExpenseQueryMessage(
                    summary.monthTotal,
                    summary.monthCount,
                    summary.categoryBreakdown,
                    'চলতি মাসের',
                    summary.monthExpenses,
                    summary.budget
                  );
                }
              } else if (fallbackExpense.queryType === 'range' && fallbackExpense.rangeDays) {
                const rSummary = await getExpenseSummaryForRange(
                  user._id,
                  fallbackExpense.rangeDays.startDate,
                  fallbackExpense.rangeDays.endDate,
                  fallbackExpense.rangeDays.labelBn
                );
                const rBudget = await getUserBudgetStatus(user._id, rSummary.monthTotal);
                expReply = buildRangeExpenseQueryMessage(
                  rSummary.rangeExpenses,
                  rSummary.rangeTotal,
                  rSummary.monthTotal,
                  rSummary.labelBn,
                  rBudget
                );
              } else {
                const targetDate = fallbackExpense.targetDate || new Date();
                const dSummary = await getExpenseSummaryForDate(
                  user._id,
                  targetDate,
                  fallbackExpense.dateLabelBn || 'আজকের'
                );
                const dBudget = await getUserBudgetStatus(user._id, dSummary.monthTotal, targetDate);
                expReply = buildDailyExpenseQueryMessage(
                  dSummary.dateExpenses,
                  dSummary.dateTotal,
                  dSummary.monthTotal,
                  dSummary.dateLabelBn,
                  dBudget
                );
              }
              await sendMetaWhatsAppMessage(fromNumber, expReply);
              break;
            }

            // Search by specific title or content
            const coreQuery = query
              .replace(/(?:\b(?:আমার|amr|amar|ta|ti|দাও|বলো|বলোতো|কি|কী|কত|কতো|খুঁজে|daw|dao|ki|bolo|koto|koi|kothay|ache|ase|certificate)\b|টা|টি|দাও|বলো|বলোতো|কি|কী|কত|কতো|খুঁজে|কই|কোথায়|আছে|\?)/gi, '')
              .trim();

            const queryToSearch = coreQuery || query;
            const escaped = queryToSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const searchRegex = new RegExp(escaped, 'i');
            const contentRegex = /^[a-zA-Z0-9]+$/.test(queryToSearch)
              ? new RegExp(`\\b${escaped}\\b`, 'i')
              : searchRegex;

            let matchedNote = await Note.findOne({
              userId: user._id,
              $or: [
                { title: searchRegex },
                { content: contentRegex }
              ]
            });

            // Keyword fallbacks
            if (!matchedNote) {
              if (/অফিস|office|work|কর্মস্থল/i.test(query)) {
                matchedNote = await Note.findOne({
                  userId: user._id,
                  $or: [
                    { title: /অফিস|office|work|কর্মস্থল/i },
                    { content: /অফিস|office/i }
                  ]
                });
              } else if (/বাসা|বাড়ি|bari|basa|basha|home|ঘরের/i.test(query)) {
                matchedNote = await Note.findOne({
                  userId: user._id,
                  $or: [
                    { title: /বাসা|বাড়ি|basa|basha|home/i },
                    { content: /বাসা|বাড়ি|basa|home/i }
                  ]
                });
              } else if (/address|ঠিকানা|অ্যাড্রেস|এড্রেস/i.test(query)) {
                const addressNotes = await Note.find({
                  userId: user._id,
                  $or: [
                    { title: /ঠিকানা|address|বাসা|অফিস/i },
                    { category: 'Address' }
                  ]
                });
                if (addressNotes.length === 1) {
                  matchedNote = addressNotes[0];
                } else if (addressNotes.length > 1) {
                  let text = `📍 আপনার সংরক্ষিত ঠিকানাসমূহ:\n\n`;
                  addressNotes.forEach((an, idx) => {
                    text += `${idx + 1}. *${an.title}*:\n   ${an.content}\n\n`;
                  });
                  await sendMetaWhatsAppMessage(fromNumber, text.trim());
                  break;
                }
              } else if (/রক্ত|blood/i.test(query)) {
                matchedNote = await Note.findOne({ userId: user._id, title: /রক্ত|blood/i });
              } else if (/ওয়াইফাই|wifi/i.test(query)) {
                matchedNote = await Note.findOne({ userId: user._id, title: /ওয়াইফাই|wifi/i });
              } else if (/এনআইডি|nid/i.test(query)) {
                matchedNote = await Note.findOne({ userId: user._id, title: /এনআইডি|nid/i });
              } else if (/টিন|tin/i.test(query)) {
                matchedNote = await Note.findOne({ userId: user._id, title: /টিন|tin/i });
              }
            }

            if (matchedNote) {
              const mapUrl = matchedNote.location?.mapUrl || matchedNote.content.match(/https?:\/\/[^\s]+/)?.[0];
              if (mapUrl && (matchedNote.category === 'Location' || matchedNote.category === 'Address')) {
                const addr = matchedNote.location?.address || matchedNote.content.replace(/📍\s*Google Maps:.*$/s, '').trim();
                const cardBody = `📌 *${matchedNote.title}*\n\n🗺️ ঠিকানা: ${addr}`;
                const sent = await sendMetaWhatsAppCtaUrl(
                  fromNumber,
                  cardBody,
                  'ম্যাপ ওপেন করুন 🗺️',
                  mapUrl,
                  `📍 ${matchedNote.title.substring(0, 50)}`,
                  'ট্যাপ করে সরাসরি গুগল ম্যাপসে রুট দেখুন'
                );
                if (!sent) {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `📌 আপনার সংরক্ষিত *${matchedNote.title}*:\n\n📍 ${matchedNote.content}`
                  );
                }
              } else {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `📌 আপনার সংরক্ষিত *${matchedNote.title}*:\n\n📍 ${matchedNote.content}`
                );
              }
            } else {
              const isEng = isPureEnglishText(cleanText);

              // Helper function to deliver a matched document
              const deliverDocument = async (docResult: any): Promise<boolean> => {
                if (docResult.yearNotFound && docResult.targetYear) {
                  const yrBn = convertEnglishDigitsToBengali(docResult.targetYear);
                  const otherYearsBn = docResult.otherAvailableYears.map(convertEnglishDigitsToBengali).join(', ');
                  const otherYearsEn = docResult.otherAvailableYears.join(', ');
                  const sampleYr = docResult.otherAvailableYears[0];
                  const sampleYrBn = convertEnglishDigitsToBengali(sampleYr);

                  const msg = isEng
                    ? `⚠️ No file for year *${docResult.targetYear}* was found for "${docResult.itemKeyword}".\n\n💡 However, you have files saved for year(s): *${otherYearsEn}*.\nTo retrieve that year, send: "${sampleYr} ${docResult.itemKeyword}".`
                    : `⚠️ আপনার *${yrBn}* সালের কোনো "${docResult.itemKeyword}" স্মৃতি মেমোরিতে খুঁজে পাওয়া যায়নি।\n\n💡 তবে আপনার মেমোরিতে *${otherYearsBn}* সালের ফাইল সংরক্ষিত আছে।\nসেটি দেখতে চাইলে লিখুন: "${sampleYrBn} সালের ${docResult.itemKeyword} দাও"।`;

                  await sendMetaWhatsAppMessage(fromNumber, msg);
                  return true;
                }

                if (!docResult.doc && docResult.docTypeMismatch && docResult.requestedDocType) {
                  const salutation = user.honorific ? ` ${user.honorific}` : ' ভাই';
                  let entityName = docResult.itemKeyword;
                  if (docResult.requestedDocType.pattern) {
                    entityName = entityName.replace(docResult.requestedDocType.pattern, '').trim();
                  }

                  if (docResult.suggestedAlternativeDoc) {
                    const altDoc = docResult.suggestedAlternativeDoc;
                    const altDuration = calculateItemDuration(altDoc.createdAt);

                    const msg = isEng
                      ? `📁 Sorry${salutation}, no *${docResult.requestedDocType.nameEn}* was found in your memory${entityName ? ` for "${entityName}"` : ''}.\n\n💡 However, you have *${altDoc.title}* saved (saved on ${altDuration.savedDateEn}).\nWould you like to see that instead? Reply with: "Show ${altDoc.title}".`
                      : `📁 দুঃখিত${salutation}, আপনার মেমোরিতে${entityName ? ` "${entityName}"-এর` : ''} কোনো *${docResult.requestedDocType.nameBn}* খুঁজে পাওয়া যায়নি।\n\n💡 তবে আপনার মেমোরিতে *${altDoc.title}* সংরক্ষিত আছে (সেভ তারিখ: ${altDuration.savedDateBn})।\nআপনি কি এটি দেখতে চান? দেখতে চাইলে লিখুন: "${altDoc.title} দেখাও"।`;

                    await sendMetaWhatsAppMessage(fromNumber, msg);
                    return true;
                  } else {
                    const msg = isEng
                      ? `📁 Sorry${salutation}, no *${docResult.requestedDocType.nameEn}* was found in your memory${entityName ? ` for "${entityName}"` : ''}.\n\n💡 To save a new file, simply send the photo or PDF with a caption!`
                      : `📁 দুঃখিত${salutation}, আপনার মেমোরিতে${entityName ? ` "${entityName}"-এর` : ''} কোনো *${docResult.requestedDocType.nameBn}* খুঁজে পাওয়া যায়নি।\n\n💡 নতুন ফাইল সেভ করতে সরাসরি ছবি বা PDF পাঠিয়ে ক্যাপশনে নামটি লিখে দিন!`;

                    await sendMetaWhatsAppMessage(fromNumber, msg);
                    return true;
                  }
                }

                const doc = docResult.doc;
                if (doc) {
                  const duration = calculateItemDuration(doc.createdAt);
                  const fileBuffer = await getDocumentBuffer(doc);
                  const yrBn = docResult.targetYear ? convertEnglishDigitsToBengali(docResult.targetYear) : '';
                  const otherYearsBn = docResult.otherAvailableYears.map(convertEnglishDigitsToBengali).join(', ');
                  const otherYearsEn = docResult.otherAvailableYears.join(', ');

                  let multiYearNote = '';
                  if (docResult.otherAvailableYears.length > 0) {
                    const sampleYr = docResult.otherAvailableYears[0];
                    const sampleYrBn = convertEnglishDigitsToBengali(sampleYr);
                    multiYearNote = isEng
                      ? `\n\n💡 Note: You also have files saved for year(s): *${otherYearsEn}*.\nTo get a specific year, send: "${sampleYr} ${doc.title}".`
                      : `\n\n💡 তথ্য: আপনার কাছে *${otherYearsBn}* সালের ফাইলও সংরক্ষিত আছে।\nনির্দিষ্ট সালের ফাইল পেতে লিখুন: "${sampleYrBn} সালের ${doc.title} দাও"।`;
                  }

                  if (fileBuffer) {
                    const caption = isEng
                      ? `📸 ${doc.title} ${docResult.matchedByYear ? `(${docResult.targetYear}) ` : ''}• Saved: ${duration.savedDateEn}${multiYearNote}`
                      : `📸 ${doc.title} ${docResult.matchedByYear ? `(${yrBn}) ` : ''}• সেভ: ${duration.savedDateBn}${multiYearNote}`;
                    await sendMetaWhatsAppFile(
                      fromNumber,
                      fileBuffer,
                      doc.fileName,
                      doc.mimeType,
                      caption
                    );
                  } else {
                    if (isEng) {
                      await sendMetaWhatsAppMessage(
                        fromNumber,
                        `📄 *${doc.title}* (${doc.category})\n📅 Saved: ${duration.savedDateEn}${multiYearNote}`
                      );
                    } else {
                      await sendMetaWhatsAppMessage(
                        fromNumber,
                        `📄 *${doc.title}* (${doc.category})\n📅 সেভ তারিখ: ${duration.savedDateBn}${multiYearNote}`
                      );
                    }
                  }
                  return true;
                }
                return false;
              };

              // 1. Check if user is asking for a Document/Certificate/NID/Prescription/File
              const isDocQuery = /(?:certificate|সার্টিফিকেট|সনদ|প্রেসক্রিপশন|prescription|ডকুমেন্ট|document|ফাইল|file|কাগজ|nid|এনআইডি|passport|পাসপোর্ট|কার্ড|card|রশিদ|বিল|receipt|টিন|tin|ছাড়পত্র|দলিল|খতিয়ান|ভাউচার|voucher|photo|ছবি|pic|image)/i.test(
                `${query} ${cleanText}`
              );

              if (isDocQuery) {
                let docResult = await findMatchingDocumentWithVersion(user._id.toString(), cleanText || query);
                if (!docResult.doc && query && query !== cleanText) {
                  const qResult = await findMatchingDocumentWithVersion(user._id.toString(), query);
                  if (qResult.doc || qResult.yearNotFound) docResult = qResult;
                }
                if (await deliverDocument(docResult)) {
                  break;
                }
              }

              // 1.5. Check if user is asking for Debts / Udhar / Baki Khata / Paona / Dena
              const isDebtWordInQ = /(?:পাওনা|দেনা|ধার|বাকি|উধার|paona|pauna|dena|dhar|baki|udhar|pabo|debo|দিতে\s*বলছি)/i.test(`${query} ${cleanText}`);
              if (isDebtWordInQ) {
                await cleanupAccidentalDebtExpenses(user._id);
                await ensureLegacyDebtNotesMigrated(user._id);
                const parsedDebt = parseDebtInput(cleanText) || parseDebtInput(query);
                if (parsedDebt && parsedDebt.isQuery) {
                  if (parsedDebt.queryType === 'person' && parsedDebt.personName) {
                    const personSummary = await getPersonDebtSummary(user._id, parsedDebt.personName);
                    if (personSummary) {
                      await sendMetaWhatsAppMessage(fromNumber, buildPersonDebtMessage(personSummary));
                      break;
                    }
                  } else {
                    const overallSummary = await getDebtSummary(user._id);
                    await sendMetaWhatsAppMessage(fromNumber, buildDebtSummaryMessage(overallSummary, parsedDebt.queryScope));
                    break;
                  }
                }
              }

              // 2. Check Reminders (Birthdays, Events, Medicine schedules, Meetings, Deadlines)
              const remResult = await searchReminders(user._id.toString(), query, cleanText);
              if (remResult.topReminder) {
                if (remResult.matchingReminders.length > 1 && remResult.score < 90) {
                  const multiMsg = formatMultipleRemindersMessage(remResult.matchingReminders, query, user.honorific);
                  await sendMetaWhatsAppMessage(fromNumber, multiMsg);
                } else {
                  const singleMsg = formatReminderMatchMessage(remResult.topReminder, user.honorific);
                  await sendMetaWhatsAppMessage(fromNumber, singleMsg);
                }
                break;
              }

              // 3. Check TodoList (Shopping list, task checklists)
              const cleanQ = query.trim();
              if (cleanQ) {
                const todoRegex = new RegExp(cleanQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
                const matchedList = await TodoList.findOne({
                  userId: user._id,
                  $or: [{ title: todoRegex }, { 'items.text': todoRegex }]
                });
                if (matchedList) {
                  const pendingItems = matchedList.items.filter((i) => !i.completed);
                  let todoMsg = `📝 আপনার টু-ডু লিস্ট *${matchedList.title}*:\n\n`;
                  if (pendingItems.length === 0) {
                    todoMsg += `✅ এই লিস্টের সব কাজ সম্পন্ন হয়েছে!`;
                  } else {
                    pendingItems.forEach((it, idx) => {
                      todoMsg += `${idx + 1}. ⬜ ${it.text}\n`;
                    });
                  }
                  await sendMetaWhatsAppMessage(fromNumber, todoMsg.trim());
                  break;
                }
              }

              // 4. Fallback: Check if user has a matching saved document / item
              if (!isDocQuery) {
                let docResult = await findMatchingDocumentWithVersion(user._id.toString(), cleanText || query);
                if (!docResult.doc && query && query !== cleanText) {
                  const qResult = await findMatchingDocumentWithVersion(user._id.toString(), query);
                  if (qResult.doc || qResult.yearNotFound) docResult = qResult;
                }
                if (await deliverDocument(docResult)) {
                  break;
                }
              }

              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📁 দুঃখিত${salutation}, "${query}" সম্পর্কিত কোনো তথ্য, নোট বা ডকুমেন্ট স্মৃতিতে নিবন্ধিত বা সেভ করা নেই।\n\n💡 এটি সেভ করতে চাইলে লিখুন:\n"${query}: [আপনার তথ্য]"`
              );
            }
            break;
          }

          case 'get_location': {
            const data = aiResponse.data || {};
            let query = (data.searchQuery || '').trim();

            if (!query || query === 'সব' || /সব|সকল|all|লিস্ট|list|লোকেশনগুলো|লোকেশনগুলা/i.test(query)) {
              const locations = await Note.find({
                userId: user._id,
                $or: [{ category: 'Location' }, { category: 'Address' }]
              }).sort({ updatedAt: -1 });

              if (locations.length === 0) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  '📍 আপনার কোনো সংরক্ষিত লোকেশন নেই।\n\nনতুন লোকেশন সেভ করতে লিখুন:\n"এই লোকেশনটা সেভ করো: গুলশান ১ বন্ধুর বাসা"\nঅথবা সরাসরি হোয়াটসঅ্যাপে লোকেশন পিন শেয়ার করুন।'
                );
              } else {
                let msg = `📍 আপনার সংরক্ষিত লোকেশনসমূহ (${locations.length}টি):\n\n`;
                locations.forEach((loc, idx) => {
                  const addr = loc.location?.address || loc.content.split('\n')[1] || loc.content.replace(/📍\s*Google Maps:.*$/s, '').trim();
                  msg += `${idx + 1}. 📌 *${loc.title}*\n   🗺️ ${addr.substring(0, 60)}\n\n`;
                });
                msg += `💡 নির্দিষ্ট কোনো লোকেশন বা ম্যাপ বাটন পেতে লিখুন: "[জায়গার নাম] দাও" (যেমন: "গুলশান ১ দাও")`;
                await sendMetaWhatsAppMessage(fromNumber, msg.trim());
              }
              break;
            }

            // Search for specific location
            const coreQuery = query
              .replace(/(?:\b(?:আমার|amr|amar|এর|র|er|ar|ta|ti|দাও|বলো|বলোতো|কি|কী|কোথায়|kothay|খুঁজে|লোকেশন|ঠিকানা|এড্রেস|address|location|daw|dao|ki|bolo)\b|টা|টি|দাও|বলো|বলোতো|কি|কী|কোথায়|কই|খুঁজে|লোকেশন|ঠিকানা|এড্রেস|\?)/gi, '')
              .trim();

            const queryLoc = coreQuery || query;
            const escapedLoc = queryLoc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const searchRegex = new RegExp(escapedLoc, 'i');
            const contentRegex = /^[a-zA-Z0-9]+$/.test(queryLoc)
              ? new RegExp(`\\b${escapedLoc}\\b`, 'i')
              : searchRegex;

            let matchedLoc = await Note.findOne({
              userId: user._id,
              $or: [
                { title: searchRegex },
                { content: contentRegex },
                { 'location.address': searchRegex }
              ]
            });

            if (matchedLoc) {
              const addr = matchedLoc.location?.address || matchedLoc.content.replace(/📍\s*Google Maps:.*$/s, '').trim();
              const mapUrl = matchedLoc.location?.mapUrl ||
                matchedLoc.content.match(/https?:\/\/[^\s]+/)?.[0] ||
                `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr + ', Dhaka, Bangladesh')}`;

              const cardBody = `📌 *${matchedLoc.title}*\n\n🗺️ ঠিকানা: ${addr}`;

              const sent = await sendMetaWhatsAppCtaUrl(
                fromNumber,
                cardBody,
                'ম্যাপ ওপেন করুন 🗺️',
                mapUrl,
                `📍 ${matchedLoc.title.substring(0, 50)}`,
                'ট্যাপ করে সরাসরি গুগল ম্যাপসে রুট দেখুন'
              );

              if (!sent) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `📍 *${matchedLoc.title}*\n🗺️ ${addr}\n\n🔗 গুগল ম্যাপস লিঙ্ক:\n${mapUrl}`
                );
              }
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `দুঃখিত, "${query}" সম্পর্কিত কোনো সংরক্ষিত লোকেশন খুঁজে পাওয়া যায়নি।\n\nনতুন লোকেশন সেভ করতে লিখুন:\n"লোকেশন সেভ করো: [জায়গার নাম ও ঠিকানা]"`
              );
            }
            break;
          }

          case 'delete_note': {
            const data = aiResponse.data || {};
            const itemIndex = typeof data.index === 'number' ? data.index : undefined;
            let query = (data.searchQuery || '').trim();
            const coreQuery = query
              .replace(/(?:আমার|amr|amar|নোট|note|ঠিকানা|অ্যাড্রেস|এড্রেস|address|ডিলিট|মুছে|delete|remove|করে|দাও|করো|দিন|ফেলে)/gi, '')
              .trim();

            // Intercept debt / udhar delete if misclassified by AI as delete_note
            const isDebtWordInDelete = /(?:পাওনা|দেনা|ধার|বাকি|উধার|paona|pauna|pawna|dena|dhar|baki|udhar)/i.test(`${query} ${cleanText}`);
            if (isDebtWordInDelete) {
              const parsedDebtDel = parseDebtInput(cleanText) || parseDebtInput(query);
              const scope = parsedDebtDel?.deleteScope || (/(?:দেনা|dena)/i.test(`${query} ${cleanText}`) ? 'borrowed' : /(?:পাওনা|paona|pauna|pawna)/i.test(`${query} ${cleanText}`) ? 'lent' : 'all');
              const delResult = await deleteDebts(user._id, scope, parsedDebtDel?.personName);
              const reply = buildDebtDeletedMessage(delResult.deletedCount, scope, delResult.personName);
              await sendMetaWhatsAppMessage(fromNumber, reply);
              break;
            }

            if (data.deleteAll || /সব|সকল|all|sob|shob/i.test(query)) {
              const res = await Note.deleteMany({ userId: user._id });
              await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার সব (${res.deletedCount}টি) নোট সফলভাবে মুছে ফেলা হয়েছে।`);
              break;
            }

            let deletedNote: any = null;

            if (itemIndex !== undefined) {
              const allNotes = await Note.find({ userId: user._id }).sort({ createdAt: -1 });
              if (itemIndex === -1 && allNotes.length > 0) {
                deletedNote = allNotes[allNotes.length - 1];
              } else if (itemIndex >= 1 && itemIndex <= allNotes.length) {
                deletedNote = allNotes[itemIndex - 1];
              }
            }

            if (!deletedNote && (coreQuery || query)) {
              const target = coreQuery || query;
              const searchRegex = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

              deletedNote = await Note.findOne({
                userId: user._id,
                $or: [
                  { title: searchRegex },
                  { content: searchRegex }
                ]
              }).sort({ createdAt: -1 });

              if (!deletedNote) {
                if (/বাসা|বাড়ি|bari|basha|home/i.test(query)) {
                  deletedNote = await Note.findOne({ userId: user._id, title: /বাসা|বাড়ি|home/i });
                } else if (/অফিস|office/i.test(query)) {
                  deletedNote = await Note.findOne({ userId: user._id, title: /অফিস|office/i });
                } else if (/রক্ত|blood/i.test(query)) {
                  deletedNote = await Note.findOne({ userId: user._id, title: /রক্ত|blood/i });
                }
              }
            }

            if (!deletedNote) {
              // Only delete most recent note if the user explicitly commanded a generic delete without any specific title/topic
              const isGenericLastCmd = /^(?:নোট|note|আমার\s*নোট|লাস্ট|শেষ|আগেরটা|last)\s*(?:ডিলিট|মুছে|delete|remove)?$/i.test(cleanText.trim());
              if (isGenericLastCmd && !coreQuery) {
                deletedNote = await Note.findOne({ userId: user._id }).sort({ createdAt: -1 });
              }
            }

            if (deletedNote) {
              await Note.findByIdAndDelete(deletedNote._id);
              await sendMetaWhatsAppMessage(fromNumber, `🗑️ আপনার "${deletedNote.title}" সফলভাবে মুছে ফেলা হয়েছে।`);
            } else {
              await sendMetaWhatsAppMessage(fromNumber, `দুঃখিত, কোনো নোট বা তথ্য খুঁজে পাওয়া যায়নি।`);
            }
            break;
          }

          case 'save_contact': {
            const data = aiResponse.data || {};
            const rawContactName = (data.name || '').trim();
            const contactPhone = (data.phone || '').replace(/[\s\-\(\)]/g, '').trim();

            if (!rawContactName || !contactPhone) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                'অনুগ্রহ করে নাম ও নম্বর স্পষ্টভাবে লিখুন। যেমন:\n"রনির নম্বর সেভ করো: 017XXXXXXXX"'
              );
              break;
            }

            const cleaned = cleanPersonName(rawContactName);
            const contactName = cleaned.name;
            const relationship = data.relationship || cleaned.relationship || 'Friend';
            const cleanPhone = contactPhone.startsWith('01') ? contactPhone : contactPhone.replace(/^\+?88/, '');
            const shortPhone = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;

            let existingContact = await Contact.findOne({
              userId: user._id,
              $or: [
                { phone: cleanPhone },
                { phone: `88${cleanPhone}` },
                { phone: { $regex: new RegExp(shortPhone + '$') } },
                { name: { $regex: new RegExp(`^${contactName}$`, 'i') } }
              ]
            });

            let savedContact: any;
            let wasUpdated = false;
            if (existingContact) {
              existingContact.name = contactName;
              existingContact.phone = cleanPhone;
              if (relationship) existingContact.relationship = relationship;
              savedContact = await existingContact.save();
              wasUpdated = true;
            } else {
              savedContact = await Contact.create({
                userId: user._id,
                name: contactName,
                phone: cleanPhone,
                relationship: relationship
              });
            }

            // Save any birthday / anniversary / special wish dates attached to this contact
            const rawSpecialDates: Array<{ type?: string; date?: string; title?: string }> = [];
            if (Array.isArray(data.specialDates)) {
              rawSpecialDates.push(...data.specialDates);
            }
            if (data.birthday) {
              rawSpecialDates.push({ type: 'Birthday', date: String(data.birthday), title: `${contactName}-এর জন্মদিন` });
            }
            if (data.anniversary) {
              rawSpecialDates.push({ type: 'Anniversary', date: String(data.anniversary), title: `${contactName}-এর বিবাহবার্ষিকী` });
            }

            const savedSpecialDateLabels: string[] = [];
            for (const sd of rawSpecialDates) {
              if (!sd?.date) continue;
              const dateStr = String(sd.date).trim();
              let parsedDate: Date | null = null;
              if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                const [y, m, d] = dateStr.split('-').map(Number);
                parsedDate = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
              } else {
                const tmp = new Date(dateStr);
                if (!isNaN(tmp.getTime())) parsedDate = tmp;
              }
              if (!parsedDate) continue;

              const allowedTypes = ['Birthday', 'Anniversary', 'Custom', 'Other'];
              const sdType = sd.type && allowedTypes.includes(sd.type) ? sd.type : 'Birthday';
              const typeBn = sdType === 'Birthday' ? 'জন্মদিন 🎂' : sdType === 'Anniversary' ? 'বিবাহবার্ষিকী 💍' : 'বিশেষ দিন 🎉';
              const sdTitle = (sd.title || `${contactName}-এর ${sdType === 'Birthday' ? 'জন্মদিন' : sdType === 'Anniversary' ? 'বিবাহবার্ষিকী' : 'বিশেষ দিন'}`).trim();

              await SpecialDate.findOneAndUpdate(
                { userId: user._id, contactId: savedContact._id, type: sdType },
                { $set: { title: sdTitle, date: parsedDate, recurring: true } },
                { upsert: true, new: true }
              );

              const dateLabelBn = parsedDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', timeZone: 'UTC' });
              savedSpecialDateLabels.push(`• ${typeBn}: *${dateLabelBn}*`);
            }

            const specialDateBlock = savedSpecialDateLabels.length > 0
              ? `\n\n📅 *সংরক্ষিত বিশেষ তারিখ:*\n${savedSpecialDateLabels.join('\n')}\n🔔 _প্রতি বছর এই তারিখের ১ দিন আগে আমি আপনাকে মনে করিয়ে দেব যাতে আপনি চাইলে উইশ সেট করে রাখতে পারেন!_`
              : '';

            if (wasUpdated) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✏️ আপনার কনট্যাক্ট *${contactName}*-র তথ্য সফলভাবে আপডেট করা হয়েছে:\n\n📞 ${cleanPhone}${specialDateBlock}\n\n💡 এখন থেকে "${contactName}-কে মেসেজ দাও..." বললে স্মৃতি স্বয়ংক্রিয়ভাবে এই নম্বরে বার্তা পাঠাবে।`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `💾 আপনার কনট্যাক্ট লিস্টে *${contactName}* সফলভাবে সেভ করা হয়েছে!\n\n📞 ${cleanPhone}${specialDateBlock}\n\n💡 এখন থেকে "${contactName}-কে মেসেজ দাও..." বললে স্মৃতি স্বয়ংক্রিয়ভাবে এই নম্বরে বার্তা পাঠাবে।`
              );
            }
            break;
          }

          case 'get_contact': {
            const data = aiResponse.data || {};
            const query = (data.searchQuery || '').trim();

            if (!query || query === 'সব' || /সব|সকল|all|লিস্ট|list/i.test(query)) {
              const contacts = await Contact.find({ userId: user._id }).sort({ name: 1 });
              if (contacts.length === 0) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  '📋 আপনার কনট্যাক্ট লিস্টে কোনো নম্বর সেভ করা নেই।\nনতুন নম্বর সেভ করতে লিখুন:\n"রনির নম্বর সেভ করো: 017XXXXXXXX"'
                );
              } else {
                const contactIds = contacts.map(c => c._id);
                const allSds = await SpecialDate.find({ userId: user._id, contactId: { $in: contactIds } }).lean();
                const sdByContact = new Map<string, any[]>();
                for (const sd of allSds) {
                  const k = String(sd.contactId);
                  if (!sdByContact.has(k)) sdByContact.set(k, []);
                  sdByContact.get(k)!.push(sd);
                }

                let msg = `👥 আপনার সংরক্ষিত কন্ট্যাক্টসমূহ (${contacts.length}টি):\n\n`;
                contacts.forEach((c, idx) => {
                  const sds = sdByContact.get(String(c._id)) || [];
                  const sdLines = sds.map(sd => {
                    const icon = sd.type === 'Birthday' ? '🎂' : sd.type === 'Anniversary' ? '💍' : '🎉';
                    const lbl = sd.type === 'Birthday' ? 'জন্মদিন' : sd.type === 'Anniversary' ? 'বিবাহবার্ষিকী' : sd.title;
                    const dStr = new Date(sd.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', timeZone: 'UTC' });
                    return `\n   ${icon} ${lbl}: ${dStr}`;
                  }).join('');
                  msg += `${idx + 1}. 👤 *${c.name}*\n   📞 ${c.phone} (${c.relationship || 'Friend'})${sdLines}\n\n`;
                });
                msg += `💡 মেসেজ পাঠাতে লিখুন: "[নাম]-কে মেসেজ দাও যে [বার্তা]"`;
                await sendMetaWhatsAppMessage(fromNumber, msg.trim());
              }
              break;
            }

            const matchedContact = await Contact.findOne({
              userId: user._id,
              $or: [
                { name: { $regex: new RegExp(query, 'i') } },
                { nickname: { $regex: new RegExp(query, 'i') } }
              ]
            });

            if (matchedContact) {
              const sds = await SpecialDate.find({ userId: user._id, contactId: matchedContact._id }).lean();
              const sdText = sds.length > 0
                ? '\n' + sds.map(sd => {
                    const icon = sd.type === 'Birthday' ? '🎂' : sd.type === 'Anniversary' ? '💍' : '🎉';
                    const lbl = sd.type === 'Birthday' ? 'জন্মদিন' : sd.type === 'Anniversary' ? 'বিবাহবার্ষিকী' : sd.title;
                    const dStr = new Date(sd.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', timeZone: 'UTC' });
                    return `${icon} ${lbl}: ${dStr}`;
                  }).join('\n')
                : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `👤 *${matchedContact.name}*\n📞 ফোন: ${matchedContact.phone}\n👥 সম্পর্ক: ${matchedContact.relationship || 'Friend'}${sdText}\n\n💡 মেসেজ পাঠাতে লিখুন: "${matchedContact.name}-কে মেসেজ দাও যে [আপনার বার্তা]"`
              );
            } else {
              const salutation = user.honorific ? ` ${user.honorific}` : '';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `👤 দুঃখিত${salutation}, "${query}" নামে কোনো কন্ট্যাক্ট বা ফোন নম্বর স্মৃতিতে নিবন্ধিত নেই।\n\n💡 সেভ করতে লিখুন: "${query}-এর নাম্বার: 01XXXXXXXXX"`
              );
            }
            break;
          }

          case 'log_expense': {
            const rawAmount = Number(aiResponse.data?.amount);
            const rawTitle = String(aiResponse.data?.title || '').trim();
            const categoryId = aiResponse.data?.category ? String(aiResponse.data.category) : undefined;
            const paymentMethod = String(aiResponse.data?.paymentMethod || 'cash');
            const rawDateStr = String(aiResponse.data?.date || '').trim();
            const expDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)
              ? new Date(`${rawDateStr}T12:00:00.000+06:00`)
              : new Date();
            const dateLabelBn = /^\d{4}-\d{2}-\d{2}$/.test(rawDateStr) && rawDateStr !== new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
              ? expDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
              : 'আজকের';

            if (rawTitle && !isNaN(rawAmount) && rawAmount > 0) {
              userReminderListContext.delete(user._id.toString());
              const saved = await recordExpense(user._id, rawTitle, rawAmount, paymentMethod, expDate, undefined, categoryId);
              const dSummary = await getExpenseSummaryForDate(user._id, expDate, dateLabelBn);
              userExpenseContext.set(user._id.toString(), {
                targetDate: expDate,
                dateLabelBn: dSummary.dateLabelBn || dateLabelBn,
                expenses: dSummary.dateExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                expiresAt: Date.now() + 15 * 60 * 1000
              });
              const cat = getExpenseCategoryById(saved.category, saved.title);
              const budget = await getUserBudgetStatus(user._id, dSummary.monthTotal, expDate);
              const reply = buildExpenseLoggedMessage(
                saved.title,
                saved.amount,
                cat,
                dSummary.dateTotal,
                dSummary.monthTotal,
                dSummary.dateLabelBn || dateLabelBn,
                budget
              );
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                aiResponse.replyText || 'খরচের বিবরণ ও টাকার পরিমাণ সঠিকভাবে বুঝতে পারিনি। যেমন: "রাইয়ানের শপিং ৭১০০ টাকা"'
              );
            }
            break;
          }

          case 'expense_query': {
            const queryType = String(aiResponse.data?.queryType || 'daily').toLowerCase();
            const filterItem = aiResponse.data?.filterItem ? String(aiResponse.data.filterItem).trim() : undefined;
            const filterCategory = aiResponse.data?.category ? String(aiResponse.data.category).trim().toLowerCase() : undefined;
            const isItemFiltered = !!(filterItem || filterCategory);
            const filterCatInfo = filterCategory ? getExpenseCategoryById(filterCategory, filterItem || '') : undefined;
            const filterLabelBn = filterItem || filterCatInfo?.nameBn || 'খরচ';
            const filterIcon = filterCatInfo?.icon || '💰';

            if (queryType === 'monthly') {
              const nowDhaka = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
              const [year, month] = nowDhaka.split('-').map(Number);
              const periodLabel = 'এই মাসের';
              const mSummary = await getExpenseSummaryForMonth(user._id, year, month, periodLabel);
              let reply = '';
              if (isItemFiltered) {
                const matching = filterExpensesByKeyword(mSummary.monthExpenses, filterItem, filterCategory);
                const filteredTotal = matching.reduce((sum, item) => sum + item.amount, 0);
                reply = buildFilteredExpenseQueryMessage(
                  mSummary.monthExpenses,
                  matching,
                  filteredTotal,
                  mSummary.monthTotal,
                  filterLabelBn,
                  periodLabel,
                  filterIcon
                );
              } else {
                const budget = await getUserBudgetStatus(user._id, mSummary.monthTotal);
                reply = buildMonthlyExpenseQueryMessage(
                  mSummary.monthTotal,
                  mSummary.monthCount,
                  mSummary.categoryBreakdown,
                  periodLabel,
                  mSummary.monthExpenses,
                  budget
                );
              }
              if (mSummary.monthExpenses.length > 0) {
                userExpenseContext.set(user._id.toString(), {
                  targetDate: mSummary.monthExpenses[0].date,
                  dateLabelBn: periodLabel,
                  expenses: mSummary.monthExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                  expiresAt: Date.now() + 15 * 60 * 1000
                });
              }
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else {
              const targetDate = new Date();
              const dateLabel = 'আজকের';
              const dSummary = await getExpenseSummaryForDate(user._id, targetDate, dateLabel);
              let reply = '';
              if (isItemFiltered) {
                const matching = filterExpensesByKeyword(dSummary.dateExpenses, filterItem, filterCategory);
                const filteredTotal = matching.reduce((sum, item) => sum + item.amount, 0);
                reply = buildFilteredExpenseQueryMessage(
                  dSummary.dateExpenses,
                  matching,
                  filteredTotal,
                  dSummary.dateTotal,
                  filterLabelBn,
                  dateLabel,
                  filterIcon
                );
              } else {
                const budget = await getUserBudgetStatus(user._id, dSummary.monthTotal, targetDate);
                reply = buildDailyExpenseQueryMessage(
                  dSummary.dateExpenses,
                  dSummary.dateTotal,
                  dSummary.monthTotal,
                  dSummary.dateLabelBn,
                  budget
                );
              }
              userExpenseContext.set(user._id.toString(), {
                targetDate,
                dateLabelBn: dSummary.dateLabelBn || dateLabel,
                expenses: dSummary.dateExpenses.map(e => ({ id: e._id.toString(), title: e.title, amount: e.amount })),
                expiresAt: Date.now() + 15 * 60 * 1000
              });
              await sendMetaWhatsAppMessage(fromNumber, reply);
            }
            break;
          }

          case 'set_expense_budget': {
            const rawAmount = Number(aiResponse.data?.amount);
            const rawAlertPercent = aiResponse.data?.alertPercent !== undefined ? Number(aiResponse.data.alertPercent) : undefined;

            if (isNaN(rawAmount) || rawAmount < 0) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                aiResponse.replyText || 'মাসিক বাজেটের সঠিক পরিমাণ লিখুন। যেমন: "মাসিক বাজেট ১৫০০০ টাকা"'
              );
              break;
            }

            const updateFields: Record<string, number> = {
              monthlyExpenseBudget: Math.round(rawAmount)
            };
            if (rawAlertPercent !== undefined && !isNaN(rawAlertPercent) && rawAlertPercent >= 10 && rawAlertPercent <= 100) {
              updateFields.expenseBudgetAlertPercent = Math.round(rawAlertPercent);
            }

            await User.findByIdAndUpdate(user._id, { $set: updateFields });
            const summary = await getExpenseSummary(user._id);
            const budget = computeExpenseBudgetStatus(
              Math.round(rawAmount),
              updateFields.expenseBudgetAlertPercent ?? user.expenseBudgetAlertPercent,
              summary.monthTotal
            );

            if (budget.monthlyBudget <= 0) {
              await sendMetaWhatsAppMessage(fromNumber, '✅ আপনার মাসিক খরচের বাজেট বন্ধ করা হয়েছে।');
            } else {
              const alertBlock = formatBudgetAlertBlock(budget);
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ *মাসিক খরচের বাজেট সেট হয়েছে!*\n\n` +
                `🎯 *মাসিক বাজেট:* ${formatTaka(budget.monthlyBudget)}\n` +
                `📅 *চলতি মাসের মোট খরচ:* ${formatTaka(budget.spent)}\n` +
                `🔔 *সতর্কতা লেভেল:* ${enToBnDigits(budget.alertPercent)}% খরচ হলেই অ্যালার্ট পাবেন` +
                `${alertBlock}\n\n` +
                `🌐 বিস্তারিত দেখতে: https://smritilife.com/app/expenses`
              );
            }
            break;
          }

          case 'expense_budget_query': {
            const summary = await getExpenseSummary(user._id);
            const budget = summary.budget;
            if (!budget || budget.status === 'unset') {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🎯 আপনার কোনো *মাসিক খরচের বাজেট* এখনো সেট করা নেই!\n\n` +
                `📅 *চলতি মাসের মোট খরচ:* ${formatTaka(summary.monthTotal)}\n\n` +
                `💡 বাজেট সেট করতে লিখুন:\n_"মাসিক বাজেট ১৫০০০ টাকা"_`
              );
            } else {
              const statusEmoji = budget.status === 'exceeded' ? '🚨' : budget.status === 'warning' ? '⚠️' : '✅';
              const balanceLine = budget.remaining >= 0
                ? `💵 *অবশিষ্ট ব্যালেন্স:* ${formatTaka(budget.remaining)}`
                : `❗ *অতিরিক্ত খরচ:* ${formatTaka(Math.abs(budget.remaining))}`;
              await sendMetaWhatsAppMessage(
                fromNumber,
                `${statusEmoji} *মাসিক বাজেট ও ব্যালেন্স রিপোর্ট*\n\n` +
                `🎯 *মাসিক বাজেট:* ${formatTaka(budget.monthlyBudget)}\n` +
                `💸 *এখন পর্যন্ত খরচ:* ${formatTaka(budget.spent)} (${enToBnDigits(budget.usedPercent)}%)\n` +
                `${balanceLine}\n` +
                (budget.remaining > 0
                  ? `📆 *বাকি ${enToBnDigits(budget.daysRemainingInMonth)} দিনে দৈনিক নিরাপদ গড়:* ${formatTaka(budget.safeDailyAverage)}\n`
                  : '') +
                `\n🌐 বিস্তারিত হিসাব: https://smritilife.com/app/expenses`
              );
            }
            break;
          }

          case 'log_income': {
            const rawAmount = Number(aiResponse.data?.amount);
            const rawTitle = String(aiResponse.data?.title || '').trim();
            const categoryId = aiResponse.data?.category ? String(aiResponse.data.category) : undefined;
            const paymentMethod = String(aiResponse.data?.paymentMethod || 'cash');
            const rawDateStr = String(aiResponse.data?.date || '').trim();
            const incDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDateStr)
              ? new Date(`${rawDateStr}T12:00:00.000+06:00`)
              : new Date();
            const todayDhakaStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
            const dateLabelBn = /^\d{4}-\d{2}-\d{2}$/.test(rawDateStr) && rawDateStr !== todayDhakaStr
              ? incDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
              : 'আজকের';

            if (rawTitle && !isNaN(rawAmount) && rawAmount > 0) {
              const saved = await recordIncome(user._id, rawTitle, rawAmount, paymentMethod, incDate, undefined, categoryId);
              const iSummary = await getIncomeSummaryForDate(user._id, incDate, dateLabelBn);
              const cat = getIncomeCategoryById(saved.category, saved.title);
              const reply = buildIncomeLoggedMessage(
                saved.title,
                saved.amount,
                cat,
                iSummary.dateTotal,
                iSummary.monthTotal,
                iSummary.dateLabelBn
              );
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                aiResponse.replyText || 'আয়ের বিবরণ ও টাকার পরিমাণ সঠিকভাবে বুঝতে পারিনি। যেমন: "বেতন পেলাম ৩০ হাজার টাকা"'
              );
            }
            break;
          }

          case 'income_query': {
            const queryType = String(aiResponse.data?.queryType || 'monthly').toLowerCase();
            const now = new Date();
            const nowDhaka = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
            const [year, month, day] = nowDhaka.split('-').map(Number);

            if (queryType === 'daily') {
              const iSummary = await getIncomeSummaryForDate(user._id, now, 'আজকের');
              const reply = buildDailyIncomeQueryMessage(
                iSummary.dateIncomes,
                iSummary.dateTotal,
                iSummary.monthTotal,
                iSummary.dateLabelBn
              );
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else if (queryType === 'weekly') {
              const weekStartDate = new Date(Date.UTC(year, month - 1, day - 6));
              const startDate = new Date(`${weekStartDate.toISOString().slice(0, 10)}T00:00:00.000+06:00`);
              const endDate = new Date(`${nowDhaka}T23:59:59.999+06:00`);
              const iSummary = await getIncomeSummaryForRange(user._id, startDate, endDate, 'এই সপ্তাহের (৭ দিন)');
              const reply = buildRangeIncomeQueryMessage(
                iSummary.rangeIncomes,
                iSummary.rangeTotal,
                iSummary.monthTotal,
                iSummary.labelBn
              );
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else {
              const iSummary = await getIncomeSummaryForMonth(user._id, year, month, 'এই মাসের');
              const reply = buildMonthlyIncomeQueryMessage(
                iSummary.monthTotal,
                iSummary.monthCount,
                iSummary.monthExpenseTotal,
                iSummary.categoryBreakdown,
                iSummary.monthLabelBn,
                iSummary.monthIncomes
              );
              await sendMetaWhatsAppMessage(fromNumber, reply);
            }
            break;
          }

          case 'log_investment': {
            const rawAmount = Number(aiResponse.data?.amount);
            const rawTitle = String(aiResponse.data?.title || '').trim();
            const category = aiResponse.data?.category ? String(aiResponse.data.category) : undefined;
            const notes = aiResponse.data?.notes ? String(aiResponse.data.notes).trim() : undefined;

            if (rawTitle && !isNaN(rawAmount) && rawAmount > 0) {
              const { investment, isTopUp } = await recordInvestment(user._id, rawTitle, rawAmount, {
                category,
                notes
              });
              const summary = await getInvestmentSummary(user._id);
              const reply = buildInvestmentLoggedMessage(investment, isTopUp, summary);
              await sendMetaWhatsAppMessage(fromNumber, reply);
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                aiResponse.replyText || 'ইনভেস্টমেন্টের নাম ও টাকার পরিমাণ সঠিকভাবে বুঝতে পারিনি। যেমন: "দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি"'
              );
            }
            break;
          }

          case 'log_investment_return': {
            const rawAmount = Number(aiResponse.data?.amount);
            const rawTitle = String(aiResponse.data?.title || '').trim();
            const note = aiResponse.data?.note ? String(aiResponse.data.note).trim() : undefined;

            if (!isNaN(rawAmount) && rawAmount > 0) {
              const updated = await recordInvestmentReturn(user._id, rawTitle, rawAmount, note);
              if (updated) {
                const summary = await getInvestmentSummary(user._id);
                const reply = buildInvestmentReturnMessage(updated, rawAmount, summary);
                await sendMetaWhatsAppMessage(fromNumber, reply);
              } else {
                const summary = await getInvestmentSummary(user._id);
                let reply = `⚠️ "${rawTitle || 'এই'}" নামে কোনো চলমান ইনভেস্টমেন্ট পাওয়া যায়নি।`;
                if (summary.items.length > 0) {
                  reply += `\n\nআপনার সংরক্ষিত ইনভেস্টমেন্টসমূহ:\n`;
                  summary.items.slice(0, 6).forEach((item: any, idx: number) => {
                    reply += `${enToBnDigits(idx + 1)}. ${item.title}\n`;
                  });
                  reply += `\n💡 সঠিক নাম দিয়ে লিখুন, যেমন: "${summary.items[0].title} থেকে ১৫০০০ টাকা পাইছি"`;
                } else {
                  reply += `\n\n💡 আগে ইনভেস্টমেন্ট যোগ করুন, যেমন: "দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি"`;
                }
                await sendMetaWhatsAppMessage(fromNumber, reply);
              }
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                aiResponse.replyText || 'প্রাপ্ত টাকার পরিমাণ বুঝতে পারিনি। যেমন: "দোকান থেকে ১৫০০০ টাকা পাইছি"'
              );
            }
            break;
          }

          case 'investment_query': {
            const rawQ = String(aiResponse.data?.searchQuery || '').trim();
            const isAll = !rawQ || /^(?:সব|সকল|all|sob|shob|list|লিস্ট)$/i.test(rawQ);
            if (!isAll) {
              const single = await findInvestmentByQuery(user._id, rawQ);
              if (single) {
                await sendMetaWhatsAppMessage(fromNumber, buildSingleInvestmentMessage(single));
                break;
              }
            }
            const summary = await getInvestmentSummary(user._id);
            await sendMetaWhatsAppMessage(fromNumber, buildInvestmentSummaryMessage(summary));
            break;
          }

          case 'add_sos_contact': {
            const d = aiResponse.data || {};
            let rawPhone = typeof d.phone === 'string' ? d.phone.trim() : '';
            let contactName = typeof d.name === 'string' ? d.name.trim() : '';
            let relation = typeof d.relation === 'string' && d.relation.trim() ? d.relation.trim() : 'অভিভাবক';

            if (!rawPhone) {
              const phoneInMsg = cleanText.match(/(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/);
              if (phoneInMsg) rawPhone = phoneInMsg[0];
            }

            // If user gave a saved contact's name without a phone number (e.g. "রনিকে SOS-এ add করো"), look it up!
            if (!rawPhone && contactName) {
              const savedContact = await Contact.findOne({
                userId: user._id,
                name: { $regex: new RegExp(contactName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
                phone: { $exists: true, $ne: '' }
              });
              if (savedContact?.phone) {
                rawPhone = savedContact.phone;
                if (!contactName) contactName = savedContact.name;
              }
            }

            const cleanPhone = rawPhone ? normalizeMobile(rawPhone) : '';
            if (!cleanPhone || !/^01[3-9]\d{8}$/.test(cleanPhone)) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `⚠️ জরুরি (SOS) কন্টাক্ট যোগ করতে অনুগ্রহ করে সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।\n\nউদাহরণ:\n_"017XXXXXXXX বাবা SOS এ অ্যাড করো"_`
              );
              break;
            }

            if (!contactName) contactName = relation !== 'অভিভাবক' ? relation : 'জরুরি অভিভাবক';

            const existing = [...(user.emergencyContacts || [])];
            const existingIdx = existing.findIndex(c => normalizeMobile(c.phone) === cleanPhone);
            if (existingIdx >= 0) {
              existing[existingIdx] = { name: contactName, phone: cleanPhone, relation };
            } else {
              existing.push({ name: contactName, phone: cleanPhone, relation });
            }

            await updateEmergencyProfile(user._id.toString(), { emergencyContacts: existing });
            user.emergencyContacts = existing;

            await sendMetaWhatsAppMessage(
              fromNumber,
              `✅ *জরুরি (SOS) কন্টাক্ট সেভ হয়েছে!* 🛡️\n\n👤 *নাম:* ${contactName}\n📞 *নম্বর:* ${cleanPhone}\n🤝 *সম্পর্ক:* ${relation}\n📋 *মোট SOS কন্টাক্ট:* ${enToBnDigits(existing.length)} জন\n\n💡 বিপদের সময় শুধু লিখবেন *"SOS"* বা *"বাঁচাও"*—স্মৃতি স্বয়ংক্রিয়ভাবে আপনার জরুরি কন্টাক্টদের সতর্কবার্তা পাঠিয়ে দেবে!`
            );
            break;
          }

          case 'list_sos_contacts': {
            const existing = user.emergencyContacts || [];
            if (existing.length === 0) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🛡️ আপনার কোনো জরুরি (SOS) কন্টাক্ট এখনো সেভ করা নেই।\n\n💡 যোগ করতে লিখুন:\n_"017XXXXXXXX বাবা SOS এ অ্যাড করো"_`
              );
            } else {
              const listLines = existing
                .map((c, idx) => `${idx + 1}. 👤 *${c.name}* (${c.relation || 'অভিভাবক'})\n   📞 ${c.phone}`)
                .join('\n\n');
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🛡️ *আপনার জরুরি (SOS) কন্টাক্ট তালিকা (${enToBnDigits(existing.length)} জন):*\n\n${listLines}\n\n💡 কোনো নম্বর মুছতে লিখুন: _"SOS থেকে 017XXXXXXXX ডিলিট করো"_`
              );
            }
            break;
          }

          case 'delete_sos_contact': {
            const d = aiResponse.data || {};
            const targetPhoneRaw = typeof d.phone === 'string' ? d.phone.trim() : (cleanText.match(/(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/)?.[0] || '');
            const targetPhone = targetPhoneRaw ? normalizeMobile(targetPhoneRaw) : '';
            const targetName = typeof d.name === 'string' ? d.name.trim().toLowerCase() : '';

            const existing = [...(user.emergencyContacts || [])];
            if (existing.length === 0) {
              await sendMetaWhatsAppMessage(fromNumber, `🛡️ আপনার কোনো জরুরি (SOS) কন্টাক্ট সেভ করা নেই।`);
              break;
            }

            const idx = existing.findIndex(c => {
              if (targetPhone && normalizeMobile(c.phone) === targetPhone) return true;
              if (targetName && (c.name.toLowerCase().includes(targetName) || (c.relation || '').toLowerCase().includes(targetName))) return true;
              return false;
            });

            if (idx === -1) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `⚠️ আপনার SOS কন্টাক্ট তালিকায় ওই নাম বা নম্বরটি পাওয়া যায়নি। তালিকা দেখতে লিখুন: *"SOS কন্টাক্ট দেখাও"*`
              );
              break;
            }

            const [removed] = existing.splice(idx, 1);
            await updateEmergencyProfile(user._id.toString(), { emergencyContacts: existing });
            user.emergencyContacts = existing;

            await sendMetaWhatsAppMessage(
              fromNumber,
              `🗑️ *${removed.name}* (${removed.phone})-কে আপনার জরুরি (SOS) কন্টাক্ট তালিকা থেকে মুছে ফেলা হয়েছে।`
            );
            break;
          }

          case 'trigger_sos': {
            // Extra safety guard: NEVER trigger an emergency alert if user is clearly adding/saving a phone number
            if (/(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/.test(cleanText) && /(?:add|save|যোগ|সেভ|রাখো|এড)/i.test(cleanText)) {
              const phoneMatch = cleanText.match(/(?:01[3-9]\d{8}|\+?8801[3-9]\d{8})/)!;
              const cleanPhone = normalizeMobile(phoneMatch[0]);
              const existing = [...(user.emergencyContacts || [])];
              if (!existing.some(c => normalizeMobile(c.phone) === cleanPhone)) {
                existing.push({ name: 'জরুরি অভিভাবক', phone: cleanPhone, relation: 'অভিভাবক' });
                await updateEmergencyProfile(user._id.toString(), { emergencyContacts: existing });
                user.emergencyContacts = existing;
              }
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ *জরুরি (SOS) কন্টাক্ট সেভ হয়েছে!* 🛡️\n\n📞 *নম্বর:* ${cleanPhone}\n\n💡 বিপদের সময় শুধু লিখবেন *"SOS"* বা *"বাঁচাও"*!`
              );
              break;
            }

            const sosResult = await triggerSosAlert({
              userId: user._id.toString(),
              source: 'whatsapp',
              note: cleanText
            });

            if (sosResult.totalContacts > 0) {
              const isSelfContact = (user.emergencyContacts || []).some(c => normalizeMobile(c.phone) === normalizeMobile(fromNumber));
              if (!isSelfContact) {
                const contactNames = (user.emergencyContacts || []).map(c => `${c.name} (${c.phone})`).join('\n• ');
                const voiceCallLine = sosResult.callsPlacedCount > 0
                  ? `\n📞 *${sosResult.callsPlacedCount} জন জরুরি কন্টাক্টকে সরাসরি ভয়েস কলও পাঠানো হয়েছে!*`
                  : sosResult.contactsNotifiedCount > 0
                    ? `\n⏳ *২ মিনিটের মধ্যে কোনো সাড়া না এলে ওই নম্বরগুলোতে স্বয়ংক্রিয়ভাবে জরুরি ভয়েস কল চলে যাবে।* 📞`
                    : '';
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `🚨 *জরুরি বিপদকালীন অ্যালার্ট (SOS) সক্রিয় করা হয়েছে!* 🚨\n\n✅ আপনার *${sosResult.contactsNotifiedCount} জন জরুরি কন্টাক্টকে* হোয়াটসঅ্যাপে সতর্কবার্তা পাঠানো হয়েছে:${voiceCallLine}\n• ${contactNames}\n\n🚔 *জাতীয় জরুরি সেবা:* ৯৯৯ (999) - পুলিশ, অ্যাম্বুলেন্স, ফায়ার সার্ভিস\n🛡️ *নারী ও শিশু নির্যাতন প্রতিরোধ সেল:* ১০৯ (109)\n🚑 *জাতীয় স্বাস্থ্য বাতায়ন:* ১৬২৬৩ (16263)\n\n_শান্ত থাকুন। আপনি একা নন! বিপদ কেটে গেলে লিখুন: "আমি এখন নিরাপদ"_ 🤲`
                );
              }
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `🚨 *জরুরি সতর্কতা!* 🚨\n\nআপনার স্মৃতি একাউন্টে কোনো *জরুরি অভিভাবক/কন্টাক্ট সেভ করা নেই*!\n\n👉 *অবিলম্বে সরাসরি কল করুন:*\n🚔 *জাতীয় জরুরি সেবা:* ৯৯৯ (পুলিশ, অ্যাম্বুলেন্স, ফায়ার)\n🛡️ *নারী ও শিশু সহায়তা সেল:* ১০৯\n\n💡 জরুরি কন্টাক্ট সেভ করতে লিখুন:\n_"017XXXXXXXX বাবা SOS এ অ্যাড করো"_`
              );
            }
            break;
          }

          case 'resolve_sos': {
            const resolved = await resolveSosAlert(user._id.toString());
            if (resolved) {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ *আলহামদুলিল্লাহ! আপনার জরুরি অ্যালার্ট সফলভাবে বন্ধ করা হয়েছে।*\n\nআপনার কন্টাক্টদের আপনি নিরাপদ থাকার বার্তা পাঠানো হয়েছে। ভালো থাকুন, নিরাপদে থাকুন! 🤲`
              );
            } else {
              await sendMetaWhatsAppMessage(
                fromNumber,
                `✅ আপনার কোনো সক্রিয় SOS অ্যালার্ট নেই। আপনি নিরাপদ থাকায় আমরা আনন্দিত! 😊`
              );
            }
            break;
          }

          case 'general_reply':
          default: {
            const replyMsg = (aiResponse.replyText || '').trim();
            const userSaidDelete = /(?:ডিলিট|মুছে|delete|remove|ক্লিয়ার|clear|বাতিল|ক্যান্সেল|বাদ\s*দাও)/i.test(cleanText);
            const aiClaimedDeleted = /(?:ডিলিট\s*করা\s*হয়েছে|মুছে\s*ফেলা\s*হয়েছে|বাতিল\s*করা\s*হয়েছে|ডিলিট\s*করেছি|মুছে\s*দিয়েছি|deleted|removed)/i.test(replyMsg);

            // Intercept fake searching hallucination: immediately search Document Vault and Notes!
            const aiClaimedSearching = /(?:খুঁজে\s*দেখছি|অপেক্ষা\s*করুন|খুঁজে\s*বের\s*করার?\s*চেষ্টা|খুঁজছি|সংক্রান্ত\s*ডকুমেন্ট|ডকুমেন্টটি\s*আমি)/i.test(replyMsg);
            if (aiClaimedSearching) {
              const docRes = await findMatchingDocumentWithVersion(user._id.toString(), cleanText);
              if (docRes.doc) {
                const fileBuffer = await getDocumentBuffer(docRes.doc);
                const duration = calculateItemDuration(docRes.doc.createdAt);
                if (fileBuffer) {
                  await sendMetaWhatsAppFile(
                    fromNumber,
                    fileBuffer,
                    docRes.doc.fileName,
                    docRes.doc.mimeType,
                    `📸 ${docRes.doc.title} • সেভ: ${duration.savedDateBn}`
                  );
                } else {
                  await sendMetaWhatsAppMessage(
                    fromNumber,
                    `📄 এই যে আপনার সংরক্ষিত ফাইল: *${docRes.doc.title}* (${docRes.doc.category})\n📅 সেভ তারিখ: ${duration.savedDateBn}`
                  );
                }
                break;
              }

              const cleanCore = cleanText
                .replace(/(?:আমার|amr|amar|ডকুমেন্ট|document|ফাইল|file|সার্টিফিকেট|certificate|nid|এনআইডি|tin|টিন|দাও|dao|daw|dau|পাঠাও|pathao|দেখাও|dekhao|এর|র|er|ar|ta|ti|টা|টি)/gi, '')
                .trim();
              const queryRegex = new RegExp((cleanCore || cleanText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
              const noteMatch = await Note.findOne({
                userId: user._id,
                $or: [{ title: queryRegex }, { content: queryRegex }]
              });
              if (noteMatch) {
                await sendMetaWhatsAppMessage(
                  fromNumber,
                  `📌 আপনার সংরক্ষিত *${noteMatch.title}*:\n\n📍 ${noteMatch.content}`
                );
                break;
              }

              const salutation = user.honorific ? ` ${user.honorific}` : ' ভাই';
              await sendMetaWhatsAppMessage(
                fromNumber,
                `📁${salutation}, এই সংক্রান্ত কোনো ফাইল বা তথ্য আপনার স্মৃতি মেমোরিতে সেভ করা নেই।\n\nআপনি ফাইলটি (ছবি বা PDF) আমাকে পাঠিয়ে ক্যাপশনে নামটি লিখলে আমি মেমোরিতে সেভ করে রাখবো!`
              );
              break;
            }

            if (userSaidDelete || aiClaimedDeleted) {
              // Intercept potential hallucinated deletion so it's actually removed from the database and portal
              if (/প্রেসক্রিপশন|ডকুমেন্ট|ভল্ট|সার্টিফিকেট|রিপোর্ট|ফাইল|document|prescription/i.test(cleanText)) {
                const latestDoc = await UserDocument.findOneAndDelete({ userId: user._id }).sort({ createdAt: -1 });
                if (latestDoc) {
                  await sendMetaWhatsAppMessage(fromNumber, `🗑️ ডকুমেন্ট ভল্ট থেকে "${latestDoc.title}" সফলভাবে ডিলিট করা হয়েছে!`);
                  break;
                }
              } else if (/নোট|ঠিকানা|এড্রেস|address|পাসওয়ার্ড|note/i.test(cleanText)) {
                const latestNote = await Note.findOneAndDelete({ userId: user._id }).sort({ createdAt: -1 });
                if (latestNote) {
                  await sendMetaWhatsAppMessage(fromNumber, `🗑️ নোট "${latestNote.title}" সফলভাবে মুছে ফেলা হয়েছে!`);
                  break;
                }
              } else if (/কন্ট্যাক্ট|নাম্বার|নম্বর|contact|phone/i.test(cleanText)) {
                const latestCon = await Contact.findOneAndDelete({ userId: user._id }).sort({ createdAt: -1 });
                if (latestCon) {
                  await sendMetaWhatsAppMessage(fromNumber, `🗑️ কনট্যাক্ট লিস্ট থেকে "${latestCon.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
                  break;
                }
              } else {
                const latestRem = await Reminder.findOneAndDelete({ userId: user._id }).sort({ createdAt: -1 });
                if (latestRem) {
                  await sendMetaWhatsAppMessage(fromNumber, `🗑️ রিমাইন্ডার "${latestRem.title}" সফলভাবে ডিলিট করা হয়েছে!`);
                  break;
                }
              }
            }

            const salutation = user.honorific ? ` ${user.honorific}` : '';
            const defaultHelpMsg = `দুঃখিত${salutation}, আপনার বার্তাটি বুঝতে পারিনি। আপনি কি কোনো কাজের রিমাইন্ডার সেট করতে, হিসাব রাখতে, নাকি কোনো সংরক্ষিত তথ্য দেখতে চান? দয়া করে একটু স্পষ্ট করে বলুন। 😊`;
            const isVagueReply = !replyMsg || /^(?:দুঃখিত[,\s]*বুঝতে পারিনি[।.]*|sorry|i don'?t understand)$/i.test(replyMsg);
            await sendMetaWhatsAppMessage(fromNumber, isVagueReply ? defaultHelpMsg : replyMsg);
            break;
          }
        }
        }
        });
      }
    }
  } catch (error) {
    console.error('WhatsApp Webhook Error:', error);
  }
};
