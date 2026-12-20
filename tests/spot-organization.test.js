'use strict';
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  path = require('node:path');
const data = new Map(),
  ctx = vm.createContext({ localStorage: { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) } });
const source = name => fs.readFileSync(path.join(__dirname, '../app/src/main/assets', name), 'utf8');
vm.runInContext(source('i18n.js') + source('locales/fr.js') + source('spot-data.js') + '\nthis.S=SpotData;', ctx);
const S = ctx.S,
  old = { id: 'old', name: 'A', country: 'France', lat: 42, lon: 2, description: '<test>' };
data.set('charly-spots-v1', JSON.stringify([old]));
let a = S.load([]);
assert.equal(a.length, 1);
assert.equal(a[0].id, 'old');
assert.equal(a[0].favorite, false);
assert.equal(a[0].avoid, false);
assert.equal(a[0].category, '');
assert.equal(a[0].lists.length, 0);
a[0] = S.normalize(
  { ...a[0], favorite: true, avoid: true, category: 'Nature', lists: ['Hiver', 'Hiver', ' Week-end '] },
  'old'
);
S.save(a);
a = S.load([]);
assert.equal(a[0].favorite, true);
assert.equal(a[0].avoid, true);
assert.equal(a[0].category, 'Nature');
assert.equal(a[0].lists.join(','), 'Hiver,Week-end');
const xml = S.exportGPX(a);
assert(xml.includes('<charly:favorite>true</charly:favorite>'));
assert(xml.includes('<charly:avoid>true</charly:avoid>'));
assert(xml.includes('<charly:category>Nature</charly:category>'));
assert(xml.includes('<charly:list>Hiver</charly:list>'));
assert(xml.includes('&lt;test&gt;'));
data.clear();
vm.runInContext(
  fs.readFileSync(path.join(__dirname, 'fixtures/demo-spots.js'), 'utf8') + '\nthis.seed=destinations;',
  ctx
);
assert.equal(S.load(ctx.seed).length, 24);
console.log('OK — migration des spots, favoris, catégories, listes, GPX et spots d’origine');
