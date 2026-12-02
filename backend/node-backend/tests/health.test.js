import app from '../src/app.js';

async function runTests() {
  console.log('🧪 Starting Node.js API Gateway Health & Middleware Tests...\n');

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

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
    // Test 1: Root endpoint
    const rootRes = await fetch(`${baseUrl}/`);
    const rootData = await rootRes.json();
    assert(rootRes.status === 200, 'Root endpoint returns HTTP 200');
    assert(rootData.name === 'Trutify API Gateway', 'Root endpoint returns correct app name');

    // Test 2: Health check endpoint
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthData = await healthRes.json();
    const pythonStatus = healthData.data.dependencies.pythonVerificationService.status;
    const isHealthy = pythonStatus === 'healthy';
    assert(
      healthRes.status === (isHealthy ? 200 : 207),
      'Health endpoint status reflects Python service availability'
    );
    assert(healthData.success === true, 'Health response indicates success: true');
    assert(
      healthData.data.status === (isHealthy ? 'healthy' : 'degraded'),
      'Health status reflects Python service availability'
    );
    assert(typeof healthData.data.uptime === 'number', 'Uptime is returned as a number');

    // Test 3: 404 Route Not Found handling
    const notFoundRes = await fetch(`${baseUrl}/api/non-existent-route`);
    const notFoundData = await notFoundRes.json();
    assert(notFoundRes.status === 404, 'Unknown endpoint returns HTTP 404');
    assert(notFoundData.error.code === 'ROUTE_NOT_FOUND', '404 handler returns ROUTE_NOT_FOUND code');

    // Test 4: Malformed JSON handling
    const malformedRes = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken json'
    });
    const malformedData = await malformedRes.json();
    assert(malformedRes.status === 400, 'Malformed JSON payload returns HTTP 400');
    assert(malformedData.error.code === 'INVALID_JSON', 'Malformed JSON returns INVALID_JSON code');

    console.log(`\n=========================================`);
    console.log(`Total Passed: ${passed} | Failed: ${failed}`);
    console.log(`=========================================`);

  } catch (err) {
    console.error('Fatal test error:', err);
    failed++;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  if (failed > 0) process.exitCode = 1;
}

runTests();
