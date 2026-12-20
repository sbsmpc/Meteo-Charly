'use strict';
// 3.7 : catégories des spots d'origine et recopie unique dans la sauvegarde du téléphone (sans écraser un choix).
// Spots fictifs (fixtures/demo-spots.js) ; destinations.js (vide en version publique) est seulement contrôlé.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const assets = path.join(__dirname, '../app/src/main/assets');
const read = f => fs.readFileSync(path.join(assets, f), 'utf8');
const plain = x => JSON.parse(JSON.stringify(x));

// Les spots d'origine ont tous une des catégories proposées par l'éditeur de spots.
const own = vm.runInNewContext(read('destinations.js') + ';destinations');
const seed = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, 'fixtures/demo-spots.js'), 'utf8') + ';destinations'
);
const allowed = ['Nature', 'Camping', 'Aire de camping-car', 'Parking', 'Service', 'Visite'];
assert.equal(seed.length, 24);
for (const list of [seed, own])
  assert.deepEqual(plain(list.filter(d => !allowed.includes(d.category)).map(d => d.name)), []);
for (const c of allowed) assert.ok(read('spots.js').includes("'" + c + "'"), c + ' proposé dans l’éditeur');

function storage(initial) {
  const m = new Map(Object.entries(initial));
  return {
    map: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k)
  };
}
function load(ls) {
  const ctx = { localStorage: ls };
  vm.runInNewContext(
    read('i18n.js') + read('locales/fr.js') + read('spot-data.js') + ';this.SpotData = SpotData;',
    ctx
  );
  return ctx.SpotData.load(seed);
}
const night = seed.find(d => d.name === 'Aire de la Garrigue'),
  frehel = seed.find(d => d.name === 'Pointe des Goélands');
const saved = [
  { id: 'a', name: night.name, country: 'France', lat: night.lat, lon: night.lon }, // sans catégorie → remplie
  { id: 'b', name: 'Mon Fréhel', country: 'France', lat: frehel.lat, lon: frehel.lon, category: 'Bivouac' }, // choix gardé
  { id: 'c', name: 'Ajouté sur la route', country: 'France', lat: 44.1, lon: 1.2 } // absent des spots d'origine
];
const ls = storage({ 'charly-spots-v1': JSON.stringify(saved) });
const out = load(ls);
assert.deepEqual(plain(out.map(d => d.category)), ['Aire de camping-car', 'Bivouac', '']);
assert.deepEqual(
  plain(JSON.parse(ls.getItem('charly-spots-v1')).map(d => d.category)),
  ['Aire de camping-car', 'Bivouac', ''],
  'enregistré'
);
assert.equal(ls.getItem('charly-seed-categories-v1'), '1');

// Une seule fois : une catégorie effacée ensuite à la main n'est pas remise.
const again = JSON.parse(ls.getItem('charly-spots-v1'));
again[0].category = '';
ls.setItem('charly-spots-v1', JSON.stringify(again));
assert.equal(load(ls)[0].category, '');

// Premier lancement (rien d'enregistré) : catégories d'origine directement.
const fresh = load(storage({}));
assert.equal(fresh.filter(d => d.category).length, seed.length);
console.log('Catégories : spots classés, recopie unique sans écraser les choix OK');
