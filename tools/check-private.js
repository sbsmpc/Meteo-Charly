#!/usr/bin/env node
'use strict';
/* Garde-fou : aucun spot personnel ne doit apparaître dans la version publique.

   Les spots personnels ne sont jamais copiés dans le dépôt public. Seules leurs empreintes y figurent
   (tools/private-fingerprints.json) : HMAC-SHA256 des noms, descriptions et coordonnées, calculées avec
   une clé secrète. Sans la clé, les empreintes ne révèlent rien ; avec la clé (secret GitHub
   CHARLY_PRIVATE_KEY, ou fichier local), le script recalcule l'empreinte de chaque suite de mots et de
   chaque couple de coordonnées des fichiers du dépôt et échoue au moindre recoupement.

   node tools/check-private.js                 vérifie le dépôt (destinations.js exclu en version privée)
   node tools/check-private.js --public        + destinations.js doit être la liste vide ; clé obligatoire
   node tools/check-private.js --public --fork  idem, mais tolère l'absence de clé (pull request venue d'un
                                                fork : GitHub n'y transmet pas les secrets)
   node tools/check-private.js --build FICHIER  recalcule les empreintes depuis les spots personnels

   Clé : variable CHARLY_PRIVATE_KEY, sinon fichier indiqué par CHARLY_PRIVATE_KEY_FILE,
   sinon private/charly-private-key (version privée uniquement, jamais exporté). */
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const PRINTS = path.join(ROOT, 'tools/private-fingerprints.json');
// Coïncidences vérifiées à la main (données publiques proches d'un spot) : « fichier empreinte ».
const ALLOW = path.join(ROOT, 'tools/private-allow.txt');
const OWN = 'app/src/main/assets/destinations.js';
const EMPTY = 'const destinations = [];';
const SKIP = [
  /^\.git\//,
  /^node_modules\//,
  /^dist\//,
  /^build\//,
  /^tests\/visual\/out\//,
  /^private\//,
  /(^|\/)vendor\//
];
const SKIP_FILES = new Set(['package-lock.json', 'tools/private-fingerprints.json']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|mp4|webm|zip|jar|apk|aab|keystore|jks|ttf|otf|woff2?|pbf|pdf)$/i;

const args = process.argv.slice(2);
const flag = f => args.includes(f);

function key() {
  if (process.env.CHARLY_PRIVATE_KEY) return process.env.CHARLY_PRIVATE_KEY.trim();
  const file = process.env.CHARLY_PRIVATE_KEY_FILE || path.join(ROOT, 'private/charly-private-key');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null;
}
const mac = (k, s) => crypto.createHmac('sha256', k).update(s).digest('hex').slice(0, 24);
const norm = s =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const coord = (a, b, d) => 'c' + d + ':' + (+a).toFixed(d) + ',' + (+b).toFixed(d);

function files() {
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir ? dir + '/' + e.name : e.name;
      if (SKIP.some(r => r.test(rel + (e.isDirectory() ? '/' : '')))) continue;
      if (e.isDirectory()) walk(rel);
      else if (!BINARY.test(e.name) && !SKIP_FILES.has(rel)) out.push(rel);
    }
  })('');
  return out;
}
function read(rel) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  return buf.includes(0) ? null : buf.toString('utf8');
}

// Suites de mots (longueurs utiles seulement) et couples de nombres décimaux consécutifs, avec leur ligne.
function* candidates(text, lengths) {
  const lines = text.split('\n');
  const words = [];
  lines.forEach((l, i) => {
    for (const w of norm(l).split(' ')) if (w) words.push([w, i + 1]);
  });
  for (const n of lengths)
    for (let i = 0; i + n <= words.length; i++)
      yield {
        kind: 'name',
        value: words
          .slice(i, i + n)
          .map(w => w[0])
          .join(' '),
        line: words[i][1]
      };
  const nums = [];
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/-?\d{1,3}\.\d{3,}/g)) nums.push([m[0], i + 1]);
  });
  for (let i = 0; i + 1 < nums.length; i++)
    for (const [a, b] of [
      [nums[i][0], nums[i + 1][0]],
      [nums[i + 1][0], nums[i][0]]
    ])
      for (const d of [3, 4]) yield { kind: 'coord', value: coord(a, b, d), line: nums[i][1] };
}

