'use strict';
// Lance tous les tests : `npm test` (ou `npm test -- ui` pour filtrer par nom).
// Chromium : variable CHROMIUM, sinon /usr/bin/chromium, sinon le navigateur installé par `npx playwright install chromium`.
const { spawnSync } = require('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path');
const env = { ...process.env };
if (!env.CHROMIUM && !fs.existsSync('/usr/bin/chromium')) {
  try {
    env.CHROMIUM = require('playwright').chromium.executablePath();
  } catch {
    /* tests unitaires seulement */
  }
}
const filter = process.argv[2] || '';
const files = fs
  .readdirSync(__dirname)
  .filter(f => f.endsWith('.test.js') && f.includes(filter))
  .sort();
let failed = 0;
for (const f of files) {
  const t = Date.now(),
    r = spawnSync(process.execPath, [path.join(__dirname, f)], { env, encoding: 'utf8', timeout: 240000 });
  const ok = r.status === 0;
  console.log((ok ? '✓ ' : '✗ ') + f + ' (' + ((Date.now() - t) / 1000).toFixed(1) + ' s)');
  if (!ok) {
    failed++;
    console.log((r.stdout + r.stderr).split('\n').slice(-15).join('\n'));
  }
}
console.log(failed ? failed + ' test(s) en échec' : files.length + ' tests réussis');
process.exitCode = failed ? 1 : 0;
