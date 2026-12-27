import { useState, useEffect } from 'react';
import { 
  Plus, 
  Trash2, 
  Filter, 
  TrendingUp, 
  Calendar, 
  Wallet, 
  ArrowUpRight, 
  ShoppingBag, 
  CreditCard, 
  Check, 
  X, 
  MessageSquare, 
  PieChart,
  Search,
  ChevronRight,
  Pencil,
  AlertTriangle,
  Target,
  ShieldCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchWithAuth } from '../utils/api';

interface ExpenseItem {
  _id: string;
  entryType?: 'expense' | 'income';
  title: string;
  amount: number;
  category: string;
  categoryBn: string;
  paymentMethod: string;
  date: string;
  notes?: string;
  createdAt: string;
}

interface CategorySummary {
  id: string;
  nameBn: string;
  icon: string;
  amount: number;
  count: number;
  percentage: number;
}

interface BudgetStatus {
  monthlyBudget: number;
  alertPercent: number;
  spent: number;
  remaining: number;
  usedPercent: number;
  status: 'unset' | 'ok' | 'warning' | 'exceeded';
  daysRemainingInMonth: number;
  safeDailyAverage: number;
}

interface IncomeSummary {
  todayTotal: number;
  todayCount: number;
  weekTotal: number;
  weekCount: number;
  monthTotal: number;
  monthCount: number;
  netMonthBalance: number;
  categoryBreakdown: CategorySummary[];
}

interface ExpenseSummary {
  todayExpenses: ExpenseItem[];
  todayTotal: number;
  todayCount: number;
  monthTotal: number;
  monthCount: number;
  categoryBreakdown: CategorySummary[];
  budget?: BudgetStatus;
  income?: IncomeSummary;
  dateStr: string;
}

const CATEGORY_ICONS: Record<string, { icon: string; nameBn: string; color: string }> = {
  food: { icon: '🛒', nameBn: 'খাবার ও বাজার', color: 'from-emerald-500 to-teal-600' },
  transport: { icon: '🚗', nameBn: 'যাতায়াত', color: 'from-blue-500 to-indigo-600' },
  health: { icon: '💊', nameBn: 'ওষুধ ও চিকিৎসা', color: 'from-rose-500 to-red-600' },
  bills: { icon: '💡', nameBn: 'ইউটিলিটি ও বিল', color: 'from-amber-500 to-orange-600' },
  shopping: { icon: '🛍️', nameBn: 'কেনাকাটা', color: 'from-purple-500 to-pink-600' },
  education: { icon: '📚', nameBn: 'শিক্ষা', color: 'from-sky-500 to-cyan-600' },
  entertainment: { icon: '🎬', nameBn: 'বিনোদন', color: 'from-fuchsia-500 to-violet-600' },
  other: { icon: '📌', nameBn: 'অন্যান্য', color: 'from-slate-500 to-gray-600' }
};

const INCOME_CATEGORY_ICONS: Record<string, { icon: string; nameBn: string }> = {
  salary: { icon: '💼', nameBn: 'বেতন (Salary)' },
  business: { icon: '🏪', nameBn: 'ব্যবসা ও বিক্রি' },
  freelance: { icon: '💻', nameBn: 'ফ্রিল্যান্সিং ও প্রজেক্ট' },
  bonus: { icon: '🎁', nameBn: 'বোনাস ও কমিশন' },
  rent_income: { icon: '🏠', nameBn: 'ভাড়া আয়' },
  investment_return: { icon: '📈', nameBn: 'বিনিয়োগ রিটার্ন' },
  gift: { icon: '🧧', nameBn: 'উপহার ও সালামি' },
  other: { icon: '💰', nameBn: 'অন্যান্য আয়' }
};

const PAYMENT_METHODS: Record<string, string> = {
  cash: 'নগদ (Cash)',
  bkash: 'বিকাশ (bKash)',
  nagad: 'নগদ (Nagad)',
  card: 'কার্ড (Card)',
  bank: 'ব্যাংক (Bank)',
  other: 'অন্যান্য'
};

