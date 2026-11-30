import { createRequire } from 'module';
import { cleanExtractedText } from './ocrService.js';

const require = createRequire(import.meta.url);
const pdfParseModule = require('pdf-parse');

/**
 * Extracts digital text content from a PDF document buffer.
 *
 * @param {Buffer} buffer - Raw PDF bytes
 * @returns {Promise<{ text: string, num_pages: number, info: object }>}
 */
export const extractTextFromPdf = async (buffer) => {
  if (!buffer || buffer.length === 0) {
    return { text: '', num_pages: 0, info: {} };
  }

  try {
    let rawText = '';
    let numPages = 1;
    let info = {};

    // Support both function-based (v1) and class-based (v2) pdf-parse signatures
    if (typeof pdfParseModule === 'function') {
      const parsed = await pdfParseModule(buffer);
      rawText = parsed.text || '';
      numPages = parsed.numpages || 1;
      info = parsed.info || {};
    } else if (pdfParseModule.PDFParse) {
      const parser = new pdfParseModule.PDFParse({ data: buffer });
      await parser.load();
      const textResult = await parser.getText();
      rawText = typeof textResult === 'string' ? textResult : (textResult?.text || '');
      const docInfo = await parser.getInfo().catch(() => ({}));
      numPages = parser.doc?.numPages || 1;
      info = docInfo || {};
      if (typeof parser.destroy === 'function') {
        parser.destroy().catch(() => {});
      }
    } else {
      throw new Error('Unsupported pdf-parse module structure.');
    }

    const cleanedText = cleanExtractedText(rawText);

    return {
      text: cleanedText,
      num_pages: numPages,
      info
    };
  } catch (err) {
    throw new Error(`PDF text extraction failed: ${err.message}`);
  }
};
