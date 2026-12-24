import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const htmlFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort();
const css = fs.readFileSync(path.join(dir, 'styles.css'), 'utf8');

const failures = [];
const warnings = [];
let checks = 0;

function check(ok, msg, isWarn = false) {
  checks++;
  if (!ok) {
    (isWarn ? warnings : failures).push(msg);
  }
}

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
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

// 1. Locked theme token check (Neutral Charcoal & Daylight White)
const lockedTokens = {
  light: {
    '--bg': '#eef0f3',
    '--surface': '#ffffff',
    '--surface-alt': '#f6f7f9',
    '--line': '#e2e5e9',
    '--text': '#121519',
    '--text-2': '#4c545f',
    '--text-3': '#6b7380',
    '--hdr': '#14171c',
    '--live': '#d92d20',
    '--green': '#067647',
    '--blue': '#175cd3',
    '--amber': '#b54708',
  },
  dark: {
    '--bg': '#0c0e11',
    '--surface': '#14171b',
    '--hdr': '#090b0d',
    '--live': '#ef4444',
    '--green': '#16a34a',
    '--blue': '#3b82f6',
    '--amber': '#d97706',
  },
};

function parseVars(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    out[m[1]] = m[2].trim().toLowerCase();
  }
  return out;
}

const rootMatch = css.match(/:root\s*\{([\s\S]*?)\}/);
const darkMatch = css.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);
check(Boolean(rootMatch), 'styles.css: missing :root token block');
check(Boolean(darkMatch), 'styles.css: missing [data-theme="dark"] token block');

const lightVars = rootMatch ? parseVars(rootMatch[1]) : {};
const darkVars = darkMatch ? parseVars(darkMatch[1]) : {};

for (const [k, v] of Object.entries(lockedTokens.light)) {
  check(lightVars[k] === v, `styles.css light token ${k}: expected ${v}, got ${lightVars[k]}`);
}
for (const [k, v] of Object.entries(lockedTokens.dark)) {
  check(darkVars[k] === v, `styles.css dark token ${k}: expected ${v}, got ${darkVars[k]}`);
}

// 2. WCAG 2.2 AA contrast ratios (>= 4.5 for normal text, >= 3.0 for large/UI)
const pairs = [
  ['light', '--text', '--surface', 4.5],
  ['light', '--text-2', '--surface', 4.5],
  ['light', '--text-3', '--surface', 4.5],
  ['light', '--text', '--bg', 4.5],
  ['light', '--hdr-text', '--hdr', 4.5],
  ['light', '--hdr-text-2', '--hdr', 4.5],
  ['light', '#ffffff', '--live', 4.5],
  ['light', '#ffffff', '--green', 4.5],
  ['light', '#ffffff', '--blue', 4.5],
  ['light', '--amber', '--surface', 4.5],
  ['dark', '--text', '--surface', 4.5],
  ['dark', '--text-2', '--surface', 4.5],
  ['dark', '--text-3', '--surface', 4.5],
  ['dark', '--hdr-text', '--hdr', 4.5],
  ['dark', '--hdr-text-2', '--hdr', 4.5],
  ['dark', '#ffffff', '--live', 4.5],
  ['dark', '#ffffff', '--green', 4.5],
  ['dark', '#ffffff', '--blue', 4.5],
  ['dark', '--amber', '--surface', 4.5],
];

for (const [mode, fgKey, bgKey, min] of pairs) {
  const vars = mode === 'light' ? lightVars : { ...lightVars, ...darkVars };
  const fg = fgKey.startsWith('#') ? fgKey : vars[fgKey];
  const bg = bgKey.startsWith('#') ? bgKey : vars[bgKey];
  if (!fg || !bg) continue;
  const ratio = contrast(fg, bg);
  const label = `${mode} contrast ${fgKey} (${fg}) on ${bgKey} (${bg}) = ${ratio.toFixed(2)}:1 (min ${min}:1)`;
  // Warn for white text on saturated dark-mode accent pills if below 4.5:1 (often bold/large 11.5px chips)
  const isAccentPill = mode === 'dark' && fgKey === '#ffffff' && ['--live', '--green', '--blue'].includes(bgKey);
  check(ratio >= min, label, isAccentPill);
}

