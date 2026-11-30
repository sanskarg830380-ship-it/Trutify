import app from '../src/app.js';
import { Verification } from '../src/models/Verification.js';
import { saveVerification, getVerifications } from '../src/services/historyService.js';
import { getDatabaseStatus } from '../src/config/database.js';

async function runHistoryTests() {
  console.log('🧪 Starting Phase 11: MongoDB & History Persistence Tests...\n');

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
    // Test 1: Model Schema Definition Contract
    console.log('--- Step 1: Testing Verification Model Schema ---');
    const sampleRecord = new Verification({
      original_input: 'NASA announces Earth will lose gravity tomorrow.',
      input_type: 'CLAIM',
      primary_claim: 'Earth will lose gravity tomorrow.',
      verdict: 'FALSE',
      confidence: 94,
      summary: 'NASA scientists confirmed this is a viral hoax.',
      explanation: 'No scientific agency supports this claim.',
      supporting_evidence: [],
      contradicting_evidence: [
        {
          source_name: 'reuters.com',
          title: 'Fact Check: Gravity Hoax Debunked',
          url: 'https://reuters.com/fact-check',
          content: 'Planetary gravity cannot fluctuate.',
          relevance_score: 0.95,
          evidence_relationship: 'CONTRADICTS'
        }
      ],
      sources: ['reuters.com'],
      processing_status: 'COMPLETED'
    });

    const validationError = sampleRecord.validateSync();
    assert(!validationError, 'Mongoose Verification schema validates a complete record correctly');
    assert(sampleRecord.verdict === 'FALSE', 'Schema accepts valid VerdictEnum values');
    assert(sampleRecord.input_type === 'CLAIM', 'Schema accepts valid input_type');
    assert(sampleRecord.confidence === 94, 'Schema accepts numerical confidence');

    // Test 2: Invalid Model Schema Validation
    const invalidRecord = new Verification({
      original_input: '',
      primary_claim: '',
      verdict: 'INVALID_VERDICT'
    });
    const invalidError = invalidRecord.validateSync();
    assert(invalidError !== undefined, 'Mongoose rejects invalid verdict enum and empty required fields');

    // Test 3: Safe Persistence when Database is Offline
    console.log('\n--- Step 2: Testing Safe Degradation for History Service ---');
    const dbStatus = getDatabaseStatus();
    assert(['connected', 'disconnected', 'connecting'].includes(dbStatus), 'getDatabaseStatus returns valid state');

    // Test saveVerification doesn't crash when DB is offline or connected
    const saveResult = await saveVerification({
      original_input: 'Test claim',
      input_type: 'CLAIM',
      primary_claim: 'Test claim',
      verdict: 'UNVERIFIED',
      confidence: 30
    });
    assert(saveResult === null || saveResult._id !== undefined, 'saveVerification fails gracefully or saves without throwing');

    // Test 4: GET /api/history endpoint
    console.log('\n--- Step 3: Testing GET /api/history Endpoints ---');
    const historyRes = await fetch(`${baseUrl}/api/history`);
    const historyData = await historyRes.json();

    assert(historyRes.status === 200, 'GET /api/history returns HTTP 200');
    assert(historyData.success === true, 'Response indicates success: true');
    assert(Array.isArray(historyData.data), 'History data is returned as an array');
    assert(historyData.pagination !== undefined, 'Response includes pagination metadata');
    assert(historyData.pagination.page === 1, 'Default page is 1');
    assert(historyData.pagination.limit === 10, 'Default limit is 10');
    assert('database_status' in historyData, 'Response communicates database connection status');

    // Test 5: Pagination Query Parameters
    const paginatedRes = await fetch(`${baseUrl}/api/history?page=2&limit=5&verdict=FALSE&input_type=CLAIM`);
    const paginatedData = await paginatedRes.json();
    assert(paginatedRes.status === 200, 'GET /api/history with filters returns HTTP 200');
    assert(paginatedData.pagination.page === 2, 'Query parameter page is respected');
    assert(paginatedData.pagination.limit === 5, 'Query parameter limit is respected');

    // Test 6: GET /api/history/:id with non-existent ID
    console.log('\n--- Step 4: Testing Single Record & Deletion Endpoints ---');
    const nonExistentId = '654321654321654321654321';
    const singleRes = await fetch(`${baseUrl}/api/history/${nonExistentId}`);
    const singleData = await singleRes.json();
    assert(singleRes.status === 404, 'GET /api/history/:id returns HTTP 404 for non-existent record');
    assert(singleData.error.code === 'RECORD_NOT_FOUND', 'Error code is RECORD_NOT_FOUND');

    // Test 7: DELETE /api/history/:id with non-existent ID
    const deleteRes = await fetch(`${baseUrl}/api/history/${nonExistentId}`, {
      method: 'DELETE'
    });
    const deleteData = await deleteRes.json();
    assert(deleteRes.status === 404, 'DELETE /api/history/:id returns HTTP 404 for non-existent record');
    assert(deleteData.error.code === 'RECORD_NOT_FOUND', 'Error code is RECORD_NOT_FOUND');

    console.log(`\n=========================================`);
    console.log(`Total Passed: ${passed} | Failed: ${failed}`);
    console.log(`=========================================`);

    if (failed > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error('Fatal test error:', err);
    process.exit(1);
  } finally {
    server.close();
  }
}

runHistoryTests();
