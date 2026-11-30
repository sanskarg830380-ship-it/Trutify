import { createWorker } from 'tesseract.js';
import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

/**
 * Normalizes text extracted from images or documents.
 */
export const cleanExtractedText = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return '';
  return rawText
    .replace(/-- \d+ of \d+ --/g, '')
    .replace(/Page \d+ of \d+/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};

/**
 * Uses Gemini Multimodal Vision as an advanced fallback when standard OCR
 * struggles with distorted, stylized, or low-contrast text.
 */
const extractWithGeminiVision = async (buffer, mimeType) => {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY === 'your_gemini_api_key_here') {
    return null;
  }

  try {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    const base64Data = buffer.toString('base64');

    const prompt =
      'Transcribe all legible text from this image accurately and verbatim. ' +
      'Preserve headlines, body text, tweet contents, or subtitles exactly as written. ' +
      'Do not describe the visual elements or add commentary; output ONLY the transcribed text.';

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                data: base64Data,
                mimeType: mimeType || 'image/jpeg'
              }
            }
          ]
        }
      ],
      config: {
        temperature: 0.1
      }
    });

    const text = response.text?.trim();
    return text || null;
  } catch (err) {
    console.warn(`Gemini Vision fallback error: ${err.message}`);
    return null;
  }
};

/**
 * Extracts textual content from an image buffer using Tesseract OCR,
 * with automatic fallback to Gemini Multimodal Vision.
 *
 * @param {Buffer} buffer - Raw image bytes
 * @param {string} mimeType - Image MIME type (image/png, image/jpeg, etc.)
 * @returns {Promise<{ text: string, engine_used: string, confidence: number }>}
 */
export const extractTextFromImage = async (buffer, mimeType = 'image/jpeg') => {
  if (!buffer || buffer.length === 0) {
    return { text: '', engine_used: 'none', confidence: 0 };
  }

  let tesseractWorker = null;
  try {
    tesseractWorker = await createWorker('eng');
    const ret = await tesseractWorker.recognize(buffer);
    const ocrText = cleanExtractedText(ret.data?.text || '');
    const confidence = ret.data?.confidence || 0;

    // If Tesseract extracted meaningful text (confidence >= 50 and length > 15), return it
    if (ocrText.length > 15 && confidence >= 45) {
      return {
        text: ocrText,
        engine_used: 'tesseract',
        confidence: Math.round(confidence)
      };
    }

    // Otherwise, try Gemini Vision fallback for complex memes, watermarked or stylized images
    const visionText = await extractWithGeminiVision(buffer, mimeType);
    if (visionText && visionText.length > 5) {
      return {
        text: cleanExtractedText(visionText),
        engine_used: 'gemini-vision',
        confidence: 90
      };
    }

    // Return whatever Tesseract managed if vision fallback was unavailable
    return {
      text: ocrText,
      engine_used: 'tesseract',
      confidence: Math.round(confidence)
    };
  } catch (err) {
    console.warn(`Tesseract OCR error: ${err.message}. Attempting vision fallback...`);
    const visionText = await extractWithGeminiVision(buffer, mimeType);
    if (visionText) {
      return {
        text: cleanExtractedText(visionText),
        engine_used: 'gemini-vision',
        confidence: 85
      };
    }
    throw new Error(`Failed to extract text from image: ${err.message}`);
  } finally {
    if (tesseractWorker) {
      try {
        await tesseractWorker.terminate();
      } catch {
        // ignore cleanup error
      }
    }
  }
};
