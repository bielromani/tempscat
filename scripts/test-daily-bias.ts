/**
 * Que la correcció de la màxima i la mínima faci el que diu, i res més.
 *
 *   npm run test:bias
 *
 * El càlcul és a `src/lib/daily-bias.ts`.
 */
import { biasCorrectionAt, correctSeries, correctionForLead, type DailyBias } from '../src/lib/daily-bias.ts';
import { fadeNow } from '../src/lib/now-temperature.ts';
import { rivalsWindow } from '../src/lib/verify.ts';

let bad = 0;
const check = (cond: boolean, msg: string) => {
  if (cond) console.log(`  ✓ ${msg}`);
  else { console.error(`  ✗ ${msg}`); bad++; }
};

const bias: DailyBias = {
  from: '2026-10-25', to: '2026-11-23',
  stations: [
    { codi: 'A', nom: 'Prop', lat: 41.40, lon: 2.15, alt: 50, tMax: -1.2, tMin: 1.4, n: 30 },
    { codi: 'B', nom: 'Muntanya', lat: 41.42, lon: 2.12, alt: 900, tMax: 0.5, tMin: -0.5, n: 30 },
    { codi: 'C', nom: 'Lluny', lat: 42.30, lon: 2.90, alt: 50, tMax: 5, tMin: 5, n: 30 },
    { codi: 'D', nom: 'Sense màxima', lat: 41.39, lon: 2.16, alt: 40, tMax: null, tMin: 1.0, n: 4 },
  ],
};

console.log('La correcció d\'un lloc');
const c = biasCorrectionAt(41.39, 2.17, 30, bias)!;
check(c.tMax > 0 && c.tMin < 0, 'una màxima baixa i una mínima alta es corregeixen cap amunt i cap avall');
check(c.tMax < 1.2 && c.tMin > -1.4, 'encongida: mai més que l\'error de l\'estació');
check(c.nearest.nom === 'Prop' || c.nearest.nom === 'Sense màxima', 'pesa més la del costat');
const alt = biasCorrectionAt(41.42, 2.12, 900, bias)!;
check(alt.tMax < 0 && alt.tMin > 0, 'a 900 m mana l\'estació de 900 m, no la de la costa');
check(biasCorrectionAt(40.6, 0.6, 10, bias) === null, 'sense cap estació a 40 km, cap correcció');
check(biasCorrectionAt(41.39, 2.17, 30, { ...bias, stations: [] }) === null, 'sense estacions, res');

console.log('\nLes hores i els dies');
const hourly = [6, 5, 8, 12, 15, 11].map((t, i) => ({ time: `2026-11-24T${String(i * 4).padStart(2, '0')}:00`, temperature: t, apparent: t - 1 }));
const daily = [{ date: '2026-11-24', tMax: 15, tMin: 5 }];
const corr = { tMax: 1, tMin: -1.5, nearest: { nom: 'x', km: 1 }, stations: 1 };
const out = correctSeries(hourly, daily, corr);
check(out.daily[0].tMax === 16 && out.daily[0].tMin === 3.5, 'la màxima i la mínima del dia es mouen el que diu la correcció');
const temps = out.hourly.map((h) => h.temperature!);
check(Math.max(...temps) === 16 && Math.min(...temps) === 3.5, 'l\'hora més calenta acaba a la màxima i la més freda a la mínima');
check(out.hourly[2].temperature! > 8 - 1.5 && out.hourly[2].temperature! < 8 + 1, 'les del mig, entremig');
check(out.hourly[4].apparent === out.hourly[4].temperature! - 1, 'la sensació es mou amb la temperatura');
check(correctSeries([{ time: '2026-11-24T00:00', temperature: null }], daily, corr).hourly[0].temperature === null, 'una hora sense dada es queda sense dada');

console.log('\nCada antelació, el seu error');
const leadBias: DailyBias = {
  from: '2026-10-25', to: '2026-11-23',
  stations: [
    { codi: 'A', nom: 'Prop', lat: 41.40, lon: 2.15, alt: 50, tMax: -1, tMin: 1, n: 30,
      leads: { '2': { tMax: -1.5, tMin: 1 }, '3': { tMax: -2, tMin: null } } },
    { codi: 'E', nom: 'Sense antelacions', lat: 41.40, lon: 2.16, alt: 50, tMax: -1, tMin: 1, n: 30 },
  ],
};
const lc = biasCorrectionAt(41.40, 2.155, 50, leadBias)!;
check(lc.leads?.['2'] != null && lc.leads['3'] != null, 'la correcció porta les antelacions que hi ha');
check(lc.leads!['3'].tMax > lc.leads!['2'].tMax && lc.leads!['2'].tMax > lc.tMax, 'com més error a més dies, més correcció');
check(lc.leads!['3'].tMax < 2, "l'estació sense antelacions hi entra amb el seu error d'un dia");
check(lc.leads!['3'].tMin === lc.tMin, "una antelació sense mínima fa servir la mínima d'un dia");
check(correctionForLead(lc, 0) === lc && correctionForLead(lc, 1) === lc, "avui i demà, la d'un dia");
check(correctionForLead(lc, 6) === lc.leads!['3'], "més enllà de l'última antelació, la de l'última");
const days = ['2026-11-24', '2026-11-25', '2026-11-27', '2026-11-30'].map((date) => ({ date, tMax: 10, tMin: 5 }));
const ld = correctSeries([], days, lc, '2026-11-24').daily;
check(ld[0].tMax === 10 + lc.tMax && ld[1].tMax === 10 + lc.tMax, "avui i demà es corregeixen amb l'error d'un dia");
check(ld[2].tMax === Math.round((10 + lc.leads!['3'].tMax) * 10) / 10 && ld[3].tMax === ld[2].tMax, 'a tres dies i més, amb el de tres');
check(correctSeries([], days, lc).daily.every((d) => d.tMax === 10 + lc.tMax), "sense avui, tots amb el d'un dia");
check(biasCorrectionAt(41.39, 2.17, 30, bias)!.leads === undefined, 'un fitxer sense antelacions dona la correcció de sempre');

