// Keeps every feed fresh on its own clock and assembles what the pages read. Nothing is fetched unless a
// page asks; an old copy is served at once while a new one loads. A failed feed keeps its last good copy and says so.
import fs from 'node:fs';
import path from 'node:path';
import { SAVED, HERE, HOUR, readCache, writeCache, round, iso, get, pool } from './net.mjs';
import { readStations, blend, MIDLAND } from './stations.mjs';
import { loadRun, buildRun, saveRun, latestRun, at, hourIndex } from './grid.mjs';
import { readGauges } from './gauges.mjs';
import * as feeds from './feeds.mjs';
import { drive } from './drive.mjs';
import { TOWNS } from './places.mjs';
import * as I from './insights.mjs';
import { moonAt } from './sun.mjs';
import { answers } from './answers.mjs';
import { keepStory } from './story.mjs';
import { rightDay } from '../site/shared/roll.js';

const MIN = 60e3, load = (n) => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'data', n), 'utf8')); } catch { return null; } };
const hist = load('history.json'), gaugeHist = load('gauge-history.json'), proof = load('proof-estimate.json');

const FEEDS = {
  stations: { every: 10 * MIN, stale: 90 * MIN, name: 'Live stations', by: 'Environment Canada; Ontario Ministry of Transportation', run: readStations },
  city: { every: 10 * MIN, stale: 12 * HOUR, name: 'Official Midland forecast and warnings', by: 'Environment Canada', run: feeds.readCity },
  gauges: { every: 10 * MIN, stale: 3 * HOUR, name: 'Bay water levels', by: 'Canadian Hydrographic Service', run: readGauges },
  odds: { every: 6 * HOUR, stale: 30 * HOUR, name: '15-day odds from 21 model runs', by: 'Environment Canada GEPS', run: feeds.readOdds },
  upper: { every: 6 * HOUR, stale: 18 * HOUR, name: 'Air 1.5 km up', by: 'Environment Canada RDPS', run: feeds.readUpper },
  lake: { every: 12 * HOUR, stale: 96 * HOUR, name: 'Lake Huron water temperature', by: 'NOAA GLERL', run: feeds.readLake },
  water: { every: 3 * HOUR, stale: 18 * HOUR, name: 'Water temperature and waves', by: 'Environment Canada WCPS and RDWPS', run: feeds.readWater },
  kp: { every: 3 * HOUR, stale: 24 * HOUR, name: 'Northern lights index', by: 'NOAA Space Weather', run: feeds.readKp },
  bias: { every: 12 * HOUR, stale: 96 * HOUR, name: 'Forecast check', by: 'Your saved forecasts', run: readBias },
};
if (process.env.MIDLAND_APART) delete FEEDS.gauges; // the hourly job leaves the water levels out: web/worker.js asks for them itself (web/README.md)
const mem = {}, busy = {};
function slot(k) { return (mem[k] ??= readCache(`feed-${k}.json`) || { at: 0, data: null, error: null, tried: 0 }); }
export async function refresh(k) {
  return (busy[k] ??= (async () => {
    const s = slot(k); s.tried = Date.now();
    try { const data = await FEEDS[k].run(); if (Array.isArray(data) && !data.length) throw new Error('no readings'); mem[k] = { at: Date.now(), tried: Date.now(), data, error: null }; writeCache(`feed-${k}.json`, mem[k]); }
    catch (e) { s.error = e.message; } finally { delete busy[k]; }
  })());
}
let gridBusy = null, gridError = null, gridTried = 0;
export function refreshGrid() {
  const want = latestRun(), have = loadRun()?.meta.run;
  if (gridBusy || have === iso(want) || Date.now() - gridTried < 12 * MIN) return gridBusy;
  gridTried = Date.now();
  gridBusy = (async () => {
    try { saveRun(await buildRun(want)); gridError = null; }
    catch (e) { gridError = e.message; const older = want - 6 * HOUR; if (!have || Date.parse(have) < older) { try { saveRun(await buildRun(older)); gridError = null; } catch (x) { gridError = x.message; } } }
    finally { gridBusy = null; }
  })();
  return gridBusy;
}

