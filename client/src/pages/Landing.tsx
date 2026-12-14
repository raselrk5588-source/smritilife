import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { getWhatsAppBotUrl } from '../config/whatsapp';
import { 
  Bell, 
  MessageCircle, 
  Cake, 
  FileText, 
  CreditCard, 
  Monitor, 
  Check, 
  ArrowRight, 
  Menu, 
  X,
  Crown,
  ChevronDown,
  Sparkles,
  HelpCircle,
  LogIn,
  Bot,
  Zap,
  ShieldCheck,
  CheckCheck,
  AlarmClock,
  Wallet,
  HandCoins,
  Pill,
  Moon,
  FolderLock,
  ListTodo,
  Mic,
  Store,
  Loader2,
  User,
  Phone,
  Gift,
  ShieldAlert,
  FileOutput,
  Droplet,
  Baby
} from 'lucide-react';

const heroFeatures = [
  {
    badge: 'জরুরি কাজের রিমাইন্ডার',
    title: 'জরুরি কাজ ভুলে গেছেন?',
    highlight: 'SmritiLife সাথে থাকলে কাজ আর কখনো ভুলবেন না!',
    subtitle: 'অফিসের কাজ, মিটিং বা দৈনন্দিন জরুরি দায়িত্ব—সময়ের ঠিক আগেই আপনার WhatsApp-এ পৌঁছে যাবে স্বয়ংক্রিয় রিমাইন্ডার।'
  },
  {
    badge: 'বিশেষ দিনের শুভেচ্ছা',
    title: 'প্রিয়জনের জন্মদিন ভুলে গেছেন?',
    highlight: 'সঠিক সময়ে আন্তরিক শুভেচ্ছা পাঠিয়ে সম্পর্ক রাখুন সতেজ!',
    subtitle: 'পরিবার বা প্রিয় মানুষের বিশেষ দিনটিতে আপনার পক্ষ থেকে সঠিক সময়ে মিষ্টি শুভেচ্ছা বার্তা পৌঁছে দেবে SmritiLife।'
  },
  {
    badge: 'স্বাস্থ্য ও ওষুধ রিমাইন্ডার',
    title: 'নিয়মিত ওষুধ খেতে ভুলে যাচ্ছেন?',
    highlight: 'স্বাস্থ্য সচেতনতায় সঠিক সময়ে ওষুধের অ্যালার্ট!',
    subtitle: 'সকাল, দুপুর কিংবা রাতে ওষুধের সঠিক সময় মিস হওয়ার সুযোগ নেই—সঠিক মুহূর্তে WhatsApp মেসেজে সতর্ক থাকুন।'
  },
  {
    badge: 'নোট ও কাজের তালিকা',
    title: 'বাজারের তালিকা বা নোট মনে নেই?',
    highlight: 'এক নিমেষে গুছিয়ে রাখুন সবকিছু আপনার হাতের মুঠোয়!',
    subtitle: 'কেনাকাটার ফর্দ, জরুরি আইডিয়া বা নোট—সহজে সেভ করে রাখুন এবং যেকোনো সময় প্রয়োজনমতো হাতের কাছে পান।'
  },
  {
    badge: 'বিল ও ডেডলাইন রিমাইন্ডার',
    title: 'বিদ্যুৎ বিলের ডেডলাইন মনে নেই?',
    highlight: 'বিল বা ডেডলাইন পার হওয়ার আগেই সতর্ক থাকুন!',
    subtitle: 'অফিসের গুরুত্বপূর্ণ ডেডলাইন, বাসা ভাড়া কিংবা ইউটিলিটি বিলের সঠিক রিমাইন্ডার নিশ্চিত করে টেনশনমুক্ত থাকুন।'
  },
  {
    badge: 'দৈনিক খরচ ও ধার-দেনা',
    title: 'মাসের খরচের হিসাব রাখা কঠিন?',
    highlight: 'প্রতিটি টাকার নিখুঁত হিসাব রাখুন এক নিমেষে!',
    subtitle: 'বাজারে বা যাতায়াতে যা খরচ হলো তা মেসেজে লিখে রাখুন—ক্যাটাগরি ভিত্তিক মোট খরচের হিসাব পান স্বয়ংক্রিয়ভাবে।'
  },
  {
    badge: 'রমজান ও সেহরি ওয়েক-আপ',
    title: 'সেহরিতে ঘুম ভাঙা নিয়ে দুশ্চিন্তা?',
    highlight: 'সময়মতো ওয়েক-আপ অ্যালার্মে ঘুম ভাঙিয়ে দেবে SmritiLife!',
    subtitle: 'বাংলাদেশের ৬৪ জেলার সঠিক সেহরি ও ইফতারের সময়সূচী এবং ঘুম ভাঙানোর জন্য উচ্চশব্দে রিং অ্যালার্মের সুবিধা।'
  },
  {
    badge: 'জরুরি SOS ও ভয়েস কল',
    title: 'বিপদে পড়লে এক ক্লিকে সাহায্য!',
    highlight: 'WhatsApp অ্যালার্ট, লাইভ লোকেশন ও সরাসরি ভয়েস কল!',
    subtitle: '"SOS", "হেল্প" বা "বাঁচাও" লিখলেই আপনার জরুরি অভিভাবকদের কাছে তাৎক্ষণিক লোকেশন মেসেজ ও সরাসরি মোবাইল ফোন কল পৌঁছে যাবে।'
  },
  {
    badge: 'স্মার্ট PDF ও ইমেজ রিসাইজ',
    title: 'NID PDF বা পাসপোর্ট ছবি দরকার?',
    highlight: 'ছবি থেকেই ১ পেজে NID PDF ও অটো পাসপোর্ট সাইজ!',
    subtitle: '২ পাশের NID ছবি অটো-ক্রপ করে ১ পেজে PDF, যেকোনো ছবি পাসপোর্ট/কাস্টম সাইজ এবং লেখা থেকে PDF, Word ও TXT বানান নিমেষেই।'
  },
  {
    badge: 'পিরিয়ড ও প্রেগন্যান্সি কেয়ার',
    title: 'নারী স্বাস্থ্য ও মাতৃত্বকালীন যত্ন',
    highlight: 'পিরিয়ড সাইকেল ও সাপ্তাহিক প্রেগন্যান্সি ট্র্যাকার!',
    subtitle: 'সঠিক পিরিয়ড তারিখ ও ওভুলেশন পূর্বাভাস এবং গর্ভকালীন প্রতি সপ্তাহের শিশুর বৃদ্ধি, চেকআপ ও যত্নের সম্পূর্ণ গাইড পান WhatsApp-এই।'
  }
];

