import { useState, useEffect } from 'react';
import {
  Plus,
  TrendingUp,
  TrendingDown,
  Search,
  Trash2,
  Pencil,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  MessageCircle,
  CheckCircle2,
  Wallet
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchWithAuth } from '../utils/api';

interface IInvestmentTransaction {
  _id?: string;
  date: string;
  amount: number;
  type: 'invest' | 'return';
  note?: string;
}

interface CategoryInfo {
  id: string;
  nameBn: string;
  icon: string;
}

interface IInvestment {
  _id: string;
  title: string;
  category: string;
  categoryInfo?: CategoryInfo;
  investedAmount: number;
  receivedAmount: number;
  profitLoss: number;
  roiPercent: number;
  recoveryPercent: number;
  status: 'active' | 'closed';
  startDate: string;
  notes?: string;
  transactions: IInvestmentTransaction[];
  createdAt: string;
  updatedAt: string;
}

interface InvestmentSummary {
  totalInvested: number;
  totalReceived: number;
  netProfitLoss: number;
  roiPercent: number;
  activeCount: number;
  closedCount: number;
  totalCount: number;
  items: IInvestment[];
}

const DEFAULT_CATEGORIES: CategoryInfo[] = [
  { id: 'business', nameBn: 'ব্যবসা', icon: '🏢' },
  { id: 'stock', nameBn: 'শেয়ার মার্কেট', icon: '📈' },
  { id: 'property', nameBn: 'জমি ও প্রপার্টি', icon: '🏠' },
  { id: 'savings', nameBn: 'সঞ্চয়পত্র ও এফডিআর', icon: '🏦' },
  { id: 'partnership', nameBn: 'পার্টনারশিপ', icon: '🤝' },
  { id: 'crypto', nameBn: 'ক্রিপ্টো ও ডিজিটাল', icon: '🪙' },
  { id: 'other', nameBn: 'অন্যান্য', icon: '💼' }
];

const formatBnTaka = (amount: number) => {
  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  const formatted = Math.round(Math.abs(amount)).toLocaleString('en-IN');
  const bnStr = formatted.replace(/\d/g, (d) => bnDigits[d] || d);
  return `৳${bnStr}`;
};

const toBnNum = (val: number | string) => {
  const bnDigits: Record<string, string> = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
  return String(val).replace(/\d/g, (d) => bnDigits[d] || d);
};