console.log("\nLa correcció d'ara, a les hores que vénen");
const series = Array.from({ length: 48 }, (_, k) => ({
  time: `2026-12-${k < 24 ? 11 : 12}T${String(k % 24).padStart(2, '0')}:00`, temperature: 10 as number | null, apparent: 9,
}));
const two = [{ date: '2026-12-11', tMax: 10, tMin: 10 }, { date: '2026-12-12', tMax: 10, tMin: 10 }];
const fd = fadeNow(series, two, { t: 12, at: '2026-12-11T20:00' });
check(fd.hourly[19] === series[19], 'les hores que ja han passat no es toquen');
check(fd.hourly[20].temperature === 12 && fd.hourly[20].apparent === 11, "l'hora d'ara és la temperatura d'ara");
check(fd.hourly[21].temperature! < 12 && fd.hourly[22].temperature! < fd.hourly[21].temperature!, "i s'esvaeix");
check(fd.hourly[28].temperature === 10 && fd.hourly[40].temperature === 10, 'al cap de vuit hores no en queda res');
check(fd.daily[0].tMax === 12 && fd.daily[0].tMin === 10, "l'extrem del dia es mou amb les seves hores");
check(fadeNow(series, two, { t: 12, at: '2026-12-11T10:00' }).hourly[15].temperature === 10, "al matí s'acaba al cap de cinc");
check(fadeNow(series, two, { t: 12, at: '2026-12-13T10:00' }).hourly === series, 'fora de la sèrie no toca res');
const ramp = series.map((h, k) => ({ ...h, temperature: k }));
check(fadeNow(ramp, two, { t: 20.5, at: '2026-12-11T20:30' }).hourly.every((h, k) => h.temperature === k), 'a mitja hora es compara amb el model de mitja hora');
check(fadeNow(series.map((h) => ({ ...h, temperature: null })), two, { t: 12, at: '2026-12-11T20:00' }).hourly[20].temperature === null, 'sense dada, es queda sense dada');
console.log('\nLa fitxa contra els altres');
const said = (tMax: number | null, tMin: number | null = 5) => ({ tMax, tMin, precip: 0 });
const dayOf = (k: number, extra: Record<string, ReturnType<typeof said>> = {}) => ({
  day: `2026-12-0${k}`,
  pending: { target: `2026-12-0${k}`, byLead: { 1: { issued: '', stations: {
    A: { tempscat: said(11), aemet: said(13), yrno: said(10), ...extra },
    B: { tempscat: said(20), aemet: said(null), yrno: said(10), ...extra },
  } } } },
});
const five = [1, 2, 3, 4, 5].map((k) => dayOf(k, k === 5 ? { openweather: said(10) } : {}));
const win = rivalsWindow(five, () => ({ tMax: 10, tMin: 5 }))!;
check(win.rivals.join() === 'aemet,yrno', 'una font amb un dia de cinc encara no es compara');
check(win.vars.tMax['1'].n === 5, "un cas sense l'AEMET no compta per a ningú");
check(win.vars.tMax['1'].by.tempscat.sumAbs === 5 && win.vars.tMax['1'].by.aemet.sumAbs === 15, "cada font, amb el seu error");
check(win.vars.tMax['1'].by.tempscat.close === 5 && win.vars.tMax['1'].by.aemet.close === 0, 'i quantes vegades és a dos graus');
check(win.vars.tMin['1'].n === 10, 'la mínima té els seus propis casos');
check(win.from === '2026-12-01' && win.to === '2026-12-05' && win.stations === 2, 'diu de quins dies i de quantes estacions');
check(rivalsWindow(five, () => undefined) === null, 'sense mesures no hi ha res');
check(rivalsWindow([], () => undefined) === null, 'sense dies, tampoc');

if (bad) {
  console.error(`\n${bad} errors`);
  process.exit(1);
}
console.log('\nTot bé.');
