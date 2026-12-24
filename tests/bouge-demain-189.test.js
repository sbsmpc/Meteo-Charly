'use strict';
// #189 : « Bouge demain ! ». Le calcul Java (MoveHint, tâche Android du soir) doit rendre le même verdict que Bouger
// (move-score.js, plan pour demain, envie « meilleur temps ») sur les mêmes prévisions : 400 situations tirées au
// hasard (graine fixe), plus la fenêtre du soir (de l'heure choisie à 22 h, une fois par jour).
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  vm = require('node:vm'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const assets = path.join(__dirname, '../app/src/main/assets'),
  java = path.join(__dirname, '../app/src/main/java/fr/meteoch/charly');
const read = f => fs.readFileSync(path.join(assets, f), 'utf8');
const ctx = {};
vm.runInNewContext(
  read('i18n.js') + '\n' + read('locales/fr.js') + '\n' + read('move-score.js') + ';this.M = CharlyMove;',
  ctx
);
const M = ctx.M;

// Graine fixe : les mêmes situations à chaque fois.
let seed = 189;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
function day() {
  const kind = pick(['sun', 'rain', 'cloud', 'mixed', 'wind']),
    base = 8 + rnd() * 22,
    d = { t: [], gust: [], prob: [], rain: [], cloud: [], code: [], isDay: [] };
  for (let h = 0; h < 24; h++) {
    const wet = kind === 'rain' || (kind === 'mixed' && rnd() < 0.4);
    d.t.push(Math.round((base + (h > 7 && h < 19 ? 5 : 0) + rnd() * 3) * 10) / 10);
    d.gust.push(Math.round(kind === 'wind' ? 30 + rnd() * 50 : 5 + rnd() * 30));
    d.prob.push(wet ? 60 + Math.round(rnd() * 40) : Math.round(rnd() * 30));
    d.rain.push(wet ? Math.round(rnd() * 30) / 10 : 0);
    d.cloud.push(
      kind === 'sun' ? Math.round(rnd() * 20) : kind === 'cloud' ? 70 + Math.round(rnd() * 30) : Math.round(rnd() * 100)
    );
    d.code.push(wet ? pick([61, 63, 80]) : pick([0, 1, 2, 3]));
    d.isDay.push(h >= 8 && h <= 18 ? 1 : 0);
  }
  if (rnd() < 0.04) d.t[12] = null; // une donnée manquante
  return d;
}
const asJs = d => ({
  hourly: {
    time: d.t.map((_, h) => 'T' + h),
    temperature_2m: d.t,
    wind_gusts_10m: d.gust,
    precipitation_probability: d.prob,
    precipitation: d.rain,
    cloud_cover: d.cloud,
    weather_code: d.code,
    is_day: d.isDay
  }
});
const asText = d =>
  ['t', 'gust', 'prob', 'rain', 'cloud', 'code', 'isDay']
    .map(k => d[k].map(v => (v == null ? 'x' : v)).join(' '))
    .join('\n');

const cases = [],
  lines = [];
for (let c = 0; c < 400; c++) {
  const lat = 42 + rnd() * 4,
    lon = 1 + rnd() * 5,
    ideal = 14 + Math.round(rnd() * 14),
    wind = pick(['low', 'normal', 'high']),
    here = day(),
    spots = [];
  const n = 1 + Math.floor(rnd() * 8);
  for (let i = 0; i < n; i++) {
    const km = pick([1, 10, 30, 60, 100, 150, 220, 400]) * (0.8 + rnd() * 0.4),
      a = rnd() * 2 * Math.PI;
    spots.push({
      d: {
        id: 's' + i,
        name: 's' + i,
        lat: lat + (km / 111) * Math.cos(a),
        lon: lon + (km / 81) * Math.sin(a),
        aire: rnd() < 0.3
      },
      day: day()
    });
  }
  cases.push({ lat, lon, ideal, wind, here, spots });
  lines.push(`S ${ideal} ${wind} ${lat} ${lon} ${n}`, asText(here));
  for (const s of spots) lines.push(`P ${s.d.id} ${s.d.aire ? 1 : 0} ${s.d.lat} ${s.d.lon}`, asText(s.day));
}

// Java : compile MoveHint et le lecteur de test, puis rend un verdict par situation.
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'movehint-'));
execFileSync('javac', ['-d', out, path.join(java, 'MoveHint.java'), path.join(__dirname, 'java/MoveHintCheck.java')], {
  stdio: ['ignore', 'ignore', 'inherit']
});
const res = execFileSync('java', ['-cp', out, 'fr.meteoch.charly.MoveHintCheck'], {
  input: lines.join('\n') + '\n\n',
  encoding: 'utf8',
  stdio: ['pipe', 'pipe', 'ignore']
})
  .trim()
  .split('\n');
fs.rmSync(out, { recursive: true, force: true });
assert.equal(res.pop(), 'true false true false false true', 'fenêtre du soir : 19 h à 22 h, une fois par jour');
assert.equal(res.length, cases.length);

let moves = 0;
cases.forEach((c, i) => {
  M.setWind(c.wind);
  const p = M.plan({
    here: { data: asJs(c.here) },
    spots: c.spots.map(s => ({ d: s.d, data: asJs(s.day), km: M.distance({ lat: c.lat, lon: c.lon }, s.d) })),
    date: '2026-12-25',
    today: false,
    now: 19,
    want: 'sun',
    ideal: c.ideal,
    hourIndex: (data, date, h) => h
  });
  const js = p.error
    ? 'error'
    : (p.verdict === 'move' ? `move ${p.best.d.id} ${p.best.gain.toFixed(4)}` : 'stay - -') + ' ' + p.compared;
  if (p.verdict === 'move') moves++;
  // Même verdict, même spot, même nombre comparé ; le gain à 0,001 près (arrondis Java / JavaScript).
  const [v1, id1, g1, n1] = res[i].split(' '),
    [v2, id2, g2, n2] = js.split(' ');
  assert.deepEqual([v1, id1, n1], [v2, id2, n2], 'situation ' + i + ' : ' + res[i] + ' ≠ ' + js);
  if (v1 === 'move') assert.ok(Math.abs(+g1 - +g2) < 1e-3, 'situation ' + i + ' : gain ' + g1 + ' ≠ ' + g2);
});
M.setWind('normal');
assert.ok(moves > 40 && moves < 360, 'des « Bouge ! » et des « Reste. » : ' + moves);
console.log(
  `Bouge demain (#189) : Java = JavaScript sur ${cases.length} situations (${moves} « Bouge ! »), fenêtre du soir OK`
);
