import Expense, { IExpense } from '../models/Expense';
import User from '../models/User';
import mongoose from 'mongoose';

export interface ExpenseBudgetStatus {
  monthlyBudget: number;
  alertPercent: number;
  spent: number;
  remaining: number;
  usedPercent: number;
  status: 'unset' | 'ok' | 'warning' | 'exceeded';
  daysRemainingInMonth: number;
  safeDailyAverage: number;
}

/**
 * Compute monthly expense budget balance and alert status using Asia/Dhaka date boundaries.
 */
export const computeExpenseBudgetStatus = (
  monthlyBudgetRaw: number | undefined | null,
  alertPercentRaw: number | undefined | null,
  monthSpent: number,
  referenceDate: Date = new Date()
): ExpenseBudgetStatus => {
  const monthlyBudget = Math.max(0, Number(monthlyBudgetRaw) || 0);
  const parsedAlert = Number(alertPercentRaw);
  const alertPercent = !isNaN(parsedAlert) && parsedAlert >= 10 && parsedAlert <= 100 ? Math.round(parsedAlert) : 80;
  const spent = Math.max(0, Number(monthSpent) || 0);

  const dhakaDateStr = referenceDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [y, m, d] = dhakaDateStr.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const daysRemainingInMonth = Math.max(1, lastDay - d + 1);

  if (monthlyBudget <= 0) {
    return {
      monthlyBudget: 0,
      alertPercent,
      spent,
      remaining: 0,
      usedPercent: 0,
      status: 'unset',
      daysRemainingInMonth,
      safeDailyAverage: 0
    };
  }

  const remaining = monthlyBudget - spent;
  const usedPercent = Math.round((spent / monthlyBudget) * 100);
  const status: ExpenseBudgetStatus['status'] =
    remaining < 0 || usedPercent >= 100
      ? 'exceeded'
      : usedPercent >= alertPercent
        ? 'warning'
        : 'ok';
  const safeDailyAverage = remaining > 0 ? Math.floor(remaining / daysRemainingInMonth) : 0;

  return {
    monthlyBudget,
    alertPercent,
    spent,
    remaining,
    usedPercent,
    status,
    daysRemainingInMonth,
    safeDailyAverage
  };
};

/**
 * Fetch a user's saved monthly budget and compute current status against monthTotal.
 */
export const getUserBudgetStatus = async (
  userId: string | mongoose.Types.ObjectId,
  monthSpent: number,
  referenceDate: Date = new Date()
): Promise<ExpenseBudgetStatus> => {
  const user = await User.findById(userId)
    .select('monthlyExpenseBudget expenseBudgetAlertPercent')
    .lean();
  return computeExpenseBudgetStatus(
    user?.monthlyExpenseBudget,
    user?.expenseBudgetAlertPercent,
    monthSpent,
    referenceDate
  );
};

/**
 * Format budget balance & alert block for WhatsApp expense replies.
 */
export const formatBudgetAlertBlock = (budget?: ExpenseBudgetStatus | null): string => {
  if (!budget || budget.status === 'unset' || budget.monthlyBudget <= 0) {
    return '';
  }

  if (budget.status === 'exceeded') {
    const overAmount = Math.abs(budget.remaining);
    return `\n\n🚨 *মাসিক বাজেট অতিক্রম করেছে!*\n` +
           `🎯 *বাজেট:* ${formatTaka(budget.monthlyBudget)} | *খরচ:* ${enToBnDigits(budget.usedPercent)}%\n` +
           (overAmount > 0
             ? `❗ *অতিরিক্ত খরচ:* ${formatTaka(overAmount)}`
             : `❗ *অবশিষ্ট:* ${formatTaka(0)}`);
  }

  if (budget.status === 'warning') {
    return `\n\n⚠️ *বাজেট সতর্কতা!* আপনার মাসিক বাজেটের *${enToBnDigits(budget.usedPercent)}%* খরচ হয়ে গেছে!\n` +
           `🎯 *বাজেট:* ${formatTaka(budget.monthlyBudget)} | *বাকি:* ${formatTaka(budget.remaining)}\n` +
           `📆 বাকি ${enToBnDigits(budget.daysRemainingInMonth)} দিনে দৈনিক নিরাপদ গড়: *${formatTaka(budget.safeDailyAverage)}*`;
  }

  return `\n🎯 *বাজেট:* ${formatTaka(budget.monthlyBudget)} | *বাকি:* ${formatTaka(budget.remaining)} (${enToBnDigits(budget.usedPercent)}% খরচ)`;
};

export interface ParsedExpense {
  isQuery: boolean;
  queryType?: 'daily' | 'monthly' | 'range' | 'all';
  targetDate?: Date;
  dateLabelBn?: string;
  monthYear?: { year: number; month: number; monthLabelBn: string };
  rangeDays?: { days: number; startDate: Date; endDate: Date; labelBn: string };
  title?: string;
  amount?: number;
  paymentMethod?: string;
  expenseDate?: Date;
  filterItem?: string;
  filterCategory?: string;
  filterLabelBn?: string;
}

export interface CategoryInfo {
  id: string;
  nameBn: string;
  icon: string;
  keywords: string[];
}

export const EXPENSE_CATEGORIES: CategoryInfo[] = [
  {
    id: 'food',
    nameBn: 'খাবার ও বাজার',
    icon: '🛒',
    keywords: [
      'বাজার', 'চাল', 'ডাল', 'তেল', 'মাছ', 'মাংস', 'মুরগি', 'গরু', 'সবজি', 'তরকারি', 'ডিম', 'দুধ', 'ফল',
      'নাস্তা', 'বিরিয়ানি', 'বার্গার', 'চা', 'কফি', 'লাঞ্চ', 'ডিনার', 'খাবার', 'রেস্টুরেন্ট', 'ফুড', 'মিষ্টি',
      'পিঠা', 'হোটেল', 'রুটি', 'পরোটা', 'ভাত', 'চিকেন', 'স্যান্ডউইচ', 'বিস্কুট', 'ফুচকা', 'চটপটি', 'lunch',
      'dinner', 'breakfast', 'tea', 'coffee', 'food', 'bazar', 'bazaar', 'gorur mangsho', 'murgi', 'khabar',
      'khawar', 'nasta', 'nashta', 'biriyani', 'biryani', 'cha', 'sobji', 'mach', 'mangsho', 'dim', 'dudh',
      'fol', 'ruti', 'paratha', 'porota', 'hotel', 'restaurant', 'fastfood', 'burger', 'pizza', 'fuchka',
      'chotpoti', 'misti', 'mishti', 'chal', 'dal'
    ]
  },
  {
    id: 'transport',
    nameBn: 'যাতায়াত',
    icon: '🚗',
    keywords: [
      'রিকশা', 'রিক্সা', 'বাস', 'ভাড়া', 'ভাড়া', 'ট্রেন', 'সিএনজি', 'উবার', 'পাঠাও', 'বাইক', 'পেট্রোল',
      'অকটেন', 'গ্যাস', 'ডিজেল', 'টিকিট', 'টোল', 'মেট্রো', 'মেট্রোরেল', 'metro', 'uber', 'pathao', 'cng',
      'bus', 'rickshaw', 'riksha', 'riksa', 'ricksha', 'vara', 'bhara', 'bara', 'auto', 'oto', 'laguna',
      'leguna', 'launch', 'boat', 'octane', 'petrol', 'diesel', 'train', 'ticket', 'fare', 'toll'
    ]
  },
  {
    id: 'health',
    nameBn: 'ওষুধ ও চিকিৎসা',
    icon: '💊',
    keywords: [
      'ওষুধ', 'ঔষধ', 'ডাক্তার', 'টেস্ট', 'ক্লিনিক', 'হাসপাতাল', 'ফার্মেসি', 'ডেন্টাল', 'চশমা', 'স্যালাইন',
      'ফি', 'প্রেসক্রিপশন', 'medicine', 'medecin', 'medecine', 'medisin', 'medicne', 'osud', 'oshud',
      'oushud', 'osudh', 'oshudh', 'daktar', 'doctor', 'hospital', 'pharmacy', 'pharma', 'test', 'clinic',
      'saline', 'xray', 'x-ray'
    ]
  },
  {
    id: 'bills',
    nameBn: 'ইউটিলিটি ও বিল',
    icon: '💡',
    keywords: [
      'বিল', 'বিদ্যুৎ', 'কারেন্ট', 'কারেন্ট বিল', 'বিদ্যুৎ বিল', 'গ্যাস বিল', 'পানি বিল', 'ওয়াইফাই', 'ইন্টারনেট',
      'নেট বিল', 'বাড়ি ভাড়া', 'বাসা ভাড়া', 'রুম ভাড়া', 'ডিশ বিল', 'মোবাইল রিচার্জ', 'রিচার্জ', 'টপআপ', 'bill',
      'bil', 'wifi', 'electricity', 'current', 'bidyut', 'biddut', 'current bill', 'gas bill', 'water bill',
      'pani', 'rent', 'basa vara', 'basha vara', 'bari vara', 'room vara', 'mess vara', 'recharge', 'topup',
      'internet', 'net', 'mb', 'dish'
    ]
  },
  {
    id: 'shopping',
    nameBn: 'কেনাকাটা',
    icon: '🛍️',
    keywords: [
      'জামা', 'কাপড়', 'জুতা', 'জুতো', 'প্যান্ট', 'শার্ট', 'পাঞ্জাবি', 'ব্যাগ', 'কসমেটিকস', 'শপিং', 'ড্রেস',
      'টি-শার্ট', 'ঘড়ি', 'কেনাকাটা', 'কিনেছি', 'shopping', 'shoping', 'shooping', 'kenakata', 'cloth', 'shirt', 'pant', 'shoes', 'cosmetics', 'watch', 'jama', 'kapor',
      'juta', 'juto', 'panjabi', 'bag', 'dress', 'tshirt', 't-shirt', 'ghori', 'shari', 'saree'
    ]
  },
  {
    id: 'education',
    nameBn: 'শিক্ষা',
    icon: '📚',
    keywords: [
      'বই', 'খাতা', 'কলম', 'টিউশন', 'বেতন', 'কোচিং', 'কলেজ ফি', 'স্কুল ফি', 'ভার্সিটি ফি', 'পরীক্ষার ফি',
      'book', 'tuition', 'tution', 'school fee', 'college fee', 'exam fee', 'boi', 'khata', 'kolom', 'pen',
      'coaching', 'beton'
    ]
  },
  {
    id: 'entertainment',
    nameBn: 'বিনোদন ও উপহার',
    icon: '🎬',
    keywords: [
      'সিনেমা', 'মুভি', 'ঘুরতে', 'ট্যুর', 'উপহার', 'গিফট', 'পার্টি', 'movie', 'cinema', 'tour', 'gift', 'party'
    ]
  }
];

export const INCOME_CATEGORIES: CategoryInfo[] = [
  {
    id: 'salary',
    nameBn: 'বেতন (Salary)',
    icon: '💼',
    keywords: ['বেতন', 'স্যালারি', 'salary', 'beton', 'payroll', 'মাহিনা']
  },
  {
    id: 'business',
    nameBn: 'ব্যবসা ও বিক্রি',
    icon: '🏪',
    keywords: ['ব্যবসা', 'বিক্রি', 'সেল', 'দোকান', 'business', 'sales', 'sell', 'profit', 'লাভ', 'মুনাফা']
  },
  {
    id: 'freelance',
    nameBn: 'ফ্রিল্যান্সিং ও প্রজেক্ট',
    icon: '💻',
    keywords: ['ফ্রিল্যান্স', 'প্রজেক্ট', 'ক্লায়েন্ট', 'ক্লায়েন্ট', 'freelance', 'project', 'client', 'fiverr', 'upwork', 'payment', 'পেমেন্ট']
  },
  {
    id: 'bonus',
    nameBn: 'বোনাস ও কমিশন',
    icon: '🎁',
    keywords: ['বোনাস', 'কমিশন', 'ইনসেনটিভ', 'bonus', 'commission', 'incentive', 'টিপস', 'tip']
  },
  {
    id: 'rent_income',
    nameBn: 'ভাড়া আয়',
    icon: '🏠',
    keywords: ['ভাড়া পেলাম', 'ভাড়া পেলাম', 'বাড়ি ভাড়া আয়', 'rent income', 'vara pelam', 'bhara pelam']
  },
  {
    id: 'investment_return',
    nameBn: 'বিনিয়োগ রিটার্ন',
    icon: '📈',
    keywords: ['লভ্যাংশ', 'ডিভিডেন্ড', 'সুদ', 'রিটার্ন', 'ম্যাচিউর', 'dividend', 'return', 'interest', 'roi']
  },
  {
    id: 'gift',
    nameBn: 'উপহার ও সালামি',
    icon: '🧧',
    keywords: ['উপহার', 'গিফট', 'সালামি', 'gift', 'salami', 'pocket money', 'হাতখরচ']
  }
];

export const detectIncomeCategory = (text: string): { id: string; nameBn: string; icon: string } => {
  const lower = (text || '').toLowerCase();
  for (const cat of INCOME_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return { id: cat.id, nameBn: cat.nameBn, icon: cat.icon };
      }
    }
  }
  return { id: 'other', nameBn: 'অন্যান্য আয়', icon: '💰' };
};

export const getIncomeCategoryById = (
  categoryId: string,
  fallbackText: string = ''
): { id: string; nameBn: string; icon: string } => {
  const normalized = (categoryId || '').trim().toLowerCase();
  const byId = INCOME_CATEGORIES.find(c => c.id === normalized);
  if (byId) {
    return { id: byId.id, nameBn: byId.nameBn, icon: byId.icon };
  }
  if (normalized === 'other') {
    return { id: 'other', nameBn: 'অন্যান্য আয়', icon: '💰' };
  }
  return detectIncomeCategory(`${categoryId} ${fallbackText}`.trim());
};

/**
 * Shared Mongo filter matching only expense entries (treats legacy docs without entryType as expense).
 */
export const EXPENSE_ONLY_FILTER = { entryType: { $ne: 'income' as const } };
export const INCOME_ONLY_FILTER = { entryType: 'income' as const };

// Bengali numbers to English
export const bnToEnDigits = (str: string): string => {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  return str.replace(/[০-৯]/g, d => bnDigits.indexOf(d).toString());
};

// English numbers to Bengali
export const enToBnDigits = (num: number | string): string => {
  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  return num.toString().replace(/\d/g, d => bnDigits[d] || d);
};

// Format currency in Bengali (e.g. ৳১,৫০০)
export const formatTaka = (amount: number): string => {
  const formattedEn = Math.round(amount).toLocaleString('en-IN');
  return `৳${enToBnDigits(formattedEn)}`;
};

/**
 * Detect Category from text title
 */
export const detectExpenseCategory = (text: string): { id: string; nameBn: string; icon: string } => {
  const lower = text.toLowerCase();
  for (const cat of EXPENSE_CATEGORIES) {
    for (const kw of cat.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        return { id: cat.id, nameBn: cat.nameBn, icon: cat.icon };
      }
    }
  }
  return { id: 'other', nameBn: 'অন্যান্য', icon: '📌' };
};

/**
 * Resolve category info by exact ID first, then fall back to keyword detection.
 */
export const getExpenseCategoryById = (
  categoryId: string,
  fallbackText: string = ''
): { id: string; nameBn: string; icon: string } => {
  const normalized = (categoryId || '').trim().toLowerCase();
  const byId = EXPENSE_CATEGORIES.find(c => c.id === normalized);
  if (byId) {
    return { id: byId.id, nameBn: byId.nameBn, icon: byId.icon };
  }
  if (normalized === 'other') {
    return { id: 'other', nameBn: 'অন্যান্য', icon: '📌' };
  }
  return detectExpenseCategory(`${categoryId} ${fallbackText}`.trim());
};

/**
 * Detect Payment Method from text
 */
export const detectPaymentMethod = (text: string): string => {
  const lower = text.toLowerCase();
  if (lower.includes('bkash') || lower.includes('বিকাশ')) return 'bkash';
  if (lower.includes('nagad') || lower.includes('নগদ')) return 'nagad';
  if (lower.includes('card') || lower.includes('কার্ড')) return 'card';
  if (lower.includes('bank') || lower.includes('ব্যাংক')) return 'bank';
  return 'cash';
};

/**
 * Clean unwanted prefixes from title
 */
export const BENGALI_MONTHS = [
  '', 'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'
];

export const MONTH_MAP: Record<string, number> = {
  // Bengali
  'জানুয়ারি': 1, 'জানুয়ারি': 1, 'জানুয়ারির': 1, 'জানুয়ারির': 1,
  'ফেব্রুয়ারি': 2, 'ফেব্রুয়ারি': 2, 'ফেব্রুয়ারির': 2, 'ফেব্রুয়ারির': 2,
  'মার্চ': 3, 'মার্চের': 3,
  'এপ্রিল': 4, 'এপ্রিলের': 4,
  'মে': 5,
  'জুন': 6, 'জুনের': 6,
  'জুলাই': 7, 'জুলাইয়ের': 7, 'জুলাইয়ের': 7, 'জুলাইর': 7,
  'আগস্ট': 8, 'আগষ্ট': 8, 'আগস্টের': 8, 'আগষ্টের': 8,
  'সেপ্টেম্বর': 9, 'সেপ্টেম্বার': 9, 'সেপ্টেম্বরের': 9, 'সেপ্টেম্বারের': 9,
  'অক্টোবর': 10, 'অক্টোবার': 10, 'অক্টোবরের': 10, 'অক্টোবারের': 10,
  'নভেম্বর': 11, 'নভেম্বার': 11, 'নভেম্বরের': 11, 'নভেম্বারের': 11,
  'ডিসেম্বর': 12, 'ডিসেম্বার': 12, 'ডিসেম্বরের': 12, 'ডিসেম্বারের': 12,
  // English / Banglish (including common phonetic spellings like octobor, novembor, septembor, agost)
  'january': 1, 'jan': 1, 'januyari': 1, 'januari': 1, 'januvari': 1, 'januaryr': 1,
  'february': 2, 'feb': 2, 'februari': 2, 'februvari': 2, 'februaryr': 2,
  'march': 3, 'mar': 3, 'marcher': 3,
  'april': 4, 'apr': 4, 'epril': 4, 'apriler': 4,
  'may': 5,
  'june': 6, 'jun': 6, 'juner': 6,
  'july': 7, 'jul': 7, 'julai': 7, 'julyr': 7,
  'august': 8, 'aug': 8, 'agost': 8, 'agust': 8, 'ogost': 8, 'auguster': 8,
  'september': 9, 'sep': 9, 'sept': 9, 'septembor': 9, 'septembar': 9, 'septemberer': 9,
  'october': 10, 'oct': 10, 'octobor': 10, 'octobar': 10, 'oktobor': 10, 'oktober': 10, 'octoberer': 10, 'octoborer': 10,
  'november': 11, 'nov': 11, 'novembor': 11, 'novembar': 11, 'nobhembor': 11, 'novemberer': 11, 'novemborer': 11,
  'december': 12, 'dec': 12, 'decembor': 12, 'decembar': 12, 'disembor': 12, 'decemberer': 12, 'decemborer': 12
};

