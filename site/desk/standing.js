// Every official warning that stands, and what each one rules out. One headline is chosen for the top of the page, but ladders, play and roads look at all of them,
// from both places they are read: Environment Canada's list, asked by the page, and the town forecast, which carries its own. Plain data in; tested in Node.
import { HR, noon } from './kit.js'; import { iced } from './hours.js'; import { named } from './people.js';
const WINTER = /snow|squall|blizzard|freez|\bice\b|\bicy\b|winter/i, WILD = /tornado|waterspout|funnel|thunder|hurricane|tropical|\bwind|blizzard|squall|freez|dust|ice storm|winter storm/i, MILD = /heat|cold|humid|air quality|smoke|fog|frost|coastal|shoreline|tsunami/i, DRY = /heat|cold|humid|air quality|frost|coastal|shoreline|tsunami|surge/i; // what a warning is about when it says nothing against driving. Anything else counts, so a kind nobody has thought of still asks for care
const isW = (a) => /warning/i.test(a.name || ''), isWatch = (a) => /watch/i.test(a.name || ''), dow = (t) => new Date(noon(t)).getUTCDay();
// how bad it is: a warning before a watch, a watch before an advisory or a statement, and within those the one that hurts people soonest
const ORDER = [/tornado|waterspout|funnel/i, /hurricane|tropical/i, /thunder/i, /blizzard/i, /freezing|ice storm|flash freeze/i, /squall/i, /winter storm|snow/i, /\bwind|gust/i, /rain|flood/i, /cold|heat|humid/i, /fog|smoke|air quality|dust/i];
export const rank = (a) => { const q = (s) => { const i = ORDER.findIndex((r) => r.test(s)); return i < 0 ? 0 : ORDER.length - i; }, k = q(a.name || ''); return (isW(a) ? 300 : isWatch(a) ? 200 : /advisory/i.test(a.name || '') ? 100 : 0) + (k || Math.min(ORDER.length - 0.5, q(a.first || '') || (a.snow ? 5 : a.gust ? 4 : a.rain ? 3 : 0))); };
export const ranked = (A) => [...(A || [])].sort((a, b) => rank(b) - rank(a));
const words = (s) => String(s || '').toLowerCase().replace(/in effect|yellow|orange|red\b|[^a-z ]/g, ' ').split(/\s+/).filter(Boolean), same = (a, b) => { const A = words(a), B = words(b); return A.every((w) => B.includes(w)) || B.every((w) => A.includes(w)); };
export function standing(D) {
  const A = [...(D.alerts ?? [])]; if (D.alert && !A.includes(D.alert)) A.unshift(D.alert);
  for (const w of D.S?.city?.warnings || []) { const u = Date.parse(w.expires); if (!w.text || u < D.S.now || A.some((a) => same(a.name, w.text))) continue; const n = String(w.text).toLowerCase().replace(/\s*in effect.*$/, '').replace(/^(yellow|orange|red) (warning|watch|advisory)\s*[-–:,]*\s*(.+)$/, '$3 $2').trim(); A.push({ name: n, first: w.text, text: w.text, until: Number.isFinite(u) ? u : undefined, gust: null, rain: null, snow: null, when: null, town: true }); }
  return ranked(A);
}
// What the page keeps when a list arrives. alert is the headline; stormy, snowy and gusty are the ones to ask about rain or snow, about snow and about wind, so a second warning is never lost behind the first
export function keep(D, list) {
  if (list) D.alerts = list; const A = standing({ ...D, alerts: D.alerts ?? [], alert: null }); D.alert = A.find((a) => !a.town) ?? null; const L = A.filter((a) => !a.town), t = (a) => `${a.name || ''} ${isW(a) || isWatch(a) ? '' : a.first ?? ''}`;
  D.stormy = L.find((a) => /snow|squall|blizzard|freezing (rain|drizzle)|ice storm|ice pellets|winter storm|rain|thunder|flood/i.test(t(a)) || a.snow || a.rain) ?? D.alert; D.snowy = L.find((a) => /snow|squall|blizzard|winter storm/i.test(t(a)) || a.snow) ?? D.alert; D.gusty = L.filter((a) => a.gust).sort((a, b) => b.gust[1] - a.gust[1])[0] ?? D.alert; return D.alert;
}
// Asking for the list can fail. The last answer stands for half an hour, and after that nobody is told there are no warnings
export function asked(D, list, now = Date.now()) { if (list) { D.warned = true; D.warnedAt = now; } else if (!(D.warned && now - D.warnedAt < 30 * 60e3)) D.warned = false;  return keep(D, list); }
// whether its words cover a stretch of hours. The days it names count, and the part of the day when it names one; with none named it runs until it ends
export function wordsCover(q, now, a, b) {
  const w = (q.when || '').toLowerCase(), days = named(q.when, now), mid = noon((a + b) / 2 - 5 * HR), day = new Date(mid).getUTCDay();
  if (!days.length) return a <= now || !Number.isFinite(q.until) || q.until <= now || a < q.until - HR / 2; if (!days.includes(day)) return days.includes(new Date(noon((a + b) / 2)).getUTCDay()) && !/night|evening|afternoon/.test(w); /* the small hours belong to the night before, and to their own date too */ if (days.length > 1) return true;
  const h0 = (a - (mid - 12 * HR)) / HR, h1 = (b - (mid - 12 * HR)) / HR; return /^easing|through|until|into/.test(w) ? true : /night/.test(w) ? h1 > 18 : /evening/.test(w) ? h1 > 17 : /afternoon/.test(w) ? h1 > 12 && !/morning/.test(w) : /morning/.test(w) ? h0 < 12 : true;
}
// whether it covers the hour that starts at t: its own start and end when it gives them, else the days and times its words name, else from now until it runs out
export function over(D, a) { const now = D.S.now, z = Number.isFinite(a.until) ? a.until : null, N = named(a.when, now); return Number.isFinite(a.from) ? (t) => t + HR > a.from && t < (z ?? a.from + 24 * HR) : N.length ? (t) => wordsCover(a, now, t, t + HR) : (t) => t < (z ?? now + 24 * HR); }
const label = (a) => a.name.toLowerCase().replace(/^special weather statement$/, 'weather statement');
const pick = (D, ok) => { const A = standing(D).filter(ok).map((a) => [label(a), over(D, a), a]); return A.length ? (t) => A.find((q) => q[1](t)) ?? null : null; };
// Ladders and roofs: any warning stops them except heat, cold, fog and the shoreline, which ask for care. A watch for storms stops them too, because those give no time to climb down.
const halts = (a) => (isW(a) && !MILD.test(a.name)) || (isWatch(a) && /tornado|thunder|hurricane/i.test(a.name));
// while the list is being asked for, or did not come, nothing on the page may be called plainly good. null is asking, false is no answer
export const unsure = (D) => (D.warned === false ? 'warnings did not load' : D.warned === null ? 'checking warnings' : null);
export const ladderRules = (D) => { const stop = pick(D, halts), care = pick(D, (a) => !halts(a) && (isW(a) || isWatch(a) || /advisory/i.test(a.name || ''))), wild = pick(D, (a) => (isW(a) || /tornado|thunder/i.test(a.name || '')) && (WILD.test(a.name || '') || !ORDER.some((r) => r.test(a.name || '')))), say = (f) => f && ((t) => f(t)?.[0] ?? null); return { stop: say(stop), care: unsure(D) ? (t) => say(care)?.(t) ?? unsure(D) : say(care), wild: say(wild) }; };
// Roads: the first warning or watch about anything that makes driving hard, and any statement about snow or ice, that covers an hour between a and b
export function roadAlert(D, a = D.S.now, b = a + 36 * HR) { for (const q of standing(D)) { const n = q.name || ''; if (!((isW(q) || isWatch(q) || /advisory/i.test(n)) ? !DRY.test(n) : WINTER.test(`${n} ${q.first ?? ''}`))) continue; const f = over(D, q); for (let t = a - (a % HR); t < b; t += HR) if (f(t)) return { a: q, name: label(q), from: Math.max(t, a) }; } for (const q of iced(D.S)) if (q.until > a && q.from < b) return { a: q, name: q.name, from: Math.max(q.from, a) }; /* freezing rain or drizzle in the forecast's own words counts as a warning does */ return null; }
