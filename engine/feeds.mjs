// The smaller feeds: the official Midland forecast, warnings, 15-day odds, radar times, space weather, lake water.
import { get, pool, HOUR, iso, round } from './net.mjs';
import { MIDLAND } from './stations.mjs';
const API = 'https://api.weather.gc.ca/collections', GEO = 'https://geo.weather.gc.ca/geomet';
const en = (x) => (x && typeof x === 'object' && 'en' in x ? x.en : x) ?? null;
const num = (x) => { const v = en(x); return v == null || v === '' || !Number.isFinite(+v) ? null : +v; };

export async function readCity() {
  const p = (await get(`${API}/citypageweather-realtime/items/on-169?f=json&lang=en`)).properties;
  const c = p.currentConditions || {}, f = p.forecastGroup || {};
  const temp = (x) => (x.temperatures?.temperature || []).map((t) => ({ kind: en(t.class), v: num(t.value) }));
  return {
    station: en(c.station?.value), stationTime: en(c.timestamp), stationTemp: num(c.temperature?.value), issued: en(f.timestamp),
    normals: Object.fromEntries((f.regionalNormals?.temperature || []).map((t) => [en(t.class), num(t.value)])),
    periods: (f.forecasts || []).map((x) => ({
      name: en(x.period?.textForecastName), text: en(x.textSummary), short: en(x.abbreviatedForecast?.textSummary), icon: num(x.abbreviatedForecast?.icon?.value),
      pop: num(x.abbreviatedForecast?.pop?.value ?? x.abbreviatedForecast?.pop), ...Object.fromEntries(temp(x).map((t) => [t.kind, t.v])), uv: num(x.uv?.index), windchill: num(x.windChill?.calculated?.[0] ?? x.windChill?.calculated),
    })),
    hourly: (p.hourlyForecastGroup?.hourlyForecasts || []).map((h) => ({ t: Date.parse(en(h.timestamp)), text: en(h.condition), icon: num(h.iconCode?.value), temp: num(h.temperature?.value), pop: num(h.lop?.value), wind: num(h.wind?.speed?.value), gust: num(h.wind?.gust?.value), dir: en(h.wind?.direction?.value ?? h.wind?.direction), chill: num(h.windChill?.value) })),
    warnings: (p.warnings || []).map((w) => ({ text: en(w.description), type: en(w.type), url: en(w.url), expires: en(w.expiryTime) })).filter((w) => w.text && !/ended/i.test(w.type || '')),
  };
}

async function point(layer, time, d = 0.03, at = MIDLAND, run = null) {
  const q = new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetFeatureInfo', layers: layer, query_layers: layer, crs: 'EPSG:4326', bbox: [at.lat - d, at.lon - d, at.lat + d, at.lon + d].join(), width: 3, height: 3, i: 1, j: 1, info_format: 'application/json', time }); if (run) q.set('dim_reference_time', run);
  const f = (await get(`${GEO}?${q}`, { tries: 2 })).features || [];
  if (!f.length) return null;
  const far = (x) => { const [lo, la] = x.geometry?.coordinates || [at.lon, at.lat]; return (lo - at.lon) ** 2 + (la - at.lat) ** 2; };
  const b = f.reduce((a, x) => (far(x) < far(a) ? x : a)); return Number.isFinite(+b.properties.value) ? { v: +b.properties.value, run: b.properties.dim_reference_time } : null;
}

// Twenty-one runs of the global model: how many of them give snow, rain or a thaw on each day.
const G = 'GEPS.DIAG.24_';
const ODDS = { hi: 'T8.ERC50', hi10: 'T8.ERC10', hi90: 'T8.ERC90', lo: 'T7.ERC50', snow: 'SNMM.ERGE2.5', snowBig: 'SNMM.ERGE10', rain: 'RNMM.ERGE5', sn10: 'SNMM.ERC10', sn90: 'SNMM.ERC90', rn10: 'RNMM.ERC10', rn90: 'RNMM.ERC90' }; // the last four are the range eight in ten of the runs fall in: mm of water, and a mm of snow's water is about a cm of snow
export async function readOdds() {
  const t0 = Math.floor((Date.now() - 12 * HOUR) / (24 * HOUR)) * 24 * HOUR + 12 * HOUR; // days run 7 AM to 7 AM
  const days = Array.from({ length: 14 }, (_, i) => t0 + (i + 1) * 24 * HOUR), jobs = [];
  // a run from the evening counts its days from evening to evening, so the days here are only in the runs made at 7 AM: the newest of those that is out
  let ref = null; for (const t of [t0, t0 - 24 * HOUR]) if (!ref && await point(G + ODDS.hi, iso(days[2]), 0.2, MIDLAND, iso(t)).catch(() => null)) ref = iso(t); if (!ref) throw new Error('15-day odds not available');
  days.forEach((t, i) => Object.entries(ODDS).forEach(([k, l]) => jobs.push([i, k, G + l, t])));
  const got = await pool(jobs, 6, ([, , l, t]) => point(l, iso(t), 0.2, MIDLAND, ref));
  const out = days.map((t) => ({ from: iso(t - 24 * HOUR), to: iso(t), date: iso(t - 24 * HOUR).slice(0, 10) })); let run = null;
  got.forEach((g, j) => { if (g && !g.error) { out[jobs[j][0]][jobs[j][1]] = round(g.v, 1); run ??= g.run; } });
  const ok = out.filter((d) => d.hi != null); if (ok.length < 5) throw new Error('15-day odds not available');
  return { run, members: 21, days: ok };
}

