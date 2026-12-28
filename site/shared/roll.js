// Two small repairs to weather that was gathered a while ago. Plain data in, plain data out; tested in Node.
import { noon, h24, ymd, HR, DAY } from '../desk/kit.js';
// Past a day, or with under six hours left in it, the copy is spent: site/shared/stale.js then takes the page's place, because old advice is worse than none.
// The web version is filled by a PC that is sometimes asleep. This moves an older copy up to the present: hours and parts of the forecast that are
// over drop out, and the number for now comes from the forecast for this hour. asOf says when it was really gathered.
export function roll(S, now = Date.now()) {
  if (!S?.hours?.length || now - S.now < 5 * 60e3) return S; const H = S.hours.filter((h) => h.t > now - HR); if (H.length < 6 || now - (S.asOf ?? S.now) > 24 * HR) return { ...S, asOf: S.asOf ?? S.now, spent: true };
  const P = S.city?.periods || [], t0 = P[0]?.low != null && h24(S.now) < 12 ? S.now - 12 * HR : S.now; let d = 0; const left = P.filter((p) => { const night = p.low != null, end = noon(t0 + d * DAY) + (night ? 18 : 6) * HR; if (night) d++; return end > now; });
  const seen = now - S.now < 75 * 60e3, h = H[0], part = (A) => (A || []).filter((q) => (q.t ?? q[0]) > now - HR), m = S.midland || {};
  return { ...S, now, asOf: S.asOf ?? S.now, hours: H, city: S.city && { ...S.city, periods: left }, drive: (S.drive || []).map((q) => ({ ...q, rows: part(q.rows) })).filter((q) => q.rows.length), kp: (S.kp || []).filter((q) => q[0] > now - 3 * HR), later: S.later?.filter((q) => q.t > now - 3 * HR),
    midland: seen && m.temp != null ? { ...m, wind: h.wind, gust: h.gust, dir: h.dir, sky: h.sky, depth: h.depth } : { ...m, temp: h.temp, feels: h.feels, wind: h.wind, gust: h.gust, dir: h.dir, sky: h.sky, rain: h.rain, snow: h.snow, depth: h.depth, how: 'the forecast for this hour' } };
}
// When the oldest of the feeds that change by the hour was read, if that is long enough ago to say so; otherwise null.
export const late = (S, now = Date.now()) => { const A = (S?.sources || []).filter((q) => ['stations', 'city'].includes(q.key)).map((q) => q.at || 0); const t = A.length ? Math.min(...A) : now; return now - t > 75 * 60e3 ? t : null; };
// The app answers at once with its last good copy while the feeds load, so a page opened right after a restart should ask again soon. Milliseconds, or 0 when all is in.
export const again = (S, tries) => { const L = (S?.sources || []).filter((q) => q.loading); return !L.length || tries > 9 ? 0 : L.some((q) => q.key !== 'grid') ? 6e3 : 45e3; };
// A forecast saved in the small hours names today by its weekday, and the saver files that under the same weekday a week later. This puts it back.
export function rightDay(c) { const t = Date.parse(c.capturedAt), d = ymd(t), far = ymd(noon(t) + 7 * DAY), F = c.forecasts; if (h24(t) >= 6 || !F?.[far] || F[d]?.high != null) return c; const { [far]: x, ...rest } = F; return { ...c, forecasts: { ...rest, [d]: { ...F[d], ...x } } }; }