const MONTH_NAMES_PATTERN = Object.keys(MONTH_MAP)
  .sort((a, b) => b.length - a.length)
  .join('|');

export interface ExtractedDateInfo {
  dayDate?: {
    date: Date;
    dateLabelBn: string;
    isSpecificDate: boolean;
  };
  monthDate?: {
    year: number;
    month: number;
    monthLabelBn: string;
  };
  rangeDays?: {
    days: number;
    startDate: Date;
    endDate: Date;
    labelBn: string;
  };
  cleanedText?: string;
}

/**
 * Intelligent Bengali, Banglish & English Date Parser for Expenses
 */
export const parseExpenseDate = (text: string, referenceDate: Date = new Date()): ExtractedDateInfo | null => {
  const dhakaStr = referenceDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [refYear, refMonth, refDay] = dhakaStr.split('-').map(Number);
  const clean = text.trim();

  const makeDhakaDate = (y: number, m: number, d: number) => {
    const pad = (n: number) => n.toString().padStart(2, '0');
    return new Date(`${y}-${pad(m)}-${pad(d)}T12:00:00.000+06:00`);
  };

  // 1. Specific [Day] [Month] e.g. "10 oct", "10 october", "১০ অক্টোবর", "14 octobor"
  const dayMonthRegex = new RegExp(
    `(?:^|\\s)([০-৯0-9]{1,2})\\s*(?:th|st|nd|rd)?\\s*(?:শে|ই|এ|এর|তারিখ|তারিখের|tarikh|tarik)?\\s*(?:of\\s*)?(${MONTH_NAMES_PATTERN})(?:\\s*(?:মাসের?|maser?|mas\\s*(?:ar|er))?)?(?:\\s*(?:এর|এ|te|e|a|ar|er))?(?:\\s*([০-৯0-9]{4}))?(?=\\s|$|[?।!])`,
    'i'
  );
  const dmMatch = clean.match(dayMonthRegex);
  if (dmMatch) {
    const day = parseInt(bnToEnDigits(dmMatch[1]), 10);
    const mNum = MONTH_MAP[dmMatch[2].toLowerCase()];
    let year = dmMatch[3] ? parseInt(bnToEnDigits(dmMatch[3]), 10) : refYear;
    if (day >= 1 && day <= 31 && mNum) {
      if (!dmMatch[3] && mNum > refMonth) {
        year = refYear - 1;
      }
      const cleaned = clean.replace(dmMatch[0], ' ').trim();
      return {
        dayDate: {
          date: makeDhakaDate(year, mNum, day),
          dateLabelBn: `${enToBnDigits(day)} ${BENGALI_MONTHS[mNum]}, ${enToBnDigits(year)}`,
          isSpecificDate: true
        },
        cleanedText: cleaned
      };
    }
  }

  // 2. Specific [Month] [Day] e.g. "october 10", "অক্টোবর ১০", "octobor ar 10 tarikh"
  const monthDayRegex = new RegExp(
    `(?:^|\\s)(${MONTH_NAMES_PATTERN})\\s*(?:মাসের?|maser?|month)?\\s*(?:এর|এ|ar|er|of)?\\s*([০-৯0-9]{1,2})(?:th|st|nd|rd)?\\s*(?:তারিখ|তারিখের|তারিখে|tarikh|tarik|tarikher|tarikhe)?(?:\\s*(?:এর|এ|te|e|a|ar|er))?(?:\\s*([০-৯0-9]{4}))?(?=\\s|$|[?।!])`,
    'i'
  );
  const mdMatch = clean.match(monthDayRegex);
  if (mdMatch) {
    const mNum = MONTH_MAP[mdMatch[1].toLowerCase()];
    const day = parseInt(bnToEnDigits(mdMatch[2]), 10);
    let year = mdMatch[3] ? parseInt(bnToEnDigits(mdMatch[3]), 10) : refYear;
    if (day >= 1 && day <= 31 && mNum) {
      if (!mdMatch[3] && mNum > refMonth) {
        year = refYear - 1;
      }
      const cleaned = clean.replace(mdMatch[0], ' ').trim();
      return {
        dayDate: {
          date: makeDhakaDate(year, mNum, day),
          dateLabelBn: `${enToBnDigits(day)} ${BENGALI_MONTHS[mNum]}, ${enToBnDigits(year)}`,
          isSpecificDate: true
        },
        cleanedText: cleaned
      };
    }
  }

  // 3. Last Month: "গত মাস", "গত মাসের", "আগের মাসের", "last month", "last mas ar", "goto mas er"
  const lastMonthRegex = /(?:(?:গত|আগের|বিগত)\s*মাস(?:ের|ে)?(?:\s*এর)?|(?:last|previous|prev|goto|ager|bigoto)\s*(?:months?|mas(?:er|e)?|mash(?:er|e)?)(?:\s*(?:ar|er|a|e))?)/i;
  if (lastMonthRegex.test(clean)) {
    let prevMonth = refMonth - 1;
    let prevYear = refYear;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear -= 1;
    }
    const cleaned = clean.replace(lastMonthRegex, ' ').trim();
    return {
      monthDate: {
        year: prevYear,
        month: prevMonth,
        monthLabelBn: `গত মাস (${BENGALI_MONTHS[prevMonth]} ${enToBnDigits(prevYear)})`
      },
      cleanedText: cleaned
    };
  }

  // 4. This / Current / Whole Month: "এই মাসের", "চলতি মাসের", "সারা মাসের", "সারামাসে", "sara mas a", "sara maser", "this month"
  const thisMonthRegex = /(?:(?:এই|এ|চলতি|বর্তমান|সারা|সারার?|পুরো|সব)\s*মাস(?:ের|ে)?(?:\s*এর)?|সারামাস(?:ের|ে)?|পুরোমাস(?:ের|ে)?|(?:ay|ai|ei|a|this|current|cholti|colti|bortoman|sara|shara|puro|all|whole)\s*(?:months?|mas(?:er|e|a)?|mash(?:er|e|a)?)(?:\s*(?:ar|er|a|e))?|saramas(?:er|e|a)?|saramash(?:er|e|a)?)/i;
  if (thisMonthRegex.test(clean)) {
    const isSara = /(?:সারা|সারার?|পুরো|সব|sara|shara|puro|all|whole)/i.test(clean);
    const cleaned = clean.replace(thisMonthRegex, ' ').trim();
    return {
      monthDate: {
        year: refYear,
        month: refMonth,
        monthLabelBn: isSara ? 'সারামাসে' : `চলতি মাস (${BENGALI_MONTHS[refMonth]} ${enToBnDigits(refYear)})`
      },
      cleanedText: cleaned
    };
  }

  // 5. Specific Month (without day): e.g. "সেপ্টেম্বর মাসের খরচ", "octobor ar khoros koto", "অক্টোবরের খরচ দাও", "novembor ar hisab"
  const monthOnlyRegex = new RegExp(
    `(?:^|\\s)(${MONTH_NAMES_PATTERN})(?:\\s*([০-৯0-9]{4}))?\\s*(?:মাসের?|মাসে|mas(?:er)?|mash(?:er)?|month)?(?:\\s*(?:এর|এ|ar|er|te|e|a|of))?(?=\\s|$|[?।!])`,
    'i'
  );
  const monthMatch = clean.match(monthOnlyRegex);
  if (monthMatch) {
    const matchedMonthWord = monthMatch[1].toLowerCase();
    // Avoid matching English "may" unless expense/month context is present
    if (matchedMonthWord !== 'may' || /(?:month|mas|mash|মাস|খরচ|khoroc|khoros|khoroch|cost|expense|হিসাব|hisab)/i.test(clean)) {
      const mNum = MONTH_MAP[matchedMonthWord];
      if (mNum) {
        let mYear = monthMatch[2] ? parseInt(bnToEnDigits(monthMatch[2]), 10) : refYear;
        if (!monthMatch[2] && mNum > refMonth) {
          mYear = refYear - 1;
        }
        const cleaned = clean.replace(monthMatch[0], ' ').trim();
        return {
          monthDate: {
            year: mYear,
            month: mNum,
            monthLabelBn: `${BENGALI_MONTHS[mNum]} ${enToBnDigits(mYear)}`
          },
          cleanedText: cleaned
        };
      }
    }
  }

  // 5.5. Week Range: e.g. "এই সপ্তাহের খরচ", "সাপ্তাহিক খরচ", "গত সপ্তাহের খরচ", "last week ar khoros", "this week cost"
  const weekMatch = clean.match(/(?:(?:এই|চলতি|বর্তমান|গত|বিগত|আগের)\s*সপ্তাহ(?:ের|ে)?|সাপ্তাহিক|(?:this|current|last|past|goto|ay|ai|ei)\s*(?:weeks?|soptah(?:er|o)?|shoptah(?:er|o)?)(?:\s*(?:ar|er))?|weekly)/i);
  if (weekMatch) {
    const isPastWeek = /(?:গত|বিগত|আগের|last|past|goto)/i.test(weekMatch[0]);
    const startRef = new Date(referenceDate);
    startRef.setDate(startRef.getDate() - 6);
    const startDhaka = startRef.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const startDate = new Date(`${startDhaka}T00:00:00.000+06:00`);
    const endDate = new Date(`${dhakaStr}T23:59:59.999+06:00`);
    const cleaned = clean.replace(weekMatch[0], ' ').trim();
    return {
      rangeDays: {
        days: 7,
        startDate,
        endDate,
        labelBn: isPastWeek ? 'গত সপ্তাহের' : 'এই সপ্তাহের (গত ৭ দিনের)'
      },
      cleanedText: cleaned
    };
  }

  // 5.6. Multi-day Range: e.g. "last 2 din ar khoros koto", "গত ২ দিনের খরচ", "last 7 days cost", "বিগত ৩ দিনের হিসাব"
  const rangeMatch =
    clean.match(/(?:last|past|goto|গত|বিগত|আগের)\s*([০-৯0-9]+)\s*(?:দিনের?|din\s*(?:er|ar|e)?|diner|days?(?:\s*of)?)(?:\s*(?:এর|এ|ar|er))?/i) ||
    clean.match(/(?:^|\s)([০-৯0-9]+)\s*(?:দিনের|din\s*(?:er|ar)|diner|days?\s*of)(?:\s*(?:এর|এ|ar|er))?/i);
  if (rangeMatch && !/(?:দিন\s*আগের?|din\s*ager?|days?\s*ago)/i.test(clean)) {
    const daysCount = parseInt(bnToEnDigits(rangeMatch[1]), 10);
    if (!isNaN(daysCount) && daysCount >= 1 && daysCount <= 90) {
      const startRef = new Date(referenceDate);
      startRef.setDate(startRef.getDate() - (daysCount - 1));
      const startDhaka = startRef.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const startDate = new Date(`${startDhaka}T00:00:00.000+06:00`);
      const endDate = new Date(`${dhakaStr}T23:59:59.999+06:00`);
      const cleaned = clean.replace(rangeMatch[0], ' ').trim();
      return {
        rangeDays: {
          days: daysCount,
          startDate,
          endDate,
          labelBn: `গত ${enToBnDigits(daysCount)} দিনের`
        },
        cleanedText: cleaned
      };
    }
  }

  // 6. Yesterday: গতকাল, গত কাল, কালকের, gotokal, gotokalker, gotokaler, kotokalker, koto kalker, kalker, yesterday
  const yesterdayRegex = /(?:গত\s*কাল(?:কের?|ের)?|গতকাল(?:কের?|ের)?|কালকের?|(?:goto|koto)\s*ka?l(?:ker?|er)?|(?:gotoka?l|kotoka?l)(?:ker?|er)?|kalke?r|yesterday(?:'s)?)/i;
  if (yesterdayRegex.test(clean)) {
    const yDate = new Date(referenceDate);
    yDate.setDate(yDate.getDate() - 1);
    const yDhaka = yDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const [yY, yM, yD] = yDhaka.split('-').map(Number);
    const cleaned = clean.replace(yesterdayRegex, '').trim();
    return {
      dayDate: {
        date: makeDhakaDate(yY, yM, yD),
        dateLabelBn: `গতকাল (${enToBnDigits(yD)} ${BENGALI_MONTHS[yM]})`,
        isSpecificDate: true
      },
      cleanedText: cleaned
    };
  }

  // 7. Day before yesterday: গত পরশু, গতপরশু, পরশুর, goto porshu, porshur, day before yesterday
  const porshuRegex = /(?:গত\s*পরশুর?|গতপরশুর?|পরশুর?|goto\s*porshur?|goto\s*porshu|porshur?|day\s*before\s*yesterday)/i;
  if (porshuRegex.test(clean)) {
    const pDate = new Date(referenceDate);
    pDate.setDate(pDate.getDate() - 2);
    const pDhaka = pDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const [pY, pM, pD] = pDhaka.split('-').map(Number);
    const cleaned = clean.replace(porshuRegex, '').trim();
    return {
      dayDate: {
        date: makeDhakaDate(pY, pM, pD),
        dateLabelBn: `গত পরশু (${enToBnDigits(pD)} ${BENGALI_MONTHS[pM]})`,
        isSpecificDate: true
      },
      cleanedText: cleaned
    };
  }

  // 8. N days ago: e.g. "৩ দিন আগের", "3 din ager"
  const nDaysMatch = clean.match(/([০-৯0-9]+)\s*(?:দিন\s*আগের?|din\s*ager?)/i);
  if (nDaysMatch) {
    const daysAgo = parseInt(bnToEnDigits(nDaysMatch[1]), 10);
    if (!isNaN(daysAgo) && daysAgo > 0 && daysAgo <= 90) {
      const nDate = new Date(referenceDate);
      nDate.setDate(nDate.getDate() - daysAgo);
      const nDhaka = nDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const [nY, nM, nD] = nDhaka.split('-').map(Number);
      const cleaned = clean.replace(nDaysMatch[0], '').trim();
      return {
        dayDate: {
          date: makeDhakaDate(nY, nM, nD),
          dateLabelBn: `${enToBnDigits(daysAgo)} দিন আগে (${enToBnDigits(nD)} ${BENGALI_MONTHS[nM]})`,
          isSpecificDate: true
        },
        cleanedText: cleaned
      };
    }
  }

  // 9. DD/MM or DD-MM or DD/MM/YYYY
  const slashDateMatch = clean.match(/(?:^|\s)([০-৯0-9]{1,2})[/-]([০-৯0-9]{1,2})(?:[/-]([০-৯0-9]{2,4}))?(?:\s*(?:এর|এ|te|e|a|ar|er))?/i);
  if (slashDateMatch) {
    const day = parseInt(bnToEnDigits(slashDateMatch[1]), 10);
    const month = parseInt(bnToEnDigits(slashDateMatch[2]), 10);
    let year = slashDateMatch[3] ? parseInt(bnToEnDigits(slashDateMatch[3]), 10) : refYear;
    if (year < 100) year += 2000;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const cleaned = clean.replace(slashDateMatch[0], '').trim();
      return {
        dayDate: {
          date: makeDhakaDate(year, month, day),
          dateLabelBn: `${enToBnDigits(day)} ${BENGALI_MONTHS[month]}, ${enToBnDigits(year)}`,
          isSpecificDate: true
        },
        cleanedText: cleaned
      };
    }
  }

  // 9. Day of this month: "১০ তারিখের খরচ", "10 tarikhe koto khoroc", "১০ তারিখ"
  const dateOnlyMatch = clean.match(/(?:^|\s)([০-৯0-9]{1,2})\s*(?:তারিখের?|তারিখে|tarikher?|tarikhe|tarikh)(?:\s*(?:এর|এ|te|e|a))?/i);
  if (dateOnlyMatch) {
    const day = parseInt(bnToEnDigits(dateOnlyMatch[1]), 10);
    if (day >= 1 && day <= 31) {
      const cleaned = clean.replace(dateOnlyMatch[0], ' ').trim();
      return {
        dayDate: {
          date: makeDhakaDate(refYear, refMonth, day),
          dateLabelBn: `${enToBnDigits(day)} ${BENGALI_MONTHS[refMonth]}, ${enToBnDigits(refYear)}`,
          isSpecificDate: true
        },
        cleanedText: cleaned
      };
    }
  }

  // 10. Today keywords explicitly: "আজ", "আজকে", "aj", "ajke", "ajker", "aaj", "aajke", "today"
  const todayRegex = /(?:^|\s)(?:আজকের?|আজকে?|ajker?|ajke?|aajker?|aajke?|\baj\b|\baaj\b|today)(?:[^\w\u0980-\u09FF]|$)/i;
  if (todayRegex.test(clean)) {
    const cleaned = clean.replace(todayRegex, ' ').trim();
    return {
      dayDate: {
        date: makeDhakaDate(refYear, refMonth, refDay),
        dateLabelBn: 'আজকের',
        isSpecificDate: false
      },
      cleanedText: cleaned
    };
  }

  return null;
};

const BANGLISH_PHRASE_TO_BANGLA: Array<[RegExp, string]> = [
  [/\b(?:riksha|rickshaw|riksa|ricksha)\s*(?:vara|bhara|bara|fare)\b/gi, 'রিকশা ভাড়া'],
  [/\b(?:auto|oto)\s*(?:vara|bhara|bara|fare)\b/gi, 'অটো ভাড়া'],
  [/\bcng\s*(?:vara|bhara|bara|fare)\b/gi, 'সিএনজি ভাড়া'],
  [/\b(?:bus|bas)\s*(?:vara|bhara|bara|fare|ticket|tikit)\b/gi, 'বাস ভাড়া'],
  [/\b(?:train|tren)\s*(?:vara|bhara|bara|fare|ticket|tikit)\b/gi, 'ট্রেন ভাড়া'],
  [/\b(?:leguna|laguna)\s*(?:vara|bhara|bara|fare)\b/gi, 'লেগুনা ভাড়া'],
  [/\b(?:basa|basha|bari|house)\s*(?:vara|bhara|bara|rent)\b/gi, 'বাসা ভাড়া'],
  [/\b(?:room|rum)\s*(?:vara|bhara|bara|rent)\b/gi, 'রুম ভাড়া'],
  [/\bmess\s*(?:vara|bhara|bara|rent)\b/gi, 'মেস ভাড়া'],
  [/\b(?:current|bidyut|biddut|electric|electricity)\s*(?:bill|bil)\b/gi, 'বিদ্যুৎ বিল'],
  [/\bgas\s*(?:bill|bil)\b/gi, 'গ্যাস বিল'],
  [/\b(?:pani|water)\s*(?:bill|bil)\b/gi, 'পানি বিল'],
  [/\b(?:wifi|internet|net)\s*(?:bill|bil)\b/gi, 'ওয়াইফাই বিল'],
  [/\bdish\s*(?:bill|bil)\b/gi, 'ডিশ বিল'],
  [/\b(?:mobile|phone|sim)?\s*(?:recharge|flexiload|topup)\b/gi, 'মোবাইল রিচার্জ'],
  [/\b(?:kacha|kancha)\s*(?:bazar|bazaar)\b/gi, 'কাঁচা বাজার'],
  [/\b(?:sokaler|shokaler)\s*(?:nasta|nashta|khabar)\b/gi, 'সকালের নাস্তা'],
  [/\b(?:bikaler|bikal)\s*(?:nasta|nashta)\b/gi, 'বিকালের নাস্তা'],
  [/\b(?:dupurer|dupur)\s*(?:khabar|khawar|lunch)\b/gi, 'দুপুরের খাবার'],
  [/\b(?:rater|raater)\s*(?:khabar|khawar|dinner)\b/gi, 'রাতের খাবার'],
  [/\b(?:gorur|goru)\s*(?:mangsho|mangso|goshto)\b/gi, 'গরুর মাংস'],
  [/\b(?:khashir|khashi)\s*(?:mangsho|mangso|goshto)\b/gi, 'খাসির মাংস'],
  [/\b(?:murgir|murgi)\s*(?:mangsho|mangso|goshto)\b/gi, 'মুরগির মাংস'],
  [/\b(?:school|skul)\s*(?:fee|fees|beton)\b/gi, 'স্কুল ফি'],
  [/\bcollege\s*(?:fee|fees|beton)\b/gi, 'কলেজ ফি'],
  [/\b(?:tuition|tution)\s*(?:fee|fees|beton)?\b/gi, 'টিউশন ফি'],
  [/\bcoaching\s*(?:fee|fees|beton)?\b/gi, 'কোচিং ফি'],
  [/\b(?:chul\s*kata|hair\s*cut|haircut)\b/gi, 'চুল কাটা'],
  [/\b(?:ice\s*cream|icecream)\b/gi, 'আইসক্রিম'],
  [/\b(?:t-shirt|tshirt)\b/gi, 'টি-শার্ট']
];

