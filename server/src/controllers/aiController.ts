import { Request, Response } from 'express';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { matchRelativeDuration, parseBengaliTime, parseRelativeDate, transcribeAudioMessage } from '../services/aiWhatsAppService';
import { synthesizeBanglaFemaleVoice } from '../services/voiceReplyService';
import { detectDocumentExportIntent } from '../services/textToPdfService';
import { findMatchingDocumentWithVersion } from '../services/documentService';
import { handleMedicineInquiry } from './whatsappController';
import { 
  parseExpenseInput, 
  recordExpense, 
  detectExpenseCategory,
  getExpenseSummaryForDate,
  getExpenseSummaryForMonth,
  getExpenseSummaryForRange,
  filterExpensesByKeyword,
  buildFilteredExpenseQueryMessage,
  buildDailyExpenseQueryMessage,
  buildMonthlyExpenseQueryMessage,
  buildRangeExpenseQueryMessage
} from '../services/expenseService';
import Reminder from '../models/Reminder';
import Note from '../models/Note';
import UserDocument from '../models/UserDocument';
import SystemSettings from '../models/SystemSettings';

/**
 * Gemini-first analyzer for Web AI Assistant (/api/ai/parse-command).
 * Reads the user's natural language command (Bengali, Banglish, or English) along with
 * lightweight metadata of the user's saved documents, reminders, and notes so Gemini can
 * accurately decide the intent and avoid false regex matches.
 */