export default function Investments() {
  const [summary, setSummary] = useState<InvestmentSummary | null>(null);
  const [categories, setCategories] = useState<CategoryInfo[]>(DEFAULT_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'all' | 'active' | 'closed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Add Investment Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addCategory, setAddCategory] = useState('business');
  const [addAmount, setAddAmount] = useState('');
  const [addReceived, setAddReceived] = useState('');
  const [addDate, setAddDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [addNotes, setAddNotes] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Transaction Modal (Return or Top-Up)
  const [txTarget, setTxTarget] = useState<IInvestment | null>(null);
  const [txType, setTxType] = useState<'return' | 'invest'>('return');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txSubmitting, setTxSubmitting] = useState(false);

  // Edit Modal
  const [editingInv, setEditingInv] = useState<IInvestment | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('business');
  const [editInvested, setEditInvested] = useState('');
  const [editReceived, setEditReceived] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'closed'>('active');
  const [editNotes, setEditNotes] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  const fetchData = async () => {
    try {
      setLoading(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/investments/summary`);
      if (res.ok) {
        const data = await res.json();
        setSummary(data.summary || null);
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setCategories(data.categories);
        }
      }
    } catch {
      toast.error('ইনভেস্টমেন্ট তথ্য লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addTitle.trim() || !addAmount || parseFloat(addAmount) <= 0) {
      toast.error('নাম ও সঠিক টাকার পরিমাণ দিন');
      return;
    }
    try {
      setAddSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/investments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: addTitle.trim(),
          category: addCategory,
          amount: parseFloat(addAmount),
          receivedAmount: addReceived ? parseFloat(addReceived) : 0,
          startDate: addDate,
          notes: addNotes.trim() || undefined
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('ইনভেস্টমেন্ট সফলভাবে যোগ হয়েছে!');
        setIsAddOpen(false);
        setAddTitle('');
        setAddAmount('');
        setAddReceived('');
        setAddNotes('');
        fetchData();
      } else {
        toast.error(data.message || 'যোগ করতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('নেটওয়ার্ক সমস্যা');
    } finally {
      setAddSubmitting(false);
    }
  };

  const openTxModal = (inv: IInvestment, type: 'return' | 'invest') => {
    setTxTarget(inv);
    setTxType(type);
    setTxAmount('');
    setTxNote('');
  };

  const handleTxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txTarget || !txAmount || parseFloat(txAmount) <= 0) {
      toast.error('সঠিক টাকার পরিমাণ দিন');
      return;
    }
    try {
      setTxSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/investments/${txTarget._id}/transaction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: txType,
          amount: parseFloat(txAmount),
          note: txNote.trim() || undefined
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(txType === 'return' ? 'প্রাপ্ত টাকা / লাভ যোগ হয়েছে!' : 'অতিরিক্ত ইনভেস্টমেন্ট যোগ হয়েছে!');
        setTxTarget(null);
        fetchData();
      } else {
        toast.error(data.message || 'আপডেট করতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('নেটওয়ার্ক সমস্যা');
    } finally {
      setTxSubmitting(false);
    }
  };

  const openEditModal = (inv: IInvestment) => {
    setEditingInv(inv);
    setEditTitle(inv.title);
    setEditCategory(inv.category);
    setEditInvested(String(inv.investedAmount));
    setEditReceived(String(inv.receivedAmount));
    setEditStatus(inv.status);
    setEditNotes(inv.notes || '');
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInv || !editTitle.trim()) {
      toast.error('ইনভেস্টমেন্টের নাম লিখুন');
      return;
    }
    try {
      setEditSubmitting(true);
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/investments/${editingInv._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          category: editCategory,
          investedAmount: parseFloat(editInvested) || 0,
          receivedAmount: parseFloat(editReceived) || 0,
          status: editStatus,
          notes: editNotes.trim()
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('ইনভেস্টমেন্ট আপডেট হয়েছে!');
        setEditingInv(null);
        fetchData();
      } else {
        toast.error(data.message || 'আপডেট করতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('নেটওয়ার্ক সমস্যা');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDelete = async (inv: IInvestment) => {
    if (!window.confirm(`"${inv.title}" ইনভেস্টমেন্টটি কি সত্যিই মুছে ফেলতে চান?`)) return;
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/investments/${inv._id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        toast.success('মুছে ফেলা হয়েছে');
        fetchData();
      } else {
        toast.error('মুছতে সমস্যা হয়েছে');
      }
    } catch {
      toast.error('নেটওয়ার্ক সমস্যা');
    }
  };

  const items = summary?.items || [];
  const filteredItems = items.filter((inv) => {
    if (activeTab === 'active' && inv.status !== 'active') return false;
    if (activeTab === 'closed' && inv.status !== 'closed') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        inv.title.toLowerCase().includes(q) ||
        (inv.notes || '').toLowerCase().includes(q) ||
        (inv.categoryInfo?.nameBn || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const totalInvested = summary?.totalInvested || 0;
  const totalReceived = summary?.totalReceived || 0;
  const netProfitLoss = summary?.netProfitLoss || 0;
  const roiPercent = summary?.roiPercent || 0;

  return (
    <div className="min-h-screen bg-[#f6f8f9] pb-24">
      <div className="max-w-4xl mx-auto px-3 sm:px-4 pt-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#0A7756]" />
              <span>ইনভেস্টমেন্ট ও লাভ-ক্ষতি</span>
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 font-medium">
              কত ইনভেস্ট করেছেন, কত টাকা পেয়েছেন এবং নিট প্রফিট হিসাব
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="inline-flex items-center gap-1.5 bg-[#0A7756] hover:bg-emerald-700 text-white px-3.5 py-2 rounded-2xl text-xs font-bold shadow-sm active:scale-95 transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>নতুন ইনভেস্টমেন্ট</span>
          </button>
        </div>

        {/* 3-Column Portfolio Summary */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="bg-white rounded-2xl p-3 sm:p-4 border border-slate-100 shadow-xs">
            <div className="flex items-center gap-1.5 text-slate-500 text-[10px] sm:text-xs font-bold mb-1">
              <Wallet className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span className="truncate">মোট ইনভেস্ট</span>
            </div>
            <p className="text-sm sm:text-lg font-black text-slate-900 truncate">
              {formatBnTaka(totalInvested)}
            </p>
          </div>

          <div className="bg-white rounded-2xl p-3 sm:p-4 border border-slate-100 shadow-xs">
            <div className="flex items-center gap-1.5 text-slate-500 text-[10px] sm:text-xs font-bold mb-1">
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate">মোট পেয়েছি</span>
            </div>
            <p className="text-sm sm:text-lg font-black text-emerald-700 truncate">
              {formatBnTaka(totalReceived)}
            </p>
          </div>

          <div
            className={`rounded-2xl p-3 sm:p-4 border shadow-xs ${
              netProfitLoss >= 0
                ? 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200'
                : 'bg-gradient-to-br from-rose-50 to-orange-50 border-rose-200'
            }`}
          >
            <div
              className={`flex items-center gap-1 text-[10px] sm:text-xs font-bold mb-1 ${
                netProfitLoss >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {netProfitLoss >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{netProfitLoss >= 0 ? 'নিট লাভ' : 'আরও বাকি'}</span>
            </div>
            <p
              className={`text-sm sm:text-lg font-black truncate ${
                netProfitLoss >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {netProfitLoss > 0 ? '+' : netProfitLoss < 0 ? '-' : ''}
              {formatBnTaka(netProfitLoss)}
            </p>
            {totalInvested > 0 && (
              <p
                className={`text-[9px] sm:text-[10px] font-bold mt-0.5 ${
                  netProfitLoss >= 0 ? 'text-emerald-600' : 'text-rose-500'
                }`}
              >
                ROI: {roiPercent > 0 ? '+' : ''}{toBnNum(roiPercent.toFixed(1))}%
              </p>
            )}
          </div>
        </div>

        {/* Search & Filter Tabs */}
        <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-xs space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ইনভেস্টমেন্ট খুঁজুন (যেমন: দোকান, শেয়ার)..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
            />
          </div>
          <div className="flex items-center gap-2">
            {([
              { id: 'all', label: `সব (${toBnNum(summary?.totalCount || 0)})` },
              { id: 'active', label: `চলমান (${toBnNum(summary?.activeCount || 0)})` },
              { id: 'closed', label: `সম্পন্ন (${toBnNum(summary?.closedCount || 0)})` }
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#0A7756] text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Investment List */}
        {loading ? (
          <div className="text-center py-12 text-xs font-bold text-slate-400">লোড হচ্ছে...</div>
        ) : filteredItems.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 border border-slate-100 shadow-xs text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-[#0A7756] flex items-center justify-center mx-auto">
              <TrendingUp className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">কোনো ইনভেস্টমেন্ট রেকর্ড পাওয়া যায়নি</h3>
            <p className="text-[11px] text-slate-500">
              "+ নতুন ইনভেস্টমেন্ট" বাটনে চাপ দিয়ে অথবা WhatsApp-এ লিখে আপনার প্রথম বিনিয়োগ যোগ করুন।
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((inv) => {
              const cat = inv.categoryInfo || categories.find((c) => c.id === inv.category) || DEFAULT_CATEGORIES[0];
              const isExpanded = expandedId === inv._id;
              const isProfit = inv.profitLoss >= 0;

              return (
                <div
                  key={inv._id}
                  className="bg-white rounded-3xl p-4 border border-slate-100 shadow-xs space-y-3"
                >
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-lg shrink-0">
                        {cat.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="text-sm font-black text-slate-900 truncate">{inv.title}</h3>
                          <span
                            className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                              inv.status === 'closed'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {inv.status === 'closed' ? 'সম্পন্ন' : 'চলমান'}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 font-medium">
                          {cat.nameBn} • শুরু: {new Date(inv.startDate || inv.createdAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(inv)}
                        className="w-7 h-7 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer"
                        title="এডিট করুন"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(inv)}
                        className="w-7 h-7 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center cursor-pointer"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-slate-50 rounded-2xl p-2.5 text-center">
                      <p className="text-[9px] font-bold text-slate-500">ইনভেস্ট</p>
                      <p className="text-xs sm:text-sm font-black text-slate-800">{formatBnTaka(inv.investedAmount)}</p>
                    </div>
                    <div className="bg-emerald-50/70 rounded-2xl p-2.5 text-center">
                      <p className="text-[9px] font-bold text-emerald-700">পেয়েছি</p>
                      <p className="text-xs sm:text-sm font-black text-emerald-700">{formatBnTaka(inv.receivedAmount)}</p>
                    </div>
                    <div
                      className={`rounded-2xl p-2.5 text-center ${
                        isProfit ? 'bg-teal-50' : 'bg-rose-50'
                      }`}
                    >
                      <p className={`text-[9px] font-bold ${isProfit ? 'text-teal-700' : 'text-rose-600'}`}>
                        {isProfit ? 'লাভ' : 'বাকি'}
                      </p>
                      <p className={`text-xs sm:text-sm font-black ${isProfit ? 'text-teal-700' : 'text-rose-600'}`}>
                        {inv.profitLoss > 0 ? '+' : inv.profitLoss < 0 ? '-' : ''}
                        {formatBnTaka(inv.profitLoss)}
                      </p>
                    </div>
                  </div>

                  {/* Recovery Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] font-bold text-slate-500">
                      <span>পুঁজি উত্তোলন: {toBnNum(inv.recoveryPercent.toFixed(1))}%</span>
                      <span className={isProfit ? 'text-emerald-600' : 'text-slate-500'}>
                        ROI: {inv.roiPercent > 0 ? '+' : ''}{toBnNum(inv.roiPercent.toFixed(1))}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          inv.profitLoss > 0 ? 'bg-emerald-500' : 'bg-[#0A7756]'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, inv.recoveryPercent))}%` }}
                      />
                    </div>
                  </div>

                  {inv.notes && (
                    <p className="text-[11px] text-slate-600 bg-slate-50 rounded-xl px-3 py-1.5 border border-slate-100">
                      📝 {inv.notes}
                    </p>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => openTxModal(inv, 'return')}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-[#0A7756] hover:bg-emerald-700 text-white text-[11px] font-bold transition cursor-pointer"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" />
                      <span>টাকা পেয়েছি</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openTxModal(inv, 'invest')}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold transition cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>আরও ইনভেস্ট</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : inv._id)}
                      className="inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer"
                    >
                      <span>ইতিহাস ({toBnNum(inv.transactions?.length || 0)})</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Expandable History */}
                  {isExpanded && (
                    <div className="bg-slate-50 rounded-2xl p-3 border border-slate-100 space-y-2">
                      {!inv.transactions || inv.transactions.length === 0 ? (
                        <p className="text-[11px] text-slate-400 text-center">কোনো লেনদেনের ইতিহাস নেই</p>
                      ) : (
                        [...inv.transactions].reverse().map((tx, idx) => (
                          <div
                            key={tx._id || idx}
                            className="flex items-center justify-between text-[11px] border-b border-slate-200/60 last:border-b-0 pb-1.5 last:pb-0"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded-md font-bold text-[9px] shrink-0 ${
                                  tx.type === 'return'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-blue-100 text-blue-700'
                                }`}
                              >
                                {tx.type === 'return' ? 'প্রাপ্ত' : 'ইনভেস্ট'}
                              </span>
                              <span className="text-slate-600 truncate">
                                {tx.note || (tx.type === 'return' ? 'প্রাপ্ত টাকা / লাভ' : 'বিনিয়োগ')}
                              </span>
                            </div>
                            <div className="text-right shrink-0 ml-2">
                              <span
                                className={`font-black ${
                                  tx.type === 'return' ? 'text-emerald-700' : 'text-slate-800'
                                }`}
                              >
                                {tx.type === 'return' ? '+' : '-'}{formatBnTaka(tx.amount)}
                              </span>
                              <p className="text-[9px] text-slate-400">
                                {tx.date ? new Date(tx.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : ''}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* WhatsApp Tip Card */}
        <div className="bg-gradient-to-r from-emerald-50 to-teal-50 rounded-2xl p-4 border border-emerald-200/70 space-y-1.5">
          <div className="flex items-center gap-1.5 text-emerald-800 font-black text-xs">
            <MessageCircle className="w-4 h-4" />
            <span>WhatsApp থেকেই সরাসরি হিসাব রাখুন</span>
          </div>
          <ul className="text-[11px] text-emerald-900/80 space-y-1 list-disc list-inside">
            <li>ইনভেস্ট যোগ করতে: <span className="font-bold">"দোকানে ৫০০০০ টাকা ইনভেস্ট করেছি"</span></li>
            <li>প্রাপ্ত টাকা/লাভ যোগ করতে: <span className="font-bold">"দোকান থেকে ১৫০০০ টাকা পাইছি"</span></li>
            <li>মোট লাভ-ক্ষতি দেখতে: <span className="font-bold">"ইনভেস্টমেন্টে কত লাভ হয়েছে?"</span></li>
          </ul>
        </div>
      </div>

      {/* Add Investment Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">নতুন ইনভেস্টমেন্ট যোগ করুন</h2>
              <button type="button" onClick={() => setIsAddOpen(false)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleAddSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">ইনভেস্টমেন্টের নাম *</label>
                <input
                  type="text"
                  required
                  value={addTitle}
                  onChange={(e) => setAddTitle(e.target.value)}
                  placeholder="যেমন: দোকান ইনভেস্টমেন্ট, শেয়ার মার্কেট"
                  className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ক্যাটাগরি</label>
                  <select
                    value={addCategory}
                    onChange={(e) => setAddCategory(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.icon} {c.nameBn}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">শুরুর তারিখ</label>
                  <input
                    type="date"
                    value={addDate}
                    onChange={(e) => setAddDate(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ইনভেস্ট টাকা (৳) *</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={addAmount}
                    onChange={(e) => setAddAmount(e.target.value)}
                    placeholder="50000"
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ইতিমধ্যে পেয়েছেন (৳)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={addReceived}
                    onChange={(e) => setAddReceived(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">নোট (ঐচ্ছিক)</label>
                <textarea
                  rows={2}
                  value={addNotes}
                  onChange={(e) => setAddNotes(e.target.value)}
                  placeholder="পার্টনার বা চুক্তির বিবরণ..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={addSubmitting}
                className="w-full py-3 rounded-2xl bg-[#0A7756] hover:bg-emerald-700 text-white font-bold text-xs shadow-sm disabled:opacity-50 cursor-pointer"
              >
                {addSubmitting ? 'সেভ হচ্ছে...' : 'ইনভেস্টমেন্ট সেভ করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Record Return / Top-Up Modal */}
      {txTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-black text-slate-900">
                {txType === 'return' ? '➕ প্রাপ্ত টাকা / লাভ যোগ করুন' : '💸 অতিরিক্ত ইনভেস্ট যোগ করুন'}
              </h2>
              <button type="button" onClick={() => setTxTarget(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <p className="text-xs font-bold text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
              {txTarget.title}
            </p>
            <form onSubmit={handleTxSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">টাকার পরিমাণ (৳) *</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  autoFocus
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="যেমন: 15000"
                  className="w-full px-3 py-2.5 text-sm font-bold border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">নোট (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder={txType === 'return' ? 'যেমন: ডিসেম্বর মাসের প্রফিট' : 'যেমন: নতুন মালামাল কেনা'}
                  className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>
              <button
                type="submit"
                disabled={txSubmitting}
                className={`w-full py-3 rounded-2xl text-white font-bold text-xs shadow-sm disabled:opacity-50 cursor-pointer ${
                  txType === 'return' ? 'bg-[#0A7756] hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {txSubmitting ? 'আপডেট হচ্ছে...' : 'সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Investment Modal */}
      {editingInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-slate-900">ইনভেস্টমেন্ট এডিট করুন</h2>
              <button type="button" onClick={() => setEditingInv(null)} className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">নাম *</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ক্যাটাগরি</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.icon} {c.nameBn}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">অবস্থা</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as 'active' | 'closed')}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    <option value="active">চলমান (Active)</option>
                    <option value="closed">সম্পন্ন (Closed)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">মোট ইনভেস্ট (৳)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editInvested}
                    onChange={(e) => setEditInvested(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">মোট পেয়েছি (৳)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editReceived}
                    onChange={(e) => setEditReceived(e.target.value)}
                    className="w-full px-3 py-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">নোট</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 resize-none"
                />
              </div>
              <button
                type="submit"
                disabled={editSubmitting}
                className="w-full py-3 rounded-2xl bg-[#0A7756] hover:bg-emerald-700 text-white font-bold text-xs shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{editSubmitting ? 'আপডেট হচ্ছে...' : 'পরিবর্তন সেভ করুন'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
