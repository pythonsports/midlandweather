// The 2.5 km forecast (Environment Canada HRDPS), as small grids over southern Georgian Bay.
// GeoMet's coverage service hands back uncompressed float GeoTIFFs; this reads them without a library.
import fs from 'node:fs';
import path from 'node:path';
import { get, pool, readCache, writeCache, HOUR, iso, CACHE, HERE } from './net.mjs';

export const BOX = { w: -81.9, e: -79.0, s: 44.1, n: 46.1 };
const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };

export function readTiff(b) {
  if (b.toString('ascii', 0, 2) !== 'II') throw new Error('not a grid (service message)');
  const off = b.readUInt32LE(4), n = b.readUInt16LE(off), tag = {};
  for (let i = 0; i < n; i++) {
    const p = off + 2 + i * 12, id = b.readUInt16LE(p), ty = b.readUInt16LE(p + 2), c = b.readUInt32LE(p + 4);
    const at = c * (SIZE[ty] || 1) <= 4 ? p + 8 : b.readUInt32LE(p + 8);
    tag[id] = Array.from({ length: c }, (_, k) => {
      const q = at + k * (SIZE[ty] || 1);
      return ty === 3 ? b.readUInt16LE(q) : ty === 4 ? b.readUInt32LE(q) : ty === 12 ? b.readDoubleLE(q) : ty === 2 ? b[q] : null;
    });
  }
  const w = tag[256][0], h = tag[257][0], bits = tag[258][0];
  if ((tag[259]?.[0] ?? 1) !== 1) throw new Error('compressed grid');
  const raw = Buffer.concat(tag[273].map((o, i) => b.subarray(o, o + tag[279][i])));
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = bits === 64 ? raw.readDoubleLE(i * 8) : raw.readFloatLE(i * 4);
  const nodata = tag[42113] ? parseFloat(String.fromCharCode(...tag[42113])) : NaN;
  for (let i = 0; i < a.length; i++) if (a[i] === nodata || a[i] < -9000 || a[i] > 1e8) a[i] = NaN;
  return { w, h, a };
}

const WCS = 'https://geo.weather.gc.ca/geomet?service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&subsettingcrs=EPSG:4326&outputcrs=EPSG:4326'
  + `&subset=x(${BOX.w},${BOX.e})&subset=y(${BOX.s},${BOX.n})`;
export async function coverage(id, time, ref) {
  const u = `${WCS}&coverageid=${encodeURIComponent(id)}${time ? `&TIME=${time}` : ''}${ref ? `&DIM_REFERENCE_TIME=${ref}` : ''}`;
  return readTiff(await get(u, { type: 'buffer', timeout: 40000, tries: 3 }));
}

const W = 'HRDPS-WEonG_2.5km_', C = 'HRDPS.CONTINENTAL';
// scale: numbers are stored as whole numbers of 1/scale
export const VARS = {
  temp: { id: W + 'AirTemp', k: 10 },
  wind: { id: W + 'WindSpeed', k: 10, mul: 3.6 },
  dir: { id: W + 'WindDir', k: 1 },
  gust: { id: W + 'WindGust', k: 10, mul: 3.6 },
  sky: { id: W + 'SkyState', k: 1 },
  pop: { id: W + 'Precip-Prob', k: 1 },
  squall: { id: W + 'SnowSqualls-Prob', k: 1 },
  blow: { id: W + 'BlowingSnow-Prob', k: 1 },
  ice: { id: W + 'FreezingPrecip-Prob', k: 1 },
  precip: { id: C + '.DIAG_PR_PT1H', k: 100 },
  snowWater: { id: C + '.DIAG_SN_PT1H', k: 100 },
  depth: { id: C + '_SD', k: 10, mul: 100 },
};

