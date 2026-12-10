import { useState } from 'react';
import {
  X,
  Image as ImageIcon,
  FileText,
  Upload,
  Download,
  Loader2,
  ArrowUpDown,
  Sparkles,
  CheckCircle2
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchWithAuth } from '../utils/api';

interface ImageToolsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'resize' | 'nid-pdf';
}

const RESIZE_PRESETS = [
  { id: 'pp_bd', label: 'পাসপোর্ট (BD)', sub: '40×50 mm • 300 DPI' },
  { id: 'pp_intl', label: 'আন্তর্জাতিক PP', sub: '35×45 mm • 300 DPI' },
  { id: 'pp_us', label: 'US পাসপোর্ট/ভিসা', sub: '2×2 inch • 600×600' },
  { id: 'stamp', label: 'স্ট্যাম্প সাইজ', sub: '20×25 mm • 300 DPI' },
  { id: 'job_photo', label: 'চাকরি / Teletalk', sub: '300×300 px • ≤100KB' },
  { id: 'signature', label: 'স্বাক্ষর / Sign', sub: '300×80 px • ≤60KB' },
  { id: 'photo_3r', label: '3R প্রিন্ট', sub: '3.5×5 inch' },
  { id: 'photo_4r', label: '4R প্রিন্ট', sub: '4×6 inch' },
  { id: 'custom', label: 'কাস্টম সাইজ', sub: 'নিজের মতো px/mm/inch' }
] as const;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    reader.readAsDataURL(file);
  });
}

