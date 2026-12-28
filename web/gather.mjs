// Gathers the weather for the web version: every feed once, only those a public page may use, written to web/out as the files the site reads.
//   node web/gather.mjs            run hourly; a forecast run of the 2.5 km model is fetched only when a new one is out
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
const WEB = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(WEB, 'out'); process.env.MIDLAND_PUBLIC ||= '1'; process.env.MIDLAND_LIVE_CACHE ||= path.join(WEB, 'keep', 'cache'); process.env.MIDLAND_SAVED ||= path.join(WEB, 'keep', 'saved');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(process.env.MIDLAND_SAVED, { recursive: true });
const { state } = await import('../engine/state.mjs'), { CACHE, SAVED, HOUR, get } = await import('../engine/net.mjs'), { writeStory } = await import('../engine/story.mjs'), F = await import('../site/desk/facts.js'), L = await import('../site/desk/later.js'), K = await import('../site/desk/kit.js'), { brief, remember } = await import('./alerts/brief.mjs');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }, save = (f, o) => { fs.writeFileSync(`${f}.tmp`, typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)); fs.renameSync(`${f}.tmp`, f); }, t0 = Date.now();
const S = await state({ wait: true }); if (!S.hours?.length || !S.city?.periods?.length) throw new Error(`the main feeds did not answer: ${S.sources.filter((s) => !s.ok).map((s) => `${s.key} ${s.error}`).join('; ')}`);
// the official forecast is saved when it changes, so the site can say how right it was
const FF = path.join(SAVED, 'ec-forecasts.json'), saved = read(FF, { captures: [] }), W = F.days(S, K.wday), o = W[0]?.today || W[0]?.name === K.wday(S.now) ? 0 : 1, forecasts = Object.fromEntries(W.map((d, i) => [K.ymd(K.noon(S.now + (i + o) * K.DAY)), { high: d.hi ?? null, low: d.lo ?? null, pop: d.pop ?? 0 }])), last = saved.captures.at(-1);
if (JSON.stringify(last?.forecasts) !== JSON.stringify(forecasts)) { saved.captures.push({ capturedAt: new Date(S.now).toISOString(), issuedAt: S.city.issued || new Date(S.now).toISOString(), forecasts }); saved.captures = saved.captures.filter((c) => S.now - Date.parse(c.capturedAt) < 130 * 24 * HOUR); save(FF, saved); }
const AF = path.join(SAVED, 'ec-actuals-cache.json'), act = read(AF, { actuals: {} }); for (const r of S.bias?.rows || []) (act.actuals[r.date] ??= {}).high = r.act; save(AF, act);
try { writeStory(S.now); } catch (e) { console.warn('story', e.message); }
// the longer model once for everyone, instead of about 100 requests from every phone. Kept until the next run
const slot = Math.floor((S.now - 5 * HOUR) / (6 * HOUR)), LF = path.join(CACHE, 'later.json'); let long = read(LF, null); if (long?.slot !== slot) { try { const later = await L.later(S.now), aloft = S.upper?.length ? await L.aloft(S.upper.at(-1)[0], S.now) : []; long = { slot, later, aloft }; save(LF, long); } catch (e) { console.warn('longer model', e.message); } }
S.later = (long?.later || []).filter((q) => q.t > S.now - 3 * HOUR); S.aloft = long?.aloft || []; S.savedHigh = F.savedHigh(saved, K.ymd(S.now)) ?? null;
delete S.answers; delete S.gaugeHistory; // no page of the web version reads them
// each file carries the time it stands for in its gzip header, so worker.js can take the newer of the PC's copy and the hourly job's without opening either
const gz = (n, b, t) => { const z = zlib.gzipSync(b, { level: 9 }); z.writeUInt32LE(Math.floor(t / 1000), 4); save(path.join(OUT, `${n}.gz`), z); }; gz('state.json', JSON.stringify(S), S.now);
// the few numbers the phone alerts go by (web/alerts)
try { const FL = path.join(SAVED, 'fell.json'), fell = remember(read(FL, {}), S); save(FL, fell); const b = brief(S, fell); if (b) gz('alerts.json', JSON.stringify(b), S.now); } catch (e) { console.warn('alerts', e.message); }
const story = path.join(SAVED, 'story.json'); if (fs.existsSync(story)) gz('story.json', fs.readFileSync(story), read(story, {}).made || 0);
const G = path.join(CACHE, 'grid.bin'), mark = path.join(OUT, 'grid.run'), run = S.grid?.built || ''; if (fs.existsSync(G) && read(mark, '') !== run) { gz('grid.bin', fs.readFileSync(G), Date.parse(S.grid.run)); save(mark, JSON.stringify(run)); }
console.log(`${new Date(S.now).toISOString()} ${S.midland.temp}° from ${S.midland.stations} stations, run ${S.grid?.run}, ${S.later.length} later steps, ${Math.round((Date.now() - t0) / 1000)} s. Missing: ${S.sources.filter((s) => !s.ok).map((s) => s.key).join(', ') || 'none'}`); void get; process.exit(0);
