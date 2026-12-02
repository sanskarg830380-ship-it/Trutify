import app from '../src/app.js';
import { extractTextFromPdf } from '../src/services/pdfService.js';
import { cleanExtractedText, extractTextFromImage } from '../src/services/ocrService.js';

// Helper to generate a valid minimal PDF buffer for testing
function createTestPdf(text) {
  const content = `BT /F1 12 Tf 72 712 Td (${text}) Tj ET`;
  const stream = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj ${stream} endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000261 00000 n 
0000000341 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
425
%%EOF`;
  return Buffer.from(pdf, 'utf-8');
}

async function runFileVerificationTests() {
  console.log('🧪 Starting Phase 12: Image OCR & PDF Processing Tests...\n');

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
    // Test 1: Service Unit Test - Clean Text Utility
    console.log('--- Step 1: Testing Text Normalization & Cleaners ---');
    const dirty = 'Line 1\r\n\r\n\r\n\r\nLine 2   ';
    const cleaned = cleanExtractedText(dirty);
    assert(cleaned === 'Line 1\n\nLine 2', 'cleanExtractedText collapses excessive newlines and trims');

    // Test 2: Service Unit Test - PDF Text Extraction
    console.log('\n--- Step 2: Testing PDF Text Extraction Engine ---');
    const sampleClaimText = 'The government officially approved the new public health directive in Geneva.';
    const pdfBuffer = createTestPdf(sampleClaimText);
    const pdfResult = await extractTextFromPdf(pdfBuffer);
    assert(pdfResult.text.includes(sampleClaimText), 'extractTextFromPdf extracts digital text stream accurately');
    assert(pdfResult.num_pages >= 1, 'PDF page count is recognized correctly');

    // Test 3: Service Unit Test - Image OCR Service Empty Buffer Handling
    console.log('\n--- Step 3: Testing OCR Service Bounds ---');
    const emptyOcr = await extractTextFromImage(Buffer.from([]));
    assert(emptyOcr.text === '', 'extractTextFromImage handles empty buffer safely');

    // Test 4: Endpoint Validation - Missing File Upload
    console.log('\n--- Step 4: Testing Upload Middleware Validation ---');
    const missingFileRes = await fetch(`${baseUrl}/api/verify/file`, {
      method: 'POST'
    });
    const missingFileData = await missingFileRes.json();
    assert(missingFileRes.status === 422, 'POST /api/verify/file rejects missing file with HTTP 422');
    assert(missingFileData.error.code === 'MISSING_FILE_PAYLOAD', 'Returns MISSING_FILE_PAYLOAD code');

    // Test 5: Endpoint Validation - Unsupported MIME Type (.txt instead of PDF/Image)
    const textFormData = new FormData();
    const txtBlob = new Blob(['Plain text document content'], { type: 'text/plain' });
    textFormData.append('file', txtBlob, 'notes.txt');

    const unsupportedRes = await fetch(`${baseUrl}/api/verify/file`, {
      method: 'POST',
      body: textFormData
    });
    const unsupportedData = await unsupportedRes.json();
    assert(unsupportedRes.status === 422, 'Rejects unsupported MIME type (text/plain) with HTTP 422');
    assert(unsupportedData.error.code === 'UNSUPPORTED_FILE_TYPE', 'Returns UNSUPPORTED_FILE_TYPE code');

    // Test 6: Endpoint Validation - Blank / Unextractable Document
    const blankPdfBuffer = createTestPdf('     ');
    const blankFormData = new FormData();
    const blankBlob = new Blob([blankPdfBuffer], { type: 'application/pdf' });
    blankFormData.append('file', blankBlob, 'blank.pdf');

    const blankRes = await fetch(`${baseUrl}/api/verify/file`, {
      method: 'POST',
      body: blankFormData
    });
    const blankData = await blankRes.json();
    assert(blankRes.status === 422, 'Rejects unextractable or blank documents with HTTP 422');
    assert(blankData.error.code === 'UNEXTRACTABLE_TEXT', 'Returns UNEXTRACTABLE_TEXT code');

    // Test 7: End-to-End Multimodal PDF Verification (with auto_verify=false)
    console.log('\n--- Step 5: Testing End-to-End PDF Verification Pipeline ---');
    const validPdfBuffer = createTestPdf('The United Nations was established in 1945 following World War II.');
    const validFormData = new FormData();
    const validBlob = new Blob([validPdfBuffer], { type: 'application/pdf' });
    validFormData.append('file', validBlob, 'un_charter.pdf');
    validFormData.append('auto_verify', 'false');

    const validRes = await fetch(`${baseUrl}/api/verify/file`, {
      method: 'POST',
      body: validFormData
    });
    const validData = await validRes.json();

    if (!process.env.GEMINI_API_KEY) {
      assert(
        validRes.status === 503 && validData.error.code === 'API_KEY_MISSING',
        'Valid PDF reports the missing Gemini API key after text extraction'
      );
    } else {
      assert(validRes.status === 200, 'POST /api/verify/file returns HTTP 200 for valid PDF');
      assert(validData.success === true, 'Response indicates success: true');
      assert(validData.file.mimetype === 'application/pdf', 'File mimetype is preserved');
      assert(validData.file.original_name === 'un_charter.pdf', 'Original filename is preserved');
      assert(validData.extracted_text.includes('United Nations was established in 1945'), 'Extracted text matches uploaded document');
      assert(validData.extraction !== undefined, 'Claim extraction was performed on document text');
    }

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

runFileVerificationTests();
