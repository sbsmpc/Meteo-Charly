#!/usr/bin/env node
'use strict';
/* #82 : liens externes de l'app, de la fiche du Store et des documents publics. Échoue sur un lien mort (404, 410,
   domaine introuvable) ; un refus (403, 429), une erreur serveur ou un délai dépassé n'est qu'un avertissement,
   car beaucoup de sites rejettent les robots.

     node tools/check-links.js          # vérifie en ligne
     node tools/check-links.js --list   # liste seulement (aucun accès réseau)
*/
const fs = require('node:fs'),
  path = require('node:path');
const ROOT = path.resolve(__dirname, '..');

/** Fichiers lus : l'interface de l'app, la fiche du Store, les pages publiques. */
function sources() {
  const assets = path.join(ROOT, 'app/src/main/assets');
  const files = fs
    .readdirSync(assets)
    .filter(f => /\.(js|html)$/.test(f) && !/-data\.js$/.test(f))
    .map(f => path.join(assets, f));
  const fastlane = path.join(ROOT, 'fastlane/metadata/android');
  if (fs.existsSync(fastlane))
    for (const lang of fs.readdirSync(fastlane))
      for (const f of ['title.txt', 'short_description.txt', 'full_description.txt'])
        if (fs.existsSync(path.join(fastlane, lang, f))) files.push(path.join(fastlane, lang, f));
  for (const f of ['README.md', 'PRIVACY.md', 'PRIVACY.en.md', 'CHANGELOG.md'])
    if (fs.existsSync(path.join(ROOT, f))) files.push(path.join(ROOT, f));
  return files;
}

/** Adresses d'API, préfixes complétés à l'exécution, espaces de noms XML : pas des pages à ouvrir. */
const NOT_A_PAGE = [
  /[?=&]$/, // préfixe : la suite est ajoutée par le code (…?q=, …?mlat=)
  /\/api\b|\/v1\//, // points d'accès d'API, appelés avec des paramètres
  /^https?:\/\/[^/]*\.local\b/, // espace de noms (GPX)
  /^http:\/\/www\.topografix\.com\/GPX\//, // espace de noms GPX
  /^https:\/\/tiles\.openfreemap\.org\/styles\//, // style de carte (JSON), vérifié par l'app elle-même
  /^https:\/\/img\.shields\.io\// // badges du README
];

/** Toutes les URL complètes des sources, dédoublonnées, avec le premier fichier qui les cite. */
function collect(files = sources()) {
  const found = new Map();
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/https?:\/\/[^\s"'<>()`\\]+/g)) {
      const url = m[0].replace(/[.,;:!]+$/, '');
      if (/\$\{/.test(url)) continue; // gabarit
      if (!found.has(url)) found.set(url, path.relative(ROOT, f));
    }
  }
  return found;
}
const pages = found => [...found].filter(([u]) => !NOT_A_PAGE.some(r => r.test(u)));

/* Nos pages GitHub Pages sont publiées depuis docs/ à la fusion sur main : dans une PR, une nouvelle page n'est pas
   encore en ligne. On vérifie donc le fichier du dépôt, qui sera publié tel quel. */
const PAGES_URL = 'https://sbsmpc.github.io/Meteo-Charly/';
function ownPage(url) {
  const rel = decodeURI(new URL(url).pathname.slice('/Meteo-Charly/'.length)) || 'index.html';
  return fs.existsSync(path.join(ROOT, 'docs', rel))
    ? { ok: true, why: 'docs/' + rel }
    : { dead: true, why: 'docs/' + rel + ' absent du dépôt' };
}

async function check(url) {
  if (url.startsWith(PAGES_URL)) return ownPage(url);
  const ctl = new AbortController(),
    timer = setTimeout(() => ctl.abort(), 20000);
  try {
    let r = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: ctl.signal,
      headers: { 'user-agent': 'check-links' }
    });
    if (r.status === 405 || r.status === 501 || r.status === 403)
      r = await fetch(url, { redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': 'check-links' } });
    if (r.status === 404 || r.status === 410) return { dead: true, why: 'HTTP ' + r.status };
    if (r.status >= 400) return { warn: true, why: 'HTTP ' + r.status };
    return { ok: true, why: 'HTTP ' + r.status };
  } catch (e) {
    const code = e.cause?.code || e.name;
    if (code === 'ENOTFOUND') return { dead: true, why: 'domaine introuvable' };
    return { warn: true, why: code };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const list = pages(collect());
  if (process.argv.includes('--list')) {
    for (const [u, f] of list) console.log(u + '  (' + f + ')');
    return;
  }
  let dead = 0;
  for (const [u, f] of list) {
    const r = await check(u);
    if (r.dead) dead++;
    console.log((r.dead ? '✗ ' : r.warn ? '? ' : '✓ ') + u + '  ' + r.why + (r.ok ? '' : '  (' + f + ')'));
  }
  console.log(dead ? dead + ' lien(s) mort(s).' : '✓ Aucun lien mort (' + list.length + ' liens).');
  process.exitCode = dead ? 1 : 0;
}

module.exports = { collect, pages, sources, NOT_A_PAGE, check };
if (require.main === module) main();
