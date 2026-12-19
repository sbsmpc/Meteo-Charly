'use strict';
// #43 : pages web de la politique de confidentialité (GitHub Pages, dossier docs/), tirées de PRIVACY.md (fr) et
// PRIVACY.en.md (en). Google Play exige une URL publique.
//   node tools/privacy-pages.js           → écrit docs/privacy.html et docs/privacy-en.html
//   node tools/privacy-pages.js --check   → échoue si les pages ne correspondent plus aux fichiers Markdown
const fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '..');
const PAGES = [
  { md: 'PRIVACY.md', html: 'privacy.html', lang: 'fr', other: 'privacy-en.html', otherLabel: 'English' },
  { md: 'PRIVACY.en.md', html: 'privacy-en.html', lang: 'en', other: 'privacy.html', otherLabel: 'Français' }
];
const LINKS = { 'PRIVACY.md': 'privacy.html', 'PRIVACY.en.md': 'privacy-en.html' };

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Texte en ligne : **gras**, _italique_, [lien](url). */
function inline(text) {
  return esc(text)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const href = LINKS[url] || url,
        ext = /^https?:/.test(href) ? ' rel="noopener"' : '';
      return '<a href="' + href + '"' + ext + '>' + label + '</a>';
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,])/g, '$1<em>$2</em>');
}
/** Markdown du sous-ensemble utilisé par PRIVACY.md : titres, paragraphes, listes, tableaux. */
function render(md) {
  const out = [],
    lines = md.replace(/\r/g, '').split('\n');
  let title = '';
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    let m;
    if ((m = /^(#{1,3}) (.*)$/.exec(l))) {
      const n = m[1].length;
      if (n === 1) title = m[2];
      out.push('<h' + n + '>' + inline(m[2]) + '</h' + n + '>');
      i++;
    } else if (l.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = r =>
        r
          .replace(/^\||\|$/g, '')
          .split('|')
          .map(c => c.trim());
      const head = cells(rows[0]),
        body = rows.slice(2).map(cells);
      out.push(
        '<table>',
        '<thead><tr>' + head.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead>',
        '<tbody>',
        ...body.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>'),
        '</tbody>',
        '</table>'
      );
    } else if (l.startsWith('- ')) {
      out.push('<ul>');
      while (i < lines.length && lines[i].startsWith('- ')) out.push('<li>' + inline(lines[i++].slice(2)) + '</li>');
      out.push('</ul>');
    } else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#|\||- )/.test(lines[i])) para.push(lines[i++]);
      out.push('<p>' + inline(para.join(' ')) + '</p>');
    }
  }
  return { title, body: out.join('\n') };
}
function page(p) {
  const { title, body } = render(fs.readFileSync(path.join(root, p.md), 'utf8'));
  return `<!DOCTYPE html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Météo Charly</title>
<link rel="alternate" hreflang="${p.lang === 'fr' ? 'en' : 'fr'}" href="${p.other}">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<style>
:root{color-scheme:light dark;--ink:#163e65;--muted:#50718b;--bg:#f4f9fd;--card:#fff;--line:#d6e6f2;--link:#105282}
@media (prefers-color-scheme:dark){:root{--ink:#eef8ff;--muted:#b2cee3;--bg:#0c1f33;--card:#142b46;--line:#284a6b;--link:#76c9f0}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 18px 48px}
header{display:flex;align-items:center;gap:12px;margin-bottom:8px}
header img{border-radius:12px}
header .lang{margin-left:auto}
h1{font-size:30px;margin:8px 0}h2{font-size:21px;margin:28px 0 8px}
p,li{color:var(--ink)}em{color:var(--muted)}a{color:var(--link)}
table{width:100%;border-collapse:collapse;background:var(--card);font-size:14.5px;display:block;overflow-x:auto}
th,td{border:1px solid var(--line);padding:8px 10px;text-align:left;vertical-align:top}
</style>
</head>
<body>
<main>
<header><img src="icon.svg" alt="" width="44" height="44"><strong>Météo Charly</strong><a class="lang" href="${p.other}" hreflang="${p.lang === 'fr' ? 'en' : 'fr'}">${p.otherLabel}</a></header>
${body}
</main>
</body>
</html>
`;
}

const check = process.argv.includes('--check');
let stale = [];
for (const p of PAGES) {
  const file = path.join(root, 'docs', p.html),
    html = page(p);
  if (check) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) stale.push('docs/' + p.html);
  } else fs.writeFileSync(file, html);
}
if (!check) fs.copyFileSync(path.join(root, 'app/src/main/assets/icon.svg'), path.join(root, 'docs/icon.svg'));
if (stale.length) {
  console.error(stale.join(', ') + ' : pas à jour. Lancer « node tools/privacy-pages.js ».');
  process.exitCode = 1;
} else if (check) console.log('Pages de confidentialité à jour.');
module.exports = { render };