const BANGLISH_WORD_TO_BANGLA: Record<string, string> = {
  // Transport
  riksha: 'রিকশা', rickshaw: 'রিকশা', riksa: 'রিকশা', ricksha: 'রিকশা',
  vara: 'ভাড়া', bhara: 'ভাড়া', bara: 'ভাড়া', fare: 'ভাড়া',
  auto: 'অটো', oto: 'অটো', cng: 'সিএনজি', bus: 'বাস', bas: 'বাস',
  train: 'ট্রেন', metro: 'মেট্রোরেল', uber: 'উবার', pathao: 'পাঠাও',
  leguna: 'লেগুনা', laguna: 'লেগুনা', bike: 'বাইক', petrol: 'পেট্রোল',
  octane: 'অকটেন', okten: 'অকটেন', diesel: 'ডিজেল', ticket: 'টিকিট', tikit: 'টিকিট', toll: 'টোল',
  // Health
  medicine: 'ওষুধ', medecin: 'ওষুধ', medecine: 'ওষুধ', medisin: 'ওষুধ', medicne: 'ওষুধ',
  osud: 'ওষুধ', oshud: 'ওষুধ', oushud: 'ওষুধ', osudh: 'ওষুধ', oshudh: 'ওষুধ',
  daktar: 'ডাক্তার', dakter: 'ডাক্তার', doctor: 'ডাক্তার', dr: 'ডাক্তার', hospital: 'হাসপাতাল',
  clinic: 'ক্লিনিক', pharmacy: 'ফার্মেসি', pharma: 'ফার্মেসি', test: 'টেস্ট',
  saline: 'স্যালাইন', choshma: 'চশমা', dekhano: 'দেখানো', dekhate: 'দেখাতে', checkup: 'চেকআপ',
  babot: 'বাবদ', babod: 'বাবদ', jonno: 'জন্য', jonne: 'জন্য', kena: 'কেনা', vara_babot: 'ভাড়া বাবদ',
  // Food & Grocery
  bazar: 'বাজার', bazaar: 'বাজার', khabar: 'খাবার', khawar: 'খাবার', food: 'খাবার',
  nasta: 'নাস্তা', nashta: 'নাস্তা', breakfast: 'নাস্তা',
  lunch: 'লাঞ্চ', dinner: 'ডিনার',
  cha: 'চা', tea: 'চা', coffee: 'কফি', kofi: 'কফি',
  biriyani: 'বিরিয়ানি', biryani: 'বিরিয়ানি', kacchi: 'কাচ্চি', tehari: 'তেহারি', khichuri: 'খিচুড়ি',
  bhat: 'ভাত', vat: 'ভাত', ruti: 'রুটি', porota: 'পরোটা', paratha: 'পরোটা',
  mach: 'মাছ', fish: 'মাছ', mangsho: 'মাংস', mangso: 'মাংস', meat: 'মাংস',
  murgi: 'মুরগি', chicken: 'চিকেন', beef: 'গরুর মাংস', mutton: 'খাসির মাংস',
  dim: 'ডিম', egg: 'ডিম', dudh: 'দুধ', milk: 'দুধ',
  sobji: 'সবজি', shobji: 'সবজি', fol: 'ফল', fruit: 'ফল', fruits: 'ফল',
  chal: 'চাল', rice: 'চাল', dal: 'ডাল', tel: 'তেল', oil: 'তেল',
  chini: 'চিনি', sugar: 'চিনি', lobon: 'লবণ', salt: 'লবণ',
  peyaj: 'পেঁয়াজ', piyaj: 'পেঁয়াজ', alu: 'আলু', aloo: 'আলু',
  roshun: 'রসুন', ada: 'আদা', mosla: 'মসলা', moshla: 'মসলা',
  misti: 'মিষ্টি', mishti: 'মিষ্টি', fuchka: 'ফুচকা', chotpoti: 'চটপটি',
  singara: 'সিঙ্গারা', shingara: 'সিঙ্গারা', samucha: 'সমুচা', samosa: 'সমুচা',
  burger: 'বার্গার', pizza: 'পিজ্জা', biscuit: 'বিস্কুট', biskut: 'বিস্কুট',
  cake: 'কেক', juice: 'জুস', pani: 'পানি', water: 'পানি',
  hotel: 'হোটেল', restaurant: 'রেস্টুরেন্ট',
  // Bills
  bill: 'বিল', bil: 'বিল', wifi: 'ওয়াইফাই', internet: 'ইন্টারনেট', net: 'ইন্টারনেট',
  current: 'বিদ্যুৎ বিল', bidyut: 'বিদ্যুৎ', biddut: 'বিদ্যুৎ', electricity: 'বিদ্যুৎ বিল',
  gas: 'গ্যাস', rent: 'ভাড়া', recharge: 'রিচার্জ', mb: 'ডাটা প্যাক', dish: 'ডিশ বিল',
  // Shopping
  shopping: 'কেনাকাটা', kenakata: 'কেনাকাটা', jama: 'জামা', kapor: 'কাপড়', cloth: 'কাপড়',
  shirt: 'শার্ট', pant: 'প্যান্ট', panjabi: 'পাঞ্জাবি', shari: 'শাড়ি', saree: 'শাড়ি',
  dress: 'ড্রেস', juta: 'জুতা', juto: 'জুতা', shoes: 'জুতা', shoe: 'জুতা',
  sandal: 'স্যান্ডেল', bag: 'ব্যাগ', ghori: 'ঘড়ি', watch: 'ঘড়ি',
  cosmetics: 'কসমেটিকস', shaban: 'সাবান', soap: 'সাবান', shampoo: 'শ্যাম্পু',
  paste: 'টুথপেস্ট', toothpaste: 'টুথপেস্ট', saloon: 'সেলুন', salon: 'সেলুন',
  // Education & Entertainment
  boi: 'বই', book: 'বই', khata: 'খাতা', kolom: 'কলম', pen: 'কলম',
  tuition: 'টিউশন', tution: 'টিউশন', coaching: 'কোচিং', beton: 'বেতন', fee: 'ফি', fees: 'ফি',
  gift: 'উপহার', upohar: 'উপহার', movie: 'সিনেমা', cinema: 'সিনেমা',
  tour: 'ভ্রমণ', party: 'পার্টি', dan: 'দান', donation: 'দান'
};

/**
 * Convert Banglish / English expense item title into clean Bengali script
 */
export const toBanglaExpenseTitle = (raw: string): string => {
  if (!raw) return '';
  let text = raw
    .trim()
    .replace(/^(?:আজকের?|আজকে?|আজ|aj|ajke|ajker|কালকের?|কালকে?|কাল|গতকালকের?|গতকালের?|গতকাল|পরশু|গত\s*পরশু|আমি|আমার|ami|amar)\s+/i, '')
    .replace(/^(?:খরচ|খরচা|ব্যয়|ব্যায়|khoroch|khoroc|khoros|expense|cost)\s*[:=-]?\s*/i, '')
    .replace(/\s+(?:দিয়েছি|দিয়েছে|দিলাম|দিয়া|দিয়ে|কিনেছি|কিনেছে|কিনলাম|কিনসি|কেনা\s*হয়েছে|কেনা\s*হলো|কেনা|করেছি|করলাম|হয়েছে|হইছে|হলো|হল|গেল|গেলো|বাবদ|খরচ\s*হয়েছে|খরচ\s*হলো|খরচ|খরচা|dia|dilam|diyechi|diye|kinechi|kineche|kinesi|kinlam|kena\s*hoyeche|kena|koresi|korlam|hoyeche|hoise|holo|gelo|babod|babot|khoroch\s*hoyeche|khoros\s*hoyeche|khoroch|khoroc|khoros|khoroa|cost|costs|expense|expenses)\s*$/i, '')
    .trim();

  if (!text) text = raw.trim();

  // Apply multi-word phrase replacements first
  for (const [pattern, replacement] of BANGLISH_PHRASE_TO_BANGLA) {
    text = text.replace(pattern, replacement);
  }

  // Apply word-by-word replacements for any remaining Latin words
  text = text
    .split(/\s+/)
    .map(token => {
      const cleanToken = token.toLowerCase().replace(/[^a-z]/g, '');
      if (cleanToken && BANGLISH_WORD_TO_BANGLA[cleanToken]) {
        return BANGLISH_WORD_TO_BANGLA[cleanToken];
      }
      return token;
    })
    .join(' ')
    .trim();

  return text;
};

/**
 * Clean unwanted prefixes and action verbs from expense title and convert Banglish to Bangla
 */
const cleanTitleText = (raw: string): string => {
  return toBanglaExpenseTitle(raw);
};

export interface ExtractedExpenseFilter {
  filterItem?: string;
  filterCategory?: string;
  filterLabelBn: string;
  icon: string;
}

/**
 * Extract specific expense item or category from user query text
 */
export const extractExpenseQueryFilter = (text: string): ExtractedExpenseFilter | null => {
  const lower = text.toLowerCase();
  
  // 1. House Rent (check before vehicle fare so "বাসা ভাড়া" isn't treated as transport)
  if (/(?:বাসা\s*ভাড়া|বাড়ি\s*ভাড়া|রুম\s*ভাড়া|মেস\s*ভাড়া|basa\s*vara|bari\s*vara|room\s*rent|house\s*rent|basha\s*vara)/i.test(lower)) {
    return { filterItem: 'বাসা ভাড়া', filterCategory: 'bills', filterLabelBn: 'বাসা ভাড়া', icon: '🏠' };
  }

  // 2. Specific Vehicles (if user explicitly asked for one particular vehicle)
  if (/(?:রিকশা\s*ভাড়া|রিক্সা\s*ভাড়া|রিকশা|রিক্সা|rickshaw|riksha|riksa)/i.test(lower) && !/(?:গাড়ি\s*ভাড়া|gari\s*vara)/i.test(lower)) {
    return { filterItem: 'রিকশা', filterCategory: 'transport', filterLabelBn: 'রিকশা ভাড়া', icon: '🚕' };
  }
  if (/(?:সিএনজি\s*ভাড়া|সিএনজি|cng(?:\s*fare|\s*vara)?)/i.test(lower) && !/(?:গাড়ি\s*ভাড়া|gari\s*vara)/i.test(lower)) {
    return { filterItem: 'সিএনজি', filterCategory: 'transport', filterLabelBn: 'সিএনজি ভাড়া', icon: '🛺' };
  }
  if (/(?:বাস\s*ভাড়া|বাস(?:\s*ভাড়া)?|\bbus(?:\s*fare|\s*vara)?\b)/i.test(lower) && !/(?:গাড়ি\s*ভাড়া|gari\s*vara)/i.test(lower)) {
    return { filterItem: 'বাস', filterCategory: 'transport', filterLabelBn: 'বাস ভাড়া', icon: '🚌' };
  }
  if (/(?:অটো\s*ভাড়া|অটো|\bauto(?:\s*fare|\s*vara)?\b|\boto(?:\s*fare|\s*vara)?\b)/i.test(lower) && !/(?:গাড়ি\s*ভাড়া|gari\s*vara)/i.test(lower)) {
    return { filterItem: 'অটো', filterCategory: 'transport', filterLabelBn: 'অটো ভাড়া', icon: '🛺' };
  }
  if (/(?:মেট্রো\s*ভাড়া|মেট্রো|মেট্রোরেল|metro)/i.test(lower)) {
    return { filterItem: 'মেট্রো', filterCategory: 'transport', filterLabelBn: 'মেট্রোরেল ভাড়া', icon: '🚇' };
  }
  if (/(?:উবার|পাঠাও|uber|pathao)/i.test(lower)) {
    return { filterItem: 'উবার', filterCategory: 'transport', filterLabelBn: 'উবার/পাঠাও ভাড়া', icon: '🚗' };
  }
  if (/(?:ট্রেন\s*ভাড়া|ট্রেন|train)/i.test(lower)) {
    return { filterItem: 'ট্রেন', filterCategory: 'transport', filterLabelBn: 'ট্রেন ভাড়া', icon: '🚆' };
  }
  if (/(?:তেল|পেট্রোল|অকটেন|ডিজেল|petrol|octane|diesel)/i.test(lower)) {
    return { filterItem: 'তেল', filterCategory: 'transport', filterLabelBn: 'জ্বালানি/পেট্রোল', icon: '⛽' };
  }

  // 3. All Vehicle / Transport Fares Combined: "গাড়ি ভাড়া", "gari vara", "মোট ভাড়া", "ভাড়া", "যাতায়াত"
  // When user asks "gari vara koto", "ajker vara koto", "total vara", it gives ALL transport fares (CNG, Auto, Rickshaw, Bus, etc.)
  if (/(?:গাড়ি\s*ভাড়া|গাড়ির\s*ভাড়া|গাড়ি|gari\s*vara|garir\s*vara|gadi\s*vara|gari\s*fare|যাতায়াত|যাতায়াত|transport|travel|সব\s*ভাড়া|মোট\s*ভাড়া|total\s*vara|all\s*vara|ভাড়া|ভাড়া|\bvara\b|\bbhara\b|\bfare\b)/i.test(lower)) {
    return { filterCategory: 'transport', filterLabelBn: 'গাড়ি ও যাতায়াত ভাড়া', icon: '🚗' };
  }
  if (/(?:বিদ্যুৎ\s*বিল|কারেন্ট\s*বিল|বিদ্যুৎ|electricity|current\s*bill)/i.test(lower)) {
    return { filterItem: 'বিদ্যুৎ', filterCategory: 'bills', filterLabelBn: 'বিদ্যুৎ বিল', icon: '💡' };
  }
  if (/(?:গ্যাস\s*বিল|গ্যাস|gas\s*bill)/i.test(lower)) {
    return { filterItem: 'গ্যাস', filterCategory: 'bills', filterLabelBn: 'গ্যাস বিল', icon: '🔥' };
  }
  if (/(?:পানি\s*বিল|পানি|water\s*bill)/i.test(lower)) {
    return { filterItem: 'পানি', filterCategory: 'bills', filterLabelBn: 'পানি বিল', icon: '🚰' };
  }
  if (/(?:ওয়াইফাই|ইন্টারনেট|নেট\s*বিল|wifi|internet|net\s*bill)/i.test(lower)) {
    return { filterItem: 'ওয়াইফাই', filterCategory: 'bills', filterLabelBn: 'ওয়াইফাই/ইন্টারনেট বিল', icon: '📶' };
  }
  if (/(?:রিচার্জ|ফ্লেক্সিলোড|recharge|topup|flexiload)/i.test(lower)) {
    return { filterItem: 'রিচার্জ', filterCategory: 'bills', filterLabelBn: 'মোবাইল রিচার্জ', icon: '📱' };
  }
  if (/(?:বিল|bill)/i.test(lower) && !/(?:বিরিয়ানি|biryani)/i.test(lower)) {
    return { filterCategory: 'bills', filterLabelBn: 'ইউটিলিটি ও বিল', icon: '💡' };
  }

  // 3. Food & Bazar
  if (/(?:কাঁচা\s*বাজার|বাজার|bazar|bazaar)/i.test(lower)) {
    return { filterItem: 'বাজার', filterCategory: 'food', filterLabelBn: 'বাজার', icon: '🛒' };
  }
  if (/(?:চা|কফি|tea|coffee|\bcha\b|kofi)/i.test(lower)) {
    return { filterItem: 'চা', filterCategory: 'food', filterLabelBn: 'চা/কফি', icon: '☕' };
  }
  if (/(?:নাস্তা|সকালের\s*নাস্তা|বিকালে?র\s*নাস্তা|nasta|nashta|breakfast)/i.test(lower)) {
    return { filterItem: 'নাস্তা', filterCategory: 'food', filterLabelBn: 'নাস্তা', icon: '🥪' };
  }
  if (/(?:লাঞ্চ|দুপুরের\s*খাবার|lunch)/i.test(lower)) {
    return { filterItem: 'লাঞ্চ', filterCategory: 'food', filterLabelBn: 'লাঞ্চ', icon: '🍛' };
  }
  if (/(?:ডিনার|রাতের\s*খাবার|dinner)/i.test(lower)) {
    return { filterItem: 'ডিনার', filterCategory: 'food', filterLabelBn: 'ডিনার', icon: '🍽️' };
  }
  if (/(?:মাংস|গরু|মুরগি|চিকেন|খাসি|meat|beef|chicken|mutton)/i.test(lower)) {
    return { filterItem: 'মাংস', filterCategory: 'food', filterLabelBn: 'মাংস', icon: '🥩' };
  }
  if (/(?:মাছ|fish|mach)/i.test(lower)) {
    return { filterItem: 'মাছ', filterCategory: 'food', filterLabelBn: 'মাছ', icon: '🐟' };
  }
  if (/(?:ডিম|দুধ|egg|milk|dim|dudh)/i.test(lower)) {
    return { filterItem: 'ডিম/দুধ', filterCategory: 'food', filterLabelBn: 'ডিম ও দুধ', icon: '🥚' };
  }
  if (/(?:ফল|fruits?|fol)/i.test(lower)) {
    return { filterItem: 'ফল', filterCategory: 'food', filterLabelBn: 'ফল', icon: '🍎' };
  }
  if (/(?:খাবার|রেস্টুরেন্ট|হোটেল|food|khabar|khawar|restaurant|hotel)/i.test(lower)) {
    return { filterCategory: 'food', filterLabelBn: 'খাবার খরচ', icon: '🍽️' };
  }

  // 4. Health
  if (/(?:ওষুধ|ঔষধ|medicine|medecin|medisin|osud|oshud|oushud)/i.test(lower)) {
    return { filterItem: 'ওষুধ', filterCategory: 'health', filterLabelBn: 'ওষুধ', icon: '💊' };
  }
  if (/(?:ডাক্তার|হাসপাতাল|ক্লিনিক|টেস্ট|doctor|hospital|clinic|test)/i.test(lower)) {
    return { filterItem: 'ডাক্তার', filterCategory: 'health', filterLabelBn: 'চিকিৎসা/ডাক্তার', icon: '🩺' };
  }
  if (/(?:স্বাস্থ্য|চিকিৎসা|health|treatment)/i.test(lower)) {
    return { filterCategory: 'health', filterLabelBn: 'ওষুধ ও চিকিৎসা', icon: '💊' };
  }

  // 5. Shopping
  if (/(?:কেনাকাটা|শপিং|shopping|jama|kapor|cloth|shoes|জুতা|কাপড়)/i.test(lower)) {
    return { filterCategory: 'shopping', filterLabelBn: 'কেনাকাটা', icon: '🛍️' };
  }

  // 6. Education
  if (/(?:টিউশন|কোচিং|স্কুল\s*ফি|কলেজ\s*ফি|বই|tuition|coaching|school\s*fee|book)/i.test(lower)) {
    return { filterCategory: 'education', filterLabelBn: 'শিক্ষা খরচ', icon: '📚' };
  }

  // 7. Entertainment
  if (/(?:সিনেমা|মুভি|ঘুরতে|ট্যুর|movie|cinema|tour)/i.test(lower)) {
    return { filterCategory: 'entertainment', filterLabelBn: 'বিনোদন ও ট্যুর', icon: '🎬' };
  }

  return null;
};

