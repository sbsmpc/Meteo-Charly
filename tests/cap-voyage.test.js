'use strict';
// #26 : cap du voyage (heading.js), sans navigateur.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const ctx = {};
vm.runInNewContext(
  ['i18n.js', 'locales/fr.js', 'heading.js']
    .map(f => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', f), 'utf8'))
    .join('\n') + ';this.C = CharlyHeading;',
  ctx
);
const C = ctx.C,
  H = 36e5,
  D = 24 * H,
  now = Date.UTC(2026, 9, 20, 18);

// Caps de base.
assert.ok(Math.abs(C.bearing({ lat: 45, lon: 3 }, { lat: 44, lon: 3 }) - 180) < 0.01, 'plein sud');
assert.ok(Math.abs(C.bearing({ lat: 45, lon: 3 }, { lat: 45, lon: 4 }) - 90) < 1, 'plein est');
assert.equal(C.gap(350, 10), 20);

// Descente vers le sud sur trois jours : Lyon → Valence → Montpellier.
let t = [];
t = C.add(t, 45.76, 4.84, now - 3 * D);
t = C.add(t, 44.93, 4.89, now - 2 * D);
t = C.add(t, 43.61, 3.88, now - 1 * D);
const h = C.compute(t, now);
assert.ok(h, 'un cap');
assert.equal(h.name, 'sud');
assert.equal(h.arrow, '↓');
assert.ok(h.km > 200 && h.km < 270, h.km + ' km');

// Un point à moins d'1 km du précédent, moins de 6 h après : il le remplace.
const same = C.add(t, 43.6105, 3.8805, now - D + 2 * H);
assert.equal(same.length, 3);
assert.equal(same[2].t, now - D + 2 * H);
// Plus de 14 jours : oublié. Coordonnées arrondies (~10 m).
const old = C.add([{ lat: 50, lon: 2, t: now - 15 * D, kind: 'gps' }], 43.123456, 3.987654, now);
assert.deepEqual(JSON.parse(JSON.stringify(old)), [{ lat: 43.1235, lon: 3.9877, t: now, kind: 'gps' }]);

// Pas de cap : trop peu bougé, ou une boucle (aller-retour), ou des points de plus d'une semaine.
assert.equal(C.compute(C.add(C.add([], 43.6, 3.9, now - D), 43.8, 3.9, now), now), null, '22 km seulement');
let loop = [];
loop = C.add(loop, 43.6, 3.9, now - 4 * D);
loop = C.add(loop, 44.6, 3.9, now - 3 * D); // 110 km au nord
loop = C.add(loop, 43.7, 4.2, now - D); // et retour
assert.equal(C.compute(loop, now), null, 'une boucle n’est pas un cap');
assert.equal(C.compute(t, now + 8 * D), null, 'trace trop vieille');

// Une destination « Y aller » compte comme point le plus récent.
const goal = C.add(C.add([], 43.6, 3.9, now - 2 * H), 42.7, 2.9, now, 'goal');
assert.equal(C.compute(goal, now).name, 'sud-ouest');

// Bonus de classement depuis Montpellier, cap au sud.
const here = { lat: 43.61, lon: 3.88 };
const b = (lat, lon) => JSON.parse(JSON.stringify(C.bias(h, here, { lat, lon })));
assert.deepEqual(b(43.3, 3.88), { points: 8, side: 'ahead' }, 'au sud : devant');
assert.deepEqual(b(43.4, 3.6), { points: 8, side: 'ahead' }, 'sud-ouest proche du cap');
assert.deepEqual(b(43.7, 3.5), { points: 0, side: null }, 'à l’ouest-nord-ouest : sur le côté');
assert.deepEqual(b(44, 3.88), { points: -8, side: 'behind' }, 'au nord : derrière');
assert.deepEqual(b(43.62, 3.89), { points: 0, side: null }, 'tout près : pas de direction');
assert.deepEqual(JSON.parse(JSON.stringify(C.bias(null, here, { lat: 43.3, lon: 3.88 }))), { points: 0, side: null });
console.log('Cap du voyage : OK');
