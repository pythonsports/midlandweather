// Sun and moon for Midland. Same equations as the NOAA solar calculator, plus a short lunar phase.
const R = Math.PI / 180, DAY = 86400e3;
export function sunAt(ms, lat = 44.7505, lon = -79.885) {
  const T = (ms / DAY + 2440587.5 - 2451545) / 36525;
  const L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360, M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * 0.000042037;
  const C = Math.sin(M * R) * (1.914602 - T * 0.004817) + Math.sin(2 * M * R) * 0.019993 + Math.sin(3 * M * R) * 0.000289;
  const om = 125.04 - 1934.136 * T, lam = L + C - 0.00569 - 0.00478 * Math.sin(om * R), ob = 23.4392911 - T * 0.0130042 + 0.00256 * Math.cos(om * R);
  const dec = Math.asin(Math.sin(ob * R) * Math.sin(lam * R)), y = Math.tan(ob / 2 * R) ** 2;
  const eq = 4 / R * (y * Math.sin(2 * L * R) - 2 * e * Math.sin(M * R) + 4 * e * y * Math.sin(M * R) * Math.cos(2 * L * R) - y * y / 2 * Math.sin(4 * L * R) - 1.25 * e * e * Math.sin(2 * M * R));
  const mins = (ms % DAY) / 60000, H = (((mins + eq + 4 * lon) / 4) - 180) * R;
  const alt = Math.asin(Math.sin(lat * R) * Math.sin(dec) + Math.cos(lat * R) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat * R) - Math.tan(dec) * Math.cos(lat * R)) + Math.PI;
  return { alt: alt / R, az: ((az / R) % 360 + 360) % 360 };
}
export function riseSet(noonMs, lat, lon) { // sunrise and sunset around a local noon
  const f = (a, b, up) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2, h = sunAt(m, lat, lon).alt + 0.833; if ((h > 0) === up) b = m; else a = m; } return (a + b) / 2; };
  return { rise: f(noonMs - 9 * 3600e3, noonMs, true), set: f(noonMs, noonMs + 9 * 3600e3, false) };
}
export function moonAt(ms) {
  const age = (((ms - Date.UTC(2000, 0, 6, 18, 14)) / DAY) % 29.530588853 + 29.530588853) % 29.530588853, p = age / 29.530588853;
  return { phase: p, lit: Math.round((1 - Math.cos(2 * Math.PI * p)) / 2 * 100), name: ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][Math.floor(p * 8 + 0.5) % 8] };
}
