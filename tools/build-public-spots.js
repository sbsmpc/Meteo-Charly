#!/usr/bin/env node
'use strict';
/* Fabrique app/src/main/assets/public-spots.json : aires de camping-car, parkings autorisés aux camping-cars et
   aires de vidange d'Europe (et du Maghreb voisin), d'après OpenStreetMap via Postpass (Geofabrik).

   node tools/build-public-spots.js            reprend là où il s'est arrêté (progression dans build/)
   node tools/build-public-spots.js --fresh    repart de zéro

   Une requête à la fois, avec une pause : Postpass est un service gratuit. Un carré qui ne répond pas à temps
   est découpé en quatre. Les règles de lecture sont celles de l'appli (app/src/main/assets/aires-data.js).
   Données © contributeurs OpenStreetMap, licence ODbL 1.0 : le fichier produit reste sous ODbL. */
const fs = require('node:fs'),
  path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const D = require(path.join(ROOT, 'app/src/main/assets/aires-data.js'));
const OUT = path.join(ROOT, 'app/src/main/assets/public-spots.json');
const STATE = path.join(ROOT, 'build/public-spots-progress.json');
const AREA = [-32, 27, 45, 72]; // ouest, sud, est, nord : Açores, Canaries et Maroc compris
const START = 1.25, // côté des premiers carrés, en degrés
  MIN = 0.25,
  TIMEOUT = 20000,
  PAUSE = 1500;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function query(box) {
  const url = 'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: D.sql(box) });
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'user-agent': 'MeteoCharly-build/1.0' } });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return D.parse(await r.json());
  } finally {
    clearTimeout(t);
  }
}
function split(b) {
  const mx = (b[0] + b[2]) / 2,
    my = (b[1] + b[3]) / 2;
  return [
    [b[0], b[1], mx, my],
    [mx, b[1], b[2], my],
    [b[0], my, mx, b[3]],
    [mx, my, b[2], b[3]]
  ];
}

(async () => {
  let state = { todo: [], places: [] };
  if (!process.argv.includes('--fresh') && fs.existsSync(STATE)) state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  if (!state.todo.length && !state.places.length)
    for (let x = AREA[0]; x < AREA[2]; x += START)
      for (let y = AREA[1]; y < AREA[3]; y += START)
        state.todo.push([x, y, Math.min(x + START, AREA[2]), Math.min(y + START, AREA[3])]);
  // Une reprise peut contenir des carrés plus grands que START : on les découpe d'avance.
  state.todo = state.todo.flatMap(function cut(b) {
    return b[2] - b[0] > START ? split(b).flatMap(cut) : [b];
  });
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  let done = 0;
  // --finish : écrit le fichier avec ce qui est déjà récolté ; les carrés restants attendent la prochaine reprise.
  const finish = process.argv.includes('--finish');
  while (state.todo.length && !finish) {
    const box = state.todo.shift();
    try {
      const found = await query(box);
      state.places.push(...found);
      done++;
      console.log(
        `✓ ${box.map(v => v.toFixed(2)).join(',')} : ${found.length} lieux · ${state.todo.length} carrés restants`
      );
    } catch (e) {
      if (/HTTP (429|5\d\d)/.test(e.message)) {
        // Serveur saturé : découper n'aiderait pas, on attend et on réessaie le même carré.
        console.error(`⏸ ${e.message} : pause d'une minute`);
        state.todo.unshift(box);
        await sleep(60000);
      } else if (box[2] - box[0] <= MIN) {
        console.error(`✗ ${box.join(',')} : ${e.message} — nouvel essai plus tard`);
        state.todo.push(box);
        await sleep(30000);
      } else {
        console.log(`… ${box.map(v => v.toFixed(2)).join(',')} trop lent (${e.message}) : découpé en quatre`);
        state.todo.unshift(...split(box));
      }
    }
    fs.writeFileSync(STATE, JSON.stringify(state));
    await sleep(PAUSE);
  }
  const places = D.dedupe(state.places).sort((a, b) => a.lat - b.lat || a.lon - b.lon);
  const count = Object.fromEntries(D.KINDS.map(k => [k.id, places.filter(p => p.kind === k.id).length]));
  const doc = {
    version: 1,
    generated: new Date().toISOString().slice(0, 10),
    area: AREA,
    source: 'OpenStreetMap via Postpass (Geofabrik)',
    license: '© contributeurs OpenStreetMap · ODbL 1.0 · https://www.openstreetmap.org/copyright',
    count,
    pending: state.todo.length, // carrés non récoltés (0 = zone complète)
    rows: D.pack(places)
  };
  fs.writeFileSync(OUT, JSON.stringify(doc));
  console.log(
    `${places.length} lieux (${Object.entries(count)
      .map(([k, n]) => n + ' ' + k)
      .join(', ')}) · ${(fs.statSync(OUT).size / 1e6).toFixed(2)} Mo · ${done} requêtes`
  );
})();