/**
 * Filter expense list by a target item or category
 */
export const filterExpensesByKeyword = (
  expenses: IExpense[],
  filterItem?: string,
  filterCategory?: string
): IExpense[] => {
  if (!filterItem && !filterCategory) return expenses;

  return expenses.filter(exp => {
    const title = (exp.title || '').toLowerCase();
    const notes = (exp.notes || '').toLowerCase();
    const cat = exp.category;
    const catBn = (exp.categoryBn || '').toLowerCase();

    if (filterCategory && !filterItem) {
      if (filterCategory === 'transport') {
        return cat === 'transport' || /(?:ভাড়া|ভাড়া|রিকশা|রিক্সা|সিএনজি|বাস|অটো|উবার|পাঠাও|মেট্রো|ট্রেন|তেল|পেট্রোল|অকটেন|লেগুনা|গাড়ি|vara|bhara|rickshaw|cng|bus|auto|uber|pathao|metro|train|fare)/i.test(title + ' ' + notes);
      }
      return cat === filterCategory;
    }

    if (filterItem) {
      const itemLower = filterItem.toLowerCase();
      
      if (title.includes(itemLower) || notes.includes(itemLower) || catBn.includes(itemLower)) {
        return true;
      }

      if (itemLower === 'রিকশা' && /(?:রিকশা|রিক্সা|rickshaw|riksha|riksa)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'সিএনজি' && /(?:সিএনজি|cng)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'বাস' && /(?:বাস|\bbus\b)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'অটো' && /(?:অটো|\bauto\b|\boto\b)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'ভাড়া' && (cat === 'transport' || /(?:ভাড়া|ভাড়া|vara|bhara|fare)/i.test(title + ' ' + notes))) {
        return true;
      }
      if (itemLower === 'ওষুধ' && /(?:ওষুধ|ঔষধ|medicine|osud|oshud)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'বাজার' && /(?:বাজার|bazar|bazaar)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'চা' && /(?:চা|কফি|tea|coffee|cha)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'নাস্তা' && /(?:নাস্তা|breakfast|nasta|nashta)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'লাঞ্চ' && /(?:লাঞ্চ|lunch|দুপুরের\s*খাবার)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'ডিনার' && /(?:ডিনার|dinner|রাতের\s*খাবার)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'বিদ্যুৎ' && /(?:বিদ্যুৎ|কারেন্ট|current|electricity)/i.test(title + ' ' + notes)) {
        return true;
      }
      if (itemLower === 'বাসা ভাড়া' && /(?:বাসা|বাড়ি|রুম|মেস|basa|bari|room|rent)/i.test(title + ' ' + notes)) {
        return true;
      }
    }

    return false;
  });
};

/**
 * Natural Language Expense Parser for WhatsApp (Zero AI Cost)
 */
/**
 * Shared guard detecting income/sales/earnings messages so parseExpenseInput never hijacks them
 * and parseIncomeInput routes them cleanly.
 */
export const isIncomeLikeText = (clean: string): boolean => {
  if (!clean) return false;
  const isPayingOutSalary = /(?:বেতন\s*(?:দিলাম|দিয়েছি|দিয়েছে|দিতে|খরচ)|কর্মচারী\w*\s*বেতন|salary\s*(?:dilam|diyechi|paid|dewa))/i.test(clean);
  if (isPayingOutSalary) return false;

  const isBuyingOrDiscountSale = /(?:কিনলাম|কিনেছি|কেনাকাটা|শপিং|shopping|discount|offer|ডিসকাউন্ট|ছাড়ে|সেল\s*থেকে\s*কিন)/i.test(clean);
  if (isBuyingOrDiscountSale) return false;

  return /(?:আয়\b|আয়\b|আয়ের|আয়ের|ইনকাম|বেতন|স্যালারি|বোনাস|ফ্রিল্যান্স|সালামি|বিক্রি|বিক্রয়|বিক্রয়|বেচা|বেচলাম|কমিশন|টিউশনি|ভাড়া\s*পেলাম|ভাড়া\s*পেলাম|পেলাম|পাইছি|পেয়েছি|\b(?:income|incomes|incom|earning|earnings|earned|salary|salaries|freelance|freelancing|bonus|salami|revenue|sale|sales|sold|sell|commission|tuition|received)\b)/i.test(clean);
};

export const parseExpenseInput = (text: string, referenceDate: Date = new Date()): ParsedExpense | null => {
  if (!text) return null;
  const clean = text.trim();

  // Exclude debt / udhar / baki / lending / borrowing operations from expense tracking
  const isDebtRelated = /(?:পাবো|পাব|পাবে|দেবো|দেনা|ধার|বাকি|উধার|হাওলাত|করজ|কাছে|kache|pabo|debo|dhar|dena|baki|udhar|paona|pauna|pawna|ferot|ফেরত|sodh|শোধ|porishodh|পরিশোধ)/i.test(clean);
  if (isDebtRelated) {
    return null;
  }

  // Exclude investment / profit / return operations so Gemini routes them to log_investment / log_investment_return / investment_query
  const isInvestmentRelated = /(?:ইনভেস্ট|ইনভেস্টমেন্ট|বিনিয়োগ|বিনিয়োগ|প্রফিট|মুনাফা|লাভ\s*(?:হয়েছে|হইছে|পেয়েছি|পাইছি|কত|হলো)|\b(?:invest|invested|investment|investing|profit|profite|roi)\b)/i.test(clean);
  if (isInvestmentRelated) {
    return null;
  }

  // Exclude income / sales / earning operations so they never get logged as expenses
  if (isIncomeLikeText(clean)) {
    return null;
  }

  // Exclude complaints, feedback, or inquiries about reminders, wishes, messages, or bots
  const isNonExpenseTopic = /(?:wish|শুভেচ্ছা|birthday|জন্মদিন|reminder|রিমাইন্ডার|message|বার্তা|gadha|গাধা|keno\s*reminder|reminder\s*(?:hisabe|hisebe)|কেন\s*রিমাইন্ডার|রিমাইন্ডার\s*(?:হিসেবে|হিসাবে)|pathano\s*holo|পাঠানো\s*হলো|wish\s*kore|wish\s*patha)/i.test(clean);
  if (isNonExpenseTopic) {
    return null;
  }

  // Exclude period & pregnancy tracker queries from expense tracking
  if (/(?:পিরিয়ড|পিরিয়ড|মাসিক|মেনস্ট্রুয়াল|মেন্স|period|priod|peroid|oeriod|peiod|pariod|pirod|piriod|menstrual|masik|mashik|menses|cycle|প্রেগন্যান্সি|প্রেগনেন্সি|প্রেগনেন্ট|গর্ভবতী|গর্ভাবস্থা|মাতৃত্ব|ডেলিভারি\s*(?:ডেট|তারিখ)|pregnan\w*|pragann\w*|pragnan\w*|preagnan\w*|pregnen\w*|due\s*date|trimester|baby\s*kick|কিক\s*কাউন্ট)/i.test(clean)) {
    return null;
  }

  // Exclude How-To / usage / feature questions from expense tracking
  if (/(?:কি\s*ভাবে|কী\s*ভাবে|kivabe|ki\s*vabe|how\s*to|কী\s*করে|কি\s*করে|ki\s*kore|rules?|নিয়ম|পদ্ধতি|ব্যবহার|use\s*kora|use\s*korbo|rakhbo\s*ki\s*vabe|রাখবো\s*কীভাবে|করবো\s*কীভাবে|kaj\s*kore|কাজ\s*করে)/i.test(clean)) {
    return null;
  }

  // Extract any specific, past or relative date from the text
  const dateInfo = parseExpenseDate(clean, referenceDate);
  const textWithoutDate = dateInfo?.cleanedText !== undefined ? dateInfo.cleanedText : clean;

  // Check if text is an expense query
  const hasExpenseWord = (
    /(?:খরচ|খরচের|খরচা|ব্যয়|ব্যায়|khoroch|khoroc|khoros|khorosh|khoroj|khoroa|khorca|khorcha|koroch|koroc|koros|korosh|khroch|cost|costs|spending|spent|expense|expenses|হিসাবের?|\b(?:hisab|hishab)\b)/i.test(clean) &&
    !/\b(?:hisabe|hisebe)\b/i.test(clean) &&
    !/(?:হিসাবে|হিসেবে)/.test(clean)
  );
  const hasQueryWord = /(?:কত|koto|মোট|mot|total|কতো|হয়েছে|কত\s*হলো|koto\s*holo|hoyeche|hoise|ছিল|chilo|দেখা|দেখাও|dekha|dekhao|দেখতে|dekte|dekhte|চাই|cai|chai|লিস্ট|list|দাও|দেও|daw|dao|dew|বলো|bolo|summary|কী\s*কী|কি\s*কি|ki\s*ki)/i.test(clean);
  const isDirectExpensePhrase = /^(?:আজকের|আজকে|আজ|aj|ajke|ajker|গতকাল|গতকালের|কালকের|gotokal|gotokalker|gotokaler|এই\s*মাসের|মাসের|চলতি\s*মাসের|ay\s*mas(?:\s*ar|\s*er)?|ei\s*mas(?:\s*ar|\s*er)?|ai\s*mas(?:\s*ar|\s*er)?|maser|masher|last\s*month|this\s*month)?\s*(?:খরচ|খরচের|খরচা|ব্যয়|ব্যায়|khoroch|khoroc|khoros|khoroa|koros|koroch|cost|costs|হিসাব|\b(?:hisab|hishab)\b|expense|expenses)(?:\s*(?:দাও|দেও|দেখাও|কত|daw|dao|dekhao|koto|list|লিস্ট))?\s*\??$/i.test(clean)
    && !/\b(?:hisabe|hisebe)\b/i.test(clean)
    && !/(?:হিসাবে|হিসেবে)/.test(clean);

  // Check if there is an item filter (e.g. "রিকশা ভাড়া", "ভাড়া", "বাজার", "ওষুধ", "লাঞ্চ")
  const itemFilter = extractExpenseQueryFilter(clean);
  const hasItemOrCategory = !!itemFilter;

  const isQuery = (hasExpenseWord && (hasQueryWord || clean.endsWith('?'))) ||
                  isDirectExpensePhrase ||
                  (hasItemOrCategory && (hasQueryWord || clean.endsWith('?') || /(?:কত|koto|কতো|হিসাব|hisab|খরচ|khoros|খরচা|দাও|daw|দেও|dao|দেখাও|dekhao|list|লিস্ট)/i.test(clean)));

  // 1. Month Query (e.g. "গত মাসের খরচ কত", "সেপ্টেম্বর মাসের খরচ", "এই মাসের খরচ", "সারা মাসে রিকশা ভাড়া কত দাও", "ay mas ar khoros daw")
  if (dateInfo?.monthDate && (isQuery || hasExpenseWord || hasItemOrCategory)) {
    return {
      isQuery: true,
      queryType: 'monthly',
      monthYear: dateInfo.monthDate,
      filterItem: itemFilter?.filterItem,
      filterCategory: itemFilter?.filterCategory,
      filterLabelBn: itemFilter?.filterLabelBn
    };
  }

  if (
    /(?:এই\s*মাসের|মাসের|চলতি\s*মাসের|এই\s*মাস|চলতি\s*মাস|সারা\s*মাস|সারামাস|সারামাসে|পুরো\s*মাস|ay\s*mas|ei\s*mas|ai\s*mas|cholti\s*mas|sara\s*mas|saramas|month|monthly|maser|masher|mas\s*ar|mas\s*er|mash\s*ar|mash\s*er|last\s*month|this\s*month)\s*(?:এর|র|ar|er)?\s*(?:মোট\s*|mot\s*|total\s*)?(?:খরচ|খরচের|খরচা|ব্যয়|ব্যায়|khoroch|khoroc|khoros|khoroa|koros|koroch|cost|costs|হিসাব|hisab|expense|expenses|ভাড়া|vara|বাজার|ওষুধ)/i.test(clean) ||
    /^(?:মাসের\s*খরচ|এই\s*মাসের\s*খরচ|মাসের\s*হিসাব|maser\s*khoros|maser\s*khoroch|maser\s*hisab|monthly\s*cost|monthly\s*expense)$/i.test(clean)
  ) {
    return {
      isQuery: true,
      queryType: 'monthly',
      filterItem: itemFilter?.filterItem,
      filterCategory: itemFilter?.filterCategory,
      filterLabelBn: itemFilter?.filterLabelBn
    };
  }

  // 1.5. Multi-day Range Query (e.g. "last 2 din ar khoros koto", "এই সপ্তাহে বাজার খরচ কত", "গত ২ দিনের খরচ কত")
  if (dateInfo?.rangeDays && (isQuery || hasExpenseWord || hasItemOrCategory)) {
    return {
      isQuery: true,
      queryType: 'range',
      rangeDays: dateInfo.rangeDays,
      filterItem: itemFilter?.filterItem,
      filterCategory: itemFilter?.filterCategory,
      filterLabelBn: itemFilter?.filterLabelBn
    };
  }

  // 2. Specific Date / Yesterday / Day before yesterday Query
  if (isQuery && dateInfo?.dayDate && dateInfo.dayDate.isSpecificDate) {
    return {
      isQuery: true,
      queryType: 'daily',
      targetDate: dateInfo.dayDate.date,
      dateLabelBn: dateInfo.dayDate.dateLabelBn,
      filterItem: itemFilter?.filterItem,
      filterCategory: itemFilter?.filterCategory,
      filterLabelBn: itemFilter?.filterLabelBn
    };
  }

  // 3. General or Today Query (e.g. "Aj mot koto khoros hoyeche?", "ajker vara koto", "আজকের রিকশা ভাড়া কত", "খরচ কত")
  if (isQuery) {
    return {
      isQuery: true,
      queryType: 'daily',
      targetDate: dateInfo?.dayDate?.date,
      dateLabelBn: dateInfo?.dayDate?.dateLabelBn || 'আজকের',
      filterItem: itemFilter?.filterItem,
      filterCategory: itemFilter?.filterCategory,
      filterLabelBn: itemFilter?.filterLabelBn
    };
  }

  // 4. Backdated or Today Expense Logging: [Item] [Amount] e.g. "বাজার ৫০০ টাকা", "Medecin kineche 980 takar", "10 oct রিকশা ৬০"
  const targetText = (textWithoutDate || clean).replace(/[.।!]+$/g, '').trim();

  // Do not treat phone numbers, NID, or time expressions as expense amounts
  if (/(?:\+?88)?01[3-9]\d{8}/.test(targetText) || /(?:টায়|টায়|মিনিট|ঘণ্টা|ঘন্টা|সেকেন্ড|মনে\s*করিয়ে|রিমাইন্ডার|অ্যালার্ম)/i.test(targetText) || /\d\s*(?:am|pm)\b/i.test(targetText) || /\b(?:reminder|alarm)\b/i.test(targetText)) {
    return null;
  }

  // Pattern 1: [Item/Category + optional verb] [Amount] [টাকা/taka/takar/tk]? [optional trailing verb]
  // e.g. "Medecin kineche 980 takar", "বাজার ৫০০ টাকা করেছি", "রিকশা ৬০", "ওষুধ কিনলাম ৯৮০ টাকার"
  const p1 = targetText.match(
    /^([a-zA-Z\u0980-\u09FF\s-]+?)\s*[:=-]?\s*(?:৳\s*)?([০-৯0-9]+(?:\.[০-৯0-9]+)?)\s*(?:টাকার|টাকায়|টাকায়|টাকা|takar|takay|takai|taka|tk|৳)?(?:\s*(?:দিয়েছি|দিয়েছে|দিলাম|দিয়া|দিয়ে|কিনেছি|কিনেছে|কিনলাম|কেনা\s*হয়েছে|করেছি|করলাম|হয়েছে|হইছে|হলো|গেল|খরচ\s*হয়েছে|খরচ|dia|dilam|diyechi|diye|kinechi|kineche|kinlam|koresi|korlam|hoyeche|hoise|holo|gelo|khoroch|khoros|cost))?$/i
  );
  if (p1 && p1[1].trim().length >= 2) {
    const rawTitle = p1[1].trim();
    if (!/কখন|সময়|বাকি|তারিখ|ঘণ্টা|মিনিট|দিন|অ্যালার্ম|নম্বর|নাম্বার|ফোন|পাসওয়ার্ড|পিন|রক্ত/i.test(rawTitle) && !/\b(?:time|date|alarm|number|phone|password|pin|blood)\b/i.test(rawTitle)) {
      const amount = parseFloat(bnToEnDigits(p1[2]));
      if (!isNaN(amount) && amount > 0 && amount <= 10000000) {
        return {
          isQuery: false,
          title: cleanTitleText(rawTitle),
          amount,
          paymentMethod: detectPaymentMethod(clean),
          expenseDate: dateInfo?.dayDate?.date,
          dateLabelBn: dateInfo?.dayDate?.dateLabelBn
        };
      }
    }
  }

  // Pattern 2: [Amount] [টাকা/taka/takar/tk] [Item] [optional trailing verb]
  // e.g. "৫০০ টাকার বাজার", "৯৮০ টাকার ওষুধ কেনা হয়েছে", "980 takar medecin kineche", "১২০ টাকা লাঞ্চ"
  const p2 = targetText.match(
    /^(?:৳\s*)?([০-৯0-9]+(?:\.[০-৯0-9]+)?)\s*(?:টাকার|টাকায়|টাকায়|টাকা|takar|takay|takai|taka|tk|৳)\s*(?:দিয়ে|dia|diye|ar|er|এর)?\s*([a-zA-Z\u0980-\u09FF\s-]+)$/i
  );
  if (p2 && p2[2].trim().length >= 2) {
    const amount = parseFloat(bnToEnDigits(p2[1]));
    const rawTitle = p2[2].trim();
    if (!isNaN(amount) && amount > 0 && amount <= 10000000) {
      return {
        isQuery: false,
        title: cleanTitleText(rawTitle),
        amount,
        paymentMethod: detectPaymentMethod(clean),
        expenseDate: dateInfo?.dayDate?.date,
        dateLabelBn: dateInfo?.dayDate?.dateLabelBn
      };
    }
  }

  // Pattern 3: 'খরচ [Item] [Amount]' e.g. 'খরচ বাজার ৫০০', 'cost medecin 980'
  const p3 = targetText.match(
    /^(?:খরচ|খরচা|expense|cost|khoroch|khoroc|khoros)\s*[:=-]?\s*([a-zA-Z\u0980-\u09FF\s-]+?)\s*(?:৳\s*)?([০-৯0-9]+(?:\.[০-৯0-9]+)?)\s*(?:টাকার|টাকায়|টাকায়|টাকা|takar|takay|takai|taka|tk|৳)?$/i
  );
  if (p3 && p3[1].trim().length >= 2) {
    const rawTitle = p3[1].trim();
    const amount = parseFloat(bnToEnDigits(p3[2]));
    if (!isNaN(amount) && amount > 0 && amount <= 10000000) {
      return {
        isQuery: false,
        title: cleanTitleText(rawTitle),
        amount,
        paymentMethod: detectPaymentMethod(clean),
        expenseDate: dateInfo?.dayDate?.date,
        dateLabelBn: dateInfo?.dayDate?.dateLabelBn
      };
    }
  }

  return null;
};

