// Fetch helpers. Every feed goes through here so timeouts, retries and politeness live in one place.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = process.env.MIDLAND_LIVE_CACHE || path.join(HERE, 'cache');
export const SAVED = process.env.MIDLAND_SAVED || path.join(HERE, '..', 'data'); // the forecasts saved each day, and the highs that came
export const PUBLIC = !!process.env.MIDLAND_PUBLIC; // the web version: only feeds a public page may use (web/README.md)
fs.mkdirSync(CACHE, { recursive: true });

const UA = { 'User-Agent': 'midland-live/1.0 (local weather page)' };

export async function get(url, { type = 'json', timeout = 25000, tries = 2 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (type === 'json') return await r.json();
      if (type === 'text') return await r.text();
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      err = e;
      if (i + 1 < tries) await new Promise((k) => setTimeout(k, 700 * (i + 1)));
    }
  }
  throw new Error(`${err.message} at ${new URL(url).host}`);
}

// Run jobs with a cap, so no feed is hit by more than a few requests at once.
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (k < items.length) { const i = k++; try { out[i] = await fn(items[i], i); } catch (e) { out[i] = { error: e.message }; } }
  }));
  return out;
}

export function readCache(name) {
  try { return JSON.parse(fs.readFileSync(path.join(CACHE, name), 'utf8')); } catch { return null; }
}
export function writeCache(name, obj) {
  const f = path.join(CACHE, name), t = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(t, JSON.stringify(obj));
  fs.renameSync(t, f);
}
export const HOUR = 3600e3;
export const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
export const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
