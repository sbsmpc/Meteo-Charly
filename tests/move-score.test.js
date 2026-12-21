'use strict';
// 3.8 : logique de « Je bouge ou je reste ? » (move-score.js), sans navigateur.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', f), 'utf8');
const ctx = {};
vm.runInNewContext(
  read('i18n.js') +
    '\n' +
    read('locales/fr.js') +
    '\n' +
    read('forecast-time.js') +
    '\n' +
    read('move-score.js') +
    ';this.M = CharlyMove;this.F = ForecastTime;',
  ctx
);
const M = ctx.M,
  hourIndex = ctx.F.hourIndex,
  plain = x => JSON.parse(JSON.stringify(x));

const date = '2026-12-16';
// Une journée : `kind` = 'rain' | 'sun' | 'cloud' | 'wind', pour chaque heure (0–23).
function day(kind, { t = 15, gust = 15 } = {}) {
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const pick = (rain, sun, cloud, wind) => ({ rain, sun, cloud, wind })[kind];
  return {
    hourly: {
      time: hours.map(i => date + 'T' + String(i).padStart(2, '0') + ':00'),
      temperature_2m: hours.map(() => t),
      wind_gusts_10m: hours.map(() => (kind === 'wind' ? 70 : gust)),
      precipitation: hours.map(() => pick(1.5, 0, 0, 0)),
      precipitation_probability: hours.map(() => pick(90, 5, 20, 10)),
      weather_code: hours.map(() => pick(61, 0, 3, 1)),
      cloud_cover: hours.map(() => pick(100, 0, 95, 20)),
      is_day: hours.map(i => (i >= 8 && i < 18 ? 1 : 0))
    }
  };
}
const at = (km, lat = 43) => ({ lat, lon: 3 + km / 81.3 }); // ~81,3 km par degré de longitude à 43° N
const spot = (name, km, data) => ({ d: { name }, km, data });
const base = { date, hourIndex, want: 'sun', ideal: 22 };

// Temps de route : vol d'oiseau × 1,3 à 65 km/h.
assert.equal(M.drive(50), 1);
assert.equal(M.duration(0.4), '25 min');
assert.equal(M.duration(1.17), '1 h 10');
assert.equal(M.duration(2), '2 h');
assert.ok(Math.abs(M.distance(at(0), at(100)) - 100) < 1);

// Pluie ici, soleil à 40 km : « Bouge ! », rangé dans « Une heure de route » (48 min).
let p = M.plan({
  ...base,
  today: true,
  now: 9,
  here: { data: day('rain') },
  spots: [spot('Soleil proche', 40, day('sun')), spot('Gris', 20, day('cloud'))]
});
assert.equal(p.verdict, 'move');
assert.deepEqual(plain(p.options.map(o => [o.band.id, o.d.name])), [
  ['near', 'Gris'], // gris mais au sec, à 25 min : déjà mieux que la pluie
  ['hour', 'Soleil proche']
]);
assert.equal(p.best.d.name, 'Soleil proche');
assert.equal(p.best.arrive, 10);
assert.deepEqual(plain(p.best.facts), ['+8 h de soleil', 'pluie 5 % au lieu de 90 %']);
assert.ok(p.here.quality < 10, 'pluie ici : journée médiocre');

// Même temps partout : « Reste », la route ne rapporte rien.
p = M.plan({ ...base, today: true, now: 9, here: { data: day('sun') }, spots: [spot('Pareil', 30, day('sun'))] });
assert.equal(p.verdict, 'stay');
assert.ok(p.runnerUp.gain < 0, 'partir fait perdre les heures de route');

// Le soleil à 150–200 km ne vaut pas une journée simplement grise : 3 h de route pour 3 bonnes heures, on reste.
p = M.plan({
  ...base,
  today: false,
  here: { data: day('cloud') },
  spots: [spot('Loin', 150, day('sun')), spot('Trop loin', 200, day('sun'))]
});
assert.equal(p.compared, 1, '200 km = 4 h de route : hors de portée');
assert.equal(p.verdict, 'stay');
assert.equal(p.runnerUp.d.name, 'Loin');
// … mais sous la pluie, le grand saut devient rentable.
p = M.plan({ ...base, today: false, here: { data: day('rain') }, spots: [spot('Loin', 150, day('sun'))] });
assert.equal(p.verdict, 'move');
assert.equal(p.options[0].band.id, 'far');
assert.equal(p.options[0].arrive, 9 + 3);