/**
 * Record a new Expense (normalizes Banglish titles into clean Bengali while keeping raw Banglish in notes for search)
 */
export const recordExpense = async (
  userId: string | mongoose.Types.ObjectId,
  title: string,
  amount: number,
  paymentMethod: string = 'cash',
  date: Date = new Date(),
  notes?: string,
  explicitCategory?: string
) => {
  const normalizedTitle = toBanglaExpenseTitle(title) || title;
  const cat = explicitCategory
    ? getExpenseCategoryById(explicitCategory, `${title} ${normalizedTitle}`)
    : detectExpenseCategory(`${title} ${normalizedTitle}`);
  const finalNotes = notes || (normalizedTitle !== title ? title : undefined);
  const expense = await Expense.create({
    userId,
    entryType: 'expense',
    title: normalizedTitle,
    amount,
    category: cat.id,
    categoryBn: cat.nameBn,
    paymentMethod,
    date,
    notes: finalNotes
  });
  return expense;
};

/**
 * Record a new Income entry (stored in Expense collection with entryType: 'income')
 */
export const recordIncome = async (
  userId: string | mongoose.Types.ObjectId,
  title: string,
  amount: number,
  paymentMethod: string = 'cash',
  date: Date = new Date(),
  notes?: string,
  explicitCategory?: string
) => {
  const cleanTitle = (title || '').trim() || 'আয়';
  const cat = explicitCategory
    ? getIncomeCategoryById(explicitCategory, cleanTitle)
    : detectIncomeCategory(cleanTitle);

  return await Expense.create({
    userId,
    entryType: 'income',
    title: cleanTitle,
    amount,
    category: cat.id,
    categoryBn: cat.nameBn,
    paymentMethod,
    date,
    notes: notes?.trim() || undefined
  });
};

/**
 * Get Income Summary (Today, Last 7 Days / Weekly, This Month, Category Breakdown & Net Balance)
 */
export const getIncomeSummary = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  monthExpenseTotalOverride?: number
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfToday = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfToday = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  const [yearStr, monthStr, dayStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);
  const weekStartDate = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr) - 6));
  const weekStartStr = weekStartDate.toISOString().slice(0, 10);
  const startOfWeek = new Date(`${weekStartStr}T00:00:00.000+06:00`);

  const [todayIncomes, weekIncomes, monthIncomes] = await Promise.all([
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfToday, $lte: endOfToday } }).sort({ date: -1 }),
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfWeek, $lte: endOfToday } }).sort({ date: -1 }),
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfMonth, $lte: endOfToday } }).sort({ date: -1 })
  ]);

  const todayTotal = todayIncomes.reduce((sum, item) => sum + item.amount, 0);
  const weekTotal = weekIncomes.reduce((sum, item) => sum + item.amount, 0);
  const monthTotal = monthIncomes.reduce((sum, item) => sum + item.amount, 0);

  let monthExpenseTotal = monthExpenseTotalOverride;
  if (monthExpenseTotal === undefined) {
    const monthExp = await Expense.find({
      userId,
      ...EXPENSE_ONLY_FILTER,
      date: { $gte: startOfMonth, $lte: endOfToday }
    }).select('amount').lean();
    monthExpenseTotal = monthExp.reduce((sum, item) => sum + item.amount, 0);
  }

  const categoryMap = new Map<string, { nameBn: string; icon: string; amount: number; count: number }>();
  for (const inc of monthIncomes) {
    const cat = getIncomeCategoryById(inc.category, inc.title);
    const existing = categoryMap.get(inc.category) || {
      nameBn: inc.categoryBn || cat.nameBn,
      icon: cat.icon,
      amount: 0,
      count: 0
    };
    existing.amount += inc.amount;
    existing.count += 1;
    categoryMap.set(inc.category, existing);
  }

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([catId, data]) => ({
    id: catId,
    nameBn: data.nameBn,
    icon: data.icon,
    amount: data.amount,
    count: data.count,
    percentage: monthTotal > 0 ? Math.round((data.amount / monthTotal) * 100) : 0
  })).sort((a, b) => b.amount - a.amount);

  return {
    todayTotal,
    todayCount: todayIncomes.length,
    weekTotal,
    weekCount: weekIncomes.length,
    monthTotal,
    monthCount: monthIncomes.length,
    netMonthBalance: monthTotal - monthExpenseTotal,
    categoryBreakdown
  };
};

export const getIncomeSummaryForDate = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  dateLabelBn: string = 'আজকের'
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);
  const [yearStr, monthStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate();
  const endOfMonth = new Date(`${yearStr}-${monthStr}-${pad(lastDay)}T23:59:59.999+06:00`);

  const [dateIncomes, monthIncomes] = await Promise.all([
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfDay, $lte: endOfDay } }).sort({ date: -1 }),
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfMonth, $lte: endOfMonth } }).select('amount').lean()
  ]);

  return {
    dateIncomes,
    dateTotal: dateIncomes.reduce((s, i) => s + i.amount, 0),
    dateCount: dateIncomes.length,
    monthTotal: monthIncomes.reduce((s, i) => s + i.amount, 0),
    dateLabelBn
  };
};

export const getIncomeSummaryForRange = async (
  userId: string | mongoose.Types.ObjectId,
  startDate: Date,
  endDate: Date,
  labelBn: string = 'এই সপ্তাহের (৭ দিন)'
) => {
  const rangeIncomes = await Expense.find({
    userId,
    ...INCOME_ONLY_FILTER,
    date: { $gte: startDate, $lte: endDate }
  }).sort({ date: -1 });

  const dhakaDateStr = endDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [yearStr, monthStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);
  const pad = (n: number) => n.toString().padStart(2, '0');
  const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate();
  const endOfMonth = new Date(`${yearStr}-${monthStr}-${pad(lastDay)}T23:59:59.999+06:00`);

  const monthIncomes = await Expense.find({
    userId,
    ...INCOME_ONLY_FILTER,
    date: { $gte: startOfMonth, $lte: endOfMonth }
  }).select('amount').lean();

  return {
    rangeIncomes,
    rangeTotal: rangeIncomes.reduce((s, i) => s + i.amount, 0),
    rangeCount: rangeIncomes.length,
    monthTotal: monthIncomes.reduce((s, i) => s + i.amount, 0),
    labelBn
  };
};

export const getIncomeSummaryForMonth = async (
  userId: string | mongoose.Types.ObjectId,
  year: number,
  month: number,
  monthLabelBn: string = 'চলতি মাসের'
) => {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const startOfMonth = new Date(`${year}-${pad(month)}-01T00:00:00.000+06:00`);
  const lastDay = new Date(year, month, 0).getDate();
  const endOfMonth = new Date(`${year}-${pad(month)}-${pad(lastDay)}T23:59:59.999+06:00`);

  const [monthIncomes, monthExpenses] = await Promise.all([
    Expense.find({ userId, ...INCOME_ONLY_FILTER, date: { $gte: startOfMonth, $lte: endOfMonth } }).sort({ date: -1 }),
    Expense.find({ userId, ...EXPENSE_ONLY_FILTER, date: { $gte: startOfMonth, $lte: endOfMonth } }).select('amount').lean()
  ]);

  const monthTotal = monthIncomes.reduce((s, i) => s + i.amount, 0);
  const monthExpenseTotal = monthExpenses.reduce((s, i) => s + i.amount, 0);

  const categoryMap = new Map<string, { nameBn: string; icon: string; amount: number; count: number }>();
  for (const inc of monthIncomes) {
    const cat = getIncomeCategoryById(inc.category, inc.title);
    const existing = categoryMap.get(inc.category) || {
      nameBn: inc.categoryBn || cat.nameBn,
      icon: cat.icon,
      amount: 0,
      count: 0
    };
    existing.amount += inc.amount;
    existing.count += 1;
    categoryMap.set(inc.category, existing);
  }

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([catId, data]) => ({
    id: catId,
    nameBn: data.nameBn,
    icon: data.icon,
    amount: data.amount,
    count: data.count,
    percentage: monthTotal > 0 ? Math.round((data.amount / monthTotal) * 100) : 0
  })).sort((a, b) => b.amount - a.amount);

  return {
    monthIncomes,
    monthTotal,
    monthCount: monthIncomes.length,
    monthExpenseTotal,
    netBalance: monthTotal - monthExpenseTotal,
    categoryBreakdown,
    monthLabelBn
  };
};

export const buildIncomeLoggedMessage = (
  title: string,
  amount: number,
  category: { nameBn: string; icon: string },
  dayTotal: number,
  monthTotal: number,
  dateLabelBn: string = 'আজকের'
): string => {
  const isBackdated = dateLabelBn && !dateLabelBn.includes('আজ');
  return `✅ *আয় (Income) যুক্ত হয়েছে!*\n` +
         `${category.icon} *খাত:* ${title} (${category.nameBn})\n` +
         `💰 *পরিমাণ:* +${formatTaka(amount)}\n` +
         (isBackdated ? `📅 *তারিখ:* ${dateLabelBn}\n` : '') +
         `\n📈 *${dateLabelBn || 'আজকের'} মোট আয়:* ${formatTaka(dayTotal)}\n` +
         `📅 *চলতি মাসের মোট আয়:* ${formatTaka(monthTotal)}\n\n` +
         `💡 আয়ের হিসাব দেখতে লিখুন: "এই মাসের আয় কত"`;
};

export const buildDailyIncomeQueryMessage = (
  incomes: IExpense[],
  total: number,
  monthTotal: number,
  dateLabelBn: string = 'আজকের'
): string => {
  const label = dateLabelBn.includes('আজ') ? 'আজকের' : dateLabelBn;
  if (incomes.length === 0) {
    return `📈 *${label} আয়ের হিসাব খাতা*\n\n` +
           `${label} কোনো আয় রেকর্ড করা নেই।\n` +
           `📅 *চলতি মাসের মোট আয়:* ${formatTaka(monthTotal)}\n\n` +
           `💡 আয় যোগ করতে লিখুন, যেমন: "বেতন পেলাম ৩০ হাজার"`;
  }

  const itemsList = incomes
    .map((inc, idx) => {
      const cat = getIncomeCategoryById(inc.category, inc.title);
      return `${enToBnDigits(idx + 1)}. ${cat.icon} ${inc.title}: *+${formatTaka(inc.amount)}*`;
    })
    .join('\n');

  return `📈 *${label} আয়ের হিসাব খাতা*\n\n` +
         `${itemsList}\n\n` +
         `──────────────\n` +
         `💵 *${label} মোট আয়:* ${formatTaka(total)} (${enToBnDigits(incomes.length)}টি এন্ট্রি)\n` +
         `📅 *চলতি মাসের মোট আয়:* ${formatTaka(monthTotal)}\n\n` +
         `🌐 বিস্তারিত খাতা: https://smritilife.com/app/income`;
};

export const buildRangeIncomeQueryMessage = (
  incomes: IExpense[],
  total: number,
  monthTotal: number,
  labelBn: string = 'এই সপ্তাহের (৭ দিন)'
): string => {
  if (incomes.length === 0) {
    return `📈 *${labelBn} আয়ের হিসাব খাতা*\n\n` +
           `${labelBn} কোনো আয় রেকর্ড করা নেই।\n` +
           `📅 *চলতি মাসের মোট আয়:* ${formatTaka(monthTotal)}\n\n` +
           `💡 আয় যোগ করতে লিখুন, যেমন: "ফ্রিল্যান্সিং থেকে ৫০০০ টাকা আয় হয়েছে"`;
  }

  const itemsList = incomes
    .map((inc, idx) => {
      const cat = getIncomeCategoryById(inc.category, inc.title);
      const dStr = new Date(inc.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const [, mNum, dNum] = dStr.split('-').map(Number);
      const shortDate = `${enToBnDigits(dNum)} ${BENGALI_MONTHS[mNum] || ''}`.trim();
      return `${enToBnDigits(idx + 1)}. ${cat.icon} ${inc.title}: *+${formatTaka(inc.amount)}* _(${shortDate})_`;
    })
    .join('\n');

  return `📈 *${labelBn} আয়ের হিসাব খাতা*\n\n` +
         `${itemsList}\n\n` +
         `──────────────\n` +
         `💵 *${labelBn} মোট আয়:* ${formatTaka(total)} (${enToBnDigits(incomes.length)}টি এন্ট্রি)\n` +
         `📅 *চলতি মাসের মোট আয়:* ${formatTaka(monthTotal)}\n\n` +
         `🌐 বিস্তারিত খাতা: https://smritilife.com/app/income`;
};

export const buildMonthlyIncomeQueryMessage = (
  monthTotal: number,
  monthCount: number,
  monthExpenseTotal: number,
  categoryBreakdown: Array<{ nameBn: string; icon: string; amount: number; percentage: number }>,
  monthLabelBn: string = 'চলতি মাসের',
  monthIncomes?: IExpense[]
): string => {
  if (monthCount === 0) {
    return `📈 *${monthLabelBn} আয়ের হিসাব খাতা*\n\n` +
           `${monthLabelBn} এখনও কোনো আয় এন্ট্রি নেই।\n` +
           `💸 *${monthLabelBn} মোট খরচ:* ${formatTaka(monthExpenseTotal)}\n\n` +
           `💡 আয় যোগ করতে লিখুন, যেমন: "বেতন পেলাম ৩০ হাজার"`;
  }

  let itemsSection = '';
  if (monthIncomes && monthIncomes.length > 0) {
    const shown = monthIncomes.slice(0, 25);
    const itemsList = shown
      .map((inc, idx) => {
        const cat = getIncomeCategoryById(inc.category, inc.title);
        const dStr = new Date(inc.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        const [, mNum, dNum] = dStr.split('-').map(Number);
        const shortDate = `${enToBnDigits(dNum)} ${BENGALI_MONTHS[mNum] || ''}`.trim();
        return `${enToBnDigits(idx + 1)}. ${cat.icon} ${inc.title}: *+${formatTaka(inc.amount)}* _(${shortDate})_`;
      })
      .join('\n');
    const moreText = monthIncomes.length > 25
      ? `\n_...এবং আরও ${enToBnDigits(monthIncomes.length - 25)}টি এন্ট্রি_`
      : '';
    itemsSection = `📋 *আয়ের তালিকা:*\n${itemsList}${moreText}\n\n`;
  }

  const breakdownList = categoryBreakdown
    .map(c => `• ${c.icon} ${c.nameBn}: *${formatTaka(c.amount)}* (${enToBnDigits(c.percentage)}%)`)
    .join('\n');

  const netBalance = monthTotal - monthExpenseTotal;
  const netLine = netBalance >= 0
    ? `✨ *নিট ব্যালেন্স (আয় − খরচ):* +${formatTaka(netBalance)}`
    : `⚠️ *নিট ঘাটতি (আয় − খরচ):* -${formatTaka(Math.abs(netBalance))}`;

  return `📈 *${monthLabelBn} আয়ের হিসাব খাতা*\n\n` +
         itemsSection +
         `📊 *খাতভিত্তিক আয়:*\n` +
         `${breakdownList}\n\n` +
         `──────────────\n` +
         `💰 *মোট আয়:* ${formatTaka(monthTotal)} (${enToBnDigits(monthCount)}টি এন্ট্রি)\n` +
         `💸 *মোট খরচ:* ${formatTaka(monthExpenseTotal)}\n` +
         `${netLine}\n\n` +
         `🌐 সম্পূর্ণ গ্রাফ ও খাতা দেখতে: https://smritilife.com/app/income`;
};

export interface ParsedIncome {
  isQuery: boolean;
  queryType?: 'daily' | 'weekly' | 'monthly';
  targetDate?: Date;
  dateLabelBn?: string;
  title?: string;
  amount?: number;
  paymentMethod?: string;
  incomeDate?: Date;
}

/**
 * Deterministic parser for income logging & daily/weekly/monthly income queries.
 */
export const parseIncomeInput = (text: string, referenceDate: Date = new Date()): ParsedIncome | null => {
  if (!text) return null;
  const clean = text.trim();

  if (!isIncomeLikeText(clean)) return null;

  const dateInfo = parseExpenseDate(clean, referenceDate);
  const textWithoutDate = (dateInfo?.cleanedText !== undefined ? dateInfo.cleanedText : clean).trim();

  // Convert shorthand like 30k / 30 হাজার into numbers before matching
  const normalizedForNum = bnToEnDigits(textWithoutDate).replace(
    /(\d+(?:\.\d+)?)\s*(?:k\b|হাজার|hajar|hazar\b)/gi,
    (_, numStr) => String(Math.round(parseFloat(numStr) * 1000))
  );

  const amountMatches = normalizedForNum.match(/\d+(?:\.\d+)?/g);
  const amount = amountMatches && amountMatches.length > 0
    ? parseFloat(amountMatches[amountMatches.length - 1])
    : NaN;

  const isQuery = !amount || isNaN(amount) || amount <= 0 || /(?:কত|koto|মোট|mot|total|দেখা|দেখাও|dekha|dekhao|দাও|দেও|daw|dao|রিপোর্ট|report|হিসাব|hisab|hishab|list|লিস্ট|\?)/i.test(clean);

  if (isQuery && (isNaN(amount) || amount <= 0)) {
    if (/(?:সপ্তাহ|সপ্তাহের|গত\s*৭\s*দিন|৭\s*দিন|week|weekly|soptah|soptahe|7\s*days)/i.test(clean)) {
      return { isQuery: true, queryType: 'weekly' };
    }
    if (/(?:আজ|আজকে|আজকের|গতকাল|গতকালের|aj|ajke|ajker|today|yesterday|gotokal|daily)/i.test(clean) || dateInfo?.dayDate) {
      return {
        isQuery: true,
        queryType: 'daily',
        targetDate: dateInfo?.dayDate?.date || referenceDate,
        dateLabelBn: dateInfo?.dayDate?.dateLabelBn || 'আজকের'
      };
    }
    return { isQuery: true, queryType: 'monthly' };
  }

  if (!isNaN(amount) && amount > 0) {
    const paymentMethod = detectPaymentMethod(clean);
    let title = normalizedForNum
      .replace(new RegExp(String(Math.round(amount)), 'g'), '')
      .replace(/(?:টাকা|taka|tk|৳|পেলাম|পাইছি|পেয়েছি|হয়েছে|হইছে|হলো|যোগ|করো|koro|add|pelam|paichi|peyechi|hoyeche|hoise|holo|bkash|বিকাশে?|nagad|নগদে?|card|কার্ডে?|bank|ব্যাংকে?|cash|নগদ|থেকে|theke|এসেছে|aslo|asheche|আসছে)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!title || /^(?:income|incom|আয়|আয়|ইনকাম)$/i.test(title)) {
      if (/বেতন|salary|beton/i.test(clean)) title = 'বেতন';
      else if (/ফ্রিল্যান্স|freelance/i.test(clean)) title = 'ফ্রিল্যান্সিং আয়';
      else if (/বোনাস|bonus/i.test(clean)) title = 'বোনাস';
      else if (/ব্যবসা|বিক্রি|business|sale/i.test(clean)) title = 'ব্যবসা ও বিক্রি';
      else title = 'আয়';
    }

    return {
      isQuery: false,
      title,
      amount,
      paymentMethod,
      incomeDate: dateInfo?.dayDate?.date || referenceDate,
      dateLabelBn: dateInfo?.dayDate?.dateLabelBn || 'আজকের'
    };
  }

  return null;
};

/**
 * Get Expense Summary for a User (Today & This Month)
 */
/**
 * Get Expense Summary for a specific Date (with Asia/Dhaka day boundaries)
 */
export const getExpenseSummaryForDate = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  dateLabelBn: string = 'আজকের'
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  // Target date expenses
  const dateExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfDay, $lte: endOfDay }
  }).sort({ date: -1 });

  const dateTotal = dateExpenses.reduce((sum, item) => sum + item.amount, 0);

  // Month total for context (month of targetDate)
  const [yearStr, monthStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);
  const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate();
  const pad = (n: number) => n.toString().padStart(2, '0');
  const endOfMonth = new Date(`${yearStr}-${monthStr}-${pad(lastDay)}T23:59:59.999+06:00`);

  const monthExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfMonth, $lte: endOfMonth }
  });
  const monthTotal = monthExpenses.reduce((sum, item) => sum + item.amount, 0);

  return {
    dateExpenses,
    dateTotal,
    dateCount: dateExpenses.length,
    monthTotal,
    dateLabelBn,
    dateStr: dhakaDateStr
  };
};

