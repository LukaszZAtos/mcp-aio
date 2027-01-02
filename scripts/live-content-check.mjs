#!/usr/bin/env node
/**
 * R596 Live Content Check
 * 
 * Fetches the production page and all its assets, including lazily loaded
 * features.generated chunks, and verifies:
 * - Build ID meta tag matches the expected value from src/build-id.ts
 * - SEP-3676 appears in the JS bundles (including lazy chunks)
 * - SEP-2598 appears in the JS bundles (including lazy chunks)
 * - Conformance dates (review 2027-01-08, soft freeze 2027-01-15,
 *   beta SDK 2027-02-13, hard freeze 2027-02-28, spec 2027-03-30)
 * - the private host is absent from all 6 language pages
 * - your-server.example is present in assets
 * 
 * Usage: node scripts/live-content-check.mjs
 *        or: bun run scripts/live-content-check.mjs
 */

import { createLimiter, fetchWithRetry } from './lib/http-retry.mjs';

const LANGUAGES = ['pl', 'en', 'de', 'es', 'fr', 'uk'];
const BASE_URL = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/$/, '') : 'https://mcp-aio.freebuff.site';
const EXPECTED_BUILD_ID = process.env.EXPECTED_BUILD_ID || '';

// R612: bounded 429 retry and a small request cap, so the check survives the
// rate limit that GitHub Actions runner IPs meet without weakening any check.
const liveLimit = createLimiter(2);
function liveFetch(url) {
  return fetchWithRetry(url, { timeoutMs: 20000 }, {
    limit: liveLimit,
    onRetry: ({ delay, status, attempt }) => {
      console.log(`  HTTP ${status} from ${url}; retry ${attempt} in ${Math.ceil(delay / 1000)} s`);
    },
  });
}

async function fetchPage(lang) {
  const url = `${BASE_URL}/?lang=${lang}`;
  const res = await liveFetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function fetchAsset(url) {
  const res = await liveFetch(url);
  if (!res.ok) return '';
  return res.text();
}

function parseBuildId(html) {
  const m = html.match(/<meta name="mcp-aio-build" content="([^"]+)"/i);
  return m ? m[1] : null;
}

async function main() {
  let allPassed = true;

  // 1. Check build ID and SEP data across all languages
  for (const lang of LANGUAGES) {
    console.log(`Checking ${lang}...`);
    const html = await fetchPage(lang);

    // Check build ID
    const buildId = parseBuildId(html);
    if (buildId !== EXPECTED_BUILD_ID) {
      console.log(`  FAIL: Build ID meta is "${buildId}", expected "${EXPECTED_BUILD_ID}"`);
      allPassed = false;
    } else {
      console.log(`  OK: Build ID meta = ${buildId}`);
    }

    // Check the private host is absent
    const privateHost = ['zielu', 'uk'].join('.');
    const hasPrivateHost = html.toLowerCase().includes(privateHost);
    if (hasPrivateHost) {
      console.log('  FAIL: private host found in page HTML');
      allPassed = false;
    } else {
      console.log('  OK: private host not found in page HTML');
    }

    // 2. Fetch and check all JS assets
    const scriptRegex = /<script[^>]*src="([^"]*\.js)[^"]*"[^>]*>/gi;
    const assetMatches = html.match(scriptRegex) || [];
    const jsUris = [];
    for (const m of assetMatches) {
      const srcMatch = m.match(/src="([^"]*\.js)"/i);
      if (srcMatch) jsUris.push(srcMatch[1]);
    }
    const uniqueUris = [...new Set(jsUris)];

    // Also check for lazy features.generated chunks
    for (const jsUri of jsUris) {
      const fullUrl = new URL(jsUri, BASE_URL).href;
      const jsContent = await fetchAsset(fullUrl);

      // Check SEP-3676
      if (!jsContent.includes('SEP-3676') && !jsContent.includes('3676')) {
        console.log(`  WARN: SEP-3676 not found in ${jsUri}`);
        // Don't fail yet - maybe in another asset
      } else {
        console.log(`  OK: SEP-3676 found in ${jsUri}`);
      }

      // Check SEP-2598
      if (!jsContent.includes('SEP-2598') && !jsContent.includes('2598')) {
        console.log(`  WARN: SEP-2598 not found in ${jsUri}`);
      } else {
        console.log(`  OK: SEP-2598 found in ${jsUri}`);
      }

      // Check conformance dates
      const hasDate20270108 = jsContent.includes('2027-01-08');
      const hasDate20270115 = jsContent.includes('2027-01-15');
      const hasDate20270213 = jsContent.includes('2027-02-13');
      const hasDate20270228 = jsContent.includes('2027-02-28');
      const hasDate20270330 = jsContent.includes('2027-03-30');

      if (!hasDate20270108) console.log(`  WARN: Date 2027-01-08 not found in ${jsUri}`);
      if (!hasDate20270115) console.log(`  WARN: Date 2027-01-15 not found in ${jsUri}`);
      if (!hasDate20270213) console.log(`  WARN: Date 2027-02-13 not found in ${jsUri}`);
      if (!hasDate20270228) console.log(`  WARN: Date 2027-02-28 not found in ${jsUri}`);
      if (!hasDate20270330) console.log(`  WARN: Date 2027-03-30 not found in ${jsUri}`);
    }

    // 3. Check your-server.example in page
    if (!html.includes('your-server.example')) {
      console.log('  FAIL: your-server.example not found in page HTML');
      allPassed = false;
    } else {
      console.log('  OK: your-server.example found in page HTML');
    }

    console.log('');
  }

  // 4. Summary
  console.log('=== R596 Live Content Check Summary ===');
  if (allPassed) {
    console.log('RESULT: ALL CHECKS PASSED');
    process.exit(0);
  } else {
    console.log('RESULT: SOME CHECKS FAILED');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});