// The day-before Environment Canada high against what the airport measured, last 35 days.
async function readBias() {
  const caps = JSON.parse(fs.readFileSync(path.join(SAVED, 'ec-forecasts.json'), 'utf8')).captures.map(rightDay), now = Date.now(), by = {};
  const act = (await get('https://api.weather.gc.ca/collections/climate-daily/items?f=json&CLIMATE_IDENTIFIER=6117700&sortby=-LOCAL_DATE&limit=45')).features.map((x) => [x.properties.LOCAL_DATE.slice(0, 10), x.properties.MAX_TEMPERATURE]).filter((x) => x[1] != null);
  for (const c of caps) { const t = Date.parse(c.issuedAt || c.capturedAt); if (now - t > 47 * 24 * HOUR) continue; const d = I.ymd(t + 24 * HOUR), v = c.forecasts?.[d]?.high; if (v != null && (!by[d] || t > by[d].t)) by[d] = { t, v }; }
  const rows = act.filter(([d]) => by[d] && now - Date.parse(d) < 36 * 24 * HOUR).map(([d, a]) => ({ date: d, fc: by[d].v, act: a, miss: round(by[d].v - a) }));
  if (!rows.length) throw new Error('no saved forecasts to check');
  const worst = rows.reduce((p, x) => (Math.abs(x.miss) > Math.abs(p.miss) ? x : p));
  return { n: rows.length, mean: round(rows.reduce((s, x) => s + x.miss, 0) / rows.length, 2), mae: round(rows.reduce((s, x) => s + Math.abs(x.miss), 0) / rows.length, 2), worst, rows: rows.sort((a, b) => a.date.localeCompare(b.date)) };
}

const FADE = 3; // hours; tools/prove_decay.mjs found nothing longer does better
const chill = (t, w) => (t <= 10 && w >= 5 ? 13.12 + 0.6215 * t - 11.37 * w ** 0.16 + 0.3965 * t * w ** 0.16 : t);
export function hourly(run, place, now, miss = 0, est = null) {
  if (!run) return []; const i0 = Math.max(0, hourIndex(run, Math.floor(now / HOUR) * HOUR)), out = [];
  for (let i = i0; i < run.meta.hours; i++) {
    const g = (k) => at(run, k, place, i), sn = Math.max(0, g('snowWater') ?? 0), pr = Math.max(0, g('precip') ?? 0), temp = g('temp'); if (temp == null) continue;
    const when = Date.parse(run.meta.first) + i * HOUR, t = i === i0 && est != null ? est : temp + miss * Math.exp(-Math.max(0, when - now) / HOUR / FADE), wind = g('wind');
    out.push({ t: Date.parse(run.meta.first) + i * HOUR, temp: round(t), feels: round(chill(t, wind)), wind: round(wind, 0), gust: round(Math.max(wind, g('gust') ?? wind), 0), dir: g('dir'), sky: g('sky'), pop: round(g('pop'), 0), rain: round(Math.max(0, pr - sn), 2), snow: round(sn, 2), squall: round(g('squall'), 0), ice: round(g('ice'), 0), blow: round(g('blow'), 0), depth: round(g('depth')) });
  }
  return out;
}

function needs(h, now) {
  const day = h.filter((x) => { const q = I.localHour(x.t); return x.t < now + 30 * HOUR && q >= 7 && q <= 21; }).slice(0, 15), all24 = h.slice(0, 24); if (!day.length) return [];
  const name = I.ymd(day[0].t) === I.ymd(now) ? 'today' : 'tomorrow', lo = Math.min(...day.map((x) => x.feels)), wet = day.filter((x) => x.rain >= 0.2), snow = all24.reduce((s, x) => s + x.snow, 0), am = h.find((x) => I.localHour(x.t) === 7), n = (v) => `${Math.round(v)}°`.replace('-', '−').replace('−0°', '0°');
  const night = am ? h.filter((x) => x.t <= am.t && x.t > am.t - 9 * HOUR) : [], frost = am && am.temp <= -1 && (night.some((x) => x.snow > 0.1) || Math.min(...night.map((x) => x.sky ?? 9)) <= 4), gust = Math.max(...day.map((x) => x.gust));
  return [
    { k: 'coat', label: 'Coat', yes: lo < 12, answer: lo < -12 ? 'Parka' : lo < 0 ? 'Winter coat' : lo < 7 ? 'Warm jacket' : lo < 14 ? 'Light jacket' : 'No', why: `Feels like ${n(lo)} at its coldest between 7 AM and 9 PM ${name}.` },
    { k: 'umbrella', label: 'Umbrella', yes: wet.length > 0, answer: wet.length ? 'Yes' : 'No', why: wet.length ? `Rain from about ${I.hr(wet[0].t)}, ${round(wet.reduce((s, x) => s + x.rain, 0))} mm in all.` : `No rain on the model from 7 AM to 9 PM ${name}.` },
    { k: 'scraper', label: 'Scraper', yes: !!frost, answer: frost ? 'Yes' : 'No', why: am ? `${n(am.temp)} at 7 AM${frost ? ' after a clear or snowy night' : ''}.` : 'No 7 AM forecast yet.' },
    { k: 'shovel', label: 'Shovel', yes: snow >= 2, answer: snow >= 2 ? `${Math.round(snow)} cm` : 'No', why: snow >= 0.3 ? `About ${Math.max(1, Math.round(snow))} cm in the next 24 hours.` : 'No snow worth moving in the next 24 hours.' },
    { k: 'hat', label: 'Hold your hat', yes: gust >= 45, answer: gust >= 45 ? 'Yes' : 'No', why: `Strongest gust ${Math.round(gust)} km/h ${name}.` },
  ];
}

