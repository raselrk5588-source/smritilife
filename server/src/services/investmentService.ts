import mongoose from 'mongoose';
import Investment, { IInvestment, InvestmentCategory } from '../models/Investment';
import { formatTaka, enToBnDigits } from './expenseService';

export interface InvestmentCategoryInfo {
  id: InvestmentCategory;
  nameBn: string;
  icon: string;
  keywords: string[];
}

export const INVESTMENT_CATEGORIES: InvestmentCategoryInfo[] = [
  {
    id: 'business',
    nameBn: 'ব্যবসা',
    icon: '🏢',
    keywords: ['ব্যবসা', 'দোকান', 'shop', 'business', 'store', 'trade', 'কোম্পানি', 'company', 'project', 'প্রজেক্ট']
  },
  {
    id: 'stock',
    nameBn: 'শেয়ার মার্কেট',
    icon: '📈',
    keywords: ['শেয়ার', 'শেয়ার', 'শেয়ার মার্কেট', 'stock', 'share', 'dse', 'mutual fund', 'বন্ড', 'bond']
  },
  {
    id: 'property',
    nameBn: 'জমি ও প্রপার্টি',
    icon: '🏠',
    keywords: ['জমি', 'ফ্ল্যাট', 'বাড়ি', 'বাড়ি', 'প্লট', 'land', 'flat', 'property', 'real estate', 'plot']
  },
  {
    id: 'savings',
    nameBn: 'সঞ্চয়পত্র ও এফডিআর',
    icon: '🏦',
    keywords: ['সঞ্চয়পত্র', 'সঞ্চয়পত্র', 'এফডিআর', 'ডিপিএস', 'fdr', 'dps', 'sanchaypatra', 'bank', 'ব্যাংক', 'fixed deposit']
  },
  {
    id: 'partnership',
    nameBn: 'পার্টনারশিপ',
    icon: '🤝',
    keywords: ['পার্টনার', 'পার্টনারশিপ', 'partner', 'partnership', 'বন্ধু', 'ভাই']
  },
  {
    id: 'crypto',
    nameBn: 'ক্রিপ্টো ও ডিজিটাল',
    icon: '🪙',
    keywords: ['crypto', 'bitcoin', 'usdt', 'trading', 'ট্রেডিং', 'forex']
  },
  {
    id: 'other',
    nameBn: 'অন্যান্য',
    icon: '💼',
    keywords: []
  }
];

export const detectInvestmentCategory = (text: string): InvestmentCategoryInfo => {
  const lower = (text || '').toLowerCase();
  for (const cat of INVESTMENT_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return cat;
      }
    }
  }
  return INVESTMENT_CATEGORIES[0]; // default 'business'
};

export const getInvestmentCategoryInfo = (categoryId?: string): InvestmentCategoryInfo => {
  const normalized = (categoryId || '').trim().toLowerCase();
  return INVESTMENT_CATEGORIES.find((c) => c.id === normalized) || INVESTMENT_CATEGORIES[INVESTMENT_CATEGORIES.length - 1];
};

export interface InvestmentMetrics {
  profitLoss: number;
  roiPercent: number;
  recoveryPercent: number;
}

export const computeInvestmentMetrics = (inv: { investedAmount: number; receivedAmount: number }): InvestmentMetrics => {
  const invested = Number(inv.investedAmount) || 0;
  const received = Number(inv.receivedAmount) || 0;
  const profitLoss = received - invested;
  const roiPercent = invested > 0 ? Math.round((profitLoss / invested) * 1000) / 10 : 0;
  const recoveryPercent = invested > 0 ? Math.min(100, Math.round((received / invested) * 1000) / 10) : 0;
  return { profitLoss, roiPercent, recoveryPercent };
};

export const enrichInvestment = (inv: IInvestment | any) => {
  const plain = typeof inv.toObject === 'function' ? inv.toObject() : inv;
  const metrics = computeInvestmentMetrics(plain);
  const categoryInfo = getInvestmentCategoryInfo(plain.category);
  return {
    ...plain,
    categoryInfo,
    ...metrics
  };
};

