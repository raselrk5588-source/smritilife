import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFile } from 'child_process';
import { promisify } from 'util';
import PDFDocument from 'pdfkit';
import { GoogleGenerativeAI } from '@google/generative-ai';
import SystemSettings from '../models/SystemSettings';
import { buildDocxFromBlocks, extractPlainTextViaOcr, convertBufferToWordDocx, WordBlock } from './pdfToWordService';

const execFileAsync = promisify(execFile);

export interface PdfBlock {
  type: 'heading1' | 'heading2' | 'paragraph' | 'bullet' | 'numbered' | 'table';
  text?: string;
  headers?: string[];
  rows?: string[][];
}

export interface TextToPdfResult {
  buffer: Buffer;
  filename: string;
  title: string;
  engine: 'browser' | 'pdfkit';
}

const NOTO_BENGALI_FONT_PATH = path.resolve(__dirname, '../../assets/fonts/NotoSansBengali.ttf');

let cachedBrowserPath: string | null | undefined = undefined;

function findHeadlessBrowserExecutable(): string | null {
  if (cachedBrowserPath !== undefined) return cachedBrowserPath;

  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean) as string[];

  for (const exe of candidates) {
    try {
      if (fs.existsSync(exe)) {
        cachedBrowserPath = exe;
        return exe;
      }
    } catch {}
  }

  cachedBrowserPath = null;
  return null;
}

export type ExportFormat = 'pdf' | 'word' | 'txt';

export interface DocumentExportIntent {
  targets: ExportFormat[];
  title?: string;
  bodyText: string;
  isComposeRequest: boolean;
}

export interface GeneratedExportFile {
  format: ExportFormat;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  title: string;
}

function detectFormatTargets(text: string): ExportFormat[] {
  const clean = (text || '').trim();
  if (!clean) return [];

  // Remove "source" cues like "text to ...", "txt থেকে ..." before detecting TXT as an output target
  const withoutSourceCue = clean
    .replace(/(?:copied|pasted|raw|plain)?\s*(?:text|txt|টেক্সট|লেখা(?:টা|টি)?)\s*(?:to|2|into|থেকে|হতে|টু)\b/gi, ' ')
    .trim();

  const found: Array<{ fmt: ExportFormat; idx: number }> = [];

  const pdfMatch = /(?:\bpdf\b|পিডিএফ)/i.exec(clean);
  if (pdfMatch) found.push({ fmt: 'pdf', idx: pdfMatch.index });

  const wordMatch = /(?:\bms\s*word\b|\bword\b|\bdocx?\b|ওয়ার্ড|ওয়ার্ড)/i.exec(clean);
  if (wordMatch) found.push({ fmt: 'word', idx: wordMatch.index });

  const txtMatch = /(?:\btxt\b|\btext\s*file\b|\btext\b(?=\s*(?:ফাইল|এ|তে|ফরম্যাট|a|e|te|format|করে|বানিয়ে|বানাও|দাও|দিন|দেন|করো|daw|dao|da[ow]|di[on]|koro|lagbe|chai))|টেক্সট\s*(?:ফাইল|এ|তে|ফরম্যাট|করে|বানাও)|টিএক্সটি|নোটপ্যাড|\bnotepad\b)/i.exec(
    withoutSourceCue
  );
  if (txtMatch) found.push({ fmt: 'txt', idx: txtMatch.index });

  found.sort((a, b) => a.idx - b.idx);
  return found.map(f => f.fmt);
}

function isCommandOnlyLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 130) return false;
  if (/^(?:title|শিরোনাম|বিষয়|বিষয়|subject|heading|নাম)\s*[:：\-]/i.test(trimmed)) return false;

  const targets = detectFormatTargets(trimmed);
  if (targets.length === 0) return false;

  // Strip format words and command/connector filler words; if almost nothing substantive remains, it's a command wrapper line
  const remainder = trimmed
    .replace(/(?:\bms\s*word\b|\bword\b|\bdocx?\b|\bpdf\b|\btxt\b|\btext\s*file\b|\btext\b|পিডিএফ|ওয়ার্ড|ওয়ার্ড|টেক্সট\s*ফাইল|টেক্সট|টিএক্সটি|নোটপ্যাড)/gi, ' ')
    .replace(/(?:to|into|in|as|from|and|or|all|format|formats|file|files|convert|make|create|generate|export|give|send|plz|please|bro|vai|vaiya|apu|sir|boss|this|above|below|থেকে|টু|এ|তে|হিসেবে|ফরম্যাট|ফরম্যাটে|ফাইল|ফাইলে|ফাইলটা|গুলো|সবগুলো|সব|করে|দাও|দে|দিন|দেন|করো|কর|করুন|বানাও|বানিয়ে|তৈরি|কনভার্ট|রূপান্তর|আর|এবং|ও|বা|এটা(?:কে)?|এইটা(?:কে)?|উপরের|নিচের|লেখা(?:টা|টি|গুলো)?|নোট(?:টা|টি)?|আমার|amr|amar|ei|eta|etake|ayta|uporer|nicher|lekha(?:ta|ti)?|kore|kor|koro|daw|dao|dau|de|den|diben|bana[ow]|baniye|banaye|convert|chay|chai|lagbe|a|e|te|ar|ebong|sob|shob)/gi, ' ')
    .replace(/[\s,.:;\-–—/|&+!?'"()[\]{}*]+/g, '')
    .trim();

  return remainder.length <= 4;
}

/**
 * Unified detector for ANY text/file/note export request to PDF, Word (.docx), or TXT (.txt) — single or multi-format.
 */
export const detectDocumentExportIntent = (rawText: string): DocumentExportIntent | null => {
  if (!rawText) return null;
  const clean = rawText.trim();
  if (!clean) return null;

  const lines = clean.replace(/\r\n/g, '\n').split('\n');
  const nonEmptyIndices = lines
    .map((l, idx) => ({ l, idx }))
    .filter(x => x.l.trim().length > 0);

  let commandFocusText = clean;
  let hasLeadingCmdLine = false;
  let hasTrailingCmdLine = false;

  if (nonEmptyIndices.length >= 2) {
    const first = nonEmptyIndices[0];
    const last = nonEmptyIndices[nonEmptyIndices.length - 1];
    if (isCommandOnlyLine(first.l)) {
      hasLeadingCmdLine = true;
      commandFocusText = first.l;
    } else if (isCommandOnlyLine(last.l)) {
      hasTrailingCmdLine = true;
      commandFocusText = last.l;
    }
  }

  let targets = detectFormatTargets(commandFocusText);
  if (targets.length === 0) {
    targets = detectFormatTargets(clean);
  }
  if (targets.length === 0) return null;

  // Check if user truly asked to convert/export vs merely mentioning a saved document name (e.g. "আমার পাসপোর্ট পিডিএফ দাও")
  const hasExplicitAction =
    targets.length >= 2 ||
    hasLeadingCmdLine ||
    hasTrailingCmdLine ||
    /(?:text|txt|টেক্সট|লেখা(?:টা|টি)?|নোট(?:টা|টি)?)\s*(?:to|2|into|থেকে|টু)\s*(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt|text)/i.test(clean) ||
    /(?:কনভার্ট|রূপান্তর|বানাও|বানিয়ে|তৈরি\s*করো|করে\s*দাও|করে\s*দে|করে\s*দিন|করে\s*দেন|এক্সপোর্ট|export|convert|make\s*(?:a\s*)?(?:pdf|word|docx?|txt|text)|create\s*(?:a\s*)?(?:pdf|word|docx?|txt|text)|generate\s*(?:a\s*)?(?:pdf|word|docx?|txt|text)|into\s*(?:pdf|word|docx?|txt)|to\s*(?:pdf|word|docx?|txt)|kore\s*da[ow]|kore\s*de[n]?|bana[ow]|baniye|banaye)/i.test(clean) ||
    /(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt)\s*(?:-?(?:এ|তে)|\s+(?:এ|তে|a|e|te))\s*(?:দাও|দে|দিন|দেন|করো|করে|চাই|লাগবে|da[ow]|di[on]|koro|chai|lagbe)/i.test(clean) ||
    /(?:এটা(?:কে)?|এইটা(?:কে)?|উপরের\s*লেখা(?:টা|টি)?|এই\s*লেখা(?:টা|টি)?)\s+.*?(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt)/i.test(clean) ||
    /^(?:text\s*to\s*)?(?:pdf|word|docx?|txt|পিডিএফ|ওয়ার্ড|ওয়ার্ড)(?:\s*file|\s*ফাইল)?[!?.]*$/i.test(clean) ||
    clean.length >= 220;

  if (!hasExplicitAction) {
    return null;
  }

  // Isolate pasted body text cleanly without chopping off real content
  let bodyLines = [...lines];
  if (hasLeadingCmdLine) {
    bodyLines.splice(nonEmptyIndices[0].idx, 1);
  }
  if (hasTrailingCmdLine) {
    const lastIdx = nonEmptyIndices[nonEmptyIndices.length - 1].idx - (hasLeadingCmdLine ? 1 : 0);
    if (lastIdx >= 0 && lastIdx < bodyLines.length) {
      bodyLines.splice(lastIdx, 1);
    }
  }

  let bodyText = bodyLines.join('\n').trim();
  if (!hasLeadingCmdLine && !hasTrailingCmdLine) {
    bodyText = clean
      .replace(/^(?:(?:copied|pasted|raw|text|txt|নিচের\s*লেখাটা|এই\s*লেখাটা|এইটা|এটা|আমার\s*নোটটা|টেক্সট)?\s*(?:to|থেকে|টু)?\s*(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt|text(?:\s*file)?)(?:[\s,/&]+(?:ও|আর|এবং|and|or)?[\s,/&]*(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt|text(?:\s*file)?))*(?:\s*(?:এ|তে|a|e|te|করে|বানিয়ে|বানাও|দাও|দিন|দেন|করো|কনভার্ট|রূপান্তর|file|kore|daw|dao|koro))*\s*[:：\-\n]+\s*)/i, '')
      .replace(/(?:[\n,।]+\s*|\s+)(?:এটা(?:কে)?|এইটা(?:কে)?|উপরের\s*লেখা(?:টা|টি)?|এই\s*লেখা(?:টা|টি)?)?\s*(?:to\s*)?(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt|text(?:\s*file)?)(?:[\s,/&]+(?:ও|আর|এবং|and|or)?[\s,/&]*(?:pdf|পিডিএফ|word|docx?|ওয়ার্ড|ওয়ার্ড|txt|text(?:\s*file)?))*(?:-?এ|-?তে|\s+এ|\s+তে|\s+a|\s+e|\s+te)?\s*(?:কনভার্ট|রূপান্তর|বানাও|বানিয়ে\s*দাও|করে\s*দাও|করে\s*দে|করে\s*দিন|দাও|করো|লাগবে|চাই|kore\s*da[ow]|bana[ow]|banaye\s*da[ow]|convert\s*koro|koro|daw|dao)?[.!?\s]*$/i, '')
      .trim();
  }

  // Extract explicit Title: / শিরোনাম: on first body line
  let extractedTitle: string | undefined;
  const splitBody = bodyText.split(/\r?\n/);
  if (splitBody.length > 1) {
    const titleMatch = splitBody[0].match(/^(?:title|শিরোনাম|বিষয়|বিষয়|subject|heading|নাম)\s*[:：\-]\s*(.+)$/i);
    if (titleMatch && titleMatch[1].trim()) {
      extractedTitle = titleMatch[1].trim();
      bodyText = splitBody.slice(1).join('\n').trim();
    }
  }

  // Check if user wants AI to compose short prompt from scratch (ONLY on short prompts, never on copied articles)
  const hasComposeCue =
    /(?:^|[\s,])(?:লিখে|রচনা|আবেদন(?:পত্র)?|দরখাস্ত|চিঠি|লেটার|ইমেইল|রিপোর্ট\s*লিখে|সিভি\s*বানিয়ে|application|letter|essay|email|compose|write\s+(?:a|an|me))(?=$|[\s,.!?])/i.test(clean);
  const nonEmptyBodyCount = bodyText.split(/\r?\n/).filter(l => l.trim().length > 0).length;
  const isComposeRequest = hasComposeCue && bodyText.length < 180 && nonEmptyBodyCount <= 2;

  if (isComposeRequest && !bodyText) {
    bodyText = clean;
  }

  return {
    targets,
    title: extractedTitle,
    bodyText,
    isComposeRequest
  };
};

/**
 * Detects if user text is asking to convert text (or compose/export text) to a PDF file.
 * Avoids false triggers on fetching already-saved PDFs like "আমার পাসপোর্ট পিডিএফ দাও".
 */
export const looksTextToPdfRequest = (text: string): boolean => {
  const intent = detectDocumentExportIntent(text);
  return Boolean(intent && intent.targets.includes('pdf'));
};

/**
 * Strips command wrappers from inline "text to pdf" messages to isolate the actual content and optional title.
 */
export const extractInlineTextForPdf = (rawText: string): { title?: string; bodyText: string; isComposeRequest: boolean } => {
  const clean = (rawText || '').trim();

  // Check if user wants AI to compose content (Unicode-safe boundaries for Bengali keywords)
  const hasComposeCue =
    /(?:^|[\s,])(?:লিখে|রচনা|আবেদন(?:পত্র)?|দরখাস্ত|চিঠি|লেটার|ইমেইল|রিপোর্ট\s*লিখে|সিভি\s*বানিয়ে|application|letter|essay|email|compose|write\s+(?:a|an|me))(?=$|[\s,.!?])/i.test(clean);
  const lineCount = clean.split(/\r?\n/).filter(l => l.trim().length > 0).length;
  const isComposeRequest = hasComposeCue && clean.length < 180 && lineCount <= 2;

  if (isComposeRequest) {
    const cleanPrompt = clean
      .replace(/(?:কনভার্ট|রূপান্তর|বানাও|বানিয়ে\s*দাও|করে\s*দাও|করে\s*দিন|দাও|convert|to\s*pdf|into\s*pdf|make\s*pdf|create\s*pdf|kore\s*da[ow]|bana[ow]|pdf|পিডিএফ)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { bodyText: cleanPrompt || clean, isComposeRequest: true };
  }

  // Strip leading/trailing command wrappers while preserving body paragraphs
  let stripped = clean
    // Leading commands like "text to pdf:", "নিচের লেখাটা pdf করে দাও:"
    .replace(/^(?:(?:text|txt|নিচের\s*লেখাটা|এই\s*লেখাটা|এইটা|এটা|আমার\s*নোটটা|টেক্সট)?\s*(?:to|থেকে|টু)?\s*(?:pdf|পিডিএফ)(?:\s*(?:এ|তে|করে|বানিয়ে|বানাও|দাও|দিন|দেন|করো|কনভার্ট|রূপান্তর|file|kore|daw|dao|koro))*\s*[:：\-\n]+\s*)/i, '')
    // Trailing commands like "\nএটা pdf করে দাও" or "pdf করে দাও"
    .replace(/(?:[\n,।]+\s*|\s+)(?:এটা(?:কে)?|এইটা(?:কে)?|উপরের\s*লেখা(?:টা|টি)?|এই\s*লেখা(?:টা|টি)?)?\s*(?:to\s*)?(?:pdf|পিডিএফ)(?:-?এ|-?তে|\s+এ|\s+তে)?\s*(?:কনভার্ট|রূপান্তর|বানাও|বানিয়ে\s*দাও|করে\s*দাও|করে\s*দে|করে\s*দিন|দাও|করো|kore\s*da[ow]|bana[ow]|convert\s*koro|koro)?[.!?\s]*$/i, '')
    .trim();

  // Check for explicit Title / শিরোনাম prefix on first line
  let extractedTitle: string | undefined;
  const lines = stripped.split(/\r?\n/);
  if (lines.length > 1) {
    const titleMatch = lines[0].match(/^(?:title|শিরোনাম|বিষয়|বিষয়|subject|heading|নাম)\s*[:：\-]\s*(.+)$/i);
    if (titleMatch && titleMatch[1].trim()) {
      extractedTitle = titleMatch[1].trim();
      stripped = lines.slice(1).join('\n').trim();
    }
  }

  return {
    title: extractedTitle,
    bodyText: stripped,
    isComposeRequest: false
  };
};

/**
 * Use Gemini AI to compose or structure a clean document when user requests AI writing (e.g. "ছুটির দরখাস্ত লিখে PDF করে দাও")
 */
async function composeDocumentWithAI(topicPrompt: string): Promise<{ title: string; blocks: PdfBlock[] }> {
  let apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    try {
      const settings = await SystemSettings.findOne();
      apiKey = settings?.geminiApiKey;
    } catch {}
  }

  if (!apiKey) {
    return {
      title: 'ডকুমেন্ট',
      blocks: [{ type: 'paragraph', text: topicPrompt }]
    };
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const candidateModels = ['gemini-2.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.0-flash'];

  const prompt = `You are a professional Bengali and English document writer.
The user wants you to write a clean, well-formatted document based on this request:
"${topicPrompt}"

RULES:
- Write in natural, respectful Bengali (if requested in Bengali/Banglish) or English (if clearly requested in English).
- Format cleanly into structured blocks for PDF generation.
- Return ONLY valid JSON (no markdown fences):
{
  "title": "Short clean title (e.g. ছুটির আবেদনপত্র)",
  "blocks": [
    { "type": "heading1", "text": "..." },
    { "type": "paragraph", "text": "..." },
    { "type": "bullet", "text": "..." },
    { "type": "numbered", "text": "..." }
  ]
}`;

  for (const modelName of candidateModels) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: { temperature: 0.3, maxOutputTokens: 4096 }
      });
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout ${modelName}`)), 20000)
      );
      const result: any = await Promise.race([model.generateContent([prompt]), timeoutPromise]);
      const raw = (result?.response?.text() || '').trim();
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
      if (parsed && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
        return {
          title: (parsed.title && String(parsed.title).trim()) || 'ডকুমেন্ট',
          blocks: parsed.blocks
        };
      }
    } catch (err: any) {
      console.warn(`[TextToPdf] AI compose ${modelName} failed:`, err?.message || err);
    }
  }

  return {
    title: 'ডকুমেন্ট',
    blocks: [{ type: 'paragraph', text: topicPrompt }]
  };
}

/**
 * Deterministically parses raw plain text or Markdown into structured PDF blocks verbatim (never alters facts).
 */
export function parseTextIntoBlocks(rawText: string, explicitTitle?: string): { title: string; blocks: PdfBlock[] } {
  const lines = (rawText || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: PdfBlock[] = [];
  let detectedTitle = explicitTitle?.trim() || '';

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Check markdown pipe table
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
      const parsePipeRow = (r: string) =>
        r.split('|').slice(1, -1).map(cell => cell.trim());
      const headers = parsePipeRow(trimmed);
      i += 2; // Skip separator row
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        rows.push(parsePipeRow(lines[i].trim()));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Markdown headings
    if (/^#\s+/.test(trimmed)) {
      const hText = trimmed.replace(/^#\s+/, '').trim();
      if (!detectedTitle) detectedTitle = hText;
      blocks.push({ type: 'heading1', text: hText });
      i++;
      continue;
    }
    if (/^##\s+/.test(trimmed)) {
      blocks.push({ type: 'heading2', text: trimmed.replace(/^##\s+/, '').trim() });
      i++;
      continue;
    }

    // Bullet points
    if (/^(?:[-*•▪▸]|✅|📌|👉)\s+/.test(trimmed)) {
      blocks.push({
        type: 'bullet',
        text: trimmed.replace(/^(?:[-*•▪▸]|✅|📌|👉)\s+/, '').trim()
      });
      i++;
      continue;
    }

    // Numbered list items (English or Bengali digits)
    if (/^(?:\d+|[০-৯]+)[.)]\s+/.test(trimmed)) {
      blocks.push({
        type: 'numbered',
        text: trimmed
      });
      i++;
      continue;
    }

    // Normal line -> paragraph (auto-assign first short line as document title if missing, while still keeping it in body if it's a single-block doc)
    if (!detectedTitle && trimmed.length <= 70 && blocks.length === 0 && lines.filter(l => l.trim()).length > 1 && !/[।.?!]$/.test(trimmed)) {
      detectedTitle = trimmed;
      blocks.push({ type: 'heading1', text: trimmed });
    } else {
      blocks.push({ type: 'paragraph', text: rawLine.trimEnd() });
    }
    i++;
  }

  if (!detectedTitle) {
    const firstNonEmpty = blocks.find(b => b.text)?.text || 'Smriti_Document';
    detectedTitle = firstNonEmpty.split(/\s+/).slice(0, 6).join(' ').substring(0, 50);
  }

  if (blocks.length === 0) {
    blocks.push({ type: 'paragraph', text: rawText.trim() || '(খালি ডকুমেন্ট)' });
  }

  return { title: detectedTitle, blocks };
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlDocument(title: string, blocks: PdfBlock[]): string {
  let bodyHtml = '';
  let numberedListOpen = false;
  let bulletListOpen = false;

  const closeLists = () => {
    if (bulletListOpen) { bodyHtml += '</ul>'; bulletListOpen = false; }
    if (numberedListOpen) { bodyHtml += '</ol>'; numberedListOpen = false; }
  };

  for (const b of blocks) {
    if (!b) continue;
    if (b.type === 'table') {
      closeLists();
      const headers = b.headers || [];
      const rows = b.rows || [];
      bodyHtml += '<table>';
      if (headers.length > 0) {
        bodyHtml += '<thead><tr>' + headers.map(h => `<th>${escapeHtml(h)}</th>`).join('') + '</tr></thead>';
      }
      bodyHtml += '<tbody>';
      for (const r of rows) {
        bodyHtml += '<tr>' + r.map(c => `<td>${escapeHtml(c)}</td>`).join('') + '</tr>';
      }
      bodyHtml += '</tbody></table>';
      continue;
    }

    const txt = (b.text || '').trim();
    if (!txt) continue;

    if (b.type === 'heading1') {
      closeLists();
      bodyHtml += `<h1>${escapeHtml(txt)}</h1>`;
    } else if (b.type === 'heading2') {
      closeLists();
      bodyHtml += `<h2>${escapeHtml(txt)}</h2>`;
    } else if (b.type === 'bullet') {
      if (numberedListOpen) { bodyHtml += '</ol>'; numberedListOpen = false; }
      if (!bulletListOpen) { bodyHtml += '<ul>'; bulletListOpen = true; }
      bodyHtml += `<li>${escapeHtml(txt)}</li>`;
    } else if (b.type === 'numbered') {
      if (bulletListOpen) { bodyHtml += '</ul>'; bulletListOpen = false; }
      if (!numberedListOpen) { bodyHtml += '<ol>'; numberedListOpen = true; }
      const stripNum = txt.replace(/^(?:\d+|[০-৯]+)[.)]\s+/, '');
      bodyHtml += `<li>${escapeHtml(stripNum)}</li>`;
    } else {
      closeLists();
      bodyHtml += `<p>${escapeHtml(txt)}</p>`;
    }
  }
  closeLists();

  const dateStrBn = new Date().toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Dhaka'
  });

  const fontFaceCss = fs.existsSync(NOTO_BENGALI_FONT_PATH)
    ? `@font-face {
        font-family: 'SmritiNotoBn';
        src: url('file:///${NOTO_BENGALI_FONT_PATH.replace(/\\/g, '/')}');
        font-weight: 100 900;
        font-style: normal;
      }`
    : '';

  return `<!DOCTYPE html>
<html lang="bn">
<head>
<meta charset="UTF-8" />
<style>
  ${fontFaceCss}
  @page {
    size: A4;
    margin: 20mm 18mm 20mm 18mm;
  }
  * {
    box-sizing: border-box;
  }
  body {
    font-family: 'Nirmala UI', 'SmritiNotoBn', 'Kalpurush', 'SolaimanLipi', 'Segoe UI', Arial, sans-serif;
    color: #0f172a;
    font-size: 13.5px;
    line-height: 1.72;
    margin: 0;
    padding: 0;
    word-wrap: break-word;
  }
  .doc-header {
    border-bottom: 2px solid #0A7756;
    padding-bottom: 10px;
    margin-bottom: 18px;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }
  .doc-title {
    font-size: 18px;
    font-weight: 700;
    color: #0A7756;
    margin: 0;
  }
  .doc-meta {
    font-size: 10.5px;
    color: #64748b;
    white-space: nowrap;
  }
  h1 {
    font-size: 17px;
    font-weight: 700;
    color: #0f172a;
    margin: 14px 0 8px 0;
  }
  h2 {
    font-size: 14.5px;
    font-weight: 700;
    color: #1e293b;
    margin: 12px 0 6px 0;
  }
  p {
    margin: 0 0 9px 0;
    white-space: pre-wrap;
  }
  ul, ol {
    margin: 4px 0 10px 0;
    padding-left: 22px;
  }
  li {
    margin-bottom: 4px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 12px 0;
    font-size: 12.5px;
  }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 6px 9px;
    text-align: left;
  }
  th {
    background-color: #ecfdf5;
    font-weight: 700;
    color: #065f46;
  }
  .doc-footer {
    margin-top: 24px;
    padding-top: 8px;
    border-top: 1px solid #e2e8f0;
    font-size: 10px;
    color: #94a3b8;
    text-align: right;
  }
