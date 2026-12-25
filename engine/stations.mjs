// Live thermometers around Midland: Environment Canada stations plus the Ministry of Transportation's
// road weather stations, which read the pavement as well as the air.
import { PUBLIC, get, pool, readCache, writeCache, round, HOUR } from './net.mjs';
import { BOX } from './grid.mjs';

export const MIDLAND = { lat: 44.7505, lon: -79.8850, elev: 190 };
export function km(a, b) {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371;
}
const DD = 'https://dd.weather.gc.ca';
const API = 'https://api.weather.gc.ca/collections';
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
// a sensor fault can send anything; readings outside these limits are dropped
const OK = { temp: [-55, 45], dew: [-60, 35], rh: [0, 100], wind: [0, 200], gust: [0, 250], dir: [0, 360], vis: [0, 100], mslp: [920, 1070], rain1: [0, 150], rain24: [0, 400], road: [-50, 70], roadFreeze: [-40, 1], salt: [0, 100], under: [-20, 35], snow: [0, 400] };
const clean = (o) => { for (const k in OK) if (o[k] != null && (o[k] < OK[k][0] || o[k] > OK[k][1])) o[k] = null; return o; };
const n = (v) => (v == null || v === '' || v === 'MSNG' || !Number.isFinite(+v) ? null : +v);

// ---- station lists (positions change rarely: refreshed weekly) ----
export async function stationList() {
  const c = readCache('station-list.json');
  if (c && Date.now() - c.at < 7 * 24 * HOUR) return c.list;
  const bbox = `${BOX.w},${BOX.s},${BOX.e},${BOX.n}`;
  const [ec, mto] = await Promise.all([
    get(`${API}/swob-stations/items?f=json&bbox=${bbox}&limit=200`),
    PUBLIC ? { features: [] } : get(`${API}/swob-partner-stations/items?f=json&bbox=${bbox}&limit=300`),
  ]);
  const list = [];
  for (const f of ec.features) {
    const p = f.properties, [lon, lat] = f.geometry.coordinates;
    list.push({ id: p.msc_id, name: nice(p.name), lon, lat, net: 'EC' });
  }
  for (const f of mto.features) {
    const p = f.properties, [lon, lat] = f.geometry.coordinates;
    if (!/^ON_MTO_/.test(p.msc_id || '')) continue;
    list.push({ id: p.msc_id, name: p.name_en.replace(/^[A-Z]+-\d+\s+/, ''), lon, lat, net: 'MTO', dir: p.iata_id.toLowerCase() });
  }
  list.forEach((s) => { s.km = round(km(MIDLAND, s), 0); });
  list.sort((a, b) => a.km - b.km);
  writeCache('station-list.json', { at: Date.now(), list });
  return list;
}
const nice = (s) => (/^[A-Z]/.test(s) && s === s.toUpperCase()
  ? s.toLowerCase().replace(/\s*\((aut|auto)\)/, '').replace(/(^|[\s-])\w/g, (m) => m.toUpperCase()).replace('Provincial Park', 'Beach') : s);

