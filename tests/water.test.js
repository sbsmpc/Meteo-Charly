const assert = require('node:assert/strict'),
  fs = require('fs'),
  vm = require('vm'),
  path = require('path');
const c = vm.createContext({});
vm.runInContext(
  ['i18n.js', 'locales/fr.js', 'water-data.js']
    .map(f => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', f), 'utf8'))
    .join('\n') + '\nthis.D=WaterData;',
  c
);
const D = c.D;
const point = t => D.point(t, 2.9, 42.2, 'node/1', 'Postpass');
assert.equal(point({ amenity: 'drinking_water' }).cat, 'potable');
assert.equal(point({ amenity: 'water_point' }).cat, 'fill');
assert.equal(point({ man_made: 'water_tap' }).cat, 'unknown');
assert.equal(point({ amenity: 'drinking_water', drinking_water: 'no' }).cat, 'no');
assert.equal(point({ amenity: 'drinking_water', access: 'private' }), null);
assert.equal(point({ amenity: 'fountain' }), null);
assert.equal(point({ amenity: 'water_point' }).potable, 'unknown');
const data = D.detailed(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/figueras-water.json'))));
assert(data.length >= 5);
assert(data.every(p => Number.isFinite(p.lat) && Number.isFinite(p.lon)));
assert.throws(() => D.detailed({ error: 'bad' }));
assert.equal(D.merge(data, data).length, data.length);
assert.match(D.sql([2.9, 42.2, 3, 42.3]), /ST_MakeEnvelope/);
console.log('OK — points réels de Figueres, classification, coordonnées, filtrage, dédoublonnage');
