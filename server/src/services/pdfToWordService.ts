import { GoogleGenerativeAI } from '@google/generative-ai';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType
} from 'docx';
import SystemSettings from '../models/SystemSettings';

export interface WordBlock {
  type: 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'numbered' | 'table';
  text?: string;
  headers?: string[];
  rows?: string[][];
}

export interface WordConversionResult {
  buffer: Buffer;
  filename: string;
  title: string;
  blockCount: number;
}

/**
 * Detects whether a user text/caption asks to convert a file (PDF/image) into Word (.docx)
 * Uses strict word boundary on "word" so words like "password" or "keyword" never false-trigger.
 */
export const looksPdfToWordRequest = (text: string): boolean => {
  if (!text) return false;
  const hasWordTarget =
    /(?:\bms\s*word\b|\bword\b|\bdocx?\b|ওয়ার্ড|ওয়ার্ড)/i.test(text);
  if (!hasWordTarget) return false;

  const hasConvertAction =
    /(?:কনভার্ট|রূপান্তর|বানাও|বানিয়ে|করে\s*দাও|করে\s*দে|করে\s*দিন|করে\s*দেন|ফাইল|ডকুমেন্ট|convert|to\s*word|to\s*docx?|into\s*word|make\s*word|kore\s*da[ow]|kore\s*de[n]?|bana[ow]|baniye|file|doc|a\s*kore|e\s*kore)/i.test(text) ||
    /^(?:\s*(?:to\s*)?(?:ms\s*)?(?:word|docx?|ওয়ার্ড|ওয়ার্ড)\s*[!?.]*)$/i.test(text.trim());

  return hasConvertAction;
};

/**
 * Extract structured headings, paragraphs, lists, and tables from a PDF or document image via Gemini AI
 */
