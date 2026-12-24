import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(dir, '..', 'src', 'styles.css'), 'utf8');

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function parseVars(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out[m[1]] = m[2].trim().toLowerCase();
  }
  return out;
}

const light = parseVars(css.match(/:root\s*\{([\s\S]*?)\}/)[1]);
const dark = { ...light, ...parseVars(css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)[1]) };

const checks = [
  ['light', '--text', '--surface'],
  ['light', '--text-2', '--surface'],
  ['light', '--text-3', '--surface'],
  ['light', '--hdr-text', '--hdr'],
  ['light', '--on-accent', '--live'],
  ['light', '--on-accent', '--green'],
  ['light', '--on-accent', '--blue'],
  ['light', '--amber', '--surface'],
  ['dark', '--text', '--surface'],
  ['dark', '--text-2', '--surface'],
  ['dark', '--text-3', '--surface'],
  ['dark', '--hdr-text', '--hdr'],
  ['dark', '--on-accent', '--live'],
  ['dark', '--on-accent', '--green'],
  ['dark', '--on-accent', '--blue'],
  ['dark', '--amber', '--surface'],
];

let failed = 0;
for (const [mode, fgKey, bgKey] of checks) {
  const v = mode === 'light' ? light : dark;
  const r = contrast(v[fgKey], v[bgKey]);
  const ok = r >= 4.5;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${mode} ${fgKey} (${v[fgKey]}) on ${bgKey} (${v[bgKey]}) = ${r.toFixed(2)}:1`);
}
if (failed) process.exit(1);
console.log(`\nPASS: ${checks.length}/${checks.length} WCAG 2.2 AA contrast checks passed.`);
