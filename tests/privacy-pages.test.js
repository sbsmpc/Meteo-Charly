'use strict';
// #43 : les pages web de confidentialité (docs/, GitHub Pages) suivent PRIVACY.md et PRIVACY.en.md.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const r = spawnSync(process.execPath, [path.join(root, 'tools/privacy-pages.js'), '--check'], { encoding: 'utf8' });
assert.equal(r.status, 0, r.stderr);
const { render } = require('../tools/privacy-pages.js');
const t = render('# T\n\n_à jour_\n\n| A | B |\n|---|---|\n| [x](PRIVACY.en.md) | **y** <b> |\n\n- un\n- deux\n');
assert.equal(t.title, 'T');
assert.match(t.body, /<em>à jour<\/em>/);
assert.match(t.body, /<td><a href="privacy-en.html">x<\/a><\/td><td><strong>y<\/strong> &lt;b&gt;<\/td>/);
assert.match(t.body, /<ul>\n<li>un<\/li>\n<li>deux<\/li>\n<\/ul>/);
// Les deux versions couvrent les mêmes sections et les mêmes services.
const sections = f => (fs.readFileSync(path.join(root, f), 'utf8').match(/^## /gm) || []).length,
  rows = f => (fs.readFileSync(path.join(root, f), 'utf8').match(/^\| \[/gm) || []).length;
assert.equal(sections('PRIVACY.en.md'), sections('PRIVACY.md'), 'mêmes sections en anglais');
assert.equal(rows('PRIVACY.en.md'), rows('PRIVACY.md'), 'mêmes services en anglais');
for (const f of ['privacy.html', 'privacy-en.html', 'icon.svg', '.nojekyll'])
  assert.ok(fs.existsSync(path.join(root, 'docs', f)), f);
console.log('Pages de confidentialité : à jour, rendu, versions fr/en alignées OK');