</style>
</head>
<body>
  <div class="doc-header">
    <div class="doc-title">${escapeHtml(title)}</div>
    <div class="doc-meta">${escapeHtml(dateStrBn)}</div>
  </div>
  ${bodyHtml}
  <div class="doc-footer">Generated by Smriti Life AI</div>
</body>
</html>`;
}

/**
 * Primary engine: Renders HTML+CSS to crisp vector PDF using headless Chrome/Edge if available.
 */
async function renderWithHeadlessBrowser(title: string, blocks: PdfBlock[]): Promise<Buffer | null> {
  const exe = findHeadlessBrowserExecutable();
  if (!exe) return null;

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'smriti-pdf-'));
  const htmlPath = path.join(tmpDir, 'doc.html');
  const pdfPath = path.join(tmpDir, 'out.pdf');

  try {
    const html = buildHtmlDocument(title, blocks);
    await fs.promises.writeFile(htmlPath, html, 'utf8');

    const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
    await execFileAsync(
      exe,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--no-pdf-header-footer',
        `--print-to-pdf=${pdfPath}`,
        fileUrl
      ],
      { timeout: 15000 }
    );

    if (fs.existsSync(pdfPath)) {
      const pdfBuf = await fs.promises.readFile(pdfPath);
      if (pdfBuf.length > 500) {
        return pdfBuf;
      }
    }
  } catch (err: any) {
    console.warn('[TextToPdf] Browser headless render failed, falling back to PDFKit:', err?.message || err);
  } finally {
    fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }

  return null;
}

/**
 * Splits a string into alternating Bengali and non-Bengali font segments for clean script rendering in PDFKit.
 */
function drawMixedScriptText(
  doc: PDFKit.PDFDocument,
  text: string,
  hasBnFont: boolean,
  options: { fontSize: number; bold?: boolean; indent?: number; lineGap?: number; color?: string }
) {
  const { fontSize, bold = false, indent = 0, lineGap = 4, color = '#0F172A' } = options;
  const latinFont = bold ? 'Helvetica-Bold' : 'Helvetica';
  const bnFont = hasBnFont ? 'SmritiBengali' : latinFont;

  doc.fontSize(fontSize).fillColor(color);

  if (!hasBnFont || !/[\u0980-\u09FF]/.test(text)) {
    doc.font(latinFont).text(text, doc.x + indent > doc.page.margins.left ? undefined : doc.page.margins.left + indent, undefined, {
      indent,
      lineGap
    });
    return;
  }

  // Split by Bengali Unicode block chunks
  const parts = text.split(/([\u0980-\u09FF\u0964\u0965]+)/g).filter(Boolean);
  parts.forEach((part, idx) => {
    const isBn = /[\u0980-\u09FF]/.test(part);
    const isLast = idx === parts.length - 1;
    doc.font(isBn ? bnFont : latinFont).text(part, idx === 0 && indent ? doc.page.margins.left + indent : undefined, undefined, {
      continued: !isLast,
      lineGap
    });
  });
}

/**
 * Universal fallback engine (Pure Node.js, works on Alpine Docker without Chrome).
 */
async function renderWithPdfKit(title: string, blocks: PdfBlock[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 54, bottom: 54, left: 54, right: 54 },
        bufferPages: true
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      let hasBnFont = false;
      if (fs.existsSync(NOTO_BENGALI_FONT_PATH)) {
        try {
          doc.registerFont('SmritiBengali', NOTO_BENGALI_FONT_PATH);
          hasBnFont = true;
        } catch (fontErr) {
          console.warn('[TextToPdf] Failed to register NotoSansBengali font:', fontErr);
        }
      }

      // Header Banner
      drawMixedScriptText(doc, title, hasBnFont, { fontSize: 17, bold: true, color: '#0A7756', lineGap: 4 });
      doc.moveTo(54, doc.y + 4).lineTo(doc.page.width - 54, doc.y + 4).strokeColor('#0A7756').lineWidth(1.5).stroke();
      doc.moveDown(0.8);

      for (const b of blocks) {
        if (!b) continue;
        if (b.type === 'table') {
          const allRows: string[][] = [];
          if (b.headers && b.headers.length > 0) allRows.push(b.headers);
          if (b.rows) allRows.push(...b.rows);
          for (const row of allRows) {
            drawMixedScriptText(doc, row.join('  |  '), hasBnFont, { fontSize: 11, color: '#1E293B', lineGap: 3 });
          }
          doc.moveDown(0.4);
          continue;
        }

        const txt = (b.text || '').trim();
        if (!txt) continue;

        if (b.type === 'heading1') {
          doc.moveDown(0.3);
          drawMixedScriptText(doc, txt, hasBnFont, { fontSize: 15, bold: true, color: '#0F172A', lineGap: 4 });
          doc.moveDown(0.3);
        } else if (b.type === 'heading2') {
          doc.moveDown(0.2);
          drawMixedScriptText(doc, txt, hasBnFont, { fontSize: 13, bold: true, color: '#1E293B', lineGap: 4 });
          doc.moveDown(0.2);
        } else if (b.type === 'bullet') {
          drawMixedScriptText(doc, `• ${txt}`, hasBnFont, { fontSize: 11.5, indent: 12, color: '#1E293B', lineGap: 4 });
          doc.moveDown(0.15);
        } else if (b.type === 'numbered') {
          drawMixedScriptText(doc, txt, hasBnFont, { fontSize: 11.5, indent: 12, color: '#1E293B', lineGap: 4 });
          doc.moveDown(0.15);
        } else {
          drawMixedScriptText(doc, txt, hasBnFont, { fontSize: 11.5, color: '#1E293B', lineGap: 4 });
          doc.moveDown(0.35);
        }
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Helper to resolve title + blocks (or plain text) uniformly for PDF, Word, and TXT exports
 */
async function resolveStructuredExportInput(input: {
  rawInput: string;
  explicitTitle?: string;
  alreadyCleanBody?: boolean;
}): Promise<{ title: string; blocks: PdfBlock[]; plainText: string }> {
  let finalTitle = input.explicitTitle?.trim() || '';
  let blocks: PdfBlock[] = [];

  if (input.alreadyCleanBody) {
    const parsed = parseTextIntoBlocks(input.rawInput, finalTitle);
    finalTitle = parsed.title;
    blocks = parsed.blocks;
    return { title: finalTitle, blocks, plainText: input.rawInput.trim() };
  }

  const intent = detectDocumentExportIntent(input.rawInput);
  if (intent?.isComposeRequest) {
    const composed = await composeDocumentWithAI(intent.bodyText);
    finalTitle = finalTitle || composed.title;
    blocks = composed.blocks;
    const plainLines = blocks.map(b => {
      if (b.type === 'table') {
        return [b.headers?.join(' | '), ...(b.rows || []).map(r => r.join(' | '))].filter(Boolean).join('\n');
      }
      if (b.type === 'bullet') return `• ${b.text || ''}`;
      return b.text || '';
    });
    return { title: finalTitle, blocks, plainText: plainLines.join('\n\n').trim() };
  }

  const cleanBody = intent?.bodyText || extractInlineTextForPdf(input.rawInput).bodyText || input.rawInput;
  const resolvedTitle = finalTitle || intent?.title;
  const parsed = parseTextIntoBlocks(cleanBody, resolvedTitle);
  return { title: parsed.title, blocks: parsed.blocks, plainText: cleanBody.trim() };
}

/**
 * Converts raw text / AI-composed prompt into a formatted Word (.docx) Buffer
 */
export async function convertTextToWordBuffer(input: {
  rawInput: string;
  explicitTitle?: string;
  alreadyCleanBody?: boolean;
}): Promise<GeneratedExportFile> {
  const { title, blocks } = await resolveStructuredExportInput(input);
  const docxRes = await buildDocxFromBlocks(blocks as WordBlock[], title);
  return {
    format: 'word',
    buffer: docxRes.buffer,
    filename: docxRes.filename,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    title: docxRes.title
  };
}

/**
 * Converts raw text / AI-composed prompt into a clean UTF-8 .txt Buffer (with BOM for universal Bangla display)
 */
export async function convertTextToTxtBuffer(input: {
  rawInput: string;
  explicitTitle?: string;
  alreadyCleanBody?: boolean;
}): Promise<GeneratedExportFile> {
  const { title, plainText } = await resolveStructuredExportInput(input);
  const safeBaseName = (title || 'Smriti_Document')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .substring(0, 60) || 'Smriti_Document';

  const body = (plainText || input.rawInput || '').replace(/\r?\n/g, '\r\n');
  const finalContent = input.explicitTitle ? `${input.explicitTitle}\r\n${'='.repeat(Math.min(40, input.explicitTitle.length))}\r\n\r\n${body}` : body;
  const buffer = Buffer.from('\uFEFF' + finalContent, 'utf8');

  return {
    format: 'txt',
    buffer,
    filename: `${safeBaseName}.txt`,
    mimeType: 'text/plain; charset=utf-8',
    title: safeBaseName
  };
}

/**
 * Unified text exporter supporting PDF, Word (.docx), and TXT (.txt)
 */
export async function convertAnyTextByFormat(
  format: ExportFormat,
  input: { rawInput: string; explicitTitle?: string; alreadyCleanBody?: boolean }
): Promise<GeneratedExportFile> {
  if (format === 'word') return convertTextToWordBuffer(input);
  if (format === 'txt') return convertTextToTxtBuffer(input);
  const pdfRes = await convertTextToPdfBuffer(input);
  return {
    format: 'pdf',
    buffer: pdfRes.buffer,
    filename: pdfRes.filename,
    mimeType: 'application/pdf',
    title: pdfRes.title
  };
}

/**
 * Main entry point: Converts raw text / AI-composed prompt / structured blocks into a PDF Buffer & clean filename.
 */
export async function convertTextToPdfBuffer(input: {
  rawInput: string;
  explicitTitle?: string;
  alreadyCleanBody?: boolean;
}): Promise<TextToPdfResult> {
  const { title: finalTitle, blocks } = await resolveStructuredExportInput(input);

  const safeBaseName = (finalTitle || 'Smriti_Document')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .substring(0, 60) || 'Smriti_Document';

  // Try crisp headless Chromium/Edge PDF first, fall back cleanly to PDFKit + NotoSansBengali
  const browserPdf = await renderWithHeadlessBrowser(finalTitle || 'Smriti Document', blocks);
  if (browserPdf) {
    return {
      buffer: browserPdf,
      filename: `${safeBaseName}.pdf`,
      title: finalTitle || safeBaseName,
      engine: 'browser'
    };
  }

  const pdfkitBuf = await renderWithPdfKit(finalTitle || 'Smriti Document', blocks);
  return {
    buffer: pdfkitBuf,
    filename: `${safeBaseName}.pdf`,
    title: finalTitle || safeBaseName,
    engine: 'pdfkit'
  };
}

/**
 * Checks if an uploaded file (TXT, Markdown, CSV, Log, Image, DOCX) can be converted to PDF
 */
export function isConvertibleFileToPdf(mimeType: string = '', filename: string = ''): boolean {
  const m = mimeType.toLowerCase();
  const f = filename.toLowerCase();
  if (m.startsWith('text/') || /\.(?:txt|md|csv|log|json|rtf)$/i.test(f)) return true;
  if (m.startsWith('image/') || /\.(?:jpg|jpeg|png|webp|bmp)$/i.test(f)) return true;
  if (m.includes('wordprocessingml') || m.includes('msword') || /\.docx$/i.test(f)) return true;
  return false;
}

/**
 * Extract plain paragraph text from a .docx ZIP buffer using built-in zlib (zero extra dependencies)
 */
function extractTextFromDocxBuffer(docxBuffer: Buffer): string {
  try {
    // Scan ZIP local file headers (signature PK\x03\x04)
    let offset = 0;
    while (offset < docxBuffer.length - 30) {
      if (
        docxBuffer[offset] === 0x50 &&
        docxBuffer[offset + 1] === 0x4b &&
        docxBuffer[offset + 2] === 0x03 &&
        docxBuffer[offset + 3] === 0x04
      ) {
        const compression = docxBuffer.readUInt16LE(offset + 8);
        const compressedSize = docxBuffer.readUInt32LE(offset + 18);
        const nameLen = docxBuffer.readUInt16LE(offset + 26);
        const extraLen = docxBuffer.readUInt16LE(offset + 28);
        const fileName = docxBuffer.toString('utf8', offset + 30, offset + 30 + nameLen);
        const dataStart = offset + 30 + nameLen + extraLen;

        if (fileName === 'word/document.xml' && compressedSize > 0 && dataStart + compressedSize <= docxBuffer.length) {
          const compressedData = docxBuffer.subarray(dataStart, dataStart + compressedSize);
          const xmlBuf = compression === 8 ? zlib.inflateRawSync(compressedData) : compressedData;
          const xmlStr = xmlBuf.toString('utf8');
          const paragraphs = xmlStr.split(/<\/w:p>/i).map(p => {
            const texts = p.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/gi) || [];
            return texts
              .map(t =>
                t
                  .replace(/<[^>]+>/g, '')
                  .replace(/&amp;/g, '&')
                  .replace(/&lt;/g, '<')
                  .replace(/&gt;/g, '>')
                  .replace(/&quot;/g, '"')
                  .replace(/&apos;/g, "'")
              )
              .join('');
          });
          return paragraphs.filter(p => p.trim().length > 0).join('\n\n');
        }

        offset = dataStart + (compressedSize > 0 ? compressedSize : 1);
      } else {
        offset += 1;
      }
    }
  } catch (err) {
    console.warn('[TextToPdf] Failed extracting text from docx:', err);
  }
  return '';
}

/**
 * Convert an image buffer cleanly into an A4 PDF fitting aspect ratio
 */
async function renderImageToPdfBuffer(imageBuffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margin: 36 });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const maxW = doc.page.width - 72;
      const maxH = doc.page.height - 72;
      doc.image(imageBuffer, 36, 36, { fit: [maxW, maxH], align: 'center', valign: 'center' });
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Converts any uploaded/saved file buffer (PDF, Image, DOCX, TXT, MD, CSV) into PDF, Word (.docx), or TXT (.txt)
 */
export async function convertFileBufferByFormat(
  targetFormat: ExportFormat,
  fileBuffer: Buffer,
  mimeType: string = '',
  filename: string = 'document',
  explicitTitle?: string
): Promise<GeneratedExportFile> {
  const m = mimeType.toLowerCase();
  const f = filename.toLowerCase();
  const cleanTitle = (explicitTitle || filename.replace(/\.[^.]+$/, '') || 'Smriti_Document')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .substring(0, 60) || 'Smriti_Document';

  const isPdf = m.includes('pdf') || /\.pdf$/i.test(f);
  const isImage = m.startsWith('image/') || /\.(?:jpg|jpeg|png|webp|bmp)$/i.test(f);
  const isDocx = m.includes('wordprocessingml') || m.includes('msword') || /\.docx$/i.test(f);

  if (targetFormat === 'pdf') {
    if (isPdf) {
      return { format: 'pdf', buffer: fileBuffer, filename: `${cleanTitle}.pdf`, mimeType: 'application/pdf', title: cleanTitle };
    }
    const pdfRes = await convertFileBufferToPdf(fileBuffer, mimeType, filename, explicitTitle);
    return { format: 'pdf', buffer: pdfRes.buffer, filename: pdfRes.filename, mimeType: 'application/pdf', title: pdfRes.title };
  }

  if (targetFormat === 'word') {
    if (isDocx) {
      return {
        format: 'word',
        buffer: fileBuffer,
        filename: `${cleanTitle}.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        title: cleanTitle
      };
    }
    if (isPdf || isImage) {
      const wordRes = await convertBufferToWordDocx(fileBuffer, mimeType, filename, cleanTitle);
      return {
        format: 'word',
        buffer: wordRes.buffer,
        filename: wordRes.filename,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        title: wordRes.title
      };
    }
    const rawText = fileBuffer.toString('utf8');
    return await convertTextToWordBuffer({ rawInput: rawText, explicitTitle: cleanTitle, alreadyCleanBody: true });
  }

  // targetFormat === 'txt'
  if (isPdf || isImage) {
    const ocrRes = await extractPlainTextViaOcr(fileBuffer, mimeType, filename, cleanTitle);
    return await convertTextToTxtBuffer({ rawInput: ocrRes.text, explicitTitle: ocrRes.title, alreadyCleanBody: true });
  }
  if (isDocx) {
    const extracted = extractTextFromDocxBuffer(fileBuffer);
    if (!extracted.trim()) throw new Error('Word ফাইল থেকে লেখা বের করা যায়নি');
    return await convertTextToTxtBuffer({ rawInput: extracted, explicitTitle: cleanTitle, alreadyCleanBody: true });
  }

  const rawText = fileBuffer.toString('utf8').replace(/^\uFEFF/, '');
  return await convertTextToTxtBuffer({ rawInput: rawText, explicitTitle: cleanTitle, alreadyCleanBody: true });
}

