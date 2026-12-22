'use strict';
/* #168 : chercher autour d'un lieu précis (piste 3). Partie sans interface, testée sous Node.
   Charly n'est pas un annuaire : on cherche dans notre base de lieux (fichier intégré des aires, sans réseau)
   et dans les spots de l'utilisateur, ce dont un van a besoin et rien d'autre :
   - 💧 Eau : aires avec eau, et tes spots qui parlent d'eau (comme Bouger) ;
   - ♻️ Vidange : aires de vidange et aires avec vidange, et tes spots qui parlent de vidange ;
   - 🚐 Aire : aires de camping-car et parkings autorisés, et tes spots de type aire ou parking.
   La saisie naturelle « eau près de Gap » ne vaut que pour ces trois types. */
const AroundData = (() => {
  const I = typeof CharlyI18n === 'object' ? CharlyI18n : require('./i18n.js');
  const norm = s =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’']/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  // Le fichier des aires range les services en bits (AiresData.FLAGS : eau 1, vidange 2).
  const WATER = 1,
    DUMP = 2;
  // Mêmes mots que Bouger › Eau pour les spots ; la catégorie, à la manière de SpotTypes, pour les aires.
  const WATER_WORDS = /(^|[^\p{L}])(eau|water|agua|acqua|wasser|vidange|fontaine|robinet|borne)([^\p{L}]|$)/iu,
    DUMP_WORDS = /(^|[^\p{L}])(vidange|dump|sanitary|vaciado|scarico|entsorgung|eaux grises|wc chimique)([^\p{L}]|$)/iu,
    AIRE_WORDS =
      /(^|[^\p{L}])(aire|camping-car|camping car|ccv|parking|stationnement|motorhome|stellplatz)([^\p{L}]|$)/iu;
  const text = d => [d.name, d.description, d.category].filter(Boolean).join(' ');
  const CATS = [
    {
      id: 'water',
      icon: '💧',
      key: 'nav.water',
      many: 'layer.waterpoints', // « Points d’eau », déjà traduit pour le calque
      words: [
        'eau',
        "point d'eau",
        "points d'eau",
        'robinet',
        'fontaine',
        'remplissage',
        'water',
        'agua',
        'acqua',
        'wasser'
      ],
      keep: p => (p.flags & WATER) !== 0,
      spot: d => WATER_WORDS.test(text(d))
    },
    {
      id: 'dump',
      icon: '♻️',
      key: 'aires.kind.vidange',
      words: [
        'vidange',
        'vidanges',
        'eaux grises',
        'eaux noires',
        'cassette',
        'dump',
        'dump station',
        'waste disposal',
        'sanitary',
        'entsorgung',
        'vaciado',
        'scarico'
      ],
      keep: p => p.kind === 'vidange' || (p.flags & DUMP) !== 0,
      spot: d => DUMP_WORDS.test(text(d))
    },
    {
      id: 'aire',
      icon: '🚐',
      key: 'spots.cat.aire',
      words: [
        'aire',
        'aires',
        'aire camping-car',
        'aires camping-car',
        'aire de camping-car',
        'camping-car',
        'aire de services',
        'parking camping-car',
        'stellplatz',
        'area de autocaravanas',
        'area sosta',
        'aire for motorhomes',
        'motorhome',
        'motorhome area',
        'motorhome areas',
        'camperplaats'
      ],
      keep: p => p.kind === 'aire' || p.kind === 'parking',
      spot: d => AIRE_WORDS.test(norm(d.category))
    }
  ];
  for (const c of CATS) {
    Object.defineProperty(c, 'label', { get: () => I.t(c.key), enumerable: true });
    Object.defineProperty(c, 'plural', { get: () => I.t(c.many || 'around.cats.' + c.id), enumerable: true });
  }
  const RADII = [2, 5, 10, 20];

  // Le type désigné par un texte : un mot de la liste, le libellé de la puce ou son pluriel, dans la langue de l'app.
  function category(text) {
    const n = norm(text);
    if (!n) return null;
    return CATS.find(c => [norm(c.label), norm(c.plural), ...c.words].includes(n)) || null;
  }

  // « eau près de Gap », « vidange autour d'Annecy », « aire near Lyon ».
  // Pas de « à » tout seul : « pain à l'ancienne » ou « vue à 360° » ne sont pas des lieux.
  const LINK =
    /^(.+?)\s+(?:pr[eè]s\s+d(?:e\s+|['’]\s*)|autour\s+d(?:e\s+|['’]\s*)|[aà]\s+c[oô]t[eé]\s+d(?:e\s+|['’]\s*)|aux\s+alentours\s+d(?:e\s+|['’]\s*)|near\s+|around\s+|close\s+to\s+)(.+)$/i;
  function parse(raw) {
    const m = String(raw || '')
      .trim()
      .match(LINK);
    if (!m) return null;
    const what = m[1].trim(),
      where = m[2].trim(),
      cat = category(what);
    // Seuls nos trois types déclenchent la recherche autour ; « boulangerie près de Gap » reste une recherche normale.
    return cat && where.length >= 2 ? { what, where, cat } : null;
  }

  const distance = (a, b) => {
    const r = Math.PI / 180,
      d = (b.lat - a.lat) * r,
      l = (b.lon - a.lon) * r;
    return (
      6371 *
      2 *
      Math.asin(
        Math.min(1, Math.sqrt(Math.sin(d / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(l / 2) ** 2))
      )
    );
  };
  // Le carré qui entoure le cercle : [ouest, sud, est, nord].
  function bbox(c, km) {
    const dlat = km / 111,
      dlon = km / (111 * Math.max(0.05, Math.cos((c.lat * Math.PI) / 180)));
    return [
      Math.max(-180, c.lon - dlon),
      Math.max(-85, c.lat - dlat),
      Math.min(180, c.lon + dlon),
      Math.min(85, c.lat + dlat)
    ];
  }
  /* Lieux du type dans le cercle, du plus proche au plus loin.
     aires : lieux du fichier intégré (AiresData) ; spots : les spots de l'utilisateur (sauf « à éviter »).
     Un spot posé sur une aire connue (à moins de 80 m) la remplace : c'est le tien, avec tes notes. */
  function pick(cat, center, km, aires = [], spots = []) {
    const c = CATS.find(x => x.id === (cat?.id || cat));
    if (!c) return [];
    const out = [];
    for (const d of spots)
      if (!d.avoid && Number.isFinite(+d.lat) && Number.isFinite(+d.lon) && c.spot(d)) {
        const k = distance(center, d);
        if (k <= km)
          out.push({ id: 'spot:' + (d.id ?? d.name), name: d.name, lat: +d.lat, lon: +d.lon, km: k, spot: d });
      }
    for (const p of aires)
      if (c.keep(p)) {
        const k = distance(center, p);
        if (k <= km && !out.some(x => x.spot && distance(x, p) < 0.08))
          out.push({
            id: 'aire:' + (p.id ?? p.lat + ',' + p.lon),
            name: p.name,
            lat: p.lat,
            lon: p.lon,
            km: k,
            place: p
          });
      }
    return out.sort((a, b) => a.km - b.km);
  }
  return { CATS, RADII, norm, category, parse, distance, bbox, pick };
})();
if (typeof module === 'object') module.exports = AroundData;