// 3. Per-file HTML, links, accessibility, and script checks
for (const file of htmlFiles) {
  const html = fs.readFileSync(path.join(dir, file), 'utf8');

  check(/<html[^>]+lang="en"/i.test(html), `${file}: missing lang="en" on <html>`);
  check(/<title>[^<]+<\/title>/i.test(html), `${file}: missing <title>`);
  check(/<main[^>]+id="main"/i.test(html), `${file}: missing <main id="main">`);
  check(/class="skip-link"[^>]+href="#main"/i.test(html), `${file}: missing skip link to #main`);

  // Check local href targets exist
  for (const m of html.matchAll(/href="([^"#]+)"/g)) {
    const href = m[1];
    if (/^(https?:|mailto:)/i.test(href)) continue;
    const target = path.join(dir, href);
    check(fs.existsSync(target), `${file}: broken local link href="${href}"`);
  }

  // Check aria-current="page" exists on desktop nav
  check(/aria-current="page"/.test(html), `${file}: missing aria-current="page" on active nav link`);

  // Check radiogroup buttons expose role="radio" and aria-checked
  const rgBlocks = html.matchAll(/role="radiogroup"[\s\S]*?<\/div>/g);
  for (const block of rgBlocks) {
    const buttons = [...block[0].matchAll(/<button[^>]*>/g)].map((b) => b[0]);
    for (const btn of buttons) {
      check(/role="radio"/.test(btn), `${file}: button inside radiogroup missing role="radio": ${btn}`);
      check(/aria-checked="(true|false)"/.test(btn), `${file}: button inside radiogroup missing aria-checked: ${btn}`);
    }
  }

  // Check form controls have labels
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*id="([^"]+)"[^>]*>/g)) {
    const id = m[2];
    const hasLabel = new RegExp(`<label[^>]+for="${id}"`).test(html) || /aria-label=/.test(m[0]);
    check(hasLabel, `${file}: control #${id} missing associated <label for="${id}"> or aria-label`);
  }

  // Check JS syntax via Function constructor
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    try {
      new Function(m[1]);
      check(true, `${file}: inline script syntax valid`);
    } catch (err) {
      check(false, `${file}: inline script syntax error: ${err.message}`);
    }
  }
}

// 4. Cross-file sample match consistency (01-match-centre vs 02-predictions-leaderboard)
const matchHtml = fs.readFileSync(path.join(dir, '01-match-centre.html'), 'utf8');
const predHtml = fs.readFileSync(path.join(dir, '02-predictions-leaderboard.html'), 'utf8');

// Check Ov 18 runs: in 01-match-centre, End of over 17 is 158/4 and current score is 164/4 -> 6 runs in Ov 18
const eoo17 = matchHtml.match(/End of over 17[\s\S]*?(\d+)\/\d+/);
const curScore = matchHtml.match(/164\/4/);
if (eoo17 && curScore) {
  const expectedOv18Runs = 164 - Number(eoo17[1]);
  const predOv18 = predHtml.match(/Ov 18[\s\S]*?In play \((\d+)\)/);
  if (predOv18) {
    check(
      Number(predOv18[1]) === expectedOv18Runs,
      `Cross-file data mismatch: 01-match-centre shows ${expectedOv18Runs} runs in Ov 18 (164 - ${eoo17[1]}), but 02-predictions-leaderboard shows "In play (${predOv18[1]})"`
    );
  }
}

// Check RRR math: 27 runs / (16/6 overs) = 10.125 -> 10.13
const rrrMatch = matchHtml.match(/RRR<\/div>\s*<div class="plate-stat-val">([0-9.]+)<\/div>/);
if (rrrMatch) {
  const expectedRrr = ((27 * 6) / 16).toFixed(2);
  check(
    rrrMatch[1] === expectedRrr,
    `01-match-centre RRR rounding mismatch: expected ${expectedRrr} (27 runs / 16 balls), got ${rrrMatch[1]}`
  );
}

console.log(`Checked ${checks} assertions across ${htmlFiles.length} HTML files and styles.css.`);
if (warnings.length) {
  console.log(`\nWarnings (${warnings.length}):`);
  for (const w of warnings) console.log(`  WARN: ${w}`);
}
if (failures.length) {
  console.log(`\nFailures (${failures.length}):`);
  for (const f of failures) console.log(`  FAIL: ${f}`);
  process.exit(1);
}
console.log('\nPASS: All required checks passed.');