/**
 * Get Expense Summary for a specific Month
 */
export const getExpenseSummaryForMonth = async (
  userId: string | mongoose.Types.ObjectId,
  year: number,
  month: number,
  monthLabelBn: string = 'চলতি মাসের'
) => {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const startOfMonth = new Date(`${year}-${pad(month)}-01T00:00:00.000+06:00`);
  const lastDay = new Date(year, month, 0).getDate();
  const endOfMonth = new Date(`${year}-${pad(month)}-${pad(lastDay)}T23:59:59.999+06:00`);

  const monthExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfMonth, $lte: endOfMonth }
  }).sort({ date: -1 });

  const monthTotal = monthExpenses.reduce((sum, item) => sum + item.amount, 0);

  // Category-wise distribution
  const categoryMap = new Map<string, { nameBn: string; icon: string; amount: number; count: number }>();
  for (const exp of monthExpenses) {
    const displayTitle = toBanglaExpenseTitle(exp.title) || exp.title;
    const cat = detectExpenseCategory(`${exp.title} ${displayTitle}`);
    const existing = categoryMap.get(exp.category) || {
      nameBn: exp.categoryBn || cat.nameBn,
      icon: cat.icon,
      amount: 0,
      count: 0
    };
    existing.amount += exp.amount;
    existing.count += 1;
    categoryMap.set(exp.category, existing);
  }

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([catId, data]) => ({
    id: catId,
    nameBn: data.nameBn,
    icon: data.icon,
    amount: data.amount,
    count: data.count,
    percentage: monthTotal > 0 ? Math.round((data.amount / monthTotal) * 100) : 0
  })).sort((a, b) => b.amount - a.amount);

  return {
    monthExpenses,
    monthTotal,
    monthCount: monthExpenses.length,
    categoryBreakdown,
    monthLabelBn
  };
};

/**
 * Get Expense Summary for a User (Today & This Month - Web API compatibility)
 */
export const getExpenseSummary = async (userId: string | mongoose.Types.ObjectId, targetDate: Date = new Date()) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }); // "YYYY-MM-DD"
  const startOfToday = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfToday = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  // Start of current month in Dhaka
  const [yearStr, monthStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);

  // Today's expenses
  const todayExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfToday, $lte: endOfToday }
  }).sort({ date: -1 });

  const todayTotal = todayExpenses.reduce((sum, item) => sum + item.amount, 0);

  // This month's expenses
  const monthExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfMonth, $lte: endOfToday }
  }).sort({ date: -1 });

  const monthTotal = monthExpenses.reduce((sum, item) => sum + item.amount, 0);

  // Category-wise distribution this month
  const categoryMap = new Map<string, { nameBn: string; icon: string; amount: number; count: number }>();
  for (const exp of monthExpenses) {
    const displayTitle = toBanglaExpenseTitle(exp.title) || exp.title;
    const cat = detectExpenseCategory(`${exp.title} ${displayTitle}`);
    const existing = categoryMap.get(exp.category) || {
      nameBn: exp.categoryBn || cat.nameBn,
      icon: cat.icon,
      amount: 0,
      count: 0
    };
    existing.amount += exp.amount;
    existing.count += 1;
    categoryMap.set(exp.category, existing);
  }

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([catId, data]) => ({
    id: catId,
    nameBn: data.nameBn,
    icon: data.icon,
    amount: data.amount,
    count: data.count,
    percentage: monthTotal > 0 ? Math.round((data.amount / monthTotal) * 100) : 0
  })).sort((a, b) => b.amount - a.amount);

  const budget = await getUserBudgetStatus(userId, monthTotal, targetDate);

  // Include income stats (daily / weekly / monthly) without mixing into expense totals or budget
  const income = await getIncomeSummary(userId, targetDate, monthTotal);

  return {
    todayExpenses,
    todayTotal,
    todayCount: todayExpenses.length,
    monthExpenses,
    monthTotal,
    monthCount: monthExpenses.length,
    categoryBreakdown,
    budget,
    income,
    dateStr: dhakaDateStr
  };
};

/**
 * Format Response Message for WhatsApp Logging
 */
export const buildExpenseLoggedMessage = (
  title: string,
  amount: number,
  category: { nameBn: string; icon: string },
  dayTotal: number,
  monthTotal: number,
  dateLabelBn?: string,
  budget?: ExpenseBudgetStatus | null
): string => {
  const isBackdated = dateLabelBn && !dateLabelBn.includes('আজ');
  const displayTitle = toBanglaExpenseTitle(title) || title;
  const budgetBlock = formatBudgetAlertBlock(budget);
  return `✅ *খরচ যুক্ত হয়েছে!*\n` +
         `${category.icon} *খাত:* ${displayTitle} (${category.nameBn})\n` +
         `💰 *পরিমাণ:* ${formatTaka(amount)}\n` +
         (isBackdated ? `📅 *তারিখ:* ${dateLabelBn}\n` : '') +
         `\n📊 *${dateLabelBn || 'আজকের'} মোট খরচ:* ${formatTaka(dayTotal)}\n` +
         `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}` +
         `${budgetBlock}\n\n` +
         `💡 হিসাব দেখতে লিখুন: "${isBackdated ? 'গতকালের' : 'আজকের'} খরচ কত"`;
};

/**
 * Format Response Message for Daily Query (Today, Yesterday, Specific Date)
 */
export const buildDailyExpenseQueryMessage = (
  expenses: IExpense[],
  total: number,
  monthTotal: number,
  dateLabelBn: string = 'আজকের',
  budget?: ExpenseBudgetStatus | null
): string => {
  const label = dateLabelBn.includes('আজ') ? 'আজকের' : dateLabelBn;
  const budgetBlock = formatBudgetAlertBlock(budget);

  if (expenses.length === 0) {
    return `📝 *${label} খরচের হিসাব খাতা*\n\n` +
           `${label} কোনো খরচ রেকর্ড করা নেই।\n` +
           `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}` +
           `${budgetBlock}\n\n` +
           `💡 খরচ যোগ করতে লিখুন, যেমন: "${label.includes('গত') ? 'গতকাল' : 'আজ'} বাজার ৫০০ টাকা"`;
  }

  const itemsList = expenses
    .map((e, idx) => {
      const displayTitle = toBanglaExpenseTitle(e.title) || e.title;
      const cat = detectExpenseCategory(`${e.title} ${displayTitle}`);
      return `${enToBnDigits(idx + 1)}. ${cat.icon} ${displayTitle}: *${formatTaka(e.amount)}*`;
    })
    .join('\n');

  return `📊 *${label} খরচের হিসাব খাতা*\n\n` +
         `${itemsList}\n\n` +
         `──────────────\n` +
         `💵 *${label} মোট:* ${formatTaka(total)} (${enToBnDigits(expenses.length)}টি এন্ট্রি)\n` +
         `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}` +
         `${budgetBlock}\n\n` +
         `🌐 বিস্তারিত খাতা: https://smritilife.com/app/expenses`;
};

/**
 * Get Expense Summary for a Multi-Day Range (e.g. Last N Days)
 */
export const getExpenseSummaryForRange = async (
  userId: string | mongoose.Types.ObjectId,
  startDate: Date,
  endDate: Date,
  labelBn: string = 'গত কয়েক দিনের'
) => {
  const rangeExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startDate, $lte: endDate }
  }).sort({ date: -1 });

  const rangeTotal = rangeExpenses.reduce((sum, item) => sum + item.amount, 0);

  const dhakaDateStr = endDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const [yearStr, monthStr] = dhakaDateStr.split('-');
  const startOfMonth = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+06:00`);
  const lastDay = new Date(Number(yearStr), Number(monthStr), 0).getDate();
  const pad = (n: number) => n.toString().padStart(2, '0');
  const endOfMonth = new Date(`${yearStr}-${monthStr}-${pad(lastDay)}T23:59:59.999+06:00`);

  const monthExpenses = await Expense.find({
    userId,
    ...EXPENSE_ONLY_FILTER,
    date: { $gte: startOfMonth, $lte: endOfMonth }
  });
  const monthTotal = monthExpenses.reduce((sum, item) => sum + item.amount, 0);

  return {
    rangeExpenses,
    rangeTotal,
    rangeCount: rangeExpenses.length,
    monthTotal,
    labelBn
  };
};

/**
 * Format Response Message for Multi-Day Range Query (e.g. Last 2 Days)
 */
export const buildRangeExpenseQueryMessage = (
  expenses: IExpense[],
  total: number,
  monthTotal: number,
  labelBn: string = 'গত কয়েক দিনের',
  budget?: ExpenseBudgetStatus | null
): string => {
  const budgetBlock = formatBudgetAlertBlock(budget);

  if (expenses.length === 0) {
    return `📝 *${labelBn} খরচের হিসাব খাতা*\n\n` +
           `${labelBn} আপনার কোনো খরচ রেকর্ড করা নেই।\n` +
           `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}` +
           `${budgetBlock}\n\n` +
           `💡 খরচ যোগ করতে লিখুন, যেমন: "আজ বাজার ৫০০ টাকা"`;
  }

  const itemsList = expenses
    .map((e, idx) => {
      const displayTitle = toBanglaExpenseTitle(e.title) || e.title;
      const cat = detectExpenseCategory(`${e.title} ${displayTitle}`);
      const dStr = new Date(e.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const [, mNum, dNum] = dStr.split('-').map(Number);
      const shortDate = `${enToBnDigits(dNum)} ${BENGALI_MONTHS[mNum] || ''}`.trim();
      return `${enToBnDigits(idx + 1)}. ${cat.icon} ${displayTitle}: *${formatTaka(e.amount)}* _(${shortDate})_`;
    })
    .join('\n');

  return `📊 *${labelBn} খরচের হিসাব খাতা*\n\n` +
         `${itemsList}\n\n` +
         `──────────────\n` +
         `💵 *${labelBn} মোট:* ${formatTaka(total)} (${enToBnDigits(expenses.length)}টি এন্ট্রি)\n` +
         `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}` +
         `${budgetBlock}\n\n` +
         `🌐 বিস্তারিত খাতা: https://smritilife.com/app/expenses`;
};

/**
 * Format Response Message for Monthly Query (This Month, Last Month, Specific Month)
 */
export const buildMonthlyExpenseQueryMessage = (
  monthTotal: number,
  monthCount: number,
  categoryBreakdown: Array<{ nameBn: string; icon: string; amount: number; percentage: number }>,
  monthLabelBn: string = 'চলতি মাসের',
  monthExpenses?: IExpense[],
  budget?: ExpenseBudgetStatus | null
): string => {
  if (monthCount === 0) {
    const emptyBudgetBlock = budget && budget.status !== 'unset'
      ? `\n🎯 *মাসিক বাজেট:* ${formatTaka(budget.monthlyBudget)} | *বাকি:* ${formatTaka(budget.remaining)}\n`
      : '';
    return `📅 *${monthLabelBn} খরচের হিসাব খাতা*\n\n${monthLabelBn} এখনও কোনো খরচ এন্ট্রি নেই।${emptyBudgetBlock}\n\n💡 খরচ যোগ করতে লিখুন: যেমন "লাঞ্চ ১২০ টাকা"`;
  }

  let itemsSection = '';
  if (monthExpenses && monthExpenses.length > 0) {
    const maxDisplay = 25;
    const shown = monthExpenses.slice(0, maxDisplay);
    const itemsList = shown
      .map((e, idx) => {
        const displayTitle = toBanglaExpenseTitle(e.title) || e.title;
        const cat = detectExpenseCategory(`${e.title} ${displayTitle}`);
        const dStr = new Date(e.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        const [, mNum, dNum] = dStr.split('-').map(Number);
        const shortDate = `${enToBnDigits(dNum)} ${BENGALI_MONTHS[mNum] || ''}`.trim();
        return `${enToBnDigits(idx + 1)}. ${cat.icon} ${displayTitle}: *${formatTaka(e.amount)}* _(${shortDate})_`;
      })
      .join('\n');
    const moreText = monthExpenses.length > maxDisplay
      ? `\n_...এবং আরও ${enToBnDigits(monthExpenses.length - maxDisplay)}টি এন্ট্রি_`
      : '';
    itemsSection = `📋 *খরচের তালিকা:*\n${itemsList}${moreText}\n\n`;
  }

  const breakdownList = categoryBreakdown
    .map(c => `• ${c.icon} ${c.nameBn}: *${formatTaka(c.amount)}* (${enToBnDigits(c.percentage)}%)`)
    .join('\n');

  const budgetBlock = formatBudgetAlertBlock(budget);

  return `📅 *${monthLabelBn} খরচের হিসাব খাতা*\n\n` +
         itemsSection +
         `📊 *খাতভিত্তিক বিভাজন:*\n` +
         `${breakdownList}\n\n` +
         `──────────────\n` +
         `💰 *মোট খরচ:* ${formatTaka(monthTotal)} (${enToBnDigits(monthCount)}টি এন্ট্রি)` +
         `${budgetBlock}\n\n` +
         `🌐 সম্পূর্ণ গ্রাফ ও খাতা দেখতে: https://smritilife.com/app/expenses`;
};

/**
 * Format Response Message for a Specific Item / Category Query (e.g. Rickshaw Fare, Bazaar, Medicine, Daily, Monthly, Weekly)
 */
export const buildFilteredExpenseQueryMessage = (
  allExpenses: IExpense[],
  filteredExpenses: IExpense[],
  filteredTotal: number,
  overallTotal: number,
  filterLabelBn: string,
  periodLabelBn: string = 'আজকের',
  filterIcon: string = '💰'
): string => {
  const normPeriod = periodLabelBn.includes('আজ') ? 'আজকের' : periodLabelBn;

  if (filteredExpenses.length === 0) {
    const hasAnyInPeriod = allExpenses.length > 0;
    return `${filterIcon} *${normPeriod} ${filterLabelBn}র হিসাব*\n\n` +
           `${normPeriod} আপনার "${filterLabelBn}" বাবদ কোনো খরচ রেকর্ড করা নেই।\n` +
           (hasAnyInPeriod ? `\n📊 *${normPeriod} সর্বমোট খরচ ছিল:* ${formatTaka(overallTotal)}\n` : '') +
           `\n💡 খরচ যোগ করতে লিখুন, যেমন: "${filterLabelBn} ৬০ টাকা"`;
  }

  const itemsList = filteredExpenses
    .map((e, idx) => {
      const displayTitle = toBanglaExpenseTitle(e.title) || e.title;
      const dStr = new Date(e.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const [, mNum, dNum] = dStr.split('-').map(Number);
      const shortDate = `${enToBnDigits(dNum)} ${BENGALI_MONTHS[mNum] || ''}`.trim();
      const isSingleDay = normPeriod.includes('আজ') || normPeriod.includes('গতকাল');
      const dateSuffix = isSingleDay ? '' : ` _(${shortDate})_`;
      return `${enToBnDigits(idx + 1)}. ${displayTitle}: *${formatTaka(e.amount)}*${dateSuffix}`;
    })
    .join('\n');

  const unitName = (filterLabelBn.includes('ভাড়া') || filterLabelBn.includes('রিকশা') || filterLabelBn.includes('বাস')) ? 'টি ট্রিপ' : 'টি এন্ট্রি';

  return `${filterIcon} *${normPeriod} ${filterLabelBn}র হিসাব*\n\n` +
         `${itemsList}\n\n` +
         `──────────────\n` +
         `💰 *${normPeriod} ${filterLabelBn} মোট:* ${formatTaka(filteredTotal)} (${enToBnDigits(filteredExpenses.length)}${unitName})\n` +
         (overallTotal > filteredTotal ? `📊 *${normPeriod} সর্বমোট খরচ:* ${formatTaka(overallTotal)}\n\n` : '\n') +
         `🌐 বিস্তারিত খাতা: https://smritilife.com/app/expenses`;
};

/**
 * Delete Expense by Index (1-based index matching daily query list order)
 */
export const deleteExpenseByIndex = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  index: number
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  const dateExpenses = await Expense.find({
    userId,
    date: { $gte: startOfDay, $lte: endOfDay }
  }).sort({ date: -1 });

  if (dateExpenses.length === 0) {
    return null;
  }

  let targetExpense = null;
  if (index === -1) {
    targetExpense = dateExpenses[dateExpenses.length - 1];
  } else if (index >= 1 && index <= dateExpenses.length) {
    targetExpense = dateExpenses[index - 1];
  }

  if (!targetExpense) {
    return null;
  }

  await Expense.findByIdAndDelete(targetExpense._id);
  const updatedSummary = await getExpenseSummaryForDate(userId, targetDate);

  return {
    deletedExpense: targetExpense,
    dateTotal: updatedSummary.dateTotal,
    monthTotal: updatedSummary.monthTotal,
    remainingCount: updatedSummary.dateCount,
    remainingExpenses: updatedSummary.dateExpenses
  };
};

/**
 * Delete Expense by Title / Keyword
 */
export const deleteExpenseByTitle = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  titleQuery: string
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  const escapedRaw = titleQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const banglaQuery = toBanglaExpenseTitle(titleQuery);
  const escapedBangla = banglaQuery ? banglaQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : escapedRaw;

  const orConditions: any[] = [
    { title: { $regex: new RegExp(escapedRaw, 'i') } },
    { notes: { $regex: new RegExp(escapedRaw, 'i') } }
  ];
  if (escapedBangla && escapedBangla !== escapedRaw) {
    orConditions.push({ title: { $regex: new RegExp(escapedBangla, 'i') } });
    orConditions.push({ categoryBn: { $regex: new RegExp(escapedBangla, 'i') } });
  }

  // First search in target date
  let targetExpense = await Expense.findOne({
    userId,
    date: { $gte: startOfDay, $lte: endOfDay },
    $or: orConditions
  }).sort({ date: -1 });

  // If not found in target date, search recent expenses across any date
  if (!targetExpense) {
    targetExpense = await Expense.findOne({
      userId,
      $or: orConditions
    }).sort({ date: -1 });
  }

  if (!targetExpense) {
    return null;
  }

  await Expense.findByIdAndDelete(targetExpense._id);
  const updatedSummary = await getExpenseSummaryForDate(userId, targetExpense.date);

  return {
    deletedExpense: targetExpense,
    dateTotal: updatedSummary.dateTotal,
    monthTotal: updatedSummary.monthTotal,
    remainingCount: updatedSummary.dateCount,
    remainingExpenses: updatedSummary.dateExpenses
  };
};