// ---- readings ----
export function parseMto(xml) {
  const v = {};
  for (const m of xml.matchAll(/<element name="([^"]+)" uom="[^"]*" value="([^"]*)"/g)) v[m[1]] ??= m[2];
  return clean({
    t: Date.parse(v.date_tm), temp: n(v.air_temp), dew: n(v.dwpt_temp), rh: n(v.rel_hum),
    wind: n(v.avg_wnd_spd_10m_pst2mts) ?? n(v.avg_wnd_spd_10m_pst10mts), gust: n(v.max_wnd_spd_10m_pst10mts), dir: n(v.avg_wnd_dir_10m_pst2mts) ?? n(v.avg_wnd_dir_10m_pst10mts),
    vis: n(v.vis), mslp: n(v.mslp), rain1: n(v.pcpn_amt_pst1hr), rain24: n(v.pcpn_amt_pst24hrs),
    road: n(v.pvmnt_sfc_temp_1), roadFreeze: n(v.sfc_frzng_pt_1), salt: n(v.pvmnt_sfc_salnty_1), under: n(v.subsfc_temp_150cm_dpth_1),
  });
}
function parseEc(p) {
  const g = (k) => n(p[k] ?? p[k + '-value']);
  return clean({
    t: Date.parse(p['date_tm-value'] || p.obs_date_tm), temp: g('air_temp'), dew: g('dwpt_temp'), rh: g('rel_hum'),
    wind: g('avg_wnd_spd_10m_pst10mts') ?? g('avg_wnd_spd_10m_pst2mts'), gust: g('max_wnd_gst_spd_10m_pst10mts') ?? g('max_wnd_spd_10m_pst10mts'), dir: g('avg_wnd_dir_10m_pst10mts') ?? g('avg_wnd_dir_10m_pst2mts'),
    vis: g('vis') ?? g('avg_vis_pst10mts'), mslp: g('mslp'), rain1: g('pcpn_amt_pst1hr'), snow: g('avg_snw_dpth_pst5mts') ?? g('snw_dpth'),
  });
}
// the names of the files in one road station's folder for one UTC day, oldest first
export async function mtoFiles(s, day) {
  const h = await get(`${DD}/${day}/WXO-DD/observations/swob-ml/partners/on-mto/${day}/${s.dir}/`, { type: 'text', timeout: 12000 });
  return [...h.matchAll(/href="([^"]+swob\.xml)"/g)].map((m) => m[1]);
}
export async function mtoRead(s, day, file) {
  return parseMto(await get(`${DD}/${day}/WXO-DD/observations/swob-ml/partners/on-mto/${day}/${s.dir}/${file}`, { type: 'text', timeout: 12000 }));
}
export async function ecRange(s, from, to, limit = 1) {
  const d = await get(`${API}/swob-realtime/items?f=json&msc_id-value=${encodeURIComponent(s.id)}&limit=${limit}&sortby=-date_tm-value&datetime=${new Date(from).toISOString()}/${new Date(to).toISOString()}`, { timeout: 25000 });
  return d.features.map((f) => parseEc(f.properties)).filter((o) => Number.isFinite(o.t));
}

// a reading that did not arrive leaves the last one standing for up to 90 minutes, with its own time on it
export const keep = (fresh, old, now) => (fresh && !fresh.error ? fresh : old && now - old.t < 1.5 * HOUR ? old : null);
export async function readStations() {
  const list = await stationList(), now = Date.now();
  const got = await pool(list, 6, async (s) => {
    if (s.net === 'EC') return (await ecRange(s, now - 3 * HOUR, now))[0];
    let day = ymd(now), f = [];
    try { f = await mtoFiles(s, day); } catch { /* nothing yet this UTC day */ }
    if (!f.length) { day = ymd(now - 24 * HOUR); f = await mtoFiles(s, day); }
    return f.length ? mtoRead(s, day, f.at(-1)) : null;
  });
  const out = [], held = new Map((readCache('feed-stations.json')?.data || []).map((o) => [o.id, o])); // one bad sweep must not wipe out thirty good readings
  list.forEach((s, i) => { const o = keep(got[i], held.get(s.id), now); if (o && !o.error && now - o.t < 3 * HOUR && o.temp != null) out.push({ ...s, ...o }); });
  return out;
}

// ---- the Midland estimate ----
// The model gives the shape of the temperature field; each thermometer says how far off the model is
// where it stands. Midland gets the model value plus the nearby misses, nearest first.
// A second, short-range pass then pulls in what a thermometer right beside the spot still disagrees with.
export const REACH = 35, HOLD = 0.3, CLOSE = 10, HOLD2 = 0.25;
export function blend(at, grid, obs, passes = 2) {
  const near = obs.map((o) => ({ o, g: grid(o) })).filter((x) => x.g != null && x.o.temp != null), miss = (p) => { let sw = HOLD, sr = 0; for (const { o, g } of near) { const w = Math.exp(-((km(p, o) / REACH) ** 2)); sw += w; sr += w * (o.temp - g); } return sr / sw; };
  const base = grid(at); if (base == null) return null; const first = base + miss(at); if (passes < 2) return first;
  let sw = HOLD2, sr = 0; for (const { o, g } of near) { const d = km(at, o); if (d > CLOSE * 3) continue; const w = Math.exp(-((d / CLOSE) ** 2)); sw += w; sr += w * (o.temp - g - miss(o)); }
  return first + sr / sw;
}
