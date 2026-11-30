import { env } from '../config/env.js';

export class PythonServiceError extends Error {
  constructor(message, statusCode = 502, code = 'PYTHON_SERVICE_ERROR', details = null) {
    super(message);
    this.name = 'PythonServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Sends an extracted claim to the Python FastAPI verification service.
 * @param {string} claim The factual claim to verify.
 * @param {string} [context] Optional additional context.
 * @param {number} [timeoutMs=30000] Request timeout in milliseconds.
 * @returns {Promise<Object>} The structured verification result from Python.
 */
export async function verifyClaimWithPythonService(claim, context = null, timeoutMs = 30000) {
  const url = `${env.PYTHON_SERVICE_URL}/api/verify`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ claim, context }),
      signal: controller.signal
    });

    clearTimeout(timeoutId);

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      if (response.status === 422) {
        throw new PythonServiceError(
          'Verification service rejected input schema.',
          422,
          'SCHEMA_VALIDATION_ERROR',
          data?.detail || null
        );
      }
      throw new PythonServiceError(
        `Verification service returned HTTP ${response.status}.`,
        response.status >= 500 ? 502 : response.status,
        'UPSTREAM_SERVICE_ERROR',
        data
      );
    }

    if (!data || !data.verdict) {
      throw new PythonServiceError(
        'Malformed verification response from Python service.',
        502,
        'INVALID_UPSTREAM_RESPONSE',
        data
      );
    }

    return data;
  } catch (err) {
    clearTimeout(timeoutId);

    if (err instanceof PythonServiceError) {
      throw err;
    }

    if (err.name === 'AbortError') {
      throw new PythonServiceError(
        `Verification service timed out after ${timeoutMs}ms.`,
        504,
        'SERVICE_TIMEOUT'
      );
    }

    if (err.cause?.code === 'ECONNREFUSED' || err.code === 'ECONNREFUSED') {
      throw new PythonServiceError(
        `Unable to connect to Python Verification Service at ${env.PYTHON_SERVICE_URL}. Is the service running?`,
        503,
        'SERVICE_UNAVAILABLE'
      );
    }

    throw new PythonServiceError(
      `Failed to communicate with verification service: ${err.message}`,
      502,
      'COMMUNICATION_ERROR',
      err.cause || null
    );
  }
}

/**
 * Checks connectivity and health of the Python FastAPI service.
 * @returns {Promise<Object>} Health status object.
 */
export async function checkPythonServiceHealth(timeoutMs = 5000) {
  const url = `${env.PYTHON_SERVICE_URL}/health`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);
    if (!res.ok) {
      return { status: 'unhealthy', statusCode: res.status };
    }
    const data = await res.json();
    return { status: 'healthy', data };
  } catch (err) {
    clearTimeout(timeoutId);
    return {
      status: 'unreachable',
      error: err.cause?.code || err.name || err.message
    };
  }
}