export function sampler(g, box = BOX) {
  const dx = (box.e - box.w) / g.w, dy = (box.n - box.s) / g.h;
  return ({ lat, lon }) => {
    const x = (lon - box.w) / dx - 0.5, y = (box.n - lat) / dy - 0.5;
    const x0 = Math.max(0, Math.min(g.w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(g.h - 2, Math.floor(y)));
    const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0)), a = g.a, i = y0 * g.w + x0;
    const v = a[i] * (1 - fx) * (1 - fy) + a[i + 1] * fx * (1 - fy) + a[i + g.w] * (1 - fx) * fy + a[i + g.w + 1] * fx * fy;
    return Number.isFinite(v) ? v : null;
  };
}

// ---- the forecast run ----
export const RUN_FILE = 'grid.json', BIN_FILE = 'grid.bin';
export const latestRun = (now = Date.now()) => Math.floor((now - 4.2 * HOUR) / (6 * HOUR)) * 6 * HOUR; // runs land about 4 hours after they start
const EVERY3 = new Set(['squall', 'blow', 'ice', 'depth']);
const HOURS = 48;

// Some fields come every three hours by design, so an hour of theirs is missing only when the step that covers it is
export function gapsOf(have, keys, hours = HOURS) { const o = {}; for (const k of keys) { const G = []; for (let i = 0; i < hours; i++) { const j = EVERY3.has(k) && i ? Math.min(hours - 1, i - (i % 3) + 2) : i; if (!have[k][j]) G.push(i); } if (G.length) o[k] = G; } return o; }
export async function buildRun(run, { log = () => {}, only } = {}) {
  const steps = Array.from({ length: HOURS }, (_, i) => run + (i + 1) * HOUR);
  const keys = Object.keys(VARS).filter((k) => !only || only.includes(k)), jobs = [];
  for (const k of keys) steps.forEach((t, i) => { if (!EVERY3.has(k) || i % 3 === 2 || i === 0) jobs.push([k, i, t]); });
  const ref = iso(run), first = await coverage(VARS.temp.id, iso(steps[0]), ref); // throws if the run is not out yet
  const { w, h } = first, n = w * h, data = {}, have = {};
  for (const k of keys) { data[k] = new Int16Array(n * HOURS).fill(-32768); have[k] = new Array(HOURS).fill(false); }
  let done = 0, failed = 0;
  await pool(jobs, 7, async ([k, i, t]) => {
    try {
      const g = await coverage(VARS[k].id, iso(t), ref); if (g.w !== w || g.h !== h) throw new Error('grid size changed');
      const m = (VARS[k].mul ?? 1) * VARS[k].k, o = i * n;
      for (let j = 0; j < n; j++) data[k][o + j] = Number.isFinite(g.a[j]) ? Math.round(g.a[j] * m) : -32768;
      have[k][i] = true;
    } catch { failed++; }
    if (++done % 60 === 0) log(`${done}/${jobs.length}`);
  });
  const gaps = gapsOf(have, keys); // hours whose own piece never came. The nearest one stands in below, which is fine for a map and not for saying a road is clear
  // fill the steps between: the nearest step that arrived
  for (const k of keys) for (let i = 0; i < HOURS; i++) if (!have[k][i]) {
    let b = -1; for (let d = 1; d < 5 && b < 0; d++) { if (have[k][i - d]) b = i - d; else if (have[k][i + d]) b = i + d; }
    if (b >= 0) data[k].copyWithin(i * n, b * n, (b + 1) * n);
  }
  if (data.depth) landDepth(data.depth, w, h);
  const missing = keys.filter((k) => !have[k].some(Boolean));
  if (failed > jobs.length * 0.1 || missing.length) throw new Error(`forecast run incomplete (${failed} of ${jobs.length} pieces missing)`);
  return { meta: { run: iso(run), box: BOX, w, h, hours: HOURS, first: iso(steps[0]), vars: Object.fromEntries(keys.map((k) => [k, VARS[k].k])), order: keys, pieces: jobs.length, failed, gaps, built: new Date().toISOString(), source: 'Environment and Climate Change Canada, HRDPS 2.5 km' }, data };
}