function build(source, k) {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(source, 'utf8') + ';this.d = destinations;', ctx);
  const spots = ctx.d;
  // Noms et descriptions de deux mots au moins, ou avec un chiffre (adresses) : un nom de ville seul
  // (« Porto ») n'a rien de personnel et créerait de fausses alertes.
  const texts = new Set();
  for (const d of spots)
    for (const t of [d.name, d.description]) {
      const v = norm(t || '');
      if (v.length >= 6 && (v.includes(' ') || /\d/.test(v)) && !/^\d+ \d+ \d+ \d+ [nsew]/.test(v)) texts.add(v);
    }
  // Les textes déjà présents dans le dépôt actuel sont génériques (« aire de camping car ») : écartés.
  const lengths = [...new Set([...texts].map(t => t.split(' ').length))];
  const present = new Set();
  for (const f of files()) {
    if (f === OWN) continue;
    const t = read(f);
    if (t) for (const c of candidates(t, lengths)) if (c.kind === 'name' && texts.has(c.value)) present.add(c.value);
  }
  const names = [...texts].filter(t => !present.has(t)).map(t => mac(k, t));
  const coords = new Set();
  for (const d of spots) for (const dec of [3, 4]) coords.add(mac(k, coord(d.lat, d.lon, dec)));
  const out = {
    about: 'Empreintes HMAC des spots personnels (voir tools/check-private.js). Ne révèlent rien sans la clé.',
    spots: spots.length,
    lengths: [...new Set([...texts].filter(t => !present.has(t)).map(t => t.split(' ').length))].sort((a, b) => a - b),
    names: names.sort(),
    coords: [...coords].sort()
  };
  fs.writeFileSync(PRINTS, JSON.stringify(out, null, 1) + '\n');
  console.log(
    'Empreintes : ' +
      spots.length +
      ' spots, ' +
      names.length +
      ' noms ou descriptions, ' +
      out.coords.length +
      ' positions (' +
      present.size +
      ' textes génériques écartés).'
  );
}

function check(k) {
  const prints = JSON.parse(fs.readFileSync(PRINTS, 'utf8'));
  const names = new Set(prints.names),
    coords = new Set(prints.coords);
  const allowed = new Set(
    fs.existsSync(ALLOW)
      ? fs
          .readFileSync(ALLOW, 'utf8')
          .split('\n')
          .map(l => l.replace(/#.*/, '').trim())
          .filter(Boolean)
      : []
  );
  const found = [];
  for (const f of files()) {
    if (f === OWN && !flag('--public')) continue; // version privée : le seul fichier autorisé à les contenir
    const t = read(f);
    if (!t) continue;
    for (const c of candidates(t, prints.lengths)) {
      const h = mac(k, c.value);
      if ((c.kind === 'name' ? names.has(h) : coords.has(h)) && !allowed.has(f + ' ' + h))
        found.push(f + ':' + c.line + ' (' + (c.kind === 'name' ? 'nom' : 'position') + ', ' + h + ')');
    }
  }
  return [...new Set(found)];
}

const k = key();
if (flag('--build')) {
  const src = args[args.indexOf('--build') + 1];
  if (!k || !src) {
    console.error('Usage : CHARLY_PRIVATE_KEY=… node tools/check-private.js --build chemin/destinations.js');
    process.exit(2);
  }
  build(path.resolve(src), k);
  process.exit(0);
}
let failed = false;
if (flag('--public')) {
  const own = fs.existsSync(path.join(ROOT, OWN)) ? fs.readFileSync(path.join(ROOT, OWN), 'utf8') : null;
  if (own === null || own.replace(/\/\/[^\n]*\n/g, '').trim() !== EMPTY) {
    console.error('✗ ' + OWN + ' doit contenir uniquement « ' + EMPTY + ' » en version publique.');
    failed = true;
  }
}
if (!k) {
  if (flag('--public') && !flag('--fork')) {
    console.error('✗ Clé absente : ajoute le secret CHARLY_PRIVATE_KEY au dépôt (Settings → Secrets → Actions).');
    process.exit(1);
  }
  console.log(
    'Garde-fou spots personnels : clé absente, vérification des empreintes sautée' +
      (flag('--fork') ? ' (fork ; elle sera refaite sur main après fusion).' : '.')
  );
  process.exit(failed ? 1 : 0);
}
const found = check(k);
if (found.length) {
  console.error('✗ Spots personnels détectés — publication bloquée :\n  ' + found.join('\n  '));
  failed = true;
}
if (failed) process.exit(1);
console.log('✓ Aucun spot personnel dans le dépôt.');
