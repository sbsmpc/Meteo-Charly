'use strict';
// Démo vidéo « Où dort-on ce soir ? » (3.7) : `node tests/visual/demo-nuit.js <terres.geojson> [dossier de sortie]`
// Un soir de décembre près de Narbonne : tramontane et averse sur l'Aude. Aires, campings et points d'eau SIMULÉS
// (noms de communes réelles, équipements inventés), météo simulée (voir demo-common.js).
const path = require('node:path');
const { startDemo } = require('./demo-common');

const SITES = [
  [
    'Aire de Gruissan',
    43.105,
    3.088,
    'caravan_site',
    { fee: 'yes', drinking_water: 'yes', sanitary_dump_station: 'yes' }
  ],
  ['Aire de Narbonne-Plage', 43.168, 3.168, 'caravan_site', { fee: 'yes' }],
  ['Aire de Leucate', 42.912, 3.048, 'caravan_site', { fee: 'yes', drinking_water: 'yes' }],
  ['Aire de Port-la-Nouvelle', 43.02, 3.048, 'caravan_site', { fee: 'no' }],
  ['Aire de Lagrasse', 43.091, 2.62, 'caravan_site', { fee: 'no', drinking_water: 'yes' }],
  ['Aire de Minerve', 43.354, 2.746, 'caravan_site', { fee: 'yes' }],
  ['Aire de Capestang', 43.329, 3.043, 'caravan_site', { fee: 'no' }],
  ['Aire du Somail', 43.268, 2.94, 'caravan_site', { fee: 'yes', sanitary_dump_station: 'yes' }],
  [
    'Aire de Valras-Plage',
    43.247,
    3.292,
    'caravan_site',
    { fee: 'yes', drinking_water: 'yes', sanitary_dump_station: 'yes' }
  ],
  ['Aire de Sérignan', 43.272, 3.281, 'caravan_site', { fee: 'no' }],
  ['Aire de Vias', 43.291, 3.421, 'caravan_site', { fee: 'yes', drinking_water: 'yes' }],
  ['Aire de Durban-Corbières', 42.997, 2.818, 'caravan_site', { fee: 'no' }],
  ['Aire de Tuchan', 42.888, 2.72, 'caravan_site', { fee: 'no', drinking_water: 'yes' }],
  ['Aire d’Homps', 43.268, 2.72, 'caravan_site', { fee: 'yes' }],
  ['Aire de Portiragnes', 43.287, 3.352, 'caravan_site', { fee: 'no', drinking_water: 'yes' }],
  ['Camping de la Clape', 43.131, 3.128, 'camp_site', { fee: 'yes', drinking_water: 'yes' }],
  ['Camping des Corbières', 43.032, 2.672, 'camp_site', { fee: 'yes' }],
  ['Camping du Canal', 43.272, 3.002, 'camp_site', { fee: 'yes' }],
  ['Camping des Orpellières', 43.257, 3.305, 'camp_site', { fee: 'yes', drinking_water: 'yes' }]
];
function postpass() {
  const features = SITES.map(([name, lat, lon, tourism, tags], i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { osm_type: 'N', osm_id: 9000 + i, tags: { tourism, name, ...tags } }
  }));
  // Parkings autorisés sans nom et points d'eau, répartis de façon déterministe.
  for (let i = 0; i < 26; i++) {
    const lat = 42.9 + ((i * 37) % 50) / 100,
      lon = 2.65 + ((i * 53) % 80) / 100;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon, lat] },
      properties: { osm_type: 'W', osm_id: 7000 + i, tags: { amenity: 'parking', motorhome: 'yes' } }
    });
  }
  for (const [, lat, lon] of SITES.filter((_, i) => i % 3 === 1))
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lon + 0.004, lat + 0.003] },
      properties: { osm_type: 'N', osm_id: 8000 + features.length, tags: { amenity: 'drinking_water' } }
    });
  return { type: 'FeatureCollection', features };
}

(async () => {
  const { page, run, still, finish } = await startDemo({
    land: path.resolve(process.argv[2] || ''),
    out: path.resolve(process.argv[3] || path.join(__dirname, 'out', 'demo-nuit')),
    now: new Date('2026-12-16T18:40:00+01:00').getTime(),
    view: { c: [3.0, 43.12], z: 7.4 },
    geolocation: { latitude: 43.184, longitude: 3.004 },
    routes: { 'postpass.geofabrik.de': postpass }
  });
  // Position GPS (Narbonne), puis retour à la carte.
  await page.click('#locate');
  await page.waitForFunction(() => selected?.kind === 'me');
  await page.evaluate(() => {
    closePlace();
    map.jumpTo({ center: [3.0, 43.12], zoom: 7.4 });
  });
  await page.waitForTimeout(800);
  await run(1.6);
  still('1-bouton');
  await page.click('#nightOpen');
  await run(1.2);
  still('2-recherche');
  await run(6.5);
  still('3-podium');
  await run(1.6);
  await page.evaluate(() => document.querySelectorAll('.night-pin-wrap')[1].click());
  await run(3);
  still('4-numero-2');
  await page.evaluate(() => document.querySelectorAll('.night-pin-wrap')[0].click());
  await run(3);
  still('5-numero-1');
  await finish('ou-dort-on-ce-soir.mp4');
})();
