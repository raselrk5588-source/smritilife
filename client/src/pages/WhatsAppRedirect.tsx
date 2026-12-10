import { useEffect } from 'react';
import { MessageCircle } from 'lucide-react';
import { getWhatsAppBotUrl } from '../config/whatsapp';

export default function WhatsAppRedirect() {
  const params = new URLSearchParams(window.location.search);
  const customText = params.get('text');
  const targetUrl = getWhatsAppBotUrl(customText === '' ? undefined : customText || 'হ্যালো স্মৃতি');

  useEffect(() => {
    window.location.replace(targetUrl);
  }, [targetUrl]);

  return (
    <div className="min-h-screen bg-[#f6f8f9] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center shadow-lg border border-slate-100 space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#0A7756] flex items-center justify-center mx-auto">
          <MessageCircle className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900">স্মৃতি লাইফ হোয়াটসঅ্যাপে নিয়ে যাওয়া হচ্ছে...</h1>
          <p className="text-sm text-slate-500">
            স্বয়ংক্রিয়ভাবে WhatsApp ওপেন না হলে নিচের বাটনে ট্যাপ করুন।
          </p>
        </div>
        <a
          href={targetUrl}
          className="inline-flex items-center justify-center gap-2 w-full py-3.5 px-6 rounded-xl bg-[#0A7756] hover:bg-[#085c43] text-white font-bold shadow-md transition"
        >
          <MessageCircle className="w-5 h-5" />
          এখনই WhatsApp ওপেন করুন
        </a>
      </div>
    </div>
  );
}
