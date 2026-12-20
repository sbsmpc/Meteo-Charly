const assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs');
const d = vm.runInNewContext(
  ['i18n.js', 'locales/fr.js', 'discovery-data.js']
    .map(f => fs.readFileSync('app/src/main/assets/' + f, 'utf8'))
    .join('\n') + ';DiscoveryData'
);
const p = d.parse({
  elements: [
    { type: 'node', id: 1, lat: 42, lon: 2, tags: { tourism: 'museum', name: 'Musée', fee: 'no' } },
    { type: 'relation', id: 2, center: { lat: 42, lon: 2 }, tags: { route: 'hiking', name: 'Sentier' } },
    { type: 'node', id: 3, lat: 42, lon: 2, tags: { tourism: 'viewpoint', access: 'private' } }
  ]
});
assert.equal(p.length, 2);
assert.equal(p[0].cat, 'culture');
assert.equal(p[1].route, true);
assert.equal(d.advice(p[0], { t: 15, rainP: 90, gust: 15 }).rank, 3);
assert.equal(d.advice(p[1], { t: 15, rainP: 90, gust: 15 }).rank, -2);
assert.equal(d.advice(p[1], null).rank, 0);
assert(d.query([42, 2, 42.1, 2.1]).includes('out center 700'));
assert.throws(() => d.query([40, 2, 43, 3]));
assert.throws(() => d.parse({ elements: [], remark: 'timeout' }));
console.log('OK — catégories, confidentialité, limites, météo indicative et requêtes');
const live = d.wikiParse(JSON.parse(fs.readFileSync('tests/fixtures/figueras-wikipedia.json', 'utf8')));
assert(live.some(p => p.name === 'Théâtre-musée Dalí' && p.cat === 'culture'));
assert(live.some(p => p.name === 'Musée du jouet de Catalogne'));
assert(!live.some(p => p.name.includes('Gare')));
const tiles = d.tileParse([
  {
    geometry: { type: 'Point', coordinates: [2.96, 42.267] },
    properties: { class: 'historic', subclass: 'castle', name: 'Château test' }
  },
  { geometry: { type: 'Point', coordinates: [2.961, 42.267] }, properties: { class: 'park', name: 'Parc test' } },
  {
    geometry: { type: 'Point', coordinates: [2.96, 42.267] },
    properties: { class: 'historic', subclass: 'castle', name: 'Château test' }
  }
]);
assert.equal(tiles.length, 2);
assert.equal(d.merge(live, tiles).length >= live.length, true);
console.log('OK — réponse réelle Wikipédia Figueras, POI bruts et fusion');
for (const [city, min] of [
  ['figueras', 10],
  ['narbonne', 20],
  ['lagos', 5]
]) {
  const p = d.wikiParse(JSON.parse(fs.readFileSync('tests/fixtures/' + city + '-wikipedia.json', 'utf8')));
  assert(p.length >= min, city + ' : résultats insuffisants');
}
