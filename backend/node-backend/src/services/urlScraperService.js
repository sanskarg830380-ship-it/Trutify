import * as cheerio from 'cheerio';
import { validateUrlSafety } from '../utils/ssrfGuard.js';

const DEFAULT_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 3;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Extracts structured article information from raw HTML using Cheerio.
 *
 * @param {string} html Raw HTML markup
 * @param {string} pageUrl The source URL of the page
 * @returns {object} Extracted article metadata and cleaned body text
 */
export function extractArticleFromHtml(html, pageUrl = '') {
  const $ = cheerio.load(html);

  // 1. Remove non-content and noisy elements
  $(
    'script, style, noscript, nav, footer, header, aside, svg, iframe, form, button, ' +
      '.ad, .ads, .advertisement, .social-share, .cookie-banner, .popup, .comment, .comments, ' +
      '.newsletter-signup, .related-articles, #nav, #footer, #header'
  ).remove();

  // 2. Extract metadata
  const title = (
    $('meta[property="og:title"]').attr('content') ||
    $('meta[name="twitter:title"]').attr('content') ||
    $('title').text() ||
    $('h1').first().text() ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  let siteName = $('meta[property="og:site_name"]').attr('content') || '';
  if (!siteName && pageUrl) {
    try {
      siteName = new URL(pageUrl).hostname;
    } catch {
      siteName = '';
    }
  }

  const author = (
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    $('.author, .byline, [rel="author"]').first().text() ||
    null
  );

  const publishedDate = (
    $('meta[property="article:published_time"]').attr('content') ||
    $('meta[name="pubdate"]').attr('content') ||
    $('meta[name="publish-date"]').attr('content') ||
    $('time[datetime]').first().attr('datetime') ||
    $('time').first().text() ||
    null
  );

  const description = (
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  // 3. Extract article body text
  const mainSelectors = [
    'article',
    'main',
    '[role="main"]',
    '.article-body',
    '.article-content',
    '.story-body',
    '.post-content',
    '#article-body',
    '.entry-content',
    '.content__article-body'
  ];

  let selectedContainer = null;
  for (const selector of mainSelectors) {
    const el = $(selector);
    if (el.length > 0 && el.text().trim().length > 100) {
      selectedContainer = el.first();
      break;
    }
  }

  const target = selectedContainer || $('body');

  // Extract text from paragraphs within target
  const paragraphs = [];
  target.find('p').each((_, elem) => {
    const pText = $(elem).text().replace(/\s+/g, ' ').trim();
    // Exclude very short snippets (e.g. copyright, single word links)
    if (pText.length > 25) {
      paragraphs.push(pText);
    }
  });

  let articleText = '';
  if (paragraphs.length > 0) {
    articleText = paragraphs.join('\n\n');
  } else {
    // Fallback if content was not wrapped in <p> tags
    articleText = target
      .text()
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter((line) => line.length > 25)
      .join('\n\n');
  }

  const wordCount = articleText.length > 0 ? articleText.split(/\s+/).length : 0;

  return {
    url: pageUrl,
    title,
    site_name: siteName,
    author: author ? author.replace(/\s+/g, ' ').trim() : null,
    published_date: publishedDate ? publishedDate.trim() : null,
    description,
    text: articleText,
    word_count: wordCount,
    character_count: articleText.length
  };
}

/**
 * Safely fetches and extracts news article content from a remote URL.
 * Enforces SSRF defense on all initial and redirected URLs, sets timeouts, and validates content types.
 *
 * @param {string} targetUrl The target URL to fetch and scrape
 * @param {object} options Optional configuration (timeoutMs, customFetch)
 * @returns {Promise<object>} Parsed article object
 */
export async function scrapeArticleFromUrl(targetUrl, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetch || fetch;

  let currentUrl = targetUrl;
  let redirectsCount = 0;
  let response = null;

  while (redirectsCount <= MAX_REDIRECTS) {
    // 1. SSRF Safety Verification
    await validateUrlSafety(currentUrl, options);

    // 2. Execute safe fetch with timeout
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual', // Manually intercept redirects to validate each step against SSRF
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 TrutifyBot/1.0',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      });
    } catch (err) {
      clearTimeout(timer);
      if (err.name === 'AbortError') {
        const timeoutError = new Error(`Request to "${currentUrl}" timed out after ${timeoutMs}ms.`);
        timeoutError.code = 'FETCH_TIMEOUT';
        throw timeoutError;
      }
      const fetchError = new Error(`Failed to fetch URL "${currentUrl}": ${err.message}`);
      fetchError.code = 'FETCH_ERROR';
      throw fetchError;
    } finally {
      clearTimeout(timer);
    }

    // 3. Handle redirects securely
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) {
        const error = new Error(`Redirect status ${response.status} returned without a Location header.`);
        error.code = 'INVALID_REDIRECT';
        throw error;
      }

      // Resolve relative redirect locations against current URL
      currentUrl = new URL(location, currentUrl).toString();
      redirectsCount++;

      if (redirectsCount > MAX_REDIRECTS) {
        const error = new Error(`Exceeded maximum allowed redirects (${MAX_REDIRECTS}).`);
        error.code = 'MAX_REDIRECTS_EXCEEDED';
        throw error;
      }
      continue;
    }

    break;
  }

  // 4. Verify HTTP status
  if (!response.ok) {
    const httpError = new Error(`Remote server responded with HTTP status ${response.status} (${response.statusText}).`);
    httpError.code = 'HTTP_ERROR';
    httpError.status = response.status;
    throw httpError;
  }

  // 5. Verify Content-Type is HTML
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isHtml =
    contentType.includes('text/html') ||
    contentType.includes('application/xhtml+xml') ||
    contentType.includes('text/plain');

  if (!isHtml) {
    const typeError = new Error(
      `Unsupported Content-Type "${contentType}". Trutify URL verification only parses HTML articles.`
    );
    typeError.code = 'UNSUPPORTED_CONTENT_TYPE';
    throw typeError;
  }

  // 6. Read response body with size guard
  const html = await response.text();
  if (html.length > MAX_RESPONSE_BYTES) {
    const sizeError = new Error(`Page size exceeds maximum permitted limit (${MAX_RESPONSE_BYTES / (1024 * 1024)} MB).`);
    sizeError.code = 'PAYLOAD_TOO_LARGE';
    throw sizeError;
  }

  // 7. Parse and clean article
  return extractArticleFromHtml(html, currentUrl);
}