async function analyzeWebCommandWithGemini(command: string, userId?: string): Promise<any | null> {
  try {
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne().lean();
        apiKey = (settings as any)?.geminiApiKey;
      } catch {}
    }
    if (!apiKey) return null;

    const now = new Date();
    const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const dhakaTimeStr = now.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });

    let docsCatalog: any[] = [];
    let remindersCatalog: any[] = [];
    let notesCatalog: any[] = [];

    if (userId) {
      const [docs, reminders, notes] = await Promise.all([
        UserDocument.find({ userId })
          .select('_id title category fileName tags notes createdAt')
          .sort({ createdAt: -1 })
          .limit(50)
          .lean()
          .catch(() => []),
        Reminder.find({ userId })
          .select('_id title date time category status medicines')
          .sort({ date: -1, createdAt: -1 })
          .limit(25)
          .lean()
          .catch(() => []),
        Note.find({ userId })
          .select('_id title content createdAt')
          .sort({ createdAt: -1 })
          .limit(20)
          .lean()
          .catch(() => [])
      ]);

      docsCatalog = (docs as any[]).map((d) => ({
        id: String(d._id),
        title: d.title || '',
        category: d.category || '',
        fileName: d.fileName || '',
        tags: Array.isArray(d.tags) ? d.tags.slice(0, 6) : [],
        notes: typeof d.notes === 'string' ? d.notes.slice(0, 120) : '',
        date: d.createdAt ? new Date(d.createdAt).toISOString().split('T')[0] : ''
      }));

      remindersCatalog = (reminders as any[]).map((r) => ({
        id: String(r._id),
        title: r.title || '',
        date: r.date ? new Date(r.date).toISOString().split('T')[0] : '',
        time: r.time || '',
        category: r.category || '',
        status: r.status || ''
      }));

      notesCatalog = (notes as any[]).map((n) => ({
        id: String(n._id),
        title: n.title || '',
        content: typeof n.content === 'string' ? n.content.slice(0, 150) : ''
      }));
    }

    const prompt = `You are Smriti Life AI, an accurate personal assistant for users in Bangladesh (fluent in Bengali, Banglish, and English).
Current Bangladesh Date: ${dhakaDateStr}
Current Bangladesh Time (24h): ${dhakaTimeStr}

User's saved documents metadata (newest first):
${JSON.stringify(docsCatalog)}

User's saved reminders (recent):
${JSON.stringify(remindersCatalog)}

User's saved notes (recent):
${JSON.stringify(notesCatalog)}

User's command/question:
"""
${command}
"""

TASK:
Carefully read the user's command and choose the SINGLE most accurate intent. NEVER misclassify a question or document request as a reminder!

Allowed intents:
1. "document_search": User is asking to find, view, download, or list their saved files/documents/photos/prescriptions/certificates/NID/passport/bills.
   - Set "listAll": true if asking for all documents/files.
   - Put ONLY genuinely matching document IDs from the saved documents list above into "matchedDocIds" (best match first).
   - If NO saved document genuinely matches what the user asked for, set "matchedDocIds": [] and write an honest Bengali "replyText" explaining it was not found. NEVER pick an unrelated document!
   - Optional "relatedDocIds": genuinely related document IDs if no exact match.
2. "document_export": User wants to convert their pasted/written text or ask AI to write a document/letter/application and export it as PDF, Word (.docx), or TXT.
   - "targets": array containing any of "pdf", "word", "txt" (default ["pdf"] if unspecified).
   - "title": clean file title.
   - "bodyText": the text to export (or user's topic if aiCompose is true).
   - "aiCompose": true if user wants AI to write/compose the content, false if user pasted text to convert.
3. "medicine_inquiry": User is asking about their medicine schedule/reminders (when to take medicine, what medicines they have, how many days left).
4. "expense_log": User is recording a new expense (e.g., "বাজারে ৫০০ টাকা খরচ করেছি", "rickshaw 50 tk").
   - "title": clean expense item name, "amount": positive number, "paymentMethod": "cash"|"bkash"|"nagad"|"card"|"bank".
5. "expense_query": User is asking how much they spent (today, this month, last 7 days, or on a specific item/category).
6. "create_reminder": User explicitly wants to set a reminder, task alert, or wake-up/sehri alarm.
   - "title": clean concise task title WITHOUT command words like "রিমাইন্ডার সেট করো", "মনে করিয়ে দিও".
   - "date": "YYYY-MM-DD" (in Asia/Dhaka), "time": "HH:mm" (24h format).
   - "category": "wakeup" | "Medicine" | "Meeting" | "General".
   - "isAlarm": boolean (true for wake-up/alarm/sehri).
   - "repeat": "Once" | "Daily".
7. "create_note": User explicitly wants to save a note or piece of information to remember.
   - "title": short clean title (2-5 words), "content": clean note body.
8. "create_special_date": User wants to save a birthday, anniversary, or special wish date.
   - "title": clean title, "type": "Birthday" | "Anniversary" | "Other", "date": "YYYY-MM-DD", "recurring": true.
9. "delete_item": User explicitly asks to delete a saved document, note, or reminder.
   - "targetType": "document" | "note" | "reminder".
   - "targetId": exact ID from the lists above if matched, else null.
   - "searchQuery": keyword of item to delete.
10. "general_reply": User is greeting, asking a general knowledge question, asking about their saved notes/reminders (answer directly & accurately from the provided notes/reminders lists above!), or sending an unclear/ambiguous message.
   - "title": short Bengali heading (e.g. "💬 স্মৃতি এআই উত্তর").
   - "replyText": clear, accurate, polite Bengali response. NEVER invent or hallucinate saved data that is not in the lists above, and NEVER claim you deleted or saved something in general_reply!

Return RAW JSON ONLY (no markdown fences):
{
  "intent": "...",
  "title": "",
  "content": "",
  "replyText": "",
  "date": "",
  "time": "",
  "category": "General",
  "isAlarm": false,
  "repeat": "Once",
  "type": "Birthday",
  "recurring": true,
  "listAll": false,
  "matchedDocIds": [],
  "relatedDocIds": [],
  "targets": ["pdf"],
  "bodyText": "",
  "aiCompose": false,
  "amount": 0,
  "paymentMethod": "cash",
  "targetType": "",
  "targetId": null,
  "searchQuery": ""
}`;

    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3-flash-preview'];

    for (const modelName of candidateModels) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 900
          }
        });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Web command timeout: ${modelName}`)), 10000)
        );
        const result: any = await Promise.race([
          model.generateContent(prompt),
          timeoutPromise
        ]);
        const rawText = result.response.text().trim();
        const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (parsed && typeof parsed.intent === 'string') {
            return parsed;
          }
        }
      } catch (err: any) {
        console.warn(`Gemini web command failed (${modelName}):`, err?.message || err);
      }
    }
    return null;
  } catch (err) {
    console.warn('analyzeWebCommandWithGemini error, falling back to local parser:', err);
    return null;
  }
}

export const parseCommand = async (req: Request, res: Response) => {
  const extractSubject = (text: string): string => {
    let subject = text;
    
    // Convert Bengali numbers to English for regex
    const bnToEn: Record<string, string> = {'০':'0','১':'1','২':'2','৩':'3','৪':'4','৫':'5','৬':'6','৭':'7','৮':'8','৯':'9'};
    let enText = text.replace(/[০-৯]/g, (m) => bnToEn[m] || m);
    
    // Try to remove relative time segments like "20 minute por", "20 mnt por"
    subject = subject.replace(/(\d+)\s*(?:minute|minutes|min|mins|mnt|mnts|mint|mints|m|মিনিট(?:ের)?|মি\.)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)?/gi, '');
    subject = subject.replace(/(?:adha|adho|আধা|অর্ধেক|der|দেড়|দেড়|\d+)\s*(?:ghont[ao]|ghant[ao]|hour|hours|hr|hrs|ঘণ্টা(?:র)?|ঘন্টা(?:র)?)\s*(?:por|pore|porer|পরে|পর|বাদ|বাদে|later|after)?/gi, '');

    // Try to remove clock time segments like "5 টা", "সন্ধ্যা 7:00 টায়"
    const timeRegex = /(সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত)?\s*(\d{1,2})(?::\d{2})?\s*(টা|টায়|am|pm|AM|PM)?/g;
    subject = subject.replace(timeRegex, '');

    const fillers = [
      "এর একটা রিমাইন্ডার সেট করে দাও",
      "একটা রিমাইন্ডার সেট করে দাও",
      "রিমাইন্ডার সেট করে দাও",
      "রিমাইন্ডার সেট করো",
      "রিমাইন্ডার দাও",
      "রিমাইন্ডার",
      "আমাকে মনে করিয়ে দিও",
      "মনে করিয়ে দিও",
      "মনে করিয়ে দিন",
      "নোট করো",
      "নোট করে রাখো",
      "লিখে রাখো",
      "সেট করে দাও",
      "সেট করো",
      "ডেকে দিও",
      "ডেকে দাও",
      "তুলে দিও",
      "তুলে দাও",
      "ঘুম থেকে",
      "ঘুমের",
      "ঘুমাবো",
      "ঘুমাব",
      "দিতে হবে",
      "করতে হবে",
      "আমাকে",
      "আমার"
    ];
    
    fillers.forEach(filler => {
      subject = subject.replace(new RegExp(filler, 'gi'), '');
    });
    
    // Clean up extra spaces and prepositions
    subject = subject.replace(/\s+/g, ' ').trim();
    if (subject.endsWith(" এর")) subject = subject.slice(0, -3).trim();
    if (subject.endsWith("এর")) subject = subject.slice(0, -2).trim();
    if (subject.endsWith(" কে")) subject = subject.slice(0, -3).trim();
    if (subject.startsWith("যে ")) subject = subject.slice(3).trim();
    if (subject.startsWith("জে ")) subject = subject.slice(3).trim();
    
    return subject || text;
  };

  try {
    const { command } = req.body;
    const userId = (req as any).user?.id || (req as any).user?._id;
    const userIdStr = userId ? String(userId) : undefined;

    if (!command || typeof command !== 'string' || !command.trim()) {
      return res.status(400).json({ success: false, message: 'Command is required' });
    }

    // =========================================================================
    // GEMINI-FIRST COMMAND ANALYSIS (Reads user query + saved metadata first)
    // =========================================================================
    const aiParsed = await analyzeWebCommandWithGemini(command.trim(), userIdStr);
    if (aiParsed && aiParsed.intent) {
      const aiIntent = String(aiParsed.intent);

      // 1. Medicine Inquiry
      if (aiIntent === 'medicine_inquiry' && userIdStr) {
        const medAnswer = await handleMedicineInquiry(userIdStr, command);
        if (medAnswer) {
          return res.json({
            success: true,
            data: {
              intent: 'medicine_inquiry',
              title: '💊 ওষুধের রিমাইন্ডার তথ্য',
              content: medAnswer,
              message: medAnswer
            }
          });
        }
        if (aiParsed.replyText) {
          return res.json({
            success: true,
            data: {
              intent: 'general_reply',
              title: '💊 ওষুধের তথ্য',
              content: aiParsed.replyText,
              message: aiParsed.replyText
            }
          });
        }
      }

      // 2. Document Export (PDF / Word / TXT)
      if (aiIntent === 'document_export') {
        const localExport = detectDocumentExportIntent(command);
        const rawTargets = Array.isArray(aiParsed.targets) && aiParsed.targets.length > 0
          ? aiParsed.targets.filter((t: any) => ['pdf', 'word', 'txt'].includes(String(t).toLowerCase())).map((t: any) => String(t).toLowerCase())
          : (localExport?.targets || ['pdf']);
        const targets = rawTargets.length > 0 ? rawTargets : ['pdf'];
        const formatNames = targets
          .map((t: string) => (t === 'word' ? 'Word (.docx)' : t === 'txt' ? 'TXT (.txt)' : 'PDF'))
          .join(', ');
        return res.json({
          success: true,
          data: {
            intent: 'document_export',
            targets,
            title: aiParsed.title || localExport?.title || 'Smriti_Document',
            content: aiParsed.bodyText || localExport?.bodyText || command,
            aiCompose: typeof aiParsed.aiCompose === 'boolean' ? aiParsed.aiCompose : Boolean(localExport?.isComposeRequest),
            message: `আপনার লেখাটি ${formatNames} ফাইলে ডাউনলোডের জন্য প্রস্তুত! নিচের বাটনে ট্যাপ করুন।`
          }
        });
      }

      // 3. Expense Log
      if (aiIntent === 'expense_log' && userIdStr && Number(aiParsed.amount) > 0 && aiParsed.title) {
        const parsedExp = parseExpenseInput(command);
        const expDate = parsedExp?.expenseDate || new Date();
        const amt = Number(aiParsed.amount);
        const payMethod = ['cash', 'bkash', 'nagad', 'card', 'bank'].includes(aiParsed.paymentMethod)
          ? aiParsed.paymentMethod
          : (parsedExp?.paymentMethod || 'cash');
        await recordExpense(userIdStr, String(aiParsed.title).trim(), amt, payMethod, expDate);
        return res.json({
          success: true,
          data: {
            intent: 'expense_logged',
            title: String(aiParsed.title).trim(),
            amount: amt,
            message: `💸 খরচ "${String(aiParsed.title).trim()}" (৳${amt}) সফলভাবে সংরক্ষণ করা হয়েছে!`
          }
        });
      }

      // 4. Expense Query
      if (aiIntent === 'expense_query' && userIdStr) {
        const parsedExp = parseExpenseInput(command);
        let reply = '';
        if (parsedExp && parsedExp.isQuery) {
          const isItemFiltered = !!(parsedExp.filterItem || parsedExp.filterCategory);
          const filterLabelBn = parsedExp.filterLabelBn || parsedExp.filterItem || 'খরচ';
          const filterIcon = parsedExp.filterCategory === 'transport' ? '🚕' :
                             parsedExp.filterCategory === 'food' ? '🛒' :
                             parsedExp.filterCategory === 'health' ? '💊' :
                             parsedExp.filterCategory === 'bills' ? '💡' :
                             parsedExp.filterCategory === 'shopping' ? '🛍️' : '💰';

          if (parsedExp.queryType === 'monthly') {
            const year = parsedExp.monthYear?.year || new Date().getFullYear();
            const month = parsedExp.monthYear?.month || (new Date().getMonth() + 1);
            const periodLabel = parsedExp.monthYear?.monthLabelBn || 'সারামাসে';
            const mSummary = await getExpenseSummaryForMonth(userIdStr, year, month, periodLabel);
            reply = isItemFiltered
              ? buildFilteredExpenseQueryMessage(
                  mSummary.monthExpenses,
                  filterExpensesByKeyword(mSummary.monthExpenses, parsedExp.filterItem, parsedExp.filterCategory),
                  filterExpensesByKeyword(mSummary.monthExpenses, parsedExp.filterItem, parsedExp.filterCategory).reduce((s, i) => s + i.amount, 0),
                  mSummary.monthTotal,
                  filterLabelBn,
                  periodLabel,
                  filterIcon
                )
              : buildMonthlyExpenseQueryMessage(mSummary.monthTotal, mSummary.monthCount, mSummary.categoryBreakdown, periodLabel, mSummary.monthExpenses);
          } else if (parsedExp.queryType === 'range' && parsedExp.rangeDays) {
            const rSummary = await getExpenseSummaryForRange(userIdStr, parsedExp.rangeDays.startDate, parsedExp.rangeDays.endDate, parsedExp.rangeDays.labelBn);
            reply = isItemFiltered
              ? buildFilteredExpenseQueryMessage(
                  rSummary.rangeExpenses,
                  filterExpensesByKeyword(rSummary.rangeExpenses, parsedExp.filterItem, parsedExp.filterCategory),
                  filterExpensesByKeyword(rSummary.rangeExpenses, parsedExp.filterItem, parsedExp.filterCategory).reduce((s, i) => s + i.amount, 0),
                  rSummary.rangeTotal,
                  filterLabelBn,
                  rSummary.labelBn,
                  filterIcon
                )
              : buildRangeExpenseQueryMessage(rSummary.rangeExpenses, rSummary.rangeTotal, rSummary.monthTotal, rSummary.labelBn);
          } else {
            const targetDate = parsedExp.targetDate || new Date();
            const dateLabel = parsedExp.dateLabelBn || 'আজকের';
            const dSummary = await getExpenseSummaryForDate(userIdStr, targetDate, dateLabel);
            reply = isItemFiltered
              ? buildFilteredExpenseQueryMessage(
                  dSummary.dateExpenses,
                  filterExpensesByKeyword(dSummary.dateExpenses, parsedExp.filterItem, parsedExp.filterCategory),
                  filterExpensesByKeyword(dSummary.dateExpenses, parsedExp.filterItem, parsedExp.filterCategory).reduce((s, i) => s + i.amount, 0),
                  dSummary.dateTotal,
                  filterLabelBn,
                  dateLabel,
                  filterIcon
                )
              : buildDailyExpenseQueryMessage(dSummary.dateExpenses, dSummary.dateTotal, dSummary.monthTotal, dSummary.dateLabelBn);
          }
        } else {
          const dSummary = await getExpenseSummaryForDate(userIdStr, new Date(), 'আজকের');
          reply = buildDailyExpenseQueryMessage(dSummary.dateExpenses, dSummary.dateTotal, dSummary.monthTotal, dSummary.dateLabelBn);
        }

        return res.json({
          success: true,
          data: {
            intent: 'expense_query',
            title: '💸 আপনার খরচের হিসাব',
            content: reply,
            message: reply
          }
        });
      }

      // 5. Document Search (Gemini already read the user's document metadata list!)
      if (aiIntent === 'document_search') {
        if (userIdStr) {
          if (aiParsed.listAll) {
            const allDocs = await UserDocument.find({ userId: userIdStr })
              .select('_id title category fileName mimeType createdAt')
              .sort({ createdAt: -1 })
              .limit(15)
              .lean();
            return res.json({
              success: true,
              data: {
                intent: 'document_results',
                title: '📁 আপনার সংরক্ষিত ডকুমেন্টসমূহ',
                content:
                  allDocs.length > 0
                    ? `আপনার মেমোরিতে মোট ${allDocs.length}টি ডকুমেন্ট পাওয়া গেছে:`
                    : 'আপনার ডকুমেন্ট ভল্টে এখনো কোনো ফাইল সেভ করা নেই।',
                documents: allDocs
              }
            });
          }

          const matchedIds: string[] = Array.isArray(aiParsed.matchedDocIds)
            ? aiParsed.matchedDocIds.map((id: any) => String(id)).filter(Boolean)
            : [];
          const relatedIds: string[] = Array.isArray(aiParsed.relatedDocIds)
            ? aiParsed.relatedDocIds.map((id: any) => String(id)).filter(Boolean)
            : [];

          const idsToFetch = matchedIds.length > 0 ? matchedIds : relatedIds;
          if (idsToFetch.length > 0) {
            const docsFromDb = await UserDocument.find({
              userId: userIdStr,
              _id: { $in: idsToFetch }
            })
              .select('_id title category fileName mimeType createdAt')
              .lean();

            const docMap = new Map(docsFromDb.map((d: any) => [String(d._id), d]));
            const orderedDocs = idsToFetch
              .map((id) => docMap.get(id))
              .filter(Boolean)
              .slice(0, 8);

            if (orderedDocs.length > 0) {
              return res.json({
                success: true,
                data: {
                  intent: 'document_results',
                  title: matchedIds.length > 0 ? '📁 খুঁজে পাওয়া ডকুমেন্ট' : '📁 সম্পর্কিত ডকুমেন্টসমূহ',
                  content:
                    aiParsed.replyText ||
                    (matchedIds.length > 0
                      ? `আপনার "${(orderedDocs[0] as any).title}" ডকুমেন্টটি পাওয়া গেছে!`
                      : 'সরাসরি মিল পাওয়া যায়নি, তবে নিচের সম্পর্কিত ডকুমেন্টগুলো পাওয়া গেছে:'),
                  documents: orderedDocs
                }
              });
            }
          }

          // Honest "not found" instead of returning random wrong documents
          return res.json({
            success: true,
            data: {
              intent: 'document_results',
              title: '📁 ডকুমেন্ট পাওয়া যায়নি',
              content:
                aiParsed.replyText ||
                'দুঃখিত, আপনার ডকুমেন্ট ভল্টে এই নামে কোনো ফাইল পাওয়া যায়নি। আপনি চাইলে ডকুমেন্ট ভল্টে গিয়ে নতুন ফাইল সেভ করতে পারেন।',
              documents: []
            }
          });
        }
      }

      // 6. Delete Item
      if (aiIntent === 'delete_item' && userIdStr) {
        const targetType = String(aiParsed.targetType || '').toLowerCase();
        const targetId = aiParsed.targetId ? String(aiParsed.targetId) : null;
        const searchQ = String(aiParsed.searchQuery || '').trim();

        if (targetType === 'document') {
          let doc: any = null;
          if (targetId) {
            doc = await UserDocument.findOneAndDelete({ _id: targetId, userId: userIdStr }).catch(() => null);
          }
          if (!doc && searchQ.length >= 2) {
            doc = await UserDocument.findOneAndDelete({ userId: userIdStr, title: { $regex: new RegExp(searchQ, 'i') } });
          }
          return res.json({
            success: true,
            data: {
              intent: 'delete_success',
              message: doc ? `ডকুমেন্ট "${doc.title}" সফলভাবে ডিলিট করা হয়েছে!` : 'মুছে ফেলার মতো কোনো মিল থাকা ডকুমেন্ট পাওয়া যায়নি।'
            }
          });
        } else if (targetType === 'note') {
          let note: any = null;
          if (targetId) {
            note = await Note.findOneAndDelete({ _id: targetId, userId: userIdStr }).catch(() => null);
          }
          if (!note && searchQ.length >= 2) {
            note = await Note.findOneAndDelete({ userId: userIdStr, title: { $regex: new RegExp(searchQ, 'i') } });
          }
          return res.json({
            success: true,
            data: {
              intent: 'delete_success',
              message: note ? `নোট "${note.title}" সফলভাবে মুছে ফেলা হয়েছে!` : 'মুছে ফেলার মতো কোনো মিল থাকা নোট পাওয়া যায়নি।'
            }
          });
        } else {
          let rem: any = null;
          if (targetId) {
            rem = await Reminder.findOneAndDelete({ _id: targetId, userId: userIdStr }).catch(() => null);
          }
          if (!rem && searchQ.length >= 2) {
            rem = await Reminder.findOneAndDelete({
              userId: userIdStr,
              $or: [
                { title: { $regex: new RegExp(searchQ, 'i') } },
                { description: { $regex: new RegExp(searchQ, 'i') } },
                { 'medicines.name': { $regex: new RegExp(searchQ, 'i') } }
              ]
            });
          }
          return res.json({
            success: true,
            data: {
              intent: 'delete_success',
              message: rem ? `রিমাইন্ডার "${rem.title}" সফলভাবে ডিলিট করা হয়েছে!` : 'মুছে ফেলার মতো কোনো মিল থাকা রিমাইন্ডার পাওয়া যায়নি।'
            }
          });
        }
      }

      // 7. Create Reminder / Alarm
      if (aiIntent === 'create_reminder') {
        const fallbackTime = parseBengaliTime(command);
        const fallbackDateObj = parseRelativeDate(command, fallbackTime);
        const fallbackDateStr = fallbackDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        const validDate = /^\d{4}-\d{2}-\d{2}$/.test(aiParsed.date || '') ? aiParsed.date : fallbackDateStr;
        const validTime = /^\d{2}:\d{2}$/.test(aiParsed.time || '') ? aiParsed.time : fallbackTime;

        return res.json({
          success: true,
          data: {
            intent: 'create_reminder',
            title: (aiParsed.title || extractSubject(command)).trim(),
            date: validDate,
            time: validTime,
            category: aiParsed.category || (aiParsed.isAlarm ? 'wakeup' : 'General'),
            isAlarm: Boolean(aiParsed.isAlarm),
            repeat: aiParsed.repeat === 'Daily' ? 'Daily' : 'Once',
            timezone: 'Asia/Dhaka'
          }
        });
      }

      // 8. Create Note
      if (aiIntent === 'create_note') {
        return res.json({
          success: true,
          data: {
            intent: 'create_note',
            title: (aiParsed.title || 'নোট').trim(),
            content: (aiParsed.content || command).trim()
          }
        });
      }

      // 9. Create Special Date
      if (aiIntent === 'create_special_date') {
        const fallbackTime = parseBengaliTime(command);
        const fallbackDateObj = parseRelativeDate(command, fallbackTime);
        const fallbackDateStr = fallbackDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        const validDate = /^\d{4}-\d{2}-\d{2}$/.test(aiParsed.date || '') ? aiParsed.date : fallbackDateStr;
        return res.json({
          success: true,
          data: {
            intent: 'create_special_date',
            title: (aiParsed.title || extractSubject(command)).trim(),
            type: aiParsed.type || 'Birthday',
            date: validDate,
            recurring: aiParsed.recurring !== false
          }
        });
      }

      // 10. General Reply (Direct accurate answer from Gemini without forcing reminder creation)
      if (aiIntent === 'general_reply' && aiParsed.replyText) {
        return res.json({
          success: true,
          data: {
            intent: 'general_reply',
            title: aiParsed.title || '💬 স্মৃতি এআই উত্তর',
            content: aiParsed.replyText,
            message: aiParsed.replyText
          }
        });
      }
    }

    // =========================================================================
    // FALLBACK LOCAL PARSER (Used ONLY if Gemini API is unavailable/errors)
    // =========================================================================
    if (userId && command) {
      const medAnswer = await handleMedicineInquiry(userId, command);
      if (medAnswer) {
        return res.json({
          success: true,
          data: {
            intent: "medicine_inquiry",
            title: "💊 ওষুধের রিমাইন্ডার তথ্য",
            content: medAnswer,
            message: medAnswer
          }
        });
      }

      // Check if command is asking to convert pasted/written text into PDF, Word (.docx), or TXT
      const docExport = detectDocumentExportIntent(command);
      if (docExport && (docExport.bodyText.length >= 10 || docExport.isComposeRequest)) {
        const formatNames = docExport.targets
          .map(t => (t === 'word' ? 'Word (.docx)' : t === 'txt' ? 'TXT (.txt)' : 'PDF'))
          .join(', ');
        return res.json({
          success: true,
          data: {
            intent: 'document_export',
            targets: docExport.targets,
            title: docExport.title || 'Smriti_Document',
            content: docExport.bodyText || command,
            aiCompose: docExport.isComposeRequest,
            message: `আপনার লেখাটি ${formatNames} ফাইলে ডাউনলোডের জন্য প্রস্তুত! নিচের বাটনে ট্যাপ করুন।`
          }
        });
      }

      // Check if command is an expense tracker command
      const parsedExp = parseExpenseInput(command);
      if (parsedExp) {
        if (!parsedExp.isQuery && parsedExp.amount && parsedExp.title && !/(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|নোট|note)/i.test(command)) {
          const expDate = parsedExp.expenseDate || new Date();
          await recordExpense(userId, parsedExp.title, parsedExp.amount, parsedExp.paymentMethod || 'cash', expDate);
          return res.json({
            success: true,
            data: {
              intent: "expense_logged",
              title: parsedExp.title,
              amount: parsedExp.amount,
              message: `💸 খরচ "${parsedExp.title}" (৳${parsedExp.amount}) সফলভাবে সংরক্ষণ করা হয়েছে!`
            }
          });
        }

        if (parsedExp.isQuery) {
          const isItemFiltered = !!(parsedExp.filterItem || parsedExp.filterCategory);
          const filterLabelBn = parsedExp.filterLabelBn || parsedExp.filterItem || 'খরচ';
          const filterIcon = parsedExp.filterCategory === 'transport' ? '🚕' :
                             parsedExp.filterCategory === 'food' ? '🛒' :
                             parsedExp.filterCategory === 'health' ? '💊' :
                             parsedExp.filterCategory === 'bills' ? '💡' :
                             parsedExp.filterCategory === 'shopping' ? '🛍️' : '💰';

          let reply = '';
          if (parsedExp.queryType === 'monthly') {
            const year = parsedExp.monthYear?.year || new Date().getFullYear();
            const month = parsedExp.monthYear?.month || (new Date().getMonth() + 1);
            const periodLabel = parsedExp.monthYear?.monthLabelBn || 'সারামাসে';
            const mSummary = await getExpenseSummaryForMonth(userId, year, month, periodLabel);

            if (isItemFiltered) {
              const matching = filterExpensesByKeyword(mSummary.monthExpenses, parsedExp.filterItem, parsedExp.filterCategory);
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
              reply = buildMonthlyExpenseQueryMessage(
                mSummary.monthTotal,
                mSummary.monthCount,
                mSummary.categoryBreakdown,
                periodLabel,
                mSummary.monthExpenses
              );
            }
          } else if (parsedExp.queryType === 'range' && parsedExp.rangeDays) {
            const rSummary = await getExpenseSummaryForRange(
              userId,
              parsedExp.rangeDays.startDate,
              parsedExp.rangeDays.endDate,
              parsedExp.rangeDays.labelBn
            );

            if (isItemFiltered) {
              const matching = filterExpensesByKeyword(rSummary.rangeExpenses, parsedExp.filterItem, parsedExp.filterCategory);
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
              reply = buildRangeExpenseQueryMessage(
                rSummary.rangeExpenses,
                rSummary.rangeTotal,
                rSummary.monthTotal,
                rSummary.labelBn
              );
            }
          } else {
            const targetDate = parsedExp.targetDate || new Date();
            const dateLabel = parsedExp.dateLabelBn || 'আজকের';
            const dSummary = await getExpenseSummaryForDate(userId, targetDate, dateLabel);

            if (isItemFiltered) {
              const matching = filterExpensesByKeyword(dSummary.dateExpenses, parsedExp.filterItem, parsedExp.filterCategory);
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
              reply = buildDailyExpenseQueryMessage(
                dSummary.dateExpenses,
                dSummary.dateTotal,
                dSummary.monthTotal,
                dSummary.dateLabelBn
              );
            }
          }

          return res.json({
            success: true,
            data: {
              intent: "expense_query",
              message: reply
            }
          });
        }
      }
    }
    
    let intent = "unknown";
    let parsedData: any = {};

    const isSehri = /সেহরি|সাহরি|সেহেরি|সাহেরি|রোজা|রমজান|sehri|sahari|seheri|saheri|romjan|ramadan/i.test(command);
    const isDaily = /প্রতিদিন|দৈনিক|রোজ|রোজই|daily|everyday|every\s*day|protidin|potidin|roj|sob\s*din|shob\s*din/i.test(command);
    const isWakeup = isSehri || /ঘুম|ঘুমের|ঘুমিয়ে|ঘুমাবো|ঘুমাব|ঘুমাচ্ছি|nap|dip\s*nap|deep\s*nap|rest|বিশ্রাম|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|তুলে|ডেকে|ডাকা|ডেকে দিও|ডেকে দাও|তুলে দিও|তুলে দাও|ঘুম ভাঙা|ঘুম ভাঙ্গানি/i.test(command);
    const isNote = /(?:নোট\s*(?:করে|করো|রাখো|কর|লিখে|তুল)|note|লিখে\s*রাখো|টুকে\s*রাখো|মনে\s*রেখো)/i.test(command);
    const isExplicitReminder = /(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|মনে\s*করিয়ে|mone\s*koriye|deke\s*dio|ডেকে\s*দিও)/i.test(command);
    const isDoc = /(?:ডকুমেন্ট|ডকুমেন্টস|প্রেসক্রিপশন|প্রেস্ক্রিপশন|সার্টিফিকেট|রিপোর্ট|ভল্ট|ফাইল|পাসপোর্ট|এনআইডি|লাইসেন্স|রশিদ|কাগজপত্র|document|documents|prescription|vault|passport|nid|certificate|license|report)/i.test(command) || /\b(?:file|files|doc|docs)\b/i.test(command);
    const isDelete = /(?:ডিলিট|মুছে|delete|remove|ফেলে|ক্লিয়ার|বাতিল|ক্যান্সেল)/i.test(command);
    if (isDelete) {
      if (isDoc) {
        let doc: any = null;
        if (userId) {
          const rawSub = extractSubject(command);
          if (rawSub && rawSub.length >= 2) {
            doc = await UserDocument.findOneAndDelete({ userId, title: { $regex: new RegExp(rawSub, 'i') } });
          }
          if (!doc) {
            doc = await UserDocument.findOneAndDelete({ userId }).sort({ createdAt: -1 });
          }
        }
        return res.json({
          success: true,
          data: {
            intent: "delete_success",
            message: doc ? `ডকুমেন্ট "${doc.title}" সফলভাবে ডিলিট করা হয়েছে!` : "ডকুমেন্টটি সফলভাবে ডিলিট করা হয়েছে!"
          }
        });
      } else if (isNote) {
        let note: any = null;
        if (userId) {
          const rawSub = extractSubject(command);
          if (rawSub && rawSub.length >= 2) {
            note = await Note.findOneAndDelete({ userId, title: { $regex: new RegExp(rawSub, 'i') } });
          }
          if (!note) {
            note = await Note.findOneAndDelete({ userId }).sort({ createdAt: -1 });
          }
        }
        return res.json({
          success: true,
          data: {
            intent: "delete_success",
            message: note ? `নোট "${note.title}" সফলভাবে মুছে ফেলা হয়েছে!` : "নোটটি সফলভাবে মুছে ফেলা হয়েছে!"
          }
        });
      } else {
        let rem: any = null;
        if (userId) {
          const rawSub = extractSubject(command);
          if (rawSub && rawSub.length >= 2) {
            rem = await Reminder.findOneAndDelete({
              userId,
              $or: [
                { title: { $regex: new RegExp(rawSub, 'i') } },
                { description: { $regex: new RegExp(rawSub, 'i') } },
                { 'medicines.name': { $regex: new RegExp(rawSub, 'i') } }
              ]
            });
          }
          if (!rem) {
            rem = await Reminder.findOneAndDelete({ userId }).sort({ date: 1, time: 1 });
          }
        }
        return res.json({
          success: true,
          data: {
            intent: "delete_success",
            message: rem ? `রিমাইন্ডার "${rem.title}" সফলভাবে ডিলিট করা হয়েছে!` : "রিমাইন্ডারটি সফলভাবে ডিলিট করা হয়েছে!"
          }
        });
      }
    }

    const computedTime = parseBengaliTime(command);
    const computedDateObj = parseRelativeDate(command, computedTime);
    const computedDateStr = computedDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

    if (isWakeup) {
      intent = "create_reminder";
      const rawSubject = extractSubject(command);
      let cleanTitle = (rawSubject && rawSubject.length > 2 && !/^(আমাকে|ডেকে|তুলে|ঘুম)\b/i.test(rawSubject))
        ? rawSubject 
        : (isSehri ? "সেহরির জন্য ঘুম থেকে ওঠা 🌙" : "ঘুম থেকে ওঠা (ওয়েক-আপ অ্যালার্ম)");
      if (isSehri && (!cleanTitle || cleanTitle.includes('ঘুম থেকে ওঠা'))) {
        cleanTitle = "সেহরির জন্য ঘুম থেকে ওঠা 🌙";
      }

      let parsedTime = computedTime;
      if (isSehri && (!parsedTime || parsedTime === '10:00')) {
        parsedTime = '04:00';
      }

      parsedData = {
        title: cleanTitle,
        date: computedDateStr,
        time: parsedTime,
        category: "wakeup",
        isAlarm: true,
        repeat: isDaily ? "Daily" : "Once",
        timezone: "Asia/Dhaka"
      };
    } else if (isNote && !isExplicitReminder) {
      intent = "create_note";
      const cleanContent = command.replace(/^(?:একটি|একটা|akta|ekta)?\s*(?:নোট\s*(?:করে\s*রাখো|করো|রাখো|কর|লিখে)|লিখে\s*রাখো|note\s*(?:kore\s*rakho|koro|rakh)|save\s*note|\bnote)\s*[:：\-]?\s*(?:যে\s*)?/gi, '').trim();
      let shortTitle = 'নোট';
      if (cleanContent.includes(':') || cleanContent.includes('：')) {
        shortTitle = cleanContent.split(/[:：]/)[0].trim().slice(0, 30);
      } else {
        const words = cleanContent.split(/\s+/);
        let t = '';
        for (const w of words) {
          if ((t + ' ' + w).trim().length > 25) break;
          t = (t + ' ' + w).trim();
        }
        shortTitle = t || 'নোট';
      }
      parsedData = {
        title: shortTitle,
        content: cleanContent || command
      };
    } else if (isDoc && !isExplicitReminder) {
      if (userId) {
        const isListAllDocs =
          /(?:সব|সকল|কি\s*কি|কী\s*কী|লিস্ট|গুলো|গুলা|all|list)\s*(?:ফাইল|ডকুমেন্ট|ডকুমেন্টস|কাগজপত্র|file|files|doc|docs|document|documents)?/i.test(command) &&
          !/(?:পাসপোর্ট|এনআইডি|প্রেসক্রিপশন|সার্টিফিকেট|লাইসেন্স|passport|nid|prescription|certificate|license)/i.test(command);

        if (isListAllDocs) {
          const allDocs = await UserDocument.find({ userId })
            .select('_id title category fileName mimeType createdAt')
            .sort({ createdAt: -1 })
            .limit(15)
            .lean();
          return res.json({
            success: true,
            data: {
              intent: 'document_results',
              title: '📁 আপনার সংরক্ষিত ডকুমেন্টসমূহ',
              content:
                allDocs.length > 0
                  ? `আপনার মেমোরিতে মোট ${allDocs.length}টি ডকুমেন্ট পাওয়া গেছে:`
                  : 'আপনার ডকুমেন্ট ভল্টে এখনো কোনো ফাইল সেভ করা নেই।',
              documents: allDocs
            }
          });
        }

        const docMatch = await findMatchingDocumentWithVersion(String(userId), command);
        const foundList = docMatch.doc
          ? [docMatch.doc, ...(docMatch.allMatchingDocs || []).filter((d: any) => String(d._id) !== String((docMatch.doc as any)._id))].slice(0, 8)
          : (docMatch.relatedDocs || []).slice(0, 8);

        if (foundList.length > 0) {
          const compactDocs = foundList.map((d: any) => ({
            _id: String(d._id),
            title: d.title,
            category: d.category,
            fileName: d.fileName,
            mimeType: d.mimeType,
            createdAt: d.createdAt
          }));
          return res.json({
            success: true,
            data: {
              intent: 'document_results',
              title: docMatch.doc ? '📁 খুঁজে পাওয়া ডকুমেন্ট' : '📁 সম্পর্কিত ডকুমেন্টসমূহ',
              content: docMatch.doc
                ? `আপনার "${docMatch.doc.title}" ডকুমেন্টটি পাওয়া গেছে!`
                : `সরাসরি মিল পাওয়া যায়নি, তবে নিচের সম্পর্কিত ডকুমেন্টগুলো পাওয়া গেছে:`,
              documents: compactDocs
            }
          });
        }

        // If nothing matched specifically, still show user's recent documents if they have any
        const recentDocs = await UserDocument.find({ userId })
          .select('_id title category fileName mimeType createdAt')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean();
        if (recentDocs.length > 0) {
          return res.json({
            success: true,
            data: {
              intent: 'document_results',
              title: '📁 আপনার সংরক্ষিত ডকুমেন্টসমূহ',
              content: 'আপনার উল্লেখিত নামে সরাসরি কিছু পাওয়া যায়নি। নিচে আপনার সাম্প্রতিক ডকুমেন্টগুলো দেখানো হলো:',
              documents: recentDocs
            }
          });
        }
      }

      intent = "document_vault";
      parsedData = {
        title: "ডকুমেন্ট ভল্ট",
        content: command
      };
    } else if (command.toLowerCase().includes('phone') || command.toLowerCase().includes('call') || command.includes('ফোন') || command.includes('রিমাইন্ডার') || command.includes('মনে') || command.includes('কাল') || command.includes('আজ')) {
      intent = "create_reminder";
      parsedData = {
        title: extractSubject(command),
        date: computedDateStr,
        time: computedTime,
        category: "General",
        timezone: "Asia/Dhaka"
      };
    } else if (command.toLowerCase().includes('birthday') || command.includes('জন্মদিন') || command.includes('উইশ')) {
      intent = "create_special_date";
      parsedData = {
        title: extractSubject(command),
        type: "Birthday",
        date: computedDateStr,
        recurring: true
      };
    } else {
      // Default to reminder
      intent = "create_reminder";
      parsedData = {
        title: extractSubject(command),
        date: computedDateStr,
        time: computedTime,
        category: "General",
        timezone: "Asia/Dhaka"
      };
    }

    res.json({
      success: true,
      data: {
        intent,
        ...parsedData
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const transcribeVoice = async (req: Request, res: Response) => {
  try {
    const { audioBase64, mimeType } = req.body;
    if (!audioBase64) {
      return res.status(400).json({ success: false, message: 'Audio data is required' });
    }
    const audioBuffer = Buffer.from(audioBase64, 'base64');
    const text = await transcribeAudioMessage(audioBuffer, mimeType || 'audio/webm');
    res.json({ success: true, text });
  } catch (error: any) {
    console.error('transcribeVoice endpoint error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const synthesizeVoiceReply = async (req: Request, res: Response) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Text is required for TTS' });
    }

    const result = await synthesizeBanglaFemaleVoice(text);
    if (!result) {
      return res.status(503).json({ success: false, message: 'Voice synthesis temporarily unavailable' });
    }

    res.json({
      success: true,
      audioBase64: result.buffer.toString('base64'),
      mimeType: result.mimeType,
      engine: result.engine
    });
  } catch (error: any) {
    console.error('synthesizeVoiceReply error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const generateWish = async (req: Request, res: Response) => {
  try {
    const { person, occasion, tone, language, extraPrompt } = req.body;
    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne();
        apiKey = settings?.geminiApiKey;
      } catch (dbErr) {}
    }

    if (apiKey) {
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({
          model: 'gemini-3.5-flash-lite',
          generationConfig: { temperature: 0.3, maxOutputTokens: 500 }
        });

        const prompt = `Write a heartfelt, personalized ${language === 'en' ? 'English' : 'Bengali'} greeting/wish message.
