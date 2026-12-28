import { Request, Response } from 'express';
import User from '../models/User';
import Note from '../models/Note';
import Activity from '../models/Activity';
import Reminder from '../models/Reminder';
import Wish from '../models/Wish';
import Subscription from '../models/Subscription';
import Expense from '../models/Expense';
import Debt from '../models/Debt';
import TodoList from '../models/TodoList';
import SpecialDate from '../models/SpecialDate';
import Contact from '../models/Contact';
import UserDocument from '../models/UserDocument';
import OtpToken from '../models/OtpToken';
import UserUsageLog from '../models/UserUsageLog';
import Investment from '../models/Investment';
import { checkUserAccess } from '../utils/subscriptionHelper';

import SystemLog from '../models/SystemLog';
import WishTemplate from '../models/WishTemplate';
import Admin from '../models/Admin';
import SystemSettings from '../models/SystemSettings';
import ErrorLog from '../models/ErrorLog';
import AITrainingRule from '../models/AITrainingRule';
import VoiceCallAudio, { VoiceCallCategory } from '../models/VoiceCallAudio';
import { updateMaintenanceCache } from '../services/maintenanceService';
import { synthesizeBanglaFemaleVoice } from '../services/voiceReplyService';
import { getPublicVoiceAudioUrl, triggerAwajAlarmVoiceCall, normalizeBDCallNumber } from '../services/voiceCallService';
import { sendLoginWelcomeMessage } from './authController';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'smriti_secret_key_2026';

export const protectAdmin = async (req: Request, res: Response, next: Function) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
    if (!token) {
      return res.status(401).json({ success: false, message: 'Admin authorization required' });
    }

    const decoded = jwt.verify(token, JWT_SECRET) as { id?: string; role?: string };
    if (!decoded?.id || decoded.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Forbidden: Admin access required' });
    }

    const admin = await Admin.findById(decoded.id).select('_id email');
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Admin account not found' });
    }

    (req as any).admin = admin;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired admin token' });
  }
};