async function extractStructuredDocumentContent(
  fileBuffer: Buffer,
  mimeType: string,
  originalFilename: string
): Promise<{ title: string; blocks: WordBlock[] }> {
  let apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    try {
      const settings = await SystemSettings.findOne();
      apiKey = settings?.geminiApiKey;
    } catch {}
  }

  if (!apiKey) {
    throw new Error('Gemini API Key is not configured');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const candidateModels = [
    'gemini-2.5-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.0-flash'
  ];

  const prompt = `You are a high-precision OCR and Document Structure Extractor converting a document (${mimeType}) into Microsoft Word (.docx).

CRITICAL INSTRUCTIONS:
1. Transcribe EVERY single line, heading, paragraph, bullet point, numbered item, and table verbatim in its EXACT original language (Bengali Unicode, English, or mixed).
2. NEVER translate, summarize, skip, or paraphrase any content. If the document is scanned or photographed, read all visible text accurately using OCR.
3. Preserve document reading order cleanly.
4. For tables, output type "table" with "headers" (array of header cell strings, or empty array if no header row) and "rows" (2D array of cell strings).
5. Output ONLY valid JSON in this exact format:
{
  "title": "Clean concise title of the document without file extension",
  "blocks": [
    { "type": "heading1", "text": "Main Title" },
    { "type": "heading2", "text": "Section Heading" },
    { "type": "paragraph", "text": "Full verbatim paragraph text..." },
    { "type": "bullet", "text": "Bullet point item without bullet symbol" },
    { "type": "numbered", "text": "Numbered list item" },
    { "type": "table", "headers": ["Col 1", "Col 2"], "rows": [["Val 1", "Val 2"]] }
  ]
}

Do NOT wrap in markdown code fences. Return JSON only.`;

  const mediaPart = {
    inlineData: {
      data: fileBuffer.toString('base64'),
      mimeType: mimeType || 'application/pdf'
    }
  };

  let lastErr: any = null;

  for (const modelName of candidateModels) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 8192
        }
      });

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout waiting for ${modelName}`)), 45000)
      );

      const result: any = await Promise.race([
        model.generateContent([prompt, mediaPart]),
        timeoutPromise
      ]);

      const rawText = (result?.response?.text() || '').trim();
      if (!rawText) continue;

      // Try JSON extraction
      const cleanJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      try {
        const jsonMatch = cleanJson.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleanJson);
        if (parsed && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
          return {
            title: (parsed.title && String(parsed.title).trim()) || originalFilename.replace(/\.[^.]+$/, ''),
            blocks: parsed.blocks
          };
        }
      } catch {
        // Fallback: split raw extracted text into clean paragraphs
        const lines = rawText
          .split(/\r?\n/)
          .map((l: string) => l.trim())
          .filter(Boolean);
        if (lines.length > 0) {
          return {
            title: originalFilename.replace(/\.[^.]+$/, ''),
            blocks: lines.map((line: string) => ({ type: 'paragraph', text: line }))
          };
        }
      }
    } catch (err: any) {
      lastErr = err;
      console.warn(`[PdfToWord] Model ${modelName} failed:`, err?.message || err);
    }
  }

  throw lastErr || new Error('Could not extract document contents');
}

/**
 * Helper to create a clean styled Word table from extracted headers & rows
 */
function buildDocxTable(headers: string[] = [], rows: string[][] = []): Table | null {
  const normalizedRows: string[][] = [];
  if (headers && headers.length > 0) {
    normalizedRows.push(headers.map(h => String(h ?? '')));
  }
  for (const r of rows || []) {
    if (Array.isArray(r) && r.length > 0) {
      normalizedRows.push(r.map(c => String(c ?? '')));
    }
  }
  if (normalizedRows.length === 0) return null;

  const maxCols = Math.max(...normalizedRows.map(r => r.length));
  if (maxCols <= 0) return null;

  const hasHeader = Boolean(headers && headers.length > 0);

  const tableRows = normalizedRows.map((rowCells, rowIdx) => {
    const padded = [...rowCells];
    while (padded.length < maxCols) padded.push('');
    const isHeaderRow = hasHeader && rowIdx === 0;

    return new TableRow({
      children: padded.map(cellText =>
        new TableCell({
          shading: isHeaderRow ? { fill: 'ECFDF5' } : undefined,
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' }
          },
          margins: { top: 80, bottom: 80, left: 120, right: 120 },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: cellText,
                  bold: isHeaderRow,
                  size: 21,
                  font: 'Nirmala UI'
                })
              ]
            })
          ]
        })
      )
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tableRows
  });
}

/**
 * Build a formatted Microsoft Word (.docx) Buffer from structured blocks
 */
export async function buildDocxFromBlocks(
  blocks: WordBlock[],
  customTitle?: string
): Promise<WordConversionResult> {
  const cleanBaseName = (customTitle || 'Smriti_Document')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .substring(0, 60) || 'Smriti_Document';

  const children: Array<Paragraph | Table> = [];
  let numberedIdx = 0;

  for (const block of blocks) {
    if (!block) continue;

    if (block.type === 'table') {
      numberedIdx = 0;
      const tbl = buildDocxTable(block.headers || [], block.rows || []);
      if (tbl) {
        children.push(tbl);
        children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
      }
      continue;
    }

    const txt = (block.text || '').trim();
    if (!txt) continue;

    if (block.type === 'heading1') {
      numberedIdx = 0;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 200, after: 120 },
          alignment: AlignmentType.LEFT,
          children: [
            new TextRun({
              text: txt,
              bold: true,
              size: 32,
              font: 'Nirmala UI',
              color: '0F172A'
            })
          ]
        })
      );
    } else if (block.type === 'heading2') {
      numberedIdx = 0;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 160, after: 80 },
          children: [
            new TextRun({
              text: txt,
              bold: true,
              size: 26,
              font: 'Nirmala UI',
              color: '1E293B'
            })
          ]
        })
      );
    } else if (block.type === 'heading3') {
      numberedIdx = 0;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 120, after: 60 },
          children: [
            new TextRun({
              text: txt,
              bold: true,
              size: 24,
              font: 'Nirmala UI',
              color: '334155'
            })
          ]
        })
      );
    } else if (block.type === 'bullet') {
      numberedIdx = 0;
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: txt,
              size: 22,
              font: 'Nirmala UI',
              color: '1E293B'
            })
          ]
        })
      );
    } else if (block.type === 'numbered') {
      numberedIdx += 1;
      const cleanNumberText = /^\d+[.)]\s+/.test(txt) ? txt : `${numberedIdx}. ${txt}`;
      children.push(
        new Paragraph({
          indent: { left: 360 },
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: cleanNumberText,
              size: 22,
              font: 'Nirmala UI',
              color: '1E293B'
            })
          ]
        })
      );
    } else {
      numberedIdx = 0;
      children.push(
        new Paragraph({
          spacing: { after: 120, line: 276 },
          children: [
            new TextRun({
              text: txt,
              size: 22,
              font: 'Nirmala UI',
              color: '1E293B'
            })
          ]
        })
      );
    }
  }

  if (children.length === 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: '(কোনো লেখা পাওয়া যায়নি)',
            size: 22,
            font: 'Nirmala UI'
          })
        ]
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080,
              right: 1080,
              bottom: 1080,
              left: 1080
            }
          }
        },
        children
      }
    ]
  });

  const buffer = await Packer.toBuffer(doc);
  return {
    buffer,
    filename: `${cleanBaseName}.docx`,
    title: cleanBaseName,
    blockCount: blocks.length
  };
}

/**
 * Convert a PDF or Document Image buffer into a formatted Microsoft Word (.docx) Buffer
 */
export async function convertBufferToWordDocx(
  fileBuffer: Buffer,
  mimeType: string,
  originalFilename: string = 'document.pdf',
  customTitle?: string
): Promise<WordConversionResult> {
  const { title: extractedTitle, blocks } = await extractStructuredDocumentContent(
    fileBuffer,
    mimeType,
    originalFilename
  );

  return buildDocxFromBlocks(blocks, customTitle || extractedTitle || originalFilename || 'converted_document');
}

/**
 * Extract plain readable UTF-8 text from a PDF or Document Image via OCR
 */
export async function extractPlainTextViaOcr(
  fileBuffer: Buffer,
  mimeType: string,
  originalFilename: string = 'document.pdf',
  customTitle?: string
): Promise<{ title: string; text: string }> {
  const { title, blocks } = await extractStructuredDocumentContent(
    fileBuffer,
    mimeType,
    originalFilename
  );

  const lines: string[] = [];
  let numberedCounter = 0;
  for (const b of blocks) {
    if (!b) continue;
    if (b.type === 'table') {
      numberedCounter = 0;
      if (b.headers && b.headers.length > 0) lines.push(b.headers.join(' | '));
      for (const row of b.rows || []) {
        if (Array.isArray(row)) lines.push(row.join(' | '));
      }
      lines.push('');
      continue;
    }
    const t = (b.text || '').trim();
    if (!t) continue;
    if (b.type === 'numbered') {
      numberedCounter += 1;
      lines.push(/^\d+[.)]\s+/.test(t) ? t : `${numberedCounter}. ${t}`);
    } else if (b.type === 'bullet') {
      numberedCounter = 0;
      lines.push(`• ${t}`);
    } else {
      numberedCounter = 0;
      lines.push(t);
    }
  }

  return {
    title: customTitle || title || originalFilename.replace(/\.[^.]+$/, '') || 'Smriti_Document',
    text: lines.join('\n').trim()
  };
}