Recipient: "${person || 'Loved one'}"
Occasion: "${occasion || 'Birthday'}"
Tone/Style: "${tone || 'Warm & Loving'}"
${extraPrompt ? `Special Note/Context: "${extraPrompt}"` : ''}

Rules:
1. Return ONLY the message lines (2-3 sentences), separated by newlines.
2. Do NOT add markdown tags, JSON, or introductory conversational text.`;

        const result = await model.generateContent(prompt);
        const wishText = result.response.text().trim();
        if (wishText) {
          return res.json({ success: true, wish: wishText });
        }
      } catch (aiErr) {
        console.warn('Gemini generateWish error, using template fallback:', aiErr);
      }
    }

    // High quality fallback
    const fallbackMap: Record<string, string> = {
      birthday: `শুভ জন্মদিন ${person || 'প্রিয়জন'}! আপনার জীবনের প্রতিটি দিন ভরে উঠুক অনাবিল আনন্দ আর সাফল্যে। অনেক অনেক শুভকামনা!`,
      anniversary: `শুভ বিবাহবার্ষিকী ${person || 'প্রিয়জন'}! আপনাদের ভালোবাসার বন্ধন অটুট থাকুক চিরদিন।`,
      eid: `ঈদ মোবারক ${person || 'প্রিয়জন'}! এই ঈদের আনন্দ ছড়িয়ে পড়ুক আপনার পুরো পরিবারে।`,
      newyear: `শুভ নববর্ষ ${person || 'প্রিয়জন'}! নতুন বছর আপনার জীবনে বয়ে নিয়ে আসুক অফুরন্ত খুশি ও সাফল্য।`,
      general: `আপনার জন্য রইল আন্তরিক শুভেচ্ছা ও অফুরন্ত ভালোবাসা!`
    };

    const wish = fallbackMap[occasion?.toLowerCase()] || `শুভকামনা রইল ${person || 'প্রিয়জন'}! আপনার জীবনের সকল চাওয়া পূর্ণ হোক।`;
    res.json({ success: true, wish });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const parseVoiceWish = async (req: Request, res: Response) => {
  try {
    const { command } = req.body;
    if (!command || !command.trim()) {
      return res.status(400).json({ success: false, message: 'Command is required' });
    }

    let apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      try {
        const settings = await SystemSettings.findOne();
        apiKey = settings?.geminiApiKey;
      } catch (dbErr) {}
    }

    const computedTime = parseBengaliTime(command);
    const computedDateObj = parseRelativeDate(command, computedTime);
    const computedDateStr = computedDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });

    // Extract any phone number in command (e.g. 017XXXXXXXX, 018..., etc.)
    const phoneMatch = command.replace(/[\s\-]/g, '').match(/(?:\+?88)?01[3-9]\d{8}/);
    const extractedPhone = phoneMatch ? (phoneMatch[0].startsWith('+88') ? phoneMatch[0].slice(3) : phoneMatch[0].startsWith('88') ? phoneMatch[0].slice(2) : phoneMatch[0]) : '';

    let geminiData: any = null;
    if (apiKey) {
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({
          model: 'gemini-3.5-flash-lite',
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 600
          }
        });

        const prompt = `Analyze this Bengali/English wish instruction from a user: "${command}"
