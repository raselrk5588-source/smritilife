import { useState, useEffect } from 'react';
import { Users, FileText, Bell, Gift, Activity, ShieldCheck, CheckCircle, XCircle, Clock, AlertTriangle, Search, LayoutDashboard, LogOut, Filter, TrendingUp, DollarSign, Calendar, MessageSquare, Plus, Trash2, Edit3, Settings, Star, AlertCircle, Brain, Wrench, Power, ExternalLink, RefreshCw, Menu, X, Globe, Eye, Smartphone, Laptop, Tablet, ArrowUpRight, ChevronRight, BarChart3, Compass, Volume2 } from 'lucide-react';
import { fetchWithAuth } from '../utils/api';
import toast from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import AdminVoiceAudioTab from '../components/AdminVoiceAudioTab';

interface VisitorSummary {
  totalPageViews: number;
  uniqueVisitors: number;
  totalSessions: number;
  todayPageViews: number;
  todayUniqueVisitors: number;
  todaySessions: number;
}

interface DailyVisitorStat {
  date: string;
  pageViews: number;
  uniqueVisitors: number;
  sessions: number;
}

interface DeviceStat {
  device: string;
  count: number;
  percentage: number;
}

interface TopPageStat {
  path: string;
  views: number;
  uniqueVisitors: number;
}

interface TopReferrerStat {
  referrer: string;
  count: number;
}

interface RecentVisitLog {
  _id: string;
  visitorId: string;
  path: string;
  pageTitle?: string;
  device: string;
  browser: string;
  os: string;
  ip: string;
  dateStr: string;
  createdAt: string;
  isUniqueDailyVisit: boolean;
}

interface VisitorAnalyticsData {
  summary: VisitorSummary;
  period: string;
  startDate: string;
  endDate: string;
  dailyStats: DailyVisitorStat[];
  deviceBreakdown: DeviceStat[];
  topPages: TopPageStat[];
  topReferrers: TopReferrerStat[];
  recentVisits: RecentVisitLog[];
}

interface SystemLog {
  _id: string;
  type: string;
  status: string;
  message: string;
  createdAt: string;
}

interface AnalyticsData {
  totalUsers: number;
  activeSubscribers: number;
  inactiveSubscribers: number;
  totalNotes: number;
  totalActivities: number;
  totalReminders: number;
  totalWishes: number;
  recentLogs: SystemLog[];
}

interface UserData {
  _id: string;
  name: string;
  mobile: string;
  email: string;
  isSubscribed: boolean;
  createdAt: string;
  lastActiveAt?: string;
  lastWhatsAppAt?: string;
  lastWebActiveAt?: string;
  whatsappMessageCount?: number;
  trialStartDate?: string;
  trialEndDate?: string;
  accessStatus?: 'PRO' | 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'UNSUBSCRIBED';
  isTrialActive?: boolean;
  isTrialExpired?: boolean;
  trialRemainingHours?: number;
  usageSummary?: {
    reminders: number;
    notes: number;
    expenses: number;
    activeDays: number;
    whatsappMessages: number;
    webVisits: number;
  };
}

interface UserActivityReport {
  user: {
    _id: string;
    name: string;
    mobile?: string;
    whatsapp?: string;
    createdAt: string;
    trialStartDate?: string;
    trialEndDate?: string;
    isSubscribed: boolean;
    lastActiveAt?: string;
    lastWhatsAppAt?: string;
    lastWebActiveAt?: string;
    accessStatus: 'PRO' | 'TRIAL_ACTIVE' | 'TRIAL_EXPIRED' | 'UNSUBSCRIBED';
    accessMessage: string;
    trialRemainingHours: number;
    trialRemainingDays: number;
  };
  counts: {
    whatsappMessages: number;
    webVisits: number;
    activeDays: number;
    reminders: number;
    notes: number;
    expenses: number;
    incomes: number;
    debts: number;
    wishes: number;
    documents: number;
    investments: number;
  };
  dailyLogs: Array<{
    dateStr: string;
    whatsappCount: number;
    webCount: number;
    lastWhatsAppAt?: string;
    lastWebAt?: string;
  }>;
  recentMessages: Array<{
    text: string;
    at: string;
    dateStr: string;
  }>;
  recentActions: Array<{
    kind: string;
    title: string;
    at: string;
  }>;
}

interface WishTemplate {
  _id: string;
  name: string;
  category: string;
  content: string;
  type: string;
}

interface SystemSettings {
  openaiApiKey: string;
  geminiApiKey: string;
  whatsappApiToken: string;
  twilioAccountSid: string;
  twilioPhoneNumber: string;
  smsGatewayKey: string;
  freeUserReminderLimit: number;
  proUserReminderLimit: number;
  bdappsApiKey?: string;
  bdappsApiSecret?: string;
  bdappsRedirectUrl?: string;
  subscriptionFee?: number;
  isTrialEnabled?: boolean;
  trialDays?: number;
  isMaintenanceMode?: boolean;
  maintenanceTitle?: string;
  maintenanceMessage?: string;
  maintenanceEstimatedTime?: string;
}

interface AggregateStats {
  total: number;
  byStatus: Record<string, number>;
  byCategory?: Record<string, number>;
  byMethod?: Record<string, number>;
}

interface ErrorLogData {
  _id: string;
  source: string;
  message: string;
  stack: string;
  path: string;
  createdAt: string;
  userId?: { name: string; mobile: string };
}

interface AITrainingRuleData {
  _id: string;
  rule: string;
  exampleInput?: string;
  exampleOutput?: string;
  category?: string;
  addedBy?: string;
  isActive: boolean;
  createdAt: string;
}

