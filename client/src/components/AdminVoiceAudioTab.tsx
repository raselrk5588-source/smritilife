import { useState, useEffect } from 'react';
import { Volume2, Plus, Trash2, Upload, Sparkles, CheckCircle, PhoneCall, RefreshCw, Play, Edit3, Save, X, Radio } from 'lucide-react';
import toast from 'react-hot-toast';

export type VoiceCallCategory = 'wakeup' | 'sehri' | 'meeting' | 'medicine' | 'general' | 'custom';
export type VoiceCallMode = 'edge_dynamic' | 'admin_static_only' | 'awaj_direct_tts';

export interface VoiceAudioItem {
  _id: string;
  title: string;
  callCategory: VoiceCallCategory;
  scriptText: string;
  voiceName: string;
  sourceType: 'edge-tts' | 'upload';
  mimeType: string;
  fileSizeBytes: number;
  engine: string;
  isActiveForCategory: boolean;
  audioUrl: string;
  createdAt: string;
  updatedAt: string;
}

const CATEGORY_OPTIONS: { value: VoiceCallCategory; label: string; sampleTitle: string; sampleScript: string }[] = [
  {
    value: 'general',
    label: '🔔 সাধারণ রিমাইন্ডার',
    sampleTitle: 'সাধারণ রিমাইন্ডার ডিফল্ট অডিও',
    sampleScript: 'আসসালামু আলাইকুম। আমি স্মৃতি লাইফ থেকে বলছি। আপনার নির্ধারিত কাজের সময় হয়ে গেছে। অনুগ্রহ করে এখনই বিষয়টি খেয়াল করুন। ধন্যবাদ।'
  },
  {
    value: 'meeting',
    label: '💼 মিটিং রিমাইন্ডার',
    sampleTitle: 'মিটিং রিমাইন্ডার স্ট্যাটিক অডিও',
    sampleScript: 'আসসালামু আলাইকুম। স্মৃতি লাইফ থেকে আপনার মিটিং রিমাইন্ডার কল। এখন আপনার নির্ধারিত মিটিংয়ের সময় হয়েছে। দয়া করে মিটিংয়ের জন্য প্রস্তুত হোন। ধন্যবাদ।'
  },
  {
    value: 'wakeup',
    label: '⏰ ঘুম ভাঙানো অ্যালার্ম',
    sampleTitle: 'ঘুম ভাঙানো ওয়েক-আপ অডিও',
    sampleScript: 'আসসালামু আলাইকুম। স্মৃতি লাইফ থেকে আপনার ঘুম ভাঙানোর অ্যালার্ম কল। নির্ধারিত সময় হয়েছে, অনুগ্রহ করে এখনই ঘুম থেকে উঠে পড়ুন। শুভ সকাল। ধন্যবাদ।'
  },
  {
    value: 'sehri',
    label: '🌙 সেহরি অ্যালার্ম',
    sampleTitle: 'সেহরি ওয়েক-আপ অডিও',
    sampleScript: 'আসসালামু আলাইকুম। আমি স্মৃতি লাইফ থেকে বলছি। এখন আপনার সেহরির ওয়েক আপ অ্যালার্ম। রোজা রাখার প্রস্তুতির জন্য দয়া করে এখনই ঘুম থেকে উঠুন। ধন্যবাদ।'
  },
  {
    value: 'medicine',
    label: '💊 ওষুধ খাওয়া',
    sampleTitle: 'ওষুধ খাওয়ার রিমাইন্ডার অডিও',
    sampleScript: 'আসসালামু আলাইকুম। স্মৃতি লাইফ থেকে আপনার ওষুধ খাওয়ার রিমাইন্ডার কল। এখন আপনার নির্ধারিত ওষুধ খাওয়ার সময় হয়েছে। সুস্থ থাকতে সময়মতো ওষুধ খেয়ে নিন। ধন্যবাদ।'
  },
  {
    value: 'custom',
    label: '🎙️ কাস্টম / প্রচারণা',
    sampleTitle: 'কাস্টম ঘোষণা অডিও',
    sampleScript: 'আসসালামু আলাইকুম। স্মৃতি লাইফ ব্যবহার করার জন্য আপনাকে আন্তরিক ধন্যবাদ। আপনার দিনটি সুন্দর ও আনন্দময় হোক।'
  }
];

