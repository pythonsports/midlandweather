// One line of hours for the page. The official forecast is the base. For the next few hours it is pulled toward the live
// stations near town, and after its 24 hours end the 2.5 km model carries on from where it stopped. No network, no page: tested in Node.
export const HR = 3600e3;
const GAP = 20 * 60e3, lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const chill = (t, w) => (t <= 10 && w >= 5 ? 13.12 + 0.6215 * t - 11.37 * w ** 0.16 + 0.3965 * t * w ** 0.16 : t);
// Where the official hourly table stops, the model carries on, moved so that each day still reaches the official high and each night the official low.
// The gap is measured where the model itself peaks or bottoms out, and runs straight from one of those hours to the next. Null when there is nothing to measure.
export function settle(S, L = S.later) {
  const H = S.hours || [], P = S.city?.periods || [], end = H.at(-1)?.t ?? 0, M = [...H, ...(L || []).filter((o) => o.t > end && o.temp != null)].map((o) => [o.t, o.temp]), off = (S.city?.hourly || []).filter((o) => o.temp != null).at(-1), from = off?.t ?? -Infinity, A = [], t0 = first(S), at = off && M.find((m) => Math.abs(m[0] - off.t) < GAP); if (at) A.push([at[0], off.temp - at[1]]);
  let d = 0; for (const p of P) { const night = p.low != null, v = p.high ?? p.low, key = dayOf(t0 + d * 24 * HR); if (night) d++; if (v == null) continue; const W = M.filter(([t]) => { const h = hourOf(t); return t > from && (night ? dayOf(t - 12 * HR) === key && (h >= 18 || h <= 8) : dayOf(t) === key && h >= 9 && h <= 17); }); if (!W.length) continue; const a = hourOf(W[0][0]), z = hourOf(W.at(-1)[0]); if (night ? (a < 18 && a > 2) || z > 8 || z < 5 : a > 12 || z < 14) continue; const b = W.reduce((x, y) => ((night ? y[1] < x[1] : y[1] > x[1]) ? y : x)); A.push([b[0], v - b[1]]); }
  if (A.length < 2) return null; return (t) => { if (t <= A[0][0]) return A[0][1]; for (let i = 1; i < A.length; i++) if (t <= A[i][0]) return lerp(A[i - 1][1], A[i][1], (t - A[i - 1][0]) / (A[i][0] - A[i - 1][0])); return A.at(-1)[1]; };
}
// Sometimes the official words promise an amount of snow and the hours beside them stay dry. The words win: every hour of that day or night becomes likely snow, marked told, with its exact hours unknown
const AMT = /(local )?(?:snowfall )?amounts? (?:near |up to |of )?(\d+)(?: to (\d+))? cm/i;
// Freezing rain or drizzle the official words name, with the hours they give it: "this morning", "beginning near noon", "changing to rain this evening".
// The hourly table and the 2.5 km model can both miss it, and it is the worst thing a road can have, so every page that speaks of roads asks here (roadAlert in standing.js).
const SPELL = { morning: [6, 12], noon: [11, 13], afternoon: [12, 18], evening: [18, 24], midnight: [23, 25], overnight: [24, 30] };
export function iced(S) {
  const P = S.city?.periods || [], t0 = S.now - (S.now % HR), out = []; for (const p of P) for (const s of (p.text || '').split(/(?<=\.)\s+/)) {
    const m = s.match(/((?:risk|chance) of (?:an? )?)?\bfreezing (rain|drizzle)\b/i); if (!m) continue; const pre = s.slice(0, m.index), q = s.slice(m.index).match(/\b(morning|noon|afternoon|evening|midnight|overnight)\b/i), mid = q ? s.slice(m.index, m.index + q.index) : '', from = /(changing|turning|becoming|then)\b[^,]*$/i.test(pre) || /beginning|developing|starting/i.test(mid), to = /ending|changing|until|tapering|before/i.test(mid), A = [], W = q && SPELL[q[1].toLowerCase()];
    for (let t = t0; t < t0 + 168 * HR; t += HR) { if (periodAt(S, t) !== p) { if (A.length) break; continue; } const night = p.low != null, h0 = hourOf(t), h = night && h0 < 12 ? h0 + 24 : h0, w = W && (night && W[0] < 12 ? [W[0] + 18, W[1] + 18] : W); if (!w || (from ? h >= w[0] : to ? h < w[1] : h >= w[0] && h < w[1])) A.push(t); }
    if (A.length) { const risk = /risk|chance/i.test(m[1] || '') || /\brisk\b|percent chance/i.test(pre); out.push({ kind: `freezing ${m[2].toLowerCase()}`, name: risk ? `risk of freezing ${m[2].toLowerCase()}` : `freezing ${m[2].toLowerCase()} forecast`, risk, from: A[0], until: A.at(-1) + HR, text: s, first: s, forecast: true }); }
  } return out;
}
export function believe(S, H) {
  for (const z of iced(S)) for (const h of H) if (h.t >= z.from && h.t < z.until) { h.icy = z.kind; h.icyRisk = z.risk; h.icyTo = z.until; }
  const by = new Map(); for (const h of H) { if (h.t < S.now - HR) continue; const p = periodAt(S, h.t); if (p) (by.get(p) || by.set(p, []).get(p)).push(h); }
  for (const [p, A] of by) { const t = p.text || '', m = t.match(AMT); if (!m || m[1] || !/\b(snow|flurries|squalls)\b/i.test(t) || +(m[3] ?? m[2]) < 1) continue; if (p === S.city?.periods?.[0] && /ending|tapering|easing|early/i.test(t)) continue; const pc = +(t.match(/(\d+) percent chance/)?.[1] ?? 80); if (A.length < 3 || pc < 40 || A.filter((h) => h.snow >= 0.1 || (h.pop >= 60 && h.kind === 'snow')).length >= 3 || A.reduce((s, h) => s + (h.snow || 0), 0) >= +m[2] / 2) continue; /* damp hours are not the snow they mean: three hours of likely snow, or half the amount, is */ for (const h of A) { h.pop = Math.max(h.pop, pc); h.kind = 'snow'; h.sky = Math.max(h.sky ?? 0, 9); h.told = true; } }
  return H;
}
export function hours(S) { return believe(S, hoursOf0(S)); }
function hoursOf0(S) {
  const now = S.now, model = S.hours || [], off = new Map((S.city?.hourly || []).map((h) => [h.t, h])); if (!model.length) return [];
  const p0 = S.city?.periods?.[0], today = dayOf(now), top = p0?.name === 'Today' && p0.high != null ? Math.max(p0.high, S.midland?.temp ?? -99) : null, room = limits(S), told = (S.city?.hourly || []).some((h) => h.gust); const fit = settle(S), tEnd = (S.city?.hourly || []).filter((h) => h.temp != null).at(-1)?.t ?? Infinity; let last = 0; // how far the official temperature sat from the model at the end of its 24 hours
  return model.map((m) => {
    const o = off.get(m.t), lead = Math.max(0, (m.t - now) / HR), out = { t: m.t, model: m.temp, official: o?.temp ?? null, sky: skyAt(S, m.t, o?.text, m.sky ?? 5), depth: m.depth, rain: m.rain, snow: m.snow, dir: m.dir, squall: m.squall, blow: m.blow, ice: m.ice, past: m.t < now };
    if (o?.temp != null) { last = o.temp - m.temp; out.temp = lerp(m.temp, o.temp, clamp(lead / 6)); } else { out.temp = lead < 2 ? m.temp : fit && m.t > tEnd ? m.temp + fit(m.t) : m.temp + last * Math.exp(-Math.max(0, lead - 24) / 9); const q = lead > 20 && room(m.t); if (q) out.temp = clamp(out.temp, q[0], q[1]); }
    if (lead > 0 && top != null && dayOf(m.t) === today) out.temp = Math.min(out.temp, top); /* no hour still to come is warmer than the high on the same page */ out.pop = o?.pop ?? Math.round((m.pop ?? 0) / 10) * 10; if (out.pop >= 70) out.sky = Math.max(out.sky, 8); out.wind = o?.wind ?? m.wind; { const said = o && told ? null : gustSaid(S, m.t), g = o?.gust ?? (m.gust > m.wind + 2 ? m.gust : null) ?? said; out.gustKnown = g != null && g > out.wind; out.gust = Math.max(g ?? 0, out.wind); } out.feels = chill(out.temp, out.wind); out.text = o?.text ?? null; out.kind = kindAt(S, m.t, m.snow > m.rain || out.temp <= -0.5 ? 'snow' : 'rain'); return out;
  });
}
// the official forecast puts gusts in its sentence for the day, not in its hourly table
// and says there when they start and stop: "gusting to 40 becoming light near midnight". A change with no time given leaves the stronger of the two.
const START = { morning: [6, 9, 11], noon: [12, 12, 12], afternoon: [12, 14, 16], evening: [18, 19, 22], midnight: [24, 24, 24], overnight: [25, 25, 25] };
export function gustSaid(S, t) {
  const w = periodAt(S, t)?.text?.match(/\bwind\b[^.]*/i)?.[0]; if (!w) return null; const h0 = hourOf(t), h = periodAt(S, t).low != null && h0 < 12 ? h0 + 24 : h0; let v = 0;
  w.split(/\s+(?=(?:becoming|increasing|diminishing|veering|backing)\b)/i).forEach((s, i) => { const g = +(s.match(/gusting to (\d+)/)?.[1] ?? 0), m = s.match(/(?:\b(early|late)\s+)?(?:this |in the |over |near |by |before |after )?(morning|noon|afternoon|evening|midnight|overnight)\b/i), from = m && START[m[2].toLowerCase()][/early/i.test(m[1]) ? 0 : /late/i.test(m[1]) ? 2 : 1]; if (!i) v = g; else if (from == null) v = Math.max(v, g); else if (h >= from) v = g; }); return v || null;
}
// Past the official hours, the page stays inside the official highs and lows around that day.
// Making a formatter is slow and every hour asks for one, thousands of times a page, so there is one of each and it remembers its answers.
const kept = (o) => { const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', ...o }), M = new Map(); return (t) => { let v = M.get(t); if (v === undefined) { if (M.size > 5000) M.clear(); M.set(t, v = f.format(t)); } return v; }; }, dayOf = kept({ year: 'numeric', month: '2-digit', day: '2-digit' });
// After midnight the list still opens with the night that began the evening before, so its days are counted from that evening.
const hourText = kept({ hour: 'numeric', hourCycle: 'h23' }), hourOf = (t) => +hourText(t), first = (S) => (S.city?.periods?.[0]?.low != null && hourOf(S.now) < 12 ? S.now - 12 * HR : S.now);
export function limits(S) { const P = S.city?.periods || [], by = {}, t0 = first(S); let d = 0; P.forEach((p, i) => { const night = p.low != null, k = dayOf(t0 + d * 24 * HR), v = p.high ?? p.low; if (v == null) return; (by[k] ??= []).push(v); if (night) { d++; (by[dayOf(t0 + d * 24 * HR)] ??= []).push(v); } void i; }); return (t) => { const a = by[dayOf(t)]; return a?.length > 1 ? [Math.min(...a), Math.max(...a)] : null; }; }
// The next change worth a sentence: showers possible until, rain from, or dry through.
// 2 AM on Monday is Sunday night to everyone but a clock
export const nightly = (t, day) => { const h = hourOf(t), d = day(t); if (h >= 6 && h < 18) return d; if (h < 6) return `early ${d}`; return d === 'today' ? 'tonight' : `${d} night`; };
export function outlook(H, hr0, day0, fall = null) {
  const hr = (t) => (hourOf(t) === 0 && /AM/.test(hr0(t)) ? 'midnight' : hr0(t)), day = (t) => nightly(t, day0);
  const h = H.filter((x) => !x.past || x === H[0]), wet = (x) => x.pop >= 70, may = (x) => x.pop >= 30 && x.pop < 70, W = (x) => (x.kind === 'snow' ? (/flurr/i.test(x.text || '') ? 'Flurries' : 'Snow') : 'Rain'), first = h.findIndex(wet), out = [];
  const m0 = h.findIndex(may); if (m0 >= 0 && (first < 0 || m0 < first)) { let e = m0; while (e + 1 < h.length && may(h[e + 1])) e++; const n = h[m0].kind === 'snow' ? 'Flurries' : 'Showers'; const dy = day(h[m0].t); out.push(`${n} possible ${m0 <= 1 ? '' : `${dy === 'today' ? '' : `${dy} `}from ${hr(h[m0].t)} `}${first === e + 1 ? '' : `until ${hr(h[e].t + HR)}${h[e].t - h[m0].t > 11 * HR && day(h[e].t) !== dy ? ` ${day(h[e].t)}` : ''}`}`.trim()); }
  if (first >= 0) { const st = h.findIndex((x) => x.rain >= 0.15 || x.snow >= 0.15), turn = h[first].kind !== 'snow' && h.slice(first, first + 12).some((x) => wet(x) && x.kind === 'snow' && x.snow >= 0.15), W0 = (x) => (turn ? 'Rain, then snow,' : W(x)); out.push(first <= 0 ? `${W(h[0])} now` : `${W0(h[first])} likely from ${hr(h[first].t)} ${day(h[first].t)}${st > first && st - first < 9 ? `, steady from ${hr(h[st].t)}` : ''}`); } if (!out.length && fall) out.push(fall); else if (!out.length) out.push(`Dry through ${hr(h.at(-1).t)} ${day0(h.at(-1).t)}`); return out;
}
// Runs of hours that suit a purpose, so the page can say when rather than what.
export function spans(H, ok, min = 1) { const out = []; let a = -1; for (let i = 0; i <= H.length; i++) { const v = i < H.length && ok(H[i], i); if (v && a < 0) a = i; if (!v && a >= 0) { if (i - a >= min) out.push([a, i - 1]); a = -1; } } return out; }
// What the official forecast says for a day or a night: the chance of rain or snow, and how much cloud. Environment Canada leaves out
// a chance under 30 percent, so silence is kept as null and never turned into zero.
// when the official words name only snow, or only rain, the hours follow them
export function kindAt(S, t, was) { const s = (periodAt(S, t)?.text || '').toLowerCase(), snow = /\b(snow|flurries|squalls)\b/.test(s), rain = /\b(rain|showers|drizzle)\b/.test(s); return snow && !rain ? 'snow' : rain && !snow ? 'rain' : was; }
// and when they plainly say sunny or cloudy, so do the hours. A day that changes ("clearing", "becoming cloudy") keeps the model's own hours
export function skyAt(S, t, own, was) { const s = (own || periodAt(S, t)?.text || '').toLowerCase(); if (!s || /becoming|clearing|increasing|then|changing/.test(s.split('. ').slice(0, 2).join('. '))) return was; if (/mostly cloudy/.test(s)) return clamp(was, 6, 10); if (/^(mainly )?(sunny|clear)|^a few clouds/.test(s)) return Math.min(was, 3); if (/^(a )?mix of sun|^partly cloudy|^cloudy periods/.test(s)) return clamp(was, 3, 7); return /^(cloudy|overcast)/.test(s) ? Math.max(was, 9) : was; }
export function periodAt(S, t) { const P = S.city?.periods || [], h = hourOf(t), day = h >= 6 && h < 18, k = dayOf(h < 6 ? t - 6 * HR : t), t0 = first(S); let d = 0; for (const p of P) { const night = p.low != null; if (dayOf(t0 + d * 24 * HR) === k && night === !day) return p; if (night) d++; } return null; }
export function said(p) { const s = (p?.text || '').toLowerCase().replace(/\brisk of [^.]*(\.|$)/g, ''), /* a risk has no number, and is not a sure thing */ pc = s.match(/(\d+) percent chance/), wet = /\b(rain|showers|snow|flurries|drizzle|squalls)\b/.test(s); return { pop: pc ? +pc[1] : wet ? 100 : null, sky: /mainly sunny|a few clouds/.test(s) ? 3 : /mix of sun|partly cloudy|cloudy periods/.test(s) ? 5 : /^(sunny|clear)/.test(s) ? 1 : 9 }; }
// The 10 km model on its own runs a degree or two off the official highs. Its hours, brought into line with everything else on the page.
export function tamed(S, H, L) { const F = new Map(far(S, H, L).map((q) => [q.t, q])); return L.map((o) => { const q = F.get(o.t); return q && o.temp != null ? { ...o, temp: q.temp, feels: q.feels, sky: o.sky == null ? q.sky : skyAt(S, o.t, null, o.sky) } : o; }); }
// The longer view: one column for every three hours. The hours above while they last, then the 10 km model, joined without a jump
// and kept within a degree of the official highs and lows.
export function far(S, H, L) {
  if (!H.length || !L?.length) return []; const t0 = L[0].t > H[0].t ? L[0].t - 3 * HR : L[0].t, end = H.at(-1).t, room = limits(S), fit = settle(S, L), T = [t0, ...L.map((o) => o.t).filter((t) => t > t0)], join = L.filter((o) => o.t <= end && o.temp != null).at(-1), at = join && H.find((h) => h.t === join.t), off = at ? at.temp - join.temp : 0; let depth = H.at(-1).depth ?? 0;
  return T.map((t) => {
    const G = H.filter((h) => h.t >= t && h.t < t + 3 * HR), o = L.find((q) => q.t === t), next = L.find((q) => q.t === t + 3 * HR), sum = (k) => G.reduce((a, h) => a + (h[k] || 0), 0);
    if (G.length && t + 2 * HR <= end) { const g = G[0], gust = Math.max(...G.map((h) => h.gust)); return { ...g, t, pop: Math.max(...G.map((h) => h.pop)), rain: sum('rain'), snow: sum('snow'), gust, gustKnown: G.some((h) => h.gustKnown), kind: sum('snow') > sum('rain') ? 'snow' : g.kind, step: 3, from: 'near' }; }
    if (!o || o.temp == null) return null; const p = periodAt(S, t), w = said(p), q = room(t), fell = next?.wet != null && o.wet != null ? Math.max(0, next.wet - o.wet) : null; let temp = fit ? o.temp + fit(t) : o.temp + off * Math.exp(-Math.max(0, (t - (join?.t ?? t)) / HR) / 9); if (q) temp = clamp(temp, q[0], q[1]); const cold = temp <= 0.5; if (cold) depth += fell || 0; else depth = Math.max(0, depth - 0.4 * temp);
    return { t, temp, model: o.temp, wind: o.wind, gust: o.gust ?? o.wind, gustKnown: o.gust > o.wind + 2, dir: o.dir ?? null, feels: chill(temp, o.wind), pop: w.pop, sky: w.sky, rain: cold ? 0 : fell ?? 0, snow: cold ? fell ?? 0 : 0, known: fell != null, depth, kind: kindAt(S, t, temp <= 0.5 ? 'snow' : 'rain'), step: 3, from: 'far', period: p?.name };
  }).filter(Boolean);
}