export const recordInvestment = async (
  userId: string | mongoose.Types.ObjectId,
  title: string,
  amount: number,
  options: {
    category?: string;
    notes?: string;
    startDate?: Date;
    initialReceived?: number;
    addToExisting?: boolean;
  } = {}
): Promise<{ investment: IInvestment; isTopUp: boolean }> => {
  const cleanTitle = (title || '').trim();
  const txDate = options.startDate || new Date();
  const shouldAddToExisting = options.addToExisting !== false;

  if (shouldAddToExisting && cleanTitle) {
    const escaped = cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await Investment.findOne({
      userId,
      status: 'active',
      title: { $regex: new RegExp(`^${escaped}$`, 'i') }
    });

    if (existing) {
      existing.investedAmount = (existing.investedAmount || 0) + amount;
      existing.transactions.push({
        date: txDate,
        amount,
        type: 'invest',
        note: options.notes || 'অতিরিক্ত বিনিয়োগ'
      });
      if (options.initialReceived && options.initialReceived > 0) {
        existing.receivedAmount = (existing.receivedAmount || 0) + options.initialReceived;
        existing.transactions.push({
          date: txDate,
          amount: options.initialReceived,
          type: 'return',
          note: 'প্রাপ্ত টাকা / লাভ'
        });
      }
      await existing.save();
      return { investment: existing, isTopUp: true };
    }
  }

  const validCategoryIds = new Set(INVESTMENT_CATEGORIES.map((c) => c.id));
  const resolvedCat: InvestmentCategory =
    options.category && validCategoryIds.has(options.category as InvestmentCategory)
      ? (options.category as InvestmentCategory)
      : detectInvestmentCategory(`${cleanTitle} ${options.notes || ''}`).id;

  const transactions: Array<{ date: Date; amount: number; type: 'invest' | 'return'; note?: string }> = [
    {
      date: txDate,
      amount,
      type: 'invest',
      note: options.notes || 'প্রাথমিক বিনিয়োগ'
    }
  ];

  const initialReceived = options.initialReceived && options.initialReceived > 0 ? options.initialReceived : 0;
  if (initialReceived > 0) {
    transactions.push({
      date: txDate,
      amount: initialReceived,
      type: 'return',
      note: 'প্রাথমিক প্রাপ্ত টাকা'
    });
  }

  const created = await Investment.create({
    userId,
    title: cleanTitle || 'নতুন ইনভেস্টমেন্ট',
    category: resolvedCat,
    investedAmount: amount,
    receivedAmount: initialReceived,
    status: 'active',
    startDate: txDate,
    notes: options.notes,
    transactions
  });

  return { investment: created, isTopUp: false };
};

export const recordInvestmentReturn = async (
  userId: string | mongoose.Types.ObjectId,
  idOrTitle: string,
  amount: number,
  note?: string
): Promise<IInvestment | null> => {
  const key = (idOrTitle || '').trim();
  let target: IInvestment | null = null;

  if (mongoose.Types.ObjectId.isValid(key)) {
    target = await Investment.findOne({ _id: key, userId });
  }

  if (!target && key) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    target = await Investment.findOne({
      userId,
      status: 'active',
      title: { $regex: new RegExp(`^${escaped}$`, 'i') }
    });
    if (!target) {
      target = await Investment.findOne({
        userId,
        status: 'active',
        title: { $regex: new RegExp(escaped, 'i') }
      }).sort({ updatedAt: -1 });
    }
    if (!target) {
      target = await Investment.findOne({
        userId,
        title: { $regex: new RegExp(escaped, 'i') }
      }).sort({ updatedAt: -1 });
    }
  }

  // Fallback for generic query ("ইনভেস্ট", "ব্যবসা", "investment") when user has only 1 active investment
  if (!target) {
    const isGeneric = !key || /^(?:ইনভেস্ট|ইনভেস্টমেন্ট|বিনিয়োগ|বিনিয়োগ|ব্যবসা|invest|investment|business)$/i.test(key);
    if (isGeneric) {
      const activeList = await Investment.find({ userId, status: 'active' }).limit(2);
      if (activeList.length === 1) {
        target = activeList[0];
      }
    }
  }

  if (!target) return null;

  target.receivedAmount = (target.receivedAmount || 0) + amount;
  target.transactions.push({
    date: new Date(),
    amount,
    type: 'return',
    note: note || 'প্রাপ্ত টাকা / লাভ'
  });
  await target.save();
  return target;
};

export const recordInvestmentTopUp = async (
  userId: string | mongoose.Types.ObjectId,
  investmentId: string,
  amount: number,
  note?: string
): Promise<IInvestment | null> => {
  if (!mongoose.Types.ObjectId.isValid(investmentId)) return null;
  const target = await Investment.findOne({ _id: investmentId, userId });
  if (!target) return null;

  target.investedAmount = (target.investedAmount || 0) + amount;
  target.transactions.push({
    date: new Date(),
    amount,
    type: 'invest',
    note: note || 'অতিরিক্ত বিনিয়োগ'
  });
  await target.save();
  return target;
};

