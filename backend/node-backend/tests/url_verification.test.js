import { isPrivateIp, isPrivateIPv4, isPrivateIPv6, validateUrlSafety } from '../src/utils/ssrfGuard.js';
import { extractArticleFromHtml, scrapeArticleFromUrl } from '../src/services/urlScraperService.js';
import { validateUrlVerifyRequest, urlVerifySchema } from '../src/validators/urlValidator.js';
import { verifyUrl } from '../src/controllers/urlVerifyController.js';

function createMockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function runUrlVerificationTests() {
  console.log('🧪 Starting Phase 13: URL Verification & SSRF Defense Tests...\n');

  let passed = 0;
  let failed = 0;

  const assert = (condition, testName) => {
    if (condition) {
      console.log(`  ✅ PASS: ${testName}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${testName}`);
      failed++;
    }
  };

  try {
    // ----------------------------------------------------
    // Test Category 1: SSRF Guard IP Checking Unit Tests
    // ----------------------------------------------------
    console.log('--- Step 1: Testing SSRF IP Range Detectors ---');

    // IPv4 Checks
    assert(isPrivateIPv4('127.0.0.1') === true, 'Blocks IPv4 loopback 127.0.0.1');
    assert(isPrivateIPv4('127.255.0.1') === true, 'Blocks full 127.0.0.0/8 loopback block');
    assert(isPrivateIPv4('169.254.169.254') === true, 'Blocks AWS/cloud metadata IP 169.254.169.254');
    assert(isPrivateIPv4('10.0.1.5') === true, 'Blocks private class A 10.0.0.0/8');
    assert(isPrivateIPv4('172.20.10.2') === true, 'Blocks private class B 172.16.0.0/12');
    assert(isPrivateIPv4('192.168.1.1') === true, 'Blocks private class C 192.168.0.0/16');
    assert(isPrivateIPv4('0.0.0.0') === true, 'Blocks 0.0.0.0/8');
    assert(isPrivateIPv4('8.8.8.8') === false, 'Allows public Google DNS IP 8.8.8.8');
    assert(isPrivateIPv4('1.1.1.1') === false, 'Allows public Cloudflare DNS IP 1.1.1.1');

    // IPv6 Checks
    assert(isPrivateIPv6('::1') === true, 'Blocks IPv6 loopback ::1');
    assert(isPrivateIPv6('::') === true, 'Blocks IPv6 unspecified ::');
    assert(isPrivateIPv6('::ffff:127.0.0.1') === true, 'Blocks IPv4-mapped IPv6 loopback');
    assert(isPrivateIPv6('::ffff:169.254.169.254') === true, 'Blocks IPv4-mapped IPv6 metadata');
    assert(isPrivateIPv6('fc00:1234::1') === true, 'Blocks unique local address fc00::/7');
    assert(isPrivateIPv6('fe80::1') === true, 'Blocks link-local address fe80::/10');

    // ----------------------------------------------------
    // Test Category 2: URL Safety Validation (SSRF Guard)
    // ----------------------------------------------------
    console.log('\n--- Step 2: Testing validateUrlSafety Guard ---');

    // Reject non-http protocols
    let caughtProtocol = false;
    try {
      await validateUrlSafety('ftp://example.com/file.txt');
    } catch (e) {
      caughtProtocol = e.code === 'FORBIDDEN_PROTOCOL';
    }
    assert(caughtProtocol, 'Rejects ftp: protocol with FORBIDDEN_PROTOCOL');

    let caughtFileProtocol = false;
    try {
      await validateUrlSafety('file:///etc/passwd');
    } catch (e) {
      caughtFileProtocol = e.code === 'FORBIDDEN_PROTOCOL';
    }
    assert(caughtFileProtocol, 'Rejects file:/// protocol with FORBIDDEN_PROTOCOL');

    // Reject embedded basic auth credentials
    let caughtCreds = false;
    try {
      await validateUrlSafety('http://admin:secret@example.com/news');
    } catch (e) {
      caughtCreds = e.code === 'SSRF_CREDENTIALS_DISALLOWED';
    }
    assert(caughtCreds, 'Rejects URLs containing user/password credentials');

    // Reject localhost
    let caughtLocalhost = false;
    try {
      await validateUrlSafety('http://localhost:5000/api/health');
    } catch (e) {
      caughtLocalhost = e.code === 'SSRF_BLOCKED';
    }
    assert(caughtLocalhost, 'Blocks hostname localhost');

    // Reject 127.0.0.1
    let caughtLoopback = false;
    try {
      await validateUrlSafety('http://127.0.0.1:8000/api/verify');
    } catch (e) {
      caughtLoopback = e.code === 'SSRF_BLOCKED';
    }
    assert(caughtLoopback, 'Blocks IP literal 127.0.0.1');

    // Reject Cloud metadata IP
    let caughtMetadata = false;
    try {
      await validateUrlSafety('http://169.254.169.254/latest/meta-data/');
    } catch (e) {
      caughtMetadata = e.code === 'SSRF_BLOCKED';
    }
    assert(caughtMetadata, 'Blocks AWS/cloud metadata address 169.254.169.254');

    // ----------------------------------------------------
    // Test Category 3: HTML Article Parsing with Cheerio
    // ----------------------------------------------------
    console.log('\n--- Step 3: Testing Cheerio HTML Article Parser ---');

    const sampleHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Breaking News: Breakthrough in Fusion Energy</title>
          <meta property="og:title" content="Scientists Achieve Net Energy Gain in Nuclear Fusion" />
          <meta property="og:site_name" content="Global Science Daily" />
          <meta name="author" content="Dr. Jane Doe" />
          <meta property="article:published_time" content="2026-11-19T10:00:00Z" />
          <style>.ad { color: red; }</style>
          <script>console.log("analytics");</script>
        </head>
        <body>
          <nav><a>Home</a><a>About</a></nav>
          <div class="ad">Buy our sponsored product now!</div>
          <article>
            <h1>Scientists Achieve Net Energy Gain in Nuclear Fusion</h1>
            <p>Researchers at the National Ignition Facility announced today that they have produced more energy from fusion than laser energy used.</p>
            <p>The landmark experiment produced 3.15 megajoules of energy after absorbing 2.05 megajoules from the laser array.</p>
          </article>
          <footer>Copyright 2026 Global Science Daily</footer>
        </body>
      </html>
    `;

    const parsed = extractArticleFromHtml(sampleHtml, 'https://globalsciencedaily.example.com/fusion-news');
    assert(
      parsed.title === 'Scientists Achieve Net Energy Gain in Nuclear Fusion',
      'Prefers og:title over plain title'
    );
    assert(parsed.site_name === 'Global Science Daily', 'Extracts og:site_name correctly');
    assert(parsed.author === 'Dr. Jane Doe', 'Extracts article author correctly');
    assert(parsed.published_date === '2026-11-19T10:00:00Z', 'Extracts article published_date');
    assert(
      !parsed.text.includes('Buy our sponsored product now!'),
      'Strips advertisement content from extracted article'
    );
    assert(!parsed.text.includes('analytics'), 'Strips JavaScript code from extracted article');
    assert(!parsed.text.includes('Copyright 2026'), 'Strips footer boilerplate');
    assert(
      parsed.text.includes('National Ignition Facility') && parsed.text.includes('3.15 megajoules'),
      'Extracts core article paragraphs intact'
    );
    assert(parsed.word_count > 20, 'Calculates word count of extracted text');

    // ----------------------------------------------------
    // Test Category 4: Validation Middleware (Zod)
    // ----------------------------------------------------
    console.log('\n--- Step 4: Testing validateUrlVerifyRequest Middleware ---');

    // 4.1 Missing URL body
    const reqMissing = { body: {} };
    const resMissing = createMockResponse();
    let nextCalledMissing = false;
    validateUrlVerifyRequest(reqMissing, resMissing, () => {
      nextCalledMissing = true;
    });
    assert(resMissing.statusCode === 422, 'Rejects missing URL with HTTP 422');
    assert(
      resMissing.body?.error?.code === 'VALIDATION_ERROR',
      'Returns VALIDATION_ERROR code for missing URL'
    );
    assert(!nextCalledMissing, 'Does not call next() when body is invalid');

    // 4.2 Malformed URL
    const reqMalformed = { body: { url: 'not-a-valid-url' } };
    const resMalformed = createMockResponse();
    validateUrlVerifyRequest(reqMalformed, resMalformed, () => {});
    assert(resMalformed.statusCode === 422, 'Rejects malformed URL with HTTP 422');

    // 4.3 Non-HTTP protocol
    const reqFtp = { body: { url: 'ftp://files.example.com/news.html' } };
    const resFtp = createMockResponse();
    validateUrlVerifyRequest(reqFtp, resFtp, () => {});
    assert(resFtp.statusCode === 422, 'Rejects non-HTTP scheme with HTTP 422');

    // 4.4 Valid URL passes middleware
    const reqValid = { body: { url: 'https://reuters.com/world/news-article-1234', auto_verify: false } };
    const resValid = createMockResponse();
    let nextCalledValid = false;
    validateUrlVerifyRequest(reqValid, resValid, () => {
      nextCalledValid = true;
    });
    assert(nextCalledValid === true, 'Calls next() for valid URL');
    assert(reqValid.validatedBody?.url === 'https://reuters.com/world/news-article-1234', 'Attaches validatedBody to request');

    // ----------------------------------------------------
    // Test Category 5: SSRF Defense via Controller (HTTP 403)
    // ----------------------------------------------------
    console.log('\n--- Step 5: Testing Controller SSRF Defense Interception ---');

    // Localhost block
    const reqSsrfLocalhost = { validatedBody: { url: 'http://localhost:5000/api/health' } };
    const resSsrfLocalhost = createMockResponse();
    await verifyUrl(reqSsrfLocalhost, resSsrfLocalhost, () => {});
    assert(resSsrfLocalhost.statusCode === 403, 'Controller blocks localhost with HTTP 403');
    assert(
      resSsrfLocalhost.body?.error?.code === 'SSRF_BLOCKED',
      'Returns code SSRF_BLOCKED for localhost'
    );

    // AWS Metadata block
    const reqSsrfMetadata = { validatedBody: { url: 'http://169.254.169.254/latest/meta-data/' } };
    const resSsrfMetadata = createMockResponse();
    await verifyUrl(reqSsrfMetadata, resSsrfMetadata, () => {});
    assert(resSsrfMetadata.statusCode === 403, 'Controller blocks AWS metadata IP with HTTP 403');
    assert(
      resSsrfMetadata.body?.error?.code === 'SSRF_BLOCKED',
      'Returns code SSRF_BLOCKED for cloud metadata'
    );

    // Private LAN IP block
    const reqSsrfPrivate = { validatedBody: { url: 'http://192.168.1.100/router-config' } };
    const resSsrfPrivate = createMockResponse();
    await verifyUrl(reqSsrfPrivate, resSsrfPrivate, () => {});
    assert(resSsrfPrivate.statusCode === 403, 'Controller blocks private LAN IP with HTTP 403');
    assert(
      resSsrfPrivate.body?.error?.code === 'SSRF_BLOCKED',
      'Returns code SSRF_BLOCKED for 192.168.x.x'
    );

    // ----------------------------------------------------
    // Test Category 6: Safe Remote Fetching & Redirect Handling
    // ----------------------------------------------------
    console.log('\n--- Step 6: Testing Scraper Service with Mocked Fetch ---');

    // Mock fetch that returns sample news article
    const mockFetch = async () => {
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          'content-type': 'text/html; charset=utf-8'
        }),
        text: async () => sampleHtml
      };
    };

    const mockPublicDns = async () => [{ address: '93.184.216.34' }];

    const scraped = await scrapeArticleFromUrl('https://example.com/article', {
      fetch: mockFetch,
      dnsLookup: mockPublicDns
    });
    assert(
      scraped.title === 'Scientists Achieve Net Energy Gain in Nuclear Fusion',
      'Mock fetch scrapes title'
    );
    assert(scraped.word_count > 0, 'Mock fetch scrapes content');

    // Test redirect to private IP is caught
    const mockRedirectToPrivate = async () => {
      return {
        ok: false,
        status: 302,
        headers: new Headers({
          location: 'http://169.254.169.254/secret'
        })
      };
    };

    let caughtRedirectSsrf = false;
    try {
      await scrapeArticleFromUrl('https://example.com/redirect', {
        fetch: mockRedirectToPrivate,
        dnsLookup: mockPublicDns
      });
    } catch (e) {
      caughtRedirectSsrf = e.code === 'SSRF_BLOCKED';
    }
    assert(caughtRedirectSsrf, 'Catches and blocks SSRF when redirecting to a private IP');

  } catch (err) {
    console.error(`💥 Unexpected test failure: ${err.message}`, err);
    failed++;
  }

  console.log('\n====================================================');
  console.log(`📊 Phase 13 Test Summary: ${passed} passed, ${failed} failed`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runUrlVerificationTests();
