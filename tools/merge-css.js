'use strict';
// Fusionne prudemment les règles CSS répétées : `node tools/merge-css.js fichier.css`.
// Une règle B est fusionnée dans une règle A antérieure de même sélecteur et de même contexte (@media) seulement si
// aucune règle située entre A et B, quel que soit son contexte, ne déclare une propriété de la même famille qu'une
// propriété de B AVEC LA MÊME SPÉCIFICITÉ : entre spécificités différentes, l'ordre n'a pas d'effet sur la cascade.
// Les commentaires restent à leur place. Vérifier ensuite avec le banc de captures (tests/visual).
const fs = require('node:fs'),
  csstree = require('css-tree');
const file = process.argv[2],
  src = fs.readFileSync(file, 'utf8');

const families = {
  place: 'align',
  justify: 'align',
  align: 'align',
  'row-gap': 'gap',
  'column-gap': 'gap',
  'line-height': 'font'
};
function family(p) {
  if (p.startsWith('--')) return p;
  p = p.replace(/^-(webkit|moz|ms)-/, '');
  if (families[p]) return families[p];
  if (['top', 'right', 'bottom', 'left'].includes(p) || p.startsWith('inset')) return 'inset';
  const head = p.split('-')[0];
  return families[head] || head;
}

// Spécificité [id, classe, type] de chaque partie d'une liste de sélecteurs.
function specificity(part) {
  if (/:(is|where|has)\(/.test(part)) return '*'; // spécificité variable : traitée comme conflit possible
  let s = part.replace(/\[[^\]]*\]/g, '.attr').replace(/:not\(([^)]*)\)/g, ' $1');
  const n = re => {
    const m = s.match(re) || [];
    s = s.replace(re, ' ');
    return m.length;
  };
  const ids = n(/#[\w-]+/g),
    pe = n(/::[\w-]+(\([^)]*\))?/g),
    cls = n(/\.[\w-]+/g) + n(/:[\w-]+(\([^)]*\))?/g);
  const types = (s.match(/(^|[\s>+~(])[a-zA-Z][\w-]*/g) || []).length + pe;
  return ids + ',' + cls + ',' + types;
}
const specs = sel => new Set(sel.split(',').map(x => specificity(x.trim())));

// Éléments de premier niveau, dans l'ordre du fichier : commentaires, règles, blocs @media (avec leurs règles).
const comments = [];
const ast = csstree.parse(src, {
  positions: true,
  onComment: (value, loc) => comments.push({ value, offset: loc.start.offset })
});
const items = [];
let order = 0;
function ruleOf(node, context) {
  const decls = [];
  node.block.children.forEach(d => {
    if (d.type === 'Declaration')
      decls.push({ prop: d.property, value: csstree.generate(d.value).trim(), important: d.important });
  });
  return {
    type: 'rule',
    selector: csstree.generate(node.prelude),
    context,
    decls,
    order: order++,
    offset: node.loc.start.offset,
    dead: false
  };
}
ast.children.forEach(node => {
  if (node.type === 'Rule') items.push(ruleOf(node, ''));
  else if (node.type === 'Atrule' && node.name === 'media' && node.block) {
    const media = { type: 'media', query: csstree.generate(node.prelude), rules: [], offset: node.loc.start.offset };
    node.block.children.forEach(r => {
      if (r.type === 'Rule') media.rules.push(ruleOf(r, media.query));
      else throw Error('Contenu @media non géré');
    });
    items.push(media);
  } else items.push({ type: 'raw', text: csstree.generate(node), offset: node.loc.start.offset });
});
for (const c of comments) items.push({ type: 'comment', text: '/*' + c.value + '*/', offset: c.offset });
// Les commentaires situés dans un bloc @media restent dans ce bloc.
items.sort((a, b) => a.offset - b.offset);
for (const m of items.filter(x => x.type === 'media')) {
  const node = ast.children.toArray().find(n => n.loc && n.loc.start.offset === m.offset),
    end = node.loc.end.offset;
  for (const c of items.filter(x => x.type === 'comment' && x.offset > m.offset && x.offset < end)) {
    c.inMedia = m;
    m.rules.push({ type: 'comment', text: c.text, offset: c.offset });
    c.dead = true;
  }
  m.rules.sort((a, b) => a.offset - b.offset);
}
const rules = [];
for (const it of items) {
  if (it.type === 'rule') rules.push(it);
  else if (it.type === 'media') rules.push(...it.rules.filter(r => r.type === 'rule'));
}
rules.sort((a, b) => a.order - b.order);

let merged = 0;
for (let j = 0; j < rules.length; j++) {
  const b = rules[j];
  const fams = new Set(b.decls.map(d => family(d.prop))),
    bs = specs(b.selector);
  // Cible : la dernière règle vivante antérieure de même sélecteur et contexte, accessible sans traverser de conflit.
  for (let i = j - 1; i >= 0; i--) {
    const r = rules[i];
    if (r.dead) continue;
    if (r.selector === b.selector && r.context === b.context) {
      for (const d of b.decls) {
        const k = r.decls.findIndex(x => x.prop === d.prop);
        if (k >= 0) r.decls.splice(k, 1);
        r.decls.push(d);
      }
      b.dead = true;
      merged++;
      break;
    }
    const rs = specs(r.selector),
      same = rs.has('*') || bs.has('*') || [...rs].some(x => bs.has(x));
    if (same && r.decls.some(d => d.prop === 'all' || fams.has(family(d.prop)))) break; // conflit possible : on n'y touche pas
  }
}

const decl = d => d.prop + ':' + d.value + (d.important ? '!important' : '');
const print = r => r.selector + '{' + r.decls.map(decl).join(';') + '}';
let out = '';
for (const it of items) {
  if (it.dead) continue;
  if (it.type === 'comment' || it.type === 'raw') out += it.text + '\n';
  else if (it.type === 'rule') {
    if (!it.dead) out += print(it) + '\n';
  } else if (it.type === 'media') {
    const body = it.rules
      .filter(r => !(r.type === 'rule' && r.dead))
      .map(r => (r.type === 'comment' ? r.text : print(r)))
      .join('\n');
    if (it.rules.some(r => r.type === 'rule' && !r.dead)) out += '@media ' + it.query + '{\n' + body + '\n}\n';
  }
}
fs.writeFileSync(file, out);
console.log(merged + ' règles fusionnées');
