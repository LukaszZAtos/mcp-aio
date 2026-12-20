#!/usr/bin/env node
// R391: measure what the browser downloads for each console route.
//
// The script builds the client with Vite's manifest, reads the route table
// from src/App.tsx, and sums the gzip size of every JavaScript and CSS file
// that route loads: the initial entry closure plus the route's lazy view
// chunk closure. Bytes are gzip level 9 over the exact built files, so a rerun
// on the same tree gives the same numbers.
//
// Usage (from console/):
//   node scripts/chunk-report.mjs
//   node scripts/chunk-report.mjs --json
//   node scripts/chunk-report.mjs --check-budget
//
// The budget is the measured default-route JS gzip size plus 5 percent. It is
// deliberately about the default route, because that is the first paint a
// slow connection pays for.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const jsonOutput = args.has('--json');
const checkBudget = args.has('--check-budget');

// Measured R391 default-route JS gzip size. The CI check allows at most 5
// percent growth above this number; keep the root site's 102,400 B budget
// separate (that budget is checked by the root site's own script).
const DEFAULT_ROUTE = 'overview';
const DEFAULT_ROUTE_BASELINE_JS_GZIP = 317702;
const MAX_GROWTH_PERCENT = 5;

function bytes(buffer) {
  return buffer.byteLength;
}

function parseRoutes(appSource) {
  const routeIds = [...appSource.matchAll(/\{ id: '([^']+)', labelKey:/g)].map((match) => match[1]);
  const lazyViews = new Map(
    [...appSource.matchAll(/const (\w+) = lazy\(\(\) =>\s*import\('([^']+)'\)/g)].map((match) => [match[1], match[2]]),
  );
  const staticViews = new Map(
    [...appSource.matchAll(/import \{ (\w+) \} from '(\.\/views\/[^']+)'/g)].map((match) => [match[1], match[2]]),
  );
  const sectionComponents = new Map(
    [...appSource.matchAll(/section === '([^']+)' &&\s*\(?\s*<(\w+)/g)].map((match) => [match[1], match[2]]),
  );

  if (routeIds.length === 0) throw new Error('chunk-report: no routes parsed from src/App.tsx');
  return routeIds.map((route) => {
    const component = sectionComponents.get(route);
    if (!component) throw new Error(`chunk-report: no section condition for route ${route}`);
    const viewPath = lazyViews.get(component) ?? staticViews.get(component);
    if (!viewPath) throw new Error(`chunk-report: no import for ${component} (route ${route})`);
    return { route, component, manifestKey: viewPath.replace(/^\.\//, 'src/').replace(/$/, '.tsx') };
  });
}

function gzipSize(value) {
  return bytes(gzipSync(value, { level: 9 }));
}

async function main() {
  if (checkBudget && DEFAULT_ROUTE_BASELINE_JS_GZIP <= 0) {
    throw new Error('chunk-report: set DEFAULT_ROUTE_BASELINE_JS_GZIP before using --check-budget');
  }

  await build({
    root,
    logLevel: 'warn',
    build: {
      manifest: true,
    },
  });

  const manifestPath = path.join(root, 'dist', '.vite', 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const entry = manifest['index.html'];
  if (!entry) throw new Error('chunk-report: index.html missing from Vite manifest');

  const assetSizes = new Map();
  async function sizesFor(file) {
    if (!assetSizes.has(file)) {
      assetSizes.set(file, gzipSize(await readFile(path.join(root, 'dist', file))));
    }
    return assetSizes.get(file);
  }

  async function closure(keys) {
    const seen = new Set();
    const js = new Set();
    const css = new Set();
    function visit(key) {
      if (seen.has(key)) return;
      seen.add(key);
      const chunk = manifest[key];
      if (!chunk) throw new Error(`chunk-report: manifest key missing for ${key}`);
      if (chunk.file) {
        if (chunk.file.endsWith('.js')) js.add(chunk.file);
        if (chunk.file.endsWith('.css')) css.add(chunk.file);
      }
      for (const file of chunk.css ?? []) css.add(file);
      for (const imported of chunk.imports ?? []) visit(imported);
    }
    for (const key of keys) visit(key);
    return { js: [...js].sort(), css: [...css].sort() };
  }

  const appSource = await readFile(path.join(root, 'src', 'App.tsx'), 'utf8');
  const routes = parseRoutes(appSource);
  const rows = [];
  for (const route of routes) {
    const keys = ['index.html'];
    // A view that Vite merged into the entry chunk has no manifest key of its
    // own; its code is already in the index closure.
    if (manifest[route.manifestKey]) keys.push(route.manifestKey);
    const assets = await closure(keys);
    let jsBytes = 0;
    for (const file of assets.js) jsBytes += await sizesFor(file);
    let cssBytes = 0;
    for (const file of assets.css) cssBytes += await sizesFor(file);
    rows.push({
      route: route.route,
      component: route.component,
      jsFiles: assets.js.length,
      jsGzipBytes: jsBytes,
      cssGzipBytes: cssBytes,
      totalGzipBytes: jsBytes + cssBytes,
    });
  }

  const defaultRow = rows.find((row) => row.route === DEFAULT_ROUTE);
  if (!defaultRow) throw new Error(`chunk-report: default route ${DEFAULT_ROUTE} missing`);

  const result = {
    defaultRoute: DEFAULT_ROUTE,
    defaultRouteJsGzipBytes: defaultRow.jsGzipBytes,
    defaultRouteCssGzipBytes: defaultRow.cssGzipBytes,
    defaultRouteTotalGzipBytes: defaultRow.totalGzipBytes,
    entryFile: entry.file,
    routes: rows,
  };

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const lines = [];
    lines.push(`Console chunk report (JS + CSS per route, gzip level 9; default route: ${DEFAULT_ROUTE})`);
    lines.push(`Entry chunk: ${entry.file} (${await sizesFor(entry.file)} B gzip)`);
    lines.push('');
    lines.push('| Route | View | JS files | JS gzip (B) | CSS gzip (B) | Total gzip (B) |');
    lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
    for (const row of rows) {
      lines.push(
        `| ${row.route} | ${row.component} | ${row.jsFiles} | ${row.jsGzipBytes} | ${row.cssGzipBytes} | ${row.totalGzipBytes} |`,
      );
    }
    lines.push('');
    lines.push(
      `Default route (${DEFAULT_ROUTE}): ${defaultRow.jsGzipBytes} B JS gzip, ${defaultRow.cssGzipBytes} B CSS gzip, ${defaultRow.totalGzipBytes} B total.`,
    );
    if (checkBudget) {
      const limit = Math.floor((DEFAULT_ROUTE_BASELINE_JS_GZIP * (100 + MAX_GROWTH_PERCENT)) / 100);
      const pass = defaultRow.jsGzipBytes <= limit;
      lines.push(
        `Budget (${DEFAULT_ROUTE} JS gzip): ${defaultRow.jsGzipBytes} B <= ${limit} B (baseline ${DEFAULT_ROUTE_BASELINE_JS_GZIP} B + ${MAX_GROWTH_PERCENT}%): ${pass ? 'PASS' : 'FAIL'}.`,
      );
      process.stdout.write(`${lines.join('\n')}\n`);
      if (!pass) process.exitCode = 1;
      return;
    }
    process.stdout.write(`${lines.join('\n')}\n`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