/**
 * Delete Last Logged Expense for User
 */
export const deleteLastExpense = async (userId: string | mongoose.Types.ObjectId) => {
  const last = await Expense.findOne({ userId }).sort({ createdAt: -1 });
  if (!last) return null;

  await Expense.findByIdAndDelete(last._id);
  const updatedSummary = await getExpenseSummaryForDate(userId, last.date);

  return {
    deletedExpense: last,
    dateTotal: updatedSummary.dateTotal,
    monthTotal: updatedSummary.monthTotal,
    remainingCount: updatedSummary.dateCount,
    remainingExpenses: updatedSummary.dateExpenses
  };
};

/**
 * Delete All Expenses for a Specific Date
 */
export const deleteAllExpensesForDate = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date()
) => {
  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  const deleteResult = await Expense.deleteMany({
    userId,
    date: { $gte: startOfDay, $lte: endOfDay }
  });

  const updatedSummary = await getExpenseSummaryForDate(userId, targetDate);
  return {
    deletedCount: deleteResult.deletedCount,
    monthTotal: updatedSummary.monthTotal
  };
};

/**
 * Format Response Message for Expense Deletion (with updated remaining list and adjusted totals)
 */
export const buildExpenseDeletedMessage = (
  deletedTitle: string,
  deletedAmount: number,
  dayTotal: number,
  monthTotal: number,
  dateLabelBn: string = 'আজকের',
  remainingExpenses?: Array<{ title: string; amount: number }>
): string => {
  const label = dateLabelBn.includes('আজ') ? 'আজকের' : dateLabelBn;
  const displayTitle = toBanglaExpenseTitle(deletedTitle) || deletedTitle;
  let remainingBlock = '';
  if (remainingExpenses && remainingExpenses.length > 0) {
    const items = remainingExpenses
      .map((e, idx) => {
        const dTitle = toBanglaExpenseTitle(e.title) || e.title;
        const cat = detectExpenseCategory(`${e.title} ${dTitle}`);
        return `${enToBnDigits(idx + 1)}. ${cat.icon} ${dTitle}: *${formatTaka(e.amount)}*`;
      })
      .join('\n');
    remainingBlock = `\n📋 *বাকি খরচের তালিকা:*\n${items}\n`;
  }
  return `🗑️ আপনার খরচের তালিকা থেকে *"${displayTitle}" (${formatTaka(deletedAmount)})* সফলভাবে বাদ দেওয়া হয়েছে!\n` +
         `${remainingBlock}\n` +
         `📊 *${label} নতুন মোট খরচ:* ${formatTaka(dayTotal)}\n` +
         `📅 *চলতি মাসের নতুন মোট:* ${formatTaka(monthTotal)}`;
};

/**
 * Format Response Message when User sends generic Delete command and multiple expenses exist
 */
export const buildExpenseDeleteChoiceMessage = (
  expenses: Array<{ title: string; amount: number }>,
  dateLabelBn: string = 'আজকের'
): string => {
  const label = dateLabelBn.includes('আজ') ? 'আজকের' : dateLabelBn;
  const items = expenses.map((e, idx) => {
    const displayTitle = toBanglaExpenseTitle(e.title) || e.title;
    const cat = detectExpenseCategory(`${e.title} ${displayTitle}`);
    return `${enToBnDigits(idx + 1)}. ${cat.icon} ${displayTitle}: *${formatTaka(e.amount)}*`;
  }).join('\n');

  const firstTitle = toBanglaExpenseTitle(expenses[0]?.title || 'লাঞ্চ') || 'লাঞ্চ';
  return `🗑️ *${label} কোন খরচটি ডিলিট করতে চান?*\n\n` +
         `${items}\n\n` +
         `💡 অনুগ্রহ করে লিখে জানান:\n` +
         `• "১ নম্বরটা ডিলিট করো"\n` +
         `• "শেষেরটা ডিলিট করো"\n` +
         `• অথবা খরচের নাম লিখুন (যেমন: "${firstTitle} ডিলিট করো")`;
};

// ================= EXPENSE EDITING / UPDATING =================

export interface ParsedExpenseEdit {
  targetType: 'index' | 'title' | 'last';
  targetIndex?: number; // 1-based, or -1 for last
  targetTitle?: string;
  targetDate?: Date;
  dateLabelBn?: string;
  oldAmount?: number;
  newTitle?: string;
  newAmount?: number;
  newPaymentMethod?: string;
  newDate?: Date;
}

const EDIT_FILLER_REGEX = /(?:আজকের?|আজকে?|আজ|ajker?|ajke?|গতকালকের?|গতকালের?|গতকাল|কালকের?|gotokalker|gotokaler|gotokal|খরচের|খরচটা|খরচটি|খরচ|খরচা|khoroch|khoroc|khoros|khoroa|cost|costs|expense|expenses|হিসাব|hisab|ব্যয়|ব্যয়|লিস্ট|list|এর\s*নাম|নামটা|নামটি|নাম|টাইটেল|title|দামটা|দামটি|দাম|টাকার|টাকাটা|টাকা|পরিমাণ|takar|takay|taka|tk|৳|টা|টি|গুলো|এডিট|আপডেট|সংশোধন|পরিবর্তন|বদলে|বদলাও|বদল|পাল্টে|পাল্টাও|পাল্ট|ঠিক|চেঞ্জ|রিনেম|ভুল\s*(?:হয়েছে|হইছে|হয়েছে|ছিল)|এটা|ওটা|সেটা|করে\s*দাও|করে\s*দিন|করে|করো|করুন|কর|দাও|দিন|দেও|হবে|হয়ে\s*যাবে|লিখো|লেখো|দাওতো|(?<=^|\s)(?:না|নয়|নয়|edit|update|change|modify|correct|fix|rename|replace|bodle|bodlao|palte|paltao|thik|vul|bhul|hoise|hoyeche|hoyece|chilo|kore|koro|korun|kor|dao|daw|din|deo|hobe|na|noy|not|to|from|theke|er|ar|ta|ti)(?=$|\s))/gi;

