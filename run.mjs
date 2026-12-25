// One round of the hourly job, run by GitHub (.github/workflows/hourly.yml): take the last round's files from the "live" release, gather, and put the new ones back.
//   node run.mjs          needs the gh command and GH_TOKEN, both of which GitHub provides. Nothing here holds a password.
import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
const MIN = 6e4, sh = (c, a) => { const r = spawnSync(c, a, { encoding: 'utf8', timeout: 10 * MIN }); return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim() }; }, made = (f) => { try { return fs.readFileSync(f).readUInt32LE(4) * 1000; } catch { return 0; } }, wait = (ms) => new Promise((k) => setTimeout(k, ms));
fs.mkdirSync('in', { recursive: true }); const got = sh('gh', ['release', 'download', 'live', '-D', 'in', '--clobber']); console.log(got.ok ? 'last round read' : `no last round: ${got.out}`);
const age = Date.now() - made('in/state.json.gz'), timed = process.env.GITHUB_EVENT_NAME === 'schedule';
if (timed && age < 40 * MIN) { console.log(`the numbers are ${Math.round(age / MIN)} minutes old, nothing to do`); process.exit(0); } // the second try of the hour, when the first one worked
if (fs.existsSync('in/keep.tar.gz')) { const t = sh('tar', ['-xzf', 'in/keep.tar.gz']); if (!t.ok) console.log(`the kept files could not be opened: ${t.out}`); }
let done = false; for (let i = 0; i < 3 && !done; i++) { if (i) await wait(60e3); const r = sh('node', ['web/gather.mjs']); console.log(r.out); done = r.ok; }
if (!done) { console.log(`the feeds did not answer; the numbers stay ${Math.round(age / MIN)} minutes old`); process.exit(age < 4 * 60 * MIN ? 0 : 1); }
if (!sh('gh', ['release', 'view', 'live']).ok) console.log(sh('gh', ['release', 'create', 'live', '--title', 'The newest numbers', '--notes', 'Replaced every hour. midlandweather.pages.dev reads these files.']).out);
// the model file first, so the page never asks for one that is not there yet. Unchanged files are left alone
let bad = 0; const send = async (f) => { if (!fs.existsSync(`web/out/${f}`) || (f === 'grid.bin.gz' && made(`in/${f}`) === made(`web/out/${f}`))) return; let u; for (let i = 0; i < 3 && !u?.ok; i++) { if (i) await wait(5000); u = sh('gh', ['release', 'upload', 'live', `web/out/${f}`, '--clobber']); } console.log(`${f} ${u.ok ? 'sent' : `not sent: ${u.out}`}`); bad += !u.ok; };
await send('grid.bin.gz'); if (bad) fs.rmSync('web/out/grid.run', { force: true }); // so the next round sends it again
await send('story.json.gz'); await send('state.json.gz');
const tar = sh('tar', ['-czf', 'web/out/keep.tar.gz', 'web/keep', 'web/out/grid.run']); if (!tar.ok) { console.log(tar.out); process.exit(1); } await send('keep.tar.gz');
process.exit(bad ? 1 : 0);
