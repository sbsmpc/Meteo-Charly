'use strict';
// 2.4 : les champs quotidiens et is_day ne sont plus demandés à Open-Meteo mais recalculés localement.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm');
const src = fs.readFileSync('app/src/main/assets/app.js', 'utf8');
const start = src.indexOf('function completeForecast('),
  end = src.indexOf('\n}\n', start) + 3;
assert(start > 0, 'completeForecast introuvable');
const completeForecast = vm.runInNewContext(src.slice(start, end) + ';completeForecast');

const hours = day => Array.from({ length: 24 }, (_, h) => day + 'T' + String(h).padStart(2, '0') + ':00');
const time = [...hours('2026-12-09'), ...hours('2026-12-10')];
const temp = time.map((_, i) => (i < 24 ? 5 + i / 2 : 20 - i / 4));
const j = {
  hourly: {
    time,
    temperature_2m: temp,
    weather_code: time.map((_, i) => (i === 15 ? 95 : i % 3)),
    precipitation: time.map((_, i) => (i < 24 && i % 4 === 0 ? 0.5 : 0)),
    precipitation_probability: time.map((_, i) => (i === 30 ? 70 : 10)),
    wind_gusts_10m: time.map((_, i) => (i === 40 ? 88 : 20))
  },
  daily: {
    time: ['2026-12-09', '2026-12-10'],
    sunrise: ['2026-12-09T08:14', '2026-12-10T08:15'],
    sunset: ['2026-12-09T17:21', '2026-12-10T17:21']
  }
};
completeForecast(j);
const { daily: D, hourly: H } = JSON.parse(JSON.stringify(j)); // tableaux créés dans un autre contexte vm
assert.deepEqual(D.temperature_2m_max, [Math.max(...temp.slice(0, 24)), Math.max(...temp.slice(24))]);
assert.deepEqual(D.temperature_2m_min, [Math.min(...temp.slice(0, 24)), Math.min(...temp.slice(24))]);
assert.deepEqual(D.weather_code, [95, 2]);
assert.deepEqual(D.precipitation_sum, [3, 0]);
assert.deepEqual(D.precipitation_probability_max, [10, 70]);
assert.deepEqual(D.wind_gusts_10m_max, [20, 88]);
// 07:00 → 07:30 avant le lever (08:14) : nuit ; 08:00 → 08:30 : jour ; 16:00 → 16:30 : jour ; 17:00 → 17:30 après 17:21 : nuit
assert.deepEqual(
  [7, 8, 16, 17].map(h => H.is_day[h]),
  [0, 1, 1, 0]
);

// Ne remplace jamais une donnée fournie par l'API (anciens caches, tests, autre fournisseur).
const given = {
  hourly: {
    time: hours('2026-12-09'),
    temperature_2m: hours('2026-12-09').map(() => 1),
    is_day: hours('2026-12-09').map(() => 1)
  },
  daily: { time: ['2026-12-09'], temperature_2m_max: [42] }
};
completeForecast(given);
assert.deepEqual([...given.daily.temperature_2m_max], [42]);
assert.equal(given.hourly.is_day[3], 1);
// Jour sans lever/coucher (données manquantes) : pas de faux jour/nuit.
const polar = {
  hourly: { time: hours('2026-12-09'), temperature_2m: hours('2026-12-09').map(() => -20) },
  daily: { time: ['2026-12-09'] }
};
completeForecast(polar);
assert.equal(polar.hourly.is_day[12], null);
assert.deepEqual([...polar.daily.temperature_2m_max], [-20]);

// Quota : 13 variables au lieu de 20.
const count = name => src.match(new RegExp('const ' + name + " =\\s*'([^']+)'"))[1].split(',').length;
assert.equal(count('HOURLY') + count('DAILY'), 13);
console.log('OK — champs quotidiens et jour/nuit recalculés, 13 variables Open-Meteo');