const faqs = [
  {
    question: 'SmritiLife কীভাবে কাজ করে?',
    answer: 'SmritiLife হলো আপনার ব্যক্তিগত AI WhatsApp Agent। ওয়েবসাইট বা সরাসরি WhatsApp-এ সাধারণ বাংলায় বার্তা পাঠিয়ে আপনি যেকোনো রিমাইন্ডার, নোট বা শুভেচ্ছা সেট করতে পারেন। নির্ধারিত সময়ে এটি স্বয়ংক্রিয়ভাবে আপনাকে WhatsApp মেসেজে জানিয়ে দেবে।'
  },
  {
    question: 'আমাকে কি আলাদা কোনো মোবাইল অ্যাপ ইনস্টল করতে হবে?',
    answer: 'একদমই না! আপনাকে কোনো অ্যাপ ডাউনলোড করতে হবে না। আপনার ফোনে আগে থেকেই থাকা সাধারণ WhatsApp-এর মাধ্যমেই সব সেবা চমৎকারভাবে পাবেন।'
  },
  {
    question: 'কী কাজে লাগে SmritiLife?',
    answer: 'দৈনন্দিন কাজের রিমাইন্ডার, ওয়েক-আপ অ্যালার্ম, ওষুধের রুটিন, জরুরি SOS অ্যালার্ট ও ভয়েস কল, স্মার্ট PDF/Word কনভার্টার, NID ১-পেজ PDF ও পাসপোর্ট ইমেজ রিসাইজ, পিরিয়ড ও প্রেগন্যান্সি ট্র্যাকার, দৈনিক খরচ ও ধার-দেনার হিসাব, বিশেষ দিনের শুভেচ্ছা এবং ডকুমেন্ট ভল্ট—সবকিছুই একটি WhatsApp অ্যাসিস্ট্যান্টে পাবেন।'
  },
  {
    question: 'আমি কি নিজের পাশাপাশি অন্যদের নম্বরেও মেসেজ পাঠাতে পারব?',
    answer: 'হ্যাঁ, অবশ্যই! আপনি নিজের জন্য রিমাইন্ডার নেওয়ার পাশাপাশি মা, বাবা, স্ত্রী বা প্রিয় বন্ধুর নম্বরেও নির্দিষ্ট সময়ে স্বয়ংক্রিয় শুভেচ্ছা বা রিমাইন্ডার পাঠাতে পারবেন।'
  },
  {
    question: 'সাবস্ক্রিপশন ফি কত এবং কীভাবে পেমেন্ট করব?',
    answer: 'SmritiLife-এর সব আনলিমিটেড প্রিমিয়াম সুবিধা উপভোগ করতে মাসিক চার্জ মাত্র ১৯০ টাকা। bKash-এর মাধ্যমে খুব সহজে ও নিরাপদে পেমেন্ট করে তাৎক্ষণিক সার্ভিস চালু করতে পারবেন।'
  }
];