Task:
1. Identify the occasion: "birthday" | "anniversary" | "eid" | "newyear" | "valentine" | "mothersday" | "fathersday" | "congratulations" | "love" | "general"
2. Identify the recipient name/relation (e.g. "স্ত্রী", "বন্ধু", "মা", "রাহুল", "সহধর্মিণী")
3. Compose a beautiful, heartfelt Bengali wish message (2-3 sentences) suitable for this person and occasion.
4. Set a suitable Bengali title (e.g. "শুভ জন্মদিন", "শুভ বিবাহবার্ষিকী", "ঈদ মোবারক").

Return ONLY a raw JSON object with this exact shape:
{
  "occasion": "birthday",
  "recipient": "স্ত্রী",
  "title": "শুভ জন্মদিন",
  "body": [
    "প্রিয় স্ত্রী,",
    "শুভ জন্মদিন! তোমার জীবনের প্রতিটি দিন যেন সুখ, শান্তি ও অনাবিল ভালোবাসায় ভরে থাকে।",
    "সারাজীবন এভাবে আমার পাশে থাকার জন্য তোমাকে অনেক ধন্যবাদ।"
  ]
}`;

        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Gemini timeout for parseVoiceWish')), 10000)
        );

        const result: any = await Promise.race([
          model.generateContent(prompt),
          timeoutPromise
        ]);

        const rawText = result.response.text().trim();
        const cleanJson = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          geminiData = JSON.parse(jsonMatch[0]);
        }
      } catch (gemErr) {
        console.warn('Gemini parseVoiceWish fallback:', gemErr);
      }
    }

    // Fallback if Gemini failed or no API key
    if (!geminiData) {
      let occasion = 'birthday';
      let title = 'শুভ জন্মদিন';
      if (/বিবাহ|বার্ষিকী|anniversary/i.test(command)) {
        occasion = 'anniversary';
        title = 'শুভ বিবাহবার্ষিকী';
      } else if (/ঈদ|eid/i.test(command)) {
        occasion = 'eid';
        title = 'ঈদ মোবারক';
      } else if (/নববর্ষ|new\s*year/i.test(command)) {
        occasion = 'newyear';
        title = 'শুভ নববর্ষ';
      } else if (/ভালোবাসা|valentine/i.test(command)) {
        occasion = 'valentine';
        title = 'শুভ ভালোবাসা দিবস';
      } else if (/মা\s*দিবস|আম্মু|মা/i.test(command)) {
        occasion = 'mothersday';
        title = 'শুভ মা দিবস';
      } else if (/বাবা\s*দিবস|আব্বু|বাবা/i.test(command)) {
        occasion = 'fathersday';
        title = 'শুভ বাবা দিবস';
      }

      let recipient = 'প্রিয়জন';
      if (/স্ত্রী|বউ|সহধর্মিণী|wife/i.test(command)) recipient = 'স্ত্রী';
      else if (/মা|আম্মু|আম্মা|mom|mother/i.test(command)) recipient = 'মা';
      else if (/বাবা|আব্বু|আব্বা|dad|father/i.test(command)) recipient = 'বাবা';
      else if (/বন্ধু|দোস্ত|ফ্রেন্ড|friend/i.test(command)) recipient = 'বন্ধু';
      else if (/ভাই|ভাইয়া|bhai/i.test(command)) recipient = 'ভাই';
      else if (/বোন|অপু|apu|sister/i.test(command)) recipient = 'বোন';

      geminiData = {
        occasion,
        recipient,
        title,
        body: [
          `প্রিয় ${recipient},`,
          `${title}! তোমার হাসিমুখ যেন চিরকাল এমন উজ্জ্বল থাকে। জীবনের প্রতিটি পদক্ষেপে তোমার জন্য রইল অফুরন্ত শুভকামনা।`,
          `সবসময় ভালো থেকো এবং সুস্থ থেকো।`
        ]
      };
    }

    res.json({
      success: true,
      data: {
        ...geminiData,
        recipientPhone: extractedPhone,
        date: computedDateStr,
        time: computedTime
      }
    });
  } catch (error: any) {
    console.error('parseVoiceWish error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};
