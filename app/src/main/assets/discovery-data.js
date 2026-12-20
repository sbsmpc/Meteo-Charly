'use strict';
const DiscoveryData = (() => {
  const cats = [
    { id: 'heritage', category: 'Patrimoine', icon: '🏰', color: '#b56d38' },
    { id: 'hike', category: 'Randonnée', icon: '🥾', color: '#438851' },
    { id: 'nature', category: 'Nature', icon: '🌳', color: '#438851' },
    { id: 'culture', category: 'Culture', icon: '🏛️', color: '#8161ac' },
    { id: 'photo', category: 'Panoramas', icon: '📷', color: '#b56d38' },
    { id: 'water', category: 'Loisirs & eau', icon: '🏖️', color: '#3287a8' },
    { id: 'bike', category: 'Vélo', icon: '🚲', color: '#3287a8' },
    { id: 'family', category: 'Famille', icon: '🛝', color: '#b96682' }
  ];
  // #81 : nom affiché dans la langue de l'app ; « category » (français) reste la catégorie d'un spot adopté.
  for (const c of cats) Object.defineProperty(c, 'name', { get: () => tr('discovery.cat.' + c.id), enumerable: true });
  const NAME_TAG = () => 'name:' + (typeof CharlyI18n === 'object' ? CharlyI18n.lang : 'fr');
  const yes = (v, a) => a.includes(v);
  function category(t) {
    if (yes(t.route, ['hiking', 'foot'])) return 'hike';
    if (t.route === 'bicycle') return 'bike';
    if (t.tourism === 'viewpoint') return 'photo';
    if (yes(t.tourism, ['museum', 'gallery']) || yes(t.amenity, ['theatre', 'arts_centre', 'cinema'])) return 'culture';
    if (yes(t.tourism, ['zoo', 'aquarium', 'theme_park']) || t.leisure === 'playground') return 'family';
    if (yes(t.natural, ['beach']) || yes(t.leisure, ['water_park', 'swimming_area', 'swimming_pool', 'marina']))
      return 'water';
    if (
      yes(t.historic, [
        'castle',
        'fort',
        'monument',
        'memorial',
        'ruins',
        'archaeological_site',
        'wayside_shrine',
        'city_gate',
        'church',
        'building'
      ]) ||
      t.tourism === 'attraction'
    )
      return 'heritage';
    if (
      yes(t.natural, ['waterfall', 'peak', 'cave_entrance', 'spring']) ||
      yes(t.leisure, ['nature_reserve', 'park']) ||
      t.boundary === 'national_park'
    )
      return 'nature';
    return null;
  }
  function query(b) {
    if (
      !Array.isArray(b) ||
      b.length !== 4 ||
      !b.every(Number.isFinite) ||
      b[0] >= b[2] ||
      b[1] >= b[3] ||
      b[0] < -90 ||
      b[2] > 90 ||
      b[1] < -180 ||
      b[3] > 180 ||
      b[2] - b[0] > 0.51 ||
      b[3] - b[1] > 0.51
    )
      throw Error('Zone trop large');
    const box = '(' + b.map(n => n.toFixed(5)).join(',') + ')';
    const filters = [
      '["tourism"~"^(museum|gallery|viewpoint|zoo|aquarium|theme_park|attraction)$"]',
      '["historic"~"^(castle|fort|monument|memorial|ruins|archaeological_site|wayside_shrine|city_gate|church|building)$"]',
      '["natural"~"^(waterfall|peak|cave_entrance|spring|beach)$"]',
      '["leisure"~"^(nature_reserve|park|playground|water_park|swimming_area|swimming_pool|marina)$"]',
      '["amenity"~"^(theatre|arts_centre|cinema)$"]',
      '["boundary"="national_park"]'
    ];
    return (
      '[out:json][timeout:20];(' +
      filters.map(f => 'nwr' + f + box + ';').join('') +
      'rel["route"~"^(hiking|foot|bicycle)$"]' +
      box +
      ';);out center 700;'
    );
  }
  function parse(json) {
    if (!Array.isArray(json?.elements)) throw Error('Réponse OSM invalide');
    if (json.remark) throw Error('Réponse OSM incomplète');
    const seen = new Set(),
      out = [];
    for (const e of json.elements) {
      const t = e.tags || {},
        cat = category(t),
        lat = e.lat ?? e.center?.lat,
        lon = e.lon ?? e.center?.lon,
        id = e.type + '/' + e.id;
      if (
        !cat ||
        !['node', 'way', 'relation'].includes(e.type) ||
        !Number.isSafeInteger(e.id) ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180 ||
        seen.has(id) ||
        ['private', 'no'].includes(t.access)
      )
        continue;
      seen.add(id);
      const c = cats.find(x => x.id === cat),
        name = String(t[NAME_TAG()] || t.name || t.ref || tr('discovery.unnamed', { cat: c.name })).slice(0, 160);
      out.push({
        id,
        cat,
        lat,
        lon,
        name,
        route: !!t.route,
        area: e.type !== 'node',
        indoor:
          t.indoor === 'yes' ||
          t.tourism === 'museum' ||
          t.tourism === 'gallery' ||
          ['cinema', 'theatre', 'arts_centre'].includes(t.amenity) ||
          t.tourism === 'aquarium',
        tags: Object.fromEntries(
          [
            'opening_hours',
            'fee',
            'access',
            'website',
            'contact:website',
            'description',
            'wheelchair',
            'distance',
            'surface'
          ]
            .filter(k => typeof t[k] === 'string')
            .map(k => [k, t[k].slice(0, 500)])
        )
      });
    }
    return out;
  }
  function normalized(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }
  function wikiCategory(title) {
    const n = normalized(title);
    if (/\b(musee|museum|museo|museu|theatre|teatro|teatre|galerie|galeria|aquarium|acuario|aquario)\b/.test(n))
      return 'culture';
    if (
      /\b(chateau|castle|castillo|castell|castelo|fort|forteresse|fortaleza|eglise|church|iglesia|esglesia|igreja|cathedrale|catedral|chapelle|capilla|ermita|abbaye|abbey|monastere|monasterio|mosteiro|monestir|monument|ruines|ruinas|dolmen|menhir|palais|palacio|palau|basilique|basilica|sanctuaire|santuario|santuari|citadelle|citadel|citadela|fortification|tour|torre|phare|faro|farol|pont|puente|ponte|archeologique|arqueologico)\b/.test(
        n
      )
    )
      return 'heritage';
    if (/\b(plage|beach|playa|platja|praia|baignade|piscine|piscina)\b/.test(n)) return 'water';
    if (
      /\b(parc|park|parque|jardin|jardim|cascade|cascada|cachoeira|grotte|grotto|cueva|cova|lac|lago|estany|reserve naturelle|nature reserve|montagne|mont|pic|puig|pico|serra|sierra)\b/.test(
        n
      )
    )
      return 'nature';
    if (/\b(mirador|belvedere|viewpoint)\b/.test(n)) return 'photo';
    if (/\b(sentier|sendero|trilho|hiking trail|camino de santiago)\b/.test(n)) return 'hike';
    if (/\b(voie verte|via verde|ciclovia|cycleway)\b/.test(n)) return 'bike';
    if (/\b(zoo|parc animalier|parque zoologico|parc d.attractions|parque de atracciones)\b/.test(n)) return 'family';
    return null;
  }
  function wikiParse(json, lang = 'fr') {
    if (!['fr', 'en', 'es', 'ca', 'pt'].includes(lang) || !Array.isArray(json?.query?.geosearch))
      throw Error('Réponse Wikipédia invalide');
    return json.query.geosearch.flatMap(e => {
      const cat = wikiCategory(e.title);
      if (
        !cat ||
        !Number.isSafeInteger(e.pageid) ||
        !Number.isFinite(e.lat) ||
        !Number.isFinite(e.lon) ||
        Math.abs(e.lat) > 90 ||
        Math.abs(e.lon) > 180
      )
        return [];
      return [
        {
          id: 'wiki:' + lang + ':' + e.pageid,
          cat,
          lat: e.lat,
          lon: e.lon,
          name: String(e.title).slice(0, 160),
          route: false,
          area: false,
          indoor: cat === 'culture',
          tags: {},
          wiki: 'https://' + lang + '.wikipedia.org/?curid=' + e.pageid
        }
      ];
    });
  }
  function tileParse(features) {
    const types = {
      museum: 'culture',
      gallery: 'culture',
      theatre: 'culture',
      cinema: 'culture',
      arts_centre: 'culture',
      viewpoint: 'photo',
      castle: 'heritage',
      fort: 'heritage',
      monument: 'heritage',
      memorial: 'heritage',
      attraction: 'heritage',
      historic: 'heritage',
      place_of_worship: 'heritage',
      church: 'heritage',
      cathedral: 'heritage',
      ruins: 'heritage',
      archaeological_site: 'heritage',
      zoo: 'family',
      aquarium: 'family',
      theme_park: 'family',
      playground: 'family',
      park: 'nature',
      garden: 'nature',
      nature_reserve: 'nature',
      waterfall: 'nature',
      peak: 'nature',
      cave_entrance: 'nature',
      beach: 'water',
      swimming_pool: 'water',
      marina: 'water',
      hiking: 'hike',
      bicycle: 'bike'
    };
    const found = [];
    for (const f of features) {
      if (f.geometry?.type !== 'Point') continue;
      const t = f.properties || {},
        v = String(t.subclass || ''),
        cat = types[v] || types[t.class];
      if (!cat) continue;
      const [lon, lat] = f.geometry.coordinates;
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const name =
        t[NAME_TAG()] ||
        t['name_' + NAME_TAG().slice(5)] ||
        t.name ||
        tr('discovery.unnamed', { cat: cats.find(c => c.id === cat).name });
      found.push({
        id: 'tile:' + lat.toFixed(5) + ',' + lon.toFixed(5) + ':' + cat,
        cat,
        lat,
        lon,
        name,
        route: false,
        area: false,
        indoor: cat === 'culture' || v === 'aquarium',
        tags: {},
        tile: true
      });
    }
    return merge(found);
  }
  function merge(...groups) {
    const out = [],
      seen = new Set();
    for (const p of groups.flat()) {
      if (seen.has(p.id)) continue;
      const name = normalized(p.name);
      if (
        out.some(
          x =>
            x.cat === p.cat &&
            distance(x, p) < 0.15 &&
            (normalized(x.name) === name || (x.wiki && p.tile) || (x.tile && p.wiki))
        )
      )
        continue;
      seen.add(p.id);
      out.push(p);
    }
    return out;
  }
  function advice(p, w) {
    if (!w || !Number.isFinite(w.t) || !Number.isFinite(w.rainP) || !Number.isFinite(w.gust))
      return { rank: 0, label: tr('discovery.a.none'), tone: 'neutral' };
    const rough = w.rainP >= 60 || w.gust >= 50 || (w.code >= 95 && w.code <= 99) || w.t < 2 || w.t > 33;
    if (p.indoor)
      return { rank: rough ? 3 : 1, label: tr(rough ? 'discovery.a.indoorAlt' : 'discovery.a.indoor'), tone: 'info' };
    if (rough) return { rank: -2, label: tr('discovery.a.check'), tone: 'caution' };
    if (w.night) return { rank: -1, label: tr('discovery.a.night'), tone: 'neutral' };
    if (w.rainP >= 35 || w.gust >= 30) return { rank: 0, label: tr('discovery.a.mixed'), tone: 'neutral' };
    return { rank: 2, label: tr('discovery.a.good'), tone: 'good' };
  }
  function distance(a, b) {
    const r = Math.PI / 180,
      dl = (b.lon - a.lon) * r,
      dp = (b.lat - a.lat) * r,
      x = Math.sin(dp / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dl / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
  }
  return { cats, category, query, parse, advice, distance, wikiParse, tileParse, merge };
})();