export default function Landing() {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [currentFeatureIndex, setCurrentFeatureIndex] = useState(0);
  const [fade, setFade] = useState(true);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  // Auto rotate hero titles every 4 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setFade(false);
      setTimeout(() => {
        setCurrentFeatureIndex((prev) => (prev + 1) % heroFeatures.length);
        setFade(true);
      }, 250);
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  // Force normal font size on landing page
  useEffect(() => {
    const originalFontSize = document.documentElement.style.fontSize;
    document.documentElement.style.setProperty('font-size', '16px', 'important');
    return () => {
      document.documentElement.style.fontSize = originalFontSize;
    };
  }, []);

  const [isSubscribing, setIsSubscribing] = useState(false);

  // Free Trial Settings State (Configurable by Admin)
  const [isTrialEnabled, setIsTrialEnabled] = useState(true);
  const [trialDays, setTrialDays] = useState(3);

  // Free Trial Profile Completion Modal State
  const [showTrialModal, setShowTrialModal] = useState(false);
  const [trialName, setTrialName] = useState('');
  const [trialMobile, setTrialMobile] = useState('');
  const [trialDistrict, setTrialDistrict] = useState('Dhaka');
  const [isStartingTrial, setIsStartingTrial] = useState(false);

  // Fetch Public Trial Settings from Admin Configuration
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/users/trial-settings`)
      .then(res => res.json())
      .then(data => {
        if (data && data.success) {
          setIsTrialEnabled(data.isTrialEnabled !== false);
          if (data.trialDays) setTrialDays(Number(data.trialDays));
        }
      })
      .catch(() => {});
  }, []);

  // Click on "শুরু করুন" button
  const handleStartClick = () => {
    setMobileMenuOpen(false);
    const isAuth = localStorage.getItem('isAuthenticated') === 'true';
    const isSub = localStorage.getItem('isSubscribed') === 'true';
    const trialEndDate = localStorage.getItem('trialEndDate');
    const isTrialValid = Boolean(trialEndDate && new Date() < new Date(trialEndDate));

    if (isAuth) {
      if (isSub || isTrialValid) {
        navigate('/app');
      } else {
        navigate('/paywall');
      }
      return;
    }

    // If trial is turned off by admin:
    if (!isTrialEnabled) {
      navigate('/auth');
      return;
    }

    // Unregistered/Logged-out user: Show Profile Completion for Free Trial
    setShowTrialModal(true);
  };

  const handleStartTrialSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trialName.trim()) {
      toast.error('অনুগ্রহ করে আপনার নাম লিখুন');
      return;
    }
    const cleanMobile = trialMobile.replace(/[^\d]/g, '').replace(/^88(?=01)/, '');
    if (!/^01[3-9]\d{8}$/.test(cleanMobile)) {
      toast.error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)');
      return;
    }

    setIsStartingTrial(true);
    toast.loading(`${trialDays} দিনের ফ্রি ট্রায়াল চালু হচ্ছে...`, { id: 'trialStart' });

    try {
      let deviceId = localStorage.getItem('deviceId');
      if (!deviceId) {
        deviceId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
        localStorage.setItem('deviceId', deviceId);
      }

      const res = await fetch(`${import.meta.env.VITE_API_URL}/users/start-trial`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trialName.trim(),
          mobile: cleanMobile,
          whatsapp: cleanMobile,
          district: trialDistrict,
          deviceId
        })
      });

      const data = await res.json();

      if (res.ok && data.success) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('userName', data.user.name);
        localStorage.setItem('userMobile', data.user.mobile);
        localStorage.setItem('whatsappNumber', data.user.whatsapp || data.user.mobile);
        localStorage.setItem('isAuthenticated', 'true');
        localStorage.setItem('isSubscribed', data.user.isSubscribed ? 'true' : 'false');
        localStorage.setItem('isTrialActive', 'true');
        if (data.trialEndDate) {
          localStorage.setItem('trialEndDate', data.trialEndDate);
        }
        localStorage.setItem('isProfileCompleted', 'true');

        toast.success('🎉 প্রোফাইল সফল হয়েছে! WhatsApp ওপেন হচ্ছে...', { id: 'trialStart', duration: 3000 });
        setShowTrialModal(false);

        // Immediately open WhatsApp with /start smritilife so user initiates message to the agent first
        const whatsappUrl = getWhatsAppBotUrl('/start smritilife');
        window.location.href = whatsappUrl;
      } else if (data.status === 'TRIAL_EXPIRED') {
        toast.error(data.message || 'আপনার ফ্রি ট্রায়ালের মেয়াদ শেষ হয়ে গেছে। বিকাশ দিয়ে সাবস্ক্রাইব করুন।', { id: 'trialStart', duration: 5000 });
        setShowTrialModal(false);
        navigate('/paywall');
      } else {
        toast.error(data.message || 'ট্রায়াল শুরু করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', { id: 'trialStart' });
      }
    } catch (err: any) {
      console.error('start-trial error:', err);
      toast.error('সার্ভারের সাথে সংযোগ করা সম্ভব হয়নি। আবার চেষ্টা করুন।', { id: 'trialStart' });
    } finally {
      setIsStartingTrial(false);
    }
  };

  // Direct 1-click checkout: Initiates BDApps charging gateway directly
  const [showMsisdnModal, setShowMsisdnModal] = useState(false);
  const [msisdnInput, setMsisdnInput] = useState(() => localStorage.getItem('subscribeMsisdn') || '');

  const handleSubscribe = async (msisdnOverride?: unknown) => {
    const msisdn = (typeof msisdnOverride === 'string' ? msisdnOverride : localStorage.getItem('subscribeMsisdn') || '').trim();
    const token = localStorage.getItem('token');
    // Not logged in and no known number → ask for it first (bdapps needs msisdn to skip the bKash/Robi selection page)
    if (!isSubscribing && !token && !/^01\d{9}$/.test(msisdn)) {
      setMobileMenuOpen(false);
      setShowMsisdnModal(true);
      return;
    }
    if (isSubscribing) return;
    setMobileMenuOpen(false);
    setIsSubscribing(true);
    toast.loading('পেমেন্ট গেটওয়েতে পাঠানো হচ্ছে...', { id: 'gatewayRedirect' });

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const redirectUrl = `${window.location.origin}/subscription-return`;

      const res = await fetch(`${import.meta.env.VITE_API_URL}/subscription/bkash/init`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          redirectUrl,
          ...(msisdn ? { msisdn } : {})
        })
      });

      const data = await res.json();

      if (res.ok && data.success && data.authorizationUrl) {
        if (data.requestId) {
          localStorage.setItem('pendingBkashRequestId', data.requestId);
        }
        toast.success('পেমেন্ট পেজে নিয়ে যাওয়া হচ্ছে...', { id: 'gatewayRedirect' });
        if (msisdn) localStorage.setItem('subscribeMsisdn', msisdn);
        window.location.href = data.authorizationUrl;
      } else if (data.needMsisdn) {
        setIsSubscribing(false);
        toast.dismiss('gatewayRedirect');
        setShowMsisdnModal(true);
      } else {
        setIsSubscribing(false);
        const errMsg = data.message || 'সাবস্ক্রিপশন শুরু করা যাচ্ছে না। অনুগ্রহ করে আবার চেষ্টা করুন।';
        toast.error(errMsg, { id: 'gatewayRedirect', duration: 5000 });
      }
    } catch (err: any) {
      setIsSubscribing(false);
      console.error('Subscription init error:', err);
      toast.error('সার্ভারের সাথে সংযোগ করা সম্ভব হয়নি। আবার চেষ্টা করুন।', { id: 'gatewayRedirect' });
    }
  };

  const handleOpenWhatsApp = () => {
    setMobileMenuOpen(false);
    const whatsappUrl = getWhatsAppBotUrl('হ্যালো স্মৃতি লাইফ, আমি জানতে চাই...');
    window.open(whatsappUrl, '_blank');
  };

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const currentHero = heroFeatures[currentFeatureIndex];

  return (
    <div className="relative min-h-screen bg-[#F4F9F6] text-slate-800 font-sans selection:bg-[#0A7756]/20 selection:text-[#0A7756] flex flex-col antialiased overflow-x-clip">
      
      {/* AMBIENT GLOWING MESH ORBS (MODERN AI GLASS AESTHETIC) */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[450px] bg-gradient-to-tr from-emerald-200/40 via-teal-100/30 to-emerald-300/20 rounded-full blur-[130px] pointer-events-none -z-10" />
      <div className="absolute top-[650px] -right-32 w-[550px] h-[550px] bg-gradient-to-br from-emerald-100/40 via-teal-200/25 to-transparent rounded-full blur-[120px] pointer-events-none -z-10" />
      <div className="absolute top-[1400px] -left-32 w-[600px] h-[600px] bg-gradient-to-tr from-teal-100/30 via-emerald-100/30 to-transparent rounded-full blur-[130px] pointer-events-none -z-10" />
      
      {/* SUBTLE TECH DOT GRID OVERLAY */}
      <div className="absolute inset-0 bg-[radial-gradient(#0A7756_1px,transparent_1px)] [background-size:28px_28px] opacity-[0.06] pointer-events-none -z-10" />

      {/* 1. TOP NAVBAR (GLASSMORPHISM) */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-white/85 backdrop-blur-2xl border-b border-slate-200/60 shadow-[0_4px_30px_rgba(10,119,86,0.05)] transition-all">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between">
          
          {/* Logo with Robot AI Avatar & AI Badge */}
          <div 
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2 sm:gap-2.5 cursor-pointer select-none group shrink-0"
          >
            <div className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center group-hover:scale-105 transition-all duration-300 shrink-0">
              <img 
                src="/smritilifeIcon.gif" 
                alt="SmritiLife AI" 
                className="w-full h-full object-contain" 
              />
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-xl sm:text-[26px] font-black tracking-tight text-slate-900">
                Smriti<span className="text-[#0A7756]">Life</span>
              </span>
              <span className="hidden sm:inline-flex text-[10px] font-black tracking-wider uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-[#0A7756] border border-emerald-500/20 shadow-xs">
                AI Agent
              </span>
            </div>
          </div>

          {/* Right Controls (Desktop & Mobile) */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              onClick={() => navigate('/auth')}
              className="inline-flex items-center gap-1.5 text-slate-700 hover:text-[#0A7756] font-bold px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-white/70 hover:bg-white border border-slate-200/80 shadow-xs backdrop-blur-md transition-all cursor-pointer whitespace-nowrap active:scale-95"
            >
              <LogIn className="w-3.5 h-3.5 text-[#0A7756]" />
              <span>লগইন</span>
            </button>
          </div>

        </div>
      </header>

      {/* Spacer to preserve natural flow underneath the fixed header */}
      <div className="h-16 sm:h-20 shrink-0" aria-hidden="true" />

      {/* 2. HERO SECTION (AI AGENT & LIVE CHAT SIMULATION) */}
      <section className="relative overflow-hidden pt-4 sm:pt-8 pb-6 sm:pb-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-8 items-center">
            
            {/* Left Hero Content (7 Cols) */}
            <div className="lg:col-span-7 space-y-3 sm:space-y-5 text-left">
              
              {/* Dynamic AI Badge & Live Indicator */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2.5 bg-white/80 backdrop-blur-xl text-[#0A7756] font-bold text-xs sm:text-sm px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-full border border-emerald-500/20 shadow-xs">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                  </span>
                  <span>{currentHero.badge}</span>
                </div>

                {/* Scenario Indicators (Clickable glass pills) */}
                <div className="flex items-center gap-1.5 p-1 bg-white/60 backdrop-blur-md rounded-full border border-slate-200/60 shadow-xs">
                  {heroFeatures.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setFade(false);
                        setTimeout(() => {
                          setCurrentFeatureIndex(idx);
                          setFade(true);
                        }, 150);
                      }}
                      className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                        currentFeatureIndex === idx
                          ? 'w-7 bg-gradient-to-r from-[#0A7756] to-[#12A57A] shadow-xs'
                          : 'w-2 bg-slate-300 hover:bg-slate-400'
                      }`}
                      aria-label={`Go to scenario ${idx + 1}`}
                    />
                  ))}
                </div>
              </div>

              {/* Dynamic Rotating Headline with Smooth Fade (Compact & Stable) */}
              <div className={`transition-opacity duration-300 min-h-[140px] sm:min-h-[160px] md:min-h-[180px] lg:min-h-[200px] flex flex-col justify-start ${
                fade ? 'opacity-100' : 'opacity-0'
              }`}>
                <h1 className="text-2xl sm:text-4xl md:text-5xl lg:text-[50px] font-black text-slate-900 leading-[1.2] tracking-tight">
                  {currentHero.title}
                </h1>
                <p className="text-lg sm:text-2xl font-black bg-gradient-to-r from-[#0A7756] via-teal-600 to-[#12A57A] bg-clip-text text-transparent mt-1.5 sm:mt-2.5 leading-snug">
                  {currentHero.highlight}
                </p>
                <p className="text-sm sm:text-base md:text-lg text-slate-600 leading-relaxed font-normal mt-2 sm:mt-3 max-w-xl">
                  {currentHero.subtitle}
                </p>
              </div>

            </div>

            {/* Right Hero Graphic: Phone Mockup Showing Live AI WhatsApp Experience */}
            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <div className="relative w-full max-w-[340px] sm:max-w-[375px]">
                
                {/* Ambient glowing radial orbs behind the phone */}
                <div className="absolute -right-8 top-12 w-32 h-32 bg-emerald-400/20 rounded-full blur-2xl -z-10" />
                <div className="absolute -left-8 bottom-12 w-32 h-32 bg-teal-400/20 rounded-full blur-2xl -z-10" />

                {/* Smartphone Device Frame */}
                <div className="bg-slate-900 rounded-[3rem] p-3.5 shadow-[0_25px_65px_-10px_rgba(10,119,86,0.35)] border-[5px] border-slate-800">
                  
                  {/* Phone Screen with Glass Texture */}
                  <div className="bg-[#EFEAE2] rounded-[2.3rem] overflow-hidden border border-slate-200/50 flex flex-col text-slate-800 min-h-[510px]">
                    
                    {/* Status Bar */}
                    <div className="h-7 bg-[#075E54] px-6 flex justify-between items-center text-[10px] font-bold text-white/80">
                      <span>9:41</span>
                      <div className="w-16 h-3 bg-black/40 rounded-full mx-auto" />
                      <div className="flex items-center gap-1 text-[10px]">
                        <span>4G</span>
                        <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                        <span>98%</span>
                      </div>
                    </div>

                    {/* WhatsApp Top Header with Verified AI Badge */}
                    <div className="bg-[#075E54] px-4 py-2.5 text-white flex items-center justify-between shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 flex items-center justify-center shrink-0">
                          <img 
                            src="/smritilifeIcon.gif" 
                            alt="SmritiLife AI" 
                            className="w-full h-full object-contain" 
                          />
                        </div>
                        <div>
                          <div className="text-xs font-bold flex items-center gap-1 leading-tight">
                            <span>SmritiLife AI</span>
                            <CheckCheck className="w-3.5 h-3.5 text-emerald-300 inline" />
                          </div>
                          <div className="text-[10px] text-emerald-200 font-medium">Online • Smart Assistant</div>
                        </div>
                      </div>
                    </div>

                    {/* Realistic WhatsApp Chat Stream */}
                    <div className="p-3.5 space-y-3 flex-1 flex flex-col justify-end text-xs">
                      
                      {/* Date Bubble */}
                      <div className="text-center my-1">
                        <span className="bg-white/80 backdrop-blur-md text-slate-500 text-[10px] px-2.5 py-0.5 rounded-md shadow-xs">
                          আজ
                        </span>
                      </div>

                      {/* Message 1: User Request */}
                      <div className="self-end max-w-[85%] bg-[#D9FDD3] rounded-2xl rounded-tr-xs p-2.5 shadow-xs text-slate-800">
                        <p className="leading-snug text-[11px]">
                          কাল সকাল ৯টায় প্রেসক্রিপশনের ওষুধ খাওয়ার কথা মনে করিয়ে দিও তো 💊
                        </p>
                        <div className="flex items-center justify-end gap-1 text-[9px] text-slate-400 mt-1">
                          <span>8:49 AM</span>
                          <CheckCheck className="w-3 h-3 text-sky-500" />
                        </div>
                      </div>

                      {/* Message 2: AI Bot Confirmation */}
                      <div className="self-start max-w-[88%] bg-white rounded-2xl rounded-tl-xs p-2.5 shadow-xs text-slate-800 border border-slate-100">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-[#0A7756] mb-0.5">
                          <Sparkles className="w-3 h-3 text-emerald-500" />
                          <span>রিমাইন্ডার সেট সম্পন্ন!</span>
                        </div>
                        <p className="leading-snug text-[11px] text-slate-700">
                          কাল সকাল ৯:০০ টায় ঠিক সময়ে আপনাকে WhatsApp-এ অ্যালার্ট দেওয়া হবে।
                        </p>
                        <div className="text-right text-[9px] text-slate-400 mt-1">
                          8:49 AM
                        </div>
                      </div>

                      {/* Message 3: User Request 2 */}
                      <div className="self-end max-w-[85%] bg-[#D9FDD3] rounded-2xl rounded-tr-xs p-2.5 shadow-xs text-slate-800">
                        <p className="leading-snug text-[11px]">
                          আর ১২ তারিখ ওয়াইফের জন্মদিনের উইশ রাত ১২টায় পাঠাতে হবে 🎂
                        </p>
                        <div className="flex items-center justify-end gap-1 text-[9px] text-slate-400 mt-1">
                          <span>8:50 AM</span>
                          <CheckCheck className="w-3 h-3 text-sky-500" />
                        </div>
                      </div>

                      {/* Message 4: AI Bot Schedule */}
                      <div className="self-start max-w-[88%] bg-white rounded-2xl rounded-tl-xs p-2.5 shadow-xs text-slate-800 border border-slate-100">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-rose-500 mb-0.5">
                          <Cake className="w-3 h-3" />
                          <span>জন্মদিনের শুভেচ্ছা শিডিউলড!</span>
                        </div>
                        <p className="leading-snug text-[11px] text-slate-700">
                          ১২ নভেম্বর রাত ১২:০০ টায় আপনার পক্ষ থেকে আন্তরিক শুভেচ্ছা বার্তা পৌঁছে যাবে।
                        </p>
                        <div className="text-right text-[9px] text-slate-400 mt-1">
                          8:50 AM
                        </div>
                      </div>

                      {/* AI Status Banner inside chat */}
                      <div className="mt-2 text-center">
                        <div className="inline-flex items-center gap-1.5 bg-emerald-100/90 text-[#0A7756] text-[10px] font-bold py-1 px-3 rounded-full shadow-xs">
                          <Zap className="w-3 h-3 text-emerald-600 fill-emerald-600" />
                          <span>২৪/৭ একটিভ AI অ্যাসিস্ট্যান্ট</span>
                        </div>
                      </div>

                    </div>

                    {/* Bottom Home Indicator */}
                    <div className="h-6 bg-[#EFEAE2] flex items-center justify-center">
                      <div className="w-24 h-1 bg-slate-400/60 rounded-full" />
                    </div>

                  </div>
                </div>

              </div>
            </div>

          </div>
        </div>
      </section>

      {/* 3. 10-FEATURE BENTO CARDS (কী কী কাজে লাগে) - FROSTED GLASS CARDS */}
      <section id="features" className="pt-2 pb-10 sm:pb-14 relative">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          
          <div className="text-center mb-7 sm:mb-10">
            <div className="inline-flex items-center gap-2 bg-white/80 backdrop-blur-md text-[#0A7756] font-bold text-xs sm:text-sm px-3.5 py-1.5 rounded-full border border-emerald-500/20 shadow-xs mb-3">
              <Sparkles className="w-3.5 h-3.5 text-[#0A7756]" />
              <span>স্মার্ট AI সুবিধা সমূহ</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              দৈনন্দিন জীবনের কী কী কাজে লাগে?
            </h2>
            <p className="text-sm sm:text-base text-slate-600 font-medium mt-2 max-w-xl mx-auto">
              কাজের রিমাইন্ডার থেকে শুরু করে খরচের হিসাব—সবকিছু গুছিয়ে রাখার অল-ইন-ওয়ান AI সহকারী
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 sm:gap-6">
            
            {/* Feature 1: Reminders & Alarm */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(10,119,86,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-[#0A7756] to-[#12A57A] text-white flex items-center justify-center mb-4 shadow-md shadow-[#0A7756]/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <AlarmClock className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">রিমাইন্ডার ও ওয়েক-আপ অ্যালার্ম</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                জরুরি কাজ, মিটিং কিংবা ঘুম ভাঙানোর ওয়েক-আপ অ্যালার্ম—কোনো কিছুই আর মিস হবে না।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-[#0A7756] bg-emerald-50 px-3 py-1 rounded-full">
                ⏰ ৩ বার পর্যন্ত রিং অ্যালার্ট
              </span>
            </div>

            {/* Feature 2: Expense Tracker */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(13,148,136,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-teal-600 to-emerald-500 text-white flex items-center justify-center mb-4 shadow-md shadow-teal-600/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <Wallet className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">দৈনিক ও মাসিক খরচ ট্র্যাকার</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                মেসেজে খরচের কথা লিখলেই (যেমন: "বাজারে ৫০০ টাকা") স্বয়ংক্রিয়ভাবে হিসাব ও ক্যাটাগরি তৈরি হবে।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 bg-teal-50 px-3 py-1 rounded-full">
                💰 স্বয়ংক্রিয় ব্যালেন্স হিসাব
              </span>
            </div>

            {/* Feature 3: Debt / Udhar Tracker */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(245,158,11,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-500 text-white flex items-center justify-center mb-4 shadow-md shadow-amber-500/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <HandCoins className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">ধার-দেনা ও বাকি খাতা</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                কাকে কত টাকা ধার দিয়েছেন বা কার কাছে কত লোন—নাম ধরে নিখুঁত বাকি ও উসুলের হিসাব রাখুন।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-full">
                🤝 ব্যক্তিভিত্তিক বাকি খাতা
              </span>
            </div>

            {/* Feature 4: Medicine Routine */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(239,68,68,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-rose-500 to-red-600 text-white flex items-center justify-center mb-4 shadow-md shadow-rose-500/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <Pill className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">ওষুধের রুটিন রিমাইন্ডার</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                প্রেসক্রিপশন অনুযায়ী সকাল, দুপুর, রাতের ওষুধ খাওয়ার আগে বা পরে সময়মতো রিমাইন্ডার পাবেন।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 bg-rose-50 px-3 py-1 rounded-full">
                💊 কোর্স ও ডোজ অ্যালার্ট
              </span>
            </div>

            {/* Feature 5: AI Smart Wish Card */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(236,72,153,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-pink-500 to-rose-400 text-white flex items-center justify-center mb-4 shadow-md shadow-pink-500/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <Cake className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">বিশেষ দিনের শুভেচ্ছা</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                প্রিয় মানুষের জন্মদিন বা অ্যানিভার্সারিতে আপনার পক্ষ থেকে আকর্ষণীয় এআই উইশ কার্ড পৌঁছে যাবে।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-pink-700 bg-pink-50 px-3 py-1 rounded-full">
                🎉 অ্যানিমেটেড উইশ কার্ড
              </span>
            </div>

            {/* Feature 6: Ramadan & Prayer */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(20,184,166,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex items-center justify-center mb-4 shadow-md shadow-emerald-600/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <Moon className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">রমজান ও সেহরি ওয়েক-আপ</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                দেশের ৬৪ জেলার সঠিক সেহরি ও ইফতারের লাইভ সময়সূচী, সেহরির অ্যালার্ম এবং প্রয়োজনীয় দোয়া।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 bg-teal-50 px-3 py-1 rounded-full">
                🌙 সেহরি অ্যালার্ম ও দোয়া
              </span>
            </div>

            {/* Feature 7: Document & Prescription Vault */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(99,102,241,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center mb-4 shadow-md shadow-blue-600/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <FolderLock className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">প্রেসক্রিপশন ও ফাইল ভল্ট</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                জরুরি প্রেসক্রিপশন বা মেমোর ছবি পাঠিয়ে সুরক্ষিত রাখুন এবং যেকোনো সময় চেয়ে নিলেই ফেরত পান।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 px-3 py-1 rounded-full">
                🔒 নিরাপদ ক্লাউড ভল্ট
              </span>
            </div>

            {/* Feature 8: Smart Notes & Vault */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(14,165,233,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-sky-500 to-blue-500 text-white flex items-center justify-center mb-4 shadow-md shadow-sky-500/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <FileText className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">নোট ও তথ্য ভল্ট</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                বাসার ঠিকানা, রক্তের গ্রুপ বা ওয়াইফাই পাসওয়ার্ড সেভ রাখুন—জিজ্ঞেস করলেই সাথে সাথে উত্তর পাবেন।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 bg-sky-50 px-3 py-1 rounded-full">
                📋 তথ্য মনে রাখার স্বস্তি
              </span>
            </div>

            {/* Feature 9: To-Do & Checklist */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(168,85,247,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-purple-500 to-violet-600 text-white flex items-center justify-center mb-4 shadow-md shadow-purple-500/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <ListTodo className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">টু-ডু ও বাজারের ফর্দ</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                কেনাকাটার ফর্দ কিংবা কাজের চেকলিস্ট সহজে বানিয়ে রাখুন এবং সম্পন্ন হলে টিকচিহ্ন দিয়ে আপডেট করুন।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-purple-50 px-3 py-1 rounded-full">
                🛒 স্মার্ট চেকলিস্ট
              </span>
            </div>

            {/* Feature 10: Bangla Voice Notes */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(249,115,22,0.12)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-orange-500 to-amber-600 text-white flex items-center justify-center mb-4 shadow-md shadow-orange-500/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <Mic className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">সরাসরি বাংলা ভয়েস কমান্ড</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                লিখতে ইচ্ছে না হলে সরাসরি WhatsApp-এ বাংলায় ভয়েস নোট পাঠান—এআই শুনে বুঝে কাজ করে দেবে।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-orange-700 bg-orange-50 px-3 py-1 rounded-full">
                🎙️ ভয়েস এআই প্রসেসিং
              </span>
            </div>

            {/* Feature 11: Emergency SOS & Voice Call */}
            <div className="bg-white/80 backdrop-blur-xl border border-red-200/70 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(220,38,38,0.05)] hover:shadow-[0_20px_45px_rgba(220,38,38,0.16)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-red-600 to-rose-500 text-white flex items-center justify-center mb-4 shadow-md shadow-red-600/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <ShieldAlert className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">জরুরি SOS অ্যালার্ট ও ভয়েস কল</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                বিপদে "SOS", "হেল্প" বা "বাঁচাও" লিখলেই জরুরি কন্টাক্টদের কাছে লাইভ লোকেশন মেসেজ ও সরাসরি মোবাইল ফোন কল চলে যাবে।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-50 px-3 py-1 rounded-full">
                🚨 লাইভ লোকেশন + সরাসরি কল
              </span>
            </div>

            {/* Feature 12: Smart PDF, Word, NID 1-Page & Passport Image Resize */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(6,182,212,0.14)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-600 text-white flex items-center justify-center mb-4 shadow-md shadow-cyan-600/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <FileOutput className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">স্মার্ট PDF, Word ও পাসপোর্ট সাইজ</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                NID-এর ২ পাশ অটো-ক্রপ করে ১ পেজে PDF, ফুল ছবি থেকে পাসপোর্ট/কাস্টম সাইজ এবং লেখা বা ফাইল থেকে PDF, Word ও TXT বানান।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-cyan-800 bg-cyan-50 px-3 py-1 rounded-full">
                📄 NID ১-পেজ PDF ও PP রিসাইজ
              </span>
            </div>

            {/* Feature 13: Period Cycle Tracker */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(219,39,119,0.14)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-pink-600 to-fuchsia-500 text-white flex items-center justify-center mb-4 shadow-md shadow-pink-600/25 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <Droplet className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">পিরিয়ড সাইকেল ট্র্যাকার</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                পরবর্তী পিরিয়ডের সম্ভাব্য তারিখ, ওভুলেশন ও ফার্টাইল উইন্ডোর হিসাব এবং সময়মতো গোপন WhatsApp রিমাইন্ডার পান।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-pink-700 bg-pink-50 px-3 py-1 rounded-full">
                🌸 স্মার্ট সাইকেল ও ওভুলেশন গাইড
              </span>
            </div>

            {/* Feature 14: Pregnancy Care Tracker */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(147,51,234,0.14)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-violet-600 to-pink-500 text-white flex items-center justify-center mb-4 shadow-md shadow-violet-600/25 group-hover:scale-110 group-hover:-rotate-3 transition-transform">
                <Baby className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">প্রেগন্যান্সি কেয়ার ট্র্যাকার</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4">
                প্রতি সপ্তাহে শিশুর বৃদ্ধি, সম্ভাব্য ডেলিভারি তারিখ (EDD), মায়ের পুষ্টি ও ডাক্তারের চেকআপ রিমাইন্ডার পান সহজেই।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 bg-violet-50 px-3 py-1 rounded-full">
                🤰 সাপ্তাহিক মা ও শিশুর যত্ন
              </span>
            </div>

            {/* Feature 11: Messenger AI Shop SaaS */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 p-5 sm:p-6 rounded-3xl shadow-[0_10px_30px_rgba(0,0,0,0.03)] hover:shadow-[0_20px_45px_rgba(10,119,86,0.18)] hover:-translate-y-2 transition-all duration-300 flex flex-col items-center text-center group sm:col-span-2 lg:col-span-1 xl:col-span-2 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/40 border-emerald-500/20">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-[#063828] to-[#0A543A] text-emerald-400 flex items-center justify-center mb-4 shadow-md shadow-emerald-950/20 group-hover:scale-110 group-hover:rotate-3 transition-transform">
                <Store className="w-7 h-7" />
              </div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 text-[10px] font-extrabold uppercase mb-1.5 border border-emerald-400/30">
                <span>F-Commerce SaaS</span>
              </div>
              <h3 className="font-black text-slate-900 text-lg mb-1.5">মেসেঞ্জার এআই সেলস শপ</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed mb-4 max-w-md">
                আপনার ফেসবুক পেজ কানেক্ট করলেই এআই ২৪/৭ কাস্টমারদের সাথে বাংলায় কথা বলে পণ্যের তথ্য দেবে, নাম-ফোন-ঠিকানা নিয়ে অর্ডার কনফার্ম করবে এবং তৎক্ষণাৎ আপনার হোয়াটসঅ্যাপে অর্ডার অ্যালার্ট পাঠাবে।
              </p>
              <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/80 px-3.5 py-1 rounded-full">
                🚀 ২৪/৭ অটো সেলস ও ক্যাটালগ
              </span>
            </div>

          </div>
        </div>
      </section>

      {/* 4. HOW TO USE? (3 STEPS) (কীভাবে কাজ করে) - CONNECTED GLASS STEPS */}
      <section id="how-it-works" className="py-8 sm:py-10 relative">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          
          {/* Section Heading */}
          <div className="text-center mb-6 sm:mb-8">
            <div className="inline-flex items-center gap-2 bg-white/80 backdrop-blur-md text-[#0A7756] font-bold text-xs sm:text-sm px-3.5 py-1.5 rounded-full border border-emerald-500/20 shadow-xs mb-3">
              <Zap className="w-3.5 h-3.5 text-[#0A7756]" />
              <span>সহজ ৩ ধাপ</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              কীভাবে ব্যবহার করবেন?
            </h2>
            <p className="text-sm sm:text-base text-slate-600 font-medium mt-1.5">
              কোনো জটিলতা ছাড়াই মাত্র ১ মিনিটে শুরু করুন
            </p>
          </div>

          {/* Steps Horizontal Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 md:gap-6 relative">
            
            {/* Step 1 */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 rounded-2xl md:rounded-3xl p-3.5 sm:p-4 md:p-6 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all flex flex-row md:flex-col items-center md:items-center text-left md:text-center gap-3.5 md:gap-0 relative group">
              <div className="relative shrink-0 md:mb-4">
                <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-emerald-50/80 text-[#0A7756] flex items-center justify-center border border-emerald-100/60 group-hover:scale-105 transition-transform">
                  <MessageCircle className="w-6 h-6 md:w-7 md:h-7" />
                </div>
                <span className="absolute -top-1.5 -left-1.5 md:-top-2 md:-right-2 md:left-auto w-5 h-5 md:w-6 md:h-6 rounded-full bg-gradient-to-tr from-[#0A7756] to-[#12A57A] text-white text-[11px] md:text-xs font-black flex items-center justify-center shadow-xs">
                  1
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-900 text-sm sm:text-base md:text-lg mb-0.5 md:mb-2">
                  বাংলায় মেসেজ বা ভয়েস দিন
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">
                  WhatsApp বা ওয়েবসাইটে আপনার কাজ, মিটিং বা প্রয়োজনীয় নোট সাধারণ কথায় লিখে বা মুখে বলুন।
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 rounded-2xl md:rounded-3xl p-3.5 sm:p-4 md:p-6 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all flex flex-row md:flex-col items-center md:items-center text-left md:text-center gap-3.5 md:gap-0 relative group">
              <div className="relative shrink-0 md:mb-4">
                <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-amber-50/80 text-amber-600 flex items-center justify-center border border-amber-100/60 group-hover:scale-105 transition-transform">
                  <Bot className="w-6 h-6 md:w-7 md:h-7" />
                </div>
                <span className="absolute -top-1.5 -left-1.5 md:-top-2 md:-right-2 md:left-auto w-5 h-5 md:w-6 md:h-6 rounded-full bg-gradient-to-tr from-amber-500 to-orange-500 text-white text-[11px] md:text-xs font-black flex items-center justify-center shadow-xs">
                  2
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-900 text-sm sm:text-base md:text-lg mb-0.5 md:mb-2">
                  AI নিজে থেকে সেট করবে
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">
                  আমাদের স্মার্ট AI স্বয়ংক্রিয়ভাবে তারিখ ও সময় বুঝে নিয়ে আপনার জন্য নিখুঁত রিমাইন্ডার সাজিয়ে নেবে।
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="bg-white/80 backdrop-blur-xl border border-white/80 rounded-2xl md:rounded-3xl p-3.5 sm:p-4 md:p-6 shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all flex flex-row md:flex-col items-center md:items-center text-left md:text-center gap-3.5 md:gap-0 relative group">
              <div className="relative shrink-0 md:mb-4">
                <div className="w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-teal-50/80 text-teal-600 flex items-center justify-center border border-teal-100/60 group-hover:scale-105 transition-transform">
                  <Bell className="w-6 h-6 md:w-7 md:h-7" />
                </div>
                <span className="absolute -top-1.5 -left-1.5 md:-top-2 md:-right-2 md:left-auto w-5 h-5 md:w-6 md:h-6 rounded-full bg-gradient-to-tr from-[#25D366] to-teal-500 text-white text-[11px] md:text-xs font-black flex items-center justify-center shadow-xs">
                  3
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-900 text-sm sm:text-base md:text-lg mb-0.5 md:mb-2">
                  সময়মতো WhatsApp অ্যালার্ট পান
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">
                  নির্ধারিত মুহূর্তে সরাসরি আপনার বা প্রিয়জনের WhatsApp নম্বরে স্বয়ংক্রিয় মেসেজ পৌঁছে যাবে।
                </p>
              </div>
            </div>

          </div>

        </div>
      </section>

      {/* 5. PRICING SECTION: ONE SIMPLE PLAN (প্রাইসিং) - MODERN AI GLASS PLAN */}
      <section id="pricing" className="py-8 sm:py-10 relative">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-center">
            
            {/* Left Title Area (5 Cols) */}
            <div className="md:col-span-5 text-left space-y-3">
              <div className="inline-flex items-center gap-2 bg-white/80 backdrop-blur-md text-[#0A7756] font-bold text-xs sm:text-sm px-3.5 py-1.5 rounded-full border border-emerald-500/20 shadow-xs">
                <ShieldCheck className="w-4 h-4 text-[#0A7756]" />
                <span>স্বচ্ছ প্রাইসিং</span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-[42px] font-black text-slate-900 tracking-tight leading-tight">
                একটি সহজ প্ল্যান
              </h2>
              <p className="text-base sm:text-lg text-slate-600 font-medium leading-relaxed">
                কোনো হিডেন চার্জ নেই। সব গুরুত্বপূর্ণ AI প্রিমিয়াম সুবিধা একসাথে উপভোগ করুন।
              </p>
            </div>

            {/* Right Plan Card (7 Cols) - Glassmorphic SaaS Card */}
            <div className="md:col-span-7">
              <div className="bg-white/85 backdrop-blur-2xl rounded-3xl border border-emerald-500/25 shadow-[0_20px_50px_-15px_rgba(10,119,86,0.18)] overflow-hidden relative">
                
                {/* Glowing Top Pill Header */}
                <div className="bg-gradient-to-r from-[#0A7756] to-[#0E9069] py-3 text-center text-white font-bold text-sm tracking-wide flex items-center justify-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-200" />
                  <span>অল-ইন-ওয়ান AI প্ল্যান</span>
                </div>

                {/* Card Body */}
                <div className="p-7 sm:p-9 space-y-6">
                  
                  {/* Price Header */}
                  <div className="text-center pb-4 border-b border-slate-100">
                    <div className="flex items-baseline justify-center gap-1.5">
                      <span className="text-4xl sm:text-5xl font-black text-slate-900 tracking-tight">৳ ১৯০</span>
                      <span className="text-base text-slate-500 font-semibold">/ মাস</span>
                    </div>
                    <p className="text-xs text-emerald-700 font-medium mt-1">সব ফিচার আনলিমিটেড</p>
                  </div>

                  {/* Bullet Checklist */}
                  <ul className="space-y-3.5 text-sm sm:text-base font-semibold text-slate-700">
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>অসীম রিমাইন্ডার ও ওয়েক-আপ অ্যালার্ম</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>WhatsApp মেসেজ (নিজের ও অন্যদের নম্বরে)</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>দৈনিক খরচ ও ধার-দেনার স্বয়ংক্রিয় হিসাব</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>ওষুধের কোর্স রুটিন ও সেহরি অ্যালার্ট</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>বিশেষ দিনের এআই শুভেচ্ছা ও অ্যানিমেটেড কার্ড</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>ডকুমেন্ট ভল্ট, PDF/Word কনভার্টার, NID ১-পেজ PDF ও পাসপোর্ট রিসাইজ</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>জরুরি SOS অ্যালার্ট (লাইভ লোকেশন + সরাসরি ভয়েস কল)</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>পিরিয়ড সাইকেল ও সাপ্তাহিক প্রেগন্যান্সি কেয়ার ট্র্যাকার</span>
                    </li>
                    <li className="flex items-center gap-3">
                      <div className="w-5 h-5 rounded-full bg-emerald-100 text-[#0A7756] flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                      <span>বাংলা ভয়েস নোট প্রসেসিং ও ২৪/৭ AI বট সাপোর্ট</span>
                    </li>
                  </ul>

                  {/* Free Trial Action Button */}
                  <button
                    onClick={handleStartClick}
                    className="w-full bg-gradient-to-r from-[#0A7756] via-[#0B8560] to-[#0E9E73] hover:from-[#086347] hover:to-[#0A7756] active:scale-98 text-white font-bold text-base py-4 rounded-full shadow-lg shadow-[#0A7756]/25 hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{isTrialEnabled ? `${trialDays} দিন ফ্রি ট্রায়াল শুরু করুন` : 'শুরু করুন'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button 
                    type="button" 
                    onClick={() => handleSubscribe()} 
                    className="mt-3 text-xs text-slate-500 hover:text-[#0A7756] font-semibold underline block mx-auto cursor-pointer"
                  >
                    সরাসরি বিকাশ দিয়ে সাবস্ক্রাইব করুন (৳১৯০/মাস)
                  </button>

                </div>

              </div>
            </div>

          </div>

        </div>
      </section>

      {/* 5.5. FAQ SECTION: সাধারণ প্রশ্ন - FROSTED GLASS ACCORDION */}
      <section id="faq" className="py-8 sm:py-10 relative">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          
          <div className="text-center mb-6 sm:mb-8">
            <div className="inline-flex items-center gap-2 bg-white/80 backdrop-blur-md text-[#0A7756] font-bold text-xs sm:text-sm px-3.5 py-1.5 rounded-full border border-emerald-500/20 shadow-xs mb-3">
              <HelpCircle className="w-4 h-4 text-[#0A7756]" />
              <span>সাধারণ প্রশ্ন ও উত্তর</span>
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
              সচরাচর জিজ্ঞাসিত প্রশ্ন
            </h2>
            <p className="text-sm sm:text-base text-slate-600 font-medium mt-2">
              SmritiLife সম্পর্কে আপনার যা কিছু জানা দরকার
            </p>
          </div>

          <div className="space-y-4">
            {faqs.map((faq, index) => {
              const isOpen = openFaqIndex === index;
              return (
                <div 
                  key={index} 
                  className="bg-white/80 backdrop-blur-xl rounded-3xl border border-white/80 shadow-xs hover:border-emerald-500/30 overflow-hidden transition-all duration-300"
                >
                  <button
                    onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                    className="w-full text-left px-6 py-5 flex items-center justify-between gap-4 font-bold text-base sm:text-lg text-slate-900 hover:text-[#0A7756] transition cursor-pointer"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180 text-[#0A7756]' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-6 pt-1 text-sm sm:text-base text-slate-600 leading-relaxed border-t border-slate-100/80">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

        </div>
      </section>

      {/* 6. BOTTOM CONTACT FOOTER BAR (GLASS) */}
      <footer className="mt-auto bg-white/75 backdrop-blur-2xl border-t border-slate-200/60 pt-7 pb-24 sm:py-9">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          
          {/* Left info with WhatsApp Icon */}
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#25D366] text-white flex items-center justify-center shadow-md shadow-[#25D366]/25">
              <MessageCircle className="w-6 h-6" />
            </div>
            <div className="text-left">
              <h4 className="font-bold text-slate-900 text-base">আরো কিছু জানতে চান?</h4>
              <p className="text-xs sm:text-sm text-slate-500">আমাদের বুদ্ধিমান AI WhatsApp Agent-এ কথা বলুন</p>
            </div>
          </div>

          {/* Right WhatsApp Action Button */}
          <button
            onClick={handleOpenWhatsApp}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-white hover:bg-emerald-50 active:scale-95 text-[#0A7756] font-bold text-sm sm:text-base px-6 py-3 rounded-full border border-slate-200/80 shadow-xs hover:border-emerald-300 transition-all cursor-pointer"
          >
            <MessageCircle className="w-5 h-5 text-[#25D366]" />
            <span>WhatsApp-এ কথা বলুন</span>
          </button>

        </div>
      </footer>

      {/* Persistent Floating Action Button at Bottom Right Corner */}
      <button
        onClick={handleStartClick}
        disabled={isSubscribing}
        className="fixed bottom-5 right-5 sm:bottom-7 sm:right-7 z-50 inline-flex items-center gap-2 sm:gap-2.5 bg-gradient-to-r from-[#0A7756] via-[#0B8560] to-[#0E9E73] hover:from-[#086347] hover:to-[#0A7756] active:scale-95 text-white font-black text-sm sm:text-base px-5 py-3 sm:px-6 sm:py-3.5 rounded-full shadow-[0_12px_28px_rgba(10,119,86,0.45)] hover:shadow-[0_18px_36px_rgba(10,119,86,0.6)] border border-emerald-300/40 backdrop-blur-md hover:-translate-y-1 transition-all duration-300 cursor-pointer group disabled:opacity-75 disabled:cursor-not-allowed"
        aria-label="শুরু করুন"
      >
        <Crown className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 group-hover:rotate-12 transition-transform" />
        <span>শুরু করুন</span>
        <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 group-hover:translate-x-1 transition-transform" />
      </button>

      {/* 3-Day Free Trial Profile Completion Modal */}
      {showTrialModal && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setShowTrialModal(false)}
        >
          <div 
            className="w-full max-w-md rounded-[28px] bg-white p-6 sm:p-7 shadow-2xl border border-white/80 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-[#0A7756] flex items-center justify-center shadow-xs">
                  <Gift className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-800 leading-tight">{trialDays} দিন ফ্রি ট্রায়াল শুরু করুন</h3>
                  <p className="text-xs text-slate-500 font-medium">কোনো অগ্রিম পেমেন্ট বা ক্রেডিট কার্ড লাগবে না</p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setShowTrialModal(false)} 
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Trial Feature Highlights */}
            <div className="mb-4 bg-emerald-50/70 border border-emerald-100 rounded-2xl p-3 text-xs space-y-1.5 text-emerald-900 font-medium">
              <div className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[3]" />
                <span>{trialDays} দিন WhatsApp AI ও ওয়েবসাইটের সব ফিচার সম্পূর্ণ ফ্রি</span>
              </div>
              <div className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[3]" />
                <span>{trialDays} দিন পর পছন্দ হলে বিকাশ দিয়ে পেমেন্ট করবেন</span>
              </div>
            </div>

            <form onSubmit={handleStartTrialSubmit} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-1 block ml-1">আপনার পূর্ণ নাম</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                    <User className="h-4 w-4 text-slate-400" />
                  </div>
                  <input
                    autoFocus
                    type="text"
                    required
                    placeholder="যেমন: রিয়াদ হাসান"
                    value={trialName}
                    onChange={(e) => setTrialName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 py-3 text-sm font-medium text-slate-800 outline-none focus:border-[#0A7756] focus:bg-white focus:ring-2 focus:ring-[#0A7756]/20 transition"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 mb-1 block ml-1">WhatsApp / মোবাইল নম্বর</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                    <Phone className="h-4 w-4 text-slate-400" />
                  </div>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    maxLength={14}
                    placeholder="01XXXXXXXXX"
                    value={trialMobile}
                    onChange={(e) => setTrialMobile(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 py-3 text-sm font-medium text-slate-800 outline-none focus:border-[#0A7756] focus:bg-white focus:ring-2 focus:ring-[#0A7756]/20 transition"
                  />
                </div>
                <span className="text-[10px] text-slate-400 ml-1 mt-0.5 block">
                  💡 এই নম্বরেই আপনার WhatsApp AI সহকারী চালু হবে
                </span>
              </div>

              <button
                type="submit"
                disabled={isStartingTrial}
                className="w-full mt-2 bg-gradient-to-r from-[#0A7756] via-[#0B8560] to-[#0E9E73] hover:from-[#086347] hover:to-[#0A7756] active:scale-98 text-white font-black text-sm py-3.5 rounded-xl shadow-lg shadow-[#0A7756]/25 hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
              >
                {isStartingTrial ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>প্রোফাইল তৈরি হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <span>{trialDays} দিন ফ্রি ট্রায়াল শুরু করুন 🚀</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => { setShowTrialModal(false); navigate('/auth'); }}
                  className="text-xs font-bold text-slate-500 hover:text-[#0A7756] transition"
                >
                  আগে থেকেই একাউন্ট আছে? <span className="underline">লগইন করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Mobile number prompt → goes straight to bKash payment page */}
      {showMsisdnModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4" onClick={() => setShowMsisdnModal(false)}>
          <form
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const cleaned = msisdnInput.replace(/[^\d]/g, '').replace(/^88(?=01)/, '');
              if (!/^01\d{9}$/.test(cleaned)) {
                toast.error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)');
                return;
              }
              setShowMsisdnModal(false);
              handleSubscribe(cleaned);
            }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800">আপনার মোবাইল নম্বর দিন</h3>
              <button type="button" onClick={() => setShowMsisdnModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              autoFocus
              type="tel"
              inputMode="tel"
              maxLength={14}
              placeholder="01XXXXXXXXX"
              value={msisdnInput}
              onChange={(e) => setMsisdnInput(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-lg tracking-wider outline-none focus:border-[#E2136E] focus:ring-2 focus:ring-[#E2136E]/20"
            />
            <p className="mt-2 text-xs text-slate-500">মাসিক ১৯০ টাকা — bKash দিয়ে পেমেন্ট</p>
            <p className="mt-1 text-[11px] text-amber-700 bg-amber-50 rounded-lg p-2 border border-amber-200">
              💡 রবি/এয়ারটেল নম্বরে পেজ আসলে <b>bKash</b> সিলেক্ট করে Subscribe চাপুন। GP ও বাংলালিংক নম্বরে সরাসরি বিকাশ পেজ আসবে।
            </p>
            <button
              type="submit"
              disabled={isSubscribing}
              className="mt-4 w-full rounded-xl bg-[#E2136E] py-3 font-bold text-white transition hover:bg-[#c4105f] disabled:opacity-60"
            >
              bKash দিয়ে পেমেন্ট করুন
            </button>
          </form>
        </div>
      )}

    </div>
  );
}
