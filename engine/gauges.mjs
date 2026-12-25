// Water level gauges around Georgian Bay (Canadian Hydrographic Service). A strong wind piles the bay up at
// one end; when it lets go the water slides back. Five gauges read together show the tilt.
import { get, pool, HOUR, iso } from './net.mjs';
import { GAUGES } from './places.mjs';
export const API = 'https://api-iwls.dfo-mpo.gc.ca/api/v1/stations';
export { GAUGES };
export async function readGauges() {
  const now = Date.now(), q = (g, code, a, b, res) => get(`${API}/${g.id}/data?time-series-code=${code}&from=${iso(a)}&to=${iso(b)}&resolution=${res}`);
  const pts = (d) => d.filter((x) => Number.isFinite(x.value)).map((x) => [Date.parse(x.eventDate), x.value]);
  const got = await pool(GAUGES, 5, async (g) => ({ ...g, past: pts(await q(g, 'wlo', now - 72 * HOUR, now, 'FIFTEEN_MINUTES')) }));
  const next = await q(GAUGES[0], 'wlf', now, now + 48 * HOUR, 'FIFTEEN_MINUTES').then(pts).catch(() => []);
  return { gauges: got.filter((g) => !g.error && g.past.length), next };
}