// Envie « calme » : le vent ici change tout.
p = M.plan({
  ...base,
  want: 'calm',
  today: false,
  here: { data: day('wind') },
  spots: [spot('Abrité', 20, day('cloud'))]
});
assert.equal(p.verdict, 'move');
assert.equal(p.options[0].band.id, 'near');
assert.ok(p.options[0].facts.includes('rafales 15 au lieu de 70 km/h'));

// Trop tard aujourd'hui : signalé, et on n'arrive nulle part avant la fin de journée.
p = M.plan({ ...base, today: true, now: 17.5, here: { data: day('rain') }, spots: [spot('Soleil', 40, day('sun'))] });
assert.equal(p.late, true);
assert.equal(p.compared, 0);

// Données manquantes ici : pas de faux verdict.
const broken = day('sun');
broken.hourly.temperature_2m[12] = null;
assert.equal(M.plan({ ...base, today: false, here: { data: broken }, spots: [] }).error, 'here');

// Douceur : 8° plus chaud quand il fait froid ici.
assert.deepEqual(
  plain(
    M.facts(
      { sunHours: 5, probMax: 10, gustMax: 20, tMax: 10 },
      { sunHours: 5, probMax: 10, gustMax: 20, tMax: 18 },
      'mild',
      22
    )
  ),
  ['+8°']
);
// #28 : « Je dois partir ». Beau temps ici : « Reste. » en temps normal, mais on part quand même.
{
  const spots = [
    spot('Trop près', 2, day('sun')),
    spot('Gris proche', 20, day('cloud')),
    spot('Pluie à côté', 10, day('rain')),
    spot('Soleil loin', 100, day('sun'))
  ];
  const normal = M.plan({ ...base, today: true, now: 9, here: { data: day('sun') }, spots });
  assert.equal(normal.verdict, 'stay');
  const f = M.escape({ ...base, today: true, now: 9, here: { data: day('sun') }, spots });
  assert.equal(f.verdict, 'forced');
  assert.equal(f.compared, 3, '« Trop près » (moins de 3 km) écarté');
  assert.ok(f.options.length >= 2);
  assert.equal(f.best.d.name, 'Soleil loin', 'le meilleur temps, même 2 h de route');
  assert.equal(f.best.vs, 'same', 'aussi beau qu’ici');
  const near = f.options.find(o => o.band.id === 'near');
  assert.equal(near.d.name, 'Gris proche', 'tout près : le gris passe avant la pluie');
  assert.equal(near.vs, 'worse');
  assert.deepEqual(plain(near.facts), [], 'pas de faux avantages quand c’est moins bien');
}
// Pluie ici : partir vers le soleil est « mieux », avec les faits.
{
  const f = M.escape({
    ...base,
    today: true,
    now: 9,
    here: { data: day('rain') },
    spots: [spot('Soleil', 40, day('sun'))]
  });
  assert.equal(f.best.vs, 'better');
  assert.ok(f.best.facts.some(x => /soleil/.test(x)));
  assert.ok(f.best.score > 0);
}
// À 19 h, plus de jour à l'arrivée : classé selon le lendemain, et dit comme tel.
{
  const spots = [spot('Pluie demain', 15, day('rain')), spot('Soleil demain', 40, day('sun'))];
  const f = M.escape({ ...base, today: true, now: 19, here: { data: day('cloud') }, spots, tomorrow: date });
  assert.equal(f.best.d.name, 'Soleil demain');
  assert.equal(f.best.nextDay, true);
  assert.equal(f.best.vs, null, 'pas de comparaison avec ici sur deux jours différents');
  // Sans données du lendemain : le plus près d'abord.
  const g = M.escape({ ...base, today: true, now: 19, here: { data: day('cloud') }, spots });
  assert.equal(g.best.d.name, 'Pluie demain');
  assert.equal(g.best.stats, null);
}