export const setupAdmin = async (req: Request, res: Response) => {
  try {
    const existingCount = await Admin.countDocuments();
    if (existingCount > 0) {
      return res.status(403).json({ success: false, message: 'Admin already configured' });
    }
    const { email, password } = req.body;
    await Admin.create({ email, password });
    res.json({ success: true, message: 'Admin created successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const loginAdmin = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    const admin = await Admin.findOne({ email });

    if (!admin || admin.password !== password) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const token = jwt.sign({ id: admin._id, role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ success: true, token });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAnalytics = async (req: Request, res: Response) => {
  try {
    console.log("Admin Analytics requested");
    const totalUsers = await User.countDocuments();
    const activeSubscribers = await User.countDocuments({ isSubscribed: true });
    const inactiveSubscribers = await User.countDocuments({ isSubscribed: false });
    
    const totalNotes = await Note.countDocuments();
    const totalActivities = await Activity.countDocuments();
    const totalReminders = await Reminder.countDocuments();
    const totalWishes = await Wish.countDocuments();
    
    // Aggregate wishes by status
    const wishesByStatus = await Wish.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    // Fetch recent delivery logs
    const recentLogs = await SystemLog.find().sort({ createdAt: -1 }).limit(50);

    res.json({
      success: true,
      data: {
        totalUsers,
        activeSubscribers,
        inactiveSubscribers,
        totalNotes,
        totalActivities,
        totalReminders,
        totalWishes,
        wishesByStatus,
        recentLogs
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Fetch all users with basic usage stats & trial status
export const getUsers = async (req: Request, res: Response) => {
  try {
    const users = await User.find().select('-__v').sort({ createdAt: -1 }).lean();

    const [remAgg, noteAgg, expAgg, usageAgg] = await Promise.all([
      Reminder.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]),
      Note.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]),
      Expense.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]),
      UserUsageLog.aggregate([
        {
          $group: {
            _id: '$userId',
            activeDays: { $sum: 1 },
            waCount: { $sum: '$whatsappCount' },
            webCount: { $sum: '$webCount' }
          }
        }
      ])
    ]);

    const toMap = (rows: any[]) => {
      const m = new Map<string, any>();
      for (const r of rows) {
        if (r?._id) m.set(String(r._id), r);
      }
      return m;
    };
    const remMap = toMap(remAgg);
    const noteMap = toMap(noteAgg);
    const expMap = toMap(expAgg);
    const usageMap = toMap(usageAgg);

    const enrichedUsers = users.map((u: any) => {
      const id = String(u._id);
      const access = checkUserAccess(u);
      const uStat = usageMap.get(id);
      return {
        ...u,
        accessStatus: access.status,
        isTrialActive: access.isTrial,
        isTrialExpired: access.isExpired,
        trialRemainingHours: access.trialRemainingHours,
        usageSummary: {
          reminders: remMap.get(id)?.count || 0,
          notes: noteMap.get(id)?.count || 0,
          expenses: expMap.get(id)?.count || 0,
          activeDays: uStat?.activeDays || 0,
          whatsappMessages: u.whatsappMessageCount || uStat?.waCount || 0,
          webVisits: uStat?.webCount || 0
        }
      };
    });

    res.json({ success: true, users: enrichedUsers });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Detailed per-user activity & trial usage report
export const getUserActivityReport = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user: any = await User.findById(id).select('-__v').lean();
    if (!user) {
      return res.status(404).json({ success: false, message: 'ইউজার পাওয়া যায়নি।' });
    }

    const access = checkUserAccess(user);

    const [
      remindersCount,
      notesCount,
      expensesCount,
      incomesCount,
      debtsCount,
      wishesCount,
      docsCount,
      investmentsCount,
      dailyLogs,
      recentReminders,
      recentNotes,
      recentExpenses
    ] = await Promise.all([
      Reminder.countDocuments({ userId: id }),
      Note.countDocuments({ userId: id }),
      Expense.countDocuments({ userId: id, entryType: { $ne: 'income' } }),
      Expense.countDocuments({ userId: id, entryType: 'income' }),
      Debt.countDocuments({ userId: id }),
      Wish.countDocuments({ userId: id }),
      UserDocument.countDocuments({ userId: id }),
      Investment.countDocuments({ userId: id }),
      UserUsageLog.find({ userId: id }).sort({ dateStr: -1 }).limit(30).lean(),
      Reminder.find({ userId: id }).select('title date time status createdAt').sort({ createdAt: -1 }).limit(8).lean(),
      Note.find({ userId: id }).select('title createdAt').sort({ createdAt: -1 }).limit(8).lean(),
      Expense.find({ userId: id }).select('title amount entryType createdAt').sort({ createdAt: -1 }).limit(8).lean()
    ]);

    const totalWhatsAppFromLogs = dailyLogs.reduce((sum: number, l: any) => sum + (l.whatsappCount || 0), 0);
    const totalWebFromLogs = dailyLogs.reduce((sum: number, l: any) => sum + (l.webCount || 0), 0);

    const recentMessages = dailyLogs
      .flatMap((l: any) =>
        (l.recentMessages || []).map((m: any) => ({
          text: m.text,
          at: m.at,
          dateStr: l.dateStr
        }))
      )
      .sort((a: any, b: any) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 20);

    const recentActions = [
      ...recentReminders.map((r: any) => ({
        kind: 'রিমাইন্ডার',
        title: r.title,
        at: r.createdAt
      })),
      ...recentNotes.map((n: any) => ({
        kind: 'নোট',
        title: n.title,
        at: n.createdAt
      })),
      ...recentExpenses.map((e: any) => ({
        kind: e.entryType === 'income' ? 'আয়' : 'খরচ',
        title: `${e.title} (৳${e.amount})`,
        at: e.createdAt
      }))
    ]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 15);

    res.json({
      success: true,
      report: {
        user: {
          _id: user._id,
          name: user.name,
          mobile: user.mobile,
          whatsapp: user.whatsapp,
          createdAt: user.createdAt,
          trialStartDate: user.trialStartDate,
          trialEndDate: user.trialEndDate,
          isSubscribed: user.isSubscribed,
          lastActiveAt: user.lastActiveAt,
          lastWhatsAppAt: user.lastWhatsAppAt,
          lastWebActiveAt: user.lastWebActiveAt,
          accessStatus: access.status,
          accessMessage: access.message,
          trialRemainingHours: access.trialRemainingHours,
          trialRemainingDays: access.trialRemainingDays
        },
        counts: {
          whatsappMessages: Math.max(user.whatsappMessageCount || 0, totalWhatsAppFromLogs),
          webVisits: totalWebFromLogs,
          activeDays: dailyLogs.length,
          reminders: remindersCount,
          notes: notesCount,
          expenses: expensesCount,
          incomes: incomesCount,
          debts: debtsCount,
          wishes: wishesCount,
          documents: docsCount,
          investments: investmentsCount
        },
        dailyLogs: dailyLogs.map((l: any) => ({
          dateStr: l.dateStr,
          whatsappCount: l.whatsappCount || 0,
          webCount: l.webCount || 0,
          lastWhatsAppAt: l.lastWhatsAppAt,
          lastWebAt: l.lastWebAt
        })),
        recentMessages,
        recentActions
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Toggle user subscription status
export const toggleSubscription = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    user.isSubscribed = !user.isSubscribed;
    await user.save();
    
    res.json({ success: true, isSubscribed: user.isSubscribed, message: 'Subscription updated' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Permanently delete a user and wipe subscription & associated records
export const deleteUser = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'ইউজার পাওয়া যায়নি।' });
    }

    // Safety: Protect super admin / system developer account
    if (user.isAdmin || user.mobile === '01734042131') {
      return res.status(403).json({ success: false, message: 'অ্যাডমিন অ্যাকাউন্ট ডিলিট করা সম্ভব নয়।' });
    }

    const cleanMobile = user.mobile;

    // Remove user and all related records completely
    await Promise.all([
      User.findByIdAndDelete(id),
      Subscription.deleteMany({
        $or: [
          { userId: user._id },
          ...(cleanMobile ? [
            { msisdn: cleanMobile },
            { subscriberId: `tel:88${cleanMobile}` },
            { subscriberId: cleanMobile }
          ] : [])
        ]
      }),
      cleanMobile ? OtpToken.deleteMany({ mobile: cleanMobile }) : Promise.resolve(),
      Note.deleteMany({ userId: id }),
      Reminder.deleteMany({ userId: id }),
      Wish.deleteMany({ userId: id }),
      Activity.deleteMany({ userId: id }),
      Expense.deleteMany({ userId: id }),
      Debt.deleteMany({ userId: id }),
      TodoList.deleteMany({ userId: id }),
      SpecialDate.deleteMany({ userId: id }),
      Contact.deleteMany({ userId: id }),
      UserDocument.deleteMany({ userId: id }),
      UserUsageLog.deleteMany({ userId: id })
    ]);

    res.json({
      success: true,
      message: 'ইউজার এবং সম্পর্কিত সাবস্ক্রিপশন সফলভাবে মুছে ফেলা হয়েছে।'
    });
  } catch (error: any) {
    console.error('deleteUser error:', error);
    res.status(500).json({ success: false, message: error.message || 'ইউজার ডিলিট করা সম্ভব হয়নি।' });
  }
};

// Create or activate a demo user with full subscription pass
export const createDemoUser = async (req: Request, res: Response) => {
  try {
    const { mobile, name } = req.body;
    if (!mobile || !String(mobile).trim()) {
      return res.status(400).json({ success: false, message: 'মোবাইল নম্বর দেওয়া আবশ্যক' });
    }

    let cleanMobile = String(mobile).trim().replace(/[^\d]/g, '');
    if (cleanMobile.startsWith('880')) {
      cleanMobile = cleanMobile.substring(2);
    }
    if (cleanMobile.length < 10) {
      return res.status(400).json({ success: false, message: 'সঠিক মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)' });
    }

    const userName = name?.trim() || 'Demo Tester';

    let user = await User.findOne({
      $or: [
        { mobile: cleanMobile },
        { whatsapp: cleanMobile },
        { mobile: '88' + cleanMobile },
        { whatsapp: '88' + cleanMobile }
      ]
    });

    if (!user) {
      user = await User.create({
        name: userName,
        email: `${cleanMobile}@smritilife.com`,
        mobile: cleanMobile,
        whatsapp: cleanMobile,
        isSubscribed: true,
        deviceIds: [],
        district: 'Dhaka',
        honorific: 'ভাই'
      });
    } else {
      user.name = userName;
      user.isSubscribed = true;
      user.mobile = cleanMobile;
      user.whatsapp = cleanMobile;
      await user.save();
    }

    // Ensure Subscription record exists with SUBSCRIBED status
    let sub = await Subscription.findOne({
      $or: [{ userId: user._id }, { msisdn: cleanMobile }]
    });

    if (!sub) {
      await Subscription.create({
        userId: user._id,
        msisdn: cleanMobile,
        requestId: `DEMO_${Date.now()}`,
        requestTime: new Date().toISOString(),
        amount: 190,
        status: 'SUBSCRIBED',
        paymentOption: 'Admin Demo Pass'
      });
    } else {
      sub.status = 'SUBSCRIBED';
      await sub.save();
    }

    // Send welcome WhatsApp message to the demo user immediately
    sendLoginWelcomeMessage(cleanMobile, userName);

    res.json({
      success: true,
      message: `ডেমো ইউজার (${cleanMobile}) সফলভাবে অ্যাক্টিভ করা হয়েছে!`,
      user
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Template Management
export const getTemplates = async (req: Request, res: Response) => {
  try {
    const templates = await WishTemplate.find().sort({ createdAt: -1 });
    res.json({ success: true, templates });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createTemplate = async (req: Request, res: Response) => {
  try {
    const { name, category, content, type } = req.body;
    const template = new WishTemplate({ name, category, content, type, isSystem: true });
    await template.save();
    res.status(201).json({ success: true, template });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateTemplate = async (req: Request, res: Response) => {
  try {
    const template = await WishTemplate.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!template) return res.status(404).json({ success: false, message: 'Template not found' });
    res.json({ success: true, template });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteTemplate = async (req: Request, res: Response) => {
  try {
    await WishTemplate.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Template deleted' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// --- Reminders Management (Privacy-Protected Anonymous Aggregates Only) ---
export const getAllReminders = async (req: Request, res: Response) => {
  try {
    const [total, byStatusAgg, byCategoryAgg] = await Promise.all([
      Reminder.countDocuments(),
      Reminder.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Reminder.aggregate([
        { $group: { _id: { $ifNull: ['$category', 'general'] }, count: { $sum: 1 } } }
      ])
    ]);

    const byStatus: Record<string, number> = {};
    for (const row of byStatusAgg) {
      byStatus[row._id || 'Unknown'] = row.count;
    }

    const byCategory: Record<string, number> = {};
    for (const row of byCategoryAgg) {
      byCategory[row._id || 'general'] = row.count;
    }

    res.json({
      success: true,
      privacyProtected: true,
      reminders: [],
      stats: {
        total,
        byStatus,
        byCategory
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteAnyReminder = async (_req: Request, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'ইউজার প্রাইভেসি সুরক্ষার কারণে অ্যাডমিন প্যানেল থেকে ব্যক্তিগত রিমাইন্ডার দেখা বা মুছা অনুমোদিত নয়।'
  });
};

// --- Wishes Management (Privacy-Protected Anonymous Aggregates Only) ---
export const getAllWishes = async (req: Request, res: Response) => {
  try {
    const [total, byStatusAgg, byMethodAgg] = await Promise.all([
      Wish.countDocuments(),
      Wish.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Wish.aggregate([
        { $group: { _id: { $ifNull: ['$method', 'whatsapp'] }, count: { $sum: 1 } } }
      ])
    ]);

    const byStatus: Record<string, number> = {};
    for (const row of byStatusAgg) {
      byStatus[row._id || 'unknown'] = row.count;
    }

    const byMethod: Record<string, number> = {};
    for (const row of byMethodAgg) {
      byMethod[row._id || 'whatsapp'] = row.count;
    }

    res.json({
      success: true,
      privacyProtected: true,
      wishes: [],
      stats: {
        total,
        byStatus,
        byMethod
      }
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteAnyWish = async (_req: Request, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'ইউজার প্রাইভেসি সুরক্ষার কারণে অ্যাডমিন প্যানেল থেকে ব্যক্তিগত উইশ দেখা বা মুছা অনুমোদিত নয়।'
  });
};

// --- System Settings ---
export const getSettings = async (req: Request, res: Response) => {
  try {
    let settings = await SystemSettings.findOne();
    if (!settings) {
      settings = await SystemSettings.create({});
    }
    res.json({ success: true, settings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateSettings = async (req: Request, res: Response) => {
  try {
    let settings = await SystemSettings.findOne();
    if (!settings) {
      settings = await SystemSettings.create(req.body);
    } else {
      Object.assign(settings, req.body);
      await settings.save();
    }
    
    // Immediately update in-memory maintenance cache
    updateMaintenanceCache({
      isMaintenanceMode: Boolean(settings.isMaintenanceMode),
      maintenanceTitle: settings.maintenanceTitle,
      maintenanceMessage: settings.maintenanceMessage,
      maintenanceEstimatedTime: settings.maintenanceEstimatedTime,
      maintenanceAllowedIps: settings.maintenanceAllowedIps
    });

    res.json({ success: true, settings });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getErrorLogs = async (req: Request, res: Response) => {
  try {
    const errors = await ErrorLog.find().populate('userId', 'name mobile email').sort({ createdAt: -1 }).limit(100);
    res.json({ success: true, errors });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const logClientError = async (req: Request, res: Response) => {
  try {
    const { message, stack, path, userId } = req.body;
    await ErrorLog.create({
      source: 'Frontend',
      message,
      stack,
      path,
      userId: userId || undefined
    });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// --- Dynamic AI Training Rules CRUD ---
export const getTrainingRules = async (req: Request, res: Response) => {
  try {
    const rules = await AITrainingRule.find().sort({ createdAt: -1 });
    res.json({ success: true, rules });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createTrainingRule = async (req: Request, res: Response) => {
  try {
    const { rule, exampleInput, exampleOutput, category } = req.body;
    if (!rule || rule.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'Rule content is required' });
    }
    const newRule = await AITrainingRule.create({
      rule: rule.trim(),
      exampleInput: exampleInput?.trim(),
      exampleOutput: exampleOutput?.trim(),
      category: category || 'general',
      addedBy: 'Admin Panel',
      isActive: true
    });
    res.status(201).json({ success: true, rule: newRule });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateTrainingRule = async (req: Request, res: Response) => {
  try {
    const updated = await AITrainingRule.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updated) return res.status(404).json({ success: false, message: 'Rule not found' });
    res.json({ success: true, rule: updated });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteTrainingRule = async (req: Request, res: Response) => {
  try {
    await AITrainingRule.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Rule deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// --- Admin Voice Call Audio Management (Free Edge-TTS & Static Uploads) ---
const VALID_CALL_CATEGORIES: VoiceCallCategory[] = ['wakeup', 'sehri', 'meeting', 'medicine', 'general', 'custom'];

const formatAdminVoiceAudioDto = (doc: any) => ({
  _id: doc._id,
  title: doc.title,
  callCategory: doc.callCategory,
  scriptText: doc.scriptText,
  voiceName: doc.voiceName,
  sourceType: doc.sourceType,
  mimeType: doc.mimeType,
  fileSizeBytes: doc.fileSizeBytes,
  engine: doc.engine,
  isActiveForCategory: doc.isActiveForCategory,
  audioUrl: getPublicVoiceAudioUrl(doc._id.toString()),
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt
});

export const getVoiceAudios = async (req: Request, res: Response) => {
  try {
    const [clips, settings] = await Promise.all([
      VoiceCallAudio.find({ isDynamicTemp: false })
        .select('-audioBase64')
        .sort({ isActiveForCategory: -1, updatedAt: -1 })
        .lean(),
      SystemSettings.findOne().select('voiceCallMode').lean()
    ]);

    res.json({
      success: true,
      voiceCallMode: settings?.voiceCallMode || 'edge_dynamic',
      hasAwajToken: Boolean((process.env.AWAJ_API_TOKEN || '').trim()),
      audios: clips.map(formatAdminVoiceAudioDto)
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createVoiceAudio = async (req: Request, res: Response) => {
  try {
    const {
      title,
      callCategory = 'general',
      scriptText = '',
      voiceName = 'bn-BD-NabanitaNeural',
      sourceType = 'edge-tts',
      audioBase64,
      mimeType,
      isActiveForCategory = false
    } = req.body;

    if (!title || String(title).trim().length < 2) {
      return res.status(400).json({ success: false, message: 'অডিও ক্লিপের নাম (Title) দিন।' });
    }

    const safeCategory: VoiceCallCategory = VALID_CALL_CATEGORIES.includes(callCategory) ? callCategory : 'general';

    let finalBase64 = '';
    let finalMime = mimeType || 'audio/mpeg';
    let finalScript = String(scriptText || '').trim();
    let finalEngine = 'edge-neural';
    let finalSize = 0;

    if (sourceType === 'upload') {
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ success: false, message: 'অডিও ফাইল আপলোড করুন।' });
      }
      const dataUrlMatch = audioBase64.match(/^data:([^;]+);base64,(.+)$/i);
      const rawBase64 = dataUrlMatch ? dataUrlMatch[2] : audioBase64;
      if (dataUrlMatch && dataUrlMatch[1]) {
        finalMime = dataUrlMatch[1];
      }
      const buf = Buffer.from(rawBase64, 'base64');
      if (buf.length < 256 || buf.length > 5 * 1024 * 1024) {
        return res.status(400).json({ success: false, message: 'অডিও ফাইলের সাইজ সঠিক নয় (সর্বোচ্চ ৫ মেগাবাইট)।' });
      }
      finalBase64 = rawBase64;
      finalSize = buf.length;
      finalEngine = 'upload';
    } else {
      if (!finalScript || finalScript.length < 5) {
        return res.status(400).json({ success: false, message: 'ভয়েস তৈরি করার জন্য বাংলা টেক্সট লিখুন।' });
      }
      const selectedVoice = voiceName === 'bn-BD-PradeepNeural' ? 'bn-BD-PradeepNeural' : 'bn-BD-NabanitaNeural';
      const synth = await synthesizeBanglaFemaleVoice(finalScript, selectedVoice);
      if (!synth || !synth.buffer) {
        return res.status(500).json({ success: false, message: 'Edge-TTS দিয়ে অডিও তৈরি করা যায়নি। আবার চেষ্টা করুন।' });
      }
      finalBase64 = synth.buffer.toString('base64');
      finalMime = synth.mimeType || 'audio/mpeg';
      finalScript = synth.speechText || finalScript;
      finalEngine = synth.engine;
      finalSize = synth.buffer.length;
    }

    if (Boolean(isActiveForCategory)) {
      await VoiceCallAudio.updateMany(
        { callCategory: safeCategory, isDynamicTemp: false },
        { $set: { isActiveForCategory: false } }
      );
    }

    const created = await VoiceCallAudio.create({
      title: String(title).trim(),
      callCategory: safeCategory,
      scriptText: finalScript,
      voiceName: sourceType === 'upload' ? 'upload' : (voiceName === 'bn-BD-PradeepNeural' ? 'bn-BD-PradeepNeural' : 'bn-BD-NabanitaNeural'),
      sourceType: sourceType === 'upload' ? 'upload' : 'edge-tts',
      audioBase64: finalBase64,
      mimeType: finalMime,
      fileSizeBytes: finalSize,
      engine: finalEngine,
      isActiveForCategory: Boolean(isActiveForCategory),
      isDynamicTemp: false
    });

    res.status(201).json({
      success: true,
      audio: formatAdminVoiceAudioDto(created)
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateVoiceAudio = async (req: Request, res: Response) => {
  try {
    const existing = await VoiceCallAudio.findOne({ _id: req.params.id, isDynamicTemp: false });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'অডিও ক্লিপ পাওয়া যায়নি।' });
    }

    const { title, callCategory, scriptText, voiceName, isActiveForCategory, regenerate } = req.body;

    if (typeof title === 'string' && title.trim()) {
      existing.title = title.trim();
    }
    if (callCategory && VALID_CALL_CATEGORIES.includes(callCategory)) {
      existing.callCategory = callCategory;
    }
    if (typeof scriptText === 'string') {
      existing.scriptText = scriptText.trim();
    }
    if (voiceName === 'bn-BD-PradeepNeural' || voiceName === 'bn-BD-NabanitaNeural') {
      existing.voiceName = voiceName;
    }

    if (regenerate && existing.sourceType === 'edge-tts') {
      if (!existing.scriptText || existing.scriptText.length < 5) {
        return res.status(400).json({ success: false, message: 'অডিও রিজেনারেট করতে টেক্সট দিন।' });
      }
      const synth = await synthesizeBanglaFemaleVoice(existing.scriptText, existing.voiceName);
      if (!synth || !synth.buffer) {
        return res.status(500).json({ success: false, message: 'Edge-TTS দিয়ে অডিও রিজেনারেট ব্যর্থ হয়েছে।' });
      }
      existing.audioBase64 = synth.buffer.toString('base64');
      existing.mimeType = synth.mimeType || 'audio/mpeg';
      existing.scriptText = synth.speechText || existing.scriptText;
      existing.engine = synth.engine;
      existing.fileSizeBytes = synth.buffer.length;
    }

    if (typeof isActiveForCategory === 'boolean') {
      if (isActiveForCategory) {
        await VoiceCallAudio.updateMany(
          { _id: { $ne: existing._id }, callCategory: existing.callCategory, isDynamicTemp: false },
          { $set: { isActiveForCategory: false } }
        );
      }
      existing.isActiveForCategory = isActiveForCategory;
    }

    await existing.save();
    res.json({ success: true, audio: formatAdminVoiceAudioDto(existing) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteVoiceAudio = async (req: Request, res: Response) => {
  try {
    await VoiceCallAudio.findOneAndDelete({ _id: req.params.id, isDynamicTemp: false });
    res.json({ success: true, message: 'অডিও ক্লিপ মুছে ফেলা হয়েছে।' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateVoiceCallMode = async (req: Request, res: Response) => {
  try {
    const { voiceCallMode } = req.body;
    if (!['edge_dynamic', 'admin_static_only', 'awaj_direct_tts'].includes(voiceCallMode)) {
      return res.status(400).json({ success: false, message: 'Invalid voiceCallMode' });
    }

    let settings = await SystemSettings.findOne();
    if (!settings) {
      settings = await SystemSettings.create({ voiceCallMode });
    } else {
      settings.voiceCallMode = voiceCallMode;
      await settings.save();
    }

    res.json({ success: true, voiceCallMode: settings.voiceCallMode });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const sendTestVoiceAudioCall = async (req: Request, res: Response) => {
  try {
    const { phone, clipId, scriptText, title } = req.body;
    const cleanPhone = normalizeBDCallNumber(String(phone || ''));
    if (!cleanPhone) {
      return res.status(400).json({ success: false, message: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' });
    }

    let forceAudioUrl: string | undefined;
    let forceScriptText = typeof scriptText === 'string' ? scriptText.trim() : undefined;

    if (clipId) {
      const clip = await VoiceCallAudio.findOne({ _id: clipId, isDynamicTemp: false })
        .select('_id scriptText title')
        .lean();
      if (!clip) {
        return res.status(404).json({ success: false, message: 'অডিও ক্লিপ পাওয়া যায়নি।' });
      }
      forceAudioUrl = getPublicVoiceAudioUrl(clip._id.toString());
      forceScriptText = clip.scriptText || clip.title;
    }

    const result = await triggerAwajAlarmVoiceCall({
      phone: cleanPhone,
      title: title || 'অ্যাডমিন টেস্ট কল',
      forceAudioUrl,
      forceScriptText
    });

    if (!result.success) {
      return res.status(502).json({
        success: false,
        message: `টেস্ট কল ব্যর্থ হয়েছে (${result.reason || 'unknown'})`,
        result
      });
    }

    res.json({
      success: true,
      message: `${cleanPhone} নম্বরে ভয়েস কল পাঠানো হয়েছে (${result.deliveryMethod === 'direct_audio_url' ? 'ফ্রি Edge-TTS / স্ট্যাটিক অডিও URL' : 'Direct-TTS ফলব্যাক'})!`,
      result
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

