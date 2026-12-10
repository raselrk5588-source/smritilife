import { Request, Response } from 'express';
import UserDocument from '../models/UserDocument';
import { detectDocumentCategory, saveFileToDisk, getDocumentBuffer } from '../services/documentService';
import { convertBufferToWordDocx } from '../services/pdfToWordService';
import { convertTextToPdfBuffer, convertAnyTextByFormat, convertFileBufferByFormat, ExportFormat } from '../services/textToPdfService';
import {
  IMAGE_RESIZE_PRESETS,
  ResizeUnit,
  ResizeFitMode,
  OutputImageFormat,
  unitToPixels,
  detectImageResizeIntent,
  resizeImageBuffer,
  buildImagesToPdfBuffer
} from '../services/imageProcessingService';
import path from 'path';
import fs from 'fs';

/**
 * Get all documents for the authenticated user
 */
export const getDocuments = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { category, search } = req.query;

    const query: any = { userId };

    if (category && category !== 'All' && category !== 'সব') {
      query.category = category;
    }

    if (search && String(search).trim()) {
      const s = String(search).trim();
      query.$or = [
        { title: { $regex: s, $options: 'i' } },
        { fileName: { $regex: s, $options: 'i' } },
        { category: { $regex: s, $options: 'i' } },
        { tags: { $regex: s, $options: 'i' } },
        { notes: { $regex: s, $options: 'i' } }
      ];
    }

    const documents = await UserDocument.find(query)
      .select('-fileData')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      documents
    });
  } catch (error: any) {
    console.error('getDocuments error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Upload a document from Web client (Base64 payload)
 */
export const uploadDocument = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { title, category, fileName, mimeType, fileData, notes } = req.body;

    if (!title || !fileData) {
      return res.status(400).json({ success: false, message: 'Title and file data are required' });
    }

    // Convert base64 to buffer
    const base64Data = fileData.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const effectiveMime = mimeType || 'application/octet-stream';
    const effectiveFileName = fileName || `file_${Date.now()}`;

    // Category is user-defined and optional
    const finalCategory = category && String(category).trim() ? String(category).trim() : '';
    const autoCat = detectDocumentCategory(title + ' ' + (fileName || ''));
    const tags = Array.from(new Set([...(autoCat.tags || []), ...(finalCategory ? [finalCategory.toLowerCase()] : [])]));

    // Save to disk
    const diskResult = await saveFileToDisk(buffer, effectiveFileName, effectiveMime);

    const doc = await UserDocument.create({
      userId,
      title: title.trim(),
      fileName: diskResult.fileName,
      fileUrl: diskResult.fileUrl,
      fileSize: diskResult.fileSize,
      mimeType: effectiveMime,
      category: finalCategory,
      tags,
      notes: notes?.trim(),
      fileData: base64Data
    });

    res.status(201).json({
      success: true,
      message: 'ডকুমেন্ট সফলভাবে সংরক্ষণ করা হয়েছে',
      document: doc
    });
  } catch (error: any) {
    console.error('uploadDocument error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Get single document details
 */
export const getDocumentById = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const doc = await UserDocument.findOne({ _id: req.params.id, userId });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    res.json({ success: true, document: doc });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const getDiskPath = (fileUrl: string): string | null => {
  if (!fileUrl) return null;
  const base = path.basename(fileUrl);
  const candidates = [
    path.join(__dirname, '../../uploads/documents', base),
    path.join(__dirname, '../uploads/documents', base),
    path.join(process.cwd(), 'uploads/documents', base),
    path.join(process.cwd(), 'server/uploads/documents', base)
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
};

/**
 * View / Stream document inline (for image preview or PDF view)
 */
export const viewDocument = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const doc = await UserDocument.findOne({ _id: req.params.id, userId });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    const diskPath = getDiskPath(doc.fileUrl);
    if (diskPath) {
      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName)}"`);
      return fs.createReadStream(diskPath).pipe(res);
    }

    if (doc.fileData) {
      const buffer = Buffer.from(doc.fileData, 'base64');
      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName)}"`);
      return res.send(buffer);
    }

    res.status(404).json({ success: false, message: 'File not found on storage' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Download document file
 */
export const downloadDocument = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const doc = await UserDocument.findOne({ _id: req.params.id, userId });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    const diskPath = getDiskPath(doc.fileUrl);
    if (diskPath) {
      return res.download(diskPath, doc.fileName);
    }

    // Fallback: decode base64 if disk file was moved/deleted
    if (doc.fileData) {
      const buffer = Buffer.from(doc.fileData, 'base64');
      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.fileName)}"`);
      return res.send(buffer);
    }

    res.status(404).json({ success: false, message: 'File not found on storage' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Delete a document
 */
export const deleteDocument = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const doc = await UserDocument.findOneAndDelete({ _id: req.params.id, userId });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    // Clean up disk file
    try {
      const diskPath = path.join(__dirname, '../../uploads/documents', path.basename(doc.fileUrl));
      if (fs.existsSync(diskPath)) {
        await fs.promises.unlink(diskPath);
      }
    } catch (e) {
      console.warn('Failed to delete file from disk:', e);
    }

    res.json({ success: true, message: 'ফাইলটি মুছে ফেলা হয়েছে' });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update document details (title, category, notes, tags)
 */
export const updateDocument = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { title, category, notes, tags } = req.body;

    const doc = await UserDocument.findOne({ _id: req.params.id, userId });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }

    if (title && title.trim()) doc.title = title.trim();
    if (category) doc.category = category;
    if (notes !== undefined) doc.notes = notes;
    if (tags && Array.isArray(tags)) doc.tags = tags;

    await doc.save();

    res.json({
      success: true,
      message: 'ডকুমেন্ট তথ্য সফলভাবে আপডেট করা হয়েছে',
      document: doc
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * GET /api/documents/:id/convert-word - Convert an existing vault PDF/Image into Word (.docx)
 */
export const convertSavedDocumentToWord = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const doc = await UserDocument.findOne({ _id: req.params.id, userId });

    if (!doc) {
      return res.status(404).json({ success: false, message: 'ডকুমেন্ট খুঁজে পাওয়া যায়নি' });
    }

    const mime = (doc.mimeType || '').toLowerCase();
    if (!mime.includes('pdf') && !mime.startsWith('image/')) {
      return res.status(400).json({
        success: false,
        message: 'শুধুমাত্র PDF বা ছবির ফাইল Word (.docx)-এ রূপান্তর করা যায়'
      });
    }

    const fileBuffer = await getDocumentBuffer(doc);
    if (!fileBuffer) {
      return res.status(404).json({ success: false, message: 'মূল ফাইল স্টোরেজে পাওয়া যায়নি' });
    }

    const result = await convertBufferToWordDocx(
      fileBuffer,
      doc.mimeType || 'application/pdf',
      doc.fileName || `${doc.title}.pdf`,
      doc.title
    );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] convertSavedDocumentToWord error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Word ফাইলে রূপান্তর করা সম্ভব হয়নি'
    });
  }
};