// #147 : le calque choisit le critère ; le fait qui compte passe en premier.
{
  assert.equal(M.layerWant('rain'), 'dry');
  assert.equal(M.layerWant('wind'), 'calm');
  assert.equal(M.layerWant('gust'), 'calm');
  assert.equal(M.layerWant('temperature'), 'mild');
  for (const m of ['weather', 'cloud', 'sun', 'solar', 'discovery']) assert.equal(M.layerWant(m), 'sun');
  assert.equal(M.critName('dry'), 'au sec');
  assert.equal(M.critName('calm'), 'à l’abri du vent');
  const here = { sunHours: 2, probMax: 80, gustMax: 60, tMax: 14 },
    there = { sunHours: 6, probMax: 20, gustMax: 25, tMax: 19 };
  assert.match(M.facts(here, there, 'sun', 22)[0], /soleil/);
  assert.match(M.facts(here, there, 'dry', 22)[0], /^pluie/);
  assert.match(M.facts(here, there, 'calm', 22)[0], /^rafales/);
  assert.equal(M.facts(here, there, 'mild', 22)[0], '+5°');
  // Seuil plus fin pour le critère : 12 km/h de rafales en moins comptent à l'abri du vent, pas en meilleur temps.
  const a = { sunHours: 4, probMax: 10, gustMax: 40, tMax: 20 },
    b = { sunHours: 4, probMax: 10, gustMax: 28, tMax: 20 };
  assert.deepEqual(plain(M.facts(a, b, 'calm', 22)), ['rafales 28 au lieu de 40 km/h']);
  assert.deepEqual(plain(M.facts(a, b, 'sun', 22)), ['un peu plus agréable']);
  assert.deepEqual(plain(M.facts(a, a, 'dry', 22)), ['un peu plus sec']);
  assert.deepEqual(plain(M.facts(a, a, 'mild', 22)), ['un peu plus doux']);
  // Vent ici, calme mais gris là-bas : à l'abri du vent, ça vaut la route ; en meilleur temps, non.
  const windy = day('wind', { t: 18 }),
    grey = day('cloud', { t: 18 });
  const go = w =>
    M.plan({ ...base, want: w, today: false, here: { data: windy }, spots: [spot('Abri', 30, grey)] }).verdict;
  assert.equal(go('calm'), 'move');
  assert.equal(go('sun'), 'stay');
}

// #151 : cap du voyage. Devant passe avant ; derrière doit gagner une demi-bonne heure de plus.
{
  const side = { Devant: { points: 8, side: 'ahead' }, Derrière: { points: -8, side: 'behind' } };
  const bias = d => side[d.name] || { points: 0, side: null };
  const both = [spot('Derrière', 30, day('sun')), spot('Devant', 30, day('sun'))];
  const run = (spots, b) => M.plan({ ...base, today: false, here: { data: day('rain') }, spots, bias: b });
  assert.equal(run(both, null).best.d.name, 'Derrière', 'sans cap : ordre d’origine à égalité');
  const p = run(both, bias);
  assert.equal(p.best.d.name, 'Devant');
  assert.equal(p.best.side, 'ahead');
  // Un gain juste au-dessus du seuil ne suffit plus derrière.
  const cloudy = day('cloud'),
    near = [spot('Derrière', 30, day('sun'))];
  const g = run(near, null).options[0].gain;
  assert.ok(g >= 1);
  const tight = M.plan({ ...base, today: false, here: { data: cloudy }, spots: near, bias });
  const loose = M.plan({ ...base, today: false, here: { data: cloudy }, spots: near });
  assert.ok(loose.options.length >= tight.options.length);
  assert.ok(tight.options.every(o => o.gain - 0.5 >= o.band.min));
  // « Je dois partir » et le départ de nuit suivent le même cap.
  const e = M.escape({ ...base, today: false, now: 9, here: { data: day('rain') }, spots: both, bias });
  assert.equal(e.best.d.name, 'Devant');
  const o = at(0);
  const n = M.nightEscape({
    origin: o,
    candidates: [
      { ...at(20), name: 'Derrière', kind: 'spot' },
      { ...at(20, 43.001), name: 'Devant', kind: 'spot' }
    ],
    bias
  });
  assert.equal(n.best.d.name, 'Devant');
  assert.equal(n.best.side, 'ahead');
}

console.log('move-score: ok');