export default function Expenses() {
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom'>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedEntryType, setSelectedEntryType] = useState<'all' | 'expense' | 'income'>('all');
  const [selectedQuickItem, setSelectedQuickItem] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const QUICK_ITEMS = [
    { id: 'all', label: 'সব আইটেম', icon: '📋', pattern: null },
    { id: 'riksha', label: 'রিকশা/ভাড়া', icon: '🚕', pattern: /(?:রিকশা|রিক্সা|ভাড়া|ভাড়া|vara|bhara|rickshaw|bus|বাস|cng|সিএনজি)/i },
    { id: 'bazar', label: 'কাঁচা বাজার', icon: '🛒', pattern: /(?:বাজার|bazar)/i },
    { id: 'food', label: 'খাবার/লাঞ্চ', icon: '🍽️', pattern: /(?:খাবার|লাঞ্চ|ডিনার|lunch|dinner|food|ভাত|বিরিয়ানি)/i },
    { id: 'osud', label: 'ওষুধ/চিকিৎসা', icon: '💊', pattern: /(?:ওষুধ|ঔষধ|medicine|doctor|ডাক্তার|test|clinic)/i },
    { id: 'bills', label: 'বিল/রিচার্জ', icon: '💡', pattern: /(?:বিল|বিদ্যুৎ|কারেন্ট|গ্যাস|পানি|wifi|bill|recharge|রিচার্জ)/i },
    { id: 'cha', label: 'চা ও নাস্তা', icon: '☕', pattern: /(?:চা|নাস্তা|কফি|tea|coffee|nasta)/i },
    { id: 'shopping', label: 'কেনাকাটা', icon: '🛍️', pattern: /(?:কেনাকাটা|শপিং|shopping|dress|cloth|জামা|জুতা)/i }
  ];

  // Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newEntryType, setNewEntryType] = useState<'expense' | 'income'>('expense');
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newCategory, setNewCategory] = useState('food');
  const [newPaymentMethod, setNewPaymentMethod] = useState('cash');
  const [newNotes, setNewNotes] = useState('');
  const [newDate, setNewDate] = useState('');

  // Edit Modal State
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [editEntryType, setEditEntryType] = useState<'expense' | 'income'>('expense');
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('food');
  const [editPaymentMethod, setEditPaymentMethod] = useState('cash');
  const [editNotes, setEditNotes] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Monthly Budget Modal State
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [budgetAlertPercent, setBudgetAlertPercent] = useState('80');
  const [budgetSubmitting, setBudgetSubmitting] = useState(false);

  const checkBudgetToast = (budget?: BudgetStatus | null) => {
    if (!budget || budget.status === 'unset') return;
    if (budget.status === 'exceeded') {
      toast.error(
        `🚨 মাসিক বাজেট অতিক্রম করেছে! (অতিরিক্ত ৳${Math.round(Math.abs(budget.remaining)).toLocaleString('en-IN')})`,
        { duration: 5000 }
      );
    } else if (budget.status === 'warning') {
      toast(
        `সতর্কতা: মাসিক বাজেটের ${budget.usedPercent}% খরচ হয়েছে! বাকি ৳${Math.round(budget.remaining).toLocaleString('en-IN')}`,
        { icon: '⚠️', duration: 4500 }
      );
    }
  };

  const openBudgetModal = () => {
    const b = summary?.budget;
    setBudgetInput(b && b.monthlyBudget > 0 ? String(b.monthlyBudget) : '');
    setBudgetAlertPercent(String(b?.alertPercent || 80));
    setIsBudgetModalOpen(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = budgetInput.trim() === '' ? 0 : Number(budgetInput);
    if (isNaN(parsed) || parsed < 0) {
      toast.error('সঠিক মাসিক বাজেটের পরিমাণ দিন');
      return;
    }

    try {
      setBudgetSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/budget`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthlyBudget: parsed,
          alertPercent: Number(budgetAlertPercent) || 80
        })
      });

      if (res.ok) {
        const data = await res.json();
        toast.success(data.message || 'মাসিক বাজেট আপডেট হয়েছে! 🎯');
        setSummary(prev => prev ? { ...prev, budget: data.budget } : prev);
        setIsBudgetModalOpen(false);
        if (parsed > 0) {
          checkBudgetToast(data.budget);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || 'বাজেট সেভ করতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('সমস্যা হয়েছে, পরে চেষ্টা করুন');
    } finally {
      setBudgetSubmitting(false);
    }
  };

  const handleDisableBudget = async () => {
    try {
      setBudgetSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/budget`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthlyBudget: 0 })
      });
      if (res.ok) {
        const data = await res.json();
        toast.success('মাসিক বাজেট বন্ধ করা হয়েছে');
        setSummary(prev => prev ? { ...prev, budget: data.budget } : prev);
        setIsBudgetModalOpen(false);
      }
    } catch {
      toast.error('সমস্যা হয়েছে');
    } finally {
      setBudgetSubmitting(false);
    }
  };

  const fetchExpenses = async (triggerAlertCheck = false) => {
    try {
      setLoading(true);
      const [listRes, summaryRes] = await Promise.all([
        fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/summary`)
      ]);

      if (listRes.ok) {
        const listData = await listRes.json();
        setExpenses(listData.expenses || []);
      }

      if (summaryRes.ok) {
        const sumData = await summaryRes.json();
        setSummary(sumData.summary || null);
        if (triggerAlertCheck) {
          checkBudgetToast(sumData.summary?.budget);
        }
      }
    } catch (err) {
      toast.error('খরচের হিসাব লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExpenses();
  }, []);

  const openAddModal = (type: 'expense' | 'income') => {
    setNewEntryType(type);
    setNewCategory(type === 'income' ? 'salary' : 'food');
    setNewTitle('');
    setNewAmount('');
    setNewNotes('');
    setNewDate('');
    setIsAddModalOpen(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newAmount || parseFloat(newAmount) <= 0) {
      toast.error('অনুগ্রহ করে সঠিক বিবরণ ও টাকার পরিমাণ দিন');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: newEntryType,
          title: newTitle.trim(),
          amount: parseFloat(newAmount),
          category: newCategory,
          paymentMethod: newPaymentMethod,
          notes: newNotes.trim(),
          date: newDate ? new Date(`${newDate}T12:00:00.000+06:00`) : undefined
        })
      });

      if (res.ok) {
        toast.success(newEntryType === 'income' ? 'আয় সফলভাবে যুক্ত হয়েছে! 📈' : 'খরচ সফলভাবে যুক্ত হয়েছে! 💰');
        setNewTitle('');
        setNewAmount('');
        setNewNotes('');
        setNewDate('');
        setIsAddModalOpen(false);
        fetchExpenses(newEntryType === 'expense');
      } else {
        toast.error(newEntryType === 'income' ? 'আয় যুক্ত করতে ব্যর্থ হয়েছে' : 'খরচ যুক্ত করতে ব্যর্থ হয়েছে');
      }
    } catch (err) {
      toast.error('সমস্যা হয়েছে, পরে চেষ্টা করুন');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (item: ExpenseItem) => {
    const resolvedType: 'expense' | 'income' = item.entryType === 'income' ? 'income' : 'expense';
    setEditingExpense(item);
    setEditEntryType(resolvedType);
    setEditTitle(item.title || '');
    setEditAmount(item.amount?.toString() || '');
    setEditCategory(item.category || 'other');
    setEditPaymentMethod(item.paymentMethod || 'cash');
    setEditNotes(item.notes || '');
    const formatted = item.date
      ? new Date(item.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' })
      : '';
    setEditDate(formatted);
  };

  const handleEditExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;
    if (!editTitle.trim() || !editAmount || parseFloat(editAmount) <= 0) {
      toast.error('অনুগ্রহ করে সঠিক বিবরণ ও টাকার পরিমাণ দিন');
      return;
    }

    try {
      setEditSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/${editingExpense._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: editEntryType,
          title: editTitle.trim(),
          amount: parseFloat(editAmount),
          category: editCategory,
          paymentMethod: editPaymentMethod,
          notes: editNotes.trim(),
          date: editDate ? new Date(`${editDate}T12:00:00.000+06:00`) : undefined
        })
      });

      if (res.ok) {
        toast.success(editEntryType === 'income' ? 'আয়ের হিসাব আপডেট হয়েছে! ✏️' : 'খরচের হিসাব আপডেট হয়েছে! ✏️');
        setEditingExpense(null);
        fetchExpenses(editEntryType === 'expense');
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || 'আপডেট করতে ব্যর্থ হয়েছে');
      }
    } catch (err) {
      toast.error('সমস্যা হয়েছে, পরে চেষ্টা করুন');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteExpense = async (id: string, title: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিত যে "${title}" খরচটি মুছে ফেলতে চান?`)) return;

    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/${id}`, {
        method: 'DELETE'
      });

      if (res.ok) {
        toast.success('খরচ মুছে ফেলা হয়েছে');
        setExpenses(prev => prev.filter(e => e._id !== id));
        // Refresh summary
        const sumRes = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/summary`);
        if (sumRes.ok) {
          const sumData = await sumRes.json();
          setSummary(sumData.summary || null);
        }
      } else {
        toast.error('মুছে ফেলতে সমস্যা হয়েছে');
      }
    } catch (err) {
      toast.error('সমস্যা হয়েছে');
    }
  };

  // Filter expenses / income
  const filteredExpenses = expenses.filter(item => {
    const itemType = item.entryType === 'income' ? 'income' : 'expense';
    if (selectedEntryType !== 'all' && itemType !== selectedEntryType) return false;
    if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
    
    // Quick Item chip filter
    if (selectedQuickItem !== 'all') {
      const targetQuick = QUICK_ITEMS.find(q => q.id === selectedQuickItem);
      if (targetQuick?.pattern) {
        const titleAndNotes = `${item.title} ${item.notes || ''} ${item.categoryBn || ''}`;
        if (!targetQuick.pattern.test(titleAndNotes)) return false;
      }
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match = item.title.toLowerCase().includes(q) ||
                    (item.notes && item.notes.toLowerCase().includes(q)) ||
                    (item.categoryBn && item.categoryBn.toLowerCase().includes(q));
      if (!match) return false;
    }

    if (activeFilter === 'today') {
      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const itemDateStr = new Date(item.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      return todayStr === itemDateStr;
    }

    if (activeFilter === 'yesterday') {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      const itemDateStr = new Date(item.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      return yesterdayStr === itemDateStr;
    }

    if (activeFilter === 'week') {
      const now = new Date();
      const weekAgo = new Date();
      weekAgo.setDate(now.getDate() - 6);
      weekAgo.setHours(0, 0, 0, 0);
      const itemDate = new Date(item.date);
      return itemDate >= weekAgo && itemDate <= now;
    }

    if (activeFilter === 'month') {
      const now = new Date();
      const itemDate = new Date(item.date);
      return now.getFullYear() === itemDate.getFullYear() && now.getMonth() === itemDate.getMonth();
    }

    if (activeFilter === 'custom' && customDate) {
      const itemDateStr = new Date(item.date).toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      return customDate === itemDateStr;
    }

    return true;
  });

  const filteredExpenseTotal = filteredExpenses
    .filter(item => item.entryType !== 'income')
    .reduce((sum, item) => sum + item.amount, 0);
  const filteredIncomeTotal = filteredExpenses
    .filter(item => item.entryType === 'income')
    .reduce((sum, item) => sum + item.amount, 0);
  const filteredTotal = selectedEntryType === 'income'
    ? filteredIncomeTotal
    : selectedEntryType === 'expense'
      ? filteredExpenseTotal
      : filteredIncomeTotal - filteredExpenseTotal;

  const topCategory = summary?.categoryBreakdown?.[0];

  return (
    <div className="bg-[#f6f8f9] min-h-screen pb-24 font-sans text-slate-800">
      
      {/* Top Header Banner */}
      <div className="bg-gradient-to-br from-[#063828] via-[#0A543A] to-[#04281c] text-white p-5 pt-7 md:pt-10 pb-12 rounded-b-[2.5rem] shadow-lg relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-4xl mx-auto relative z-10">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/30 text-amber-300 text-xs font-bold mb-1.5 shadow-xs">
                <Wallet className="w-3.5 h-3.5" />
                <span>দৈনিক খরচের হিসাব খাতা</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-black text-white tracking-tight">
                স্মার্ট হিসাব খাতা
              </h1>
              <p className="text-emerald-100/80 text-xs font-medium">
                হোয়াটসঅ্যাপ বা অ্যাপে প্রতিদিনের খরচের হিসাব রাখুন নির্ভুলভাবে
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => openAddModal('income')}
                className="px-3.5 py-2.5 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-300/40 text-emerald-100 font-bold text-xs active:scale-95 transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>নতুন আয়</span>
              </button>
              <button
                onClick={() => openAddModal('expense')}
                className="px-4 py-2.5 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/30 active:scale-95 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>নতুন খরচ</span>
              </button>
            </div>
          </div>

          {/* WhatsApp Logging Tip Pill */}
          <div className="bg-emerald-950/60 border border-emerald-500/30 rounded-2xl p-3 flex items-center justify-between text-xs backdrop-blur-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[#25D366]/20 flex items-center justify-center text-[#25D366] shrink-0 font-bold">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <p className="text-emerald-100 font-semibold text-[11px] md:text-xs">
                  💡 <strong className="text-amber-300">হোয়াটসঅ্যাপ টিপস:</strong> লিখুন <span className="underline decoration-amber-400 font-mono font-bold">বাজার ৫০০</span> অথবা <span className="underline decoration-amber-400 font-mono font-bold">বেতন পেলাম ৩০ হাজার</span> — আয় ও খরচ দুটোই অটো সেভ হবে!
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 -mt-8 relative z-20 space-y-4">
        
        {/* Metric Cards Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* Today's Expense */}
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">আজকের খরচ</span>
              <div className="w-7 h-7 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                <Calendar className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-slate-900 font-mono tracking-tight">
                ৳{summary ? Math.round(summary.todayTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                এন্ট্রি: <strong className="text-slate-700">{summary?.todayCount || 0}টি</strong>
              </p>
            </div>
          </div>

          {/* This Month's Expense */}
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">মাসিক খরচ</span>
              <div className="w-7 h-7 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-amber-700 font-mono tracking-tight">
                ৳{summary ? Math.round(summary.monthTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                এন্ট্রি: <strong className="text-slate-700">{summary?.monthCount || 0}টি</strong>
              </p>
            </div>
          </div>

          {/* This Month's Income */}
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-emerald-200/80 relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">মাসিক আয়</span>
              <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#0A7756] flex items-center justify-center">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-emerald-700 font-mono tracking-tight">
                +৳{summary?.income ? Math.round(summary.income.monthTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                আজ: ৳{summary?.income ? Math.round(summary.income.todayTotal).toLocaleString('en-IN') : '0'} • সপ্তাহ: ৳{summary?.income ? Math.round(summary.income.weekTotal).toLocaleString('en-IN') : '0'}
              </p>
            </div>
          </div>

          {/* Monthly Net Balance */}
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 relative overflow-hidden flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">নিট ব্যালেন্স</span>
              <div className="w-7 h-7 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
                <Wallet className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              {(() => {
                const net = summary?.income
                  ? summary.income.netMonthBalance
                  : -(summary?.monthTotal || 0);
                return (
                  <h3 className={`text-xl md:text-2xl font-black font-mono tracking-tight ${net >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {net >= 0 ? '+' : '-'}৳{Math.round(Math.abs(net)).toLocaleString('en-IN')}
                  </h3>
                );
              })()}
              <p className="text-[10px] text-slate-400 font-medium mt-0.5 truncate">
                {topCategory ? `সর্বোচ্চ: ${topCategory.icon} ${topCategory.nameBn}` : 'আয় − খরচ'}
              </p>
            </div>
          </div>
        </div>

        {/* Income Summary Card (Daily / Weekly / Monthly) */}
        {summary?.income && (summary.income.monthCount > 0 || selectedEntryType === 'income') && (
          <div className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-emerald-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-emerald-600" />
                <span>আয়ের রিপোর্ট (দৈনিক • সাপ্তাহিক • মাসিক)</span>
              </h3>
              <button
                onClick={() => openAddModal('income')}
                className="px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold cursor-pointer transition flex items-center gap-1"
              >
                <Plus className="w-3 h-3" />
                <span>আয় যোগ করুন</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-emerald-50/70 rounded-2xl p-2.5 border border-emerald-100">
                <span className="text-[10px] font-bold text-emerald-700 block">দৈনিক (আজকে)</span>
                <span className="text-sm md:text-base font-black text-emerald-900 font-mono">
                  ৳{Math.round(summary.income.todayTotal).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-slate-500 block">{summary.income.todayCount}টি এন্ট্রি</span>
              </div>
              <div className="bg-teal-50/70 rounded-2xl p-2.5 border border-teal-100">
                <span className="text-[10px] font-bold text-teal-700 block">সাপ্তাহিক (৭ দিন)</span>
                <span className="text-sm md:text-base font-black text-teal-900 font-mono">
                  ৳{Math.round(summary.income.weekTotal).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-slate-500 block">{summary.income.weekCount}টি এন্ট্রি</span>
              </div>
              <div className="bg-emerald-100/60 rounded-2xl p-2.5 border border-emerald-200">
                <span className="text-[10px] font-bold text-emerald-800 block">মাসিক (চলতি মাস)</span>
                <span className="text-sm md:text-base font-black text-emerald-950 font-mono">
                  ৳{Math.round(summary.income.monthTotal).toLocaleString('en-IN')}
                </span>
                <span className="text-[10px] text-slate-600 block">{summary.income.monthCount}টি এন্ট্রি</span>
              </div>
            </div>

            {summary.income.categoryBreakdown.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {summary.income.categoryBreakdown.map(cat => (
                  <div key={cat.id} className="bg-emerald-50/40 rounded-2xl p-2 border border-emerald-100 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-sm">{cat.icon}</span>
                      <span className="text-[11px] font-semibold text-slate-700 truncate">{cat.nameBn}</span>
                    </div>
                    <div className="text-right pl-1">
                      <span className="text-xs font-bold text-emerald-800 font-mono">+৳{Math.round(cat.amount).toLocaleString('en-IN')}</span>
                      <span className="text-[10px] text-slate-400 block">{cat.percentage}%</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Monthly Budget & Alert Tracker Card */}
        {summary?.budget && summary.budget.status !== 'unset' ? (() => {
          const b = summary.budget;
          const isExceeded = b.status === 'exceeded';
          const isWarning = b.status === 'warning';
          const progressWidth = Math.min(100, Math.max(0, b.usedPercent));
          const cardBorder = isExceeded
            ? 'border-rose-300 bg-rose-50/40'
            : isWarning
              ? 'border-amber-300 bg-amber-50/40'
              : 'border-emerald-200 bg-white';
          const barColor = isExceeded
            ? 'bg-gradient-to-r from-rose-500 to-red-600'
            : isWarning
              ? 'bg-gradient-to-r from-amber-400 to-orange-500'
              : 'bg-gradient-to-r from-emerald-500 to-teal-500';
          const badgeClass = isExceeded
            ? 'bg-rose-100 text-rose-700 border-rose-200'
            : isWarning
              ? 'bg-amber-100 text-amber-800 border-amber-200'
              : 'bg-emerald-100 text-emerald-700 border-emerald-200';
          const badgeText = isExceeded
            ? '🚨 বাজেট অতিক্রম'
            : isWarning
              ? '⚠️ সতর্কতা'
              : '✅ নিরাপদ';

          return (
            <div className={`rounded-3xl p-4 md:p-5 shadow-sm border ${cardBorder} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center ${isExceeded ? 'bg-rose-100 text-rose-600' : isWarning ? 'bg-amber-100 text-amber-600' : 'bg-emerald-100 text-[#0A7756]'}`}>
                    {isExceeded || isWarning ? <AlertTriangle className="w-4 h-4" /> : <Target className="w-4 h-4" />}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <span>মাসিক বাজেট ও ব্যালেন্স</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badgeClass}`}>
                        {badgeText}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      সতর্কতা অ্যালার্ট: {b.alertPercent}% খরচ হলেই সতর্ক করা হবে
                    </p>
                  </div>
                </div>

                <button
                  onClick={openBudgetModal}
                  className="px-3 py-1.5 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer transition shadow-xs"
                >
                  <Pencil className="w-3 h-3" />
                  <span>পরিবর্তন</span>
                </button>
              </div>

              {/* Budget Stats Grid */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white/90 rounded-2xl p-2.5 border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-500 block">মাসিক বাজেট</span>
                  <span className="text-sm md:text-base font-black text-slate-900 font-mono">
                    ৳{Math.round(b.monthlyBudget).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="bg-white/90 rounded-2xl p-2.5 border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-500 block">মোট খরচ ({b.usedPercent}%)</span>
                  <span className={`text-sm md:text-base font-black font-mono ${isExceeded ? 'text-rose-600' : isWarning ? 'text-amber-700' : 'text-slate-900'}`}>
                    ৳{Math.round(b.spent).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="bg-white/90 rounded-2xl p-2.5 border border-slate-100">
                  <span className="text-[10px] font-bold text-slate-500 block">
                    {b.remaining >= 0 ? 'অবশিষ্ট ব্যালেন্স' : 'অতিরিক্ত খরচ'}
                  </span>
                  <span className={`text-sm md:text-base font-black font-mono ${b.remaining < 0 ? 'text-rose-600' : isWarning ? 'text-amber-700' : 'text-emerald-700'}`}>
                    ৳{Math.round(Math.abs(b.remaining)).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Progress Bar with Alert Threshold Marker */}
              <div className="space-y-1.5">
                <div className="relative w-full h-3.5 bg-slate-200/80 rounded-full overflow-hidden shadow-inner">
                  <div
                    style={{ width: `${progressWidth}%` }}
                    className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                  />
                  <div
                    title={`সতর্কতা লেভেল: ${b.alertPercent}%`}
                    style={{ left: `${b.alertPercent}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-700/60"
                  />
                </div>

                <div className={`text-xs font-semibold px-3 py-2 rounded-2xl flex items-center gap-2 ${
                  isExceeded
                    ? 'bg-rose-100/80 text-rose-800'
                    : isWarning
                      ? 'bg-amber-100/80 text-amber-900'
                      : 'bg-emerald-50 text-emerald-800'
                }`}>
                  {isExceeded ? (
                    <>
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        আপনার মাসিক বাজেট <strong>৳{Math.round(Math.abs(b.remaining)).toLocaleString('en-IN')}</strong> অতিক্রম করেছে! খরচ নিয়ন্ত্রণ করুন।
                      </span>
                    </>
                  ) : isWarning ? (
                    <>
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        বাজেটের <strong>{b.usedPercent}%</strong> খরচ হয়ে গেছে! বাকি {b.daysRemainingInMonth} দিনে দৈনিক গড়ে <strong>৳{b.safeDailyAverage.toLocaleString('en-IN')}</strong>-এর মধ্যে রাখুন।
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>
                        নিরাপদ সীমায় আছেন। বাকি {b.daysRemainingInMonth} দিনে দৈনিক গড়ে <strong>৳{b.safeDailyAverage.toLocaleString('en-IN')}</strong> পর্যন্ত খরচ করতে পারবেন।
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })() : (
          <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-3xl p-4 border border-dashed border-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                <Target className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">মাসিক খরচের বাজেট সেট করুন</h3>
                <p className="text-xs text-slate-600">
                  যেমন ৳১৫,০০০ নির্ধারণ করে রাখুন — কত খরচ হলো, কত বাকি আছে এবং ৮০% পার হলেই অ্যালার্ট পাবেন!
                </p>
              </div>
            </div>
            <button
              onClick={openBudgetModal}
              className="px-4 py-2 rounded-full bg-[#0A7756] hover:bg-[#086146] text-white font-bold text-xs shadow-sm transition cursor-pointer shrink-0 flex items-center gap-1.5"
            >
              <Target className="w-3.5 h-3.5" />
              <span>বাজেট সেট করুন</span>
            </button>
          </div>
        )}

        {/* Category Breakdown Progress Bar Section */}
        {summary && summary.categoryBreakdown.length > 0 && (
          <div className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-200/80 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-[#0A7756]" />
              <span>চলতি মাসের খাতভিত্তিক খরচ</span>
            </h3>

            {/* Visual Multi-Segment Bar */}
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
              {summary.categoryBreakdown.map((cat, idx) => {
                const colors = [
                  'bg-emerald-500', 'bg-blue-500', 'bg-amber-500', 'bg-purple-500',
                  'bg-rose-500', 'bg-cyan-500', 'bg-orange-500', 'bg-slate-400'
                ];
                return (
                  <div
                    key={cat.id}
                    title={`${cat.nameBn}: ${cat.percentage}%`}
                    style={{ width: `${cat.percentage}%` }}
                    className={`${colors[idx % colors.length]} h-full transition-all duration-300`}
                  />
                );
              })}
            </div>

            {/* Category Pills Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {summary.categoryBreakdown.map(cat => (
                <div key={cat.id} className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-sm">{cat.icon}</span>
                    <span className="text-xs font-semibold text-slate-700 truncate">{cat.nameBn}</span>
                  </div>
                  <div className="text-right pl-1">
                    <span className="text-xs font-bold text-slate-900 font-mono">৳{Math.round(cat.amount).toLocaleString('en-IN')}</span>
                    <span className="text-[10px] text-slate-400 block font-medium">{cat.percentage}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Expenses List & Filter Card */}
        <div className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-200/80 space-y-4">
          
          {/* Controls: Tabs & Category Filter */}
          {/* Controls: Tabs, Search & Category Filter */}
          <div className="space-y-3">
            
            {/* Entry Type Switcher (All / Expense / Income) */}
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl w-fit text-xs font-bold">
              <button
                onClick={() => { setSelectedEntryType('all'); setSelectedCategory('all'); }}
                className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer ${selectedEntryType === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                সব লেনদেন
              </button>
              <button
                onClick={() => { setSelectedEntryType('expense'); setSelectedCategory('all'); }}
                className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer ${selectedEntryType === 'expense' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                💸 খরচ
              </button>
              <button
                onClick={() => { setSelectedEntryType('income'); setSelectedCategory('all'); setSelectedQuickItem('all'); }}
                className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer ${selectedEntryType === 'income' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                📈 আয়
              </button>
            </div>

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
                <button
                  onClick={() => { setActiveFilter('all'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'all' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  সব সময়
                </button>
                <button
                  onClick={() => { setActiveFilter('today'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'today' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  আজকে ({summary?.todayCount || 0})
                </button>
                <button
                  onClick={() => { setActiveFilter('yesterday'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'yesterday' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  গতকালকে
                </button>
                <button
                  onClick={() => { setActiveFilter('week'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'week' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  এই সপ্তাহ (৭ দিন)
                </button>
                <button
                  onClick={() => { setActiveFilter('month'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'month' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  এই মাস ({summary?.monthCount || 0})
                </button>
                <div className="flex items-center gap-1 pl-1">
                  <input
                    type="date"
                    value={customDate}
                    onChange={(e) => {
                      setCustomDate(e.target.value);
                      if (e.target.value) setActiveFilter('custom');
                    }}
                    title="নির্দিষ্ট তারিখ বাছাই করুন"
                    className="bg-white border border-slate-200 text-slate-700 text-xs px-2 py-1 rounded-xl outline-none cursor-pointer"
                  />
                </div>
              </div>

              {/* Category Dropdown */}
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-2xl px-3 py-2 outline-none cursor-pointer w-full sm:w-auto"
                >
                  <option value="all">সব খাত (All Categories)</option>
                  {Object.entries(selectedEntryType === 'income' ? INCOME_CATEGORY_ICONS : CATEGORY_ICONS).map(([key, val]) => (
                    <option key={key} value={key}>
                      {val.icon} {val.nameBn}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Item Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {QUICK_ITEMS.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedQuickItem(item.id)}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    selectedQuickItem === item.id
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200/60'
                  }`}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            {/* Search Input Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="খাত বা খরচের নাম লিখে খুঁজুন (যেমন: রিকশা, কাঁচা বাজার, নাস্তা, ওষুধ)..."
                className="w-full bg-slate-50 border border-slate-200/80 rounded-2xl pl-9 pr-9 py-2 text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-[#0A7756] focus:bg-white transition"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Dynamic Filtered Summary Hero Box */}
            <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-slate-50 border border-emerald-200/80 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
                  ৳
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-800">
                      {activeFilter === 'today' ? 'আজকের' :
                       activeFilter === 'yesterday' ? 'গতকালের' :
                       activeFilter === 'week' ? 'এই সপ্তাহের' :
                       activeFilter === 'month' ? 'চলতি মাসের' :
                       activeFilter === 'custom' ? `${customDate} তারিখের` : 'সর্বমোট'}
                      {' '}
                      {selectedQuickItem !== 'all' ? (QUICK_ITEMS.find(q => q.id === selectedQuickItem)?.label || '') :
                       searchQuery ? `"${searchQuery}" এর` :
                       selectedCategory !== 'all' ? (CATEGORY_ICONS[selectedCategory]?.nameBn || '') : 'সব'}
                      {' '}হিসাব
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {filteredExpenses.length}টি এন্ট্রি
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                    {selectedQuickItem === 'riksha' ? '🚕 মোট যাতায়াত ও রিকশা ভাড়া' :
                     selectedQuickItem === 'bazar' ? '🛒 মোট কাঁচা বাজার খরচ' :
                     selectedQuickItem === 'food' ? '🍽️ মোট খাবার ও রেস্টুরেন্ট বিল' :
                     selectedQuickItem === 'osud' ? '💊 মোট ওষুধ ও মেডিকেল খরচ' :
                     'নির্বাচিত ফিল্টার অনুযায়ী মোট হিসাব'}
                  </p>
                </div>
              </div>
              <div className="text-right sm:self-center pl-11 sm:pl-0">
                <span className={`text-xl sm:text-2xl font-black font-mono tracking-tight ${
                  selectedEntryType === 'all' && filteredTotal < 0 ? 'text-rose-600' : 'text-emerald-800'
                }`}>
                  {selectedEntryType === 'income' ? '+' : selectedEntryType === 'all' ? (filteredTotal >= 0 ? '+' : '-') : ''}৳{Math.round(Math.abs(filteredTotal)).toLocaleString('en-IN')}
                </span>
                {selectedEntryType === 'all' && (filteredIncomeTotal > 0 || filteredExpenseTotal > 0) && (
                  <span className="text-[10px] font-semibold text-slate-500 block">
                    আয় +৳{Math.round(filteredIncomeTotal).toLocaleString('en-IN')} • খরচ ৳{Math.round(filteredExpenseTotal).toLocaleString('en-IN')}
                  </span>
                )}
              </div>
            </div>

          </div>

          {/* Items List */}
          {loading ? (
            <div className="text-center py-12 text-slate-400 text-xs font-medium">
              লোড হচ্ছে...
            </div>
          ) : filteredExpenses.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto mb-2">
                <Wallet className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-700">কোনো খরচ পাওয়া যায়নি</h4>
              <p className="text-xs text-slate-400 mt-1">
                উপরের "+ নতুন খরচ" বাটনে চাপ দিয়ে অথবা হোয়াটসঅ্যাপে মেসেজ পাঠিয়ে খরচ লিখুন।
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredExpenses.map((item) => {
                const isIncome = item.entryType === 'income';
                const cat = isIncome
                  ? (INCOME_CATEGORY_ICONS[item.category] || INCOME_CATEGORY_ICONS.other)
                  : (CATEGORY_ICONS[item.category] || CATEGORY_ICONS.other);
                const formattedDate = new Date(item.date).toLocaleDateString('bn-BD', {
                  day: 'numeric',
                  month: 'short'
                });

                return (
                  <div key={item._id} className="py-3 flex items-center justify-between group hover:bg-slate-50/60 -mx-2 px-2 rounded-2xl transition">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-lg shrink-0 ${isIncome ? 'bg-emerald-100' : 'bg-slate-100'}`}>
                        {cat.icon}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-1.5">
                          <span>{item.title}</span>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${isIncome ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                            {isIncome ? 'আয়' : 'খরচ'}
                          </span>
                        </h4>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium">
                          <span>{cat.nameBn}</span>
                          <span>•</span>
                          <span>{PAYMENT_METHODS[item.paymentMethod] || 'নগদ'}</span>
                          <span>•</span>
                          <span>{formattedDate}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`text-sm md:text-base font-black font-mono mr-1 ${isIncome ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {isIncome ? '+' : ''}৳{Math.round(item.amount).toLocaleString('en-IN')}
                      </span>
                      <button
                        onClick={() => openEditModal(item)}
                        className="text-slate-400 hover:text-[#0A7756] p-1.5 rounded-full hover:bg-emerald-50 transition opacity-80 md:opacity-60 md:group-hover:opacity-100 cursor-pointer"
                        title="এডিট করুন"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteExpense(item._id, item.title)}
                        className="text-slate-300 hover:text-rose-500 p-1.5 rounded-full hover:bg-rose-50 transition opacity-80 md:opacity-60 md:group-hover:opacity-100 cursor-pointer"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

        </div>

      </div>

      {/* Add Expense Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-100 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Wallet className={`w-5 h-5 ${newEntryType === 'income' ? 'text-emerald-600' : 'text-[#0A7756]'}`} />
                <span>{newEntryType === 'income' ? 'নতুন আয় যোগ করুন' : 'নতুন খরচ যোগ করুন'}</span>
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddExpense} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setNewEntryType('expense'); setNewCategory('food'); }}
                  className={`py-2 rounded-2xl text-xs font-bold border transition cursor-pointer ${newEntryType === 'expense' ? 'bg-amber-50 border-amber-400 text-amber-800' : 'bg-white border-slate-200 text-slate-500'}`}
                >
                  💸 খরচ (Expense)
                </button>
                <button
                  type="button"
                  onClick={() => { setNewEntryType('income'); setNewCategory('salary'); }}
                  className={`py-2 rounded-2xl text-xs font-bold border transition cursor-pointer ${newEntryType === 'income' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'bg-white border-slate-200 text-slate-500'}`}
                >
                  📈 আয় (Income)
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {newEntryType === 'income' ? 'আয়ের বিবরণ বা উৎস *' : 'খরচের বিবরণ বা খাতের নাম *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={newEntryType === 'income' ? 'যেমন: বেতন, ফ্রিল্যান্সিং, দোকান বিক্রি...' : 'যেমন: কাঁচাবাজার, রিকশা ভাড়া, লাঞ্চ...'}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  টাকার পরিমাণ (৳) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="যেমন: ৫০০"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ক্যাটাগরি
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(newEntryType === 'income' ? INCOME_CATEGORY_ICONS : CATEGORY_ICONS).map(([key, val]) => (
                      <option key={key} value={key}>
                        {val.icon} {val.nameBn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    পেমেন্ট মাধ্যম
                  </label>
                  <select
                    value={newPaymentMethod}
                    onChange={(e) => setNewPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নোট বা অতিরিক্ত তথ্য (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: রিকশা দিয়ে ধানমন্ডি গিয়েছিলাম..."
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  তারিখ (ঐচ্ছিক - পেছনের দিনের খরচ হলে তারিখ দিন, না দিলে আজকের তারিখ হবে)
                </label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="w-1/3 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-2/3 py-2.5 rounded-2xl bg-[#0A7756] hover:bg-[#086146] active:scale-95 text-white font-bold text-xs shadow-md shadow-[#0A7756]/20 transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>{submitting ? 'সেভ হচ্ছে...' : 'হিসাব সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Expense Modal */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-100 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Pencil className="w-5 h-5 text-[#0A7756]" />
                <span>{editEntryType === 'income' ? 'আয়ের হিসাব এডিট করুন' : 'খরচের হিসাব এডিট করুন'}</span>
              </h3>
              <button
                onClick={() => setEditingExpense(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditExpense} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setEditEntryType('expense'); if (!CATEGORY_ICONS[editCategory]) setEditCategory('other'); }}
                  className={`py-2 rounded-2xl text-xs font-bold border transition cursor-pointer ${editEntryType === 'expense' ? 'bg-amber-50 border-amber-400 text-amber-800' : 'bg-white border-slate-200 text-slate-500'}`}
                >
                  💸 খরচ
                </button>
                <button
                  type="button"
                  onClick={() => { setEditEntryType('income'); if (!INCOME_CATEGORY_ICONS[editCategory]) setEditCategory('other'); }}
                  className={`py-2 rounded-2xl text-xs font-bold border transition cursor-pointer ${editEntryType === 'income' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'bg-white border-slate-200 text-slate-500'}`}
                >
                  📈 আয়
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {editEntryType === 'income' ? 'আয়ের বিবরণ বা উৎস *' : 'খরচের বিবরণ বা খাতের নাম *'}
                </label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: ওষুধ, রিকশা ভাড়া, মাছ..."
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  টাকার পরিমাণ (৳) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="যেমন: ৩৫০"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    ক্যাটাগরি
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(editEntryType === 'income' ? INCOME_CATEGORY_ICONS : CATEGORY_ICONS).map(([key, val]) => (
                      <option key={key} value={key}>
                        {val.icon} {val.nameBn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    পেমেন্ট মাধ্যম
                  </label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(PAYMENT_METHODS).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নোট বা অতিরিক্ত তথ্য (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  placeholder="অতিরিক্ত বিবরণ..."
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  তারিখ
                </label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingExpense(null)}
                  className="w-1/3 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="w-2/3 py-2.5 rounded-2xl bg-[#0A7756] hover:bg-[#086146] active:scale-95 text-white font-bold text-xs shadow-md shadow-[#0A7756]/20 transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>{editSubmitting ? 'আপডেট হচ্ছে...' : 'পরিবর্তন সেভ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Monthly Budget Modal */}
      {isBudgetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center">
                  <Target className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-black text-slate-900">মাসিক খরচের বাজেট</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBudgetModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBudget} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  মাসিক বাজেটের পরিমাণ (টাকা)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="যেমন: 15000"
                  value={budgetInput}
                  onChange={(e) => setBudgetInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  required
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[10000, 15000, 20000, 30000, 50000].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBudgetInput(String(preset))}
                      className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-emerald-100 hover:text-[#0A7756] text-[11px] font-bold text-slate-600 transition cursor-pointer"
                    >
                      ৳{preset.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  আগাম সতর্কতার লেভেল (%)
                </label>
                <select
                  value={budgetAlertPercent}
                  onChange={(e) => setBudgetAlertPercent(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                >
                  <option value="50">৫০% খরচ হলে সতর্ক করো</option>
                  <option value="70">৭০% খরচ হলে সতর্ক করো</option>
                  <option value="80">৮০% খরচ হলে সতর্ক করো (প্রস্তাবিত)</option>
                  <option value="90">৯০% খরচ হলে সতর্ক করো</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  💡 হোয়াটসঅ্যাপেও লিখতে পারেন: <span className="font-semibold text-slate-700">"মাসিক বাজেট ১৫০০০ টাকা"</span> বা <span className="font-semibold text-slate-700">"বাজেট কত বাকি"</span>
                </p>
              </div>

              <div className="pt-1 flex items-center gap-2">
                {summary?.budget && summary.budget.monthlyBudget > 0 && (
                  <button
                    type="button"
                    disabled={budgetSubmitting}
                    onClick={handleDisableBudget}
                    className="px-3.5 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition cursor-pointer disabled:opacity-50"
                  >
                    বন্ধ করুন
                  </button>
                )}
                <button
                  type="submit"
                  disabled={budgetSubmitting}
                  className="flex-1 py-2.5 rounded-2xl bg-[#0A7756] hover:bg-[#086146] active:scale-95 text-white font-bold text-xs shadow-md shadow-[#0A7756]/20 transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>{budgetSubmitting ? 'সেভ হচ্ছে...' : 'বাজেট সেভ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