/**
 * POST /api/documents/convert-word - Direct PDF/Image base64 upload -> Word (.docx)
 */
export const convertUploadedFileToWord = async (req: Request, res: Response) => {
  try {
    const { fileName, mimeType, fileData, title } = req.body;
    if (!fileData) {
      return res.status(400).json({ success: false, message: 'ফাইল ডেটা প্রয়োজন' });
    }

    const base64Data = String(fileData).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const effectiveMime = mimeType || 'application/pdf';
    const effectiveName = fileName || 'document.pdf';

    if (!effectiveMime.toLowerCase().includes('pdf') && !effectiveMime.toLowerCase().startsWith('image/')) {
      return res.status(400).json({
        success: false,
        message: 'অনুগ্রহ করে একটি PDF অথবা ছবির ফাইল দিন'
      });
    }

    const result = await convertBufferToWordDocx(
      buffer,
      effectiveMime,
      effectiveName,
      title
    );

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] convertUploadedFileToWord error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Word ফাইলে রূপান্তর ব্যর্থ হয়েছে'
    });
  }
};

/**
 * POST /api/documents/text-to-pdf - Convert text/markdown/AI prompt directly to PDF download
 */
export const convertTextToPdfEndpoint = async (req: Request, res: Response) => {
  try {
    const { text, title, aiCompose } = req.body;
    if (!text || !String(text).trim()) {
      return res.status(400).json({ success: false, message: 'অনুগ্রহ করে টেক্সট বা লেখা দিন' });
    }

    const result = await convertTextToPdfBuffer({
      rawInput: String(text),
      explicitTitle: title ? String(title).trim() : undefined,
      alreadyCleanBody: !aiCompose
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] convertTextToPdfEndpoint error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'PDF তৈরি করা সম্ভব হয়নি'
    });
  }
};

