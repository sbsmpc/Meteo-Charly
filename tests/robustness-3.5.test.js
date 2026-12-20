'use strict';
// 3.5 : récupération des spots, heure du lieu, quota de stockage. Exécuter avec TZ=Europe/Paris (fixé ci-dessous).
process.env.TZ = 'Europe/Paris';
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const assets = path.join(__dirname, '../app/src/main/assets');
const read = f => fs.readFileSync(path.join(assets, f), 'utf8');

function fakeStorage(initial = {}, quota = Infinity) {
  const m = new Map(Object.entries(initial));
  const size = () => [...m.values()].reduce((a, v) => a + v.length, 0);
  return {
    map: m,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      const before = m.get(k);
      m.set(k, String(v));
      if (size() > quota) {
        if (before == null) m.delete(k);
        else m.set(k, before);
        throw Error('QuotaExceededError');
      }
    },
    removeItem: k => {
      m.delete(k);
    }
  };
}
function spotData(storage) {
  const c = vm.createContext({ localStorage: storage });
  vm.runInContext(read('i18n.js') + read('locales/fr.js') + read('spot-data.js') + '\nthis.S=SpotData;', c);
  return c.S;
}
const seed = [
  { name: 'Origine A', country: 'France', lat: 43, lon: 3 },
  { name: 'Origine B', country: 'Espagne', lat: 42, lon: 2 }
];
const mine = [
  { id: 'a', name: 'Mon spot', country: 'France', lat: 43.1, lon: 3.1, favorite: true, lists: ['Hiver'] },
  { id: 'b', name: 'Lieu à éviter', country: 'France', lat: 43.2, lon: 3.2, avoid: true },
  { id: 'c', name: '', country: 'France', lat: 43.3, lon: 3.3 } // illisible : nom vide
];

// 1. Un spot illisible ne fait plus perdre les autres.
{
  const raw = JSON.stringify(mine),
    st = fakeStorage({ 'charly-spots-v1': raw }),
    S = spotData(st);
  const out = S.load(seed);
  assert.deepEqual([...out.map(d => d.id)], ['a', 'b']);
  assert.equal(out[0].favorite, true);
  assert.equal(out[1].avoid, true);
  assert.equal(st.getItem('charly-spots-v1-backup'), raw, 'copie de secours de l’original');
  assert.deepEqual(
    JSON.parse(st.getItem('charly-spots-v1')).map(d => d.id),
    ['a', 'b']
  );
  assert.match(S.issue, /1 spot illisible/);
}
// 2. Sauvegarde illisible : liste d'origine affichée, sauvegarde intacte, copie de secours.
{
  const st = fakeStorage({ 'charly-spots-v1': '[{"name":"tronqu' }),
    S = spotData(st);
  const out = S.load(seed);
  assert.deepEqual([...out.map(d => d.name)], ['Origine A', 'Origine B']);
  assert.equal(st.getItem('charly-spots-v1'), '[{"name":"tronqu', 'jamais écrasée au chargement');
  assert.equal(st.getItem('charly-spots-v1-backup'), '[{"name":"tronqu');
  assert.match(S.issue, /illisibles/);
}
// 3. Cas normaux inchangés : premier lancement, liste vide volontaire, liste valide.
{
  const st = fakeStorage(),
    S = spotData(st);
  assert.equal(S.load(seed).length, 2);
  assert.equal(JSON.parse(st.getItem('charly-spots-v1')).length, 2);
  assert.equal(S.issue, '');
  const empty = fakeStorage({ 'charly-spots-v1': '[]' });
  assert.equal(spotData(empty).load(seed).length, 0, 'tout supprimer reste possible');
  const ok = fakeStorage({ 'charly-spots-v1': JSON.stringify(mine.slice(0, 2)) }),
    S2 = spotData(ok);
  assert.equal(S2.load(seed).length, 2);
  assert.equal(ok.getItem('charly-spots-v1-backup'), null);
  assert.equal(S2.issue, '');
}
// 4. Stockage plein : le cache météo (reconstructible) cède la place aux spots.
{
  const st = fakeStorage({ 'charly-weather-v2': 'x'.repeat(900) }, 1000),
    S = spotData(st);
  S.save([{ id: 'a', name: 'Spot', country: 'France', lat: 1, lon: 2, description: 'y'.repeat(200) }]);
  assert.equal(st.getItem('charly-weather-v2'), null);
  assert.equal(JSON.parse(st.getItem('charly-spots-v1'))[0].id, 'a');
}

// 5. Heure du téléphone (Paris) → heure du lieu.
const tc = vm.createContext({});
vm.runInContext(read('forecast-time.js') + '\nthis.F=ForecastTime;', tc);
const F = tc.F;
assert.equal(F.slot({ offset: 0 }, '2026-12-16', 14), '2026-12-16T13:00', 'Portugal en hiver : une heure de moins');
assert.equal(F.slot({ offset: 3600 }, '2026-12-16', 14), '2026-12-16T14:00', 'Espagne : identique');
assert.equal(F.slot({ offset: 0 }, '2026-12-16', 0), '2026-12-15T23:00', 'passage à la veille');
assert.equal(F.slot({ offset: 3600 }, '2026-07-16', 14), '2026-07-16T13:00', 'été : Paris UTC+2');
assert.equal(F.slot({}, '2026-12-16', 14), '2026-12-16T14:00', 'ancienne prévision sans décalage : comportement 3.4');
assert.equal(F.localLabel({ offset: 0 }, '2026-12-16', 14), '13:00');
assert.equal(F.localLabel({ offset: 3600 }, '2026-12-16', 14), null);
const times = Array.from(
  { length: 48 },
  (_, i) => '2026-12-' + (16 + Math.floor(i / 24)) + 'T' + String(i % 24).padStart(2, '0') + ':00'
);
assert.equal(F.hourIndex({ offset: 0, hourly: { time: times } }, '2026-12-16', 14), 13);
assert.equal(F.hourIndex({ offset: 0, hourly: { time: times } }, '2026-12-16', 0), -1, 'créneau hors prévision');

// 6. « Je bouge ou je reste ? » (3.8, remplace l'indice 3.4) : la fenêtre de la journée suit l'heure du téléphone.
const sc = vm.createContext({});
vm.runInContext(
  read('i18n.js') +
    '\n' +
    read('locales/fr.js') +
    '\n' +
    read('forecast-time.js') +
    '\n' +
    read('move-score.js') +
    '\nthis.M=CharlyMove;this.F=ForecastTime;',
  sc
);
const day = '2026-12-16',
  temps = Array.from({ length: 24 }, (_, i) => i); // température = heure locale, pour lire le créneau utilisé
const data = {
  offset: 0,
  hourly: {
    time: temps.map(i => day + 'T' + String(i).padStart(2, '0') + ':00'),
    temperature_2m: temps,
    wind_gusts_10m: Array(24).fill(10),
    precipitation: Array(24).fill(0),
    precipitation_probability: Array(24).fill(0),
    weather_code: Array(24).fill(0),
    cloud_cover: Array(24).fill(0),
    is_day: Array(24).fill(1)
  }
};
const w = sc.M.stats(data, day, 14, 'sun', 22, sc.F.hourIndex);
assert.equal(w.hours, 6, '14 h → 20 h heure du téléphone');
assert.equal(w.tMax, 18, '19:00 à Paris = 18:00 au Portugal');
console.log('robustness-3.5: ok');
