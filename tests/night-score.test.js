'use strict';
// 3.7 : logique de « Où dort-on ce soir ? » (night-score.js), sans navigateur.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const code = ['i18n.js', 'locales/fr.js', 'night-score.js']
  .map(f => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', f), 'utf8'))
  .join('\n');
const ctx = {};
vm.runInNewContext(code + ';this.CharlyNight = CharlyNight;', ctx);
const N = ctx.CharlyNight,
  plain = x => JSON.parse(JSON.stringify(x)); // objets d'un autre contexte vm

// Requête OSM : zone, lieux de nuit et points d'eau.
const q = N.sql([2.5, 42.8, 3.5, 43.5]);
assert.match(q, /ST_MakeEnvelope\(2\.5000,42\.8000,3\.5000,43\.5000,4326\)/);
assert.match(q, /caravan_site/);
assert.match(q, /motorhome/);
assert.throws(() => N.sql([3, 43, 2, 42]));

// Lecture : privé, tentes seules et désaffecté écartés ; eau potable gardée, eau non potable écartée.
const f = (lon, lat, tags, id = Math.random()) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { osm_type: 'N', osm_id: id, tags }
});
const parsed = N.parse({
  features: [
    f(3, 43, { tourism: 'caravan_site', name: 'Aire A', fee: 'no', drinking_water: 'yes' }),
    f(3.1, 43, { tourism: 'camp_site', name: 'Camping B', sanitary_dump_station: 'yes' }),
    f(3.2, 43, { tourism: 'camp_site', name: 'Tentes', caravans: 'no' }),
    f(3.3, 43, { tourism: 'caravan_site', access: 'private' }),
    f(3.4, 43, { amenity: 'parking', motorhome: 'designated' }),
    f(3.5, 43, { tourism: 'caravan_site', disused: 'yes' }),
    f(3, 43.01, { amenity: 'drinking_water' }),
    f(3, 43.02, { man_made: 'water_tap', drinking_water: 'no' }),
    { type: 'Feature', geometry: null, properties: {} }
  ]
});
assert.deepEqual(plain(parsed.sites.map(s => [s.name, s.kind])), [
  ['Aire A', 'aire'],
  ['Camping B', 'camping'],
  ['Parking autorisé', 'parking']
]);
assert.equal(parsed.sites[0].free, true);
assert.equal(parsed.sites[0].water, true);
assert.equal(parsed.sites[1].dump, true);
assert.equal(parsed.sites[2].named, false);
assert.equal(parsed.water.length, 1);
assert.deepEqual(plain(N.parse(null)), { sites: [], water: [] });

// 3.7.3 : payant ou gratuit, et tarif lisible quand OSM le donne.
assert.deepEqual(plain(N.cost({ fee: 'no' })), { free: true, price: null });
assert.deepEqual(plain(N.cost({ fee: 'yes' })), { free: false, price: null });
assert.deepEqual(plain(N.cost({ fee: 'yes', charge: '12 EUR' })), { free: false, price: '12 €' });
assert.deepEqual(plain(N.cost({ charge: '€8.50/night' })), { free: false, price: '8,5 €/nuit' });
assert.deepEqual(plain(N.cost({ charge: '10 €/24h; électricité 3 €' })), { free: false, price: '10 €/nuit' });
// Tarif absurde pour une nuit (282 €, sans doute un abonnement) : payant, tarif tu.
assert.deepEqual(plain(N.cost({ charge: '282 EUR' })), { free: false, price: null });
assert.deepEqual(plain(N.cost({ charge: '0 EUR' })), { free: true, price: null });
assert.deepEqual(plain(N.cost({ charge: '15 GBP' })), { free: null, price: null }, 'autre monnaie : inconnu');
assert.deepEqual(plain(N.cost({})), { free: null, price: null });
assert.equal(
  N.parse({ features: [f(3, 43, { tourism: 'caravan_site', fee: 'yes', charge: '9 EUR/day' })] }).sites[0].price,
  '9 €/nuit'
);