/**
 * POST /api/documents/text-export - Convert pasted/written text or AI prompt to PDF, Word (.docx), or TXT (.txt)
 */
export const exportTextToFileEndpoint = async (req: Request, res: Response) => {
  try {
    const { text, title, format = 'pdf', aiCompose } = req.body;
    if (!text || !String(text).trim()) {
      return res.status(400).json({ success: false, message: 'অনুগ্রহ করে টেক্সট বা লেখা দিন' });
    }

    const safeFormat: ExportFormat =
      format === 'word' || format === 'docx' ? 'word' : format === 'txt' ? 'txt' : 'pdf';

    const result = await convertAnyTextByFormat(safeFormat, {
      rawInput: String(text),
      explicitTitle: title ? String(title).trim() : undefined,
      alreadyCleanBody: !aiCompose
    });

    res.setHeader('Content-Type', result.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] exportTextToFileEndpoint error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'ফাইল তৈরি করা সম্ভব হয়নি'
    });
  }
};

/**
 * GET /api/documents/:id/convert?format=pdf|word|txt - Convert an existing vault document to PDF, Word, or TXT
 */
export const convertSavedDocumentEndpoint = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const rawFormat = String(req.query.format || 'word').toLowerCase();
    const safeFormat: ExportFormat =
      rawFormat === 'txt' ? 'txt' : rawFormat === 'pdf' ? 'pdf' : 'word';

    const doc = await UserDocument.findOne({ _id: req.params.id, userId });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'ডকুমেন্ট খুঁজে পাওয়া যায়নি' });
    }

    const fileBuffer = await getDocumentBuffer(doc);
    if (!fileBuffer) {
      return res.status(404).json({ success: false, message: 'মূল ফাইল স্টোরেজে পাওয়া যায়নি' });
    }

    const result = await convertFileBufferByFormat(
      safeFormat,
      fileBuffer,
      doc.mimeType || 'application/pdf',
      doc.fileName || `${doc.title}.pdf`,
      doc.title
    );

    res.setHeader('Content-Type', result.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] convertSavedDocumentEndpoint error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'ফাইল রূপান্তর করা সম্ভব হয়নি'
    });
  }
};

/**
 * POST /api/documents/image-resize - Resize an uploaded image by preset, custom dimensions, or natural command
 */
