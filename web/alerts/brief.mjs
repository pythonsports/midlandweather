// What the phone alerts need to know, cut down to a few KB: the hours around tonight, and how slippery each drive could be. gather.mjs writes it as alerts.json with
// every round, so the sender (worker.js) never has to open the whole forecast. Nothing about the people who signed up is here.
import { hours } from '../../site/desk/hours.js'; import { TO, trip } from '../../site/desk/my-drive.js'; import { chanceAt, whySlip } from '../../site/desk/facts.js';
const HR = 3600e3, r1 = (v) => Math.round((v ?? 0) * 10) / 10, ROUTE = { town: 'barrie', elmvale: 'collingwood', wasaga: 'collingwood', victoria: 'orillia', waubaushene: 'orillia', coldwater: 'orillia' };
// The forecast only looks ahead, so what fell since the evening is kept from round to round: each hour stays as the last run saw it before it passed.
export function remember(kept, S) { const o = {}; for (const [t, v] of Object.entries(kept || {})) if (+t > S.now - 30 * HR && +t < S.now + 48 * HR) o[t] = v; for (const h of hours(S)) o[h.t] = [r1(h.snow), Math.round(h.pop ?? 0)]; return o; }
export function brief(S, fell = {}) {
  const D = { S, H: hours(S) }, now = S.now, end = now + 36 * HR, H = D.H.filter((h) => h.t < end); if (!H.length) return null;
  const past = Object.entries(fell).map(([t, v]) => [+t, v]).filter(([t]) => t < H[0].t && t >= H[0].t - 18 * HR).sort((a, b) => a[0] - b[0]).map(([t, v]) => [t, ...v]);
  const to = {}; for (const k of Object.keys(TO)) { const A = []; for (const h of H) { const q = trip(D, k, h.t); if (!q || q.p < 20) continue; const d = S.drive.find((x) => x.key === (ROUTE[k] ?? k)), row = d?.rows.find((x) => x.t >= h.t && x.worst >= 2 && chanceAt(D, x) >= 20) ?? d?.rows.find((x) => x.t === h.t); A.push([h.t, q.p, q.where, (row && whySlip([row])) || '']); } to[k] = { n: TO[k], bad: A }; }
  return { at: now, run: Date.parse(S.grid?.run) || 0, past, h: H.map((h) => [h.t, r1(h.snow), Math.round(h.pop ?? 0), Math.round(h.temp), Math.round(h.feels), r1(h.rain)]), roads: !!S.drive?.length, to };
}