/**
 * Converts uploaded TXT / MD / CSV / Image / DOCX file buffers into a crisp PDF
 */
export async function convertFileBufferToPdf(
  fileBuffer: Buffer,
  mimeType: string = '',
  filename: string = 'document',
  explicitTitle?: string
): Promise<TextToPdfResult> {
  const m = mimeType.toLowerCase();
  const f = filename.toLowerCase();
  const cleanTitle = (explicitTitle || filename.replace(/\.[^.]+$/, '') || 'Smriti_Document')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .substring(0, 60) || 'Smriti_Document';

  // 1. Image -> Single-page A4 PDF
  if (m.startsWith('image/') || /\.(?:jpg|jpeg|png|webp|bmp)$/i.test(f)) {
    const pdfBuf = await renderImageToPdfBuffer(fileBuffer);
    return {
      buffer: pdfBuf,
      filename: `${cleanTitle}.pdf`,
      title: cleanTitle,
      engine: 'pdfkit'
    };
  }

  // 2. DOCX -> Extract paragraphs and render formatted PDF
  if (m.includes('wordprocessingml') || m.includes('msword') || /\.docx$/i.test(f)) {
    const extracted = extractTextFromDocxBuffer(fileBuffer);
    if (!extracted.trim()) {
      throw new Error('Word ফাইল থেকে লেখা বের করা যায়নি');
    }
    return await convertTextToPdfBuffer({
      rawInput: extracted,
      explicitTitle: cleanTitle,
      alreadyCleanBody: true
    });
  }

  // 3. Text / CSV / Log / Markdown / JSON -> Formatted PDF
  const rawText = fileBuffer.toString('utf8');
  return await convertTextToPdfBuffer({
    rawInput: rawText,
    explicitTitle: cleanTitle,
    alreadyCleanBody: true
  });
}
