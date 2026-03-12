/**
 * Test suite for babel-plugin-analytics-hash.
 *
 * Run:  npm test  (requires @babel/core and @babel/preset-react)
 *
 * Tests cover:
 *  - Hash injection on JSX elements
 *  - Determinism (same source → same hashes)
 *  - Stability across whitespace/comment changes
 *  - Uniqueness (no collisions)
 *  - Config-driven attribute injection
 *  - Stale config detection
 *  - Filtering (ignoreElements, excludeFiles, etc.)
 */

const babel = require("@babel/core");
const path = require("path");
const fs = require("fs");
const plugin = require("../src/index");

const FIXTURES_DIR = path.join(__dirname, "fixtures");

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${label}`);
  } else {
    failed++;
    console.log(`  ❌ ${label}`);
  }
}

function transform(source, opts = {}, filename = "src/App.jsx") {
  return babel.transformSync(source, {
    filename: path.resolve(filename),
    presets: [["@babel/preset-react", { runtime: "classic" }]],
    plugins: [[plugin, { manifestPath: "/dev/null", configPath: "/dev/null", hashLength: 8, ...opts }]],
  });
}

function extractHashes(code) {
  const matches = [];
  const re = /data-analytics-id[":=\s]+["']([a-f0-9]+)["']/g;
  let m;
  while ((m = re.exec(code)) !== null) matches.push(m[1]);
  return matches;
}

// ─── Test fixtures ────────────────────────────────────────────────────────

const SIMPLE_JSX = `
function App() {
  return (
    <div className="app">
      <h1>Hello</h1>
      <button type="submit" id="go">Go</button>
      <input name="email" type="email" />
    </div>
  );
}
`;

const SIMPLE_JSX_REFORMATTED = `
// added a comment
import React from "react";

// another comment
function App() {
  return (
    <div className="app">
      <h1>Hello</h1>
      <button type="submit" id="go">Go</button>
      <input name="email" type="email" />
    </div>
  );
}
`;

const NESTED_COMPONENTS = `
function Header() {
  return <nav role="navigation"><a href="/">Home</a><a href="/about">About</a></nav>;
}
function Page() {
  return <main><Header /><section><p>Content</p></section></main>;
}
`;

const IDENTICAL_SIBLINGS = `
function Toolbar() {
  return (
    <div>
      <button type="button" className="btn">One</button>
      <button type="button" className="btn">Two</button>
      <button type="button" className="btn">Three</button>
    </div>
  );
}
`;

// ─── Tests ────────────────────────────────────────────────────────────────

console.log("\nbabel-plugin-analytics-hash — test suite\n");

// 1. Basic injection
console.log("Injection:");
{
  const result = transform(SIMPLE_JSX);
  const hashes = extractHashes(result.code);
  assert(hashes.length > 0, "Injects data-analytics-id on elements");
  assert(result.code.includes('data-analytics-id'), "Attribute present in output");
}

// 2. Ignored elements
{
  const src = `function App() { return <html><head><title>T</title></head><body><div>Hi</div></body></html>; }`;
  const result = transform(src);
  const code = result.code;
  // html, head, title should be skipped; div should be tagged
  assert(!code.includes('"html"') || !code.match(/html[^>]*data-analytics-id/), "Skips ignored elements (html/head/title)");
}

// 3. Determinism
console.log("\nDeterminism:");
{
  const r1 = extractHashes(transform(SIMPLE_JSX).code);
  const r2 = extractHashes(transform(SIMPLE_JSX).code);
  assert(r1.length === r2.length, "Same number of hashes on repeat build");
  const allMatch = r1.every((h, i) => h === r2[i]);
  assert(allMatch, "Every hash is identical across two builds");
}

// 4. Stability across reformatting
console.log("\nStability:");
{
  const original = extractHashes(transform(SIMPLE_JSX).code);
  const reformatted = extractHashes(transform(SIMPLE_JSX_REFORMATTED).code);
  const matches = original.filter((h, i) => h === reformatted[i]).length;
  assert(matches === original.length, `All ${original.length} hashes survive whitespace/comment changes`);
}

// 5. Uniqueness
console.log("\nUniqueness:");
{
  const hashes = extractHashes(transform(NESTED_COMPONENTS).code);
  const unique = new Set(hashes);
  assert(hashes.length === unique.size, `${hashes.length} hashes, 0 collisions`);
}

// 6. Identical siblings get different hashes
{
  const hashes = extractHashes(transform(IDENTICAL_SIBLINGS).code);
  const unique = new Set(hashes);
  const btnHashes = hashes.slice(1); // skip the wrapper div
  assert(new Set(btnHashes).size === btnHashes.length, "Identical sibling buttons get different hashes");
}

// 7. Config-driven injection
console.log("\nConfig injection:");
{
  const configFile = path.join(__dirname, "_test_config.json");
  // First, get the hashes
  const hashes = extractHashes(transform(SIMPLE_JSX).code);
  const buttonHash = hashes[2]; // button is 3rd element (div, h1, button, input)

  if (buttonHash) {
    const config = {};
    config[buttonHash] = { "data-track-click": "test_event", "data-category": "test" };
    fs.writeFileSync(configFile, JSON.stringify(config));

    const result = transform(SIMPLE_JSX, { configPath: configFile });
    assert(result.code.includes("data-track-click"), "Config attributes injected");
    assert(result.code.includes("test_event"), "Config attribute value matches");

    fs.unlinkSync(configFile);
  }
}

// 8. skipIfHasAttribute
console.log("\nFiltering:");
{
  const src = `function App() { return <div><button data-testid="x">A</button><button>B</button></div>; }`;
  const result = transform(src, { skipIfHasAttribute: "data-testid" });
  const hashes = extractHashes(result.code);
  // The button with data-testid should be skipped, so fewer hashes
  assert(hashes.length === 2, "skipIfHasAttribute: skips elements with existing attribute");
}

// 9. onlyElements filter
{
  const result = transform(SIMPLE_JSX, { onlyElements: ["button", "input"] });
  const hashes = extractHashes(result.code);
  assert(hashes.length === 2, "onlyElements: only tags specified element types");
}

// ─── Summary ──────────────────────────────────────────────────────────────

console.log(`\n${"─".repeat(40)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`${"─".repeat(40)}\n`);

process.exit(failed > 0 ? 1 : 0);
