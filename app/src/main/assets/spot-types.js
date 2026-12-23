'use strict';
/* #36 : un type (icône et couleur) pour chaque spot, déduit de sa catégorie, texte libre.
   Quelques familles reconnues par mots-clés ; une autre catégorie garde une couleur stable (tirée de son nom).
   Aussi : l'icône de carte (pastille colorée, emoji, € si payant, ★ si favori), dessinée à la demande. */
const SpotTypes = (() => {
  const TYPES = [
    { key: 'aire', emoji: '🚐', label: 'Aire', color: '#1678bb', words: ['aire', 'camping-car', 'camping car', 'ccv'] },
    { key: 'camping', emoji: '⛺', label: 'Camping', color: '#6b4fbb', words: ['camping'] },
    { key: 'parking', emoji: '🅿️', label: 'Parking', color: '#4f6d8a', words: ['parking', 'stationnement'] },
    {
      key: 'nature',
      emoji: '🌲',
      label: 'Nature',
      color: '#2f7d4a',
      words: ['nature', 'bivouac', 'foret', 'bois', 'lac', 'plage', 'montagne', 'riviere', 'crique', 'sauvage', 'col']
    },
    {
      key: 'visite',
      emoji: '🏛️',
      label: 'Visite',
      color: '#b2561b',
      words: ['visite', 'musee', 'ville', 'village', 'patrimoine', 'chateau', 'monument', 'tourisme', 'point de vue']
    },
    {
      key: 'service',
      emoji: '🔧',
      label: 'Service',
      color: '#0e7f86',
      words: ['service', 'eau', 'vidange', 'laverie', 'gaz', 'garage', 'courses', 'magasin', 'supermarche', 'douche']
    },
    {
      key: 'terroir',
      emoji: '🍷',
      label: 'Terroir',
      color: '#9a2f5c',
      words: ['ferme', 'restaurant', 'resto', 'producteur', 'vin', 'cave', 'domaine', 'passion', 'marche']
    },
    { key: 'amis', emoji: '🏠', label: 'Amis', color: '#c2407a', words: ['ami', 'famille', 'maison', 'chez'] }
  ];
  const AVOID = { key: 'avoid', emoji: '⛔', label: 'À éviter', color: '#c92d42' },
    NONE = { key: 'none', emoji: '📍', label: 'Spot', color: '#105282' },
    OTHER = ['#7a6a1f', '#5d5fb0', '#8a4b2a', '#2d6f8f', '#7d3f98', '#4c7a2a'];
  const norm = s =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const word = (text, w) => new RegExp('(^|[^a-z])' + w.replace(/[-\s]/g, '[-\\s]') + 's?($|[^a-z])').test(text);
  const memo = new Map();
  function ofCategory(category) {
    const c = norm(category).trim();
    if (!c) return NONE;
    if (memo.has(c)) return memo.get(c);
    let t = TYPES.find(x => x.words.some(w => word(c, w)));
    if (!t) {
      let hash = 0;
      for (const ch of c) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      t = { key: 'other-' + (hash % OTHER.length), emoji: '📍', label: category, color: OTHER[hash % OTHER.length] };
    }
    memo.set(c, t);
    return t;
  }
  const of = d => (d.avoid ? AVOID : ofCategory(d.category));

  /** Nom d'image MapLibre d'un spot : type, payant, favori. */
  const iconName = d => 'spot:' + of(d).key + ':' + (d.paid && !d.avoid ? 1 : 0) + ':' + (d.favorite ? 1 : 0);
  const byKey = k => (k === 'avoid' ? AVOID : k === 'none' ? NONE : TYPES.find(t => t.key === k)) || null;

  /** Dessine l'icône demandée par la carte (événement styleimagemissing). */
  function draw(name, ratio = 2) {
    const m = /^spot:([a-z0-9-]+):([01]):([01])$/.exec(name);
    if (!m) return null;
    let t = byKey(m[1]);
    if (!t && m[1].startsWith('other-')) t = { emoji: '📍', color: OTHER[+m[1].slice(6)] || NONE.color };
    if (!t) return null;
    const paid = m[2] === '1',
      fav = m[3] === '1',
      S = 40, // taille logique : pastille de 30 px et place pour les badges
      c = document.createElement('canvas');
    c.width = c.height = S * ratio;
    const g = c.getContext('2d');
    g.scale(ratio, ratio);
    const cx = S / 2,
      cy = S / 2 + 1,
      r = 14;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = t.color;
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = fav ? '#ffce54' : '#ffffff';
    g.stroke();
    g.font = '16px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t.emoji, cx, cy + 1);
    const badge = (x, y, fill, text, color) => {
      g.beginPath();
      g.arc(x, y, 7.5, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#ffffff';
      g.stroke();
      g.fillStyle = color;
      g.font = 'bold 10px sans-serif';
      g.fillText(text, x, y + 0.5);
    };
    if (paid) badge(S - 8, 8, '#ffce54', '€', '#163e65');
    if (fav) badge(8, 8, '#b96b00', '★', '#ffffff');
    return { width: c.width, height: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
  }

  /* #142 : les catégories proposées en pastilles. La valeur enregistrée reste le français (reconnue ci-dessus, et
     par Dormir et Eau) ; l'appli affiche son nom traduit, et un nom traduit saisi redevient la valeur française. */
  const CATS = [
    ['Nature', '🌲', 'discovery.cat.nature'],
    ['Aire de camping-car', '🚐', 'spots.cat.aire'],
    ['Camping', '⛺', 'night.kind.camping'],
    ['Parking', '🅿️', 'spots.cat.parking'],
    ['Visite', '🏛️', 'spots.cat.visit'],
    ['Service', '🔧', 'spots.cat.service']
  ];
  const same = (a, b) => norm(a).trim() === norm(b).trim();
  const preset = v => (v ? CATS.find(([value, , key]) => same(v, value) || same(v, tr(key))) : null);
  // En français, la valeur s'affiche telle quelle (« Aire de camping-car », plus précis que la pastille « Aire »).
  const catLabel = v => {
    const c = preset(v);
    return c && CharlyI18n.lang !== 'fr' ? tr(c[2]) : c ? c[0] : v || '';
  };
  const catValue = v => preset(v)?.[0] ?? String(v || '').trim();
  return { TYPES, AVOID, NONE, CATS, of, ofCategory, iconName, draw, norm, catLabel, catValue };
})();
