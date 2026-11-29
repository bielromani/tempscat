/**
 * Que el temps d'un itinerari caminant-lo sigui el que toca a cada punt.
 *
 *   npm run test:route
 */
import { liftTemp } from '../src/lib/lift-temp.ts';
import { addHours, costOf, daySpan, reversed, stagesOf, ticks, walkAt, walkTimes, type Profile, type Zone } from '../src/lib/route-walk.ts';
import type { HourlyPoint } from '../src/lib/forecast-types.ts';

let bad = 0;
const check = (cond: boolean, msg: string) => {
  if (cond) console.log(`  ✓ ${msg}`);
  else { console.error(`  ✗ ${msg}`); bad++; }
};
const near = (a: number | null, b: number, e = 0.15) => a != null && Math.abs(a - b) <= e;

console.log('La temperatura a dalt');
check(liftTemp(10, 1000, 1000, 2500) === 10, 'al mateix lloc no es toca');
check(near(liftTemp(12, 1000, 400, 3000), 15.9), 'cap avall, el gradient');
check(near(liftTemp(10, 1000, 2000, null), 3.5), 'sense isozero, el gradient');
check(near(liftTemp(9.75, 1000, 2000, 2500), 3.25, 0.5), "amb l'atmosfera estàndard, gairebé el mateix");
check(liftTemp(-5, 1000, 2000, 3000)! > -8, 'amb inversió a la vall, el cim no surt onze graus sota zero');
check(liftTemp(8, 1000, 1010, 2500, 6)! > 7.5, 'la correcció de les estacions arriba al costat');
check(liftTemp(8, 1000, 1800, 2500, 6) === liftTemp(6, 1000, 1800, 2500), 'i vuit-cents metres per sobre ja no');
let jump = 0;
for (let a = 1000; a <= 2600; a += 10) {
  jump = Math.max(jump, Math.abs(liftTemp(8, 1000, a + 10, 2400)! - liftTemp(8, 1000, a, 2400)!));
}
check(jump < 0.4, 'no fa cap salt entre dues cotes seguides');

console.log('El camí');
const profile: Profile = [[0, 1000], [3000, 1600], [6000, 1600], [9000, 1000]];
const times = walkTimes(profile, 9, 600);
check(near(times[3], 3, 1e-9), '9 km i 600 m de pujada són tres hores');
check(times[1] > times[3] - times[2], 'la pujada és més lenta que la baixada');
check(reversed(profile)[0][0] === 0 && reversed(profile)[3][0] === 9000, 'girat comença pel zero');
check(addHours('2026-11-30T23:30', 1) === '2026-12-01T00:30', "passa a l'endemà");

const hourly: HourlyPoint[] = Array.from({ length: 48 }, (_, i) => ({
  time: addHours('2026-11-30T00:00', i), temperature: 8, apparent: null,
  precipitation: i === 11 ? 2 : 0, precipProbability: i === 11 ? 70 : 5, weatherCode: i === 11 ? 61 : 1,
  cloudCover: 10, humidity: 50, dewPoint: null, pressure: null, windSpeed: 2, windDirection: 270,
  windGust: i === 10 ? 12 : 4, uvIndex: null, visibility: null, freezingLevel: 1600, snowfall: 0, cape: null,
  isDay: true, spread: null,
}));
const zone: Zone = {
  altitud: 1000, hourly, raw: hourly.map((h) => h.temperature),
  index: new Map(hourly.map((h, i) => [h.time.slice(0, 13), i])),
};
const dark = (iso: string) => iso.slice(11) < '07:30' || iso.slice(11) > '18:00';
const at = (start: string) => walkAt(profile, times, () => zone, start, dark);
const w = at('2026-11-30T09:00')!;
check(w.end === '2026-11-30T12:00', "s'arriba a les dotze");
check(w.coldest!.alt === 1600 && w.warmest!.alt === 1000, 'el més fred és a dalt i el més càlid, a baix');
check(w.firstRain!.at.startsWith('2026-11-30T11'), 'la pluja surt a la seva hora, no a tot el dia');
check(w.firstSnow === w.firstRain && w.firstSnow!.snowLevel === 1350, 'a 1.600 m amb la cota a 1.350, neu');
check(at('2026-12-01T23:00') === null, 'fora de la sèrie no hi ha sortida');
check(walkAt(profile, times, () => null, '2026-11-30T09:00', dark) === null, 'sense predicció, tampoc');
const dry = at('2026-11-30T13:00')!;
const c = (x: typeof w) => costOf(x, { warning: 0, daysAhead: 0 });
check(c(dry) < c(w), 'una sortida seca va abans que una amb neu');
check(c(at('2026-11-30T17:00')!) > c(dry) + 20, 'i una que acaba de nit, al final');
check(costOf(dry, { warning: 2, daysAhead: 0 }) > c(dry) + 20, 'amb un avís taronja, també');
const rows = ticks(w, times, 1);
check(rows[0] === w.points[0] && rows[rows.length - 1] === w.points[3], "la taula va de la sortida a l'arribada");

console.log('Els trams');
const long: Profile = Array.from({ length: 401 }, (_, i) => [i * 250, 500 + (i % 40) * 10]);
const st = stagesOf(long, walkTimes(long, 100, null));
check(st[0].from === 0 && st[st.length - 1].to === 400, 'cobreixen tot el camí');
check(st.every((s, i) => i === 0 || s.from === st[i - 1].to), 'sense forats');
const d = daySpan(zone, zone, 1000, 1600, '2026-11-30')!;
check(d.mm === 2 && d.snowFrom === 1350 && d.code === 61, 'el dia porta la pluja, la cota i el cel');
check(d.min! < d.max!, 'i la temperatura de dalt i la de baix');
check(daySpan(zone, zone, 1000, 1600, '2026-12-02') === null, 'un dia que no hi és no surt');

if (bad) { console.error(`\n${bad} errors`); process.exit(1); }
console.log('\nTot bé.');
