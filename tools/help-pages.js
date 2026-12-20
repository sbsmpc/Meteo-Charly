'use strict';
// #80 : mode d'emploi illustré, tiré de HELP.md (fr) et HELP.en.md (en). La même page sert à deux endroits :
//   - dans l'app (app/src/main/assets/aide.html, aide-en.html), consultable hors connexion, ouverte par Plus › Aide ;
//   - en ligne sur GitHub Pages (docs/aide.html, docs/aide-en.html) : https://sbsmpc.github.io/Meteo-Charly/aide.html
// Les captures (aide/*.jpg) sont faites par tools/help-screenshots.js et copiées aux deux endroits.
//   node tools/help-pages.js           → écrit les quatre pages
//   node tools/help-pages.js --check   → échoue si une page ne correspond plus à son fichier Markdown
const fs = require('node:fs'),
  path = require('node:path');
const root = path.resolve(__dirname, '..');
const DIRS = ['app/src/main/assets', 'docs'];
const PAGES = [
  { md: 'HELP.md', html: 'aide.html', lang: 'fr', other: 'aide-en.html', otherLabel: 'English', toc: 'Sommaire' },
  { md: 'HELP.en.md', html: 'aide-en.html', lang: 'en', other: 'aide.html', otherLabel: 'Français', toc: 'Contents' }
];

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Texte en ligne : **gras**, [lien](url). Un lien externe s'ouvre dans le navigateur (l'app le confie à Android). */
function inline(text) {
  return esc(text)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) =>
      /^https?:/.test(url)
        ? '<a href="' + url + '" target="_blank" rel="noopener">' + label + '</a>'
        : '<a href="' + url + '">' + label + '</a>'
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

/** Sous-ensemble de Markdown de HELP.md : titres avec {#ancre}, paragraphes, listes, image seule, encadré « > ». */
function render(md) {
  const out = [],
    toc = [],
    images = [],
    lines = md.replace(/\r/g, '').split('\n');
  let title = '',
    open = false; // une <section> par titre de niveau 2
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) {
      i++;
      continue;
    }
    let m;
    if ((m = /^(#{1,3}) (.*?)(?: \{#([a-z0-9-]+)\})?$/.exec(l))) {
      const n = m[1].length,
        id = m[3] ? ' id="' + m[3] + '"' : '';
      if (n === 1) {
        title = m[2];
        out.push('<h1>' + inline(m[2]) + '</h1>');
      } else {
        if (n === 2) {
          if (open) out.push('</section>');
          out.push('<section' + id + '>');
          open = true;
          if (m[3]) toc.push([m[3], m[2]]);
          out.push('<h2>' + inline(m[2]) + '</h2>');
        } else out.push('<h3' + id + '>' + inline(m[2]) + '</h3>');
      }
      i++;
    } else if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(l))) {
      images.push(m[2]);
      out.push(
        '<figure><img src="' + esc(m[2]) + '" alt="' + esc(m[1]) + '" loading="lazy" width="390" height="800"></figure>'
      );
      i++;
    } else if (l.startsWith('> ')) {
      const para = [];
      while (i < lines.length && lines[i].startsWith('> ')) para.push(lines[i++].slice(2));
      out.push('<p class="tip">' + inline(para.join(' ')) + '</p>');
    } else if (/^\d+\. /.test(l)) {
      out.push('<ol>');
      while (i < lines.length && /^\d+\. /.test(lines[i]))
        out.push('<li>' + inline(lines[i++].replace(/^\d+\. /, '')) + '</li>');
      out.push('</ol>');
    } else if (l.startsWith('- ')) {
      out.push('<ul>');
      while (i < lines.length && lines[i].startsWith('- ')) out.push('<li>' + inline(lines[i++].slice(2)) + '</li>');
      out.push('</ul>');
    } else {
      const para = [];
      while (i < lines.length && lines[i].trim() && !/^(#|- |> |!\[|\d+\. )/.test(lines[i])) para.push(lines[i++]);
      out.push('<p>' + inline(para.join(' ')) + '</p>');
    }
  }
  if (open) out.push('</section>');
  return { title, body: out.join('\n'), toc, images };
}