export const findInvestmentByQuery = async (
  userId: string | mongoose.Types.ObjectId,
  searchQuery: string
): Promise<IInvestment | null> => {
  const q = (searchQuery || '').trim();
  if (!q) return null;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(escaped, 'i');

  let match = await Investment.findOne({
    userId,
    title: { $regex: new RegExp(`^${escaped}$`, 'i') }
  }).sort({ updatedAt: -1 });

  if (!match) {
    match = await Investment.findOne({
      userId,
      $or: [{ title: rx }, { notes: rx }, { category: rx }]
    }).sort({ status: 1, updatedAt: -1 });
  }

  return match;
};

export interface InvestmentSummary {
  totalInvested: number;
  totalReceived: number;
  netProfitLoss: number;
  roiPercent: number;
  activeCount: number;
  closedCount: number;
  totalCount: number;
  items: ReturnType<typeof enrichInvestment>[];
}

export const getInvestmentSummary = async (
  userId: string | mongoose.Types.ObjectId
): Promise<InvestmentSummary> => {
  const rawItems = await Investment.find({ userId }).sort({ status: 1, updatedAt: -1 });
  let totalInvested = 0;
  let totalReceived = 0;
  let activeCount = 0;
  let closedCount = 0;

  const items = rawItems.map((inv) => {
    totalInvested += inv.investedAmount || 0;
    totalReceived += inv.receivedAmount || 0;
    if (inv.status === 'closed') closedCount++;
    else activeCount++;
    return enrichInvestment(inv);
  });

  const netProfitLoss = totalReceived - totalInvested;
  const roiPercent = totalInvested > 0 ? Math.round((netProfitLoss / totalInvested) * 1000) / 10 : 0;

  return {
    totalInvested,
    totalReceived,
    netProfitLoss,
    roiPercent,
    activeCount,
    closedCount,
    totalCount: items.length,
    items
  };
};

const formatProfitLossLine = (profitLoss: number, roiPercent: number): string => {
  const roiBn = enToBnDigits(Math.abs(roiPercent).toFixed(1));
  if (profitLoss > 0) {
    return `📈 *নিট লাভ:* +${formatTaka(profitLoss)} (+${roiBn}%)`;
  }
  if (profitLoss === 0) {
    return `⚖️ *অবস্থা:* ব্রেক-ইভেন (লাভ-ক্ষতি সমান)`;
  }
  return `⏳ *আরও বাকি:* ${formatTaka(Math.abs(profitLoss))} (-${roiBn}%)`;
};

export const buildInvestmentLoggedMessage = (
  inv: IInvestment,
  isTopUp: boolean,
  summary: InvestmentSummary
): string => {
  const cat = getInvestmentCategoryInfo(inv.category);
  const metrics = computeInvestmentMetrics(inv);
  const header = isTopUp
    ? `💰 *অতিরিক্ত ইনভেস্টমেন্ট যোগ হয়েছে!*`
    : `✅ *নতুন ইনভেস্টমেন্ট সংরক্ষণ হয়েছে!*`;

  let msg = `${header}\n\n`;
  msg += `${cat.icon} *${inv.title}* (${cat.nameBn})\n`;
  msg += `💵 *মোট বিনিয়োগ:* ${formatTaka(inv.investedAmount)}\n`;
  msg += `📥 *মোট পেয়েছেন:* ${formatTaka(inv.receivedAmount)}\n`;
  msg += `${formatProfitLossLine(metrics.profitLoss, metrics.roiPercent)}\n\n`;
  msg += `📊 *সর্বমোট পোর্টফোলিও:*\n`;
  msg += `• মোট ইনভেস্ট: ${formatTaka(summary.totalInvested)}\n`;
  msg += `• মোট পাওয়া: ${formatTaka(summary.totalReceived)}\n`;
  msg += `• ${formatProfitLossLine(summary.netProfitLoss, summary.roiPercent).replace(/^\S+\s*/, '')}\n\n`;
  msg += `💡 টাকা পেলে লিখুন: "${inv.title} থেকে ১৫০০০ টাকা পাইছি"`;
  return msg;
};

export const buildInvestmentReturnMessage = (
  inv: IInvestment,
  addedAmount: number,
  summary: InvestmentSummary
): string => {
  const cat = getInvestmentCategoryInfo(inv.category);
  const metrics = computeInvestmentMetrics(inv);

  let msg = `🎉 *ইনভেস্টমেন্ট থেকে প্রাপ্ত টাকা রেকর্ড হয়েছে!*\n\n`;
  msg += `${cat.icon} *${inv.title}*\n`;
  msg += `➕ *এখন পেলেন:* ${formatTaka(addedAmount)}\n`;
  msg += `💵 *মোট ইনভেস্ট:* ${formatTaka(inv.investedAmount)}\n`;
  msg += `📥 *মোট পেয়েছেন:* ${formatTaka(inv.receivedAmount)}\n`;
  msg += `${formatProfitLossLine(metrics.profitLoss, metrics.roiPercent)}\n\n`;
  msg += `📊 *সর্বমোট পোর্টফোলিও:*\n`;
  msg += `• মোট ইনভেস্ট: ${formatTaka(summary.totalInvested)}\n`;
  msg += `• মোট পাওয়া: ${formatTaka(summary.totalReceived)}\n`;
  msg += `• ${formatProfitLossLine(summary.netProfitLoss, summary.roiPercent).replace(/^\S+\s*/, '')}`;
  return msg;
};

