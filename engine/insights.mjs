// What is worth knowing right now, worked out from the feeds. Each finding is one plain statement with a
// number and a name, the working behind it, and a score. The page leads with the highest score.
import { round, HOUR } from './net.mjs';
import { riseSet } from './sun.mjs';

const TZ = 'America/Toronto', f = (o) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, ...o });
export const hm = (t) => f({ hour: 'numeric', minute: '2-digit' }).format(t).replace(/\./g, '').toUpperCase().replace('A M', 'AM').replace('P M', 'PM');
export const hr = (t) => { const s = f({ hour: 'numeric', hourCycle: 'h12' }).format(t).replace(/\./g, '').toUpperCase(); return s; };
export const wd = (t) => f({ weekday: 'long' }).format(t);
export const ymd = (t) => f({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
export const localHour = (t) => +f({ hour: 'numeric', hourCycle: 'h23' }).format(t);
const deg = (v) => { const r = Math.round(v); return `${r === 0 ? 0 : r}°`.replace('-', '−'); };
const deg1 = (v) => `${(Math.round(v * 10) / 10).toFixed(1)}°`.replace('-', '−');
const when = (t, now) => { const d = ymd(t) === ymd(now) ? (localHour(t) >= 18 ? 'tonight' : 'today') : wd(t); return `${d} at ${hr(t)}`; };
const noonOf = (key) => Date.parse(key + 'T17:00:00Z');
const cm = (v) => (v < 1 ? 'under 1 cm' : `about ${Math.round(v)} cm`);

export function harbour(g, hist, now) {
  const m = g?.gauges.find((x) => x.key === 'midland'); if (!m || !hist) return null;
  const p = m.past, at = (t) => { let b = null; for (const q of p) if (Math.abs(q[0] - t) <= 10 * 60e3 && (!b || Math.abs(q[0] - t) < Math.abs(b[0] - t))) b = q; return b; };
  let best = null;
  for (const q of p) { if (now - q[0] > 14 * HOUR) continue; const o = at(q[0] - 3 * HOUR); if (o) { const v = q[1] - o[1]; if (!best || Math.abs(v) > Math.abs(best.v)) best = { v, t: q[0], from: o[1], to: q[1] }; } }
  if (!best) return null;
  const c = Math.round(Math.abs(best.v) * 100), share = hist.table[Math.min(59, c)], dir = best.v < 0 ? 'fell' : 'rose', ago = (now - best.t) / HOUR;
  const all = g.gauges.map((x) => { const last = x.past.at(-1), day = x.past.filter((q) => q[0] > now - 72 * HOUR), mean = day.reduce((s, q) => s + q[1], 0) / day.length; return { name: x.name, off: Math.round((last[1] - mean) * 100), t: last[0] }; });
  return { id: 'harbour', room: 'harbour', score: share < 0.002 ? 92 : Math.min(76, 88 - Math.sqrt(share) * 100 + (ago < 4 ? 4 : 0)),
    title: `Midland harbour ${dir} ${c} cm in three hours`,
    detail: share < 0.2 ? `Between ${hm(best.t - 3 * HOUR)} and ${hm(best.t)} the water at the town gauge ${dir} ${c} cm. A change that big shows up in about 1 hour in ${Math.round(1 / Math.max(share, 1e-5)).toLocaleString('en-CA')} since October 2020.` : `The town gauge has moved ${c} cm at most over any three hours since this time last night. That is an ordinary day for the harbour.`,
    source: `Canadian Hydrographic Service gauge 11445, ${hist.hours.toLocaleString('en-CA')} hours on file`, data: { ...best, cm: c, share, all } };
}

export function road(stations, midland) {
  const r = stations.filter((s) => s.road != null && s.km <= 45); if (!r.length) return null;
  const s = r[0], gap = s.road - s.temp, wet = s.dew != null && s.road <= s.dew + 0.3, cold = s.road <= 0, held = s.salt > 0 && s.roadFreeze != null;
  const colder = r.filter((x) => x.road <= 0).length;
  const title = cold && s.temp > 0 ? `Highway 400 at Waubaushene is below freezing at ${deg1(s.road)}, though the air is ${deg1(s.temp)}` : `The road at ${s.name} is ${deg1(s.road)}, ${Math.abs(gap) < 0.3 ? 'the same as the air' : `${deg1(Math.abs(gap))} ${gap < 0 ? 'colder' : 'warmer'} than the air`}`;
  const parts = [];
  if (cold && held) parts.push(s.road < s.roadFreeze ? `The brine on it now freezes at ${deg1(s.roadFreeze)}, so new moisture can freeze.` : `The brine on it holds to ${deg1(s.roadFreeze)}, so the surface should stay wet, not icy.`);
  if (cold && s.dew != null) parts.push(wet ? `The dew point is ${deg1(s.dew)}, close enough for frost to form on the pavement.` : `The dew point is ${deg1(s.dew)}, too dry for frost to form on it by itself.`);
  parts.push(`${colder} of the ${r.length} road sensors within 45 km read below zero.`);
  return { id: 'road', room: 'roads', score: cold ? 72 + (wet ? 14 : 0) + (s.temp > 0 ? 8 : 0) : 25, title, detail: parts.join(' '), source: `Ontario Ministry of Transportation sensor at ${s.name}, ${hm(s.t)}`, data: { name: s.name, road: s.road, air: s.temp, dew: s.dew, freeze: s.roadFreeze, salt: s.salt, under: s.under, t: s.t } };
}

export function spread(stations, est) {
  const n = stations.filter((s) => s.km <= 75), a = [...n].sort((x, y) => x.temp - y.temp); if (a.length < 6) return null;
  const lo = a[0], hi = a.at(-1), d = hi.temp - lo.temp, air = n.find((s) => s.name === 'Barrie-Oro');
  return { id: 'spread', room: 'now', score: 30 + d * 4, title: `It is ${deg1(hi.temp)} at ${hi.name} and ${deg1(lo.temp)} at ${lo.name}`,
    detail: `That is ${deg1(d)} apart across ${n.length} live stations within 75 km of town. ${air && est != null ? `Midland works out to ${deg1(est)}; the airport near Barrie that most pages quote reads ${deg1(air.temp)}.` : ''}`, source: 'Environment Canada and Ministry of Transportation stations', data: { lo: lo.name, hi: hi.name, d: round(d) } };
}

export function thaw(h, odds, now) {
  if (!h?.length) return null;
  const d0 = h[0].depth, end = h.at(-1), rain = h.reduce((s, x) => s + Math.max(0, x.rain), 0), snow = h.reduce((s, x) => s + x.snow, 0), max = h.reduce((a, x) => (x.temp > a.temp ? x : a));
  const gone = d0 >= 1.5 ? h.find((x) => x.depth < 1) : null, wetFrom = h.find((x) => x.rain >= 0.2);
  if (rain >= 3) {
    return { id: 'rain', room: 'snow', score: 66 + Math.min(20, rain) + (gone ? 10 : 0), title: gone ? `${wd(wetFrom.t)}'s rain takes the snow: ${Math.round(rain)} mm by ${when(end.t, now)}` : `${Math.round(rain)} mm of rain is due by ${when(end.t, now)}`,
      detail: `Rain starts about ${when(wetFrom.t, now)} and it reaches ${deg(max.temp)}. ${gone ? `The model has ${Math.round(d0)} cm on the ground in Midland now and under 1 cm by ${when(gone.t, now)}.` : ''}`, source: 'Environment Canada 2.5 km model', data: { rain: round(rain), gone: gone?.t ?? null, d0: round(d0) } };
  }
  if (snow >= 1) { const first = h.find((x) => x.snow >= 0.1); return { id: 'snow', room: 'snow', score: 55 + Math.min(40, snow * 2.5), title: `${cm(snow).replace(/^a/, 'A').replace(/^u/, 'U')} of snow for Midland by ${when(end.t, now)}`, detail: `It starts about ${when(first?.t ?? h[0].t, now)}. The ground has ${Math.round(d0)} cm now.`, source: 'Environment Canada 2.5 km model', data: { snow: round(snow) } }; }
  return null;
}

export function christmas(rec, odds, h, now) {
  const y = +ymd(now).slice(0, 4), md = ymd(now).slice(5); if (md < '12-10' || now >= Date.UTC(y, 11, 25, 12) || !rec) return null; // by 7 AM on the day it is no longer a forecast
  const x = rec.christmas, eve = odds?.days.find((d) => d.date === `${y}-12-24`), day = odds?.days.find((d) => d.date === `${y}-12-25`), gone = h?.find((q) => q.depth < 1);
  const base = `The Midland area had 2 cm or more on the ground on ${x.white} of ${x.n} Christmas mornings since ${x.from}.`;
  let title, detail;
  if (eve && eve.snow < 50 && gone) {
    title = `Christmas morning looks green, with ${day && day.snow >= 50 ? 'snow later in the day' : 'little snow in sight'}`;
    detail = `The ground should be bare by ${wd(gone.t)}, and ${eve.snow < 3 ? 'none' : `only ${Math.round(eve.snow / 100 * odds.members)}`} of the ${odds.members} model runs bring${eve.snow >= 3 && eve.snow < 7 ? 's' : ''} real snow before 7 AM on the 25th. ${day ? `By 7 AM on the 26th it is ${Math.round(day.snow / 100 * odds.members)} of ${odds.members}.` : ''} ${base}`;
  } else { title = `${eve ? Math.round(eve.snow) + '% of model runs bring' : 'Too early to call'} fresh snow by Christmas morning`; detail = base; }
  return { id: 'christmas', room: 'snow', score: 88, title, detail, source: 'Environment Canada 21-run model; Midland-area snow record', data: { ...x, eve, day } };
}

export function nearRecord(rec, odds, now, city) {
  if (!rec || !odds) return null; let best = null;
  for (const d of odds.days.slice(0, 7)) {
    const r = rec.byDay[d.date.slice(5)]; if (!r || r.hi.length < 3) continue;
    // two forecasts have to agree: take the milder claim of the model runs and the official high
    const p = city?.periods?.find((x) => x.name === wd(noonOf(d.date)) && x.high != null), up = p ? Math.min(d.hi, p.high) : d.hi, dn = p ? Math.max(d.hi, p.high) : d.hi;
    const warm = r.hi.filter(([v]) => v >= up).length, cold = r.lo.filter(([v]) => v <= dn).length;
    if (warm <= 4 && (!best || warm < best.k)) best = { k: warm, d, r, n: r.n, v: up, warm: true };
    if (cold <= 4 && (!best || cold < best.k)) best = { k: cold, d, r, n: r.n, v: dn, warm: false };
  }
  if (!best) return null;
  const { d, r, k, warm } = best, top = warm ? r.hi : r.lo, ord = ['', 'second ', 'third ', 'fourth ', 'fifth '][k], since = top.slice(0, k).map((x) => x[1]).sort((a, b) => b - a)[0], t = noonOf(d.date);
  return { id: 'record', room: 'today', score: 90 - k * 6, title: `${wd(t)} could be the ${ord}${warm ? 'warmest' : 'coldest'} ${f({ month: 'long', day: 'numeric' }).format(t)} on record, at ${deg(best.v)}`,
    detail: `The ${warm ? 'warmest' : 'coldest'} were ${top.slice(0, 3).map(([v, y, e]) => `${deg1(v)} in ${y}${e ? ' (estimated from nearby stations)' : ''}`).join(', ')}. The Midland area has ${best.n} years of readings for the date since 1883.${since ? ` The last one ${warm ? 'warmer' : 'colder'} was ${since}.` : ''} The model runs range from ${deg(d.hi10)} to ${deg(d.hi90)}.`, source: 'Midland Almanac record; Environment Canada 21-run model', data: { date: d.date, hi: d.hi, top: top.slice(0, 5), n: best.n } };
}

export function daylight(now) {
  const key = ymd(now), n = noonOf(key), a = riseSet(n), len = a.set - a.rise, b = riseSet(n + 24 * HOUR), chg = (b.set - b.rise - len) / 1000;
  let early = null; const y = +key.slice(0, 4); for (let d = 1; d <= 31; d++) { const t = Date.UTC(y, 11, d, 17), s = riseSet(t).set - t; if (early == null || s < early.s) early = { s, t }; }
  const gain = Math.round((a.set - n - early.s) / 60000), dec = key.slice(5) >= '12-15';
  const L = `${Math.floor(len / HOUR)} h ${Math.round((len % HOUR) / 60000)} min`;
  return { id: 'light', room: 'today', score: key.slice(5) >= '12-20' && key.slice(5) <= '12-23' ? 78 : 35, title: dec && gain > 0 ? `Sunset is already ${gain} minutes later than on December ${f({ day: 'numeric' }).format(early.t)}` : `${L} of daylight, ${Math.abs(Math.round(chg / 60))} min ${chg > 0 ? 'longer' : 'shorter'} tomorrow`,
    detail: `The sun rises at ${hm(a.rise)} and sets at ${hm(a.set)}: ${L} of daylight. Tomorrow is ${Math.abs(Math.round(chg))} seconds ${chg > 0 ? 'longer' : 'shorter'}.`, source: 'NOAA solar equations', data: { ...a, chg } };
}

export function lakeEffect(upper, lake, h, now) {
  if (!upper || !lake) return null; const c = upper.reduce((a, x) => (x[1] < a[1] ? x : a)), d = lake.huron - c[1], sq = h?.reduce((a, x) => ((x.squall ?? 0) > a ? x.squall : a), 0) ?? 0;
  const on = d >= 13; return { id: 'squalls', room: 'snow', score: sq >= 20 ? 70 + sq / 4 : on ? 45 : 18, title: sq >= 20 ? `Snow squall chance reaches ${Math.round(sq)}% in Midland` : on ? `The lake is ${deg1(d)} warmer than the air above it, enough to make snow` : `No lake-effect snow before ${wd(upper.at(-1)[0])}`,
    detail: `Lake Huron averages ${deg1(lake.huron)} and the coldest air 1.5 km up is ${deg1(c[1])}, ${when(c[0], now)}. Squalls need a gap of about 13°.`, source: 'NOAA GLERL lake temperature; Environment Canada RDPS', data: { gap: round(d), squall: sq } };
}

export function bias(b) {
  if (!b || b.n < 12) return null; const m = b.mean; // forecast minus actual
  return { id: 'bias', room: 'today', score: 28 + Math.abs(m) * 14, title: `The day-before forecast high missed by ${deg1(b.mae)} on average this past month`,
    detail: `Over ${b.n} days Environment Canada's high ran ${Math.abs(m) < 0.3 ? 'neither warm nor cold' : `${deg1(Math.abs(m))} too ${m > 0 ? 'warm' : 'cold'}`} on average. The worst day was ${f({ month: 'long', day: 'numeric' }).format(noonOf(b.worst.date))}: ${deg(b.worst.fc)} forecast, ${deg1(b.worst.act)} measured.`, source: 'Your own saved forecasts, checked against Lake Simcoe Regional Airport', data: b };
}
