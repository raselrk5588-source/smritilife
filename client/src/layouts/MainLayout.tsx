import { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, FileText, Bell, Gift, Mic, Users, LayoutTemplate, Moon, FolderArchive, MessageSquare, Store, AlertTriangle, Search } from 'lucide-react';
import AIAssistantModal from '../components/AIAssistantModal';
import WakeUpAlarmModal from '../components/WakeUpAlarmModal';
import SOSModal from '../components/SOSModal';
import { Toaster } from 'react-hot-toast';
import { useSettings } from '../contexts/SettingsContext';
import { fetchWithAuth } from '../utils/api';

export default function MainLayout() {
  const { t } = useSettings();
  const location = useLocation();
  const navigate = useNavigate();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSosOpen, setIsSosOpen] = useState(false);
  const [userName, setUserName] = useState(() => localStorage.getItem('userName') || 'রিয়াদ');
  const [userProfilePic, setUserProfilePic] = useState<string | null>(() => localStorage.getItem('userProfilePic'));
  const isMainTab = ['/app', '/app/', '/app/notes', '/app/reminders', '/app/wishes', '/app/ramadan', '/app/documents', '/app/fcommerce'].includes(location.pathname);

  const isAuth = localStorage.getItem('isAuthenticated') === 'true';
  const isSub = localStorage.getItem('isSubscribed') === 'true';
  const trialEndDateStr = localStorage.getItem('trialEndDate');
  const isTrialValid = Boolean(trialEndDateStr && new Date() < new Date(trialEndDateStr));

  useEffect(() => {
    if (!isAuth) {
      navigate('/');
    } else if (!isSub && !isTrialValid) {
      navigate('/paywall');
    }
    // Ensure default natural 100% font size on mobile and desktop
    document.documentElement.style.fontSize = '';
  }, [navigate, isAuth, isSub, isTrialValid]);

  useEffect(() => {
    const syncUserHeader = () => {
      setUserName(localStorage.getItem('userName') || 'রিয়াদ');
      setUserProfilePic(localStorage.getItem('userProfilePic'));
    };

    window.addEventListener('userProfileUpdated', syncUserHeader);
    window.addEventListener('storage', syncUserHeader);

    if (isAuth) {
      fetchWithAuth(`${import.meta.env.VITE_API_URL}/users/profile`)
        .then(res => (res.ok ? res.json() : null))
        .then(data => {
          if (!data) return;
          if (data.name) {
            setUserName(data.name);
            localStorage.setItem('userName', data.name);
          }
          if (data.profilePic) {
            setUserProfilePic(data.profilePic);
            localStorage.setItem('userProfilePic', data.profilePic);
          } else {
            setUserProfilePic(null);
            localStorage.removeItem('userProfilePic');
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener('userProfileUpdated', syncUserHeader);
      window.removeEventListener('storage', syncUserHeader);
    };
  }, [isAuth]);

  const getTrialRemainingText = () => {
    if (!trialEndDateStr) return '';
    const diffMs = new Date(trialEndDateStr).getTime() - Date.now();
    if (diffMs <= 0) return 'মেয়াদ শেষ';
    const hours = Math.ceil(diffMs / (1000 * 60 * 60));
    const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (days > 1) return `বাকি ${days} দিন`;
    return `বাকি ${hours} ঘণ্টা`;
  };

  // Dynamic check for Ramadan season (Month 9 of Islamic calendar or Sha'ban 26+)
  const isRamadanSeason = () => {
    try {
      const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', day: 'numeric' }).formatToParts(new Date());
      const m = parseInt(parts.find(p => p.type === 'month')?.value || '1', 10);
      const d = parseInt(parts.find(p => p.type === 'day')?.value || '1', 10);
      return m === 9 || (m === 8 && d >= 26);
    } catch (e) {
      return false;
    }
  };
  const isRamadan = isRamadanSeason();

  // New nav items based on user feedback
  const navItems = [
    { path: '/app', icon: Home, label: t('হোম', 'Home') },
    { path: '/app/notes', icon: FileText, label: t('নোট', 'Notes') },
    { path: '/app/reminders', icon: Bell, label: t('রিমাইন্ডার', 'Reminders') },
    { path: '/app/wishes', icon: Gift, label: t('বিশেষ দিন', 'Wishes') },
    { path: '/app/documents', icon: FolderArchive, label: t('ডকুমেন্ট ভল্ট', 'Documents') },
    { path: '/app/fcommerce', icon: Store, label: t('এআই শপ', 'AI Shop') },
    { path: '/app/ramadan', icon: Moon, label: isRamadan ? t('রমজান স্পেশাল', 'Ramadan') : t('নামাজ ও রোজা', 'Prayer & Fast') },
  ];

  return (
    <div className="flex flex-col min-h-screen bg-[#f6f8f9] font-sans">
      
      {/* 3-Day Free Trial Notice Banner */}
      {!isSub && isTrialValid && (
        <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 text-white text-xs px-4 py-2 flex items-center justify-between shadow-xs sticky top-0 z-[60]">
          <div className="flex items-center gap-2 max-w-xl">
            <span className="bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider shrink-0">
              ফ্রি ট্রায়াল
            </span>
            <span className="font-semibold text-[11px] sm:text-xs">
              আপনার ফ্রি ট্রায়াল চালু আছে ({getTrialRemainingText()})
            </span>
          </div>
          <Link
            to="/paywall"
            className="inline-flex items-center gap-1 bg-white hover:bg-emerald-50 text-emerald-800 px-3 py-1 rounded-full text-[11px] font-bold transition shadow-2xs shrink-0"
          >
            <span>বিকাশ দিয়ে সাবস্ক্রাইব করুন</span>
          </Link>
        </div>
      )}

      {/* Web View Top Navigation (Premium Consumer Glassmorphism Style) */}
      <header className="hidden md:flex bg-white/95 backdrop-blur-md text-slate-800 sticky top-0 z-50 h-[64px] items-center border-b border-slate-200/80 shadow-[0_2px_15px_-3px_rgba(0,0,0,0.03)] transition-all">
        <div className="w-full max-w-5xl mx-auto px-4 flex items-center justify-between gap-4">
          {/* Brand Logo & Name */}
          <Link to="/app" className="flex items-center space-x-2.5 group select-none shrink-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center group-hover:scale-105 transition-all duration-300 shrink-0">
              <img 
                src="/smritilifeIcon.gif" 
                alt="SmritiLife AI" 
                className="w-full h-full object-contain" 
              />
            </div>
            <div className="flex flex-col">
              <div className="flex items-center space-x-1.5">
                <span className="text-lg font-black tracking-tight text-slate-900 leading-none">
                  Smriti<span className="text-[#0A7756]">Life</span>
                </span>
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full border border-emerald-200/60">স্মৃতি লাইফ</span>
              </div>
              <span className="text-[10px] text-slate-400 font-medium tracking-wide leading-tight mt-0.5">স্মার্ট ব্যক্তিগত সহকারী</span>
            </div>
          </Link>
          
          {/* Right Action Controls: SOS, WhatsApp, Notifications, Profile */}
          <div className="flex items-center space-x-2 shrink-0">
            {/* Emergency SOS Button */}
            <button 
              type="button"
              onClick={() => setIsSosOpen(true)}
              className="flex items-center space-x-1 px-3 py-1.5 rounded-full bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white font-black text-xs shadow-xs hover:shadow-md transition-all duration-200 border-none cursor-pointer whitespace-nowrap shrink-0 animate-pulse active:scale-95"
              title="জরুরি এসওএস অ্যালার্ট (Emergency SOS)"
            >
              <AlertTriangle className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>SOS</span>
            </button>

            {/* Web View Notification Button */}
            <Link 
              to="/app/notifications" 
              title={t('বিজ্ঞপ্তি', 'Notifications')}
              className="relative w-8 h-8 bg-slate-50 hover:bg-slate-100 rounded-full flex items-center justify-center text-slate-600 hover:text-[#0A7756] transition-colors border border-slate-200/80 shadow-2xs shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-rose-500 rounded-full ring-1.5 ring-white"></span>
            </Link>
            
            {/* User Profile Pill */}
            <Link 
              to="/app/profile" 
              className="flex items-center space-x-1.5 pl-1 pr-2.5 py-1 bg-slate-50 hover:bg-slate-100/90 transition-all rounded-full border border-slate-200/80 shadow-2xs group shrink-0"
              title={userName}
            >
              <div className="w-6 h-6 bg-gradient-to-tr from-[#0A7756] to-emerald-500 text-white rounded-full overflow-hidden flex items-center justify-center font-bold text-[11px] shadow-xs ring-1 ring-white shrink-0">
                {userProfilePic ? (
                  <img src={userProfilePic} alt={userName} className="w-full h-full object-cover" />
                ) : (
                  (userName || 'User').charAt(0).toUpperCase()
                )}
              </div>
              <span className="text-xs font-semibold text-slate-700 group-hover:text-[#0A7756] max-w-[90px] truncate inline-block">
                {userName || 'প্রোফাইল'}
              </span>
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col relative w-full h-full md:h-auto">
        
        {/* Mobile Sticky Top Navigation Bar (Matches bottom nav's white background) */}
        {isMainTab && (
          <header className="sticky top-0 z-40 md:hidden flex justify-between items-center px-4 h-14 bg-white/95 backdrop-blur-md border-b border-slate-100 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
            <Link to="/app" className="flex items-center gap-2 select-none">
              <div className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center shrink-0">
                <img 
                  src="/smritilifeIcon.gif" 
                  alt="SmritiLife AI" 
                  className="w-full h-full object-contain" 
                />
              </div>
              <span className="text-lg font-black tracking-tight text-slate-900">
                Smriti<span className="text-[#0A7756]">Life</span>
              </span>
            </Link>
            <div className="flex items-center space-x-2">
              {/* Emergency SOS Button for Mobile */}
              <button
                type="button"
                onClick={() => setIsSosOpen(true)}
                className="flex items-center gap-1 bg-gradient-to-r from-rose-600 to-red-600 active:scale-95 text-white font-black text-xs px-2.5 py-1 rounded-full shadow-xs shrink-0 animate-pulse cursor-pointer"
                title="ইমার্জেন্সি SOS"
              >
                <AlertTriangle className="w-3 h-3 stroke-[3]" />
                <span>SOS</span>
              </button>

              {isRamadan && (
                <Link 
                  to="/app/ramadan"
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-full bg-gradient-to-r from-emerald-900 to-teal-900 text-amber-300 border border-amber-400/40 shadow-xs active:scale-95 transition"
                  title={t('রমজান স্পেশাল', 'Ramadan Special')}
                >
                  <Moon className="w-3.5 h-3.5 text-amber-400 fill-amber-400 animate-pulse" />
                  <span className="text-[11px] font-bold tracking-tight">রমজান</span>
                </Link>
              )}
              <button 
                onClick={() => navigate('/app/notifications')} 
                className="w-8 h-8 bg-slate-50 hover:bg-slate-100 rounded-full flex items-center justify-center text-slate-600 relative active:scale-95 transition border border-slate-200/60 cursor-pointer"
                title={t('বিজ্ঞপ্তি', 'Notifications')}
              >
                <Bell className="w-4 h-4" />
              </button>
              <div 
                onClick={() => navigate('/app/profile')} 
                className="w-8 h-8 bg-gradient-to-tr from-[#0A7756] to-emerald-500 text-white rounded-full overflow-hidden border border-slate-200 shadow-xs cursor-pointer active:scale-95 transition flex items-center justify-center font-bold text-xs shrink-0"
                title={t('প্রোফাইল', 'Profile')}
              >
                {userProfilePic ? (
                  <img src={userProfilePic} alt={userName} className="w-full h-full object-cover" />
                ) : (
                  (userName || 'U').charAt(0).toUpperCase()
                )}
              </div>
            </div>
          </header>
        )}

        {/* Scrollable Page Content */}
        {/* We remove default top/side padding so all pages can span edge-to-edge if needed */}
        <div className="flex-1 pb-20 md:pb-0 w-full mx-auto max-w-5xl pt-0 px-0">
          <Outlet />
        </div>

        {/* Mobile Bottom Navigation (Hidden on Web) - With Floating FAB */}
        <div className="md:hidden fixed bottom-0 w-full z-40 pointer-events-none">
          
          {/* Floating Action Button for Voice/AI Assistant (Center) */}
          <div className="absolute left-1/2 -translate-x-1/2 -top-7 pointer-events-auto z-50">
            <button 
              onClick={() => setIsModalOpen(true)}
              className="w-16 h-16 bg-gradient-to-br from-[#0A7756] to-[#12A57A] text-white rounded-full flex items-center justify-center shadow-[0_8px_20px_rgba(10,119,86,0.4)] border-4 border-[#f6f8f9] transform transition hover:scale-105 active:scale-95 animate-pulse"
            >
              <Mic className="w-7 h-7 stroke-[3]" />
            </button>
          </div>

          {/* Navigation Bar */}
          <nav className="bg-white px-2 pt-3 pb-3 flex justify-between items-end text-slate-400 shadow-[0_-10px_20px_rgba(0,0,0,0.03)] pointer-events-auto rounded-t-[2rem]">
            {/* Left side items (Home, Notes) */}
            <div className="flex flex-1 justify-around pr-4">
              {navItems.slice(0, 2).map((item) => {
                const isActive = location.pathname === item.path || (item.path === '/app' && location.pathname === '/app/');
                return (
                  <Link 
                    key={item.path}
                    to={item.path} 
                    className={`flex flex-col items-center justify-center transition-all duration-300 ${isActive ? 'text-[#0A7756]' : 'hover:text-slate-500'}`}
                  >
                    <div className="mb-1 relative flex flex-col items-center">
                      <item.icon className={`w-[26px] h-[26px] ${isActive ? 'stroke-[2.5] stroke-[#0A7756]' : 'stroke-[1.5] stroke-slate-400'}`} />
                    </div>
                    <span className={`text-[11.5px] font-bold ${isActive ? 'text-[#0A7756]' : 'text-slate-400'}`}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
            
            {/* Center Spacer for FAB */}
            <div className="w-16 shrink-0 flex flex-col items-center justify-end pb-0.5">
              <span className="text-[11.5px] font-bold text-[#0A7756] mt-1">{t('AI সহায়ক', 'AI Assist')}</span>
            </div>
            
            {/* Right side items (Reminder, Wishes) */}
            <div className="flex flex-1 justify-around pl-4">
              {navItems.slice(2, 4).map((item) => {
                const isActive = location.pathname === item.path;
                return (
                  <Link 
                    key={item.path}
                    to={item.path} 
                    className={`flex flex-col items-center justify-center transition-all duration-300 ${isActive ? 'text-[#0A7756]' : 'hover:text-slate-500'}`}
                  >
                    <div className="mb-1 relative flex flex-col items-center">
                      <item.icon className={`w-[26px] h-[26px] ${isActive ? 'stroke-[2.5] stroke-[#0A7756]' : 'stroke-[1.5] stroke-slate-400'}`} />
                    </div>
                    <span className={`text-[11.5px] font-bold ${isActive ? 'text-[#0A7756]' : 'text-slate-400'}`}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </main>

      {/* Web View Footer */}
      <footer className="hidden md:block bg-white border-t border-slate-100 py-4 mt-auto shadow-sm relative z-50">
        <div className="max-w-5xl mx-auto px-8 flex flex-col md:flex-row justify-between items-center text-slate-500 text-xs font-medium">
          <p>© {new Date().getFullYear()} Smriti Life. {t('সর্বস্বত্ব সংরক্ষিত।', 'All rights reserved.')}</p>
          <div className="flex space-x-6 mt-2 md:mt-0">
            <Link to="/terms" className="hover:text-[#0A7756] transition-colors">{t('শর্তাবলী', 'Terms')}</Link>
            <Link to="/privacy" className="hover:text-[#0A7756] transition-colors">{t('গোপনীয়তা নীতি', 'Privacy Policy')}</Link>
            <Link to="#" className="hover:text-[#0A7756] transition-colors">{t('সাহায্য', 'Help')}</Link>
          </div>
        </div>
      </footer>

      {/* AI Assistant Voice Modal */}
      <AIAssistantModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />

      {/* Emergency SOS Modal */}
      <SOSModal isOpen={isSosOpen} onClose={() => setIsSosOpen(false)} />

      {/* Global In-App Wake-Up Alarm Engine */}
      <WakeUpAlarmModal />
    </div>
  );
}
