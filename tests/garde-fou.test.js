'use strict';
// 3.8.2 : aucun spot personnel hors de destinations.js (empreintes, voir tools/check-private.js).
// Sans la clé (dépôt public cloné sans le secret), la vérification est sautée ici ; la CI, elle, l'exige.
const { execFileSync } = require('node:child_process'),
  path = require('node:path');
const out = execFileSync(process.execPath, [path.join(__dirname, '../tools/check-private.js')], { encoding: 'utf8' });
console.log(out.trim());