// The model gives no snow depth over water, so a shoreline town or an island would read bare. Cells that are
// mostly bay take the depth of the land cells around them. Land share comes from the terrain file.
export function landShare(w, h) {
  const m = JSON.parse(fs.readFileSync(path.join(HERE, 'data', 'map.json'), 'utf8')), b = fs.readFileSync(path.join(HERE, 'data', 'terrain.bin')), [W, H] = m.size, land = new Float32Array(w * h), n = new Float32Array(w * h);
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const lon = m.box.w + (x + 0.5) / W * (m.box.e - m.box.w), lat = m.box.n - (y + 0.5) / H * (m.box.n - m.box.s), i = Math.floor((lon - BOX.w) / (BOX.e - BOX.w) * w), j = Math.floor((BOX.n - lat) / (BOX.n - BOX.s) * h); n[j * w + i]++; if (b.readUInt16LE((y * W + x) * 2) > 1763) land[j * w + i]++; }
  return land.map((v, i) => (n[i] ? v / n[i] : -1)); // -1: outside the terrain
}
export function landDepth(a, w, h) {
  const share = landShare(w, h), n = w * h;
  for (let t = 0; t < a.length / n; t++) { const o = t * n, src = a.slice(o, o + n);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = j * w + i; if (share[c] < 0 || share[c] >= 0.7) continue; let s = 0, k = 0;
      for (let r = 1; r <= 5 && k < 3; r++) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { if (Math.max(Math.abs(x), Math.abs(y)) !== r) continue; const ii = i + x, jj = j + y; if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue; const q = jj * w + ii; if (share[q] >= 0.7) { s += src[q]; k++; } }
      if (k) a[o + c] = Math.round(s / k); } }
}

export function saveRun({ meta, data }) {
  const buf = Buffer.concat(meta.order.map((k) => Buffer.from(data[k].buffer)));
  fs.writeFileSync(path.join(CACHE, BIN_FILE + '.tmp'), buf); fs.renameSync(path.join(CACHE, BIN_FILE + '.tmp'), path.join(CACHE, BIN_FILE));
  writeCache(RUN_FILE, meta);
}
let held;
export function loadRun() {
  const meta = readCache(RUN_FILE); if (!meta) return null;
  if (held?.meta.built === meta.built) return held;
  const b = fs.readFileSync(path.join(CACHE, BIN_FILE)), n = meta.w * meta.h * meta.hours, data = {};
  if (b.length !== n * 2 * meta.order.length) return null;
  meta.order.forEach((k, i) => { data[k] = new Int16Array(b.buffer.slice(b.byteOffset + i * n * 2, b.byteOffset + (i + 1) * n * 2)); });
  return (held = { meta, data });
}
// value of one variable at a place and hour index; wind direction takes the nearest cell because it wraps
export function at(run, k, place, i) {
  const { meta: m, data } = run, n = m.w * m.h; if (i < 0 || i >= m.hours) return null;
  const dx = (m.box.e - m.box.w) / m.w, dy = (m.box.n - m.box.s) / m.h, x = (place.lon - m.box.w) / dx - 0.5, y = (m.box.n - place.lat) / dy - 0.5;
  const a = data[k], o = i * n, v = (xx, yy) => a[o + Math.max(0, Math.min(m.h - 1, yy)) * m.w + Math.max(0, Math.min(m.w - 1, xx))];
  if (k === 'dir' || k === 'sky') { const q = v(Math.round(x), Math.round(y)); return q === -32768 ? null : q / m.vars[k]; }
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, c = [v(x0, y0), v(x0 + 1, y0), v(x0, y0 + 1), v(x0 + 1, y0 + 1)];
  if (c.includes(-32768)) return null;
  return (c[0] * (1 - fx) * (1 - fy) + c[1] * fx * (1 - fy) + c[2] * (1 - fx) * fy + c[3] * fx * fy) / m.vars[k];
}
export const hourIndex = (run, t) => Math.round((t - Date.parse(run.meta.first)) / HOUR);
