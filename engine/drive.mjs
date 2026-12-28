// The Drive: what the road would be like at every point for every departure time, from the 2.5 km model.
// 0 dry, 1 wet, 2 may be slippery, 3 snow falling, 4 bad (heavy snow, squall, blowing snow or freezing rain).
import fs from 'node:fs';
import path from 'node:path';
import { HERE, HOUR, round } from './net.mjs';
import { at, hourIndex } from './grid.mjs';
import { km } from './stations.mjs';
export const ROUTES = JSON.parse(fs.readFileSync(path.join(HERE, 'data', 'routes.json'), 'utf8')).routes;
export function level(x) {
  if (x.snow >= 1.5 || x.squall >= 40 || x.blow >= 30 || x.ice >= 40) return 4;
  if (x.snow >= 0.3) return 3;
  if (x.temp <= 0.5 && (x.wet >= 0.2 || x.ice >= 10)) return 2;
  if (x.rain >= 0.1 || x.wet >= 0.3 || x.snow >= 0.05) return 1;
  return 0;
}
// what the trouble is, so a page can say why
export const cause = (x) => (x.ice >= 10 ? 'ice' : x.squall >= 40 ? 'squall' : x.blow >= 30 ? 'blow' : x.snow >= 0.3 ? 'snow' : 'wet');
export function drive(run, stations, now) {
  if (!run) return null; const i0 = Math.max(0, hourIndex(run, now)), left = run.meta.hours - 2 - i0, n = Math.min(36, left);
  // An hour with a value missing anywhere on a road is not known, and not known is never clear. The roads are given up to the first such hour, all four alike, and the pages say nothing past it.
  const G = run.meta.gaps ?? {}, NEED = ['temp', 'precip', 'snowWater', 'squall', 'blow', 'ice'], lost = (k, i) => i >= 0 && (!!G[k]?.includes(i) || !run.data?.[k]); let known = n;
  const D = ROUTES.map((r) => {
    const pts = []; for (let d = 0; d < r.line.length; d += 4) pts.push({ km: d * r.step, lon: r.line[d][0], lat: r.line[d][1] });
    const rows = [], why = [];
    for (let h = 0; h < n; h++) rows.push({ t: Date.parse(run.meta.first) + (i0 + h) * HOUR, l: pts.map((p) => {
      const i = i0 + h + Math.round((p.km / r.km) * r.min / 60), g = (k, j = i) => at(run, k, p, j) ?? 0, pr = g('precip'), sn = g('snowWater'); if (h < known && (NEED.some((k) => lost(k, i) || at(run, k, p, i) == null) || [i - 1, i - 2].some((j) => j >= 0 && (lost('precip', j) || at(run, 'precip', p, j) == null)))) known = h;
      const x = { temp: g('temp'), snow: sn, rain: Math.max(0, pr - sn), wet: pr + g('precip', i - 1) + g('precip', i - 2), squall: g('squall'), blow: g('blow'), ice: g('ice') }, v = level(x); if (v >= 2 && v >= (why[h]?.v ?? 0)) why[h] = { v, k: cause(x), p: Math.max(Math.round(x.ice), why[h]?.p ?? 0), at: Math.round(x.temp * 10) / 10 }; return v;
    }) });
    rows.forEach((x, h) => { if (why[h]) { x.why = why[h].k; x.at = why[h].at; /* the air at the worst of it, which can be colder than town */ if (why[h].k === 'ice') x.p = why[h].p; } x.worst = Math.max(...x.l); x.bad = x.l.filter((v) => v >= 2).length; });
    const sensors = stations.filter((s) => s.road != null).map((s) => { let b = { d: 1e9 }; r.line.forEach((p, j) => { const d = km(s, { lon: p[0], lat: p[1] }); if (d < b.d) b = { d, km: j * r.step }; }); return { name: s.name, km: b.km, off: b.d, road: s.road, air: s.temp, dew: s.dew, freeze: s.roadFreeze, t: s.t, vis: s.vis }; }).filter((s) => s.off < 4).sort((a, b) => a.km - b.km);
    return { key: r.key, name: r.name, km: r.km, min: r.min, roads: r.roads, pts: pts.map((p) => round(p.km, 1)), rows, sensors };
  });
  return known > 0 ? D.map((d) => ({ ...d, rows: d.rows.slice(0, known) })) : [];
}
