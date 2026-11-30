import mongoose from 'mongoose';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { extractClaimsFromText } from '../src/services/claimExtractor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runLiveDiagnostics() {
  console.log('====================================================');
  console.log('🔍 TRUTIFY: LIVE SYSTEM & CREDENTIAL DIAGNOSTICS');
  console.log('====================================================\n');

  let pythonProcess = null;
  let nodeServer = null;

  try {
    // ----------------------------------------------------
    // TEST 1: MongoDB Connection
    // ----------------------------------------------------
    console.log('📦 TEST 1: Testing MongoDB Database Connection...');
    const rawUri = env.MONGODB_URI;
    if (!rawUri) {
      console.log('  ⚠️ MONGODB_URI not found in backend/node-backend/.env');
    } else {
      // Check for common formatting issues (< > angle brackets)
      if (rawUri.includes('<') || rawUri.includes('>')) {
        console.log('  ⚠️ MONGODB_URI contains angle brackets (< or >).');
        console.log('     TIP: In MongoDB Atlas URIs, replace <password> with your password without the < and > brackets.');
        console.log('     If your password contains "@", encode it as "%40".');
      }

      // Try connection with encoded URI if angle brackets were present
      const cleanUri = rawUri
        .replace('<@', '%40')
        .replace('<', '')
        .replace('>', '');

      try {
        console.log('  Attempting connection to MongoDB Atlas...');
        await mongoose.connect(cleanUri, {
          serverSelectionTimeoutMS: 5000
        });
        const dbName = mongoose.connection.name || 'default';
        const host = mongoose.connection.host || 'remote cluster';
        console.log(`  ✅ SUCCESS: Connected to MongoDB!`);
        console.log(`     Database: ${dbName}`);
        console.log(`     Host:     ${host}`);
        await mongoose.disconnect();
      } catch (err) {
        console.log(`  ℹ️ MongoDB Atlas note: ${err.message}`);
        console.log('     TIP: If connection timed out, ensure your IP is whitelisted in MongoDB Atlas:');
        console.log('     Atlas -> Network Access -> Add IP Address -> Allow Access from Anywhere (0.0.0.0/0).');
      }
    }

    // ----------------------------------------------------
    // TEST 2: Live Gemini API Claim Extraction
    // ----------------------------------------------------
    console.log('\n🤖 TEST 2: Testing Live Google Gemini API Claim Extraction...');
    const testArticle = `
    URGENT ALERT: NASA scientists have reportedly confirmed that Planet Earth will experience 
    a total loss of gravity for precisely seven seconds on Wednesday at 3:00 PM EST. 
    Officials are advising citizens to stay indoors and hold onto heavy objects.
    `;

    try {
      console.log('  Sending sample news rumor to Google Gemini (gemini-3.5-flash-lite)...');
      const startTime = Date.now();
      const extraction = await extractClaimsFromText(testArticle);
      const duration = ((Date.now() - startTime) / 1000).toFixed(2);

      console.log(`  ✅ SUCCESS: Gemini processed and extracted claims in ${duration}s!`);
      console.log(`     Has Verifiable Claims: ${extraction.has_verifiable_claims}`);
      console.log(`     Primary Claim:         "${extraction.primary_claim}"`);
      console.log(`     Entities Identified:   ${JSON.stringify(extraction.all_claims[0]?.entities || [])}`);
      console.log(`     Dates Identified:      ${JSON.stringify(extraction.all_claims[0]?.dates || [])}`);
      console.log(`     Search Keywords:       ${JSON.stringify(extraction.search_keywords || [])}`);
    } catch (err) {
      console.error(`  ❌ Gemini Claim Extraction Failed: ${err.message}`);
    }

    // ----------------------------------------------------
    // TEST 3: Boot Python Verification Microservice & Tavily
    // ----------------------------------------------------
    console.log('\n🐍 TEST 3: Booting Python Verification Microservice & Multi-Source Engine...');
    const pythonExe = 'C:\\Users\\sansk\\AppData\\Local\\Python\\pythoncore-3.14-64\\python.exe';
    const pythonDir = path.resolve(__dirname, '../../verification-service');

    pythonProcess = spawn(
      pythonExe,
      ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'],
      {
        cwd: pythonDir,
        env: { ...process.env, PYTHONPATH: '.' }
      }
    );

    let pythonOnline = false;
    for (let i = 0; i < 20; i++) {
      try {
        const res = await fetch('http://127.0.0.1:8000/health');
        if (res.ok) {
          pythonOnline = true;
          break;
        }
      } catch {
        await sleep(500);
      }
    }

    if (pythonOnline) {
      console.log('  ✅ SUCCESS: Python FastAPI Verification Service is online on port 8000!');

      // Direct Python search & verification test
      console.log('  Testing live Tavily & NewsAPI search through Python /api/verify...');
      const pyVerifyRes = await fetch('http://127.0.0.1:8000/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claim: 'NASA confirms Earth will lose gravity for seven seconds tomorrow.'
        })
      });

      if (pyVerifyRes.ok) {
        const pyData = await pyVerifyRes.json();
        console.log(`  ✅ SUCCESS: Python Evidence Engine returned response!`);
        console.log(`     Verdict:    ${pyData.verdict}`);
        console.log(`     Confidence: ${pyData.confidence}%`);
        console.log(`     Summary:    ${pyData.summary}`);
        console.log(`     Sources Retrieved (${pyData.sources.length}):`);
        pyData.sources.slice(0, 3).forEach((s, idx) => console.log(`       [${idx + 1}] ${s}`));
        if (pyData.limitations.length > 0) {
          console.log(`     Limitations: ${JSON.stringify(pyData.limitations)}`);
        }
      } else {
        console.log(`  ❌ Python verify returned HTTP ${pyVerifyRes.status}`);
      }
    } else {
      console.error('  ❌ Could not boot Python Verification Microservice.');
    }

    // ----------------------------------------------------
    // TEST 4: End-to-End Pipeline (Node -> Gemini -> Python -> Search)
    // ----------------------------------------------------
    console.log('\n🌐 TEST 4: Testing Full End-to-End Pipeline (POST /api/verify/text)...');
    nodeServer = app.listen(0);
    const nodePort = nodeServer.address().port;
    const nodeBaseUrl = `http://127.0.0.1:${nodePort}`;

    const e2eRes = await fetch(`${nodeBaseUrl}/api/verify/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Breaking news: WHO announces a worldwide health emergency protocol effective immediately for all member states.',
        auto_verify: true
      })
    });

    if (e2eRes.ok) {
      const e2eData = await e2eRes.json();
      console.log('  ✅ SUCCESS: End-to-End Pipeline Completed Flawlessly!');
      console.log(`     Stage:              ${e2eData.stage}`);
      console.log(`     Is Verifiable:      ${e2eData.is_verifiable}`);
      console.log(`     Extracted Claim:    "${e2eData.extraction?.primary_claim}"`);
      console.log(`     Verification Status:${e2eData.verification?.verdict} (Confidence: ${e2eData.verification?.confidence}%)`);
      console.log(`     Total Sources:      ${e2eData.verification?.sources?.length || 0}`);
    } else {
      const errData = await e2eRes.json();
      console.log(`  ❌ End-to-End request failed with HTTP ${e2eRes.status}:`, errData);
    }

    console.log('\n====================================================');
    console.log('🎉 ALL SYSTEM DIAGNOSTICS COMPLETE!');
    console.log('====================================================');
  } catch (err) {
    console.error('Fatal diagnostic test error:', err);
  } finally {
    if (nodeServer) nodeServer.close();
    if (pythonProcess) pythonProcess.kill();
  }
}

runLiveDiagnostics();
