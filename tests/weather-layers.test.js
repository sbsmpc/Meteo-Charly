'use strict';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const c = vm.createContext({});
vm.runInContext(
  ['i18n.js', 'locales/fr.js', 'weather-layers.js']
    .map(f => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', f), 'utf8'))
    .join('\n') + '\nthis.L=WeatherLayers;',
  c
);
const L = c.L,
  s = { wp: 300, efficiency: 75 },
  w = { t: 20, wind: 20, direction: 0, gust: 42, rainP: 80, cloud: 50 },
  d = { sunshine: 21600, radiation: 14.4 };
assert(Math.abs(L.energy(14.4, 300, 75) - 0.9) < 1e-9);
assert.equal(L.energy(null, 300, 75), null);
assert.equal(L.energy(0, 300, 75), 0);
assert.equal(L.cardinal(270), 'O');
assert.equal(L.arrow(0), 180);
assert.equal(L.arrow(270), 90);
assert.equal(L.marker('solar', w, d, s).value, '0.90');
assert.equal(L.marker('sun', w, d, s).value, '6.0h');
assert.equal(L.marker('wind', w, d, s).angle, 180);
assert.equal(L.marker('rain', w, d, s).value, '80%');
assert.equal(L.marker('cloud', w, d, s).value, '50%');
assert.equal(L.marker('gust', w, d, s).value, '42');
assert.equal(L.marker('wind', { wind: 2 }, d, s).value, '—');
assert.equal(L.marker('weather', w, d, s), null);
assert.equal(L.modes.length, 11);
console.log('OK — huit calques, direction du vent et estimation solaire');
