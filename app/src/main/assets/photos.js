'use strict';
/* #34 : photos personnelles d'un spot (6 au plus). Rangées dans la base locale de la page (IndexedDB),
   jamais envoyées ailleurs. Chaque image est réduite (1600 px au plus) et réencodée en JPEG : les
   métadonnées de l'appareil (dont la position GPS) disparaissent au passage.
   Sur Android, l'appareil photo et la galerie passent par l'activité (CharlyBridge.pickPhotos) ;
   dans un navigateur, par un champ de fichier classique. */
(() => {
  const MAX = 6,
    SIDE = 1600,
    QUALITY = 0.82,
    ORPHAN_DAYS = 30; // photo d'un spot disparu : gardée 30 jours (annulation, réimport GPX) puis effacée
  let db = null;
  const urls = new Map(), // id de photo → URL d'objet (miniature et visionneuse)
    strips = new Map(); // id de spot → bandeau déjà construit (réutilisé quand la fiche se redessine)
  let pending = null; // spot qui attend les photos de l'appareil (Android)

  function open() {
    if (db) return Promise.resolve(db);
    return new Promise((ok, no) => {
      const r = indexedDB.open('charly-photos-v1', 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('spot', 'spot');
      };
      r.onsuccess = () => ok((db = r.result));
      r.onerror = () => no(r.error);
    });
  }
  const done = req =>
    new Promise((ok, no) => {
      req.onsuccess = () => ok(req.result);
      req.onerror = () => no(req.error);
    });
  async function list(spot) {
    const d = await open(),
      all = await done(d.transaction('photos').objectStore('photos').index('spot').getAll(spot));
    return all.sort((a, b) => a.at - b.at);
  }
  async function count(spot) {
    const d = await open();
    return done(d.transaction('photos').objectStore('photos').index('spot').count(spot));
  }
  async function put(rec) {
    const d = await open(),
      tx = d.transaction('photos', 'readwrite');
    tx.objectStore('photos').put(rec);
    return new Promise((ok, no) => {
      tx.oncomplete = ok;
      tx.onerror = tx.onabort = () => no(tx.error || Error('Enregistrement impossible'));
    });
  }
  async function remove(id) {
    const d = await open(),
      tx = d.transaction('photos', 'readwrite');
    tx.objectStore('photos').delete(id);
    await new Promise((ok, no) => {
      tx.oncomplete = ok;
      tx.onerror = () => no(tx.error);
    });
    if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
    urls.delete(id);
  }
  const url = rec => {
    if (!urls.has(rec.id)) urls.set(rec.id, URL.createObjectURL(rec.blob));
    return urls.get(rec.id);
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /** Réduit et réencode une image (fichier du navigateur) : JPEG sans métadonnées. */
  async function normalize(file) {
    let img;
    try {
      img = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      img = await createImageBitmap(file);
    }
    const k = Math.min(1, SIDE / Math.max(img.width, img.height)),
      w = Math.max(1, Math.round(img.width * k)),
      hh = Math.max(1, Math.round(img.height * k)),
      c = document.createElement('canvas');
    c.width = w;
    c.height = hh;
    c.getContext('2d').drawImage(img, 0, 0, w, hh);
    img.close?.();
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', QUALITY));
    if (!blob) throw Error('Image illisible');
    return { blob, w, h: hh };
  }

  /** Ajoute des images à un spot, dans la limite de 6. Renvoie le nombre ajouté. */
  async function add(spot, images) {
    let room = MAX - (await count(spot)),
      added = 0;
    for (const im of images) {
      if (room <= 0) break;
      try {
        const n = im.blob ? im : await normalize(im);
        await put({ id: newId(), spot, at: Date.now() + added, blob: n.blob, w: n.w, h: n.h });
        room--;
        added++;
      } catch {}
    }
    if (images.length > added) status(added ? MAX + ' photos au plus par spot.' : 'Photo non ajoutée.');
    refresh(spot);
    return added;
  }

  /* ---------- Android : appareil photo et galerie ---------- */
  const native = () => window.CharlyBridge && typeof window.CharlyBridge.pickPhotos === 'function';
  async function pick(spot, source) {
    const room = MAX - (await count(spot));
    if (room <= 0) return status(MAX + ' photos au plus par spot.');
    if (native()) {
      pending = { spot, got: 0 };
      window.CharlyBridge.pickPhotos(source, room);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = source !== 'camera';
    if (source === 'camera') input.capture = 'environment';
    input.onchange = () => add(spot, Array.from(input.files || []));
    input.click();
  }
  // Appelé par l'activité, une fois par image : {data: JPEG en base64 (déjà réduit, sans métadonnées), w, h}.
  let queue = Promise.resolve(); // une image après l'autre : ordre conservé, limite de 6 respectée
  window.charlyPhoto = json => (queue = queue.then(() => receive(json)));
  async function receive(json) {
    if (!pending) return;
    try {
      const m = JSON.parse(json),
        bin = atob(m.data),
        bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const spot = pending.spot;
      pending.got += await add(spot, [{ blob: new Blob([bytes], { type: 'image/jpeg' }), w: m.w, h: m.h }]);
    } catch {
      status('Photo non ajoutée.');
    }
  }
  window.charlyPhotoNotice = text => status(text);

  /* ---------- Bandeau de la fiche ---------- */
  function strip(spot) {
    let box = strips.get(spot);
    if (!box) {
      box = h('section', 'photos');
      box.setAttribute('aria-label', 'Photos du spot');
      box.dataset.spot = spot;
      strips.set(spot, box);
      fill(box, spot);
    }
    return box;
  }
  async function fill(box, spot) {
    let items = [];
    try {
      items = await list(spot);
    } catch {
      box.replaceChildren(h('small', 'photos-off', 'Photos indisponibles sur cet appareil.'));
      return;
    }
    const row = h('div', 'photos-row');
    items.forEach((rec, i) => {
      const b = btn('photo-thumb', '', () => view(spot, i), 'Voir la photo ' + (i + 1) + ' sur ' + items.length);
      b.style.backgroundImage = 'url("' + url(rec) + '")';
      row.append(b);
    });
    if (items.length < MAX) {
      row.append(btn('photo-add', '📷', () => pick(spot, 'camera'), 'Prendre une photo'));
      row.append(btn('photo-add', '🖼️', () => pick(spot, 'gallery'), 'Ajouter depuis la galerie'));
    }
    const head = h('div', 'photos-head');
    head.append(
      h('strong', null, items.length ? 'Mes photos' : 'Ajoute tes photos du spot'),
      h('small', null, items.length + ' / ' + MAX)
    );
    box.replaceChildren(head, row);
    box.classList.toggle('empty', !items.length);
  }
  function refresh(spot) {
    const box = strips.get(spot);
    if (box) fill(box, spot);
    if (viewer.open && viewing && viewing.spot === spot) view(spot, viewing.i);
  }

  /* ---------- Visionneuse ---------- */
  const viewer = document.createElement('dialog');
  viewer.className = 'photo-viewer';
  viewer.setAttribute('aria-label', 'Photo du spot');
  document.body.append(viewer);
  let viewing = null;
  async function view(spot, i) {
    const items = await list(spot);
    if (!items.length) {
      viewing = null;
      if (viewer.open) viewer.close();
      return;
    }
    i = Math.max(0, Math.min(items.length - 1, i));
    viewing = { spot, i };
    const rec = items[i],
      img = h('img', 'photo-full');
    img.src = url(rec);
    img.alt = 'Photo ' + (i + 1) + ' sur ' + items.length;
    const bar = h('div', 'photo-bar'),
      prev = btn('photo-nav', '‹', () => view(spot, i - 1), 'Photo précédente'),
      next = btn('photo-nav', '›', () => view(spot, i + 1), 'Photo suivante');
    prev.disabled = i === 0;
    next.disabled = i === items.length - 1;
    bar.append(
      prev,
      h('span', 'photo-count', i + 1 + ' / ' + items.length),
      next,
      btn(
        'photo-del',
        '🗑️',
        async () => {
          if (!(await ask('Supprimer cette photo ?', 'Supprimer'))) return;
          await remove(rec.id);
          refresh(spot);
        },
        'Supprimer la photo'
      ),
      btn('photo-close', '✕', () => viewer.close(), 'Fermer la photo')
    );
    // Glisser à gauche ou à droite : photo suivante ou précédente.
    let x0 = null;
    img.addEventListener('pointerdown', e => (x0 = e.clientX));
    img.addEventListener('pointerup', e => {
      if (x0 == null) return;
      const dx = e.clientX - x0;
      x0 = null;
      if (Math.abs(dx) > 50) view(spot, i + (dx < 0 ? 1 : -1));
    });
    viewer.replaceChildren(img, bar);
    if (!viewer.open) viewer.showModal();
  }
  viewer.addEventListener('close', () => (viewing = null));
  onBack(25, () => {
    if (!viewer.open) return false;
    viewer.close();
    return true;
  });

  /* ---------- Ménage : photos des spots supprimés ---------- */
  async function cleanup(now = Date.now()) {
    const ids = new Set(SPOTS.map(s => s.id)),
      d = await open(),
      tx = d.transaction('photos', 'readwrite'),
      req = tx.objectStore('photos').openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const v = c.value;
      if (ids.has(v.spot)) {
        if (v.orphan) c.update({ ...v, orphan: 0 });
      } else if (!v.orphan) c.update({ ...v, orphan: now });
      else if (now - v.orphan > ORPHAN_DAYS * 864e5) c.delete();
      c.continue();
    };
    return new Promise(ok => (tx.oncomplete = tx.onerror = ok));
  }
  setTimeout(() => cleanup().catch(() => {}), 15000);

  Charly.photos = { strip, list, add, pick, view, remove, cleanup, count, MAX };
})();
