// The questions people actually ask, each answered from the live feeds in a few words, with the page that says more.
import fs from 'node:fs';
import path from 'node:path';
import { HERE, HOUR } from './net.mjs';
import { hr, wd, ymd, localHour } from './insights.mjs';
import { sunAt } from './sun.mjs';
const deg = (v) => `${Math.round(v) || 0}°`.replace('-', '−'), deg1 = (v) => `${(Math.round(v * 10) / 10 || 0).toFixed(1)}°`.replace('-', '−');
let cal; try { cal = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'weather-drawn', 'today', 'data', 'school_calendar.json'), 'utf8')); } catch { cal = null; }

export function schoolDay(key) { // null when no calendar on file covers the date
  const y = Object.values(cal?.years || {}).find((q) => key >= q.first_day && key <= q.last_day); if (!y) return null;
  const d = new Date(key + 'T17:00Z').getUTCDay(); if (d === 0 || d === 6 || y.pa_days_elementary.includes(key)) return false;
  return !y.holidays.some(([a, z]) => key >= a && key <= z);
}
export function schoolOff(key) { const y = Object.values(cal?.years || {}).find((q) => key >= q.first_day && key <= q.last_day); return y?.holidays.find(([a, z]) => key >= a && key <= z)?.[2] || null; }
export function answers(s) {
  const now = s.now, h = s.hours, out = [], add = (q, a, more, url, page) => out.push({ q, a, more, url, page }), F = (id) => s.findings.find((x) => x.id === id); if (!h.length) return out;
  const at7 = h.find((x) => localHour(x.t) === 7), coat = s.needs.find((n) => n.k === 'coat');
  if (coat) add('What should I wear?', coat.answer, coat.why, '/live/#now', 'Midland Live');
  const c = F('christmas'); if (c) add('Will it be a white Christmas?', /green/.test(c.title) ? 'Not by morning' : 'It could be', c.detail.split('. ').slice(0, 2).join('. ').replace(/\.*$/, '.'), '/live/#snow', 'Snow and rain');
  const b = s.drive?.find((d) => d.key === 'barrie'); if (b) { const i = b.rows.findIndex((r) => r.worst >= 1), bad = b.rows.findIndex((r) => r.bad), t = (r) => `${ymd(r.t) === ymd(now) ? 'Today' : wd(r.t)} at ${hr(r.t)}`; add('When should I leave for Barrie?', bad < 0 ? (i < 0 ? 'Any time' : i === 0 ? 'Wet now' : `Dry until ${t(b.rows[i]).replace('Today at ', '')}`) : bad === 0 ? 'Wait if you can' : `Before ${t(b.rows[bad])}`, bad < 0 ? 'No snow or ice on the way in the next day and a half.' : 'Part of the road may be slippery or snowy after that.', '/live/#roads', 'Roads'); }
  if (at7) { const key = ymd(at7.t), sch = schoolDay(key), night = h.filter((x) => x.t <= at7.t + 2 * HOUR), sn = night.reduce((a, x) => a + x.snow, 0), risk = sn >= 8 || night.some((x) => x.ice >= 30) ? 'Doubtful' : sn >= 3 ? 'Maybe late' : 'Yes, likely'; add('Will the school buses run?', sch === false ? 'No school' : risk, sch === false ? `${schoolOff(key) || 'No classes'}, so no buses ${key === ymd(now) ? 'today' : wd(at7.t)}.` : `${sn < 0.5 ? 'No' : `About ${Math.round(sn)} cm of`} new snow before the ${wd(at7.t)} run. The bus consortium makes the call.`, 'http://127.0.0.1:3005/bus', 'Bus watch'); }
  { let run = 0, best = 0; for (const x of h) { run = x.temp <= -5 && x.rain < 0.1 ? run + 1 : 0; best = Math.max(best, run); } const rain = h.find((x) => x.rain >= 0.2), cold = s.odds?.days.find((d) => d.hi <= -4); add('Can I flood the rink?', best >= 6 ? 'Yes' : 'Not yet', best >= 6 ? `${best} hours in a row at −5° or colder are coming.` : `${rain ? `Rain is due ${wd(rain.t)}` : 'It does not stay below −5° for six hours'}. ${cold ? `${wd(Date.parse(cold.date + 'T17:00Z'))} is the first day the middle model run stays below −4°.` : 'No day in the next two weeks has the middle model run staying below −4°.'}`, 'http://127.0.0.1:3005/rink', 'Rink watch'); }
  if (h[0].depth != null) { const g = h.find((x) => x.depth < 1); add('How much snow is on the ground?', `${h[0].depth.toFixed(0)} cm`, g && h[0].depth >= 1 ? `The model has it gone by ${wd(g.t)} at ${hr(g.t)}.` : `The model has ${h.at(-1).depth.toFixed(0)} cm by ${wd(h.at(-1).t)}.`, '/live/#snow', 'Snow and rain'); }
  const hb = F('harbour'); if (hb) add('What is the harbour doing?', hb.data.share < 0.2 ? `${hb.data.v < 0 ? 'Fell' : 'Rose'} ${hb.data.cm} cm` : 'Steady', hb.detail, '/live/#harbour', 'Harbour');
  const p = s.city?.periods?.find((x) => x.high != null), nh = s.city?.normals?.high; if (p && nh != null) { const d = p.high - nh; add('Is this normal?', Math.abs(d) < 2 ? 'About normal' : `${Math.abs(d)}° ${d > 0 ? 'above' : 'below'} normal`, `${p.name}'s high is ${deg(p.high)}. The usual high for the date is ${deg(nh)}.`, '/weather-drawn/today/worlds/years/', '143 Years'); }
  if (s.kp) { const n = s.kp.filter(([t]) => t < now + 30 * HOUR && sunAt(t).alt < -8), k = Math.max(0, ...n.map((x) => x[1])), dark = h.filter((x) => x.t < now + 24 * HOUR && sunAt(x.t).alt < -10), clear = dark.filter((x) => x.sky <= 4).length; add('Will I see northern lights?', k >= 6 && clear > 1 ? 'A good chance' : k >= 5 && clear > 1 ? 'Possible' : 'Unlikely', `The index peaks at ${k.toFixed(0)}; Midland usually needs 5 or more. ${clear ? `${clear} of the next ${dark.length} dark hours look clear.` : 'Cloud covers every dark hour ahead.'}`, '/weather-drawn/today/worlds/sky/', 'The Sky'); }
  if (s.bias) add('Can I trust the forecast?', `Within ${deg1(s.bias.mae)}`, `That is the average miss of the day-before high over ${s.bias.n} days. It ran ${deg1(Math.abs(s.bias.mean))} too ${s.bias.mean < 0 ? 'cold' : 'warm'}.`, '/live/#sure', 'How sure');
  { const T = s.stations.filter((x) => x.km <= 75).sort((a, z) => z.temp - a.temp); if (T.length > 4) add('Where is it warmest right now?', `${T[0].name}, ${deg1(T[0].temp)}`, `The coldest is ${T.at(-1).name} at ${deg1(T.at(-1).temp)}, out of ${T.length} live stations.`, '/live/#know', 'Worth knowing'); }
  if (s.onThisDay) { const a = s.onThisDay.all.filter((x) => !x[2]), hi = a.reduce((q, x) => (x[1] > q[1] ? x : q)); add('What was this day like before?', `${deg1(hi[1])} in ${hi[0]}`, `The warmest of ${a.length} measured on this date since 1883.`, `/almanac/site/index.html#${s.onThisDay.date}`, 'The Midland Almanac'); }
  return out;
}
