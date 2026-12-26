// One line of hours for the page. The official forecast is the base. For the next few hours it is pulled toward the live
// stations near town, and after its 24 hours end the 2.5 km model carries on from where it stopped. No network, no page: tested in Node.
export const HR = 3600e3;
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const chill = (t, w) => (t <= 10 && w >= 5 ? 13.12 + 0.6215 * t - 11.37 * w ** 0.16 + 0.3965 * t * w ** 0.16 : t);
export function hours(S) {
  const now = S.now, model = S.hours || [], off = new Map((S.city?.hourly || []).map((h) => [h.t, h])); if (!model.length) return [];
  const room = limits(S), told = (S.city?.hourly || []).some((h) => h.gust); let last = 0; // how far the official temperature sat from the model at the end of its 24 hours
  return model.map((m) => {
    const o = off.get(m.t), lead = Math.max(0, (m.t - now) / HR), out = { t: m.t, model: m.temp, official: o?.temp ?? null, sky: m.sky ?? 5, depth: m.depth, rain: m.rain, snow: m.snow, dir: m.dir, squall: m.squall, blow: m.blow, ice: m.ice, past: m.t < now };
    if (o?.temp != null) { last = o.temp - m.temp; out.temp = lerp(m.temp, o.temp, clamp(lead / 6)); } else { out.temp = lead < 2 ? m.temp : m.temp + last * Math.exp(-Math.max(0, lead - 24) / 9); const q = lead > 20 && room(m.t); if (q) out.temp = clamp(out.temp, q[0], q[1]); }
    out.pop = o?.pop ?? Math.round((m.pop ?? 0) / 10) * 10; if (out.pop >= 70) out.sky = Math.max(out.sky, 8); out.wind = o?.wind ?? m.wind; { const said = o && told ? null : gustSaid(S, m.t), g = o?.gust ?? (m.gust > m.wind + 2 ? m.gust : null) ?? said; out.gustKnown = g != null && g > out.wind; out.gust = Math.max(g ?? 0, out.wind); } out.feels = chill(out.temp, out.wind); out.text = o?.text ?? null; out.kind = m.snow > m.rain || out.temp <= -0.5 ? 'snow' : 'rain'; return out;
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
const dayOf = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
// After midnight the list still opens with the night that began the evening before, so its days are counted from that evening.
const hourOf = (t) => +new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(t), first = (S) => (S.city?.periods?.[0]?.low != null && hourOf(S.now) < 12 ? S.now - 12 * HR : S.now);
export function limits(S) { const P = S.city?.periods || [], by = {}, t0 = first(S); let d = 0; P.forEach((p, i) => { const night = p.low != null, k = dayOf(t0 + d * 24 * HR), v = p.high ?? p.low; if (v == null) return; (by[k] ??= []).push(v); if (night) { d++; (by[dayOf(t0 + d * 24 * HR)] ??= []).push(v); } void i; }); return (t) => { const a = by[dayOf(t)]; return a?.length > 1 ? [Math.min(...a), Math.max(...a)] : null; }; }
// The next change worth a sentence: showers possible until, rain from, or dry through.
export function outlook(H, hr, day, fall = null) {
  const h = H.filter((x) => !x.past || x === H[0]), wet = (x) => x.pop >= 70, may = (x) => x.pop >= 30 && x.pop < 70, W = (x) => (x.kind === 'snow' ? (/flurr/i.test(x.text || '') ? 'Flurries' : 'Snow') : 'Rain'), first = h.findIndex(wet), out = [];
  const m0 = h.findIndex(may); if (m0 >= 0 && (first < 0 || m0 < first)) { let e = m0; while (e + 1 < h.length && may(h[e + 1])) e++; const n = h[m0].kind === 'snow' ? 'Flurries' : 'Showers'; const dy = day(h[m0].t); out.push(`${n} possible ${m0 <= 1 ? '' : `${dy === 'today' ? '' : `${dy} `}from ${hr(h[m0].t)} `}${first === e + 1 ? '' : `until ${hr(h[e].t + HR)}`}`.trim()); }
  if (first >= 0) { const st = h.findIndex((x) => x.rain >= 0.15 || x.snow >= 0.15), turn = h[first].kind !== 'snow' && h.slice(first, first + 12).some((x) => wet(x) && x.kind === 'snow' && x.snow >= 0.15), W0 = (x) => (turn ? 'Rain, then snow,' : W(x)); out.push(first <= 0 ? `${W(h[0])} now` : `${W0(h[first])} likely from ${hr(h[first].t)} ${day(h[first].t)}${st > first && st - first < 9 ? `, steady from ${hr(h[st].t)}` : ''}`); } if (!out.length && fall) out.push(fall); else if (!out.length) out.push(`Dry through ${hr(h.at(-1).t)} ${day(h.at(-1).t)}`); return out;
}
// Runs of hours that suit a purpose, so the page can say when rather than what.
export function spans(H, ok, min = 1) { const out = []; let a = -1; for (let i = 0; i <= H.length; i++) { const v = i < H.length && ok(H[i], i); if (v && a < 0) a = i; if (!v && a >= 0) { if (i - a >= min) out.push([a, i - 1]); a = -1; } } return out; }
// What the official forecast says for a day or a night: the chance of rain or snow, and how much cloud. Environment Canada leaves out
// a chance under 30 percent, so silence is kept as null and never turned into zero.
export function periodAt(S, t) { const P = S.city?.periods || [], h = +new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(t), day = h >= 6 && h < 18, k = dayOf(h < 6 ? t - 6 * HR : t), t0 = first(S); let d = 0; for (const p of P) { const night = p.low != null; if (dayOf(t0 + d * 24 * HR) === k && night === !day) return p; if (night) d++; } return null; }
export function said(p) { const s = (p?.text || '').toLowerCase(), pc = s.match(/(\d+) percent chance/), wet = /\b(rain|showers|snow|flurries|drizzle|squalls)\b/.test(s); return { pop: pc ? +pc[1] : wet ? 100 : null, sky: /mainly sunny|a few clouds/.test(s) ? 3 : /mix of sun|partly cloudy|cloudy periods/.test(s) ? 5 : /^(sunny|clear)/.test(s) ? 1 : 9 }; }
// The 10 km model on its own runs a degree or two off the official highs. Its hours, brought into line with everything else on the page.
export function tamed(S, H, L) { const F = new Map(far(S, H, L).map((q) => [q.t, q])); return L.map((o) => { const q = F.get(o.t); return q && o.temp != null ? { ...o, temp: q.temp, feels: q.feels } : o; }); }
// The longer view: one column for every three hours. The hours above while they last, then the 10 km model, joined without a jump
// and kept within a degree of the official highs and lows.
export function far(S, H, L) {
  if (!H.length || !L?.length) return []; const t0 = L[0].t > H[0].t ? L[0].t - 3 * HR : L[0].t, end = H.at(-1).t, room = limits(S), T = [t0, ...L.map((o) => o.t).filter((t) => t > t0)], join = L.filter((o) => o.t <= end && o.temp != null).at(-1), at = join && H.find((h) => h.t === join.t), off = at ? at.temp - join.temp : 0; let depth = H.at(-1).depth ?? 0;
  return T.map((t) => {
    const G = H.filter((h) => h.t >= t && h.t < t + 3 * HR), o = L.find((q) => q.t === t), next = L.find((q) => q.t === t + 3 * HR), sum = (k) => G.reduce((a, h) => a + (h[k] || 0), 0);
    if (G.length && t + 2 * HR <= end) { const g = G[0], gust = Math.max(...G.map((h) => h.gust)); return { ...g, t, pop: Math.max(...G.map((h) => h.pop)), rain: sum('rain'), snow: sum('snow'), gust, gustKnown: G.some((h) => h.gustKnown), kind: sum('snow') > sum('rain') ? 'snow' : g.kind, step: 3, from: 'near' }; }
    if (!o || o.temp == null) return null; const p = periodAt(S, t), w = said(p), q = room(t), fell = next?.wet != null && o.wet != null ? Math.max(0, next.wet - o.wet) : null; let temp = o.temp + off * Math.exp(-Math.max(0, (t - (join?.t ?? t)) / HR) / 9); if (q) temp = clamp(temp, q[0], q[1]); const cold = temp <= 0.5; if (cold) depth += fell || 0; else depth = Math.max(0, depth - 0.4 * temp);
    return { t, temp, model: o.temp, wind: o.wind, gust: o.gust ?? o.wind, gustKnown: o.gust > o.wind + 2, dir: o.dir ?? null, feels: chill(temp, o.wind), pop: w.pop, sky: w.sky, rain: cold ? 0 : fell ?? 0, snow: cold ? fell ?? 0 : 0, known: fell != null, depth, kind: temp <= 0.5 ? 'snow' : 'rain', step: 3, from: 'far', period: p?.name };
  }).filter(Boolean);
}