export const buildInvestmentSummaryMessage = (summary: InvestmentSummary): string => {
  if (summary.totalCount === 0) {
    return (
      `📊 *আপনার ইনভেস্টমেন্ট হিসাব খাতা*\n\n` +
      `এখনো কোনো ইনভেস্টমেন্ট রেকর্ড করা নেই।\n\n` +
      `💡 নতুন ইনভেস্টমেন্ট যোগ করতে লিখুন:\n` +
      `• "দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি"\n` +
      `• "share market e 20000 taka invest korlam"`
    );
  }

  let msg = `📊 *আপনার ইনভেস্টমেন্ট ও লাভ-ক্ষতি রিপোর্ট*\n\n`;
  msg += `💵 *মোট ইনভেস্ট:* ${formatTaka(summary.totalInvested)}\n`;
  msg += `📥 *মোট প্রাপ্ত (পাওয়া):* ${formatTaka(summary.totalReceived)}\n`;
  msg += `${formatProfitLossLine(summary.netProfitLoss, summary.roiPercent)}\n`;
  msg += `📂 *মোট খাত:* ${enToBnDigits(summary.totalCount)}টি (চলমান: ${enToBnDigits(summary.activeCount)})\n\n`;
  msg += `📋 *বিস্তারিত তালিকা:*\n`;

  summary.items.slice(0, 10).forEach((item: any, idx: number) => {
    const statusBadge = item.status === 'closed' ? ' [সম্পন্ন]' : '';
    const plText =
      item.profitLoss > 0
        ? `লাভ +${formatTaka(item.profitLoss)}`
        : item.profitLoss === 0
          ? 'সমান'
          : `বাকি ${formatTaka(Math.abs(item.profitLoss))}`;
    msg += `${enToBnDigits(idx + 1)}. ${item.categoryInfo.icon} *${item.title}*${statusBadge}\n`;
    msg += `   ইনভেস্ট: ${formatTaka(item.investedAmount)} | পাওয়া: ${formatTaka(item.receivedAmount)} | ${plText}\n`;
  });

  if (summary.items.length > 10) {
    msg += `\n...এবং আরও ${enToBnDigits(summary.items.length - 10)}টি (সব দেখতে ওয়েব অ্যাপে যান: smritilife.com/app/investments)`;
  }

  return msg.trim();
};

export const buildSingleInvestmentMessage = (inv: IInvestment): string => {
  const cat = getInvestmentCategoryInfo(inv.category);
  const metrics = computeInvestmentMetrics(inv);
  const recoveryBn = enToBnDigits(metrics.recoveryPercent.toFixed(1));

  let msg = `${cat.icon} *${inv.title}* (${cat.nameBn})\n`;
  msg += `স্ট্যাটাস: ${inv.status === 'closed' ? 'সম্পন্ন ✅' : 'চলমান 🟢'}\n\n`;
  msg += `💵 *মোট ইনভেস্ট:* ${formatTaka(inv.investedAmount)}\n`;
  msg += `📥 *মোট পেয়েছেন:* ${formatTaka(inv.receivedAmount)} (${recoveryBn}%)\n`;
  msg += `${formatProfitLossLine(metrics.profitLoss, metrics.roiPercent)}\n`;

  if (inv.notes) {
    msg += `📝 *নোট:* ${inv.notes}\n`;
  }

  if (Array.isArray(inv.transactions) && inv.transactions.length > 0) {
    msg += `\n🕒 *সর্বশেষ লেনদেন:*\n`;
    const recent = [...inv.transactions].slice(-5).reverse();
    for (const tx of recent) {
      const dStr = tx.date
        ? new Date(tx.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' })
        : '';
      const label = tx.type === 'return' ? '➕ প্রাপ্ত' : '💸 ইনভেস্ট';
      msg += `• ${dStr}: ${label} ${formatTaka(tx.amount)}${tx.note ? ` (${tx.note})` : ''}\n`;
    }
  }

  return msg.trim();
};