// Spots perso candidats : nom, catégorie, listes ou favori ; jamais un lieu à éviter.
assert.equal(N.sleepSpot({ name: 'Bivouac du lac' }), true);
assert.equal(N.sleepSpot({ name: 'Estanc 17', category: 'Nuit' }), true);
assert.equal(N.sleepSpot({ name: 'Boulangerie', favorite: true }), true);
assert.equal(N.sleepSpot({ name: 'Boulangerie' }), false);
assert.equal(N.sleepSpot({ name: 'Parking du port', avoid: true }), false);
// La catégorie décide quand elle existe : un spot classé Service ou Visite n'est pas un lieu de nuit, même si son nom le suggère.
assert.equal(N.sleepSpot({ name: 'Night4CampingCar', category: 'Aire de camping-car' }), true);
assert.equal(N.sleepSpot({ name: 'Rue du port', category: 'Parking' }), true);
assert.equal(N.sleepSpot({ name: 'Yelloh village', category: 'Camping' }), true);
assert.equal(N.sleepSpot({ name: 'Parking du centre commercial', category: 'Service' }), false);
assert.equal(N.sleepSpot({ name: 'Pointe des Goélands', category: 'Nature' }), false);
assert.equal(N.sleepSpot({ name: 'Pointe des Goélands', category: 'Nature', lists: ['Bivouac'] }), true);
// Mots entiers : « Bar Los Aires » n'est pas une aire, « Área de autocaravanas » en est une.
assert.equal(N.sleepSpot({ name: 'Bar Los Aires' }), false);
assert.equal(N.sleepSpot({ name: 'Área de Autocaravanas de Santiago' }), true);
assert.equal(N.sleepSpot({ name: 'Caravane de Marie' }), false);

// Case météo de 10 km : stable pour deux lieux proches.
assert.deepEqual(plain(N.cell({ lat: 43.123, lon: 3.071 })), plain(N.cell({ lat: 43.178, lon: 3.02 })));

// Statistiques de la nuit : 20 h → 7 h, nuages de 8 h à 10 h le lendemain.
const time = [],
  pad = n => String(n).padStart(2, '0');
for (const d of ['2026-12-16', '2026-12-17']) for (let h = 0; h < 24; h++) time.push(d + 'T' + pad(h) + ':00');
const hourly = (gustNight, rainNight) => ({
  time,
  temperature_2m: time.map((t, i) => (i % 24 < 6 ? 4 : 9)),
  wind_speed_10m: time.map(() => 10),
  wind_gusts_10m: time.map((t, i) => (i % 24 >= 20 || i % 24 < 8 ? gustNight : 70)),
  precipitation: time.map((t, i) => (i % 24 >= 20 ? rainNight : 0)),
  precipitation_probability: time.map((t, i) => (i % 24 >= 20 && rainNight ? 90 : 10)),
  cloud_cover: time.map((t, i) => (i % 24 >= 8 && i % 24 <= 10 ? 20 : 90))
});
const idx = (data, iso, hh) => data.hourly.time.indexOf(iso + 'T' + pad(hh) + ':00');
const calm = N.nightStats({ hourly: hourly(15, 0) }, '2026-12-16', '2026-12-17', idx);
assert.deepEqual(
  plain(calm),
  { gust: 15, wind: 10, rain: 0, prob: 10, tmin: 4, morningCloud: 20 },
  'les rafales de la journée (70 km/h) ne comptent pas'
);
const stormy = N.nightStats({ hourly: hourly(55, 1.5) }, '2026-12-16', '2026-12-17', idx);
assert.equal(stormy.rain, 6);
assert.equal(N.nightStats({ hourly: { time: [] } }, '2026-12-16', '2026-12-17', idx), null);

// Score : nuit calme et sèche devant nuit venteuse et pluvieuse ; l'eau et la distance départagent.
const base = { dist: 10, radius: 60, kind: 'aire', named: true };
const good = N.score({ ...base, stats: calm, water: true }),
  bad = N.score({ ...base, stats: stormy, water: true }),
  dryFar = N.score({ ...base, stats: calm, dist: 55 }),
  waterNear = N.score({ ...base, stats: calm, waterM: 200 });
assert.ok(good.score > 80 && good.verdict === 'Nuit idéale', JSON.stringify(good));
assert.ok(bad.score < 50 && bad.verdict === 'Nuit agitée', JSON.stringify(bad));
assert.ok(good.score > dryFar.score);
assert.equal(waterNear.parts.water, 10);
assert.ok(N.score({ ...base, stats: calm, favorite: true }).score >= good.score - 10);
assert.equal(N.score({ ...base, stats: null }), null);

// Phrase : faits dans l'ordre, soleil au réveil si le ciel est dégagé, eau proche.
const sunrise = new Date(2026, 11, 17, 8, 47);
const facts = N.facts({ ...base, stats: calm, waterM: 420, sunrise });
assert.deepEqual(plain(facts.map(x => x.text)), [
  'nuit calme, 15 km/h',
  'au sec',
  '4° au plus frais',
  'soleil sur le toit à 8 h 47',
  'eau à 400 m'
]);
assert.equal(
  N.sentence({ ...base, stats: stormy, water: true }),
  'Ça va tanguer : rafales 55 km/h · 6 mm de pluie · 4° au plus frais · eau sur place.'
);
assert.equal(N.headline({ rank: { score: 85 } }), 'Belle nuit en vue : tu as l’embarras du choix.');
assert.equal(N.headline(null), 'Aucun lieu de nuit trouvé par ici.');
console.log('night-score : requête, lecture OSM, spots candidats, nuit, score et phrase OK');