export default function AdminDashboard() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [users, setUsers] = useState<UserData[]>([]);
  const [templates, setTemplates] = useState<WishTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [reminderStats, setReminderStats] = useState<AggregateStats>({ total: 0, byStatus: {}, byCategory: {} });
  const [wishStats, setWishStats] = useState<AggregateStats>({ total: 0, byStatus: {}, byMethod: {} });
  const [settings, setSettings] = useState<SystemSettings>({
    openaiApiKey: '', geminiApiKey: '', whatsappApiToken: '', twilioAccountSid: '', twilioPhoneNumber: '', smsGatewayKey: '', freeUserReminderLimit: 5, proUserReminderLimit: 100,
    bdappsApiKey: '', bdappsApiSecret: '', bdappsRedirectUrl: '', subscriptionFee: 190,
    isTrialEnabled: true,
    trialDays: 3,
    isMaintenanceMode: false,
    maintenanceTitle: 'SmritiLive • সিস্টেম আপডেট চলছে',
    maintenanceMessage: 'SmritiLive-কে আরও দ্রুত ও উন্নত করতে বর্তমানে সিস্টেম আপগ্রেডের কাজ চলছে। খুব শীঘ্রই আমরা আবার পুরোদমে ফিরে আসছি। আপনার সাময়িক অসুবিধার জন্য আন্তরিকভাবে দুঃখিত।',
    maintenanceEstimatedTime: '১৫-২০ মিনিট'
  });
  const [errorLogs, setErrorLogs] = useState<ErrorLogData[]>([]);
  const [trainingRules, setTrainingRules] = useState<AITrainingRuleData[]>([]);
  const [newRuleInput, setNewRuleInput] = useState('');
  const [newRuleExample, setNewRuleExample] = useState('');
  
  // Tabs: 'dashboard', 'visitors', 'users', 'logs', 'revenue', 'templates', 'reminders', 'voiceCalls', 'wishes', 'settings', 'errors', 'training'
  const [activeTab, setActiveTab] = useState<'dashboard' | 'visitors' | 'users' | 'logs' | 'revenue' | 'templates' | 'reminders' | 'voiceCalls' | 'wishes' | 'settings' | 'errors' | 'training'>('dashboard');

  // Visitor Analytics State
  const [visitorData, setVisitorData] = useState<VisitorAnalyticsData | null>(null);
  const [visitorPeriod, setVisitorPeriod] = useState<'today' | 'week' | 'month' | 'custom'>('month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [loadingVisitors, setLoadingVisitors] = useState(false);

  // Search & Filter states
  const [userSearchTerm, setUserSearchTerm] = useState('');
  const [userFilterStatus, setUserFilterStatus] = useState<'ALL' | 'TRIAL' | 'SUBSCRIBED' | 'UNSUBSCRIBED'>('ALL');
  const [logSearchTerm, setLogSearchTerm] = useState('');

  // User Activity Report Modal State
  const [selectedUserReport, setSelectedUserReport] = useState<UserActivityReport | null>(null);
  const [loadingUserReport, setLoadingUserReport] = useState(false);

  const handleOpenUserReport = async (userId: string) => {
    try {
      setLoadingUserReport(true);
      setSelectedUserReport(null);
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/users/${userId}/report`, {
        headers: { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}` }
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success && json.report) {
        setSelectedUserReport(json.report);
      } else {
        toast.error(json.message || 'ইউজারের রিপোর্ট লোড করা যায়নি');
      }
    } catch {
      toast.error('রিপোর্ট লোড করতে সমস্যা হয়েছে');
    } finally {
      setLoadingUserReport(false);
    }
  };

  // Mobile Drawer State
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const handleTabSelect = (tab: any) => {
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
  };

  // Template Modal State
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<WishTemplate | null>(null);
  const [tempFormData, setTempFormData] = useState({ name: '', category: '', content: '', type: 'Text' });

  // Demo User Modal State
  const [showDemoUserModal, setShowDemoUserModal] = useState(false);
  const [demoForm, setDemoForm] = useState({ mobile: '', name: 'Demo Tester' });
  const [isSubmittingDemo, setIsSubmittingDemo] = useState(false);

  const handleCreateDemoUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoForm.mobile.trim()) {
      toast.error('মোবাইল নম্বর লিখুন');
      return;
    }
    try {
      setIsSubmittingDemo(true);
      const headers = {
        'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
        'Content-Type': 'application/json'
      };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/users/create-demo`, {
        method: 'POST',
        headers,
        body: JSON.stringify(demoForm)
      });
      const resData = await res.json();
      if (res.ok && resData.success) {
        toast.success(resData.message || 'ডেমো ইউজার সক্রিয় হয়েছে!');
        setShowDemoUserModal(false);
        setDemoForm({ mobile: '', name: 'Demo Tester' });
        // Refresh users list
        const usersRes = await fetch(`${import.meta.env.VITE_API_URL}/admin/users`, { headers });
        if (usersRes.ok) {
          const uData = await usersRes.json();
          setUsers(uData.users);
        }
      } else {
        toast.error(resData.message || 'ব্যর্থ হয়েছে');
      }
    } catch (err: any) {
      toast.error(err.message || 'সার্ভার এরর');
    } finally {
      setIsSubmittingDemo(false);
    }
  };

  const navigate = useNavigate();

  useEffect(() => {
    // Check if admin is logged in
    if (!localStorage.getItem('adminToken')) {
      navigate('/admin/login');
      return;
    }

    const fetchData = async () => {
      try {
        const headers = { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' };
        const [analyticsRes, usersRes, templatesRes, settingsRes, remindersRes, wishesRes, errorsRes, trainingRes] = await Promise.all([
          fetch(`${import.meta.env.VITE_API_URL}/admin/analytics`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/users`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/templates`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/settings`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/reminders`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/wishes`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/errors`, { headers }),
          fetch(`${import.meta.env.VITE_API_URL}/admin/training-rules`, { headers })
        ]);
        
        if (analyticsRes.status === 401 || analyticsRes.status === 403) {
          localStorage.removeItem('adminToken');
          navigate('/admin/login');
          return;
        }

        const analyticsJson = await analyticsRes.json();
        const usersJson = await usersRes.json();
        const templatesJson = await templatesRes.json();
        const settingsJson = await settingsRes.json();
        const remindersJson = await remindersRes.json();
        const wishesJson = await wishesRes.json();
        const errorsJson = await errorsRes.json();
        const trainingJson = await trainingRes.json();
        
        if (analyticsJson.success) setData(analyticsJson.data);
        if (usersJson.success) setUsers(usersJson.users);
        if (templatesJson.success) setTemplates(templatesJson.templates);
        if (settingsJson.success) setSettings(settingsJson.settings);
        if (remindersJson.success && remindersJson.stats) setReminderStats(remindersJson.stats);
        if (wishesJson.success && wishesJson.stats) setWishStats(wishesJson.stats);
        if (errorsJson.success) setErrorLogs(errorsJson.errors);
        if (trainingJson.success) setTrainingRules(trainingJson.rules);
        
        // Fetch visitor analytics concurrently
        fetchVisitorAnalytics('month');
      } catch (error) {
        console.error('Failed to fetch admin data', error);
        toast.error(`Error loading analytics: ${error}`);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const fetchVisitorAnalytics = async (period: 'today' | 'week' | 'month' | 'custom' = visitorPeriod, start = customStartDate, end = customEndDate) => {
    try {
      setLoadingVisitors(true);
      const headers = { 
        'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 
        'Content-Type': 'application/json' 
      };
      let url = `${import.meta.env.VITE_API_URL}/admin/visitor-analytics?period=${period}`;
      if (period === 'custom') {
        if (start) url += `&startDate=${start}`;
        if (end) url += `&endDate=${end}`;
      }
      const res = await fetch(url, { headers });
      const json = await res.json();
      if (json.success) {
        setVisitorData(json.data);
      }
    } catch (err: any) {
      console.error('Error loading visitor analytics:', err);
    } finally {
      setLoadingVisitors(false);
    }
  };

  const formatBnDateRange = (startStr: string, endStr: string) => {
    if (!startStr || !endStr) return '';
    try {
      const parseDate = (s: string) => {
        const [y, m, d] = s.split('-').map(Number);
        return new Date(y, m - 1, d);
      };
      const sDate = parseDate(startStr);
      const eDate = parseDate(endStr);
      
      if (startStr === endStr) {
        return eDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' });
      }
      const sFormatted = sDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
      const eFormatted = eDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' });
      return `${sFormatted} – ${eFormatted}`;
    } catch (e) {
      return `${startStr} থেকে ${endStr}`;
    }
  };

  const handleAddTrainingRule = async () => {
    if (!newRuleInput.trim()) {
      toast.error('নিয়মটি লিখুন');
      return;
    }
    try {
      const headers = { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/training-rules`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          rule: newRuleInput.trim(),
          exampleInput: newRuleExample.trim()
        })
      });
      const json = await res.json();
      if (json.success) {
        setTrainingRules([json.rule, ...trainingRules]);
        setNewRuleInput('');
        setNewRuleExample('');
        toast.success('🧠 AI সফলভাবে নতুন নিয়ম শিখে নিয়েছে!');
      } else {
        toast.error(json.message || 'ব্যর্থ হয়েছে');
      }
    } catch (err: any) {
      toast.error('Error adding rule');
    }
  };

  const handleDeleteTrainingRule = async (id: string) => {
    try {
      const headers = { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/training-rules/${id}`, {
        method: 'DELETE',
        headers
      });
      const json = await res.json();
      if (json.success) {
        setTrainingRules(trainingRules.filter(r => r._id !== id));
        toast.success('নিয়ম মুছে ফেলা হয়েছে');
      }
    } catch (err) {
      toast.error('Error deleting rule');
    }
  };

  const handleToggleTrainingRule = async (ruleItem: AITrainingRuleData) => {
    try {
      const headers = { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/training-rules/${ruleItem._id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ isActive: !ruleItem.isActive })
      });
      const json = await res.json();
      if (json.success) {
        setTrainingRules(trainingRules.map(r => r._id === ruleItem._id ? json.rule : r));
        toast.success(json.rule.isActive ? 'নিয়ম চালু করা হয়েছে' : 'নিয়ম বন্ধ করা হয়েছে');
      }
    } catch (err) {
      toast.error('Error updating rule');
    }
  };

  const handleToggleSubscription = async (userId: string, currentStatus: boolean) => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/users/${userId}/subscribe`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' }
      });
      const result = await res.json();
      
      if (result.success) {
        setUsers(users.map(u => u._id === userId ? { ...u, isSubscribed: result.isSubscribed } : u));
        setData(prev => prev ? {
          ...prev,
          activeSubscribers: prev.activeSubscribers + (result.isSubscribed ? 1 : -1),
          inactiveSubscribers: prev.inactiveSubscribers + (result.isSubscribed ? -1 : 1)
        } : prev);
        toast.success(`ইউজারের সাবস্ক্রিপশন ${result.isSubscribed ? 'চালু' : 'বন্ধ'} করা হয়েছে`);
      }
    } catch (e) {
      toast.error('Failed to update subscription');
    }
  };

  const handleDeleteUser = async (userId: string, userName: string, userMobile?: string) => {
    const confirmMessage = `আপনি কি নিশ্চিত যে ইউজার "${userName}" (${userMobile || 'নম্বর নেই'}) কে সম্পূর্ণ মুছে ফেলতে চান?\n\n⚠️ মুছে ফেললে ইউজারের অ্যাকাউন্ট ও সাবস্ক্রিপশন বাতিল হয়ে যাবে এবং পুনরায় সাবস্ক্রিপশন (১৯০ টাকা) ছাড়া অ্যাপে আর প্রবেশ করতে পারবেন না।`;
    if (!window.confirm(confirmMessage)) return;

    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/users/${userId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}` }
      });
      const result = await res.json();
      if (result.success) {
        const deletedUser = users.find(u => u._id === userId);
        setUsers(users.filter(u => u._id !== userId));
        setData(prev => prev ? {
          ...prev,
          totalUsers: Math.max(0, prev.totalUsers - 1),
          activeSubscribers: deletedUser?.isSubscribed ? Math.max(0, prev.activeSubscribers - 1) : prev.activeSubscribers,
          inactiveSubscribers: !deletedUser?.isSubscribed ? Math.max(0, prev.inactiveSubscribers - 1) : prev.inactiveSubscribers,
        } : prev);
        toast.success(result.message || 'ইউজার সফলভাবে মুছে ফেলা হয়েছে।');
      } else {
        toast.error(result.message || 'ইউজার মুছতে ব্যর্থ হয়েছে।');
      }
    } catch (e) {
      toast.error('সার্ভারের সাথে সংযোগ করা সম্ভব হয়নি।');
    }
  };

  const handleSaveTemplate = async () => {
    try {
      const url = editingTemplate 
        ? `${import.meta.env.VITE_API_URL}/admin/templates/${editingTemplate._id}` 
        : `${import.meta.env.VITE_API_URL}/admin/templates`;
      
      const method = editingTemplate ? 'PUT' : 'POST';
      
      const res = await fetch(url, {
        method,
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
        },
        body: JSON.stringify(tempFormData)
      });
      
      const result = await res.json();
      if (result.success) {
        if (editingTemplate) {
          setTemplates(templates.map(t => t._id === editingTemplate._id ? result.template : t));
          toast.success('টেমপ্লেট আপডেট করা হয়েছে');
        } else {
          setTemplates([result.template, ...templates]);
          toast.success('নতুন টেমপ্লেট যোগ করা হয়েছে');
        }
        setShowTemplateModal(false);
      }
    } catch (e) {
      toast.error('Failed to save template');
    }
  };

  const handleSaveSettings = async () => {
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/settings`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
        },
        body: JSON.stringify(settings)
      });
      const result = await res.json();
      if (result.success) {
        toast.success('সিস্টেম সেটিংস সফলভাবে আপডেট হয়েছে');
      }
    } catch (e) {
      toast.error('Failed to save settings');
    }
  };

  const handleToggleMaintenance = async (turnOn: boolean) => {
    try {
      const updated = {
        ...settings,
        isMaintenanceMode: turnOn
      };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
        },
        body: JSON.stringify(updated)
      });
      const result = await res.json();
      if (result.success) {
        setSettings(updated);
        if (turnOn) {
          toast.success('⚠️ মেইনটেন্যান্স মোড চালু করা হয়েছে। সাধারণ ইউজাররা এখন Under Maintenance স্ক্রিন দেখতে পাবে।', { duration: 5000 });
        } else {
          toast.success('✅ মেইনটেন্যান্স মোড বন্ধ করা হয়েছে। সিস্টেম এখন সাধারণ ব্যবহারকারীদের জন্য পুরোদমে লাইভ!', { duration: 5000 });
        }
      }
    } catch (e) {
      toast.error('মেইনটেন্যান্স স্ট্যাটাস পরিবর্তন ব্যর্থ হয়েছে');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('adminToken');
    toast.success('অ্যাডমিন প্যানেল থেকে লগআউট করা হয়েছে');
    navigate('/admin/login');
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!window.confirm('আপনি কি নিশ্চিত যে এই টেমপ্লেটটি মুছতে চান?')) return;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/admin/templates/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('adminToken')}`, 'Content-Type': 'application/json' }
      });
      const result = await res.json();
      if (result.success) {
        setTemplates(templates.filter(t => t._id !== id));
        toast.success('টেমপ্লেট মুছে ফেলা হয়েছে');
      }
    } catch (e) {
      toast.error('Failed to delete template');
    }
  };


  // Filtered Data
  const filteredUsers = users.filter(u => {
    const matchesSearch = u.name?.toLowerCase().includes(userSearchTerm.toLowerCase()) || u.mobile?.includes(userSearchTerm);
    const matchesFilter =
      userFilterStatus === 'ALL' ? true :
      userFilterStatus === 'TRIAL' ? (u.accessStatus === 'TRIAL_ACTIVE' || u.accessStatus === 'TRIAL_EXPIRED' || Boolean(u.trialEndDate)) :
      userFilterStatus === 'SUBSCRIBED' ? u.isSubscribed === true :
      u.isSubscribed === false;
    return matchesSearch && matchesFilter;
  });

  const filteredLogs = data?.recentLogs?.filter(log => 
    log.message?.toLowerCase().includes(logSearchTerm.toLowerCase()) || 
    log.type?.toLowerCase().includes(logSearchTerm.toLowerCase())
  ) || [];

  // Calculate Revenue and Growth Metrics
  const now = new Date();
  
  const dailyUsers = users.filter(u => {
    const d = new Date(u.createdAt);
    return d.toDateString() === now.toDateString();
  }).length;
  
  const monthlyUsers = users.filter(u => {
    const d = new Date(u.createdAt);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  
  const yearlyUsers = users.filter(u => {
    const d = new Date(u.createdAt);
    return d.getFullYear() === now.getFullYear();
  }).length;

  const subscriptionFee = 500; // Assuming 500 BDT per year
  const totalRevenue = (data?.activeSubscribers || 0) * subscriptionFee;
  const expectedMonthlyRevenue = Math.round(totalRevenue / 12);

  if (loading) return (
    <div className="flex justify-center items-center min-h-screen bg-slate-50">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0A7756]"></div>
    </div>
  );
  
  if (!data) return <div className="text-red-500 text-center p-10">Failed to load analytics data.</div>;

  const navItems = [
    { id: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    { id: 'visitors', label: 'ভিজিটর রিপোর্ট', icon: Globe, count: visitorData?.summary?.todayUniqueVisitors !== undefined ? visitorData.summary.todayUniqueVisitors : undefined, badge: 'Live', badgeColor: 'bg-emerald-500 text-white font-extrabold' },
    { id: 'users', label: 'ইউজার লিস্ট', icon: Users, count: data.totalUsers },
    { id: 'revenue', label: 'গ্রোথ ও রেভিনিউ', icon: TrendingUp },
    { id: 'templates', label: 'উইশ টেমপ্লেট', icon: MessageSquare },
    { id: 'logs', label: 'সিস্টেম লগস', icon: Activity },
    { id: 'reminders', label: 'রিমাইন্ডার', icon: Bell },
    { id: 'voiceCalls', label: 'ভয়েস কল অডিও', icon: Volume2 },
    { id: 'wishes', label: 'উইশ কার্ড', icon: Star },
    { id: 'settings', label: 'সিস্টেম সেটিংস', icon: Settings, badge: settings.isMaintenanceMode ? 'ON' : undefined, badgeColor: 'bg-amber-500 text-slate-950 animate-pulse' },
    { id: 'training', label: 'AI Rules', icon: Brain, count: trainingRules.length, isPurple: true },
    { id: 'errors', label: 'এরর লগস', icon: AlertCircle, count: errorLogs.length, isRed: true }
  ];

  const currentTab = navItems.find(item => item.id === activeTab) || navItems[0];

  return (
    <div className="bg-[#f6f8f9] min-h-screen font-sans flex flex-col md:flex-row relative">

      {/* Mobile Top App Bar */}
      <header className="md:hidden sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between text-white shadow-lg">
        <div className="flex items-center gap-2.5">
          <button 
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-2 -ml-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 transition text-white"
            aria-label="Toggle navigation menu"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5 text-emerald-400" /> : <Menu className="w-5 h-5 text-white" />}
          </button>
          <div className="flex items-center gap-2">
            <div className="bg-[#0A7756] p-1.5 rounded-lg shadow-sm">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <span className="font-bold text-sm tracking-wide block leading-tight">স্মৃতি অ্যাডমিন</span>
              <span className="text-[10px] text-emerald-400 font-bold leading-none">
                {currentTab.label}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link 
            to="/app" 
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-300 text-xs font-semibold flex items-center gap-1 transition"
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>অ্যাপ</span>
          </Link>
          <button 
            onClick={handleLogout} 
            className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 transition"
            title="লগআউট"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile Horizontal Quick-Scroll Tabs */}
      <div className="md:hidden flex items-center gap-1.5 overflow-x-auto py-2.5 px-3 bg-slate-900/90 border-b border-white/5 sticky top-[53px] z-30 shadow-sm [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:none">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => handleTabSelect(item.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all shrink-0 ${
                isActive 
                  ? item.isPurple ? 'bg-purple-600 text-white shadow-md' : item.isRed ? 'bg-red-600 text-white shadow-md' : 'bg-[#0A7756] text-white shadow-md'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
              {item.count !== undefined && item.count > 0 && (
                <span className={`text-[9px] px-1.5 py-0.2 rounded-full ${isActive ? 'bg-white/20' : 'bg-white/10'}`}>
                  {item.count}
                </span>
              )}
              {item.badge && (
                <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-black ${item.badgeColor || 'bg-amber-500 text-slate-950'}`}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Mobile Slide-Over Backdrop */}
      {isMobileMenuOpen && (
        <div 
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-40 md:hidden transition-opacity duration-300"
        />
      )}

      {/* Sidebar (Slide-in Drawer on mobile, Static on desktop) */}
      <aside className={`
        fixed md:static inset-y-0 left-0 z-50
        w-[280px] sm:w-72 md:w-64
        bg-slate-900 text-white flex flex-col shadow-2xl
        transition-transform duration-300 ease-in-out
        ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        h-full md:min-h-screen
      `}>
        <div className="absolute inset-0 z-0 bg-cover opacity-10 pointer-events-none" style={{ backgroundImage: "url('/theme-bg.png')", backgroundPosition: "center" }}></div>
        
        {/* Drawer Header with Close Button for Mobile */}
        <div className="relative z-10 p-5 pt-6 md:pt-8 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-white/20 p-2 rounded-xl backdrop-blur-sm">
              <ShieldCheck className="w-6 h-6 text-[#0A7756]" />
            </div>
            <div>
              <h1 className="text-lg md:text-xl font-bold tracking-wide">অ্যাডমিন</h1>
              <p className="text-xs text-white/70 font-medium">কন্ট্রোল প্যানেল</p>
            </div>
          </div>
          <button 
            onClick={() => setIsMobileMenuOpen(false)}
            className="md:hidden p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <nav className="relative z-10 flex-1 px-4 py-5 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            const Icon = item.icon;
            let activeBg = 'bg-[#0A7756] shadow-lg text-white font-bold';
            if (item.isPurple) activeBg = 'bg-purple-600 shadow-lg text-white font-bold';
            if (item.isRed) activeBg = 'bg-red-600 shadow-lg text-white font-bold';

            let hoverBg = 'hover:bg-white/5 text-slate-300 font-medium';
            if (item.isPurple) hoverBg = 'hover:bg-purple-500/10 text-slate-300 hover:text-purple-300 font-medium';
            if (item.isRed) hoverBg = 'hover:bg-red-500/10 text-slate-300 hover:text-red-400 font-medium';

            return (
              <button 
                key={item.id}
                onClick={() => handleTabSelect(item.id)}
                className={`w-full flex items-center justify-between px-4 py-3 rounded-xl transition-all ${isActive ? activeBg : hoverBg}`}
              >
                <div className="flex items-center space-x-3">
                  <Icon className={`w-5 h-5 ${item.isPurple ? 'text-purple-400' : ''}`} />
                  <span>{item.label}</span>
                </div>
                {item.count !== undefined && item.count > 0 && (
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${isActive ? 'bg-white/20' : item.badgeColor || 'bg-white/10'}`}>
                    {item.count}
                  </span>
                )}
                {item.badge && (
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${item.badgeColor || 'bg-amber-500 text-slate-950'}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        
        <div className="relative z-10 p-4 border-t border-white/10 space-y-2">
          <Link to="/app" className="flex items-center space-x-3 px-4 py-3 hover:bg-white/5 text-slate-400 hover:text-white rounded-xl transition-colors w-full text-left font-medium">
            <LayoutDashboard className="w-5 h-5" />
            <span>মূল অ্যাপে ফিরুন</span>
          </Link>
          <button onClick={handleLogout} className="flex items-center space-x-3 px-4 py-3 hover:bg-red-500/10 text-red-400 hover:text-red-300 rounded-xl transition-colors w-full text-left font-bold">
            <LogOut className="w-5 h-5" />
            <span>লগআউট করুন</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-3.5 sm:p-6 lg:p-10 min-h-screen md:h-screen md:overflow-y-auto w-full max-w-full overflow-x-hidden">
        <div className="max-w-6xl mx-auto space-y-6 sm:space-y-8 pb-20">
          
          {/* Global Maintenance Alert Banner */}
          {settings.isMaintenanceMode && (
            <div className="bg-gradient-to-r from-amber-500/15 via-orange-500/15 to-red-500/15 border-2 border-amber-500/40 rounded-3xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl shadow-amber-500/5">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-lg shadow-amber-500/30">
                  <Wrench className="w-6 h-6 animate-spin" style={{ animationDuration: '10s' }} />
                </div>
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-black text-amber-950 text-base sm:text-lg">সিস্টেম মেইনটেন্যান্স মোডে সক্রিয়!</span>
                    <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-amber-500 text-white tracking-wider">ACTIVE</span>
                  </div>
                  <p className="text-xs text-amber-900/80 mt-0.5 font-medium">সাধারণ ইউজাররা এখন Under Maintenance স্ক্রিন দেখতে পাচ্ছেন (কোনো 502 এরর নেই)। আপনি এডমিন প্যানেল থেকে সমস্ত কাজ করতে পারছেন।</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 w-full sm:w-auto shrink-0">
                <button
                  onClick={() => handleToggleMaintenance(false)}
                  className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm px-5 py-3 rounded-xl shadow-md transition active:scale-95 flex items-center justify-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" />
                  মেইনটেন্যান্স বন্ধ করুন (Go Live)
                </button>
                <button
                  onClick={() => setActiveTab('settings')}
                  className="w-full sm:w-auto bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs sm:text-sm px-4 py-3 rounded-xl transition"
                >
                  কনফিগার
                </button>
              </div>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
              <h2 className="text-2xl font-bold text-slate-800 mb-6 flex items-center gap-2">
                <LayoutDashboard className="w-6 h-6 text-[#0A7756]" /> 
                ওভারভিউ
              </h2>
              
              {/* Subscriber & Visitor Overview */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 mb-6 sm:mb-8">
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex items-center justify-between cursor-pointer hover:shadow-md transition-shadow" onClick={() => { setActiveTab('users'); setUserFilterStatus('ALL'); }}>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-500">মোট ইউজার</p>
                    <h3 className="text-xl sm:text-3xl font-extrabold text-slate-800 mt-1">{data.totalUsers}</h3>
                  </div>
                  <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5 sm:w-7 sm:h-7" />
                  </div>
                </div>
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex items-center justify-between cursor-pointer hover:shadow-md transition-shadow" onClick={() => { setActiveTab('users'); setUserFilterStatus('SUBSCRIBED'); }}>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-500">অ্যাক্টিভ সাবস্ক্রাইবার</p>
                    <h3 className="text-xl sm:text-3xl font-extrabold text-slate-800 mt-1">{data.activeSubscribers || 0}</h3>
                  </div>
                  <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-2xl bg-green-50 text-green-600 border border-green-100 flex items-center justify-center shrink-0">
                    <CheckCircle className="w-5 h-5 sm:w-7 sm:h-7" />
                  </div>
                </div>
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex items-center justify-between cursor-pointer hover:shadow-md transition-shadow" onClick={() => { setActiveTab('users'); setUserFilterStatus('UNSUBSCRIBED'); }}>
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-slate-500">ইনঅ্যাক্টিভ</p>
                    <h3 className="text-xl sm:text-3xl font-extrabold text-slate-800 mt-1">{data.inactiveSubscribers || 0}</h3>
                  </div>
                  <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-2xl bg-red-50 text-red-600 border border-red-100 flex items-center justify-center shrink-0">
                    <XCircle className="w-5 h-5 sm:w-7 sm:h-7" />
                  </div>
                </div>
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-emerald-100/80 hover:border-emerald-300 flex items-center justify-between cursor-pointer hover:shadow-md transition-all group" onClick={() => setActiveTab('visitors')}>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs sm:text-sm font-bold text-emerald-800">আজকের ভিজিটর</p>
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    </div>
                    <h3 className="text-xl sm:text-3xl font-extrabold text-slate-800 mt-1">
                      {visitorData?.summary.todayUniqueVisitors ?? 0}
                    </h3>
                    <p className="text-[10px] sm:text-xs font-bold text-emerald-600 mt-0.5 group-hover:underline">
                      {visitorData?.summary.todayPageViews ?? 0} পেজ ভিউ • রিপোর্ট →
                    </p>
                  </div>
                  <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Globe className="w-5 h-5 sm:w-7 sm:h-7" />
                  </div>
                </div>
              </div>

              {/* Content KPIs */}
              <h3 className="text-base sm:text-lg font-bold text-slate-800 mb-3 sm:mb-4">কন্টেন্ট স্ট্যাটিসটিক্স</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-6">
                {[
                  { label: 'মোট নোটস', count: data.totalNotes, icon: FileText, color: 'text-indigo-600', bg: 'bg-indigo-50', border: 'border-indigo-100' },
                  { label: 'রিমাইন্ডার', count: data.totalReminders, icon: Bell, color: 'text-orange-600', bg: 'bg-orange-50', border: 'border-orange-100' },
                  { label: 'উইশ কার্ড', count: data.totalWishes, icon: Gift, color: 'text-pink-600', bg: 'bg-pink-50', border: 'border-pink-100' },
                  { label: 'অ্যাক্টিভিটি', count: data.totalActivities, icon: Activity, color: 'text-teal-600', bg: 'bg-teal-50', border: 'border-teal-100' }
                ].map((item, idx) => (
                  <div key={idx} className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex flex-col items-center text-center">
                    <div className={`w-11 h-11 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center mb-3 sm:mb-4 ${item.bg} ${item.color} ${item.border} border`}>
                      <item.icon className="w-5 h-5 sm:w-7 sm:h-7" />
                    </div>
                    <h3 className="text-xl sm:text-2xl font-extrabold text-slate-800 mb-0.5">{item.count}</h3>
                    <p className="text-xs sm:text-sm font-bold text-slate-500">{item.label}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'visitors' && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
              {/* Header with Title & Refresh */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xl sm:text-2xl md:text-3xl font-black text-slate-800 flex items-center gap-2 truncate">
                    <Globe className="w-6 h-6 sm:w-8 sm:h-8 text-[#0A7756] shrink-0" /> 
                    ভিজিটর ও ট্রাফিক রিপোর্ট
                  </h2>
                  <p className="text-slate-500 font-medium text-xs sm:text-sm mt-0.5 truncate">
                    ওয়েবসাইট ভিজিটর ও ব্যবহারের পরিসংখ্যান
                  </p>
                </div>

                <button
                  onClick={() => fetchVisitorAnalytics(visitorPeriod, customStartDate, customEndDate)}
                  disabled={loadingVisitors}
                  className="px-3 sm:px-4 py-2 sm:py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs rounded-xl shadow-sm transition active:scale-95 flex items-center gap-1.5 shrink-0"
                  title="রিফ্রেশ করুন"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${loadingVisitors ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{loadingVisitors ? 'আপডেট হচ্ছে...' : 'রিফ্রেশ'}</span>
                </button>
              </div>

              {/* Period Filter Card (100% Mobile Responsive, No Cutoff!) */}
              <div className="bg-white rounded-[20px] sm:rounded-[24px] p-3 sm:p-5 shadow-sm border border-slate-100 space-y-3">
                {/* 4-Button Segmented Control (Evenly Distributed, Never Cut Off) */}
                <div className="grid grid-cols-4 gap-1 sm:gap-2 p-1 bg-slate-100/90 rounded-xl sm:rounded-2xl">
                  {[
                    { id: 'today', mobileLabel: 'আজকে', desktopLabel: 'আজকে' },
                    { id: 'week', mobileLabel: '৭ দিন', desktopLabel: 'গত ৭ দিন' },
                    { id: 'month', mobileLabel: '৩০ দিন', desktopLabel: 'গত ৩০ দিন' },
                    { id: 'custom', mobileLabel: 'কাস্টম', desktopLabel: 'কাস্টম রেঞ্জ' },
                  ].map((p) => {
                    const isSel = visitorPeriod === p.id;
                    return (
                      <button
                        key={p.id}
                        onClick={() => {
                          setVisitorPeriod(p.id as any);
                          if (p.id !== 'custom') {
                            fetchVisitorAnalytics(p.id as any);
                          }
                        }}
                        className={`py-2 px-1 sm:px-3 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold text-center transition-all ${
                          isSel
                            ? 'bg-[#0A7756] text-white shadow-md shadow-emerald-700/25 scale-[1.01]'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                        }`}
                      >
                        <span className="sm:hidden">{p.mobileLabel}</span>
                        <span className="hidden sm:inline">{p.desktopLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Date Pickers Sub-Panel (Shows only when 'custom' is active) */}
                {visitorPeriod === 'custom' && (
                  <div className="pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">শুরুর তারিখ</label>
                        <input
                          type="date"
                          value={customStartDate}
                          onChange={(e) => setCustomStartDate(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0A7756]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">শেষের তারিখ</label>
                        <input
                          type="date"
                          value={customEndDate}
                          onChange={(e) => setCustomEndDate(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#0A7756]"
                        />
                      </div>
                      <div>
                        <button
                          onClick={() => fetchVisitorAnalytics('custom', customStartDate, customEndDate)}
                          disabled={loadingVisitors || !customStartDate || !customEndDate}
                          className="w-full py-2 bg-[#0A7756] hover:bg-[#086146] text-white text-xs font-bold rounded-xl transition shadow-sm disabled:opacity-50 active:scale-95 flex items-center justify-center gap-1.5"
                        >
                          <Filter className="w-3.5 h-3.5" />
                          <span>{loadingVisitors ? 'খুঁজছি...' : 'ফিল্টার প্রয়োগ'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Range Info & Live Analytics Badge (Clean Bengali formatting) */}
                {visitorData && (
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-600 font-bold">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>রিপোর্ট: <strong className="text-slate-800 font-extrabold">{formatBnDateRange(visitorData.startDate, visitorData.endDate)}</strong></span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200/80 text-[11px] shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      লাইভ অ্যানালিটিক্স
                    </span>
                  </div>
                )}
              </div>

              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
                {/* 1. Unique Visitors */}
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs sm:text-sm font-bold text-slate-500">ইউনিক ভিজিটর</span>
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-50 text-[#0A7756] border border-emerald-100 flex items-center justify-center">
                      <Users className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-2xl sm:text-4xl font-extrabold text-slate-800 tracking-tight">
                      {visitorData?.summary.uniqueVisitors ?? 0}
                    </h3>
                    <p className="text-[11px] font-bold text-emerald-600 mt-1 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      আজকে: +{visitorData?.summary.todayUniqueVisitors ?? 0} জন
                    </p>
                  </div>
                </div>

                {/* 2. Total Sessions */}
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs sm:text-sm font-bold text-slate-500">মোট সেশন / ভিজিট</span>
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center">
                      <Globe className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-2xl sm:text-4xl font-extrabold text-slate-800 tracking-tight">
                      {visitorData?.summary.totalSessions ?? 0}
                    </h3>
                    <p className="text-[11px] font-bold text-blue-600 mt-1">
                      আজকে: +{visitorData?.summary.todaySessions ?? 0} সেশন
                    </p>
                  </div>
                </div>

                {/* 3. Total Page Views */}
                <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs sm:text-sm font-bold text-slate-500">মোট পেজ ভিউ</span>
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center">
                      <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-2xl sm:text-4xl font-extrabold text-slate-800 tracking-tight">
                      {visitorData?.summary.totalPageViews ?? 0}
                    </h3>
                    <p className="text-[11px] font-bold text-purple-600 mt-1">
                      আজকে: +{visitorData?.summary.todayPageViews ?? 0} ভিউ
                    </p>
                  </div>
                </div>

                {/* 4. Mobile Share */}
                {(() => {
                  const mobileCount = visitorData?.deviceBreakdown.find(d => d.device === 'mobile')?.count || 0;
                  const desktopCount = visitorData?.deviceBreakdown.find(d => d.device === 'desktop')?.count || 0;
                  const total = (visitorData?.summary.totalPageViews) || 1;
                  const mobilePct = Math.round((mobileCount / total) * 100);
                  return (
                    <div className="bg-white p-4 sm:p-6 rounded-[20px] sm:rounded-[24px] shadow-sm border border-slate-100 flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs sm:text-sm font-bold text-slate-500">মোবাইল ট্রাফিক</span>
                        <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center">
                          <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" />
                        </div>
                      </div>
                      <div>
                        <h3 className="text-2xl sm:text-4xl font-extrabold text-slate-800 tracking-tight">
                          {mobilePct}%
                        </h3>
                        <p className="text-[11px] font-bold text-slate-500 mt-1">
                          {mobileCount} মোবাইল • {desktopCount} পিসি
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Interactive Daily Visitors Bar Chart */}
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-5 sm:p-7 shadow-sm border border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-[#0A7756]" />
                      দৈনিক ভিজিটর ও পেজ ভিউ ট্রেন্ড
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">দিনভিত্তিক ইউনিক ভিজিটর ও মোট পেজ ভিউয়ের গ্রাফ</p>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-bold text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-md bg-[#0A7756]"></span> ইউনিক ভিজিটর
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-md bg-indigo-200"></span> পেজ ভিউ
                    </span>
                  </div>
                </div>

                {visitorData && visitorData.dailyStats && visitorData.dailyStats.length > 0 ? (
                  (() => {
                    const maxVal = Math.max(...visitorData.dailyStats.map(d => Math.max(d.pageViews, d.uniqueVisitors, 1)));
                    return (
                      <div className="overflow-x-auto pt-4 pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:none">
                        <div className="min-w-[500px] flex items-end gap-2 sm:gap-3 h-52 px-2 border-b border-slate-100">
                          {visitorData.dailyStats.map((item, idx) => {
                            const visitorHeight = Math.max(8, Math.round((item.uniqueVisitors / maxVal) * 160));
                            const pageViewHeight = Math.max(12, Math.round((item.pageViews / maxVal) * 160));
                            
                            let shortDate = item.date;
                            try {
                              const [y, m, d] = item.date.split('-').map(Number);
                              const dt = new Date(y, m - 1, d);
                              shortDate = dt.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
                            } catch (e) {}

                            return (
                              <div 
                                key={idx} 
                                className="flex-1 flex flex-col items-center justify-end h-full group relative cursor-pointer"
                              >
                                {/* Tooltip on Hover */}
                                <div className="absolute -top-12 z-20 hidden group-hover:flex flex-col items-center bg-slate-900 text-white text-[10px] font-bold py-1.5 px-2.5 rounded-lg shadow-xl pointer-events-none whitespace-nowrap">
                                  <span>{item.date}</span>
                                  <span className="text-emerald-400">ইউনিক: {item.uniqueVisitors} | ভিউ: {item.pageViews}</span>
                                </div>

                                {/* Bars Group */}
                                <div className="w-full max-w-[28px] flex items-end justify-center gap-1">
                                  {/* Unique Visitors Bar */}
                                  <div 
                                    style={{ height: `${visitorHeight}px` }} 
                                    className="w-1/2 bg-[#0A7756] hover:bg-[#086146] rounded-t-md transition-all shadow-sm"
                                    title={`ইউনিক: ${item.uniqueVisitors}`}
                                  ></div>
                                  {/* Page Views Bar */}
                                  <div 
                                    style={{ height: `${pageViewHeight}px` }} 
                                    className="w-1/2 bg-indigo-200 hover:bg-indigo-300 rounded-t-md transition-all"
                                    title={`ভিউ: ${item.pageViews}`}
                                  ></div>
                                </div>

                                {/* X-axis Date Label */}
                                <span className="text-[10px] font-semibold text-slate-500 mt-2 truncate max-w-[45px] text-center">
                                  {shortDate}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="py-12 text-center text-slate-400 font-medium text-xs sm:text-sm bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    নির্বাচিত সময়কালের মধ্যে কোনো ভিজিটর রেকর্ড পাওয়া যায়নি
                  </div>
                )}
              </div>

              {/* Date-wise Detailed Breakdown Table (Desktop & Mobile Cards) */}
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-5 sm:p-7 shadow-sm border border-slate-100">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Calendar className="w-5 h-5 text-[#0A7756]" />
                      তারিখভিত্তিক ভিজিটর পরিসংখ্যান
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">কোন তারিখে কতজন অনন্য ভিজিটর এবং পেজ ভিউ হয়েছে</p>
                  </div>
                  {visitorData?.dailyStats && (
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                      মোট {visitorData.dailyStats.length} দিন
                    </span>
                  )}
                </div>

                {/* Mobile View: Cards Layout */}
                <div className="block md:hidden space-y-3">
                  {visitorData?.dailyStats && visitorData.dailyStats.length > 0 ? (
                    [...visitorData.dailyStats].reverse().map((stat, i) => {
                      let formattedDate = stat.date;
                      try {
                        const [y, m, d] = stat.date.split('-').map(Number);
                        const dt = new Date(y, m - 1, d);
                        formattedDate = dt.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' });
                      } catch (e) {}

                      return (
                        <div key={i} className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 space-y-3 shadow-sm">
                          <div className="flex items-center justify-between border-b border-slate-200/70 pb-2">
                            <span className="font-bold text-slate-800 text-xs sm:text-sm">{formattedDate}</span>
                            <span className="text-[10px] font-mono text-slate-400">{stat.date}</span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-center">
                            <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                              <span className="block text-[10px] font-bold text-slate-400 uppercase">ইউনিক</span>
                              <span className="text-base font-extrabold text-[#0A7756]">{stat.uniqueVisitors}</span>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                              <span className="block text-[10px] font-bold text-slate-400 uppercase">সেশন</span>
                              <span className="text-base font-extrabold text-blue-600">{stat.sessions}</span>
                            </div>
                            <div className="bg-white p-2.5 rounded-xl border border-slate-100">
                              <span className="block text-[10px] font-bold text-slate-400 uppercase">পেজ ভিউ</span>
                              <span className="text-base font-extrabold text-purple-600">{stat.pageViews}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-8 text-slate-400 text-xs font-semibold">কোনো ডাটা পাওয়া যায়নি</div>
                  )}
                </div>

                {/* Desktop View: Clean Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b-2 border-slate-100 text-xs text-slate-400 font-bold uppercase tracking-wider">
                        <th className="pb-4 px-4">তারিখ</th>
                        <th className="pb-4 px-4 text-center">ইউনিক ভিজিটর</th>
                        <th className="pb-4 px-4 text-center">মোট সেশন</th>
                        <th className="pb-4 px-4 text-center">পেজ ভিউ</th>
                        <th className="pb-4 px-4 text-right">গড়ে ভিউ/ইউজার</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {visitorData?.dailyStats && visitorData.dailyStats.length > 0 ? (
                        [...visitorData.dailyStats].reverse().map((stat, i) => {
                          let formattedDate = stat.date;
                          try {
                            const [y, m, d] = stat.date.split('-').map(Number);
                            const dt = new Date(y, m - 1, d);
                            formattedDate = dt.toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
                          } catch (e) {}

                          const avgViews = stat.uniqueVisitors > 0 
                            ? (stat.pageViews / stat.uniqueVisitors).toFixed(1) 
                            : '1.0';

                          return (
                            <tr key={i} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-3.5 px-4 font-bold text-slate-800">
                                <span>{formattedDate}</span>
                                <span className="block text-[10px] font-mono font-medium text-slate-400">{stat.date}</span>
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <span className="inline-flex items-center gap-1 bg-emerald-50 text-[#0A7756] border border-emerald-200/80 px-2.5 py-1 rounded-full font-black text-xs">
                                  {stat.uniqueVisitors} জন
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-center font-bold text-blue-600">
                                {stat.sessions}
                              </td>
                              <td className="py-3.5 px-4 text-center">
                                <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-700 border border-purple-200/80 px-2.5 py-1 rounded-full font-black text-xs">
                                  {stat.pageViews} ভিউ
                                </span>
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-600">
                                {avgViews}x
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400 font-medium">কোনো ডাটা পাওয়া যায়নি</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 2-Column Grid: Device Distribution & Top Pages */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Device Breakdown */}
                <div className="bg-white rounded-[20px] sm:rounded-[32px] p-5 sm:p-7 shadow-sm border border-slate-100 flex flex-col justify-between">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 mb-1">
                      <Smartphone className="w-5 h-5 text-[#0A7756]" />
                      ডিভাইস ও ব্রাউজার বণ্টন
                    </h3>
                    <p className="text-xs text-slate-400 mb-5">কোন ডিভাইস থেকে ইউজাররা সাইট ব্যবহার করছে</p>
                    
                    <div className="space-y-4">
                      {visitorData?.deviceBreakdown && visitorData.deviceBreakdown.length > 0 ? (
                        visitorData.deviceBreakdown.map((item, idx) => {
                          const isMobile = item.device === 'mobile';
                          const isDesktop = item.device === 'desktop';
                          const isTablet = item.device === 'tablet';

                          const label = isMobile ? 'মোবাইল ফোন (Mobile)' : isDesktop ? 'ডেস্কটপ / ল্যাপটপ' : isTablet ? 'ট্যাবলেট (Tablet)' : 'অন্যান্য';
                          const IconComp = isMobile ? Smartphone : isDesktop ? Laptop : Tablet;

                          return (
                            <div key={idx} className="space-y-1.5">
                              <div className="flex items-center justify-between text-xs font-bold">
                                <span className="flex items-center gap-2 text-slate-700">
                                  <IconComp className="w-4 h-4 text-slate-400" />
                                  {label}
                                </span>
                                <span className="text-slate-800 font-mono">{item.percentage}% ({item.count} ভিউ)</span>
                              </div>
                              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                                <div 
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    isMobile ? 'bg-[#0A7756]' : isDesktop ? 'bg-blue-600' : 'bg-purple-600'
                                  }`} 
                                  style={{ width: `${item.percentage}%` }}
                                ></div>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-400 text-center py-6">কোনো ডিভাইস ডাটা নেই</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Top Visited Pages */}
                <div className="bg-white rounded-[20px] sm:rounded-[32px] p-5 sm:p-7 shadow-sm border border-slate-100 flex flex-col justify-between">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2 mb-1">
                      <Compass className="w-5 h-5 text-[#0A7756]" />
                      শীর্ষ পেজসমূহ (Top Visited Pages)
                    </h3>
                    <p className="text-xs text-slate-400 mb-4">সবচেয়ে বেশি ভিজিট হওয়া পেজ ও ইউআরএল</p>

                    <div className="space-y-2.5">
                      {visitorData?.topPages && visitorData.topPages.length > 0 ? (
                        visitorData.topPages.slice(0, 7).map((p, idx) => (
                          <div 
                            key={idx} 
                            className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                          >
                            <div className="min-w-0 pr-2">
                              <span className="font-mono font-bold text-slate-800 truncate block">
                                {p.path === '/' ? '/ (ল্যান্ডিং পেজ)' : p.path}
                              </span>
                              <span className="text-[10px] text-slate-400 font-semibold">
                                {p.uniqueVisitors} জন ইউনিক ভিজিটর
                              </span>
                            </div>
                            <span className="shrink-0 bg-emerald-50 text-[#0A7756] border border-emerald-200/80 px-2.5 py-1 rounded-lg font-black text-xs">
                              {p.views} ভিউ
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-slate-400 text-center py-6">কোনো পেজ ভিউ ডাটা নেই</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Recent Live Visitor Feed (Last 25 Visits) */}
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-5 sm:p-7 shadow-sm border border-slate-100">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                      <Clock className="w-5 h-5 text-[#0A7756]" />
                      সাম্প্রতিক লাইভ ভিজিটর হিস্ট্রি
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">রিয়েল-টাইমে সাইট পরিদর্শনের লগ (সর্বশেষ ২৫টি)</p>
                  </div>
                  <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    লাইভ ট্র্যাকার
                  </span>
                </div>

                <div className="divide-y divide-slate-100 overflow-x-auto">
                  {visitorData?.recentVisits && visitorData.recentVisits.length > 0 ? (
                    visitorData.recentVisits.map((visit) => {
                      const timeStr = new Date(visit.createdAt).toLocaleTimeString('bn-BD', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        hour12: true
                      });

                      return (
                        <div key={visit._id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 text-slate-600">
                              {visit.device === 'desktop' ? <Laptop className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 truncate">
                                {visit.path === '/' ? '/ (Home)' : visit.path}
                              </p>
                              <p className="text-[10px] text-slate-400 font-medium">
                                {visit.browser} • {visit.os} • {visit.ip ? visit.ip.replace(/\.\d+$/, '.xxx') : 'Anonymous'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {visit.isUniqueDailyVisit ? (
                              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-md">
                                নতুন
                              </span>
                            ) : (
                              <span className="bg-slate-100 text-slate-500 text-[10px] font-medium px-2 py-0.5 rounded-md">
                                পুনরাবৃত্তি
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-slate-500 font-semibold">{timeStr}</span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-8 text-center text-slate-400 text-xs font-semibold">কোনো সাম্প্রতিক ভিজিট নেই</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'revenue' && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="flex justify-between items-center mb-6 sm:mb-8">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-800 flex items-center gap-2.5 sm:gap-3">
                    <TrendingUp className="w-6 h-6 sm:w-8 sm:h-8 text-[#0A7756]" /> 
                    গ্রোথ ও রেভিনিউ
                  </h2>
                  <p className="text-slate-500 font-medium text-xs sm:text-base mt-1 ml-8 sm:ml-11">সিস্টেমের বর্তমান আর্থিক এবং ব্যবহারকারী বৃদ্ধির পরিসংখ্যান</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
                
                {/* Revenue Overview (Takes 5 columns on large screens) */}
                <div className="lg:col-span-5 flex flex-col space-y-6">
                  <div className="bg-gradient-to-br from-[#0f172a] via-[#1e293b] to-[#0A7756] rounded-[24px] sm:rounded-[36px] p-5 sm:p-8 shadow-2xl relative overflow-hidden text-white flex-1 flex flex-col justify-between group">
                    <div className="absolute -right-10 -top-10 w-48 h-48 bg-emerald-500 rounded-full blur-[80px] opacity-30 group-hover:opacity-50 transition-opacity duration-700"></div>
                    <div className="absolute -left-10 -bottom-10 w-48 h-48 bg-blue-500 rounded-full blur-[80px] opacity-20 group-hover:opacity-40 transition-opacity duration-700"></div>
                    
                    <div className="relative z-10">
                      <div className="flex items-center justify-between mb-6 sm:mb-8">
                        <div className="bg-white/10 p-2.5 sm:p-3 rounded-2xl backdrop-blur-md border border-white/10">
                          <DollarSign className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-400" />
                        </div>
                        <span className="px-3 py-1 bg-white/10 rounded-full text-[10px] sm:text-xs font-bold tracking-wider backdrop-blur-md border border-white/5 uppercase">
                          বার্ষিক প্রজেকশন
                        </span>
                      </div>
                      
                      <div>
                        <p className="text-white/60 font-bold mb-1 sm:mb-2 uppercase tracking-wide text-xs sm:text-sm">মোট প্রত্যাশিত রেভিনিউ</p>
                        <h3 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight mb-2 drop-shadow-md">
                          ৳ {totalRevenue.toLocaleString('bn-BD')}
                        </h3>
                        <div className="flex items-center gap-2 text-emerald-400 font-bold bg-emerald-400/10 inline-flex px-3 py-1.5 rounded-lg border border-emerald-400/20 text-xs sm:text-sm">
                          <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                          <span>প্রতি ইউজার ৳ ৫০০</span>
                        </div>
                      </div>
                    </div>

                    <div className="relative z-10 mt-10 pt-6 border-t border-white/10 flex justify-between items-end">
                      <div>
                        <p className="text-white/50 text-xs font-bold mb-1 uppercase">মাসিক গড় রেভিনিউ</p>
                        <p className="text-2xl font-bold text-white/90">৳ {expectedMonthlyRevenue.toLocaleString('bn-BD')}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-white/50 text-xs font-bold mb-1 uppercase">অ্যাক্টিভ ইউজার</p>
                        <p className="text-xl font-bold text-emerald-400">{data.activeSubscribers}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Growth Overview (Takes 7 columns on large screens) */}
                <div className="lg:col-span-7 flex flex-col space-y-6">
                  <div className="bg-white rounded-[36px] p-8 shadow-xl border border-slate-100 flex-1 relative overflow-hidden">
                    <div className="absolute right-0 top-0 w-64 h-64 bg-slate-50 rounded-full blur-[100px] opacity-80 pointer-events-none"></div>
                    
                    <h3 className="text-xl font-bold text-slate-800 mb-8 flex items-center gap-3">
                      <div className="bg-blue-50 p-2.5 rounded-xl text-blue-600">
                        <Calendar className="w-5 h-5" />
                      </div>
                      ইউজার গ্রোথ স্ট্যাটিসটিক্স
                    </h3>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 relative z-10">
                      <div className="group bg-slate-50/50 hover:bg-blue-50/30 border border-slate-100 hover:border-blue-100 p-6 rounded-[28px] transition-all duration-300">
                        <div className="flex justify-between items-start mb-6">
                          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-blue-600 group-hover:scale-110 transition-transform duration-300">
                            <Users className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-bold text-blue-600 bg-blue-100 px-3 py-1 rounded-full">আজ</span>
                        </div>
                        <h4 className="text-4xl font-black text-slate-800 mb-2">{dailyUsers}</h4>
                        <p className="text-slate-500 font-semibold text-sm">নতুন ইউজার যুক্ত হয়েছে</p>
                      </div>

                      <div className="group bg-slate-50/50 hover:bg-indigo-50/30 border border-slate-100 hover:border-indigo-100 p-6 rounded-[28px] transition-all duration-300">
                        <div className="flex justify-between items-start mb-6">
                          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-indigo-600 group-hover:scale-110 transition-transform duration-300">
                            <TrendingUp className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-bold text-indigo-600 bg-indigo-100 px-3 py-1 rounded-full">এই মাস</span>
                        </div>
                        <h4 className="text-4xl font-black text-slate-800 mb-2">{monthlyUsers}</h4>
                        <p className="text-slate-500 font-semibold text-sm">নতুন ইউজার যুক্ত হয়েছে</p>
                      </div>

                      <div className="sm:col-span-2 group bg-gradient-to-r from-purple-50 to-pink-50 border border-purple-100 p-6 rounded-[28px] flex flex-col sm:flex-row justify-between items-center sm:items-start gap-4">
                        <div className="flex items-center gap-5 w-full">
                          <div className="w-14 h-14 rounded-2xl bg-white shadow-sm flex items-center justify-center text-purple-600 shrink-0">
                            <Activity className="w-7 h-7" />
                          </div>
                          <div className="flex-1">
                            <p className="text-slate-600 font-bold mb-1">এই বছরের মোট নতুন ইউজার</p>
                            <h4 className="text-4xl font-black text-slate-900">{yearlyUsers}</h4>
                          </div>
                          <div className="hidden sm:block">
                             {/* Fake sparkline purely decorative */}
                            <div className="flex items-end gap-1.5 h-12">
                              {[30, 45, 25, 60, 40, 75, 50, 85].map((h, i) => (
                                <div key={i} className="w-2 bg-purple-300 rounded-t-sm opacity-60" style={{ height: `${h}%` }}></div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-slate-100">
                <div className="flex flex-col lg:flex-row lg:justify-between lg:items-center gap-4 mb-6">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0">
                    <Users className="w-6 h-6 sm:w-7 sm:h-7 text-[#0A7756] shrink-0" />
                    <span>ইউজার ম্যানেজমেন্ট</span>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      onClick={() => setShowDemoUserModal(true)}
                      className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-[#0A7756] to-emerald-600 hover:from-[#086146] hover:to-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl shadow-md shadow-emerald-700/20 hover:scale-[1.02] active:scale-[0.98] transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                      <span>নতুন ডেমো ইউজার</span>
                    </button>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Filter className="h-4 w-4 text-slate-400" />
                      </div>
                      <select
                        value={userFilterStatus}
                        onChange={(e) => setUserFilterStatus(e.target.value as any)}
                        className="w-full sm:w-auto bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-7 py-2.5 text-xs sm:text-sm font-bold text-slate-700 focus:outline-none focus:border-[#0A7756] focus:ring-1 focus:ring-[#0A7756] appearance-none"
                      >
                        <option value="ALL">সব ইউজার</option>
                        <option value="TRIAL">ট্রায়াল ইউজার</option>
                        <option value="SUBSCRIBED">অ্যাক্টিভ সাবস্ক্রাইবার</option>
                        <option value="UNSUBSCRIBED">ইনঅ্যাক্টিভ ইউজার</option>
                      </select>
                    </div>
                    <div className="relative flex-1 sm:flex-initial">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                        <Search className="h-4 w-4 text-slate-400" />
                      </div>
                      <input
                        type="text"
                        placeholder="নাম বা মোবাইল নম্বর খুঁজুন..."
                        value={userSearchTerm}
                        onChange={(e) => setUserSearchTerm(e.target.value)}
                        className="bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:border-[#0A7756] focus:ring-1 focus:ring-[#0A7756] transition-all w-full sm:w-56"
                      />
                    </div>
                  </div>
                </div>
                
                {/* Mobile User Cards (Phone View) */}
                <div className="block md:hidden space-y-3">
                  {filteredUsers.map((user) => {
                    const joinDate = new Date(user.createdAt);
                    const validUntil = new Date(joinDate);
                    validUntil.setDate(validUntil.getDate() + 365);
                    const cleanPhone = (user.mobile || '').replace(/\D/g, '');

                    return (
                      <div 
                        key={user._id} 
                        className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all space-y-3.5"
                      >
                        {/* Header: Avatar, Name & Subscription Status Badge */}
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-11 h-11 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 font-extrabold text-base shrink-0">
                              {(user.name && user.name.charAt(0)) || 'U'}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 text-sm truncate leading-snug">{user.name}</p>
                              <p className="text-xs font-semibold text-slate-500 font-mono mt-0.5">{user.mobile}</p>
                            </div>
                          </div>

                          {user.isSubscribed ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-full text-[11px] font-black border border-emerald-200/80 shrink-0">
                              <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> PRO সক্রিয়
                            </span>
                          ) : user.isTrialActive ? (
                            <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 px-2.5 py-1 rounded-full text-[11px] font-black border border-amber-200 shrink-0">
                              <Clock className="w-3.5 h-3.5 text-amber-600" /> ট্রায়াল
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-500 px-2.5 py-1 rounded-full text-[11px] font-bold border border-slate-200 shrink-0">
                              <XCircle className="w-3.5 h-3.5 text-slate-400" /> {user.isTrialExpired ? 'মেয়াদ শেষ' : 'ইনঅ্যাক্টিভ'}
                            </span>
                          )}
                        </div>

                        {/* Quick Usage Summary */}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] bg-white rounded-xl px-3 py-2 border border-slate-100">
                          <span className="font-bold text-slate-700">
                            💬 WA: {user.usageSummary?.whatsappMessages || 0}টি
                          </span>
                          <span className="text-slate-300">•</span>
                          <span className="font-semibold text-slate-600">
                            📅 অ্যাক্টিভ: {user.usageSummary?.activeDays || 0} দিন
                          </span>
                          <span className="text-slate-300">•</span>
                          <span className="text-slate-500">
                            শেষ: {user.lastActiveAt ? new Date(user.lastActiveAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' }) : 'ব্যবহার করেনি'}
                          </span>
                        </div>

                        {/* Dates Grid: Join Date & Validity */}
                        <div className="grid grid-cols-2 gap-2 bg-white rounded-xl p-3 border border-slate-100 text-xs">
                          <div>
                            <span className="text-slate-400 font-semibold block text-[10px] uppercase tracking-wider">যোগদান</span>
                            <span className="font-bold text-slate-700 text-xs">
                              {joinDate.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold block text-[10px] uppercase tracking-wider">ভ্যালিডিটি মেয়াদ</span>
                            <span className={`font-bold text-xs ${user.isSubscribed ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {user.isSubscribed ? validUntil.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' }) : 'প্রযোজ্য নয়'}
                            </span>
                          </div>
                        </div>

                        {/* Bottom Actions: Report, Toggle Subscription, WhatsApp Direct Link & Delete User */}
                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            onClick={() => handleOpenUserReport(user._id)}
                            className="py-2.5 px-3 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                            title="ব্যবহার ও WhatsApp রিপোর্ট দেখুন"
                          >
                            <BarChart3 className="w-3.5 h-3.5" /> রিপোর্ট
                          </button>
                          <button
                            onClick={() => handleToggleSubscription(user._id, user.isSubscribed)}
                            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5 ${
                              user.isSubscribed 
                                ? 'bg-white border border-red-200 text-red-600 hover:bg-red-50' 
                                : 'bg-[#0A7756] text-white hover:bg-[#086146] shadow-emerald-700/20'
                            }`}
                          >
                            {user.isSubscribed ? (
                              <>
                                <XCircle className="w-3.5 h-3.5" /> সাবস্ক্রিপশন বন্ধ করুন
                              </>
                            ) : (
                              <>
                                <CheckCircle className="w-3.5 h-3.5" /> সাবস্ক্রিপশন চালু করুন
                              </>
                            )}
                          </button>
                          {cleanPhone && (
                            <a
                              href={`https://wa.me/88${cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 border border-emerald-500/20 transition flex items-center justify-center shrink-0"
                              title="WhatsApp-এ মেসেজ পাঠান"
                            >
                              <MessageSquare className="w-4 h-4" />
                            </a>
                          )}
                          <button
                            onClick={() => handleDeleteUser(user._id, user.name, user.mobile)}
                            className="p-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 transition flex items-center justify-center shrink-0 shadow-sm"
                            title="ইউজার সম্পূর্ণ মুছে ফেলুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <div className="text-center py-12 text-slate-400 font-medium text-sm bg-slate-50 rounded-2xl border border-slate-100">কোনো ইউজার পাওয়া যায়নি</div>
                  )}
                </div>

                {/* Desktop User Table (Laptop/Desktop View) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b-2 border-slate-100 text-[11px] text-slate-400 font-bold uppercase tracking-wider">
                        <th className="pb-3.5 px-3 whitespace-nowrap">নাম ও ফোন</th>
                        <th className="pb-3.5 px-3 whitespace-nowrap">যোগদান ও শেষ ব্যবহার</th>
                        <th className="pb-3.5 px-3 whitespace-nowrap">ব্যবহারের হিসাব</th>
                        <th className="pb-3.5 px-3 text-center whitespace-nowrap">স্ট্যাটাস</th>
                        <th className="pb-3.5 px-3 text-right whitespace-nowrap">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((user) => {
                        const joinDate = new Date(user.createdAt);

                        return (
                          <tr key={user._id} className="border-b border-slate-100/80 hover:bg-slate-50/70 transition-colors group">
                            <td className="py-4 px-3">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-600 font-bold text-sm shrink-0">
                                  {(user.name && user.name.charAt(0)) || 'U'}
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-slate-800 text-sm truncate max-w-[140px]">{user.name}</p>
                                  <p className="text-xs font-medium text-slate-500 font-mono">{user.mobile}</p>
                                </div>
                              </div>
                            </td>
                            <td className="py-4 px-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                              <p className="font-semibold text-slate-700">
                                {joinDate.toLocaleDateString('bn-BD', { year: 'numeric', month: 'short', day: 'numeric' })}
                              </p>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                শেষ: {user.lastActiveAt
                                  ? new Date(user.lastActiveAt).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                                  : 'ব্যবহার করেনি'}
                              </p>
                            </td>
                            <td className="py-4 px-3 text-xs font-medium text-slate-600 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold border border-emerald-100 text-[11px]">
                                  💬 {user.usageSummary?.whatsappMessages || 0} WA
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px]">
                                  📅 {user.usageSummary?.activeDays || 0} দিন
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-400 mt-1">
                                রিমাইন্ডার {user.usageSummary?.reminders || 0} • নোট {user.usageSummary?.notes || 0} • খরচ {user.usageSummary?.expenses || 0}
                              </p>
                            </td>
                            <td className="py-4 px-3 text-center whitespace-nowrap">
                              {user.isSubscribed ? (
                                <span className="inline-flex items-center gap-1 bg-green-50 text-green-600 px-2.5 py-1 rounded-full text-[11px] font-bold border border-green-100 whitespace-nowrap">
                                  <CheckCircle className="w-3.5 h-3.5 shrink-0" /> অ্যাক্টিভ
                                </span>
                              ) : user.isTrialActive ? (
                                <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 px-2.5 py-1 rounded-full text-[11px] font-bold border border-amber-200 whitespace-nowrap">
                                  <Clock className="w-3.5 h-3.5 shrink-0" /> ট্রায়াল ({user.trialRemainingHours || 0}ঘ)
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 bg-red-50 text-red-600 px-2.5 py-1 rounded-full text-[11px] font-bold border border-red-100 whitespace-nowrap">
                                  <XCircle className="w-3.5 h-3.5 shrink-0" /> {user.isTrialExpired ? 'মেয়াদ শেষ' : 'ইনঅ্যাক্টিভ'}
                                </span>
                              )}
                            </td>
                            <td className="py-4 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => handleOpenUserReport(user._id)}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  title="ব্যবহার ও WhatsApp রিপোর্ট দেখুন"
                                >
                                  <BarChart3 className="w-3.5 h-3.5 shrink-0" /> রিপোর্ট
                                </button>
                                <button
                                  onClick={() => handleToggleSubscription(user._id, user.isSubscribed)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 whitespace-nowrap cursor-pointer ${
                                    user.isSubscribed 
                                      ? 'bg-white border border-red-200 text-red-600 hover:bg-red-50' 
                                      : 'bg-[#0A7756] text-white hover:bg-[#086146]'
                                  }`}
                                >
                                  {user.isSubscribed ? 'বন্ধ করুন' : 'চালু করুন'}
                                </button>
                                {user.mobile && (
                                  <a
                                    href={`https://wa.me/88${user.mobile.replace(/\D/g, '').length > 10 ? user.mobile.replace(/\D/g, '').slice(-10) : user.mobile.replace(/\D/g, '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition flex items-center justify-center shrink-0"
                                    title="WhatsApp-এ যোগাযোগ"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <button
                                  onClick={() => handleDeleteUser(user._id, user.name, user.mobile)}
                                  className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 transition flex items-center justify-center shrink-0 cursor-pointer"
                                  title="ইউজার সম্পূর্ণ মুছে ফেলুন"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {filteredUsers.length === 0 && (
                    <div className="text-center py-16 text-slate-400 font-medium">কোনো ইউজার পাওয়া যায়নি</div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'templates' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[32px] p-8 shadow-xl border border-slate-100 flex flex-col min-h-[75vh]">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-8">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                      <MessageSquare className="w-7 h-7 text-[#0A7756]" /> 
                      উইশ টেমপ্লেট ম্যানেজমেন্ট
                    </h2>
                    <p className="text-sm text-slate-500 font-medium mt-1 ml-9">সিস্টেমের ডিফল্ট এসএমএস এবং উইশ কার্ড টেমপ্লেট</p>
                  </div>
                  <button 
                    onClick={() => {
                      setEditingTemplate(null);
                      setTempFormData({ name: '', category: 'Birthday', content: '', type: 'Text' });
                      setShowTemplateModal(true);
                    }}
                    className="bg-[#0A7756] hover:bg-[#086146] text-white px-5 py-3 rounded-xl font-bold flex items-center gap-2 transition-colors shadow-lg shadow-[#0A7756]/20"
                  >
                    <Plus className="w-5 h-5" />
                    নতুন টেমপ্লেট
                  </button>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {templates.map(template => (
                    <div key={template._id} className="bg-slate-50 border border-slate-100 rounded-2xl p-6 hover:shadow-md transition-all group">
                      <div className="flex justify-between items-start mb-4">
                        <span className="bg-blue-100 text-blue-700 text-xs font-bold px-2.5 py-1 rounded-md uppercase tracking-wider">{template.category}</span>
                        <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => { setEditingTemplate(template); setTempFormData(template); setShowTemplateModal(true); }} className="p-1.5 bg-white text-slate-600 rounded-lg hover:bg-indigo-50 hover:text-indigo-600 border border-slate-200">
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button onClick={() => handleDeleteTemplate(template._id)} className="p-1.5 bg-white text-slate-600 rounded-lg hover:bg-red-50 hover:text-red-600 border border-slate-200">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      <h3 className="text-lg font-bold text-slate-800 mb-2">{template.name}</h3>
                      <p className="text-sm text-slate-600 line-clamp-3 bg-white p-3 rounded-xl border border-slate-100">{template.content}</p>
                    </div>
                  ))}
                  {templates.length === 0 && (
                    <div className="col-span-full text-center py-20 text-slate-400">
                      <MessageSquare className="w-16 h-16 mx-auto mb-4 text-slate-200" />
                      <p className="text-lg font-medium">কোনো টেমপ্লেট পাওয়া যায়নি</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-slate-100 flex flex-col min-h-[500px] md:h-[75vh]">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6 sm:mb-8">
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
                    <Activity className="w-6 h-6 sm:w-7 sm:h-7 text-indigo-600" /> 
                    সিস্টেম ও ডেলিভারি লগস
                  </h2>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                      <Search className="h-4 w-4 sm:h-5 sm:w-5 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      placeholder="লগ মেসেজ খুঁজুন..."
                      value={logSearchTerm}
                      onChange={(e) => setLogSearchTerm(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl sm:rounded-2xl pl-10 sm:pl-11 pr-4 py-2.5 sm:py-3 text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all w-full sm:w-80"
                    />
                  </div>
                </div>
                
                <div className="flex-1 overflow-y-auto pr-4 space-y-4">
                  {filteredLogs.length > 0 ? (
                    filteredLogs.map((log) => (
                      <div key={log._id} className="p-5 rounded-2xl border border-slate-100 bg-slate-50 flex gap-5 items-start">
                        <div className="pt-1">
                          {log.status === 'SUCCESS' ? (
                            <div className="w-10 h-10 rounded-full bg-green-100 text-green-600 flex items-center justify-center">
                              <CheckCircle className="w-6 h-6" />
                            </div>
                          ) : log.status === 'FAILED' ? (
                            <div className="w-10 h-10 rounded-full bg-red-100 text-red-600 flex items-center justify-center">
                              <AlertTriangle className="w-6 h-6" />
                            </div>
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center">
                              <Clock className="w-6 h-6" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1">
                          <div className="flex justify-between items-start mb-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider bg-slate-200 px-2 py-0.5 rounded-md">{log.type}</span>
                            </div>
                            <span className="text-xs font-bold text-slate-400">
                              {new Date(log.createdAt).toLocaleString('bn-BD', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="text-base font-medium text-slate-700">{log.message}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-20 flex flex-col items-center justify-center h-full text-slate-400">
                      <Clock className="w-16 h-16 mb-4 text-slate-200" />
                      <p className="font-medium text-lg">কোনো ডেলিভারি লগ পাওয়া যায়নি</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'reminders' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-slate-100 flex flex-col gap-6">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
                    <Bell className="w-6 h-6 sm:w-7 sm:h-7 text-[#0A7756]" />
                    রিমাইন্ডার পরিসংখ্যান
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1 ml-8 sm:ml-9">
                    সিস্টেমের সামগ্রিক রিমাইন্ডার সংখ্যা (ইউজারের ব্যক্তিগত তথ্য সম্পূর্ণ গোপন রাখা হয়েছে)
                  </p>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-emerald-900">ইউজার প্রাইভেসি সুরক্ষিত</h4>
                    <p className="text-xs sm:text-sm text-emerald-800 mt-0.5 leading-relaxed">
                      ইউজারের ব্যক্তিগত গোপনীয়তা রক্ষার্থে কোনো ইউজারের ব্যক্তিগত রিমাইন্ডারের শিরোনাম, বিবরণ, সময়, নাম বা মোবাইল নম্বর অ্যাডমিন প্যানেলে প্রদর্শন করা হয় না। এখানে শুধুমাত্র অ্যানোনিমাস (পরিচয়বিহীন) মোট সংখ্যা দেখানো হচ্ছে।
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-2xl border border-slate-100 bg-slate-50">
                    <p className="text-xs font-bold text-slate-500">মোট রিমাইন্ডার</p>
                    <p className="text-3xl font-black text-slate-900 mt-1">{reminderStats.total}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-amber-100 bg-amber-50/60">
                    <p className="text-xs font-bold text-amber-700">পেন্ডিং (Pending)</p>
                    <p className="text-3xl font-black text-amber-800 mt-1">{reminderStats.byStatus?.Pending || 0}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-emerald-100 bg-emerald-50/60">
                    <p className="text-xs font-bold text-emerald-700">সম্পন্ন (Completed)</p>
                    <p className="text-3xl font-black text-emerald-800 mt-1">{reminderStats.byStatus?.Completed || 0}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-rose-100 bg-rose-50/60">
                    <p className="text-xs font-bold text-rose-700">বাতিল (Cancelled)</p>
                    <p className="text-3xl font-black text-rose-800 mt-1">{reminderStats.byStatus?.Cancelled || 0}</p>
                  </div>
                </div>

                {reminderStats.byCategory && Object.keys(reminderStats.byCategory).length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-700 mb-3">ক্যাটাগরি অনুযায়ী মোট সংখ্যা</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {Object.entries(reminderStats.byCategory).map(([cat, count]) => (
                        <div key={cat} className="p-3.5 rounded-xl border border-slate-200/80 bg-white flex items-center justify-between">
                          <span className="text-xs font-bold uppercase text-slate-600">{cat}</span>
                          <span className="text-base font-black text-[#0A7756]">{count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'wishes' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-slate-100 flex flex-col gap-6">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-800 flex items-center gap-2">
                    <Star className="w-6 h-6 sm:w-7 sm:h-7 text-[#0A7756]" />
                    উইশ পরিসংখ্যান
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1 ml-8 sm:ml-9">
                    সিস্টেমের সামগ্রিক উইশ ডেলিভারি সংখ্যা (ইউজারের ব্যক্তিগত বার্তা ও পরিচয় গোপন রাখা হয়েছে)
                  </p>
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-emerald-900">ইউজার প্রাইভেসি সুরক্ষিত</h4>
                    <p className="text-xs sm:text-sm text-emerald-800 mt-0.5 leading-relaxed">
                      ব্যক্তিগত গোপনীয়তা রক্ষার্থে কোনো ইউজারের উইশ বার্তা, প্রাপক বা প্রেরকের নাম এবং মোবাইল নম্বর অ্যাডমিন প্যানেলে দেখানো হয় না।
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-2xl border border-slate-100 bg-slate-50">
                    <p className="text-xs font-bold text-slate-500">মোট উইশ</p>
                    <p className="text-3xl font-black text-slate-900 mt-1">{wishStats.total}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-emerald-100 bg-emerald-50/60">
                    <p className="text-xs font-bold text-emerald-700">পাঠানো হয়েছে (Sent)</p>
                    <p className="text-3xl font-black text-emerald-800 mt-1">{wishStats.byStatus?.sent || 0}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-amber-100 bg-amber-50/60">
                    <p className="text-xs font-bold text-amber-700">অপেক্ষমাণ (Pending)</p>
                    <p className="text-3xl font-black text-amber-800 mt-1">{wishStats.byStatus?.pending || 0}</p>
                  </div>
                  <div className="p-5 rounded-2xl border border-rose-100 bg-rose-50/60">
                    <p className="text-xs font-bold text-rose-700">ব্যর্থ (Failed)</p>
                    <p className="text-3xl font-black text-rose-800 mt-1">{wishStats.byStatus?.failed || 0}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'errors' && (
            <div className="animate-in fade-in slide-in-from-right-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-red-100 flex flex-col min-h-[500px] md:h-[85vh]">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6 sm:mb-8">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-red-600 flex items-center gap-2">
                      <AlertCircle className="w-6 h-6 sm:w-7 sm:h-7" /> 
                      সিস্টেম এরর লগস
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 font-medium mt-1 ml-8 sm:ml-9">সিস্টেমের ফ্রন্টএন্ড এবং ব্যাকএন্ডের সকল এরর</p>
                  </div>
                </div>
                
                <div className="flex-1 overflow-y-auto pr-4 space-y-4">
                  {errorLogs.length > 0 ? (
                    errorLogs.map((err) => (
                      <div key={err._id} className="p-5 rounded-2xl border border-red-100 bg-red-50/50 flex flex-col gap-3">
                        <div className="flex justify-between items-start">
                          <div className="flex items-center gap-2 mb-1">
                            <span className={`text-xs font-bold px-2.5 py-1 rounded-md uppercase tracking-wider ${err.source === 'Frontend' ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700'}`}>
                              {err.source}
                            </span>
                            <span className="text-xs font-bold text-slate-500 bg-white border border-slate-200 px-2.5 py-1 rounded-md">
                              {new Date(err.createdAt).toLocaleString()}
                            </span>
                          </div>
                        </div>
                        <h3 className="text-base font-bold text-slate-800 font-mono text-red-600 break-words">{err.message}</h3>
                        {err.path && <p className="text-sm font-medium text-slate-600"><strong>Path:</strong> {err.path}</p>}
                        {err.userId && <p className="text-sm font-medium text-slate-600"><strong>User:</strong> {err.userId.name} ({err.userId.mobile})</p>}
                        {err.stack && (
                          <div className="mt-2 p-4 bg-slate-900 rounded-xl overflow-x-auto">
                            <pre className="text-xs text-red-300 font-mono whitespace-pre-wrap">{err.stack}</pre>
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-20 flex flex-col items-center justify-center h-full text-slate-400">
                      <CheckCircle className="w-16 h-16 mb-4 text-green-200" />
                      <p className="font-medium text-lg text-green-600">কোনো এরর পাওয়া যায়নি! সিস্টেম ঠিক আছে।</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="animate-in fade-in slide-in-from-bottom-8 duration-500">
              <div className="bg-white rounded-[20px] sm:rounded-[32px] p-4 sm:p-6 md:p-8 shadow-xl border border-slate-100 max-w-4xl mx-auto">
                <div className="mb-6 sm:mb-8 border-b border-slate-100 pb-5 sm:pb-6">
                  <h2 className="text-2xl sm:text-3xl font-bold text-slate-800 flex items-center gap-3">
                    <Settings className="w-7 h-7 sm:w-8 sm:h-8 text-[#0A7756]" /> 
                    সিস্টেম সেটিংস ও API
                  </h2>
                  <p className="text-slate-500 font-medium text-xs sm:text-sm mt-1 sm:mt-2">এখানে আপনি থার্ড-পার্টি API Keys এবং সিস্টেমের লিমিটেশন সেট করতে পারবেন।</p>
                </div>

                <div className="space-y-8">
                  {/* Maintenance Mode Control Card */}
                  <div className={`p-6 sm:p-7 rounded-3xl border-2 transition-all ${settings.isMaintenanceMode ? 'bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-amber-500/15 border-amber-400 shadow-xl shadow-amber-500/10' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6 pb-5 border-b border-slate-200/80">
                      <div className="flex items-center gap-3.5">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${settings.isMaintenanceMode ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/30' : 'bg-slate-200 text-slate-700'}`}>
                          <Wrench className={`w-6 h-6 ${settings.isMaintenanceMode ? 'animate-spin' : ''}`} style={{ animationDuration: '10s' }} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2.5">
                            <h3 className="text-lg font-black text-slate-800">সিস্টেম মেইনটেন্যান্স কন্ট্রোল (Maintenance Mode)</h3>
                            <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${settings.isMaintenanceMode ? 'bg-amber-500 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                              {settings.isMaintenanceMode ? 'MAINTENANCE ON' : 'LIVE (NORMAL)'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 font-medium">
                            {settings.isMaintenanceMode 
                              ? '⚠️ মেইনটেন্যান্স চালু আছে। সাধারণ ইউজাররা Under Working স্ক্রিন দেখতে পাচ্ছে।'
                              : 'অ্যাপ্লিকেশন আপডেট বা ডেপ্লয়মেন্টের সময় এটি অন রাখলে ইউজাররা 502 এরর না পেয়ে সুন্দর মেইনটেন্যান্স নোটিশ দেখতে পাবে।'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleMaintenance(!settings.isMaintenanceMode)}
                          className={`px-5 py-2.5 rounded-xl font-black text-sm flex items-center gap-2 shadow-md transition active:scale-95 ${
                            settings.isMaintenanceMode
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                              : 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                          }`}
                        >
                          <Power className="w-4 h-4" />
                          {settings.isMaintenanceMode ? 'মেইনটেন্যান্স বন্ধ করুন (Go Live)' : 'মেইনটেন্যান্স মোড চালু করুন'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div>
                        <label className="text-sm font-bold text-slate-700 mb-1.5 block">মেইনটেন্যান্স শিরোনাম (Title)</label>
                        <input
                          type="text"
                          value={settings.maintenanceTitle || ''}
                          onChange={(e) => setSettings({ ...settings, maintenanceTitle: e.target.value })}
                          placeholder="যেমন: সিস্টেম আপগ্রেড ও রক্ষণাবেক্ষণ চলছে"
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[#0A7756]"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-bold text-slate-700 mb-1.5 block">ব্যবহারকারীদের জন্য বার্তা (Notice Message)</label>
                        <textarea
                          rows={2}
                          value={settings.maintenanceMessage || ''}
                          onChange={(e) => setSettings({ ...settings, maintenanceMessage: e.target.value })}
                          placeholder="ইউজাররা যে বার্তাটি স্ক্রিনে দেখতে পাবে..."
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#0A7756]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                        <div>
                          <label className="text-sm font-bold text-slate-700 mb-1.5 block">আনুমানিক সময় (Estimated Duration)</label>
                          <input
                            type="text"
                            value={settings.maintenanceEstimatedTime || ''}
                            onChange={(e) => setSettings({ ...settings, maintenanceEstimatedTime: e.target.value })}
                            placeholder="যেমন: ১৫ - ২০ মিনিট"
                            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-[#0A7756]"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-slate-400 mr-1">দ্রুত সেট:</span>
                          {['১০ মিনিট', '২০ মিনিট', '৩০ মিনিট', '১ ঘণ্টা', '২ ঘণ্টা'].map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSettings({ ...settings, maintenanceEstimatedTime: t })}
                              className="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-[#0A7756] text-slate-600 hover:text-[#0A7756] transition"
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="pt-2 flex justify-between items-center text-xs">
                        <a
                          href="/maintenance.html"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0A7756] hover:underline font-bold flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          মেইনটেন্যান্স স্ক্রিনের প্রিভিউ দেখুন (Preview)
                        </a>
                        <span className="text-slate-400">💡 এডমিন অ্যাকাউন্টে কোনো বাধা ছাড়া যে কোনো সময় ড্যাশবোর্ডে ঢোকা যাবে।</span>
                      </div>
                    </div>
                  </div>

                  {/* Limits Section */}
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2"><Users className="w-5 h-5 text-indigo-500"/> ইউজার রিমাইন্ডার লিমিট</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 bg-slate-50 p-6 rounded-2xl border border-slate-100">
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">ফ্রি ইউজার লিমিট</label>
                        <input type="number" value={settings.freeUserReminderLimit} onChange={(e) => setSettings({...settings, freeUserReminderLimit: Number(e.target.value)})} className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">প্রো/সাবস্ক্রাইবড ইউজার লিমিট</label>
                        <input type="number" value={settings.proUserReminderLimit} onChange={(e) => setSettings({...settings, proUserReminderLimit: Number(e.target.value)})} className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                      </div>
                    </div>
                  </div>

                  {/* API Keys Section */}
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-green-500"/> থার্ড-পার্টি API Keys</h3>
                    <div className="space-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-100">
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">OpenAI API Key (ChatGPT)</label>
                        <input type="password" value={settings.openaiApiKey} onChange={(e) => setSettings({...settings, openaiApiKey: e.target.value})} placeholder="sk-..." className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                        <p className="text-xs text-slate-400 mt-1 font-medium">AI উইশ মেসেজ তৈরির জন্য ব্যবহৃত হবে।</p>
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">Gemini API Key (Google AI)</label>
                        <input type="password" value={settings.geminiApiKey} onChange={(e) => setSettings({...settings, geminiApiKey: e.target.value})} placeholder="AIzaSy..." className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                        <p className="text-xs text-slate-400 mt-1 font-medium">WhatsApp AI বট-এর জন্য ব্যবহৃত হবে।</p>
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">Twilio Account SID</label>
                        <input type="password" value={settings.twilioAccountSid} onChange={(e) => setSettings({...settings, twilioAccountSid: e.target.value})} placeholder="AC..." className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                        <p className="text-xs text-slate-400 mt-1 font-medium">Twilio ড্যাশবোর্ড থেকে পাবেন।</p>
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">Twilio Auth Token (WhatsApp API Token)</label>
                        <input type="password" value={settings.whatsappApiToken} onChange={(e) => setSettings({...settings, whatsappApiToken: e.target.value})} placeholder="Twilio Auth Token..." className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">Twilio WhatsApp Number</label>
                        <input type="text" value={settings.twilioPhoneNumber} onChange={(e) => setSettings({...settings, twilioPhoneNumber: e.target.value})} placeholder="whatsapp:+14155238886" className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                        <p className="text-xs text-slate-400 mt-1 font-medium">আপনার Sandbox বা লাইভ নম্বর। (whatsapp: লিখতেই হবে)</p>
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">SMS Gateway API Key</label>
                        <input type="password" value={settings.smsGatewayKey} onChange={(e) => setSettings({...settings, smsGatewayKey: e.target.value})} placeholder="SMS API Key..." className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]" />
                      </div>
                    </div>
                  </div>

                  {/* bdapps bKash Charging SDK Section */}
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                      <span className="w-5 h-5 rounded-md bg-[#e2136e] text-white text-xs font-black flex items-center justify-center">b</span>
                      bdapps bKash Charging SDK সেটিংস
                    </h3>
                    <div className="space-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-100">
                      <div className="p-3 bg-pink-50 border border-pink-100 rounded-xl text-xs text-pink-900 leading-relaxed">
                        💡 <b>bdapps গাইড:</b> bdapps পোর্টালের <i>General → Advanced</i> থেকে <b>Enable Charging SDK</b> অন করার পর পাওয়া <b>API Key</b> ও <b>API Secret</b> এখানে সেট করুন।
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">bdapps API Key</label>
                        <input
                          type="text"
                          value={settings.bdappsApiKey || ''}
                          onChange={(e) => setSettings({...settings, bdappsApiKey: e.target.value})}
                          placeholder="YOUR_APPLICATION_API_KEY"
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#e2136e]"
                        />
                      </div>
                      <div>
                        <label className="text-sm font-bold text-slate-600 mb-1.5 block">bdapps API Secret</label>
                        <input
                          type="password"
                          value={settings.bdappsApiSecret || ''}
                          onChange={(e) => setSettings({...settings, bdappsApiSecret: e.target.value})}
                          placeholder="YOUR_APPLICATION_API_SECRET"
                          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#e2136e]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="text-sm font-bold text-slate-600 mb-1.5 block">Redirect URL</label>
                          <input
                            type="text"
                            value={settings.bdappsRedirectUrl || ''}
                            onChange={(e) => setSettings({...settings, bdappsRedirectUrl: e.target.value})}
                            placeholder="https://smritilife.com/subscription-return"
                            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#e2136e]"
                          />
                        </div>
                        <div>
                          <label className="text-sm font-bold text-slate-600 mb-1.5 block">মাসিক সাবস্ক্রিপশন ফি (টাকা)</label>
                          <input
                            type="number"
                            value={settings.subscriptionFee || 190}
                            onChange={(e) => setSettings({...settings, subscriptionFee: Number(e.target.value)})}
                            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#e2136e]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Free Trial Management Section */}
                  <div>
                    <h3 className="text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white text-xs font-black flex items-center justify-center">🎁</span>
                      ফ্রি ট্রায়াল নিয়ন্ত্রণ (Free Trial Control)
                    </h3>
                    <div className="space-y-5 bg-gradient-to-br from-emerald-50/50 via-slate-50 to-teal-50/30 p-6 rounded-2xl border border-emerald-100/70">
                      
                      {/* ON / OFF Switch */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-white rounded-xl border border-slate-200/80 shadow-xs">
                        <div>
                          <div className="font-bold text-slate-800 flex items-center gap-2">
                            <span>ফ্রি ট্রায়াল সিস্টেম চালু / বন্ধ</span>
                            <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${settings.isTrialEnabled !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                              {settings.isTrialEnabled !== false ? 'চালু (ACTIVE)' : 'সম্পূর্ণ বন্ধ (OFF)'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            {settings.isTrialEnabled !== false 
                              ? 'নতুন ব্যবহারকারীরা রেজিস্ট্রেশন করলেই নির্ধারিত দিনের ফ্রি ট্রায়াল পাবেন।' 
                              : 'ফ্রি ট্রায়াল বন্ধ রয়েছে। নতুন ইউজারদের সরাসরি বিকাশ দিয়ে সাবস্ক্রিপশন নিতে হবে।'}
                          </p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={settings.isTrialEnabled !== false}
                            onChange={(e) => setSettings({ ...settings, isTrialEnabled: e.target.checked })}
                            className="sr-only peer"
                          />
                          <div className="w-14 h-7 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[4px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-emerald-600"></div>
                        </label>
                      </div>

                      {/* Trial Days Duration Input & Quick Presets */}
                      <div className={`space-y-3 transition-opacity ${settings.isTrialEnabled === false ? 'opacity-50 pointer-events-none' : 'opacity-100'}`}>
                        <div>
                          <label className="text-sm font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                            <span>ট্রায়ালের মেয়াদ (দিন হিসেবে)</span>
                            <span className="text-xs text-emerald-700 font-semibold">বর্তমানে সেট করা: {settings.trialDays || 3} দিন</span>
                          </label>
                          <div className="flex items-center gap-3">
                            <input
                              type="number"
                              min={1}
                              max={365}
                              value={settings.trialDays ?? 3}
                              onChange={(e) => setSettings({ ...settings, trialDays: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-full sm:w-48 bg-white border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-800 text-base focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20"
                              placeholder="যেমন: 3, 7, 10, 30"
                            />
                            <span className="text-sm font-bold text-slate-600 shrink-0">দিন ফ্রি ট্রায়াল</span>
                          </div>
                        </div>

                        {/* Quick Presets */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-xs text-slate-400 font-medium">দ্রুত নির্বাচন করুন:</span>
                          {[3, 7, 10, 14, 30].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() => setSettings({ ...settings, trialDays: days })}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                (settings.trialDays ?? 3) === days
                                  ? 'bg-emerald-600 text-white shadow-xs'
                                  : 'bg-white hover:bg-emerald-50 text-slate-700 border border-slate-200 hover:border-emerald-300'
                              }`}
                            >
                              {days} দিন
                            </button>
                          ))}
                        </div>
                      </div>

                    </div>
                  </div>
                  
                  <div className="pt-4 border-t border-slate-100 flex justify-end">
                    <button onClick={handleSaveSettings} className="bg-[#0A7756] hover:bg-[#086146] text-white px-8 py-3.5 rounded-xl font-bold flex items-center gap-2 transition shadow-lg shadow-[#0A7756]/20 active:scale-95">
                      <CheckCircle className="w-5 h-5" />
                      সেটিংস সেভ করুন
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Voice Call Audio Studio Tab */}
          {activeTab === 'voiceCalls' && <AdminVoiceAudioTab />}

          {/* AI Training & Custom Rules Tab */}
          {activeTab === 'training' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-gradient-to-r from-purple-900 to-indigo-900 p-6 rounded-3xl text-white shadow-xl">
                <div>
                  <div className="flex items-center gap-3">
                    <Brain className="w-8 h-8 text-purple-300" />
                    <h2 className="text-2xl font-bold">AI বিহেভিয়ার ও ট্রেইনিং সেন্টার</h2>
                  </div>
                  <p className="text-sm text-purple-200 mt-1">
                    কোড পরিবর্তন না করেই এখান থেকে অথবা WhatsApp-এ <code className="bg-purple-800/80 px-2 py-0.5 rounded font-mono text-purple-200">/teach [নিয়ম]</code> লিখে স্মৃতিকে সরাসরি নতুন নিয়ম শেখান!
                  </p>
                </div>
              </div>

              {/* Add New Rule Form */}
              <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
                <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                  <Plus className="w-5 h-5 text-purple-600" />
                  নতুন নিয়ম বা আচরণ শেখান
                </h3>
                <div className="space-y-3">
                  <div>
                    <label className="text-sm font-bold text-slate-700 block mb-1">নিয়ম বা নির্দেশিকা (Instruction / Rule)</label>
                    <textarea
                      value={newRuleInput}
                      onChange={(e) => setNewRuleInput(e.target.value)}
                      placeholder="যেমন: ইউজার যদি জন্মদিনের শুভেচ্ছা পাঠাতে চায় কিন্তু নাম না বলে, তবে আগে নাম জিজ্ঞেস করবে।"
                      rows={2}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-purple-600"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-bold text-slate-700 block mb-1">উদাহরণ বা প্রেক্ষাপট (ঐচ্ছিক / Optional Example)</label>
                    <input
                      type="text"
                      value={newRuleExample}
                      onChange={(e) => setNewRuleExample(e.target.value)}
                      placeholder="যেমন: 01307... নম্বরে উইশ পাঠাও -> কার জন্য পাঠাতে চান?"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-purple-600"
                    />
                  </div>
                </div>
                <div className="flex justify-between items-center pt-2">
                  <div className="text-xs text-slate-500">
                    💡 <b>টিপ:</b> WhatsApp চ্যাটেও আপনি <span className="font-mono bg-slate-100 px-1 py-0.5 rounded">/teach [নিয়ম]</span> বা <span className="font-mono bg-slate-100 px-1 py-0.5 rounded">/rules</span> লিখে সরাসরি ট্রেন করতে পারেন।
                  </div>
                  <button
                    onClick={handleAddTrainingRule}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-6 py-2.5 rounded-xl shadow-md transition flex items-center gap-2 active:scale-95"
                  >
                    <Brain className="w-4 h-4" />
                    AI-কে শেখান
                  </button>
                </div>
              </div>

              {/* Active Rules List */}
              <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
                <div className="flex justify-between items-center">
                  <h3 className="text-lg font-bold text-slate-800">
                    বর্তমান সক্রিয় নিয়মসমূহ ({trainingRules.length}টি)
                  </h3>
                </div>

                {trainingRules.length === 0 ? (
                  <div className="text-center py-12 text-slate-400">
                    <Brain className="w-12 h-12 mx-auto text-slate-300 mb-2 opacity-50" />
                    <p className="font-medium">এখনো কোনো কাস্টম নিয়ম যুক্ত করা হয়নি।</p>
                    <p className="text-xs text-slate-400 mt-1">উপরের ফর্ম থেকে অথবা WhatsApp-এ /teach লিখে স্মৃতিকে ট্রেন করুন।</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {trainingRules.map((rule, idx) => (
                      <div key={rule._id} className="py-4 flex items-start justify-between gap-4">
                        <div className="space-y-1 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 font-mono">
                              #{idx + 1}
                            </span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${rule.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                              {rule.isActive ? 'Active' : 'Inactive'}
                            </span>
                            <span className="text-xs text-slate-400">
                              উৎস: {rule.addedBy || 'Admin'}
                            </span>
                          </div>
                          <p className="text-slate-800 font-medium text-sm pt-1">
                            {rule.rule}
                          </p>
                          {rule.exampleInput && (
                            <p className="text-xs text-slate-500 italic">
                              উদাহরণ: {rule.exampleInput}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleToggleTrainingRule(rule)}
                            className={`text-xs px-3 py-1.5 rounded-lg font-bold transition ${rule.isActive ? 'bg-slate-100 text-slate-600 hover:bg-slate-200' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'}`}
                          >
                            {rule.isActive ? 'Pause' : 'Activate'}
                          </button>
                          <button
                            onClick={() => handleDeleteTrainingRule(rule._id)}
                            className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition"
                            title="মুছে ফেলুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>
      </main>

      {/* Template Modal */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in-95">
            <h2 className="text-xl font-bold text-slate-800 mb-6">{editingTemplate ? 'টেমপ্লেট সম্পাদনা করুন' : 'নতুন টেমপ্লেট যোগ করুন'}</h2>
            
            <div className="space-y-4 mb-6">
              <div>
                <label className="text-sm font-bold text-slate-600 mb-1.5 block">টেমপ্লেটের নাম</label>
                <input 
                  type="text" 
                  value={tempFormData.name} 
                  onChange={e => setTempFormData({...tempFormData, name: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]"
                  placeholder="যেমন: শুভ জন্মদিন ১"
                />
              </div>
              
              <div>
                <label className="text-sm font-bold text-slate-600 mb-1.5 block">ক্যাটাগরি</label>
                <select 
                  value={tempFormData.category} 
                  onChange={e => setTempFormData({...tempFormData, category: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]"
                >
                  <option value="Birthday">Birthday</option>
                  <option value="Anniversary">Anniversary</option>
                  <option value="Eid">Eid</option>
                  <option value="New Year">New Year</option>
                  <option value="Valentine">Valentine</option>
                  <option value="Mothers Day">Mothers Day</option>
                  <option value="Fathers Day">Fathers Day</option>
                  <option value="General">General</option>
                </select>
              </div>

              <div>
                <label className="text-sm font-bold text-slate-600 mb-1.5 block">মেসেজ কনটেন্ট</label>
                <textarea 
                  value={tempFormData.content} 
                  onChange={e => setTempFormData({...tempFormData, content: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756] min-h-[100px]"
                  placeholder="আপনার উইশ মেসেজ লিখুন..."
                ></textarea>
              </div>
            </div>

            <div className="flex gap-3">
              <button 
                onClick={() => setShowTemplateModal(false)}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition"
              >
                বাতিল
              </button>
              <button 
                onClick={handleSaveTemplate}
                className="flex-1 py-3 bg-[#0A7756] hover:bg-[#086146] text-white font-bold rounded-xl transition shadow-lg shadow-[#0A7756]/20"
              >
                {editingTemplate ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Demo User Modal */}
      {showDemoUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in-95">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                <Users className="w-5 h-5 text-[#0A7756]" />
                নতুন ডেমো / টেস্ট ইউজার
              </h2>
              <button 
                onClick={() => setShowDemoUserModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <div className="text-xs text-emerald-800 bg-emerald-50 p-3.5 rounded-xl border border-emerald-100 mb-5 leading-relaxed">
              💡 এই নম্বরে ১ বছরের ফুল সাবস্ক্রিপশন পাস সক্রিয় হবে। বিকাশ পেমেন্ট ছাড়াই সরাসরি ওয়েবসাইট ও হোয়াটসঅ্যাপে বট টেস্ট করতে পারবে। (লগইন টেস্ট OTP কোড: <b>1234</b> বা <b>0000</b>)
            </div>
            
            <form onSubmit={handleCreateDemoUser} className="space-y-4 mb-2">
              <div>
                <label className="text-sm font-bold text-slate-600 mb-1.5 block">
                  মোবাইল নম্বর <span className="text-rose-500">*</span>
                </label>
                <input 
                  type="tel" 
                  value={demoForm.mobile} 
                  onChange={e => setDemoForm({...demoForm, mobile: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 font-mono font-medium focus:outline-none focus:border-[#0A7756]"
                  placeholder="যেমন: 017XXXXXXXX"
                  required
                />
              </div>

              <div>
                <label className="text-sm font-bold text-slate-600 mb-1.5 block">
                  নাম (ঐচ্ছিক)
                </label>
                <input 
                  type="text" 
                  value={demoForm.name} 
                  onChange={e => setDemoForm({...demoForm, name: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[#0A7756]"
                  placeholder="যেমন: Demo Tester"
                />
              </div>

              <div className="flex gap-3 pt-3">
                <button 
                  type="button"
                  onClick={() => setShowDemoUserModal(false)}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition"
                >
                  বাতিল
                </button>
                <button 
                  type="submit"
                  disabled={isSubmittingDemo}
                  className="flex-1 py-3 bg-[#0A7756] hover:bg-[#086146] text-white font-bold rounded-xl transition shadow-lg shadow-[#0A7756]/20 disabled:opacity-50"
                >
                  {isSubmittingDemo ? 'অ্যাক্টিভ হচ্ছে...' : 'অ্যাক্টিভ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Activity & Trial Usage Report Modal */}
      {(loadingUserReport || selectedUserReport) && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-[24px] sm:rounded-[32px] max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-7 shadow-2xl border border-slate-100 animate-in zoom-in-95 duration-200">
            {loadingUserReport ? (
              <div className="py-16 text-center space-y-3">
                <div className="w-10 h-10 border-4 border-[#0A7756] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-sm font-bold text-slate-600">ইউজারের ব্যবহার রিপোর্ট লোড হচ্ছে...</p>
              </div>
            ) : selectedUserReport && (
              <div className="space-y-5">
                {/* Modal Header */}
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
                        <BarChart3 className="w-5 h-5 text-indigo-600" />
                        <span>{selectedUserReport.user.name}</span>
                      </h3>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                        selectedUserReport.user.accessStatus === 'PRO'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : selectedUserReport.user.accessStatus === 'TRIAL_ACTIVE'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}>
                        {selectedUserReport.user.accessStatus === 'PRO'
                          ? 'PRO সক্রিয়'
                          : selectedUserReport.user.accessStatus === 'TRIAL_ACTIVE'
                            ? `ট্রায়াল চলছে (বাকি ${selectedUserReport.user.trialRemainingHours} ঘ)`
                            : selectedUserReport.user.accessStatus === 'TRIAL_EXPIRED'
                              ? 'ট্রায়াল মেয়াদ শেষ'
                              : 'ইনঅ্যাক্টিভ'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono mt-1">
                      📞 {selectedUserReport.user.mobile || selectedUserReport.user.whatsapp || 'নম্বর নেই'} • যোগদান: {new Date(selectedUserReport.user.createdAt).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedUserReport(null)}
                    className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Last Active Highlights */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold text-emerald-700 block">মোট WhatsApp মেসেজ</span>
                    <span className="text-xl font-black text-emerald-900 font-mono">{selectedUserReport.counts.whatsappMessages}</span>
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      শেষ: {selectedUserReport.user.lastWhatsAppAt
                        ? new Date(selectedUserReport.user.lastWhatsAppAt).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                        : 'কোনো মেসেজ নেই'}
                    </span>
                  </div>
                  <div className="bg-indigo-50/70 border border-indigo-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold text-indigo-700 block">মোট অ্যাক্টিভ দিন</span>
                    <span className="text-xl font-black text-indigo-900 font-mono">{selectedUserReport.counts.activeDays} দিন</span>
                    <span className="text-[10px] text-slate-500 block mt-0.5">
                      ওয়েব ভিজিট: {selectedUserReport.counts.webVisits}
                    </span>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-100 rounded-2xl p-3">
                    <span className="text-[10px] font-bold text-amber-700 block">শেষ ওয়েব ব্যবহার</span>
                    <span className="text-xs font-black text-amber-900 block mt-1">
                      {selectedUserReport.user.lastWebActiveAt
                        ? new Date(selectedUserReport.user.lastWebActiveAt).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                        : 'ভিজিট করেনি'}
                    </span>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    <span className="text-[10px] font-bold text-slate-600 block">সর্বমোট কাজ/এন্ট্রি</span>
                    <span className="text-xl font-black text-slate-900 font-mono">
                      {selectedUserReport.counts.reminders + selectedUserReport.counts.notes + selectedUserReport.counts.expenses + selectedUserReport.counts.incomes + selectedUserReport.counts.debts}
                    </span>
                    <span className="text-[10px] text-slate-500 block mt-0.5">সব ফিচার মিলিয়ে</span>
                  </div>
                </div>

                {/* Feature Usage Breakdown */}
                <div>
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">কোন ফিচার কতটুকু ব্যবহার করেছে</h4>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 text-center">
                    {[
                      { label: 'রিমাইন্ডার', val: selectedUserReport.counts.reminders },
                      { label: 'নোট', val: selectedUserReport.counts.notes },
                      { label: 'খরচ', val: selectedUserReport.counts.expenses },
                      { label: 'আয়', val: selectedUserReport.counts.incomes },
                      { label: 'দেনা-পাওনা', val: selectedUserReport.counts.debts },
                      { label: 'উইশ', val: selectedUserReport.counts.wishes },
                      { label: 'ফাইল', val: selectedUserReport.counts.documents },
                      { label: 'বিনিয়োগ', val: selectedUserReport.counts.investments }
                    ].map((item) => (
                      <div key={item.label} className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                        <span className="text-sm font-black text-slate-800 block font-mono">{item.val}</span>
                        <span className="text-[10px] font-semibold text-slate-500 block truncate">{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Date-by-date Usage Log */}
                <div>
                  <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                    কবে কবে ব্যবহার করেছে (তারিখ অনুযায়ী)
                  </h4>
                  {selectedUserReport.dailyLogs.length === 0 ? (
                    <div className="text-xs text-slate-400 bg-slate-50 rounded-2xl p-4 text-center border border-slate-100">
                      এখনো কোনো দৈনিক ব্যবহারের লগ রেকর্ড হয়নি (অ্যাক্টিভিটি হলেই এখানে তারিখ দেখাবে)।
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-2xl overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 text-slate-500 font-bold">
                          <tr>
                            <th className="py-2 px-3 text-left">তারিখ</th>
                            <th className="py-2 px-3 text-center">WhatsApp মেসেজ</th>
                            <th className="py-2 px-3 text-center">ওয়েব ব্যবহার</th>
                            <th className="py-2 px-3 text-right">শেষ সময়</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedUserReport.dailyLogs.map((log) => {
                            const lastTime = log.lastWhatsAppAt || log.lastWebAt;
                            return (
                              <tr key={log.dateStr} className="hover:bg-slate-50/70">
                                <td className="py-2 px-3 font-bold text-slate-800">
                                  {new Date(`${log.dateStr}T12:00:00+06:00`).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })}
                                </td>
                                <td className="py-2 px-3 text-center font-mono font-bold text-emerald-700">
                                  {log.whatsappCount}টি
                                </td>
                                <td className="py-2 px-3 text-center font-mono font-semibold text-indigo-700">
                                  {log.webCount} বার
                                </td>
                                <td className="py-2 px-3 text-right text-slate-500">
                                  {lastTime ? new Date(lastTime).toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' }) : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Recent WhatsApp Messages */}
                {selectedUserReport.recentMessages.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                      সাম্প্রতিক WhatsApp মেসেজ
                    </h4>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {selectedUserReport.recentMessages.map((m, idx) => (
                        <div key={idx} className="bg-emerald-50/50 border border-emerald-100 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-800 font-medium truncate">💬 {m.text}</span>
                          <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                            {new Date(m.at).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Recent Created Items */}
                {selectedUserReport.recentActions.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                      সাম্প্রতিক তৈরি করা তথ্য
                    </h4>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {selectedUserReport.recentActions.map((act, idx) => (
                        <div key={idx} className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[10px] font-bold text-slate-600 shrink-0">
                              {act.kind}
                            </span>
                            <span className="text-slate-800 font-medium truncate">{act.title}</span>
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {new Date(act.at).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
