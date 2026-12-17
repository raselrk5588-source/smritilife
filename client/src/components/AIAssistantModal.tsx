import { useState, useEffect, useRef } from 'react';
import { X, Mic, MessageSquare, Calendar, Clock, BellRing, Edit, Loader2, Trash2, Send, MicOff, Volume2, VolumeX, Download, FileText, Eye, FolderOpen } from 'lucide-react';
import toast from 'react-hot-toast';
import { requestMicrophoneStream, createSafeMediaRecorder, blobToBase64 } from '../utils/voiceRecorder';

export default function AIAssistantModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<'idle' | 'listening' | 'processing' | 'parsed'>('idle');
  const [isEditing, setIsEditing] = useState(false);
  const [parsedText, setParsedText] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [parsedData, setParsedData] = useState<any>(null);
  const [manualText, setManualText] = useState('');
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [isSpeakingReply, setIsSpeakingReply] = useState(false);
  const [micPermissionError, setMicPermissionError] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const latestTranscriptRef = useRef<string>('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const isUsingMediaRecorderRef = useRef<boolean>(false);
  const cancelledRef = useRef<boolean>(false);
  const wasVoiceInputRef = useRef<boolean>(false);
  const replyAudioRef = useRef<HTMLAudioElement | null>(null);
  const replyAudioUrlRef = useRef<string | null>(null);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setMode('idle');
      setIsEditing(false);
      setParsedText('');
      setLiveTranscript('');
      setParsedData(null);
      setManualText('');
      setMicPermissionError(null);
      latestTranscriptRef.current = '';
      cancelledRef.current = false;
    } else {
      stopAllRecording();
    }
  }, [isOpen]);

  const stopReplyAudio = () => {
    try {
      if (replyAudioRef.current) {
        replyAudioRef.current.pause();
        replyAudioRef.current = null;
      }
      if (replyAudioUrlRef.current) {
        URL.revokeObjectURL(replyAudioUrlRef.current);
        replyAudioUrlRef.current = null;
      }
      setIsSpeakingReply(false);
    } catch {
      // ignore cleanup
    }
  };

  const playBanglaVoiceReply = async (textToSpeak: string): Promise<void> => {
    if (!textToSpeak.trim()) return;
    stopReplyAudio();
    try {
      setIsSpeakingReply(true);
      const res = await fetch(`${import.meta.env.VITE_API_URL}/ai/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ text: textToSpeak })
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.audioBase64) {
        setIsSpeakingReply(false);
        return;
      }

      const binary = atob(json.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: json.mimeType || 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      replyAudioUrlRef.current = url;

      const audio = new Audio(url);
      replyAudioRef.current = audio;
      await new Promise<void>((resolve) => {
        audio.onended = () => {
          stopReplyAudio();
          resolve();
        };
        audio.onerror = () => {
          stopReplyAudio();
          resolve();
        };
        audio.play().catch(() => {
          stopReplyAudio();
          resolve();
        });
      });
    } catch {
      stopReplyAudio();
    }
  };

  const stopAllRecording = () => {
    cancelledRef.current = true;
    stopReplyAudio();
    try {
      if (recognitionRef.current) {
        recognitionRef.current.abort?.();
        recognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current = null;
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
    } catch (e) {
      // Ignore cleanup error
    }
  };

  const [isExportingFile, setIsExportingFile] = useState(false);

  const handleDownloadDocumentExport = async (formats: Array<'pdf' | 'word' | 'txt'>) => {
    const contentText = (parsedText || parsedData?.content || '').trim();
    if (!contentText) {
      toast.error('ডাউনলোড করার মতো কোনো লেখা পাওয়া যায়নি');
      return;
    }

    try {
      setIsExportingFile(true);
      toast.loading('ফাইল প্রস্তুত হচ্ছে...', { id: 'aiDocExport' });
      for (const fmt of formats) {
        const res = await fetch(`${import.meta.env.VITE_API_URL}/documents/text-export`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          },
          body: JSON.stringify({
            text: contentText,
            title: parsedData?.title || undefined,
            format: fmt,
            aiCompose: Boolean(parsedData?.aiCompose)
          })
        });
        if (!res.ok) {
          throw new Error(`${fmt.toUpperCase()} তৈরি করা যায়নি`);
        }
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const base = (parsedData?.title || 'Smriti_Document').replace(/[\\/:*?"<>|]/g, '_');
        a.download = `${base}.${fmt === 'word' ? 'docx' : fmt}`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      }
      toast.success('ফাইল সফলভাবে ডাউনলোড হয়েছে!', { id: 'aiDocExport' });
    } catch (err: any) {
      toast.error(err?.message || 'ফাইল ডাউনলোড করতে সমস্যা হয়েছে', { id: 'aiDocExport' });
    } finally {
      setIsExportingFile(false);
    }
  };

  if (!isOpen) return null;

  const processCommand = async (textToProcess: string) => {
    if (!textToProcess.trim()) {
      setMode('idle');
      return;
    }

    setMode('processing');
    try {
      const url = `${import.meta.env.VITE_API_URL}/ai/parse-command`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({ command: textToProcess })
      });
      const data = await res.json();

      if (data.success && data.data) {
        if (data.data.intent === 'delete_success') {
          const msg = data.data.message || 'সফলভাবে ডিলিট করা হয়েছে!';
          toast.success(msg);
          setMode('idle');
          if (wasVoiceInputRef.current && voiceReplyEnabled) {
            await playBanglaVoiceReply(msg);
          }
          setTimeout(() => {
            onClose();
            window.location.reload();
          }, 800);
          return;
        }

        if (data.data.intent === 'expense_logged') {
          const msg = data.data.message || 'খরচ সফলভাবে সংরক্ষণ করা হয়েছে!';
          toast.success(msg, { icon: '💸', duration: 4000 });
          setMode('idle');
          if (wasVoiceInputRef.current && voiceReplyEnabled) {
            await playBanglaVoiceReply(msg);
          }
          setTimeout(() => {
            onClose();
            window.location.reload();
          }, 800);
          return;
        }

        const displayContent = data.data.content || data.data.message || data.data.title || textToProcess;
        setParsedData(data.data);
        setParsedText(displayContent);
        setMode('parsed');
        if (wasVoiceInputRef.current && voiceReplyEnabled) {
          const isDirectReply =
            data.data.intent === 'medicine_inquiry' ||
            data.data.intent === 'general_reply' ||
            data.data.intent === 'expense_query' ||
            data.data.intent === 'document_results';
          const spokenSummary = isDirectReply
            ? displayContent
            : data.data.intent === 'create_note'
              ? `আপনার নোট প্রস্তুত করা হয়েছে: ${displayContent}। সেভ বাটনে চাপ দিন।`
              : `আপনার জন্য প্রস্তুত করা হয়েছে: ${displayContent}। সংরক্ষণ করতে নিচের বাটনে চাপ দিন।`;
          playBanglaVoiceReply(spokenSummary);
        }
      } else {
        toast.error('বুঝতে সমস্যা হয়েছে, আবার চেষ্টা করুন');
        setMode('idle');
      }
    } catch (err) {
      console.error(err);
      toast.error('নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন');
      setMode('idle');
    }
  };

  const startMediaRecorderRecording = async (): Promise<boolean> => {
    const micResult = await requestMicrophoneStream();
    if (!micResult.stream) {
      const msg = micResult.errorMessage || 'মাইক্রোফোন পারমিশন প্রয়োজন। দয়া করে ব্রাউজারে পারমিশন দিন।';
      setMicPermissionError(msg);
      toast.error(msg, { duration: 5000 });
      setMode('idle');
      return false;
    }

    const stream = micResult.stream;
    mediaStreamRef.current = stream;
    audioChunksRef.current = [];
    isUsingMediaRecorderRef.current = true;
    cancelledRef.current = false;

    try {
      const { recorder, mimeType } = createSafeMediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((track) => track.stop());
          mediaStreamRef.current = null;
        }
        mediaRecorderRef.current = null;

        if (cancelledRef.current) {
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        if (audioBlob.size < 400) {
          toast('কোনো শব্দ রেকর্ড হয়নি, আবার চেষ্টা করুন', { icon: '🔇' });
          setMode('idle');
          return;
        }

        setMode('processing');
        setLiveTranscript('এআই ভয়েস বুঝতেছে...');

        try {
          const base64Audio = await blobToBase64(audioBlob);
          const transRes = await fetch(`${import.meta.env.VITE_API_URL}/ai/transcribe-voice`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ audioBase64: base64Audio, mimeType })
          });

          const transData = await transRes.json().catch(() => ({}));
          if (transRes.ok && transData.success && transData.text) {
            setLiveTranscript(transData.text);
            await processCommand(transData.text);
          } else {
            toast.error('ভয়েস পরিষ্কারভাবে বোঝা যায়নি, অনুগ্রহ করে আবার বলুন');
            setMode('idle');
          }
        } catch (uploadErr) {
          console.error(uploadErr);
          toast.error('ভয়েস প্রসেস করতে ব্যর্থ হয়েছে');
          setMode('idle');
        }
      };

      recorder.start();
      setMode('listening');
      setLiveTranscript('');
      setMicPermissionError(null);
      toast('শুনছি... বলা শেষ হলে লাল বাটনে চাপ দিন', { icon: '🎙️' });
      return true;
    } catch (recErr) {
      stream.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      console.error('MediaRecorder initialization failed:', recErr);
      return false;
    }
  };

  const handleMicClick = async () => {
    // If currently listening, clicking again immediately STOPS and processes!
    if (mode === 'listening') {
      if (isUsingMediaRecorderRef.current && mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
        return;
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        return;
      }
    }

    if (mode !== 'idle') return;

    latestTranscriptRef.current = '';
    setLiveTranscript('');
    setMicPermissionError(null);
    isUsingMediaRecorderRef.current = false;
    wasVoiceInputRef.current = true;
    stopReplyAudio();

    // Primary path: direct getUserMedia + MediaRecorder on user click (works reliably across Chrome, Brave, Edge, Firefox, Safari & mobile)
    if (typeof MediaRecorder !== 'undefined') {
      await startMediaRecorderRecording();
      return;
    }

    // Fallback: Web Speech API when MediaRecorder is unavailable
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error('এই ব্রাউজারে ভয়েস রেকর্ডিং সাপোর্ট করছে না। অনুগ্রহ করে লিখে জানান।');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = 'bn-BD';
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setMode('listening');
        setLiveTranscript('');
        latestTranscriptRef.current = '';
      };

      recognition.onresult = (event: any) => {
        let fullTranscript = '';
        for (let i = 0; i < event.results.length; ++i) {
          fullTranscript += event.results[i][0].transcript;
        }
        latestTranscriptRef.current = fullTranscript;
        setLiveTranscript(fullTranscript);
      };

      recognition.onend = async () => {
        const textToProcess = (latestTranscriptRef.current || '').trim();
        if (!textToProcess) {
          setMode('idle');
          toast('কোনো কথা শোনা যায়নি, আবার চেষ্টা করুন', { icon: '🎙️' });
          return;
        }
        await processCommand(textToProcess);
      };

      recognition.onerror = (event: any) => {
        console.warn('SpeechRecognition error:', event.error);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          const msg = 'মাইক্রোফোনের পারমিশন নেই। ব্রাউজার সেটিংস থেকে Microphone → Allow দিয়ে চেষ্টা করুন।';
          setMicPermissionError(msg);
          toast.error(msg);
        } else if (event.error === 'no-speech') {
          toast('কোনো কথা শোনা যায়নি', { icon: '🔇' });
        } else {
          toast.error('ভয়েস শনাক্তে সমস্যা হয়েছে, আবার চেষ্টা করুন');
        }
        setMode('idle');
      };

      recognition.start();
    } catch (err) {
      console.warn('SpeechRecognition start failed:', err);
      toast.error('মাইক্রোফোন চালু করা যায়নি।');
      setMode('idle');
    }
  };

  const handleManualSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!manualText.trim()) return;
    wasVoiceInputRef.current = false;
    processCommand(manualText.trim());
    setManualText('');
  };

  const handleSetReminder = async () => {
    if (!parsedData) return;

    if (
      parsedData.intent === 'medicine_inquiry' ||
      parsedData.intent === 'document_export' ||
      parsedData.intent === 'document_results' ||
      parsedData.intent === 'general_reply' ||
      parsedData.intent === 'expense_query'
    ) {
      onClose();
      return;
    }

    toast.loading('সংরক্ষণ করা হচ্ছে...', { id: 'save' });
    try {
      let url = `${import.meta.env.VITE_API_URL}/reminders`;
      const isWakeup = /ঘুম|wake|alarm|অ্যালার্ম|উঠা|উঠবো|উঠব|তুলে|ডেকে|ঘুম ভাঙা|ঘুম ভাঙ্গানি|nap|বিশ্রাম|rest/i.test(parsedText) || parsedData.category === 'wakeup' || parsedData.isAlarm;
      let body: any = {
        title: parsedText,
        date: parsedData.date || new Date().toISOString(),
        time: parsedData.time || (isWakeup ? "07:00" : "09:00"),
        category: isWakeup ? 'wakeup' : (parsedData.category || 'General'),
        isAlarm: isWakeup
      };

      if (parsedData.intent === 'create_note') {
        url = `${import.meta.env.VITE_API_URL}/notes`;
        const noteTitle = parsedData.title && parsedData.title !== 'Quick Note' && parsedData.title !== 'নোট'
          ? parsedData.title
          : (parsedText.length > 25 ? parsedText.slice(0, 25).trim() + '...' : parsedText);
        body = { title: noteTitle, content: parsedData.content || parsedText, category: 'Personal' } as any;
      } else if (parsedData.intent === 'document_vault') {
        toast.dismiss('save');
        toast('ডকুমেন্ট বা প্রেসক্রিপশন সংরক্ষণ করতে ডকুমেন্ট ভল্টে আপলোড করুন', { icon: '📁' });
        window.location.href = '/app/documents';
        onClose();
        return;
      } else if (parsedData.intent === 'create_special_date') {
        url = `${import.meta.env.VITE_API_URL}/special-dates`;
        body = { title: parsedText, date: parsedData.date || new Date().toISOString(), type: parsedData.type || 'Birthday', recurring: true } as any;
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify(body)
      });

      if (res.ok) {
        if (isWakeup) {
          toast.success('⏰ ওয়েক-আপ অ্যালার্ম সেট করা হয়েছে! নির্ধারিত সময়ে রিংটোন বাজবে।', { id: 'save', duration: 4000 });
        } else {
          toast.success('সফলভাবে সেভ করা হয়েছে!', { id: 'save' });
        }
        setTimeout(() => {
          onClose();
        }, 1000);
      } else {
        toast.error('সেভ করতে সমস্যা হয়েছে', { id: 'save' });
      }
    } catch (err) {
      toast.error('নেটওয়ার্ক সমস্যা', { id: 'save' });
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[#f0fcf5] font-sans animate-in slide-in-from-bottom-full duration-300">
      {/* Background Decorative Blobs */}
      <div className="absolute top-10 -left-10 w-40 h-40 bg-emerald-100 rounded-full mix-blend-multiply filter blur-3xl opacity-50"></div>
      <div className="absolute top-40 -right-10 w-40 h-40 bg-green-100 rounded-full mix-blend-multiply filter blur-3xl opacity-50"></div>

      {/* Header */}
      <div className="flex justify-between items-center p-6 relative z-10">
        <div className="flex items-center space-x-2">
          <h1 className="text-xl font-bold text-slate-800">Smriti <span className="text-[#0A7756]">Life</span></h1>
        </div>
        <div className="flex space-x-2">
          <button
            type="button"
            onClick={() => {
              if (isSpeakingReply) stopReplyAudio();
              setVoiceReplyEnabled(v => !v);
            }}
            title={voiceReplyEnabled ? 'ভয়েস রিপ্লাই চালু আছে (বন্ধ করতে চাপুন)' : 'ভয়েস রিপ্লাই বন্ধ আছে (চালু করতে চাপুন)'}
            className={`w-10 h-10 rounded-full flex items-center justify-center shadow-sm transition cursor-pointer ${
              voiceReplyEnabled ? 'bg-emerald-100 text-[#0A7756]' : 'bg-white text-slate-400 hover:bg-slate-50'
            }`}
          >
            {voiceReplyEnabled ? <Volume2 className={`w-5 h-5 ${isSpeakingReply ? 'animate-pulse' : ''}`} /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button onClick={onClose} className="w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-sm text-slate-600 hover:bg-slate-50 transition cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto px-5 pb-5 relative z-10 flex flex-col items-center">
        {/* Giant Mic Button */}
        <div className="relative mt-4 mb-4">
          {mode === 'listening' && (
            <>
              <div className="absolute inset-0 bg-emerald-400 rounded-full animate-ping opacity-20"></div>
              <div className="absolute inset-[-15px] bg-emerald-200 rounded-full opacity-30 animate-pulse"></div>
              <div className="absolute inset-[-30px] bg-emerald-100 rounded-full opacity-40 animate-pulse"></div>
            </>
          )}

          <button
            onClick={handleMicClick}
            disabled={mode === 'processing'}
            title={mode === 'listening' ? 'রেকর্ডিং শেষ করতে ক্লিক করুন' : 'কথা বলতে ক্লিক করুন'}
            className={`relative w-24 h-24 rounded-full flex items-center justify-center text-white shadow-xl hover:scale-105 active:scale-95 transition-all duration-300 cursor-pointer ${
              mode === 'idle'
                ? 'bg-gradient-to-b from-emerald-400 to-emerald-600 shadow-emerald-500/30'
                : mode === 'listening'
                ? 'bg-gradient-to-b from-red-500 to-rose-600 shadow-red-500/30 animate-pulse'
                : 'bg-emerald-200 cursor-not-allowed'
            }`}
          >
            {mode === 'processing' ? (
              <Loader2 className="w-10 h-10 animate-spin" />
            ) : mode === 'listening' ? (
              <MicOff className="w-10 h-10" />
            ) : (
              <Mic className="w-10 h-10" />
            )}
          </button>
        </div>

        <h2 className="text-xl font-bold text-slate-800 mb-1">
          {mode === 'idle'
            ? 'বলুন...'
            : mode === 'listening'
            ? 'শুনছি... (থামাতে চাপুন)'
            : mode === 'processing'
            ? 'প্রসেস করছি...'
            : 'ফলাফল'}
        </h2>
        <p className="text-xs text-slate-500 font-medium mb-4 text-center">
          {mode === 'idle'
            ? 'ভয়েস আইকনে ক্লিক করে কথা বলুন'
            : mode === 'listening'
            ? 'কথা শেষ হলে লাল বাটনে আবার চাপ দিন'
            : mode === 'processing'
            ? 'দয়া করে অপেক্ষা করুন'
            : 'আপনার ভয়েস থেকে তৈরি অ্যাকশন'}
        </p>

        {micPermissionError && mode === 'idle' && (
          <div className="w-full max-w-sm mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
            <p className="font-bold mb-1">🎙️ মাইক্রোফোন অনুমতি প্রয়োজন</p>
            <p>{micPermissionError}</p>
          </div>
        )}

        {/* Audio Wave (Simulated) */}
        {mode === 'listening' && (
          <div className="flex flex-col items-center w-full max-w-sm mb-4 animate-in fade-in duration-300">
            <div className="flex items-center space-x-1 h-8 mb-3">
              <div className="w-1 h-2 bg-red-200 rounded-full animate-pulse"></div>
              <div className="w-1 h-3 bg-red-300 rounded-full animate-bounce"></div>
              <div className="w-1 h-5 bg-red-400 rounded-full animate-pulse"></div>
              <div className="w-1 h-6 bg-red-500 rounded-full animate-bounce"></div>
              <div className="w-1 h-8 bg-red-600 rounded-full animate-pulse"></div>
              <div className="w-1 h-6 bg-red-500 rounded-full animate-bounce"></div>
              <div className="w-1 h-7 bg-red-600 rounded-full animate-pulse"></div>
              <div className="w-1 h-5 bg-red-500 rounded-full animate-bounce"></div>
              <div className="w-1 h-4 bg-red-400 rounded-full animate-pulse"></div>
              <div className="w-1 h-3 bg-red-300 rounded-full animate-bounce"></div>
              <div className="w-1 h-2 bg-red-200 rounded-full animate-pulse"></div>
            </div>

            {/* Live Preview Text */}
            <div className="bg-white/70 px-4 py-3 rounded-2xl border border-emerald-100 shadow-sm w-full min-h-[50px] flex items-center justify-center">
              <p className="text-sm font-medium text-slate-700 italic text-center">
                {liveTranscript || "কথা বলুন..."}
              </p>
            </div>
          </div>
        )}

        {/* Text Input Fallback (Supports multi-line copy/paste for PDF / Word / TXT and AI commands) */}
        {mode === 'idle' && (
          <form onSubmit={handleManualSubmit} className="w-full max-w-sm mb-5 flex items-end gap-2">
            <div className="relative flex-1">
              <textarea
                rows={2}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleManualSubmit();
                  }
                }}
                placeholder="লিখুন বা বড় লেখা পেস্ট করে বলুন: txt, pdf, word এ দাও..."
                className="w-full bg-white px-4 py-2.5 rounded-2xl text-xs text-slate-700 border border-slate-200 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30 pr-11 resize-none leading-relaxed"
              />
              <button
                type="submit"
                disabled={!manualText.trim()}
                className="absolute right-2 bottom-2.5 w-7 h-7 bg-[#0A7756] text-white rounded-full flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40 transition cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}

        {/* Parsed Result Card */}
        {mode === 'parsed' && (
          <div className="w-full max-w-md bg-white rounded-3xl p-4 shadow-sm border border-emerald-50 mb-5 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center font-bold text-emerald-700 text-xs">
                <MessageSquare className="w-4 h-4 mr-1.5" />
                আপনার কথা
              </div>
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={() => isSpeakingReply ? stopReplyAudio() : playBanglaVoiceReply(parsedText)}
                  className="flex items-center text-[10px] font-bold text-[#0A7756] bg-emerald-50 px-3 py-1 rounded-full hover:bg-emerald-100 transition cursor-pointer"
                >
                  <Volume2 className={`w-3 h-3 mr-1 ${isSpeakingReply ? 'animate-pulse' : ''}`} />
                  {isSpeakingReply ? 'থামান' : 'শুনুন'}
                </button>
                <button
                  onClick={() => setMode('idle')}
                  className="flex items-center text-[10px] font-bold text-red-500 bg-red-50 px-3 py-1 rounded-full hover:bg-red-100 transition cursor-pointer"
                >
                  <Trash2 className="w-3 h-3 mr-1" /> মুছে ফেলুন
                </button>
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="flex items-center text-[10px] font-bold text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full hover:bg-emerald-100 transition cursor-pointer"
                >
                  <Edit className="w-3 h-3 mr-1" /> {isEditing ? 'সেভ করুন' : 'সম্পাদনা'}
                </button>
              </div>
            </div>

            {isEditing ? (
              <textarea
                value={parsedText}
                onChange={(e) => setParsedText(e.target.value)}
                className="w-full bg-white p-3 rounded-2xl mb-3 text-slate-700 font-medium text-xs leading-relaxed border border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 resize-none min-h-[80px]"
                autoFocus
              />
            ) : (
              <div className="bg-[#f8fbf9] p-3 rounded-2xl mb-3 text-slate-700 font-medium text-xs leading-relaxed border border-emerald-50 whitespace-pre-wrap">
                {parsedText}
              </div>
            )}

            {parsedData?.intent === 'document_export' && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-bold text-slate-500">ফাইল হিসেবে ডাউনলোড করুন:</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['pdf', 'word', 'txt'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={isExportingFile}
                      onClick={() => handleDownloadDocumentExport([fmt])}
                      className="flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-[#0A7756] text-[#0A7756] hover:text-white font-bold text-xs border border-emerald-200 transition cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{fmt === 'word' ? 'Word' : fmt.toUpperCase()}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={isExportingFile}
                  onClick={() => handleDownloadDocumentExport(['pdf', 'word', 'txt'])}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition cursor-pointer disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>সব ফরম্যাট একসাথে (PDF + Word + TXT)</span>
                </button>
              </div>
            )}

            {parsedData?.intent === 'document_results' && (
              <div className="space-y-2 pt-1">
                {Array.isArray(parsedData.documents) && parsedData.documents.length > 0 ? (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {parsedData.documents.map((doc: any) => {
                      const token = localStorage.getItem('token') || '';
                      const apiBase = import.meta.env.VITE_API_URL || '/api';
                      const viewUrl = `${apiBase}/documents/${doc._id}/view?token=${encodeURIComponent(token)}`;
                      const downloadUrl = `${apiBase}/documents/${doc._id}/download?token=${encodeURIComponent(token)}`;
                      return (
                        <div
                          key={doc._id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-emerald-50/70 border border-emerald-100"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-800 truncate">{doc.title}</p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {doc.category || 'ডকুমেন্ট'} • {doc.createdAt ? new Date(doc.createdAt).toLocaleDateString('bn-BD') : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={viewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-emerald-100 text-[#0A7756] text-[11px] font-bold border border-emerald-200 transition"
                            >
                              <Eye className="w-3 h-3" />
                              <span>দেখুন</span>
                            </a>
                            <a
                              href={downloadUrl}
                              download
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0A7756] hover:bg-emerald-700 text-white text-[11px] font-bold transition"
                            >
                              <Download className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = '/app/documents';
                      onClose();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0A7756] font-bold text-xs border border-emerald-200 transition cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>ডকুমেন্ট ভল্ট খুলুন</span>
                  </button>
                )}
              </div>
            )}

            {parsedData && parsedData.intent !== 'create_note' && parsedData.intent !== 'medicine_inquiry' && parsedData.intent !== 'document_export' && parsedData.intent !== 'document_results' && parsedData.intent !== 'general_reply' && parsedData.intent !== 'expense_query' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center text-slate-600 font-medium text-xs">
                    <Calendar className="w-3.5 h-3.5 mr-2 text-slate-400" />
                    <span className="w-12">তারিখ</span>
                    <span className="text-slate-800">
                      {parsedData.date ? new Date(parsedData.date).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric' }) : new Date().toLocaleDateString('bn-BD')}
                    </span>
                  </div>
                </div>

                {parsedData.intent === 'create_reminder' && (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center text-slate-600 font-medium text-xs">
                      <Clock className="w-3.5 h-3.5 mr-2 text-slate-400" />
                      <span className="w-12">সময়</span>
                      <span className="text-slate-800">{parsedData.time || "০৯:০০"}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Action Button */}
        {mode === 'parsed' && (
          <button
            onClick={handleSetReminder}
            className="w-full max-w-md bg-gradient-to-r from-emerald-600 to-teal-700 text-white font-bold text-sm py-3.5 rounded-full flex items-center justify-center shadow-lg shadow-emerald-500/30 hover:scale-[1.02] active:scale-95 transition-transform animate-in fade-in zoom-in duration-500 cursor-pointer"
          >
            {parsedData?.intent === 'medicine_inquiry' || parsedData?.intent === 'document_export' || parsedData?.intent === 'document_results' || parsedData?.intent === 'general_reply' || parsedData?.intent === 'expense_query' ? (
              <>
                <X className="w-4 h-4 mr-2" />
                ঠিক আছে, বন্ধ করুন
              </>
            ) : parsedData?.intent === 'create_note' ? (
              <>
                <Edit className="w-4 h-4 mr-2" />
                নোট সেভ করুন
              </>
            ) : parsedData?.intent === 'create_special_date' ? (
              <>
                <BellRing className="w-4 h-4 mr-2" />
                উইশ সেট করুন
              </>
            ) : (
              <>
                <BellRing className="w-4 h-4 mr-2" />
                রিমাইন্ডার সেট করুন
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
