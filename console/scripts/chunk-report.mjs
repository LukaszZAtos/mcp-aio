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
//   node scripts/chunk-report.mjs --write-budgets
//   node scripts/chunk-report.mjs --check-budget
//
// The default route keeps its R391 budget: 317,702 B JS gzip plus 5 percent.
// Every other route has its own entry in scripts/chunk-budgets.json, generated
// from the measured JS gzip size plus the same 5 percent headroom. The check
// fails with the route name and both numbers.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const jsonOutput = args.has('--json');
const checkBudget = args.has('--check-budget');
const writeBudgets = args.has('--write-budgets');

// Measured R391 default-route JS gzip size. The CI check allows at most 5
// percent growth above this number; keep the root site's 102,400 B budget
// separate (that budget is checked by the root site's own script).
const DEFAULT_ROUTE = 'overview';
const DEFAULT_ROUTE_BASELINE_JS_GZIP = 317702;
const MAX_GROWTH_PERCENT = 5;
const BUDGET_FILE = path.join(root, 'scripts', 'chunk-budgets.json');
const BUDGET_TABLE_FILE = path.join(root, 'docs', 'chunk-budgets.md');

function limitFor(baseline) {
  return Math.floor((baseline * (100 + MAX_GROWTH_PERCENT)) / 100);
}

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

  if (writeBudgets) {
    const budgets = rows.map((row) => {
      const baseline = row.route === DEFAULT_ROUTE ? DEFAULT_ROUTE_BASELINE_JS_GZIP : row.jsGzipBytes;
      return {
        route: row.route,
        baselineJsGzip: baseline,
        limitJsGzip: limitFor(baseline),
      };
    });
    const budgetData = {
      generatedBy: 'cd console && node scripts/chunk-report.mjs --write-budgets',
      defaultRoute: DEFAULT_ROUTE,
      defaultRouteBaselineJsGzip: DEFAULT_ROUTE_BASELINE_JS_GZIP,
      maxGrowthPercent: MAX_GROWTH_PERCENT,
      routes: budgets,
    };
    await mkdir(path.dirname(BUDGET_FILE), { recursive: true });
    await writeFile(BUDGET_FILE, `${JSON.stringify(budgetData, null, 2)}\n`);
    const budgetByRoute = new Map(budgets.map((budget) => [budget.route, budget]));
    const tableLines = [];
    tableLines.push('# Generated console route budgets');
    tableLines.push('');
    tableLines.push(`Generated by \`node scripts/chunk-report.mjs --write-budgets\`. Do not edit by hand.`);
    tableLines.push('');
    tableLines.push(
      `JavaScript gzip level 9 per route: the entry closure plus the route view closure. The default route keeps its R391 baseline of ${DEFAULT_ROUTE_BASELINE_JS_GZIP} B JS gzip; every other route uses the measured value from this run. Each limit adds ${MAX_GROWTH_PERCENT}%.`,
    );
    tableLines.push('');
    tableLines.push(`Entry chunk: ${entry.file} (${await sizesFor(entry.file)} B gzip; the hash changes with each build).`);
    tableLines.push('');
    tableLines.push('| Route | View | JS gzip measured (B) | Baseline (B) | Limit +5% (B) | CSS gzip (B) |');
    tableLines.push('| --- | --- | ---: | ---: | ---: | ---: |');
    for (const row of rows) {
      const budget = budgetByRoute.get(row.route);
      tableLines.push(
        `| ${row.route} | ${row.component} | ${row.jsGzipBytes} | ${budget.baselineJsGzip} | ${budget.limitJsGzip} | ${row.cssGzipBytes} |`,
      );
    }
    tableLines.push('');
    await mkdir(path.dirname(BUDGET_TABLE_FILE), { recursive: true });
    await writeFile(BUDGET_TABLE_FILE, `${tableLines.join('\n')}\n`);
    process.stdout.write(
      `Wrote ${path.relative(root, BUDGET_FILE)} (${budgets.length} routes) and ${path.relative(root, BUDGET_TABLE_FILE)}.\nDefault route (${DEFAULT_ROUTE}) measured ${defaultRow.jsGzipBytes} B JS gzip; default budget stays ${DEFAULT_ROUTE_BASELINE_JS_GZIP} B + ${MAX_GROWTH_PERCENT}% = ${limitFor(DEFAULT_ROUTE_BASELINE_JS_GZIP)} B.\n`,
    );
    return;
  }

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const lines = [];
    lines.push(`Console chunk report (JS + CSS per route, gzip level 9; default route: ${DEFAULT_ROUTE})`);
    lines.push(`Entry chunk: ${entry.file} (${await sizesFor(entry.file)} B gzip)`);
    lines.push('');
    if (checkBudget) {
      let budgetData;
      try {
        budgetData = JSON.parse(await readFile(BUDGET_FILE, 'utf8'));
      } catch {
        process.stderr.write(`chunk-report: cannot read ${path.relative(root, BUDGET_FILE)}; run node scripts/chunk-report.mjs --write-budgets\n`);
        process.exitCode = 1;
        return;
      }
      if (budgetData.defaultRoute !== DEFAULT_ROUTE || budgetData.defaultRouteBaselineJsGzip !== DEFAULT_ROUTE_BASELINE_JS_GZIP) {
        lines.push(
          `FAIL default-route budget: expected ${DEFAULT_ROUTE} baseline ${DEFAULT_ROUTE_BASELINE_JS_GZIP} B, found ${budgetData.defaultRoute} baseline ${budgetData.defaultRouteBaselineJsGzip} B.`,
        );
        process.stdout.write(`${lines.join('\n')}\n`);
        process.exitCode = 1;
        return;
      }
      const budgetByRoute = new Map((budgetData.routes ?? []).map((budget) => [budget.route, budget]));
      lines.push('| Route | View | JS gzip measured (B) | Baseline (B) | Limit +5% (B) | Status |');
      lines.push('| --- | --- | ---: | ---: | ---: | --- |');
      const failures = [];
      for (const row of rows) {
        const budget = budgetByRoute.get(row.route);
        if (!budget) {
          failures.push(`FAIL ${row.route}: measured ${row.jsGzipBytes} B JS gzip has no budget entry in ${path.relative(root, BUDGET_FILE)}.`);
          lines.push(`| ${row.route} | ${row.component} | ${row.jsGzipBytes} | missing | missing | FAIL |`);
          continue;
        }
        const pass = row.jsGzipBytes <= budget.limitJsGzip;
        if (!pass) {
          failures.push(
            `FAIL ${row.route}: measured ${row.jsGzipBytes} B JS gzip > limit ${budget.limitJsGzip} B (baseline ${budget.baselineJsGzip} B + ${MAX_GROWTH_PERCENT}%).`,
          );
        }
        lines.push(
          `| ${row.route} | ${row.component} | ${row.jsGzipBytes} | ${budget.baselineJsGzip} | ${budget.limitJsGzip} | ${pass ? 'PASS' : 'FAIL'} |`,
        );
      }
      lines.push('');
      lines.push(
        `Per-route JS gzip budgets: ${rows.length - failures.length}/${rows.length} pass; default route (${DEFAULT_ROUTE}) measured ${defaultRow.jsGzipBytes} B, budget ${limitFor(DEFAULT_ROUTE_BASELINE_JS_GZIP)} B (baseline ${DEFAULT_ROUTE_BASELINE_JS_GZIP} B + ${MAX_GROWTH_PERCENT}%).`,
      );
      for (const failure of failures) lines.push(failure);
      process.stdout.write(`${lines.join('\n')}\n`);
      if (failures.length > 0) process.exitCode = 1;
      return;
    }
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
    process.stdout.write(`${lines.join('\n')}\n`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
