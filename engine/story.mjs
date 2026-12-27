// What the saved Environment Canada forecasts say when they are read together: how each coming day's high has moved, how far
// off the forecast runs for each day ahead, and what the long Midland record holds for each pair of days this week.
// Reads ..\data\ec-forecasts.json, ..\data\ec-actuals-cache.json and data\history.json. Writes data\story.json.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SAVED, HERE, HOUR, round } from './net.mjs';
import { ymd } from './insights.mjs'; import { rightDay } from '../site/shared/roll.js';
const next = (d, n = 1) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10), gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / (24 * HOUR));

// The last forecast saved each day against what was measured, for one to six days ahead.
export function leads(caps, actual) {
  const last = {}, E = {}; for (const c of caps) last[ymd(Date.parse(c.capturedAt))] = c;
  for (const [d, c] of Object.entries(last)) for (const [k, f] of Object.entries(c.forecasts)) { const n = gap(d, k), a = actual[k]?.high; if (n >= 1 && n <= 6 && f.high != null && a != null) (E[n] ??= []).push(f.high - a); }
  return Object.entries(E).map(([n, e]) => ({ days: +n, n: e.length, miss: round(e.reduce((s, x) => s + Math.abs(x), 0) / e.length, 2), lean: round(e.reduce((s, x) => s + x, 0) / e.length, 2) }));
}
// Every time a coming day's forecast high changed.
export function moves(caps, today) {
  const end = caps.at(-1), out = []; for (const d of Object.keys(end.forecasts).filter((k) => k > today).sort()) { const s = []; for (const c of caps) { const v = c.forecasts[d]?.high; if (v != null && v !== s.at(-1)?.[1]) s.push([Date.parse(c.capturedAt), v]); } const w = []; for (const c of caps) { const v = c.forecasts[d]?.pop; if (v != null && v !== w.at(-1)?.[1]) w.push([Date.parse(c.capturedAt), v]); } if (s.length) out.push({ date: d, ...(w.length ? { pops: w } : {}), high: s.at(-1)[1], first: s[0][1], steps: s, move: s.at(-1)[1] - s[0][1] }); }
  return out;
}
// Every measured year for each pair of days in the coming week. Estimated readings are left out. The page picks the pair with
// the sharpest change from the live forecast, because the saved forecast can be hours older.
export function pairs(today, byDay, n = 7) {
  return Array.from({ length: n }, (_, i) => { const from = next(today, i), to = next(from), shift = +to.slice(0, 4) - +from.slice(0, 4), B = new Map((byDay[to.slice(5)]?.all || []).filter((x) => !x[2]).map((x) => [x[0], x[1]])); return { from, to, years: (byDay[from.slice(5)]?.all || []).filter((x) => !x[2] && B.has(x[0] + shift)).map(([y, v]) => [y, v, B.get(y + shift)]) }; });
}
const SRC = (n) => path.join(SAVED, n), OUT = process.env.MIDLAND_SAVED ? path.join(SAVED, 'story.json') : path.join(HERE, 'data', 'story.json'), read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export function writeStory(now = Date.now()) {
  const caps = read(SRC('ec-forecasts.json')).captures.map(rightDay).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)), today = ymd(now), story = { made: now, asOf: Date.parse(caps.at(-1).capturedAt), saved: caps.length, since: caps[0].capturedAt.slice(0, 10), leads: leads(caps, read(SRC('ec-actuals-cache.json')).actuals), moves: moves(caps, today), pairs: pairs(today, read(path.join(HERE, 'data', 'history.json')).byDay) };
  fs.writeFileSync(`${OUT}.tmp`, JSON.stringify(story)); fs.renameSync(`${OUT}.tmp`, OUT); return story;
}
let seen = 0, day = ''; // called on each page request; rewrites the file when a new forecast has been saved or the day turns
export function keepStory() { try { const m = fs.statSync(SRC('ec-forecasts.json')).mtimeMs; if (m !== seen || day !== ymd(Date.now())) { seen = m; day = ymd(Date.now()); writeStory(); } } catch { /* the old file stays, and the page shows its own time */ } }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const s = writeStory(); console.log(s.saved, 'forecasts since', s.since, JSON.stringify(s.leads), JSON.stringify(s.moves.map((m) => [m.date, m.steps.map((x) => x[1])])), s.pairs.map((p) => `${p.from} ${p.years.length}`).join(', ')); }