export async function readUpper() { // air 1.5 km up, for the lake-effect check
  const t0 = Math.floor(Date.now() / (3 * HOUR)) * 3 * HOUR, steps = Array.from({ length: 17 }, (_, i) => t0 + i * 3 * HOUR);
  const got = await pool(steps, 5, (t) => point('RDPS_10km_AirTemp_850mb', iso(t)));
  const v = steps.map((t, i) => [t, got[i] && !got[i].error ? round(got[i].v) : null]).filter((x) => x[1] != null);
  if (v.length < 6) throw new Error('upper air not available'); return v;
}
// The water by hour, from Environment Canada's 1 km lake models (Water Cycle Prediction System, and the wave model): half a metre down, and how high the waves are.
// Two places: Midland harbour, and the open southern bay 33 km west of it. Three days of temperature, two of waves. A model, not a thermometer.
export const WATER = { town: { lat: 44.76, lon: -79.885 }, bay: { lat: 44.85, lon: -80.3 } };
export async function readWater() {
  const t0 = Math.floor(Date.now() / (3 * HOUR)) * 3 * HOUR, steps = Array.from({ length: 25 }, (_, i) => t0 + i * 3 * HOUR), jobs = [];
  for (const p of ['town', 'bay']) steps.forEach((t, i) => { jobs.push([p, 'temp', i, 'WCPS_1km_SeaWaterPotentialTemp_0.5m', t]); if (i < 16) jobs.push([p, 'wave', i, 'RDWPS-Lake-Huron-Michigan_1km_HTSGW', t]); });
  const got = await pool(jobs, 6, ([p, , , l, t]) => point(l, iso(t), 0.006, WATER[p])), out = { t: steps, town: { temp: [], wave: [] }, bay: { temp: [], wave: [] }, run: null };
  jobs.forEach(([p, k, i], j) => { const g = got[j], v = g && !g.error ? g.v : null; out[p][k][i] = v == null ? null : k === 'temp' ? round(v - 273.15, 1) : round(v, 2); if (v != null && k === 'temp') out.run ??= g.run; });
  if (out.town.temp.filter((v) => v != null).length < 12) throw new Error('water temperature not available'); return out;
}
export async function readLake() {
  const l = (await get('https://apps.glerl.noaa.gov/coastwatch/ftp/glsea/avgtemps/glsea-temps_1024_3.dat', { type: 'text' })).trim().split('\n').at(-1).trim().split(/\s+/).map(Number);
  return { date: new Date(Date.UTC(l[0], 0, l[1])).toISOString().slice(0, 10), huron: l[4] };
}
export async function readKp() {
  const d = await get('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json');
  return d.filter((x) => Date.parse(x.time_tag + 'Z') > Date.now() - 6 * HOUR).slice(0, 24).map((x) => [Date.parse(x.time_tag + 'Z'), +x.kp]);
}

// ---- radar: the last three hours, a picture every 12 minutes ----
export const RBOX = { w: -81.45, e: -79.15, s: 44.22, n: 45.62 };
export function radarTimes(now = Date.now()) { const end = Math.floor((now - 14 * 60e3) / (12 * 60e3)) * 12 * 60e3; return Array.from({ length: 16 }, (_, i) => iso(end - (15 - i) * 12 * 60e3)); }
export function radarPng(time, kind) {
  const [l, s] = kind === 'rain' ? ['RADAR_1KM_RRAI', 'Radar-Rain_Dis-8colors'] : ['RADAR_1KM_RSNO', 'Radar-Snow_Dis-8colors'];
  const q = new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetMap', layers: l, styles: s, crs: 'EPSG:4326', bbox: [RBOX.s, RBOX.w, RBOX.n, RBOX.e].join(), width: 512, height: 440, format: 'image/png', transparent: 'true', time });
  return get(`${GEO}?${q}`, { type: 'buffer' });
}