const getCategoryBadge = (cat: VoiceCallCategory) => {
  return CATEGORY_OPTIONS.find(o => o.value === cat)?.label || cat;
};

export default function AdminVoiceAudioTab() {
  const [audios, setAudios] = useState<VoiceAudioItem[]>([]);
  const [voiceCallMode, setVoiceCallMode] = useState<VoiceCallMode>('edge_dynamic');
  const [hasAwajToken, setHasAwajToken] = useState(true);
  const [loading, setLoading] = useState(true);
  const [savingMode, setSavingMode] = useState(false);

  // Create Form State
  const [sourceType, setSourceType] = useState<'edge-tts' | 'upload'>('edge-tts');
  const [title, setTitle] = useState(CATEGORY_OPTIONS[0].sampleTitle);
  const [callCategory, setCallCategory] = useState<VoiceCallCategory>('general');
  const [voiceName, setVoiceName] = useState<'bn-BD-NabanitaNeural' | 'bn-BD-PradeepNeural'>('bn-BD-NabanitaNeural');
  const [scriptText, setScriptText] = useState(CATEGORY_OPTIONS[0].sampleScript);
  const [isActiveForCategory, setIsActiveForCategory] = useState(true);
  const [uploadedBase64, setUploadedBase64] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [creating, setCreating] = useState(false);

  // Inline Edit State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editScript, setEditScript] = useState('');
  const [editVoice, setEditVoice] = useState<'bn-BD-NabanitaNeural' | 'bn-BD-PradeepNeural'>('bn-BD-NabanitaNeural');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Test Call State
  const [testPhone, setTestPhone] = useState('');
  const [testClipId, setTestClipId] = useState<string>('');
  const [sendingTest, setSendingTest] = useState(false);

  const apiBase = import.meta.env.VITE_API_URL;
  const authHeaders = () => ({
    Authorization: `Bearer ${localStorage.getItem('adminToken')}`,
    'Content-Type': 'application/json'
  });

  const fetchVoiceAudios = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${apiBase}/admin/voice-audios`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && data.success) {
        setAudios(data.audios || []);
        if (data.voiceCallMode) setVoiceCallMode(data.voiceCallMode);
        setHasAwajToken(Boolean(data.hasAwajToken));
      } else {
        toast.error(data.message || 'ভয়েস অডিও লোড করা যায়নি');
      }
    } catch (err: any) {
      toast.error(err?.message || 'নেটওয়ার্ক ত্রুটি');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVoiceAudios();
  }, []);

  const handleCategoryChange = (newCat: VoiceCallCategory) => {
    setCallCategory(newCat);
    const preset = CATEGORY_OPTIONS.find(c => c.value === newCat);
    if (preset) {
      setTitle(preset.sampleTitle);
      if (sourceType === 'edge-tts') {
        setScriptText(preset.sampleScript);
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4.5 * 1024 * 1024) {
      toast.error('অডিও ফাইল সর্বোচ্চ ৪.৫ মেগাবাইট হতে পারবে');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedBase64(reader.result);
        setUploadedFileName(file.name);
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^.]+$/, ''));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateAudio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error('অডিওর নাম লিখুন');
      return;
    }
    if (sourceType === 'edge-tts' && scriptText.trim().length < 5) {
      toast.error('ভয়েস তৈরি করতে বাংলা টেক্সট লিখুন');
      return;
    }
    if (sourceType === 'upload' && !uploadedBase64) {
      toast.error('অনুগ্রহ করে একটি .mp3 বা .wav ফাইল নির্বাচন করুন');
      return;
    }

    try {
      setCreating(true);
      const res = await fetch(`${apiBase}/admin/voice-audios`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          title: title.trim(),
          callCategory,
          scriptText: scriptText.trim(),
          voiceName,
          sourceType,
          audioBase64: sourceType === 'upload' ? uploadedBase64 : undefined,
          isActiveForCategory
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('ভয়েস অডিও সফলভাবে তৈরি ও সংরক্ষণ করা হয়েছে!');
        setUploadedBase64('');
        setUploadedFileName('');
        await fetchVoiceAudios();
      } else {
        toast.error(data.message || 'অডিও তৈরি করতে সমস্যা হয়েছে');
      }
    } catch (err: any) {
      toast.error(err?.message || 'সার্ভার এরর');
    } finally {
      setCreating(false);
    }
  };

  const handleModeChange = async (newMode: VoiceCallMode) => {
    try {
      setSavingMode(true);
      const res = await fetch(`${apiBase}/admin/voice-call-mode`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ voiceCallMode: newMode })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setVoiceCallMode(data.voiceCallMode);
        toast.success('ভয়েস কল মোড আপডেট হয়েছে!');
      } else {
        toast.error(data.message || 'মোড পরিবর্তন ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('নেটওয়ার্ক ত্রুটি');
    } finally {
      setSavingMode(false);
    }
  };

  const handleToggleActive = async (clip: VoiceAudioItem) => {
    try {
      setUpdatingId(clip._id);
      const res = await fetch(`${apiBase}/admin/voice-audios/${clip._id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ isActiveForCategory: !clip.isActiveForCategory })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(
          !clip.isActiveForCategory
            ? `"${clip.title}" এখন থেকে এই ক্যাটাগরিতে কল হিসেবে বাজবে!`
            : `"${clip.title}" স্ট্যাটিক পিন থেকে সরানো হয়েছে`
        );
        await fetchVoiceAudios();
      } else {
        toast.error(data.message || 'আপডেট ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('সার্ভার ত্রুটি');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSaveEdit = async (clip: VoiceAudioItem) => {
    try {
      setUpdatingId(clip._id);
      const res = await fetch(`${apiBase}/admin/voice-audios/${clip._id}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          title: editTitle.trim(),
          scriptText: editScript.trim(),
          voiceName: editVoice,
          regenerate: clip.sourceType === 'edge-tts'
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('অডিও ক্লিপ নতুন ভয়েসসহ আপডেট হয়েছে!');
        setEditingId(null);
        await fetchVoiceAudios();
      } else {
        toast.error(data.message || 'আপডেট ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('সার্ভার ত্রুটি');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteClip = async (id: string) => {
    if (!window.confirm('আপনি কি নিশ্চিত এই অডিও ক্লিপটি মুছে ফেলতে চান?')) return;
    try {
      const res = await fetch(`${apiBase}/admin/voice-audios/${id}`, {
        method: 'DELETE',
        headers: authHeaders()
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('অডিও ক্লিপ মুছে ফেলা হয়েছে');
        setAudios(prev => prev.filter(a => a._id !== id));
      } else {
        toast.error(data.message || 'মুছতে ব্যর্থ হয়েছে');
      }
    } catch {
      toast.error('সার্ভার ত্রুটি');
    }
  };

  const handleSendTestCall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhone.trim()) {
      toast.error('টেস্ট করার জন্য মোবাইল নম্বর লিখুন');
      return;
    }
    try {
      setSendingTest(true);
      const res = await fetch(`${apiBase}/admin/voice-audios/test-call`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          phone: testPhone.trim(),
          clipId: testClipId || undefined,
          scriptText: !testClipId ? scriptText.trim() : undefined,
          title: !testClipId ? title.trim() : undefined
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(data.message || 'টেস্ট ভয়েস কল পাঠানো হয়েছে!');
      } else {
        toast.error(data.message || 'টেস্ট কল পাঠানো যায়নি');
      }
    } catch (err: any) {
      toast.error(err?.message || 'সার্ভার এরর');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-900 via-teal-900 to-slate-900 p-6 rounded-3xl text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <Volume2 className="w-8 h-8 text-emerald-300" />
            <h2 className="text-2xl font-bold">ফ্রি Edge-TTS ও ভয়েস কল অডিও স্টুডিও</h2>
          </div>
          <p className="text-sm text-emerald-100/90 mt-1.5 max-w-2xl">
            AwajDigital-এর পেইড TTS ছাড়াই আমাদের সার্ভারের ফ্রি Edge-TTS অথবা আপনার তৈরি স্ট্যাটিক MP3 অডিও{' '}
            <code className="bg-white/10 px-1.5 py-0.5 rounded font-mono text-xs">/broadcasts/direct</code> এর মাধ্যমে কল হিসেবে পাঠানো হয়।
            ফোন রিসিভ না করলে Awaj TTS চার্জ একদম <span className="font-bold text-emerald-300">০ টাকা</span>!
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 ${
              hasAwajToken ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30' : 'bg-red-500/20 text-red-200 border border-red-400/30'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {hasAwajToken ? 'Awaj API সক্রিয়' : 'AWAJ_API_TOKEN অনুপস্থিত'}
          </span>
          <button
            onClick={fetchVoiceAudios}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mode Selection */}
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">কল ডেলিভারি মোড নির্বাচন করুন</h3>
          {savingMode && <span className="text-xs text-emerald-600 font-semibold">সেভ হচ্ছে...</span>}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              id: 'edge_dynamic' as VoiceCallMode,
              title: 'ফ্রি Edge-TTS + পিন করা অডিও',
              badge: 'সুপারিশকৃত',
              desc: 'অ্যাডমিন কোনো ক্যাটাগরিতে স্ট্যাটিক অডিও অ্যাক্টিভ করলে সেটি বাজবে; নাহলে ফ্রি Edge-TTS দিয়ে ইউজারের নাম ও কাজসহ MP3 তৈরি হয়ে কল যাবে।'
            },
            {
              id: 'admin_static_only' as VoiceCallMode,
              title: 'শুধু অ্যাডমিনের স্ট্যাটিক অডিও',
              badge: '১০০% স্ট্যাটিক',
              desc: 'সবসময় নিচের লাইব্রেরি থেকে অ্যাক্টিভ করা অডিও ফাইল ব্যবহার করবে (কোনো ক্যাটাগরিতে না থাকলে জেনারেল অ্যাক্টিভ অডিও বা Edge-TTS ফলব্যাক)।'
            },
            {
              id: 'awaj_direct_tts' as VoiceCallMode,
              title: 'Awaj Direct-TTS (লিগ্যাসি)',
              badge: 'TTS চার্জ প্রযোজ্য',
              desc: 'আমাদের সার্ভারের অডিও বাদ দিয়ে সরাসরি AwajDigital-এর পেইড TTS দিয়ে ভয়েস বানাবে।'
            }
          ].map(opt => {
            const active = voiceCallMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={savingMode}
                onClick={() => handleModeChange(opt.id)}
                className={`text-left p-4 rounded-2xl border-2 transition-all ${
                  active
                    ? 'border-[#0A7756] bg-emerald-50/70 shadow-sm'
                    : 'border-slate-100 bg-slate-50/50 hover:border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="font-bold text-sm text-slate-800">{opt.title}</span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      active ? 'bg-[#0A7756] text-white' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {opt.badge}
                  </span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Create New Audio Form + Live Test Call */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreateAudio}
          className="lg:col-span-2 bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <Plus className="w-5 h-5 text-[#0A7756]" />
              নতুন ভয়েস কল অডিও তৈরি বা আপলোড করুন
            </h3>
            <div className="inline-flex bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setSourceType('edge-tts')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  sourceType === 'edge-tts' ? 'bg-white text-[#0A7756] shadow-sm' : 'text-slate-600'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                ফ্রি Edge-TTS
              </button>
              <button
                type="button"
                onClick={() => setSourceType('upload')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                  sourceType === 'upload' ? 'bg-white text-[#0A7756] shadow-sm' : 'text-slate-600'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                অডিও আপলোড
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">ক্যাটাগরি (কোন কাজের কলের জন্য)</label>
              <select
                value={callCategory}
                onChange={(e) => handleCategoryChange(e.target.value as VoiceCallCategory)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:border-[#0A7756]"
              >
                {CATEGORY_OPTIONS.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-600 block mb-1">অডিওর নাম (Title)</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="যেমন: মিটিং রিমাইন্ডার অডিও"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#0A7756]"
              />
            </div>
          </div>

          {sourceType === 'edge-tts' ? (
            <>
              <div>
                <label className="text-xs font-bold text-slate-600 block mb-1">ভয়েস নির্বাচন (ফ্রি Microsoft Edge Neural)</label>
                <select
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value as 'bn-BD-NabanitaNeural' | 'bn-BD-PradeepNeural')}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium focus:outline-none focus:border-[#0A7756]"
                >
                  <option value="bn-BD-NabanitaNeural">নারী কণ্ঠ — নবনীতা (bn-BD-NabanitaNeural)</option>
                  <option value="bn-BD-PradeepNeural">পুরুষ কণ্ঠ — প্রদীপ (bn-BD-PradeepNeural)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-600">কল রিসিভ করলে যে বাংলা কথা শোনা যাবে (Script)</label>
                  <span className="text-[11px] text-slate-400">{scriptText.length} অক্ষর</span>
                </div>
                <textarea
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  rows={3}
                  placeholder="বাংলায় লিখুন ইউজার ফোন রিসিভ করলে কী শুনবে..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[#0A7756]"
                />
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <label className="text-xs font-bold text-slate-600 block">অডিও ফাইল নির্বাচন করুন (.mp3 বা .wav, সর্বোচ্চ ৪.৫ MB)</label>
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-200 hover:border-[#0A7756] rounded-2xl p-6 cursor-pointer bg-slate-50/70 transition">
                <Upload className="w-7 h-7 text-[#0A7756] mb-2" />
                <span className="text-sm font-semibold text-slate-700">
                  {uploadedFileName || 'কম্পিউটার বা মোবাইল থেকে অডিও ফাইল সিলেক্ট করুন'}
                </span>
                <input type="file" accept="audio/*" onChange={handleFileChange} className="hidden" />
              </label>
              <input
                type="text"
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                placeholder="অডিওটির সংক্ষিপ্ত নোট বা স্ক্রিপ্ট (ঐচ্ছিক)"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#0A7756]"
              />
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isActiveForCategory}
                onChange={(e) => setIsActiveForCategory(e.target.checked)}
                className="w-4 h-4 accent-[#0A7756] rounded"
              />
              <span>তৈরির সাথে সাথেই এই ক্যাটাগরির জন্য সক্রিয় করুন</span>
            </label>

            <button
              type="submit"
              disabled={creating}
              className="bg-[#0A7756] hover:bg-[#085c43] disabled:opacity-60 text-white font-bold px-6 py-2.5 rounded-xl shadow-md transition flex items-center justify-center gap-2 active:scale-95"
            >
              {creating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {creating ? 'অডিও তৈরি হচ্ছে...' : sourceType === 'edge-tts' ? 'ফ্রি অডিও বানান ও সেভ করুন' : 'আপলোড ও সেভ করুন'}
            </button>
          </div>
        </form>

        {/* Quick Live Test Call Panel */}
        <form onSubmit={handleSendTestCall} className="bg-slate-900 text-white rounded-3xl p-6 shadow-lg flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300">
                <PhoneCall className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-base">লাইভ টেস্ট কল পাঠান</h3>
                <p className="text-xs text-slate-400">সরাসরি Awaj /broadcasts/direct যাচাই করুন</p>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">প্রাপকের মোবাইল নম্বর</label>
              <input
                type="text"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">কোন অডিওটি টেস্ট করবেন?</label>
              <select
                value={testClipId}
                onChange={(e) => setTestClipId(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-400"
              >
                <option value="">উপরের ফর্মের লেখা দিয়ে নতুন ফ্রি Edge-TTS কল</option>
                {audios.map(a => (
                  <option key={a._id} value={a._id}>
                    {a.title} ({getCategoryBadge(a.callCategory)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={sendingTest || !hasAwajToken}
            className="w-full bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-slate-950 font-extrabold py-3 rounded-xl transition flex items-center justify-center gap-2 shadow-lg"
          >
            {sendingTest ? <RefreshCw className="w-4 h-4 animate-spin" /> : <PhoneCall className="w-4 h-4" />}
            {sendingTest ? 'কল পাঠানো হচ্ছে...' : 'টেস্ট কল পাঠান'}
          </button>
        </form>
      </div>

      {/* Saved Admin Voice Clips Library */}
      <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">সংরক্ষিত অডিও লাইব্রেরি ({audios.length}টি)</h3>
        </div>

        {loading ? (
          <div className="py-10 text-center text-slate-400 text-sm">অডিও তালিকা লোড হচ্ছে...</div>
        ) : audios.length === 0 ? (
          <div className="text-center py-12 text-slate-400 space-y-2">
            <Volume2 className="w-12 h-12 mx-auto opacity-30" />
            <p className="font-semibold text-slate-600">এখনো কোনো অ্যাডমিন অডিও ক্লিপ তৈরি করা হয়নি।</p>
            <p className="text-xs">
              আপাতত প্রতিটি কলের জন্য স্বয়ংক্রিয়ভাবে আমাদের ফ্রি Edge-TTS দিয়ে বাংলা ভয়েস তৈরি হয়ে কল যাবে। চাইলে উপরের ফর্ম থেকে স্থায়ী অডিও তৈরি করে পিন করতে পারেন।
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {audios.map(clip => {
              const playerUrl = `${apiBase}/voice-audio/clip/${clip._id}.mp3`;
              const isEditing = editingId === clip._id;
              return (
                <div
                  key={clip._id}
                  className={`p-5 rounded-2xl border transition-all space-y-3 ${
                    clip.isActiveForCategory
                      ? 'border-emerald-300 bg-emerald-50/40 shadow-sm'
                      : 'border-slate-100 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-white">
                          {getCategoryBadge(clip.callCategory)}
                        </span>
                        {clip.isActiveForCategory && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" />
                            সক্রিয় অডিও
                          </span>
                        )}
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200/70 text-slate-600">
                          {clip.engine} • {Math.max(1, Math.round((clip.fileSizeBytes || 0) / 1024))} KB
                        </span>
                      </div>
                      {!isEditing && <h4 className="font-bold text-slate-900 pt-1">{clip.title}</h4>}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {clip.sourceType === 'edge-tts' && !isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(clip._id);
                            setEditTitle(clip.title);
                            setEditScript(clip.scriptText);
                            setEditVoice(clip.voiceName === 'bn-BD-PradeepNeural' ? 'bn-BD-PradeepNeural' : 'bn-BD-NabanitaNeural');
                          }}
                          className="p-1.5 text-slate-500 hover:text-[#0A7756] hover:bg-emerald-50 rounded-lg transition"
                          title="এডিট ও রিজেনারেট"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteClip(clip._id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="space-y-2.5 bg-white p-3 rounded-xl border border-emerald-200">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-sm"
                      />
                      <select
                        value={editVoice}
                        onChange={(e) => setEditVoice(e.target.value as 'bn-BD-NabanitaNeural' | 'bn-BD-PradeepNeural')}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                      >
                        <option value="bn-BD-NabanitaNeural">নারী কণ্ঠ (নবনীতা)</option>
                        <option value="bn-BD-PradeepNeural">পুরুষ কণ্ঠ (প্রদীপ)</option>
                      </select>
                      <textarea
                        value={editScript}
                        onChange={(e) => setEditScript(e.target.value)}
                        rows={2}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 rounded-lg flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> বাতিল
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === clip._id}
                          onClick={() => handleSaveEdit(clip)}
                          className="px-3 py-1.5 text-xs font-bold bg-[#0A7756] text-white rounded-lg flex items-center gap-1"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {updatingId === clip._id ? 'আপডেট হচ্ছে...' : 'রিজেনারেট ও সেভ'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {clip.scriptText && (
                        <p className="text-xs text-slate-600 bg-white/80 rounded-xl p-2.5 border border-slate-100 leading-relaxed">
                          “{clip.scriptText}”
                        </p>
                      )}

                      <audio controls preload="none" src={playerUrl} className="w-full h-9" />

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          disabled={updatingId === clip._id}
                          onClick={() => handleToggleActive(clip)}
                          className={`text-xs font-bold px-3.5 py-1.5 rounded-xl transition flex items-center gap-1.5 ${
                            clip.isActiveForCategory
                              ? 'bg-slate-200/80 text-slate-700 hover:bg-slate-300'
                              : 'bg-[#0A7756] text-white hover:bg-[#085c43]'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5" />
                          {clip.isActiveForCategory ? 'সক্রিয় তালিকা থেকে সরান' : 'কলের জন্য সক্রিয় করুন'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setTestClipId(clip._id);
                            toast.success(`টেস্ট কল প্যানেলে "${clip.title}" সিলেক্ট করা হয়েছে — নম্বর লিখে টেস্ট কল পাঠান!`);
                          }}
                          className="text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition flex items-center gap-1"
                        >
                          <PhoneCall className="w-3.5 h-3.5" />
                          টেস্ট সিলেক্ট
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