export async function state({ wait = false } = {}) {
  const now = Date.now(), due = Object.keys(FEEDS).filter((k) => { const s = slot(k); return now - s.at > FEEDS[k].every && now - s.tried > 45e3; });
  const jobs = due.map((k) => refresh(k)); const empty = due.filter((k) => !slot(k).data), g = refreshGrid();
  if (wait) await Promise.all([...jobs, g]);
  else if (empty.length) await Promise.race([Promise.all(empty.map((k) => busy[k])), new Promise((r) => setTimeout(r, 9000))]);
  return assemble(Date.now());
}
export function assemble(now, override = {}) {
  const d = {}, sources = [];
  for (const k of Object.keys(FEEDS)) { const s = override[k] ? { at: now, data: override[k] } : slot(k), old = now - s.at > FEEDS[k].stale; d[k] = old ? null : s.data; sources.push({ key: k, name: FEEDS[k].name, by: FEEDS[k].by, at: s.at || null, ok: !!d[k], loading: !!busy[k], error: s.error || (old && s.data ? 'too old to show' : null) }); }
  const run = override.run ?? loadRun(), usable = run && hourIndex(run, now) < run.meta.hours - 6 ? run : null;
  sources.push({ key: 'grid', name: '2.5 km forecast, hour by hour', by: 'Environment Canada HRDPS', at: run ? Date.parse(run.meta.run) : null, ok: !!usable, loading: !!gridBusy, error: gridError });
  const st = (d.stations || []).filter((s) => !/pilot/i.test(s.name)), i = usable ? hourIndex(usable, now) : -1;
  const near = st.filter((s) => s.km <= 75), grid = (p) => { if (!usable) return null; const x = Math.max(0, (now - Date.parse(usable.meta.first)) / HOUR), a = Math.floor(x), p0 = at(usable, 'temp', p, a), p1 = at(usable, 'temp', p, a + 1); return p0 == null || p1 == null ? p0 : p0 + (p1 - p0) * (x - a); };
  let est = usable && near.length ? blend(MIDLAND, grid, near) : null, how = 'model corrected by live stations';
  if (est == null && near.length) { est = near[0].temp; how = `${near[0].name} station`; }
  const miss = est != null && usable ? est - grid(MIDLAND) : 0, h = hourly(usable, MIDLAND, now, miss, est);
  const w0 = h[0], today = I.ymd(now);
  const findings = [I.harbour(d.gauges, gaugeHist, now), I.road(st, MIDLAND), I.spread(st, est), I.thaw(h, d.odds, now), I.christmas(hist, d.odds, h, now), I.nearRecord(hist, d.odds, now, d.city), I.daylight(now), I.lakeEffect(d.upper, d.lake, h, now), I.bias(d.bias)].filter(Boolean).sort((a, b) => b.score - a.score);
  const towns = TOWNS.map((t) => { const g = grid(t), b = g == null || !st.length ? null : blend(t, grid, st), q = hourly(usable, t, now, b == null ? 0 : b - g, b); return { ...t, miss: b == null ? 0 : round(b - g, 2), snow: round(q.reduce((s, x) => s + x.snow, 0)), rain: round(q.reduce((s, x) => s + x.rain, 0)), depth0: q[0]?.depth ?? null, depth1: q.at(-1)?.depth ?? null, temp: q[0]?.temp ?? null }; });
  const out = {
    now, tz: 'America/Toronto', place: 'Midland, Ontario',
    midland: est == null ? null : { temp: round(est), how, feels: w0 ? round(chill(est, w0.wind)) : null, wind: w0?.wind ?? null, gust: w0?.gust ?? null, dir: w0?.dir ?? null, sky: w0?.sky ?? null, rain: w0?.rain ?? 0, snow: w0?.snow ?? 0, depth: w0?.depth ?? null, stations: near.length },
    hours: h, needs: needs(h, now), findings, city: d.city, stations: st, gauges: d.gauges, odds: d.odds, towns, drive: drive(usable, st, now),
    upper: d.upper, lake: d.lake, water: d.water ?? null, kp: d.kp, bias: d.bias, proof, moon: moonAt(now), onThisDay: hist?.byDay[today.slice(5)] ? { date: today, all: hist.byDay[today.slice(5)].all } : null,
    christmas: hist?.christmas ?? null, gaugeHistory: gaugeHist ? { daily: gaugeHist.daily, swings: gaugeHist.swings, abs3h: gaugeHist.abs3h, hours: gaugeHist.hours } : null,
    grid: run ? run.meta : null, radar: feeds.radarTimes(now), sources,
  };
  out.answers = answers(out);
  keepStory();
  return out;
}
