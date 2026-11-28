import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

export class ClaimExtractionError extends Error {
  constructor(message, statusCode = 500, code = 'CLAIM_EXTRACTION_ERROR', details = null) {
    super(message);
    this.name = 'ClaimExtractionError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * System instruction directing Gemini to extract verifiable claims without editorial bias.
 */
const CLAIM_EXTRACTION_SYSTEM_INSTRUCTION = `
You are a senior factual claim extraction and NLP specialist for an automated misinformation verification platform named Trutify.
Your job is to analyze user-submitted raw text (which may be a viral post, news snippet, WhatsApp forward, or quote), isolate the factual assertions, and return structured JSON.

Rules:
1. Preserve the original meaning faithfully. Do not distort, soften, or alter the core premise.
2. Distinguish verifiable factual claims (statements that can be proven true or false via real-world evidence, statistics, public records, announcements) from pure personal opinions, subjective emotions, hyperbole, or greetings.
3. If the input contains NO verifiable factual claims (e.g., "I love rainy days", "Good morning everyone", "In my opinion chocolate is the best food"), set "has_verifiable_claims" to false and explain why in "reason_if_not_verifiable".
4. If verifiable factual claims exist:
   - Identify the primary central claim ("primary_claim").
   - Extract all sub-claims into "all_claims".
   - Extract mentioned named entities (people, organizations), dates/timeframes, and locations.
   - Generate 3-5 concise search queries ("search_keywords") optimized for fact-checking retrieval.
5. Output strict valid JSON matching the requested structure.
`;

const JSON_SCHEMA_PROMPT = `
Respond with ONLY a valid JSON object in this exact schema:
{
  "has_verifiable_claims": boolean,
  "primary_claim": string or null,
  "all_claims": [
    {
      "claim": string,
      "entities": string[],
      "dates": string[],
      "locations": string[],
      "verifiable": boolean
    }
  ],
  "reason_if_not_verifiable": string or null,
  "search_keywords": string[]
}
`;

/**
 * Extracts verifiable claims from unstructured text using Google Gemini.
 * @param {string} text Raw text input.
 * @param {Object} [options]
 * @param {string} [options.apiKey] Optional override API key.
 * @returns {Promise<Object>} Structured claim extraction result.
 */
export async function extractClaimsFromText(text, options = {}) {
  // Allow test generator injection for deterministic testing without external API calls
  if (options.generator) {
    return options.generator(text);
  }

  const apiKey = options.apiKey || env.GEMINI_API_KEY;

  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new ClaimExtractionError(
      'GEMINI_API_KEY is not configured. Please add a valid Gemini API key to backend/node-backend/.env to enable live AI claim extraction.',
      503,
      'API_KEY_MISSING'
    );
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const prompt = `
System Instruction:
${CLAIM_EXTRACTION_SYSTEM_INSTRUCTION}

${JSON_SCHEMA_PROMPT}

Analyze the following input text:
"""
${text}
"""
`;

    const modelsToTry = [
      'gemini-3.5-flash-lite',
      'gemini-flash-lite-latest',
      'gemini-3.8-flash'
    ];
    let lastError = null;
    let rawOutput = null;

    for (const model of modelsToTry) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            temperature: 0.1
          }
        });
        rawOutput = response.text?.trim();
        if (rawOutput) {
          break;
        }
      } catch (modelErr) {
        lastError = modelErr;
        // Continue to fallback model if 503 high demand or 404
        continue;
      }
    }

    if (!rawOutput) {
      throw new ClaimExtractionError(
        `Gemini Claim Extraction failed across fallback models: ${lastError?.message || 'Empty response'}`,
        502,
        'GEMINI_API_ERROR',
        lastError
      );
    }

    // Parse structured JSON
    let parsed;
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      // In case output contains markdown code fences
      const cleaned = rawOutput.replace(/```json/g, '').replace(/```/g, '').trim();
      parsed = JSON.parse(cleaned);
    }

    if (typeof parsed.has_verifiable_claims !== 'boolean') {
      throw new ClaimExtractionError(
        'AI output violated the required claim schema contract.',
        502,
        'MALFORMED_AI_RESPONSE',
        parsed
      );
    }

    return parsed;
  } catch (err) {
    if (err instanceof ClaimExtractionError) {
      throw err;
    }

    // Handle Gemini API errors (rate limits, network, quotas)
    throw new ClaimExtractionError(
      `Gemini Claim Extraction failed: ${err.message}`,
      502,
      'GEMINI_API_ERROR',
      err.cause || null
    );
  }
}