export default function ImageToolsModal({
  isOpen,
  onClose,
  initialTab = 'resize'
}: ImageToolsModalProps) {
  const [activeTab, setActiveTab] = useState<'resize' | 'nid-pdf'>(initialTab);

  // --- Image Resize State ---
  const [resizeFile, setResizeFile] = useState<File | null>(null);
  const [resizePreview, setResizePreview] = useState<string>('');
  const [selectedPreset, setSelectedPreset] = useState<string>('pp_bd');
  const [customWidth, setCustomWidth] = useState<string>('300');
  const [customHeight, setCustomHeight] = useState<string>('300');
  const [customUnit, setCustomUnit] = useState<'px' | 'mm' | 'cm' | 'inch'>('px');
  const [maxKb, setMaxKb] = useState<string>('');
  const [fitMode, setFitMode] = useState<'cover' | 'contain' | 'fill'>('cover');
  const [outputFormat, setOutputFormat] = useState<'jpeg' | 'png' | 'webp'>('jpeg');
  const [isResizing, setIsResizing] = useState(false);
  const [resizedResult, setResizedResult] = useState<{
    url: string;
    filename: string;
    width: string;
    height: string;
    kb: string;
  } | null>(null);

  // --- NID / 2-Image to 1-Page PDF State ---
  const [frontImage, setFrontImage] = useState<{ file: File; dataUrl: string } | null>(null);
  const [backImage, setBackImage] = useState<{ file: File; dataUrl: string } | null>(null);
  const [pdfTitle, setPdfTitle] = useState<string>('NID_Card_1Page');
  const [pdfLayout, setPdfLayout] = useState<'nid' | 'two-per-page' | 'one-per-page'>('nid');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  if (!isOpen) return null;

  const handleSelectResizeImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setResizeFile(file);
      setResizePreview(dataUrl);
      if (resizedResult?.url) {
        URL.revokeObjectURL(resizedResult.url);
      }
      setResizedResult(null);
    } catch {
      toast.error('ছবিটি লোড করা যায়নি');
    }
  };

  const handleRunResize = async () => {
    if (!resizePreview || !resizeFile) {
      toast.error('অনুগ্রহ করে প্রথমে একটি ছবি আপলোড করুন');
      return;
    }

    try {
      setIsResizing(true);
      toast.loading('ছবি রিসাইজ করা হচ্ছে...', { id: 'imgResize' });

      const payload: any = {
        fileData: resizePreview,
        fileName: resizeFile.name,
        fit: fitMode,
        format: outputFormat
      };

      if (selectedPreset === 'custom') {
        payload.width = Number(customWidth);
        payload.height = Number(customHeight);
        payload.unit = customUnit;
      } else {
        payload.presetId = selectedPreset;
      }

      if (maxKb.trim() && Number(maxKb) > 0) {
        payload.maxKb = Number(maxKb);
      }

      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/documents/image-resize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'ছবি রিসাইজ করা যায়নি');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const widthHeader = res.headers.get('X-Image-Width') || '';
      const heightHeader = res.headers.get('X-Image-Height') || '';
      const sizeHeader = res.headers.get('X-Image-Size-Bytes');
      const kbStr = sizeHeader
        ? (Number(sizeHeader) / 1024).toFixed(1)
        : (blob.size / 1024).toFixed(1);

      const ext = outputFormat === 'jpeg' ? 'jpg' : outputFormat;
      const base = resizeFile.name.replace(/\.[^.]+$/, '');
      const filename = `${base}_${widthHeader || 'resized'}x${heightHeader || 'img'}.${ext}`;

      if (resizedResult?.url) {
        URL.revokeObjectURL(resizedResult.url);
      }
      setResizedResult({
        url,
        filename,
        width: widthHeader,
        height: heightHeader,
        kb: kbStr
      });

      toast.success('ছবি সফলভাবে রিসাইজ হয়েছে!', { id: 'imgResize' });
    } catch (err: any) {
      toast.error(err?.message || 'ছবি রিসাইজ করতে সমস্যা হয়েছে', { id: 'imgResize' });
    } finally {
      setIsResizing(false);
    }
  };

  const handleDownloadResized = () => {
    if (!resizedResult) return;
    const a = document.createElement('a');
    a.href = resizedResult.url;
    a.download = resizedResult.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSelectNidImage = async (
    slot: 'front' | 'back',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (slot === 'front') setFrontImage({ file, dataUrl });
      else setBackImage({ file, dataUrl });
    } catch {
      toast.error('ছবিটি লোড করা যায়নি');
    }
  };

  const handleSwapImages = () => {
    const prevFront = frontImage;
    setFrontImage(backImage);
    setBackImage(prevFront);
  };

  const handleGenerateNidPdf = async () => {
    const selectedImages = [frontImage, backImage].filter(Boolean) as Array<{
      file: File;
      dataUrl: string;
    }>;
    if (selectedImages.length === 0) {
      toast.error('অনুগ্রহ করে অন্তত ১টি (বা ২টি) ছবি আপলোড করুন');
      return;
    }

    try {
      setIsGeneratingPdf(true);
      toast.loading('এক পেজে A4 PDF তৈরি হচ্ছে...', { id: 'nidPdf' });

      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL}/documents/images-to-pdf`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: selectedImages.map(item => ({
            fileData: item.dataUrl,
            fileName: item.file.name,
            mimeType: item.file.type || 'image/jpeg'
          })),
          layout: pdfLayout,
          title: pdfTitle.trim() || 'NID_Card_1Page'
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || 'PDF তৈরি করা যায়নি');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (pdfTitle.trim() || 'NID_Card_1Page').replace(/[\\/:*?"<>|]/g, '_');
      a.download = `${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.success('A4 PDF সফলভাবে ডাউনলোড হয়েছে!', { id: 'nidPdf' });
    } catch (err: any) {
      toast.error(err?.message || 'PDF তৈরি করতে সমস্যা হয়েছে', { id: 'nidPdf' });
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0A7756] to-teal-700 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">স্মার্ট ইমেজ ও NID PDF টুলস</h3>
              <p className="text-[11px] text-emerald-100">
                পাসপোর্ট/কাস্টম সাইজ রিসাইজ এবং ২ ছবি → ১ পেজ A4 PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-2 p-3 bg-slate-50 border-b border-slate-100 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('resize')}
            className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'resize'
                ? 'bg-[#0A7756] text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-emerald-50'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>ইমেজ রিসাইজ (PP / কাস্টম)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('nid-pdf')}
            className={`py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeTab === 'nid-pdf'
                ? 'bg-[#0A7756] text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-emerald-50'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>NID / ২ ছবি → ১ পেজ PDF</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'resize' ? (
            <>
              {/* Image Upload Dropzone */}
              <label className="block border-2 border-dashed border-emerald-200 hover:border-[#0A7756] bg-emerald-50/40 rounded-2xl p-4 text-center cursor-pointer transition">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSelectResizeImage}
                  className="hidden"
                />
                {resizePreview ? (
                  <div className="flex items-center gap-4 text-left">
                    <img
                      src={resizePreview}
                      alt="Preview"
                      className="w-20 h-20 rounded-xl object-cover border border-emerald-200 bg-white shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-800 truncate">{resizeFile?.name}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        অরিজিনাল সাইজ: {resizeFile ? (resizeFile.size / 1024).toFixed(1) : '0'} KB
                      </p>
                      <span className="inline-block mt-1.5 text-[11px] font-bold text-[#0A7756] underline">
                        অন্য ছবি পরিবর্তন করুন
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="py-3 flex flex-col items-center gap-1.5">
                    <Upload className="w-7 h-7 text-[#0A7756]" />
                    <p className="text-xs font-bold text-slate-700">রিসাইজ করার জন্য ছবি সিলেক্ট করুন</p>
                    <p className="text-[11px] text-slate-400">JPG, PNG, WebP সাপোর্টেড</p>
                  </div>
                )}
              </label>

              {/* Presets Grid */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">সাইজ প্রিসেট বেছে নিন:</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {RESIZE_PRESETS.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPreset(p.id)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        selectedPreset === p.id
                          ? 'bg-emerald-50 border-[#0A7756] ring-1 ring-[#0A7756]'
                          : 'bg-white border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-800 leading-tight">{p.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{p.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Size Inputs */}
              {selectedPreset === 'custom' && (
                <div className="grid grid-cols-3 gap-2.5 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">প্রস্থ (Width)</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={customWidth}
                      onChange={e => setCustomWidth(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">উচ্চতা (Height)</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={customHeight}
                      onChange={e => setCustomHeight(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">একক (Unit)</label>
                    <select
                      value={customUnit}
                      onChange={e => setCustomUnit(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                    >
                      <option value="px">px (Pixel)</option>
                      <option value="mm">mm (মিলিমিটার)</option>
                      <option value="cm">cm (সেমি)</option>
                      <option value="inch">inch (ইঞ্চি)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Extra Options */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">সর্বোচ্চ KB (ঐচ্ছিক)</label>
                  <input
                    type="number"
                    min="10"
                    placeholder="যেমন: 100"
                    value={maxKb}
                    onChange={e => setMaxKb(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ক্রপ মোড</label>
                  <select
                    value={fitMode}
                    onChange={e => setFitMode(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    <option value="cover">Smart Crop (সেরা)</option>
                    <option value="contain">কাটবে না (সাদা বর্ডার)</option>
                    <option value="fill">Exact Stretch</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">ফরম্যাট</label>
                  <select
                    value={outputFormat}
                    onChange={e => setOutputFormat(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    <option value="jpeg">JPG (প্রিন্ট/ফর্ম)</option>
                    <option value="png">PNG</option>
                    <option value="webp">WebP</option>
                  </select>
                </div>
              </div>

              {/* Action Button */}
              <button
                type="button"
                onClick={handleRunResize}
                disabled={isResizing || !resizePreview}
                className="w-full py-3 rounded-2xl bg-[#0A7756] hover:bg-[#086146] text-white font-bold text-sm shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isResizing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{isResizing ? 'রিসাইজ হচ্ছে...' : 'ছবি রিসাইজ করুন'}</span>
              </button>

              {/* Result Card */}
              {resizedResult && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center gap-3.5 animate-in fade-in">
                  <img
                    src={resizedResult.url}
                    alt="Resized Result"
                    className="w-20 h-20 rounded-xl object-contain bg-white border border-emerald-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1 text-xs font-bold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4 text-[#0A7756]" />
                      <span>রিসাইজ সম্পন্ন!</span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1">
                      সাইজ: <strong>{resizedResult.width}×{resizedResult.height} px</strong> • ফাইল:{' '}
                      <strong>{resizedResult.kb} KB</strong>
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadResized}
                      className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0A7756] hover:bg-[#086146] text-white text-xs font-bold transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ডাউনলোড করুন</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="bg-emerald-50/70 border border-emerald-100 rounded-2xl p-3 text-xs text-emerald-900 leading-relaxed">
                🪪 <strong>NID কার্ড বা যেকোনো ২ পাশের ছবি</strong> আপলোড করুন — স্মৃতি সুন্দরভাবে রিসাইজ করে{' '}
                <strong>১টি A4 পেজের মধ্যে উপর-নিচ</strong> বসিয়ে প্রিন্ট-রেডি PDF বানিয়ে দেবে!
              </div>

              {/* Front & Back Image Upload Slots */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 relative">
                {/* Top / Front Slot */}
                <label className="block border-2 border-dashed border-emerald-200 hover:border-[#0A7756] bg-slate-50 rounded-2xl p-3 text-center cursor-pointer transition">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={e => handleSelectNidImage('front', e)}
                    className="hidden"
                  />
                  <div className="text-[11px] font-bold text-[#0A7756] mb-2">১. উপরের ছবি (সামনের অংশ)</div>
                  {frontImage ? (
                    <img
                      src={frontImage.dataUrl}
                      alt="Front"
                      className="w-full h-36 object-contain rounded-xl bg-white border border-slate-200"
                    />
                  ) : (
                    <div className="h-36 flex flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Upload className="w-6 h-6 text-[#0A7756]" />
                      <span className="text-xs font-medium text-slate-600">সামনের ছবি দিন</span>
                    </div>
                  )}
                </label>

                {/* Bottom / Back Slot */}
                <label className="block border-2 border-dashed border-emerald-200 hover:border-[#0A7756] bg-slate-50 rounded-2xl p-3 text-center cursor-pointer transition">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={e => handleSelectNidImage('back', e)}
                    className="hidden"
                  />
                  <div className="text-[11px] font-bold text-[#0A7756] mb-2">২. নিচের ছবি (পেছনের অংশ)</div>
                  {backImage ? (
                    <img
                      src={backImage.dataUrl}
                      alt="Back"
                      className="w-full h-36 object-contain rounded-xl bg-white border border-slate-200"
                    />
                  ) : (
                    <div className="h-36 flex flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Upload className="w-6 h-6 text-[#0A7756]" />
                      <span className="text-xs font-medium text-slate-600">পেছনের ছবি দিন</span>
                    </div>
                  )}
                </label>
              </div>

              {(frontImage || backImage) && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={handleSwapImages}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition cursor-pointer"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5" />
                    <span>উপর-নিচ অদলবদল করুন</span>
                  </button>
                </div>
              )}

              {/* Title & Layout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">PDF ফাইলের নাম</label>
                  <input
                    type="text"
                    value={pdfTitle}
                    onChange={e => setPdfTitle(e.target.value)}
                    placeholder="NID_Card_1Page"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">পেজ লেআউট</label>
                  <select
                    value={pdfLayout}
                    onChange={e => setPdfLayout(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0A7756]/30"
                  >
                    <option value="nid">NID / কার্ড স্টাইল (১ পেজে উপর-নিচ)</option>
                    <option value="two-per-page">বড় সাইজ (১ পেজে ২ ছবি উপর-নিচ)</option>
                    <option value="one-per-page">প্রতি পেজে ১ ছবি</option>
                  </select>
                </div>
              </div>

              {/* Generate PDF Button */}
              <button
                type="button"
                onClick={handleGenerateNidPdf}
                disabled={isGeneratingPdf || (!frontImage && !backImage)}
                className="w-full py-3 rounded-2xl bg-[#0A7756] hover:bg-[#086146] text-white font-bold text-sm shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isGeneratingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{isGeneratingPdf ? 'PDF তৈরি হচ্ছে...' : '১ পেজ A4 PDF তৈরি ও ডাউনলোড করুন'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
