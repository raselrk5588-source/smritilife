import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PhoneCall, MessageCircle, ShieldAlert, Copy, Check } from 'lucide-react';

function normalizePhoneForDialer(raw?: string): { display: string; tel: string; wa: string } {
  let cleaned = raw || '';
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch {
    // ignore malformed URI sequence
  }
  // Strip accidental Meta template placeholder prefix ({{1}} / %7B%7B1%7D%7D)
  cleaned = cleaned.replace(/\{\{\s*\d+\s*\}\}/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits) {
    return { display: '', tel: '', wa: '' };
  }
  let fullDigits = digits;
  if (digits.startsWith('01') && digits.length === 11) {
    fullDigits = `88${digits}`;
  } else if (digits.startsWith('1') && digits.length === 10) {
    fullDigits = `880${digits}`;
  }
  const tel = `+${fullDigits}`;
  return {
    display: tel,
    tel,
    wa: fullDigits
  };
}

export default function SosCallPage() {
  const { phone } = useParams<{ phone: string }>();
  const [copied, setCopied] = useState(false);

  const normalized = normalizePhoneForDialer(phone);

  useEffect(() => {
    if (normalized.tel) {
      const timer = setTimeout(() => {
        window.location.href = `tel:${normalized.tel}`;
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [normalized.tel]);

  const handleCopy = async () => {
    if (!normalized.display) return;
    try {
      await navigator.clipboard.writeText(normalized.display);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-red-50 via-white to-emerald-50 flex items-center justify-center p-4 font-sans">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-xl border border-red-100 p-6 text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center animate-pulse">
          <ShieldAlert className="w-9 h-9" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-extrabold text-slate-900">জরুরি SOS কল</h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            আপনার পরিচিতজন জরুরি সাহায্যের অনুরোধ পাঠিয়েছেন। নিচের বাটনে ট্যাপ করে এখনই সরাসরি কল করুন।
          </p>
        </div>

        {normalized.tel ? (
          <>
            <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3">
              <span className="text-base font-bold text-slate-800 tracking-wide">
                {normalized.display}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
              </button>
            </div>

            <div className="space-y-3">
              <a
                href={`tel:${normalized.tel}`}
                className="w-full py-3.5 px-5 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-500/30 transition"
              >
                <PhoneCall className="w-5 h-5" />
                <span>এখনই ফোন কল করুন</span>
              </a>

              <a
                href={`https://wa.me/${normalized.wa}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20 transition"
              >
                <MessageCircle className="w-5 h-5" />
                <span>WhatsApp-এ কল / মেসেজ দিন</span>
              </a>
            </div>
          </>
        ) : (
          <p className="text-sm font-semibold text-red-600">সঠিক ফোন নম্বর পাওয়া যায়নি।</p>
        )}

        <p className="text-[11px] text-slate-400 pt-2">Smriti Life Emergency SOS</p>
      </div>
    </div>
  );
}