function page(p) {
  const { title, body, toc } = render(fs.readFileSync(path.join(root, p.md), 'utf8'));
  const h1end = body.indexOf('</h1>') + 5,
    intro = body.indexOf('<section'),
    nav =
      '<nav class="toc" aria-label="' +
      p.toc +
      '"><strong>' +
      p.toc +
      '</strong><ol>' +
      toc.map(([id, t]) => '<li><a href="#' + id + '">' + inline(t) + '</a></li>').join('') +
      '</ol></nav>';
  return `<!DOCTYPE html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="alternate" hreflang="${p.lang === 'fr' ? 'en' : 'fr'}" href="${p.other}">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<script>
// Dans l'app, l'aide suit le thème choisi (Plus › Apparence) ; en ligne, celui du téléphone ou de l'ordinateur.
try {
  const t = JSON.parse(localStorage.getItem('charly-theme') || '"auto"');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch {}
</script>
<style>
:root{color-scheme:light dark;--ink:#163e65;--muted:#50718b;--bg:#f4f9fd;--card:#fff;--line:#d6e6f2;--link:#105282;--tip:#fff6dd;--tipline:#f2c94c}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--ink:#eef8ff;--muted:#b2cee3;--bg:#0c1f33;--card:#142b46;--line:#284a6b;--link:#76c9f0;--tip:#2b2a1c;--tipline:#a68b2c}}
:root[data-theme=dark]{color-scheme:dark;--ink:#eef8ff;--muted:#b2cee3;--bg:#0c1f33;--card:#142b46;--line:#284a6b;--link:#76c9f0;--tip:#2b2a1c;--tipline:#a68b2c}
:root[data-theme=light]{color-scheme:light}
body{margin:0;background:var(--bg);color:var(--ink);font:18px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:720px;margin:0 auto;padding:20px 18px 56px}
header{display:flex;align-items:center;gap:12px}
header img{border-radius:12px}
header .lang{margin-left:auto;font-size:16px}
h1{font-size:30px;line-height:1.2;margin:18px 0 10px}
h2{font-size:25px;line-height:1.25;margin:0 0 12px}
h3{font-size:20px;margin:26px 0 8px}
section{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:18px 18px 8px;margin:22px 0;scroll-margin-top:12px}
h3{scroll-margin-top:12px}
li{margin:6px 0}
a{color:var(--link)}
strong{font-weight:750}
figure{margin:14px auto;max-width:300px}
figure img{display:block;width:100%;height:auto;border-radius:22px;border:1px solid var(--line);box-shadow:0 6px 20px #0002}
.tip{background:var(--tip);border-left:5px solid var(--tipline);border-radius:12px;padding:10px 14px}
.toc{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:14px 18px;margin:18px 0}
.toc ol{margin:8px 0 0;padding-left:0;list-style:none;display:grid;gap:2px}
.toc a{display:block;padding:8px 4px;text-decoration:none;font-weight:650;border-bottom:1px solid var(--line)}
.toc li:last-child a{border-bottom:0}
.top{display:inline-block;margin-top:12px;font-size:16px}
</style>
</head>
<body>
<main id="haut">
<header><img src="icon.svg" alt="" width="44" height="44"><strong>Météo Charly</strong><a class="lang" href="${p.other}" hreflang="${p.lang === 'fr' ? 'en' : 'fr'}">${p.otherLabel}</a></header>
${body.slice(0, h1end)}
${body.slice(h1end, intro).trim()}
${nav}
${body.slice(intro)}
<a class="top" href="#haut">↑ ${p.lang === 'fr' ? 'Haut de la page' : 'Back to top'}</a>
</main>
</body>
</html>
`;
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  const stale = [];
  for (const p of PAGES) {
    const html = page(p);
    for (const dir of DIRS) {
      const file = path.join(root, dir, p.html);
      if (check) {
        if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) stale.push(dir + '/' + p.html);
      } else fs.writeFileSync(file, html);
    }
  }
  if (stale.length) {
    console.error(stale.join(', ') + ' : pas à jour. Lancer « node tools/help-pages.js ».');
    process.exitCode = 1;
  } else console.log(check ? 'Pages d’aide à jour.' : '✓ Pages d’aide écrites (app et docs).');
}
module.exports = { render, page, PAGES, DIRS };
