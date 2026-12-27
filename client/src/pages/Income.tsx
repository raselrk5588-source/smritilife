import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Trash2,
  TrendingUp,
  Calendar,
  Wallet,
  ArrowUpRight,
  Check,
  X,
  MessageSquare,
  PieChart,
  Search,
  Pencil
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchWithAuth } from '../utils/api';

interface IncomeItem {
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

export default function Income() {
  const [incomes, setIncomes] = useState<IncomeItem[]>([]);
  const [summary, setSummary] = useState<IncomeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState<'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom'>('all');
  const [customDate, setCustomDate] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Add Modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newCategory, setNewCategory] = useState('salary');
  const [newPaymentMethod, setNewPaymentMethod] = useState('cash');
  const [newNotes, setNewNotes] = useState('');
  const [newDate, setNewDate] = useState('');

  // Edit Modal
  const [editingIncome, setEditingIncome] = useState<IncomeItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editCategory, setEditCategory] = useState('salary');
  const [editPaymentMethod, setEditPaymentMethod] = useState('cash');
  const [editNotes, setEditNotes] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  const fetchIncomes = async () => {
    try {
      setLoading(true);
      const [listRes, sumRes] = await Promise.all([
        fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses?entryType=income`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/income/summary`)
      ]);

      if (listRes.ok) {
        const listData = await listRes.json();
        setIncomes(listData.expenses || []);
      }
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setSummary(sumData.income || null);
      }
    } catch {
      toast.error('আয়ের হিসাব লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncomes();
  }, []);

  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newAmount || parseFloat(newAmount) <= 0) {
      toast.error('অনুগ্রহ করে আয়ের বিবরণ ও সঠিক পরিমাণ দিন');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: 'income',
          title: newTitle.trim(),
          amount: parseFloat(newAmount),
          category: newCategory,
          paymentMethod: newPaymentMethod,
          notes: newNotes.trim(),
          date: newDate ? new Date(`${newDate}T12:00:00.000+06:00`) : undefined
        })
      });

      if (res.ok) {
        toast.success('আয় সফলভাবে যুক্ত হয়েছে! 📈');
        setNewTitle('');
        setNewAmount('');
        setNewNotes('');
        setNewDate('');
        setIsAddModalOpen(false);
        fetchIncomes();
      } else {
        toast.error('আয় যুক্ত করতে ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('সমস্যা হয়েছে, পরে চেষ্টা করুন');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (item: IncomeItem) => {
    setEditingIncome(item);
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

  const handleEditIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIncome) return;
    if (!editTitle.trim() || !editAmount || parseFloat(editAmount) <= 0) {
      toast.error('অনুগ্রহ করে আয়ের বিবরণ ও সঠিক পরিমাণ দিন');
      return;
    }

    try {
      setEditSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/${editingIncome._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: 'income',
          title: editTitle.trim(),
          amount: parseFloat(editAmount),
          category: editCategory,
          paymentMethod: editPaymentMethod,
          notes: editNotes.trim(),
          date: editDate ? new Date(`${editDate}T12:00:00.000+06:00`) : undefined
        })
      });

      if (res.ok) {
        toast.success('আয়ের হিসাব আপডেট হয়েছে! ✏️');
        setEditingIncome(null);
        fetchIncomes();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || 'আপডেট করতে ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('সমস্যা হয়েছে, পরে চেষ্টা করুন');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDeleteIncome = async (id: string, title: string) => {
    if (!window.confirm(`আপনি কি নিশ্চিত যে "${title}" আয়টি মুছে ফেলতে চান?`)) return;

    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/${id}`, {
        method: 'DELETE'
      });

      if (res.ok) {
        toast.success('আয় মুছে ফেলা হয়েছে');
        setIncomes(prev => prev.filter(i => i._id !== id));
        const sumRes = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/expenses/income/summary`);
        if (sumRes.ok) {
          const sumData = await sumRes.json();
          setSummary(sumData.income || null);
        }
      } else {
        toast.error('মুছে ফেলতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('সমস্যা হয়েছে');
    }
  };

  const filteredIncomes = incomes.filter(item => {
    if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const match =
        item.title.toLowerCase().includes(q) ||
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

  const filteredTotal = filteredIncomes.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="bg-[#f6f8f9] min-h-screen pb-24 font-sans text-slate-800">
      {/* Top Header Banner */}
      <div className="bg-gradient-to-br from-[#063828] via-[#0A7756] to-[#04412f] text-white p-5 pt-7 md:pt-10 pb-12 rounded-b-[2.5rem] shadow-lg relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-300/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-teal-300/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-4xl mx-auto relative z-10">
          <div className="flex justify-between items-start gap-3 mb-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/30 text-emerald-100 text-xs font-bold mb-1.5 shadow-xs">
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>দৈনিক • সাপ্তাহিক • মাসিক আয়ের খাতা</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-black text-white tracking-tight">
                স্মার্ট আয় খাতা (Income)
              </h1>
              <p className="text-emerald-100/80 text-xs font-medium">
                বেতন, ব্যবসা, ফ্রিল্যান্সিং ও সব আয়ের হিসাব ও রিপোর্ট আলাদাভাবে রাখুন
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Link
                to="/app/expenses"
                className="px-3 py-2.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white font-bold text-xs transition hidden sm:flex items-center gap-1"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>খরচের খাতা</span>
              </Link>
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="px-4 py-2.5 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-bold text-xs shadow-lg shadow-amber-500/30 active:scale-95 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>নতুন আয়</span>
              </button>
            </div>
          </div>

          <div className="bg-emerald-950/50 border border-emerald-400/30 rounded-2xl p-3 flex items-center justify-between text-xs backdrop-blur-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-[#25D366]/20 flex items-center justify-center text-[#25D366] shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <p className="text-emerald-100 font-semibold text-[11px] md:text-xs">
                💡 <strong className="text-amber-300">হোয়াটসঅ্যাপ টিপস:</strong> লিখুন <span className="underline decoration-amber-400 font-mono font-bold">বেতন পেলাম ৩০ হাজার</span> বা <span className="underline decoration-amber-400 font-mono font-bold">আজকের আয় ১৫০০</span>, সরাসরি আয়ের খাতায় যুক্ত হবে!
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 -mt-8 relative z-20 space-y-4">
        {/* Metric Cards Row: Daily / Weekly / Monthly / Net Balance */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white rounded-3xl p-4 shadow-sm border border-emerald-100 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">দৈনিক আয় (আজ)</span>
              <div className="w-7 h-7 rounded-full bg-emerald-50 text-[#0A7756] flex items-center justify-center">
                <Calendar className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-emerald-700 font-mono tracking-tight">
                +৳{summary ? Math.round(summary.todayTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                এন্ট্রি: <strong className="text-slate-700">{summary?.todayCount || 0}টি</strong>
              </p>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-sm border border-teal-100 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">সাপ্তাহিক (৭ দিন)</span>
              <div className="w-7 h-7 rounded-full bg-teal-50 text-teal-600 flex items-center justify-center">
                <TrendingUp className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-teal-700 font-mono tracking-tight">
                +৳{summary ? Math.round(summary.weekTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                এন্ট্রি: <strong className="text-slate-700">{summary?.weekCount || 0}টি</strong>
              </p>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-sm border border-emerald-200 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">মাসিক আয়</span>
              <div className="w-7 h-7 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              <h3 className="text-xl md:text-2xl font-black text-emerald-800 font-mono tracking-tight">
                +৳{summary ? Math.round(summary.monthTotal).toLocaleString('en-IN') : '০'}
              </h3>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                এন্ট্রি: <strong className="text-slate-700">{summary?.monthCount || 0}টি</strong>
              </p>
            </div>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-200/80 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">সর্বোচ্চ আয়ের খাত</span>
              <div className="w-7 h-7 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center">
                <PieChart className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="mt-2">
              {(() => {
                const topCat = summary?.categoryBreakdown?.[0];
                return (
                  <>
                    <h3 className="text-lg md:text-xl font-bold text-slate-800 truncate">
                      {topCat ? `${topCat.icon} ${topCat.nameBn}` : 'কোনো তথ্য নেই'}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-medium mt-0.5 truncate">
                      {topCat ? `মোট আয়ের ${topCat.percentage}% (+৳${Math.round(topCat.amount).toLocaleString('en-IN')})` : 'আয় যোগ করুন'}
                    </p>
                  </>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Income Category Breakdown */}
        {summary && summary.categoryBreakdown.length > 0 && (
          <div className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-200/80 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-[#0A7756]" />
              <span>চলতি মাসের খাতভিত্তিক আয়</span>
            </h3>

            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
              {summary.categoryBreakdown.map((cat, idx) => {
                const colors = [
                  'bg-emerald-500', 'bg-teal-500', 'bg-cyan-500', 'bg-amber-500',
                  'bg-indigo-500', 'bg-purple-500', 'bg-lime-500', 'bg-slate-400'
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

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {summary.categoryBreakdown.map(cat => (
                <div key={cat.id} className="bg-emerald-50/50 rounded-2xl p-2.5 border border-emerald-100 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-sm">{cat.icon}</span>
                    <span className="text-xs font-semibold text-slate-700 truncate">{cat.nameBn}</span>
                  </div>
                  <div className="text-right pl-1">
                    <span className="text-xs font-bold text-emerald-800 font-mono">+৳{Math.round(cat.amount).toLocaleString('en-IN')}</span>
                    <span className="text-[10px] text-slate-400 block font-medium">{cat.percentage}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Income List & Filter Card */}
        <div className="bg-white rounded-3xl p-4 md:p-5 shadow-sm border border-slate-200/80 space-y-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl text-xs font-semibold">
                <button
                  onClick={() => { setActiveFilter('all'); setCustomDate(''); }}
                  className={`px-3 py-1.5 rounded-full transition cursor-pointer ${activeFilter === 'all' ? 'bg-white text-[#0A7756] shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  সব আয়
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
                    className="bg-white border border-slate-200 text-slate-700 text-xs px-2 py-1 rounded-xl outline-none cursor-pointer"
                  />
                </div>
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-2xl px-3 py-2 outline-none cursor-pointer w-full sm:w-auto"
              >
                <option value="all">সব আয়ের খাত</option>
                {Object.entries(INCOME_CATEGORY_ICONS).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.icon} {val.nameBn}
                  </option>
                ))}
              </select>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="আয়ের উৎস বা খাতের নাম লিখে খুঁজুন (যেমন: বেতন, ফ্রিল্যান্সিং, দোকান)..."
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

            {/* Filtered Summary Hero */}
            <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-slate-50 border border-emerald-200/80 rounded-2xl p-3 sm:p-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                  +৳
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-800">
                    {activeFilter === 'today' ? 'আজকের' :
                     activeFilter === 'yesterday' ? 'গতকালের' :
                     activeFilter === 'week' ? 'এই সপ্তাহের' :
                     activeFilter === 'month' ? 'চলতি মাসের' :
                     activeFilter === 'custom' ? `${customDate} তারিখের` : 'সর্বমোট'} আয়
                  </span>
                  <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    {filteredIncomes.length}টি এন্ট্রি
                  </span>
                </div>
              </div>
              <span className="text-xl sm:text-2xl font-black text-emerald-700 font-mono tracking-tight">
                +৳{Math.round(filteredTotal).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {loading ? (
            <div className="text-center py-12 text-slate-400 text-xs font-medium">লোড হচ্ছে...</div>
          ) : filteredIncomes.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl">
              <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-500 mx-auto mb-2">
                <ArrowUpRight className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-700">কোনো আয়ের এন্ট্রি পাওয়া যায়নি</h4>
              <p className="text-xs text-slate-400 mt-1">
                উপরের "+ নতুন আয়" বাটনে চাপ দিয়ে অথবা হোয়াটসঅ্যাপে "বেতন পেলাম..." লিখে আয় যোগ করুন।
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredIncomes.map((item) => {
                const cat = INCOME_CATEGORY_ICONS[item.category] || INCOME_CATEGORY_ICONS.other;
                const formattedDate = new Date(item.date).toLocaleDateString('bn-BD', {
                  day: 'numeric',
                  month: 'short'
                });
                return (
                  <div key={item._id} className="py-3 flex items-center justify-between group hover:bg-emerald-50/40 -mx-2 px-2 rounded-2xl transition">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-100 flex items-center justify-center text-lg shrink-0">
                        {cat.icon}
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 tracking-tight">{item.title}</h4>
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
                      <span className="text-sm md:text-base font-black text-emerald-700 font-mono mr-1">
                        +৳{Math.round(item.amount).toLocaleString('en-IN')}
                      </span>
                      <button
                        onClick={() => openEditModal(item)}
                        className="text-slate-400 hover:text-[#0A7756] p-1.5 rounded-full hover:bg-emerald-50 transition opacity-80 md:opacity-60 md:group-hover:opacity-100 cursor-pointer"
                        title="এডিট করুন"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteIncome(item._id, item.title)}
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

      {/* Add Income Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-100 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <ArrowUpRight className="w-5 h-5 text-emerald-600" />
                <span>নতুন আয় যোগ করুন</span>
              </h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddIncome} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">আয়ের বিবরণ বা উৎস *</label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: বেতন, ফ্রিল্যান্সিং, দোকান বিক্রি..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">টাকার পরিমাণ (৳) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  placeholder="যেমন: ৩০০০০"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 focus:border-[#0A7756]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ক্যাটাগরি</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(INCOME_CATEGORY_ICONS).map(([key, val]) => (
                      <option key={key} value={key}>{val.icon} {val.nameBn}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মাধ্যম</label>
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
                <label className="block text-xs font-bold text-slate-700 mb-1">নোট (ঐচ্ছিক)</label>
                <input
                  type="text"
                  placeholder="অতিরিক্ত বিবরণ..."
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ (ঐচ্ছিক)</label>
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
                  <span>{submitting ? 'সেভ হচ্ছে...' : 'আয় সংরক্ষণ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Income Modal */}
      {editingIncome && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-5 shadow-2xl border border-slate-100 relative animate-in fade-in zoom-in-95 duration-150">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Pencil className="w-5 h-5 text-[#0A7756]" />
                <span>আয়ের হিসাব এডিট করুন</span>
              </h3>
              <button
                onClick={() => setEditingIncome(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditIncome} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">আয়ের বিবরণ বা উৎস *</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">টাকার পরিমাণ (৳) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-bold font-mono focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ক্যাটাগরি</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 cursor-pointer"
                  >
                    {Object.entries(INCOME_CATEGORY_ICONS).map(([key, val]) => (
                      <option key={key} value={key}>{val.icon} {val.nameBn}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মাধ্যম</label>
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
                <label className="block text-xs font-bold text-slate-700 mb-1">নোট (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ</label>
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
                  onClick={() => setEditingIncome(null)}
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
    </div>
  );
}