const cleanEditFragment = (raw: string): string => {
  return raw
    .replace(/[০-৯0-9]+(?:\.[০-৯0-9]+)?\s*(?:টাকার?|টাকায়|টাকায়|takar|takay|taka|tk|৳)?/gi, ' ')
    .replace(EDIT_FILLER_REGEX, ' ')
    .replace(/^(?:এর|র|কে|তে|য়ে|য়|এ)\s+/gi, '')
    .replace(/\s+(?:এর|র|টা|টি)$/gi, '')
    .replace(/["'“”‘’:,।!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

const stripTitleSuffixVariants = (term: string): string[] => {
  const cleaned = term.trim();
  if (!cleaned) return [];
  const variants = new Set<string>([cleaned]);

  const strippedPossessive = cleaned
    .replace(/(?:েরটা|েরটি|ের|গুলোর|দের|'s)$/i, '')
    .trim();
  if (strippedPossessive.length >= 2) variants.add(strippedPossessive);

  const strippedAar = cleaned.replace(/ার$/i, 'া').trim();
  if (strippedAar.length >= 2 && strippedAar !== cleaned) variants.add(strippedAar);

  const strippedTa = cleaned.replace(/(?:টা|টি)$/i, '').trim();
  if (strippedTa.length >= 2) variants.add(strippedTa);

  for (const v of Array.from(variants)) {
    const bn = toBanglaExpenseTitle(v);
    if (bn && bn.length >= 2) variants.add(bn);
  }
  return Array.from(variants);
};

const extractEditTargetIndex = (text: string): number | undefined => {
  const normalized = bnToEnDigits(text.toLowerCase());
  if (/(?:^|[\s,])(?:শেষ(?:ের)?(?:টার?|টির?|এর)?|সর্বশেষ(?:টার?|টির?|এর)?|লাস্ট(?:ের)?(?:টার?|টির?|এর)?|last(?:\s+(?:one|item|expense|entry))?|shesh(?:er)?(?:\s*(?:ta|tar|er))?)(?=$|[\s,।!?:]|এর)/i.test(normalized)) {
    return -1;
  }

  const numMatch = normalized.match(/(?:^|[\s,])(\d+)\s*(?:নং|নম্বর(?:টার?|টির?|এর|টা|টি)?|নাম্বার(?:টার?|টির?|এর|টা|টি)?|no\.?|number|num|nd|rd|th|st)(?=$|[\s,।!?:]|এর)/i);
  if (numMatch) {
    const idx = parseInt(numMatch[1], 10);
    if (idx >= 1 && idx <= 200) return idx;
  }

  const bnWordNums: Record<string, number> = {
    'এক': 1, 'প্রথম': 1, 'দুই': 2, 'দ্বিতীয়': 2, 'দ্বিতীয়': 2,
    'তিন': 3, 'তৃতীয়': 3, 'তৃতীয়': 3, 'চার': 4, 'চতুর্থ': 4,
    'পাঁচ': 5, 'পঞ্চম': 5, 'ছয়': 6, 'ছয়': 6, 'সাত': 7, 'আট': 8, 'নয়': 9, 'নয়': 9, 'দশ': 10,
    'first': 1, 'second': 2, 'third': 3, 'fourth': 4, 'fifth': 5
  };
  const wordRegex = new RegExp(`(?:^|[\\s,])(${Object.keys(bnWordNums).join('|')})\\s*(?:নং|নম্বর|নাম্বার|number|no\\.?)(?:টার?|টির?|টা|টি|এর)?(?=$|[\\s,।!?:])`, 'i');
  const wMatch = text.match(wordRegex);
  if (wMatch) {
    return bnWordNums[wMatch[1].toLowerCase()];
  }
  return undefined;
};

const extractPaymentUpdateFromEdit = (text: string): string | undefined => {
  const lower = text.toLowerCase();
  const explicitTarget = lower.match(/(?:বদল(?:ে)?|পরিবর্তে|জায়গায়|থেকে|->|to|করে|করো|দাও)\s*(বিকাশ|bkash|নগদ|nagad|কার্ড|card|ব্যাংক|bank|ক্যাশ|cash)(?:ে|এ|য়|য়)?/i);
  if (explicitTarget) {
    return detectPaymentMethod(explicitTarget[1]);
  }
  if (/(?:পেমেন্ট|মাধ্যম|payment|method|বিকাশ(?:ে)?|bkash|নগদ(?:ে)?|nagad|কার্ড(?:ে)?|card|ব্যাংক(?:ে)?|bank|cash|ক্যাশ)/i.test(lower)) {
    const hasPayVerb = /(?:পেমেন্ট|payment|method|মাধ্যম|(?:বিকাশ|bkash|নগদ|nagad|কার্ড|card|ব্যাংক|bank|cash|ক্যাশ)\s*(?:এ|য়|য়|করে|করো|দাও|হবে|koro|dao|hobe))/i.test(lower);
    if (hasPayVerb) {
      return detectPaymentMethod(lower);
    }
  }
  return undefined;
};

/**
 * Parse natural-language WhatsApp Expense Edit requests (Bangla, Banglish & English).
 */
export const parseExpenseEditIntent = (
  rawText: string,
  referenceDate: Date = new Date()
): ParsedExpenseEdit | null => {
  const trimmed = (rawText || '').trim();
  if (trimmed.length < 3) return null;

  const hasExplicitExpense = /(?:খরচ|খরচের|খরচা|khoroch|khoroc|khoros|cost|expense|হিসাব|hisab|hishab|টাকা|টাকার|দাম|নাম)/i.test(trimmed);

  // Guard against other domains
  if (/(?:রিমাইন্ডার|reminder|অ্যালার্ম|alarm|সেহরি|সাহরি|কন্ট্যাক্ট|contact|টু-ডু|todo|চেকলিস্ট|checklist|পিরিয়ড|পিরিয়ড|period|প্রেগন্যান্সি|pregnancy|গর্ভ|মিটিং|meeting|ধার|বাকি|পাওনা|দেনা|dhar|baki|pabo|debo|pdf|word|docx)/i.test(trimmed)) {
    if (!/(?:খরচ|খরচের|খরচা|khoroch|khoroc|expense)/i.test(trimmed)) {
      return null;
    }
  }

  // Delete without replacement/edit words should go to deletion handler
  const hasDeleteWord = /(?:ডিলিট|মুছে|মুছ|বাদ|ফেলে|ফেলো|সরাই|সরিয়ে|বাতিল|delete|dlt|del|remove|muche|felo|bad|cancel)/i.test(trimmed);
  const hasReplacementCue = /(?:পরিবর্তে|বদলে|জায়গায়|থেকে|এডিট|আপডেট|সংশোধন|পরিবর্তন|রিনেম|নাম\s*বদল|ভুল|edit|update|change|rename|replace|correct|fix|bodle|palte)/i.test(trimmed);
  if (hasDeleteWord && !hasReplacementCue) {
    return null;
  }

  const enDigitsText = bnToEnDigits(trimmed);

  // Check if message carries an edit/correction signal
  const hasEditVerb = /(?:এডিট|আপডেট|সংশোধন|পরিবর্তন|বদলে|বদলাও|বদল|পাল্টে|পাল্টাও|পাল্ট|ঠিক\s*(?:করে|করো|কর)|চেঞ্জ|রিনেম|নাম\s*(?:বদল|চেঞ্জ|পরিবর্তন|হবে|কর)|দাম\s*(?:বদল|চেঞ্জ|পরিবর্তন|হবে|কর)|ের\s*(?:দাম|টাকা|পরিমাণ)|দামটা|টাকাটা|(?<=^|\s)দাম\s+.*(?:করো|করে|দাও|হবে|লিখো|koro|dao|hobe)|ভুল\s*(?:হয়েছে|হইছে|হয়েছে|ছিল)|edit|update|change|modify|correct|fix|rename|replace|bodl(?:e|ao)|palt(?:e|ao)|thik\s*kor|vul\s*(?:hoise|hoyeche|hoyece|chilo)|bhul\s*(?:hoise|hoyeche|chilo))/i.test(trimmed);

  const amountCorrectionMatch = enDigitsText.match(
    /(\d+(?:\.\d+)?)\s*(?:টাকা|টাকার|taka|tk|৳)?\s*(?:না|নয়|নয়|হবে\s*না|ছিল\s*না|এর\s*বদলে|বদলে|এর\s*পরিবর্তে|পরিবর্তে|এর\s*জায়গায়|জায়গায়|থেকে|theke|na|noy|not|instead\s*of|->|to)\s*(?:হবে\s*)?(\d+(?:\.\d+)?)\s*(?:টাকা|taka|tk|৳)?/i
  );

  const hasTitleReplacementCue = /(?:এর\s*(?:নাম|টাইটেল|title|বদলে|পরিবর্তে|জায়গায়)|নাম\s*(?:হবে|করো|করে\s*দাও)|(?:^|\s)(?:নাম|title|rename|replace)\s+|(?:বদলে|পরিবর্তে|জায়গায়|instead\s*of|->)\s+)/i.test(trimmed);

  const targetIndex = extractEditTargetIndex(trimmed);
  const hasIndexedAction = targetIndex !== undefined && /(?:করো|করে\s*দাও|করে\s*দিন|দাও|দিন|হবে|koro|kore\s*dao|dao|hobe|edit|update|change|rename|fix|নাম|দাম|টাকা)/i.test(trimmed);

  const hasPaymentUpdateCue = Boolean(extractPaymentUpdateFromEdit(trimmed)) && (!/\d/.test(enDigitsText) || targetIndex !== undefined);

  if (!hasEditVerb && !amountCorrectionMatch && !hasTitleReplacementCue && !hasIndexedAction && !hasPaymentUpdateCue) {
    return null;
  }

  // Extract optional date reference (e.g. "গতকালের ১ নম্বরটা...")
  const dateInfo = parseExpenseDate(trimmed, referenceDate);
  const workingText = (dateInfo?.cleanedText || trimmed).trim() || trimmed;
  const workingEn = bnToEnDigits(workingText);

  const newPaymentMethod = extractPaymentUpdateFromEdit(workingText);

  // Extract numbers for oldAmount / newAmount
  let oldAmount: number | undefined;
  let newAmount: number | undefined;

  if (amountCorrectionMatch) {
    oldAmount = parseFloat(amountCorrectionMatch[1]);
    newAmount = parseFloat(amountCorrectionMatch[2]);
  } else {
    // Strip index token first so "1 number" doesn't get mistaken for amount 1
    const withoutIndex = workingEn.replace(
      /(?:^|[\s,])\d+\s*(?:নং|নম্বর(?:টার?|টির?|এর|টা|টি)?|নাম্বার(?:টার?|টির?|এর|টা|টি)?|no\.?|number|num|nd|rd|th|st)(?=$|[\s,।!?:]|এর)/gi,
      ' '
    );
    const numMatches = Array.from(withoutIndex.matchAll(/(\d+(?:\.\d+)?)/g));
    if (numMatches.length === 1) {
      newAmount = parseFloat(numMatches[0][1]);
    } else if (numMatches.length >= 2) {
      // e.g. "মাছ ৭০০ এর দাম ৬০০ করো" or "350 -> 300"
      oldAmount = parseFloat(numMatches[0][1]);
      newAmount = parseFloat(numMatches[numMatches.length - 1][1]);
    }
  }

  // 1) Indexed target ("১ নম্বরটার দাম ৪০০ করো", "শেষেরটার নাম চা করো", "২ নম্বর রিকশা ভাড়া ১৬০ দাও")
  if (targetIndex !== undefined) {
    // Strip index phrase from workingText
    let rest = workingText
      .replace(/(?:^|[\s,])(?:শেষ(?:ের)?(?:টার?|টির?|এর)?|সর্বশেষ(?:টার?|টির?|এর)?|লাস্ট(?:ের)?(?:টার?|টির?|এর)?|last(?:\s+(?:one|item|expense|entry))?|shesh(?:er)?(?:\s*(?:ta|tar|er))?)(?:এর)?(?=$|[\s,।!?:])/gi, ' ')
      .replace(/(?:^|[\s,])[০-৯0-9]+\s*(?:নং|নম্বর(?:টার?|টির?|এর|টা|টি)?|নাম্বার(?:টার?|টির?|এর|টা|টি)?|no\.?|number|num|nd|rd|th|st)(?:এর)?(?=$|[\s,।!?:])/gi, ' ')
      .replace(/(?:^|[\s,])(?:এক|প্রথম|দুই|দ্বিতীয়|দ্বিতীয়|তিন|তৃতীয়|তৃতীয়|চার|চতুর্থ|পাঁচ|পঞ্চম|ছয়|ছয়|সাত|আট|নয়|নয়|দশ|first|second|third|fourth|fifth)\s*(?:নং|নম্বর|নাম্বার|number|no\.?)(?:টার?|টির?|টা|টি|এর)?(?=$|[\s,।!?:])/gi, ' ')
      .trim();

    let newTitle: string | undefined;
    // Check explicit "নাম ..." clause first
    const nameClause = rest.match(/(?:এর\s*)?(?:নাম|টাইটেল|title)\s*(?:টা|টি)?\s*(?:বদলে|পাল্টে|পরিবর্তে|চেঞ্জ\s*করে|আপডেট\s*করে|লিখে|লিখো|হবে|=|:)?\s*(.+)$/i);
    if (nameClause) {
      const candidate = cleanEditFragment(nameClause[1]);
      if (candidate.length >= 2) newTitle = candidate;
    } else if (!newPaymentMethod) {
      // Check if remaining words carry a real title (e.g. "২ নম্বরটা রিকশা ভাড়া ১৬০ করো")
      const candidate = cleanEditFragment(rest);
      if (candidate.length >= 2) newTitle = candidate;
    }

    if (newAmount !== undefined || newTitle || newPaymentMethod) {
      return {
        targetType: targetIndex === -1 ? 'last' : 'index',
        targetIndex,
        targetDate: dateInfo?.dayDate?.date,
        dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
        oldAmount,
        newTitle,
        newAmount,
        newPaymentMethod
      };
    }
  }

  // Strip leading generic edit commands so "edit medecin cost to ওষুধ" / "ভুল হয়েছে ৩০০ হবে" parses cleanly
  const leadStripped = workingText
    .replace(/^(?:দয়া\s*করে|অনুগ্রহ\s*করে|প্লিজ|please|pls|sorry|সরি|আচ্ছা|ভাই|দোস্ত)?\s*(?:ভুল\s*(?:হয়েছে|হইছে|হয়েছে|ছিল)|vul\s*(?:hoise|hoyeche|chilo)|bhul\s*(?:hoise|hoyeche|chilo)|এডিট\s*(?:করো|করুন|করে\s*দাও)?|আপডেট\s*(?:করো|করুন|করে\s*দাও)?|সংশোধন\s*(?:করো|করুন)?|চেঞ্জ\s*(?:করো|করে\s*দাও)?|রিনেম\s*(?:করো|করে\s*দাও)?|edit|update|change|rename|correct|fix)\s*/i, '')
    .trim();

  // 2) Title Rename / Title Replacement ("medecin cost এর নাম ওষুধ করো", "medecin cost এর বদলে ওষুধ দাও", "medecin cost -> ওষুধ")
  const titleRenamePatterns: RegExp[] = [
    /^(.+?)\s+(?:এর\s*)?(?:নাম|টাইটেল|title)\s*(?:টা|টি)?\s*(?:বদলে|পাল্টে|পরিবর্তে|চেঞ্জ\s*করে|আপডেট\s*করে|করে|থেকে|হবে|=|:)?\s*(.+)$/i,
    /^(.+?)\s+(?:এর\s*(?:বদলে|পরিবর্তে|জায়গায়)|instead\s+of)\s+(.+)$/i,
    /^(.+?)\s*(?:->|=>)\s*(.+)$/i,
    /^(?:change|rename|replace|update|edit)\s+(.+?)\s+(?:to|with|as|into)\s+(.+)$/i
  ];

  for (const pat of titleRenamePatterns) {
    const match = (pat.source.startsWith('^(?:change') ? workingText : leadStripped).match(pat);
    if (match) {
      const leftClean = cleanEditFragment(match[1]);
      const rightClean = cleanEditFragment(match[2]);
      // Guard: if rightClean is empty (e.g. "সিএনজি ভাড়া ৩৫০ এর বদলে ৩০০ করো" where right side is just number)
      if (leftClean.length >= 2 && rightClean.length >= 2 && !newPaymentMethod) {
        return {
          targetType: 'title',
          targetTitle: leftClean,
          targetDate: dateInfo?.dayDate?.date,
          dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
          oldAmount,
          newTitle: rightClean,
          newAmount,
          newPaymentMethod
        };
      } else if (leftClean.length >= 2 && (newAmount !== undefined || newPaymentMethod)) {
        return {
          targetType: 'title',
          targetTitle: leftClean,
          targetDate: dateInfo?.dayDate?.date,
          dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
          oldAmount,
          newAmount,
          newPaymentMethod
        };
      }
    }
  }

  // Non-numeric "X না Y হবে" title replacement (e.g. "আলু না পটল হবে")
  if (!amountCorrectionMatch && newAmount === undefined) {
    const naTitleMatch = leadStripped.match(/^(.+?)\s+(?:না|নয়|নয়|na|noy)\s+(.+?)\s*(?:হবে|করো|করে\s*দাও|দাও|লিখো|hobe|koro|dao)?$/i);
    if (naTitleMatch) {
      const leftClean = cleanEditFragment(naTitleMatch[1]);
      const rightClean = cleanEditFragment(naTitleMatch[2]);
      if (leftClean.length >= 2 && rightClean.length >= 2) {
        return {
          targetType: 'title',
          targetTitle: leftClean,
          targetDate: dateInfo?.dayDate?.date,
          dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
          newTitle: rightClean
        };
      }
    }
  }

  // 3) Generic "last / ভুল হয়েছে" correction with no item title ("ভুল হয়েছে ৩০০ টাকা হবে", "এটা ৪০০ টাকা করো", "দাম ৫০০ হবে")
  const rawSubject = newPaymentMethod
    ? leadStripped.replace(/(?:বিকাশ(?:ে)?|নগদ(?:ে)?|কার্ড(?:ে)?|ব্যাংক(?:ে)?|ক্যাশ|পেমেন্ট|মাধ্যম|\b(?:bkash|nagad|card|bank|cash|payment|method)\b)/gi, ' ')
    : leadStripped;
  const cleanedSubject = cleanEditFragment(rawSubject);
  const isGenericPronounOrLast = cleanedSubject.length < 2 || /^(?:এটা|ওটা|সেটা|আগেরটা|শেষেরটা|this|it|that|eta|ota)$/i.test(cleanedSubject);
  if (isGenericPronounOrLast && (newAmount !== undefined || newPaymentMethod)) {
    return {
      targetType: 'last',
      targetDate: dateInfo?.dayDate?.date,
      dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
      oldAmount,
      newAmount,
      newPaymentMethod
    };
  }

  // 4) Title + Amount/Payment update ("মাছ ৭০০ না ৬০০ হবে", "মাছের দাম ৬০০ টাকা করো", "riksha vara 180 kore daw")
  if (cleanedSubject.length >= 2 && (newAmount !== undefined || newPaymentMethod)) {
    return {
      targetType: 'title',
      targetTitle: cleanedSubject,
      targetDate: dateInfo?.dayDate?.date,
      dateLabelBn: dateInfo?.dayDate?.dateLabelBn,
      oldAmount,
      newAmount,
      newPaymentMethod
    };
  }

  // Also avoid triggering unused variable lint on hasExplicitExpense
  if (!hasExplicitExpense) return null;
  return null;
};

const simpleLevenshtein = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
};

const pickBestExpenseMatch = (
  candidates: IExpense[],
  titleQuery: string,
  oldAmount?: number
): IExpense | null => {
  if (!candidates.length) return null;
  const variants = stripTitleSuffixVariants(titleQuery).map(v => v.toLowerCase());
  const genericStopwords = new Set(['cost', 'bill', 'expense', 'kharch', 'khoroch', 'taka', 'খরচ', 'টাকা', 'বিল']);
  const tokens = variants
    .flatMap(v => v.split(/\s+/))
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !genericStopwords.has(t));

  let bestItem: IExpense | null = null;
  let bestScore = 0;

  for (const item of candidates) {
    const itemTitleLower = (item.title || '').toLowerCase();
    const itemBnLower = (toBanglaExpenseTitle(item.title) || item.title || '').toLowerCase();
    let score = 0;

    for (const v of variants) {
      if (itemTitleLower === v || itemBnLower === v) {
        score = Math.max(score, 100);
      } else if (itemTitleLower.includes(v) || itemBnLower.includes(v)) {
        score = Math.max(score, 75);
      } else if (v.includes(itemTitleLower) && itemTitleLower.length >= 3) {
        score = Math.max(score, 65);
      }
    }

    // Token / typo fuzzy fallback (e.g., "medicine cost" vs "medecin cost")
    if (score === 0 && tokens.length > 0) {
      const itemTokens = `${itemTitleLower} ${itemBnLower}`.split(/\s+/).filter(t => t.length >= 2);
      for (const qTok of tokens) {
        for (const iTok of itemTokens) {
          if (iTok === qTok) {
            score = Math.max(score, 55);
          } else if (qTok.length >= 4 && iTok.length >= 4 && simpleLevenshtein(qTok, iTok) <= 2) {
            score = Math.max(score, 45);
          }
        }
      }
    }

    if (score > 0 && oldAmount !== undefined && Math.abs(item.amount - oldAmount) < 0.01) {
      score += 30;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestScore >= 45 ? bestItem : null;
};

export interface ExpenseUpdateFields {
  title?: string;
  amount?: number;
  category?: string;
  paymentMethod?: string;
  date?: Date;
  notes?: string;
}

export interface ExpenseUpdateResult {
  previousExpense: { title: string; amount: number; categoryBn: string; paymentMethod: string; date: Date };
  updatedExpense: IExpense;
  dateTotal: number;
  monthTotal: number;
  dateExpenses: IExpense[];
}

/**
 * Update an expense by MongoDB ID and return updated day/month totals.
 */
export const updateExpenseById = async (
  userId: string | mongoose.Types.ObjectId,
  expenseId: string,
  updates: ExpenseUpdateFields
): Promise<ExpenseUpdateResult | null> => {
  const existing = await Expense.findOne({ _id: expenseId, userId });
  if (!existing) return null;

  const previousExpense = {
    title: existing.title,
    amount: existing.amount,
    categoryBn: existing.categoryBn,
    paymentMethod: existing.paymentMethod,
    date: existing.date
  };

  if (updates.title && updates.title.trim()) {
    existing.title = updates.title.trim();
    if (!updates.category) {
      const detected = detectExpenseCategory(existing.title);
      if (detected.id !== 'other') {
        existing.category = detected.id;
        existing.categoryBn = detected.nameBn;
      }
    }
  }
  if (updates.amount !== undefined && !isNaN(updates.amount) && updates.amount > 0) {
    existing.amount = updates.amount;
  }
  if (updates.category) {
    const resolved = getExpenseCategoryById(updates.category, existing.title);
    existing.category = resolved.id;
    existing.categoryBn = resolved.nameBn;
  }
  if (updates.paymentMethod) {
    existing.paymentMethod = updates.paymentMethod;
  }
  if (updates.date) {
    existing.date = updates.date;
  }
  if (updates.notes !== undefined) {
    existing.notes = updates.notes;
  }

  await existing.save();
  const updatedSummary = await getExpenseSummaryForDate(userId, existing.date);

  return {
    previousExpense,
    updatedExpense: existing,
    dateTotal: updatedSummary.dateTotal,
    monthTotal: updatedSummary.monthTotal,
    dateExpenses: updatedSummary.dateExpenses
  };
};

/**
 * Update Expense by 1-based list index (either from active context IDs or targetDate list).
 */
export const updateExpenseByIndex = async (
  userId: string | mongoose.Types.ObjectId,
  targetDate: Date = new Date(),
  index: number,
  updates: ExpenseUpdateFields,
  contextExpenses?: Array<{ id: string; title: string; amount: number }>
): Promise<ExpenseUpdateResult | null> => {
  if (contextExpenses && contextExpenses.length > 0) {
    const resolvedIdx = index === -1 ? contextExpenses.length - 1 : index - 1;
    if (resolvedIdx >= 0 && resolvedIdx < contextExpenses.length) {
      return updateExpenseById(userId, contextExpenses[resolvedIdx].id, updates);
    }
  }

  const dhakaDateStr = targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
  const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

  const dateExpenses = await Expense.find({
    userId,
    date: { $gte: startOfDay, $lte: endOfDay }
  }).sort({ date: -1 });

  if (dateExpenses.length === 0) return null;

  let targetExpense: IExpense | null = null;
  if (index === -1) {
    targetExpense = dateExpenses[dateExpenses.length - 1];
  } else if (index >= 1 && index <= dateExpenses.length) {
    targetExpense = dateExpenses[index - 1];
  }

  if (!targetExpense) return null;
  return updateExpenseById(userId, targetExpense._id.toString(), updates);
};

/**
 * Update Expense by Title / Keyword (searches target date / active list first, then recent expenses).
 */
export const updateExpenseByTitle = async (
  userId: string | mongoose.Types.ObjectId,
  titleQuery: string,
  updates: ExpenseUpdateFields,
  options?: {
    targetDate?: Date;
    strictDateOnly?: boolean;
    oldAmount?: number;
  }
): Promise<ExpenseUpdateResult | null> => {
  if (options?.targetDate) {
    const dhakaDateStr = options.targetDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
    const startOfDay = new Date(`${dhakaDateStr}T00:00:00.000+06:00`);
    const endOfDay = new Date(`${dhakaDateStr}T23:59:59.999+06:00`);

    const dateCandidates = await Expense.find({
      userId,
      date: { $gte: startOfDay, $lte: endOfDay }
    }).sort({ createdAt: -1 });

    const matchedInDate = pickBestExpenseMatch(dateCandidates, titleQuery, options.oldAmount);
    if (matchedInDate) {
      return updateExpenseById(userId, matchedInDate._id.toString(), updates);
    }
    if (options.strictDateOnly) return null;
  }

  const recentCandidates = await Expense.find({ userId })
    .sort({ date: -1, createdAt: -1 })
    .limit(120);

  const matchedRecent = pickBestExpenseMatch(recentCandidates, titleQuery, options?.oldAmount);
  if (!matchedRecent) return null;

  return updateExpenseById(userId, matchedRecent._id.toString(), updates);
};

/**
 * Update Latest Logged Expense for User
 */
export const updateLastExpense = async (
  userId: string | mongoose.Types.ObjectId,
  updates: ExpenseUpdateFields
): Promise<ExpenseUpdateResult | null> => {
  const last = await Expense.findOne({ userId }).sort({ createdAt: -1 });
  if (!last) return null;
  return updateExpenseById(userId, last._id.toString(), updates);
};

/**
 * Format Response Message for Expense Update
 */
export const buildExpenseUpdatedMessage = (
  result: ExpenseUpdateResult,
  dateLabelBn?: string
): string => {
  const { previousExpense, updatedExpense, dateTotal, monthTotal } = result;
  const cat = getExpenseCategoryById(updatedExpense.category, updatedExpense.title);
  const oldTitleDisplay = toBanglaExpenseTitle(previousExpense.title) || previousExpense.title;
  const newTitleDisplay = toBanglaExpenseTitle(updatedExpense.title) || updatedExpense.title;

  const dhakaLabel =
    dateLabelBn ||
    updatedExpense.date.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Dhaka'
    });
  const dayHeader = dhakaLabel.includes('আজ') ? 'আজকের' : dhakaLabel;

  const paymentLabels: Record<string, string> = {
    cash: 'নগদ (Cash)',
    bkash: 'বিকাশ (bKash)',
    nagad: 'নগদ (Nagad)',
    card: 'কার্ড (Card)',
    bank: 'ব্যাংক (Bank)',
    other: 'অন্যান্য'
  };

  const changes: string[] = [];
  if (previousExpense.title !== updatedExpense.title) {
    changes.push(`📝 নাম: ~${oldTitleDisplay}~ → *${newTitleDisplay}*`);
  } else {
    changes.push(`📝 খাত: ${cat.icon} *${newTitleDisplay}*`);
  }

  if (previousExpense.amount !== updatedExpense.amount) {
    changes.push(`💰 পরিমাণ: ~${formatTaka(previousExpense.amount)}~ → *${formatTaka(updatedExpense.amount)}*`);
  } else {
    changes.push(`💰 পরিমাণ: *${formatTaka(updatedExpense.amount)}*`);
  }

  if (previousExpense.paymentMethod !== updatedExpense.paymentMethod) {
    changes.push(
      `💳 মাধ্যম: ${paymentLabels[previousExpense.paymentMethod] || previousExpense.paymentMethod} → *${paymentLabels[updatedExpense.paymentMethod] || updatedExpense.paymentMethod}*`
    );
  }

  return `✏️ *হিসাব খাতার এন্ট্রি সফলভাবে আপডেট হয়েছে!*\n\n` +
         `${changes.join('\n')}\n` +
         `📂 ক্যাটাগরি: ${cat.icon} ${updatedExpense.categoryBn}\n\n` +
         `📊 *${dayHeader} নতুন মোট খরচ:* ${formatTaka(dateTotal)}\n` +
         `📅 *চলতি মাসের মোট:* ${formatTaka(monthTotal)}`;
};


