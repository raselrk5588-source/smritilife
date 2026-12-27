import { useState, useEffect } from 'react';
import { Search, Bell, Mic, FileText, Calendar, Users, Gift, LayoutTemplate, Phone, Video, ShoppingCart, Cake, Bot, ChevronRight, MoreVertical, Moon, Wallet, Handshake, FolderArchive, Store, MessageSquare, Baby, TrendingUp, ArrowUpRight } from 'lucide-react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import AIAssistantModal from '../components/AIAssistantModal';
import { useSettings } from '../contexts/SettingsContext';
import { fetchWithAuth } from '../utils/api';
import { getWhatsAppBotUrl } from '../config/whatsapp';

export default function Home() {
  const { t } = useSettings();
  const userName = localStorage.getItem('userName') || "রিয়াদ";
  const navigate = useNavigate();
  const location = useLocation();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(location.state?.showProfileCompletion || false);

  const [todayTasks, setTodayTasks] = useState<any[]>([]);
  const [recentNotes, setRecentNotes] = useState<any[]>([]);
  const [recentReminders, setRecentReminders] = useState<any[]>([]);
  const [taskFilter, setTaskFilter] = useState<'all' | 'reminder' | 'note'>('all');
  const [upcomingSpecialDates, setUpcomingSpecialDates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [notesCount, setNotesCount] = useState(0);
  const [remindersCount, setRemindersCount] = useState(0);
  const [docsCount, setDocsCount] = useState(0);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [notesRes, remindersRes, specialDatesRes, docsRes] = await Promise.all([
          fetchWithAuth(`${import.meta.env.VITE_API_URL}/notes`),
          fetchWithAuth(`${import.meta.env.VITE_API_URL}/reminders`),
          fetchWithAuth(`${import.meta.env.VITE_API_URL}/special-dates`),
          fetchWithAuth(`${import.meta.env.VITE_API_URL}/documents`)
        ]);

        if (docsRes.ok) {
          const docsData = await docsRes.json();
          const docsList = Array.isArray(docsData) ? docsData : (docsData?.documents || []);
          setDocsCount(docsList.length);
        }
        
        let allTasks: any[] = [];
        let allNotes: any[] = [];
        let allSpecialDates: any[] = [];
        
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        
        const format12h = (timeStr: string) => {
          if (!timeStr || !timeStr.includes(':')) return timeStr || '';
          const [hStr, mStr] = timeStr.split(':');
          const h = parseInt(hStr, 10);
          if (isNaN(h)) return timeStr;
          const ampm = h >= 12 ? 'PM' : 'AM';
          const h12 = h % 12 === 0 ? 12 : h % 12;
          return `${h12}:${mStr} ${ampm}`;
        };

        if (notesRes.ok) {
          const notes = await notesRes.json();
          setNotesCount(notes.length);
          allNotes = notes.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          
          const todayNotes = notes.filter((n: any) => {
            const date = new Date(n.createdAt);
            return date >= startOfToday && date <= endOfToday;
          });
          
          allTasks = [...allTasks, ...todayNotes.map((n: any) => ({
            id: `note_${n._id}`,
            type: 'note',
            title: n.title,
            time: new Date(n.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}),
            color: 'emerald',
            createdAt: new Date(n.createdAt)
          }))];
        }

        if (remindersRes.ok) {
          const reminders = await remindersRes.json();
          const pendingReminders = reminders.filter((r: any) => r.status !== 'Completed');
          setRemindersCount(pendingReminders.length);

          const sortedReminders = [...reminders].sort((a: any, b: any) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
          setRecentReminders(sortedReminders.slice(0, 3).map((r: any) => ({
            ...r,
            formattedTime: format12h(r.time)
          })));

          const todayReminders = reminders.filter((r: any) => {
            const date = new Date(r.date);
            return date >= startOfToday && date <= endOfToday;
          });
          
          allTasks = [...allTasks, ...todayReminders.map((r: any) => ({
            id: `rem_${r._id}`,
            type: 'reminder',
            title: r.title,
            recipientPhone: r.recipientPhone,
            time: format12h(r.time),
            color: 'orange',
            createdAt: new Date(r.createdAt || r.date)
          }))];
        }

        if (specialDatesRes.ok) {
          const specialDates = await specialDatesRes.json();
          allSpecialDates = specialDates.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
          
          const todaySpecialDates = specialDates.filter((s: any) => {
            const date = new Date(s.date);
            return date >= startOfToday && date <= endOfToday;
          });
          
          allTasks = [...allTasks, ...todaySpecialDates.map((s: any) => ({
            id: `sd_${s._id}`,
            type: 'wish',
            title: s.title,
            time: 'সারাদিন', // All day
            color: 'pink',
            createdAt: new Date(s.date)
          }))];
        }

        allTasks.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        setTodayTasks(allTasks);
        setRecentNotes(allNotes.slice(0, 2));
        setUpcomingSpecialDates(allSpecialDates.filter((s: any) => new Date(s.date) >= startOfToday).slice(0, 2));
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    
    fetchDashboardData();
  }, []);

  const handleAIAction = (text: string) => {
    toast.success(`"${text}" - AI প্রসেস করছে...`);
    setTimeout(() => setIsModalOpen(true), 800);
  };

  return (
    <div className="bg-[#f6f8f9] min-h-screen pb-2 font-sans">
      <AIAssistantModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
      
      {/* Top Header Banner */}
      <div className="p-4 pt-6 md:pt-8 pb-14 sm:pb-18 flex flex-col justify-between border-b border-slate-100 relative overflow-hidden rounded-b-3xl shadow-sm mb-2 sm:mb-3 bg-slate-900">
        {/* Cover Theme Background - WhatsApp Image */}
        <div 
          className="absolute inset-0 z-0 bg-cover bg-no-repeat" 
          style={{ backgroundImage: "url('/home-cover.jpg?v=4')", backgroundPosition: "center bottom" }}
        />
        {/* Natural Vignette Overlay to maintain photo clarity & text readability */}
        <div className="absolute inset-0 z-0 bg-gradient-to-t from-black/65 via-black/20 to-black/40"></div>

        <div className="relative z-10 pt-1">
          {(() => {
            const now = new Date();
            const hour = now.getHours();
            let greetingText = t('শুভ সকাল', 'Good Morning');
            let greetingEmoji = '🌅';
            let greetingSubtitle = t('আজকের দিনটাকে সুন্দর ও গোছানো করে শুরু করি।', 'Let\'s start the day beautifully and organized.');
            
            if (hour >= 12 && hour < 17) {
              greetingText = t('শুভ দুপুর', 'Good Afternoon');
              greetingEmoji = '☀️';
              greetingSubtitle = t('আজকের বাকি কাজগুলো সহজে সম্পন্ন করে নিন।', 'Wishing you a productive and successful day.');
            } else if (hour >= 17 && hour < 20) {
              greetingText = t('শুভ সন্ধ্যা', 'Good Evening');
              greetingEmoji = '🌇';
              greetingSubtitle = t('দিনের সব কাজ ও খরচের হিসাব দেখে নিন।', 'Review your day\'s tasks and expenses.');
            } else if (hour >= 20 || hour < 5) {
              greetingText = t('শুভ রাত্রি', 'Good Night');
              greetingEmoji = '🌙';
              greetingSubtitle = t('সারাদিনের কাজ শেষে শান্তিময় বিশ্রামের শুভকামনা।', 'Wishing you peaceful rest after a long day.');
            }

            // Official Bangladesh Bangla Academy Calendar (2019 Revision)
            const getBengaliDate = (date: Date) => {
              const d = date.getDate(), m = date.getMonth(), y = date.getFullYear();
              const isLeapYear = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
              const bMonths = ['বৈশাখ', 'জ্যৈষ্ঠ', 'আষাঢ়', 'শ্রাবণ', 'ভাদ্র', 'আশ্বিন', 'কার্তিক', 'অগ্রহায়ণ', 'পৌষ', 'মাঘ', 'ফাল্গুন', 'চৈত্র'];
              let bDay, bMonth;

              if (m === 0) { // Jan
                if (d < 15) { bMonth = 8; bDay = d + 16; }
                else { bMonth = 9; bDay = d - 14; }
              } else if (m === 1) { // Feb
                if (d < 14) { bMonth = 9; bDay = d + 17; }
                else { bMonth = 10; bDay = d - 13; }
              } else if (m === 2) { // Mar
                const falgunDays = isLeapYear ? 30 : 29;
                if (d < 15) { bMonth = 10; bDay = d + (falgunDays - 14); }
                else { bMonth = 11; bDay = d - 14; }
              } else if (m === 3) { // Apr
                if (d < 14) { bMonth = 11; bDay = d + 17; }
                else { bMonth = 0; bDay = d - 13; }
              } else if (m === 4) { // May
                if (d < 15) { bMonth = 0; bDay = d + 17; }
                else { bMonth = 1; bDay = d - 14; }
              } else if (m === 5) { // Jun
                if (d < 15) { bMonth = 1; bDay = d + 17; }
                else { bMonth = 2; bDay = d - 14; }
              } else if (m === 6) { // Jul
                if (d < 16) { bMonth = 2; bDay = d + 16; }
                else { bMonth = 3; bDay = d - 15; }
              } else if (m === 7) { // Aug
                if (d < 16) { bMonth = 3; bDay = d + 16; }
                else { bMonth = 4; bDay = d - 15; }
              } else if (m === 8) { // Sep
                if (d < 16) { bMonth = 4; bDay = d + 16; }
                else { bMonth = 5; bDay = d - 15; }
              } else if (m === 9) { // Oct
                if (d < 17) { bMonth = 5; bDay = d + 15; }
                else { bMonth = 6; bDay = d - 16; }
              } else if (m === 10) { // Nov
                if (d < 16) { bMonth = 6; bDay = d + 15; }
                else { bMonth = 7; bDay = d - 15; } // Nov 16 = 1 Agrahayan, Nov 20 = 5 Agrahayan
              } else { // Dec
                if (d < 16) { bMonth = 7; bDay = d + 15; }
                else { bMonth = 8; bDay = d - 15; }
              }

              let bYear = y - 593;
              if (m < 3 || (m === 3 && d < 14)) bYear--;
              const bnNumbers = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
              const toBn = (num: number) => num.toString().split('').map(n => bnNumbers[parseInt(n)] || n).join('');
              return `${toBn(bDay)} ${bMonths[bMonth]} ${toBn(bYear)}`;
            };

            const bnDate = getBengaliDate(now);
            const enDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(now);
            const weekdayBn = new Intl.DateTimeFormat('bn-BD', { weekday: 'short' }).format(now);
            
            // Accurate Islamic Date (Umm al-Qura standard)
            let arDate = '';
            try {
              arDate = new Intl.DateTimeFormat('bn-BD-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(now);
              arDate = arDate.replace('যুগ', 'হিজরি').replace(/,\s*/g, ' ');
            } catch (e) {
              arDate = new Intl.DateTimeFormat('bn-BD-u-ca-islamic', { day: 'numeric', month: 'long', year: 'numeric' }).format(now);
              arDate = arDate.replace('যুগ', 'হিজরি').replace(/,\s*/g, ' ');
            }

            // Ensure Islamic day number is 100% readable (e.g. 11 instead of curved Bengali quotes)
            const bnToEnMap: Record<string, string> = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
            const arParts = arDate.split(' ');
            const arDayEn = arParts[0]?.split('').map(c => bnToEnMap[c] || c).join('') || '';
            const clearArDate = `${arDayEn} ${arParts.slice(1).join(' ')}`;

            return (
              <>
                {/* Greeting & Date Row */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-emerald-100 text-[11px] sm:text-xs font-bold mb-1 border border-white/20 shadow-xs">
                      <span>{greetingEmoji}</span>
                      <span>{greetingText}</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight leading-tight drop-shadow-md">
                      {userName}! 👋
                    </h2>
                    <p className="text-[11px] sm:text-xs text-emerald-50/90 font-medium mt-0.5 leading-snug drop-shadow-xs">
                      {greetingSubtitle}
                    </p>
                  </div>

                  {/* Date Card with Generous Height & Readable Font */}
                  <div className="bg-white/95 backdrop-blur-md px-3.5 py-3 rounded-2xl shadow-lg border border-white/80 flex flex-col items-end text-right justify-center shrink-0 min-w-[155px] gap-1.5">
                    <div className="flex items-center gap-1.5 text-xs sm:text-[13px] font-black text-slate-800 leading-tight">
                      <Calendar className="w-3.5 h-3.5 text-[#0A7756] shrink-0" />
                      <span>{enDate} ({weekdayBn})</span>
                    </div>
                    <div className="text-xs sm:text-[13px] font-extrabold text-[#0A7756] leading-tight">
                      {bnDate} বঙ্গাব্দ
                    </div>
                    <div className="text-xs sm:text-[13px] font-bold text-slate-700 leading-tight">
                      {clearArDate}
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      <div className="px-3 md:px-5 relative z-20 space-y-3.5 md:space-y-4 mt-4 sm:mt-6">
        
        {/* Quick Service Duo: WhatsApp AI & Namaz Tracker */}
        {(() => {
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

          return (
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              {/* WhatsApp AI */}
              <a
                href={getWhatsAppBotUrl('/start smritilife')}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-gradient-to-r from-[#128C7E] to-[#25D366] text-white rounded-2xl p-2.5 sm:p-3 flex items-center justify-between shadow-xs hover:shadow-md active:scale-95 transition-all group border border-white/20 select-none cursor-pointer"
                title={t('হোয়াটসঅ্যাপে এআই সহকারী ব্যবহার করুন', 'Use WhatsApp AI Assistant')}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4 text-white fill-white" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                      {t('WhatsApp এআই', 'WhatsApp AI')}
                    </h4>
                    <p className="text-[10px] text-emerald-50 font-medium truncate">
                      {t('চ্যাটে সরাসরি ব্যবহার', 'Direct in chat')}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-white/80 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </a>

              {/* Namaz & Ramadan Tracker */}
              <Link
                to="/app/ramadan"
                className="bg-gradient-to-r from-[#063828] via-[#0A543A] to-[#04281c] text-white rounded-2xl p-2.5 sm:p-3 flex items-center justify-between shadow-xs hover:shadow-md active:scale-95 transition-all group border border-emerald-500/30 select-none"
                title={t('নামাজ ও রোজার সময়সূচি', 'Prayer & Fasting Schedule')}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-400/30 flex items-center justify-center shrink-0">
                    <Moon className="w-4 h-4 text-amber-300 fill-amber-300" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate">
                      {isRamadan ? t('রমজান স্পেশাল', 'Ramadan Special') : t('নামাজ ও রোজা', 'Prayer & Fasting')}
                    </h4>
                    <p className="text-[10px] text-emerald-200 font-medium truncate">
                      {t('আজকের সময়সূচি', "Today's Schedule")}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-emerald-300 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>
          );
        })()}

        {/* Quick Access Pills Grid - 4 Columns for Clean Breathable Spacing */}
        <div className="grid grid-cols-4 sm:grid-cols-4 md:grid-cols-8 gap-2">
          <Link to="/app/notes" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 transition active:scale-95">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-emerald-50 text-emerald-500 rounded-xl flex items-center justify-center mb-1 relative">
              <FileText className="w-4 h-4 md:w-5 md:h-5" />
              {notesCount > 0 && <div className="absolute -top-1 -right-1 bg-red-500 text-white text-[8px] font-bold px-1 rounded-full shadow-sm">{notesCount}</div>}
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('নোট', 'Notes')}</span>
          </Link>
          <Link to="/app/reminders" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 transition active:scale-95">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-orange-50 text-orange-500 rounded-xl flex items-center justify-center mb-1 relative">
              <Calendar className="w-4 h-4 md:w-5 md:h-5" />
              {remindersCount > 0 && <div className="absolute -top-1 -right-1 bg-red-500 text-white text-[8px] font-bold px-1 rounded-full shadow-sm">{remindersCount}</div>}
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('রিমাইন্ডার', 'Reminders')}</span>
          </Link>
          <Link to="/app/wishes" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 transition active:scale-95">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-pink-50 text-pink-500 rounded-xl flex items-center justify-center mb-1">
              <Gift className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('বিশেষ দিন', 'Wishes')}</span>
          </Link>
          <Link to="/app/expenses" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 active:scale-95 transition">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-teal-50 text-[#0A7756] rounded-xl flex items-center justify-center mb-1 relative">
              <Wallet className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('হিসাব খাতা', 'Expenses')}</span>
          </Link>
          <Link to="/app/debts" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 active:scale-95 transition">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center mb-1 relative">
              <Handshake className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('বাকি খাতা', 'Debts')}</span>
          </Link>
          <Link to="/app/documents" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 active:scale-95 transition">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-purple-50 text-purple-600 rounded-xl flex items-center justify-center mb-1 relative">
              <FolderArchive className="w-4 h-4 md:w-5 md:h-5" />
              {docsCount > 0 && <div className="absolute -top-1 -right-1 bg-purple-600 text-white text-[8px] font-bold px-1 rounded-full shadow-sm">{docsCount}</div>}
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('ফাইল ভল্ট', 'Vault')}</span>
          </Link>
          <Link to="/app/fcommerce" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 active:scale-95 transition">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center mb-1">
              <Store className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('এফ-কমার্স', 'F-Commerce')}</span>
          </Link>
          <Link to="/app/contacts" className="bg-white py-2.5 md:py-3 rounded-2xl shadow-sm border border-slate-100 flex flex-col items-center justify-center hover:bg-slate-50 active:scale-95 transition">
            <div className="w-8 h-8 md:w-10 md:h-10 bg-sky-50 text-sky-600 rounded-xl flex items-center justify-center mb-1">
              <Users className="w-4 h-4 md:w-5 md:h-5" />
            </div>
            <span className="text-[10px] md:text-xs font-bold text-slate-700 text-center leading-tight truncate px-1 w-full">{t('কন্টাক্টস', 'Contacts')}</span>
          </Link>
        </div>

        {/* Income & Investment Trackers (2 Columns) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <Link
            to="/app/income"
            className="bg-gradient-to-r from-emerald-600 via-[#0A7756] to-teal-700 text-white rounded-2xl p-2.5 sm:p-3.5 shadow-sm hover:shadow-md active:scale-[0.99] transition flex items-center justify-between group"
          >
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <ArrowUpRight className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-black tracking-tight truncate">
                  {t('আয় খাতা (Income)', 'Income Tracker')}
                </h4>
                <p className="text-[10px] sm:text-[11px] text-emerald-100 font-medium truncate">
                  {t('দৈনিক, সাপ্তাহিক ও মাসিক আয়', 'Daily, weekly & monthly')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-emerald-100 shrink-0 group-hover:translate-x-0.5 transition-transform" />
          </Link>

          <Link
            to="/app/investments"
            className="bg-gradient-to-r from-[#063828] via-[#0A543A] to-emerald-800 text-white rounded-2xl p-2.5 sm:p-3.5 shadow-sm hover:shadow-md active:scale-[0.99] transition flex items-center justify-between group"
          >
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-black tracking-tight truncate">
                  {t('ইনভেস্টমেন্ট ও লাভ-ক্ষতি', 'Investment & Profit')}
                </h4>
                <p className="text-[10px] sm:text-[11px] text-emerald-100 font-medium truncate">
                  {t('বিনিয়োগ ও প্রফিট ট্র্যাকার', 'Invested, returns & ROI')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-emerald-100 shrink-0 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>

        {/* Women Health & Maternal Care Section: Period & Pregnancy (2 Columns) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <Link
            to="/app/period"
            className="bg-gradient-to-r from-rose-50 via-pink-50 to-rose-50/50 rounded-2xl p-2.5 sm:p-3 border border-rose-200/70 shadow-xs hover:shadow-md active:scale-95 transition flex items-center justify-between group"
          >
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-rose-500 to-pink-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Heart className="w-4 h-4 sm:w-4.5 sm:h-4.5 fill-white" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs sm:text-sm font-bold text-slate-800 tracking-tight truncate">
                  {t('পিরিয়ড কেয়ার', 'Period Care')}
                </h4>
                <p className="text-[10px] sm:text-[11px] text-rose-600 font-medium truncate">
                  {t('সাইকেল ট্র্যাকার', 'Cycle Tracker')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-rose-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
          </Link>

          <Link
            to="/app/pregnancy"
            className="bg-gradient-to-r from-pink-50 via-amber-50/40 to-pink-50/50 rounded-2xl p-2.5 sm:p-3 border border-pink-200/70 shadow-xs hover:shadow-md active:scale-95 transition flex items-center justify-between group relative overflow-hidden"
          >
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-pink-500 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Baby className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-800 tracking-tight truncate">
                    {t('মাতৃত্ব কেয়ার', 'Pregnancy')}
                  </h4>
                  <span className="text-[8px] bg-rose-500 text-white font-extrabold px-1 rounded-full leading-tight shrink-0">নতুন</span>
                </div>
                <p className="text-[10px] sm:text-[11px] text-pink-600 font-medium truncate">
                  {t('সাপ্তাহিক বিকাশ ও কিক', 'Weekly Guide & Kick')}
                </p>
              </div>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-pink-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>

        {/* Tasks and Calendar Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
          
          {/* Today's Tasks */}
          <div className="bg-white rounded-2xl md:rounded-3xl p-2.5 md:p-4 shadow-sm border border-slate-100 flex flex-col min-h-[140px] md:min-h-[220px]">
            <div className="flex justify-between items-center mb-2">
              <h3 className="font-bold text-slate-800 text-[12px] md:text-sm flex items-center">
                <Calendar className="w-3 h-3 md:w-4 md:h-4 mr-1 md:mr-1.5 text-slate-500" /> {t('আজকের কাজ', "Today's Tasks")}
              </h3>
              <Link to="/app/today-tasks" className="text-[10px] md:text-[12px] font-bold text-[#0A7756]">{t('সব দেখুন', 'See all')} {'>'}</Link>
            </div>

            {/* Quick Filter: All vs Reminders vs Notes */}
            <div className="flex gap-1 mb-2">
              {[
                { id: 'all', label: t('সব', 'All') },
                { id: 'reminder', label: t('রিমাইন্ডার', 'Reminders') },
                { id: 'note', label: t('নোট', 'Notes') }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setTaskFilter(f.id as any)}
                  className={`text-[9px] md:text-[11px] font-bold px-2 py-0.5 rounded-full transition ${taskFilter === f.id ? 'bg-[#0A7756] text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            
            {/* Populated State */}
            <div className="flex-1 flex flex-col space-y-2 mt-1">
              {loading ? (
                <div className="text-center py-4 text-xs text-slate-400">লোড হচ্ছে...</div>
              ) : (() => {
                const filtered = taskFilter === 'all' ? todayTasks : todayTasks.filter(t => t.type === taskFilter);
                if (filtered.length === 0) {
                  return (
                    <div className="flex-1 flex flex-col items-center justify-center py-3 text-center">
                      <p className="text-slate-400 text-[10px] md:text-xs font-medium">{t('কোনো আইটেম পাওয়া যায়নি', 'No items found')}</p>
                    </div>
                  );
                }
                return filtered.slice(0, 3).map((task) => (
                  <div key={task.id} className={`flex items-start bg-${task.color}-50/50 p-2 rounded-xl border border-${task.color}-100`}>
                    <div className={`w-8 h-8 bg-${task.color}-100 text-${task.color}-600 rounded-full flex items-center justify-center mr-2 shrink-0`}>
                      {task.type === 'note' && <FileText className="w-4 h-4" />}
                      {task.type === 'reminder' && <Bell className="w-4 h-4" />}
                      {task.type === 'wish' && <Gift className="w-4 h-4" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-[11px] md:text-[13px] font-bold text-slate-800 truncate">{task.title}</h4>
                      <p className="text-[9px] md:text-[11px] text-slate-500 truncate">
                        {task.type === 'note' ? 'নোট' : task.type === 'reminder' ? 'রিমাইন্ডার' : 'উইশ'} • {task.time}
                      </p>
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>

          {/* Mini Calendar Widget */}
          {(() => {
            const today = new Date();
            const year = today.getFullYear();
            const month = today.getMonth();
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const firstDayOfMonth = new Date(year, month, 1).getDay();
            const months = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
            const bnNumbers = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
            const toBn = (num: number) => num.toString().split('').map(d => bnNumbers[parseInt(d)] || d).join('');

            return (
              <div className="bg-white rounded-3xl p-3 md:p-4 shadow-sm border border-slate-100 flex flex-col">
                <div className="flex justify-between items-center mb-3 px-2">
                  <ChevronLeft className="w-4 h-4 text-slate-300" />
                  <h3 className="font-bold text-slate-800 text-xs md:text-sm">
                    {months[month]} {toBn(year)}
                  </h3>
                  <ChevronRight className="w-4 h-4 text-slate-300" />
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400 mb-2">
                  <div>{t('রবি', 'Sun')}</div><div>{t('সোম', 'Mon')}</div><div>{t('মঙ্গল', 'Tue')}</div><div>{t('বুধ', 'Wed')}</div><div>{t('বৃহঃ', 'Thu')}</div><div>{t('শুক্র', 'Fri')}</div><div>{t('শনি', 'Sat')}</div>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-slate-700">
                  {Array.from({ length: firstDayOfMonth }).map((_, i) => (
                    <div key={`empty-${i}`} className="p-1"></div>
                  ))}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const isToday = day === today.getDate();
                    return (
                      <div key={day} className="flex items-center justify-center p-1">
                        <div className={`w-6 h-6 flex items-center justify-center rounded-full ${isToday ? 'bg-[#0A7756] text-white shadow-sm' : 'hover:bg-slate-50 cursor-pointer'}`}>
                          {toBn(day)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          
        </div>


        {/* Two Big Action Cards */}
        <div className="grid grid-cols-2 gap-2 md:gap-3">
          <div className="bg-gradient-to-br from-orange-100 to-amber-50 rounded-2xl md:rounded-3xl p-2 md:p-4 shadow-sm border border-orange-100 relative overflow-hidden flex flex-col justify-between min-h-[100px] md:min-h-[140px]">
            <div className="absolute -right-2 -bottom-2 md:-right-3 md:-bottom-3 opacity-50 text-4xl md:text-6xl">🎁</div>
            <div className="relative z-10">
              <h3 className="font-bold text-orange-900 text-[10px] md:text-sm mb-0.5 md:mb-1">{t('বিশেষ দিনের শুভেচ্ছা', 'Special Day Wishes')}</h3>
              <p className="text-[8px] md:text-[10px] text-orange-800/70 font-medium leading-tight mb-2 md:mb-3">{t('আপনার প্রিয়জনদের জন্য', 'For your loved ones')}<br className="hidden md:block" /> {t('সুন্দর শুভেচ্ছা পাঠান', 'send beautiful wishes')}</p>
            </div>
            <Link to="/app/wishes" className="bg-orange-500 text-white text-[8px] md:text-[10px] font-bold py-1 px-2 md:py-1.5 md:px-3 rounded-full self-start shadow-sm flex items-center relative z-10 hover:bg-orange-600 transition">
              {t('শুভেচ্ছা তৈরি ➔', 'Create Wish ➔')}
            </Link>
          </div>
          
          <div className="bg-gradient-to-br from-blue-100 to-indigo-50 rounded-2xl md:rounded-3xl p-2 md:p-4 shadow-sm border border-blue-100 relative overflow-hidden flex flex-col justify-between min-h-[100px] md:min-h-[140px]">
            <div className="absolute -right-2 -bottom-2 md:-right-2 md:-bottom-2 opacity-50 text-4xl md:text-6xl">📝</div>
            <div className="relative z-10">
              <h3 className="font-bold text-blue-900 text-[10px] md:text-sm mb-0.5 md:mb-1">{t('নোট লিখুন', 'Write a Note')}</h3>
              <p className="text-[8px] md:text-[10px] text-blue-800/70 font-medium leading-tight mb-2 md:mb-3">{t('আপনার ভাবনা, কাজের তালিকা,', 'Your thoughts, to-do lists,')}<br className="hidden md:block" /> {t('আইডিয়া সব এক জায়গায়', 'ideas all in one place')}</p>
            </div>
            <Link to="/app/notes" className="bg-blue-600 text-white text-[8px] md:text-[10px] font-bold py-1 px-2 md:py-1.5 md:px-3 rounded-full self-start shadow-sm flex items-center relative z-10 hover:bg-blue-700 transition">
              {t('নতুন নোট তৈরি ➔', 'Create New Note ➔')}
            </Link>
          </div>
        </div>

        {/* Recent Notes Section */}
        <div>
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-slate-800 text-sm flex items-center">
              <FileText className="w-4 h-4 mr-1.5 text-blue-500" /> {t('সাম্প্রতিক নোট', 'Recent Notes')}
            </h3>
            <Link to="/app/notes" className="text-[10px] font-bold text-primary">{t('সব দেখুন', 'See all')} {'>'}</Link>
          </div>
          
          <div className="bg-white rounded-3xl p-4 md:p-6 shadow-sm border border-slate-100 flex flex-col min-h-[160px]">
            {loading ? (
              <div className="text-center py-4 text-xs text-slate-400">লোড হচ্ছে...</div>
            ) : recentNotes.length > 0 ? (
              <div className="space-y-2">
                {recentNotes.map((note) => (
                  <Link key={note._id} to="/app/notes" className="flex items-start bg-blue-50/50 p-3 rounded-xl border border-blue-100 hover:shadow-sm transition">
                    <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mr-3 shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0 pt-0.5">
                      <h4 className="text-sm font-bold text-slate-800 truncate">{note.title}</h4>
                      <p className="text-[10px] text-slate-500 truncate mt-1">
                        {new Date(note.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center">
                <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                  <FileText className="w-6 h-6 text-slate-300" />
                </div>
                <p className="text-slate-500 text-xs font-medium mb-1">{t('কোনো নোট পাওয়া যায়নি', 'No notes found')}</p>
                <p className="text-slate-400 text-[10px] mb-4">{t('আপনার গুরুত্বপূর্ণ তথ্য লিখে রাখুন', 'Write down your important info')}</p>
                <Link to="/app/notes" className="bg-blue-50 text-blue-600 text-xs font-bold px-4 py-2 rounded-full hover:bg-blue-100 transition inline-block">
                  {t('+ নতুন নোট', '+ New Note')}
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Your Reminders Section */}
        <div>
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-slate-800 text-sm flex items-center">
              <Bell className="w-4 h-4 mr-1.5 text-orange-500" /> {t('আপনার রিমাইন্ডার', 'Your Reminders')}
            </h3>
            <Link to="/app/reminders" className="text-[10px] font-bold text-primary">{t('সব দেখুন', 'See all')} {'>'}</Link>
          </div>
          
          <div className="bg-white rounded-3xl p-4 md:p-6 shadow-sm border border-slate-100 flex flex-col min-h-[160px]">
            {loading ? (
              <div className="text-center py-4 text-xs text-slate-400">লোড হচ্ছে...</div>
            ) : recentReminders.length > 0 ? (
              <div className="space-y-2">
                {recentReminders.map((rem) => (
                  <Link key={rem._id} to="/app/reminders" className="flex items-start bg-orange-50/40 p-3 rounded-xl border border-orange-100 hover:shadow-sm transition">
                    <div className="w-10 h-10 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mr-3 shrink-0">
                      <Bell className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0 pt-0.5">
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <h4 className="text-sm font-bold text-slate-800 truncate">{rem.title}</h4>
                        {rem.status === 'Completed' ? (
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 shrink-0">✓ সম্পন্ন</span>
                        ) : (
                          <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 shrink-0">⏰ পেন্ডিং</span>
                        )}
                      </div>
                      {rem.recipientPhone && (
                        <p className="text-[11px] text-teal-700 font-bold truncate">📞 প্রাপক: {rem.recipientPhone}</p>
                      )}
                      {rem.description && (
                        <p className="text-[11px] text-slate-600 font-medium truncate mb-0.5">{rem.description}</p>
                      )}
                      <p className="text-[10px] text-slate-500 truncate mt-0.5">
                        📅 {new Date(rem.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' })} • ⏰ {rem.formattedTime || rem.time}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center">
                <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                  <Bell className="w-6 h-6 text-slate-300" />
                </div>
                <p className="text-slate-500 text-xs font-medium mb-1">{t('কোনো রিমাইন্ডার পাওয়া যায়নি', 'No reminders found')}</p>
                <p className="text-slate-400 text-[10px] mb-4">{t('প্রয়োজনীয় কাজের রিমাইন্ডার সেট করে রাখুন', 'Set reminders for your important tasks')}</p>
                <Link to="/app/reminders" className="bg-orange-50 text-orange-600 text-xs font-bold px-4 py-2 rounded-full hover:bg-orange-100 transition inline-block">
                  {t('+ নতুন রিমাইন্ডার', '+ New Reminder')}
                </Link>
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Special Days / Scheduled Messages */}
        <div className="mb-2">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-slate-800 text-sm flex items-center">
              <Gift className="w-4 h-4 mr-1.5 text-slate-500" /> {t('শিডিউলড মেসেজ ও বিশেষ দিন', 'Scheduled Messages & Special Days')}
            </h3>
            <Link to="/app/wishes" className="text-[10px] font-bold text-primary">{t('সব দেখুন', 'See all')} {'>'}</Link>
          </div>
          
          <div className="bg-white rounded-3xl p-4 md:p-6 shadow-sm border border-slate-100 flex flex-col min-h-[160px]">
            {loading ? (
              <div className="text-center py-4 text-xs text-slate-400">লোড হচ্ছে...</div>
            ) : upcomingSpecialDates.length > 0 ? (
              <div className="space-y-2">
                {upcomingSpecialDates.map((date) => (
                  <Link key={date._id} to="/app/wishes" className="flex items-start bg-pink-50/50 p-3 rounded-xl border border-pink-100 hover:shadow-sm transition">
                    <div className="w-10 h-10 bg-pink-100 text-pink-600 rounded-full flex items-center justify-center mr-3 shrink-0">
                      <Gift className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0 pt-0.5">
                      <h4 className="text-sm font-bold text-slate-800 truncate">{date.title}</h4>
                      <p className="text-[10px] text-slate-500 truncate mt-1">
                        {new Date(date.date).toLocaleDateString()}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center">
                <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mb-3">
                  <Gift className="w-6 h-6 text-slate-300" />
                </div>
                <p className="text-slate-500 text-xs font-medium mb-1">{t('কোনো বিশেষ দিন বা মেসেজ শিডিউল নেই', 'No special days or scheduled messages')}</p>
                <p className="text-slate-400 text-[10px] mb-4">{t('প্রিয়জনের জন্মদিন বা শুভেচ্ছা শিডিউল করে রাখুন', 'Schedule birthdays or wishes for loved ones')}</p>
                <Link to="/app/wishes" className="bg-[#0A7756]/10 text-[#0A7756] text-xs font-bold px-4 py-2 rounded-full hover:bg-[#0A7756]/20 transition inline-block">
                  {t('+ মেসেজ শিডিউল করুন', '+ Schedule Message')}
                </Link>
              </div>
            )}
          </div>
        </div>

      </div>
      {/* Profile Setup Modal */}
      {showProfileSetup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setShowProfileSetup(false)}></div>
          <div className="bg-white rounded-[2rem] w-full max-w-sm relative z-10 overflow-hidden shadow-2xl animate-in zoom-in-95 duration-300 border-none">
            <div className="bg-gradient-to-br from-[#0A7756] to-[#12A57A] p-6 text-center">
              <div className="w-16 h-16 bg-white/20 backdrop-blur-md rounded-full flex items-center justify-center mx-auto mb-3 shadow-inner">
                <Users className="w-8 h-8 text-white" />
              </div>
              <h2 className="text-xl font-bold text-white mb-1">{t('প্রোফাইল সেটআপ করুন!', 'Setup Profile!')}</h2>
              <p className="text-white/80 text-sm font-medium">{t('Smriti Life অ্যাপে আপনাকে স্বাগতম', 'Welcome to Smriti Life App')}</p>
            </div>
            
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1.5 block">{t('আপনার পুরো নাম', 'Your Full Name')}</label>
                <input type="text" placeholder={t("যেমন: রিয়াদ আহমেদ", "e.g. Riyad Ahmed")} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all border-none" />
              </div>
              
              <div>
                <label className="text-xs font-bold text-slate-500 mb-1.5 block">{t('আপনার ডাকনাম (অ্যাপ এই নামে ডাকবে)', 'Nickname (App will call you this)')}</label>
                <input type="text" placeholder={t("যেমন: রিয়াদ", "e.g. Riyad")} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all border-none" />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 mb-1.5 block">{t('জন্ম তারিখ', 'Date of Birth')}</label>
                <input type="date" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-slate-600 border-none" />
              </div>
              
              <button 
                onClick={() => {
                  toast.success(t('প্রোফাইল আপডেট হয়েছে!', 'Profile Updated!'));
                  setShowProfileSetup(false);
                  navigate('.', { replace: true, state: {} });
                }}
                className="w-full bg-primary text-white rounded-xl py-3.5 font-bold mt-2 hover:bg-primary-dark active:scale-95 transition-all shadow-md border-none"
              >
                {t('সেভ করুন ও শুরু করুন', 'Save & Start')}
              </button>
              <button 
                onClick={() => {
                  setShowProfileSetup(false);
                  navigate('.', { replace: true, state: {} });
                }}
                className="w-full text-slate-400 font-bold text-xs py-2 hover:text-slate-600 transition border-none bg-transparent shadow-none"
              >
                {t('পরে করবো', 'Skip for now')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Heart({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
    </svg>
  );
}

function ChevronLeft({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
    </svg>
  );
}