export const resizeImageEndpoint = async (req: Request, res: Response) => {
  try {
    const {
      fileData,
      fileName,
      presetId,
      width,
      height,
      unit = 'px',
      maxKb,
      fit,
      format,
      command
    } = req.body;

    if (!fileData || typeof fileData !== 'string') {
      return res.status(400).json({ success: false, message: 'অনুগ্রহ করে একটি ছবি আপলোড করুন' });
    }

    const base64Data = fileData.replace(/^data:[^;]+;base64,/, '');
    const inputBuffer = Buffer.from(base64Data, 'base64');

    let widthPx = 0;
    let heightPx = 0;
    let dpi = 300;
    let resolvedMaxKb = maxKb ? Number(maxKb) : undefined;
    let resolvedFit: ResizeFitMode = (fit === 'contain' || fit === 'fill' ? fit : 'cover') as ResizeFitMode;
    let resolvedFormat: OutputImageFormat = (format === 'png' || format === 'webp' ? format : 'jpeg') as OutputImageFormat;
    let label = '';

    if (command && String(command).trim()) {
      const parsed = detectImageResizeIntent(String(command).trim());
      if (!parsed) {
        return res.status(400).json({
          success: false,
          message: 'সাইজ বুঝতে পারিনি। যেমন লিখুন: pp size, 300x300 px, 35x45 mm, 2x2 inch'
        });
      }
      widthPx = parsed.widthPx;
      heightPx = parsed.heightPx;
      dpi = parsed.dpi;
      resolvedMaxKb = resolvedMaxKb ?? parsed.maxKb;
      resolvedFit = fit ? resolvedFit : parsed.fit;
      resolvedFormat = format ? resolvedFormat : parsed.format;
      label = parsed.label;
    } else if (presetId && IMAGE_RESIZE_PRESETS[String(presetId)]) {
      const preset = IMAGE_RESIZE_PRESETS[String(presetId)];
      widthPx = preset.widthPx;
      heightPx = preset.heightPx;
      dpi = preset.dpi;
      resolvedMaxKb = resolvedMaxKb ?? preset.defaultMaxKb;
      resolvedFit = fit ? resolvedFit : preset.defaultFit;
      label = preset.labelBn;
    } else if (Number(width) > 0 && Number(height) > 0) {
      const safeUnit: ResizeUnit =
        unit === 'mm' || unit === 'cm' || unit === 'inch' ? unit : 'px';
      widthPx = unitToPixels(Number(width), safeUnit, dpi);
      heightPx = unitToPixels(Number(height), safeUnit, dpi);
      label =
        safeUnit === 'px'
          ? `${widthPx}×${heightPx} px`
          : `${width}×${height} ${safeUnit} (${widthPx}×${heightPx} px)`;
    } else if (resolvedMaxKb && resolvedMaxKb > 0) {
      label = `কম্প্রেসড (≤ ${resolvedMaxKb} KB)`;
    } else {
      return res.status(400).json({
        success: false,
        message: 'অনুগ্রহ করে প্রিসেট বা কাস্টম সাইজ (Width × Height) দিন'
      });
    }

    const result = await resizeImageBuffer(inputBuffer, {
      widthPx,
      heightPx,
      dpi,
      maxKb: resolvedMaxKb,
      fit: resolvedFit,
      format: resolvedFormat,
      label,
      baseFilename: fileName || 'Smriti_Resized',
      presetId: presetId ? String(presetId) : undefined
    });

    res.setHeader('Content-Type', result.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(result.filename)}"`
    );
    res.setHeader('Access-Control-Expose-Headers', 'X-Image-Width, X-Image-Height, X-Image-Size-Bytes, Content-Disposition');
    res.setHeader('X-Image-Width', String(result.width));
    res.setHeader('X-Image-Height', String(result.height));
    res.setHeader('X-Image-Size-Bytes', String(result.sizeBytes));
    return res.send(result.buffer);
  } catch (error: any) {
    console.error('[DocumentController] resizeImageEndpoint error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'ছবি রিসাইজ করা সম্ভব হয়নি'
    });
  }
};

/**
 * POST /api/documents/images-to-pdf - Combine 2+ images (e.g. NID Front & Back) cleanly onto A4 PDF page(s)
 */
export const imagesToPdfEndpoint = async (req: Request, res: Response) => {
  try {
    const { images, layout = 'nid', title } = req.body;

    if (!Array.isArray(images) || images.length === 0) {
      return res.status(400).json({ success: false, message: 'অনুগ্রহ করে অন্তত ১টি (বা ২টি) ছবি আপলোড করুন' });
    }

    const parsedImages = images.slice(0, 12).map((img: any, idx: number) => {
      const rawData = typeof img === 'string' ? img : img?.fileData;
      if (!rawData || typeof rawData !== 'string') {
        throw new Error(`ছবি #${idx + 1} এর ডেটা সঠিক নয়`);
      }
      const base64Data = rawData.replace(/^data:[^;]+;base64,/, '');
      return {
        buffer: Buffer.from(base64Data, 'base64'),
        mimeType: img?.mimeType || 'image/jpeg',
        filename: img?.fileName || `image_${idx + 1}.jpg`
      };
    });

    const safeLayout: 'nid' | 'two-per-page' | 'one-per-page' =
      layout === 'one-per-page' ? 'one-per-page' : layout === 'two-per-page' ? 'two-per-page' : 'nid';

    const pdfResult = await buildImagesToPdfBuffer(parsedImages, {
      layout: safeLayout,
      title: title ? String(title).trim() : undefined
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(pdfResult.filename)}"`
    );
    return res.send(pdfResult.buffer);
  } catch (error: any) {
    console.error('[DocumentController] imagesToPdfEndpoint error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'ছবি থেকে PDF তৈরি করা সম্ভব হয়নি'
    });
  }
};

