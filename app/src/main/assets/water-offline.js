'use strict';
/* 4.5 (#91) : l'eau hors connexion. Les aires et vidanges d'Europe sont déjà dans l'appli (public-spots.json) ;
   les robinets, bornes et fontaines d'OpenStreetMap, eux, venaient d'Internet et s'oubliaient aussitôt.
   Chaque recherche d'eau en ligne (panneau Eau, calque Points d'eau, téléchargement du menu) est gardée ici,
   par zone, dans IndexedDB : 60 jours au plus, rafraîchie en ligne après 7 jours. Sans réseau, on relit les zones. */
const WaterOffline = (() => {
  const DAY = 864e5,
    KEEP = 60 * DAY, // au-delà, la zone est oubliée
    FRESH = 7 * DAY, // en deçà, inutile de redemander à OpenStreetMap
    MAX_ZONES = 200,
    CELL = 0.5, // grille des téléchargements du menu (≈ 55 km × 40 km)
    listeners = [];
  let zones = [], // { box: [ouest, sud, est, nord], at, points }
    db = null;
  const alive = z => Date.now() - z.at < KEEP;
  const meets = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const inside = (p, b) => p.lon >= b[0] && p.lon <= b[2] && p.lat >= b[1] && p.lat <= b[3];
  const covers = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
  const id = b => b.map(x => x.toFixed(4)).join(',');
  const changed = () => {
    for (const f of listeners) f();
  };

  function open() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('charly-water-offline-v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('zones');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  const tx = (mode, fn) =>
    new Promise((ok, no) => {
      if (!db) return ok();
      const t = db.transaction('zones', mode);
      fn(t.objectStore('zones'));
      t.oncomplete = () => ok();
      t.onerror = t.onabort = () => no(t.error);
    });
  const ready = (async () => {
    try {
      if (typeof indexedDB !== 'object' || !indexedDB) return;
      db = await open();
      const all = await new Promise((ok, no) => {
        const r = db.transaction('zones').objectStore('zones').getAll();
        r.onsuccess = () => ok(r.result || []);
        r.onerror = () => no(r.error);
      });
      zones = all.filter(z => Array.isArray(z?.box) && Array.isArray(z.points) && Number.isFinite(z.at));
      const old = zones.filter(z => !alive(z));
      zones = zones.filter(alive);
      if (old.length) await tx('readwrite', s => old.forEach(z => s.delete(id(z.box))));
    } catch {
      db = null; // stockage indisponible : l'eau en ligne marche toujours, on ne garde rien
    }
    changed();
  })();

  // Zones qui touchent ce cadre, les plus récentes d'abord.
  const around = (b, maxAge = KEEP) =>
    zones.filter(z => Date.now() - z.at < maxAge && meets(z.box, b)).sort((x, y) => y.at - x.at);
  // Le cadre est-il entièrement couvert ? On sonde une grille de 5 × 5 points (assez pour des zones rectangulaires).
  function covered(b, maxAge = FRESH) {
    const list = around(b, maxAge);
    if (!list.length) return false;
    for (let i = 0; i <= 4; i++)
      for (let j = 0; j <= 4; j++) {
        const p = { lon: b[0] + ((b[2] - b[0]) * i) / 4, lat: b[1] + ((b[3] - b[1]) * j) / 4 };
        if (!list.some(z => inside(p, z.box))) return false;
      }
    return true;
  }
  // Points enregistrés dans ce cadre (doublons retirés, la zone la plus récente l'emporte).
  function points(b) {
    const seen = new Set(),
      out = [];
    for (const z of around(b))
      for (const p of z.points)
        if (inside(p, b) && !seen.has(p.id)) {
          seen.add(p.id);
          out.push(p);
        }
    return out;
  }
  // Date de la plus ancienne zone utilisée pour ce cadre (null si rien).
  function since(b) {
    const list = around(b);
    return list.length ? Math.min(...list.map(z => z.at)) : null;
  }
  async function save(box, list, at = Date.now()) {
    if (!Array.isArray(list)) return;
    const b = box.map(Number),
      z = { box: b, at, points: list.filter(p => inside(p, b)) };
    // Une zone entièrement recouverte par la nouvelle ne sert plus.
    const gone = zones.filter(x => covers(z.box, x.box));
    zones = zones.filter(x => !gone.includes(x)).concat(z);
    while (zones.length > MAX_ZONES) {
      const oldest = zones.reduce((a, b) => (b.at < a.at ? b : a));
      gone.push(oldest);
      zones = zones.filter(x => x !== oldest);
    }
    try {
      await tx('readwrite', s => {
        for (const x of gone) s.delete(id(x.box));
        s.put(z, id(z.box));
      });
    } catch {}
    changed();
  }
  // Interroge OpenStreetMap (Postpass, comme le calque Points d'eau) et garde la zone. Lève une erreur si échec.
  async function download(box, signal) {
    const r = await fetch(
      'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: WaterData.sql(box) }),
      { signal }
    );
    if (!r.ok) throw Error('HTTP ' + r.status);
    const list = WaterData.detailed(await r.json());
    await save(box, list);
    return list;
  }
  // Cases de la grille qui couvrent ces lieux, à `margin` degrés près (pour le téléchargement du menu).
  function cells(places, margin = 0.15) {
    const out = new Map();
    for (const p of places) {
      if (!Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) continue;
      for (const lon of [p.lon - margin, p.lon + margin])
        for (const lat of [p.lat - margin, p.lat + margin]) {
          const x = Math.floor(lon / CELL) * CELL,
            y = Math.floor(lat / CELL) * CELL;
          out.set(x + ':' + y, [x, y, x + CELL, y + CELL]);
        }
    }
    return [...out.values()];
  }
  // Cadre de `km` de côté environ autour d'un lieu.
  function boxAround(p, km = 100) {
    const dlat = km / 2 / 111.3,
      dlon = dlat / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180));
    return [p.lon - dlon, p.lat - dlat, p.lon + dlon, p.lat + dlat];
  }
  function summary() {
    const list = zones.filter(alive);
    return {
      zones: list.length,
      points: new Set(list.flatMap(z => z.points.map(p => p.id))).size, // zones voisines : un robinet compté une fois
      oldest: list.length ? Math.min(...list.map(z => z.at)) : null,
      newest: list.length ? Math.max(...list.map(z => z.at)) : null
    };
  }
  async function clear() {
    zones = [];
    try {
      await tx('readwrite', s => s.clear());
    } catch {}
    changed();
  }
  return {
    KEEP,
    FRESH,
    ready,
    available: () => !!db,
    around,
    covered,
    points,
    since,
    save,
    download,
    cells,
    boxAround,
    summary,
    clear,
    onChange: f => listeners.push(f)
  };
})();
