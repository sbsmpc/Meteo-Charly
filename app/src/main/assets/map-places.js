'use strict';
/* #207, #208 : « Sur la carte ». Les aires intégrées et les points d'eau s'ajoutent au critère météo, en petits points
   discrets, dès qu'on zoome sur une ville (zoom 10). Un calque MapLibre en cercles (pas des marqueurs DOM), sous tes
   spots, recalculé en fin de déplacement pour la zone visible. Aucune requête : aires du fichier intégré, eau du
   cache hors ligne (WaterOffline) et des tuiles de la carte déjà chargées. Un toucher ouvre la fiche du lieu. */
const MapPlaces = (() => {
  const MIN_ZOOM = 10,
    MAX_AIRES = 400,
    MAX_WATER = 300,
    SRC = 'charly-places',
    LAYER = 'charly-places',
    KEYS = { aires: 'charly-map-aires', water: 'charly-map-water' };
  const on = { aires: store.get(KEYS.aires, true) !== false, water: store.get(KEYS.water, false) === true };
  const COLORS = { aire: '#f08a24', parking: '#e0a43a', dump: '#8a6cff', water: '#2a9fe0' };
  let byId = new Map(),
    attached = null,
    loading = false,
    tried = false;

  const services = () => ['aires', 'waterpoints', 'discovery'].includes(Charly.layerMode);

  function bounds() {
    const b = map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }
  const inside = (p, b) => p.lon >= b[0] && p.lon <= b[2] && p.lat >= b[1] && p.lat <= b[3];
  const feature = (p, kind, blocked) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    properties: { id: kind + ':' + p.id, color: blocked ? '#9aa7b4' : COLORS[kind] || COLORS.aire }
  });

  function collect() {
    byId = new Map();
    const out = [];
    if (!map || services() || map.getZoom() < MIN_ZOOM) return out;
    const b = bounds();
    const A = Charly.aires;
    if (on.aires && A) {
      if (!A.places.length && !A.failed && !loading && !tried) {
        loading = tried = true; // une fois : un fichier vide ne doit pas relancer la lecture sans fin
        Promise.resolve(A.load()).finally(() => {
          loading = false;
          update();
        });
      }
      let n = 0;
      for (const p of A.places) {
        if (n >= MAX_AIRES) break;
        if (!inside(p, b) || A.adopted(p)) continue; // une aire adoptée : ton spot la représente déjà
        const f = feature(p, p.kind, A.blocked?.(p).length);
        byId.set(f.properties.id, { kind: 'aire', p });
        out.push(f);
        n++;
      }
    }
    if (on.water && typeof WaterData === 'object') {
      const tiles = [];
      for (const [id, s] of Object.entries(map.getStyle()?.sources || {}))
        if (s.type === 'vector')
          try {
            tiles.push(...map.querySourceFeatures(id, { sourceLayer: 'poi' }));
          } catch {}
      const pts = WaterData.merge(
        typeof WaterOffline === 'object' ? WaterOffline.points(b) : [],
        WaterData.tiles(tiles).filter(p => inside(p, b))
      );
      for (const p of pts.slice(0, MAX_WATER)) {
        const f = feature(p, 'water');
        byId.set(f.properties.id, { kind: 'water', p });
        out.push(f);
      }
    }
    return out;
  }

  /** Source et calque, sous les spots : à refaire après chaque changement de fond (setStyle les efface). */
  function add() {
    if (!map?.getStyle() || map.getSource(SRC)) return;
    map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer(
      {
        id: LAYER,
        type: 'circle',
        source: SRC,
        minzoom: MIN_ZOOM,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, 3.5, 13, 5, 16, 6.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, 1, 14, 1.6],
          'circle-opacity': 0.92
        }
      },
      map.getLayer('charly-halo') ? 'charly-halo' : undefined
    );
    if (attached !== map) {
      attached = map;
      map.on('moveend', update);
      // #230 : les points d'eau viennent des tuiles ; au lancement (ou au retour dans l'app), elles arrivent après le
      // premier calcul. On recalcule quand une source vectorielle finit de charger, avec un anti-rebond.
      map.on('sourcedata', e => {
        if (!on.water || !e.isSourceLoaded || e.sourceDataType === 'metadata') return;
        if (map.getStyle()?.sources?.[e.sourceId]?.type !== 'vector') return;
        clearTimeout(tileTimer);
        tileTimer = setTimeout(update, 250);
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && on.water) setTimeout(update, 600);
      });
      map.on('click', e => {
        const hit = at(e.point);
        if (!hit) return;
        if (hit.kind === 'aire') Charly.aires?.detail(hit.p);
        else Charly.waterDetail?.(hit.p);
      });
    }
    update();
  }

  let tileTimer = 0;
  function update() {
    const s = map?.getSource?.(SRC);
    if (s) s.setData({ type: 'FeatureCollection', features: collect() });
  }

  /** Le point touché, s'il n'y a pas un de tes spots dessous (le spot passe d'abord). */
  function at(pt) {
    if (!map?.getLayer(LAYER) || services()) return null;
    const box = r => [
      [pt.x - r, pt.y - r],
      [pt.x + r, pt.y + r]
    ];
    if (showSpots && spotLayers().length && map.queryRenderedFeatures(box(16), { layers: spotLayers() }).length)
      return null;
    const fs = map.queryRenderedFeatures(box(12), { layers: [LAYER] });
    if (!fs.length) return null;
    fs.sort((a, b) => map.project(a.geometry.coordinates).dist(pt) - map.project(b.geometry.coordinates).dist(pt));
    return byId.get(fs[0].properties.id) || null;
  }

  function set(kind, v) {
    on[kind] = !!v;
    store.set(KEYS[kind], on[kind]);
    update();
  }

  if (typeof Vehicle === 'object') Vehicle.onChange?.(update);
  if (typeof map !== 'undefined' && map?.getSource?.('charly-spots')) add(); // carte déjà prête
  return { add, update, at, set, get: k => on[k], MIN_ZOOM };
})();
