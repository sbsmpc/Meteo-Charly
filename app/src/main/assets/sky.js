'use strict';
/* 3.6 — Ciel vivant : la carte vit à l'heure choisie.
   - Lumière : position réelle du soleil calculée pour chaque zone de l'écran (aube, heure dorée, crépuscule,
     nuit, ligne jour/nuit visible à petite échelle), assombrie sous les nuages prévus.
   - Vent et pluie : particules animées, interpolées entre les prévisions déjà en cache (aucune requête en plus).
   - Curseur horaire : piste aux couleurs du ciel du jour au lieu affiché ; vibration à chaque heure franchie.
   Économe : boucle arrêtée en arrière-plan, dans les univers à repères propres et si le réglage est coupé ;
   particules supprimées avec « Réduire les animations ». */
const Sky = (() => {
  const rad = Math.PI / 180;

  /* ---------- Soleil (formules simplifiées du NOAA, précision ~0,5°) ---------- */
  function sunAt(ms) {
    const d = ms / 864e5 - 10957.5, // jours depuis J2000
      g = (357.529 + 0.98560028 * d) * rad,
      q = 280.459 + 0.98564736 * d,
      L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad,
      e = (23.439 - 0.00000036 * d) * rad,
      ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)),
      dec = Math.asin(Math.sin(e) * Math.sin(L)),
      gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24;
    return { dec, ra, gmst };
  }
  const altitude = (s, lat, lon) => {
    const H = (s.gmst * 15 + lon) * rad - s.ra,
      p = lat * rad;
    return Math.asin(Math.sin(p) * Math.sin(s.dec) + Math.cos(p) * Math.cos(s.dec) * Math.cos(H)) / rad;
  };

  /* ---------- Palettes ---------- */
  const ramp = (stops, a) => {
    if (a >= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++)
      if (a >= stops[i][0]) {
        const [a0, c0] = stops[i - 1],
          [a1, c1] = stops[i],
          t = (a - a1) / (a0 - a1);
        return [0, 1, 2].map(k => c1[k] + (c0[k] - c1[k]) * t);
      }
    return stops[stops.length - 1][1];
  };
  // Filtre « multiplier » posé sur la carte : blanc = carte intacte.
  const LIGHT = [
    [12, [255, 255, 255]],
    [5, [255, 238, 210]],
    [0.5, [255, 196, 150]],
    [-3, [226, 152, 178]],
    [-7, [146, 128, 200]],
    [-12, [74, 84, 156]],
    [-18, [44, 54, 116]]
  ];
  // Couleurs de ciel pour la piste du curseur horaire (mêmes teintes que l'icône).
  const SKY = [
    [20, [110, 190, 240]],
    [6, [255, 205, 110]],
    [0, [255, 143, 90]],
    [-5, [185, 70, 126]],
    [-12, [38, 40, 107]],
    [-18, [24, 26, 70]]
  ];
  const rgb = c => 'rgb(' + c.map(Math.round).join(',') + ')';

  /* ---------- État ---------- */
  // #224 : décoché par défaut (carte plus calme, moins de batterie) ; un choix déjà fait est gardé.
  let enabled = store.get('charly-sky', false),
    lightCanvas = null,
    flowCanvas = null,
    lctx = null,
    fctx = null,
    W = 0,
    H = 0,
    dpr = 1,
    raf = 0,
    shownT = 0,
    targetT = 0,
    lightDirty = true,
    field = null,
    particles = [],
    drops = [],
    lastHour = null;
  const RAIN = 0.3; // mm/h : en dessous, pas de gouttes dessinées
  const CELL = 24; // taille d'une case du champ de vent (px CSS)
  const LCELL = 14; // taille d'une case de lumière (px CSS), lissée par le navigateur

  const motionOff = () => document.body.classList.contains('reduce-motion');
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const active = () => enabled && map && !document.hidden && !activeUniverse();

  function instant() {
    const x = dateFor(day);
    x.setHours(hour, 0, 0, 0);
    return x.getTime();
  }

  /* ---------- Calques ---------- */
  function mount() {
    if (lightCanvas || !map) return;
    const host = map.getCanvasContainer(),
      base = map.getCanvas();
    lightCanvas = document.createElement('canvas');
    lightCanvas.className = 'sky-layer sky-light';
    flowCanvas = document.createElement('canvas');
    flowCanvas.className = 'sky-layer sky-flow';
    // Juste au-dessus du fond de carte, sous les repères (ajoutés ensuite dans le même conteneur).
    base.after(lightCanvas, flowCanvas);
    lctx = lightCanvas.getContext('2d');
    fctx = flowCanvas.getContext('2d');
    resize();
    map.on('resize', resize);
    map.on('move', moved);
  }
  function resize() {
    if (!lightCanvas) return;
    const c = map.getContainer();
    W = c.clientWidth;
    H = c.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    lightCanvas.width = Math.ceil(W / LCELL) + 1;
    lightCanvas.height = Math.ceil(H / LCELL) + 1;
    flowCanvas.width = Math.round(W * dpr);
    flowCanvas.height = Math.round(H * dpr);
    for (const el of [lightCanvas, flowCanvas]) {
      el.style.width = W + 'px';
      el.style.height = H + 'px';
    }
    lightCanvas.style.width = lightCanvas.width * LCELL + 'px';
    lightCanvas.style.height = lightCanvas.height * LCELL + 'px';
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    particles = [];
    drops = [];
    lightDirty = true;
    computeField();
  }
  let moveFrame = 0;
  function moved() {
    lightDirty = true;
    if (!moveFrame)
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        computeField();
        if (fctx) fctx.clearRect(0, 0, W, H);
      });
  }

  /* ---------- Lumière ---------- */
  function paintLight() {
    if (!lctx) return;
    const cols = lightCanvas.width,
      rows = lightCanvas.height,
      img = lctx.createImageData(cols, rows),
      s = sunAt(shownT),
      soften = dark() ? 0.45 : 0; // le thème sombre est déjà nocturne : lumière adoucie
    // Sans rotation ni inclinaison, la longitude ne dépend que de x et la latitude que de y.
    const lon = Array.from({ length: cols }, (_, i) => map.unproject([i * LCELL, 0]).lng),
      lat = Array.from({ length: rows }, (_, j) => map.unproject([0, j * LCELL]).lat);
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        let c = ramp(LIGHT, altitude(s, lat[j], lon[i]));
        const f = field && sample(i * LCELL, j * LCELL);
        if (f && f.cloud > 0) {
          // Ciel couvert : la lumière se ternit (gris bleuté), surtout de jour ; la pluie fonce encore.
          const k = Math.min(1, f.cloud / 100) * 0.2 + Math.min(1, f.rain / 3) * 0.14;
          c = c.map((v, n) => v * (1 - k) + v * [0.78, 0.82, 0.9][n] * k);
        }
        const o = (j * cols + i) * 4;
        img.data[o] = c[0] + (255 - c[0]) * soften;
        img.data[o + 1] = c[1] + (255 - c[1]) * soften;
        img.data[o + 2] = c[2] + (255 - c[2]) * soften;
        img.data[o + 3] = 255;
      }
    lctx.putImageData(img, 0, 0);
    lightDirty = false;
  }

  /* ---------- Champ de vent, nuages et pluie (pondération inverse au carré des distances) ---------- */
  function computeField() {
    field = null;
    if (!map || !W) return;
    const pts = [],
      b = map.getBounds(),
      dx = (b.getEast() - b.getWest()) * 0.6,
      dy = (b.getNorth() - b.getSouth()) * 0.6;
    for (const [k, rec] of cached) {
      const [la, lo] = k.split(',').map(Number);
      if (lo < b.getWest() - dx || lo > b.getEast() + dx || la < b.getSouth() - dy || la > b.getNorth() + dy) continue;
      const w = at(rec.data, day, hour);
      if (!w || typeof w.wind !== 'number' || typeof w.direction !== 'number') continue;
      const p = map.project([lo, la]),
        to = (w.direction + 180) * rad; // direction météo : d'où vient le vent
      pts.push({
        x: p.x,
        y: p.y,
        u: Math.sin(to) * w.wind,
        v: -Math.cos(to) * w.wind,
        cloud: w.cloud ?? 0,
        rain: w.rain ?? 0
      });
    }
    if (!pts.length) return;
    const cols = Math.ceil(W / CELL) + 1,
      rows = Math.ceil(H / CELL) + 1,
      f = { cols, rows, u: new Float32Array(cols * rows), v: new Float32Array(cols * rows) };
    f.cloud = new Float32Array(cols * rows);
    f.rain = new Float32Array(cols * rows);
    let raining = 0;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = i * CELL,
          y = j * CELL;
        let sw = 0,
          u = 0,
          v = 0,
          cl = 0,
          rn = 0,
          sl = 0;
        for (const p of pts) {
          const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + 400,
            w = 1 / d2;
          sw += w;
          u += p.u * w;
          v += p.v * w;
          // Nuages et pluie restent locaux (puissance 4) : une averse à Toulouse ne doit pas noyer toute la carte.
          sl += w * w;
          cl += p.cloud * w * w;
          rn += p.rain * w * w;
        }
        const o = j * cols + i;
        f.u[o] = u / sw;
        f.v[o] = v / sw;
        f.cloud[o] = cl / sl;
        f.rain[o] = rn / sl;
        if (f.rain[o] > RAIN) raining++;
      }
    f.rainShare = raining / (cols * rows);
    field = f;
    lightDirty = true;
  }
  function sample(x, y) {
    const f = field,
      i = Math.max(0, Math.min(f.cols - 1, Math.round(x / CELL))),
      j = Math.max(0, Math.min(f.rows - 1, Math.round(y / CELL))),
      o = j * f.cols + i;
    return { u: f.u[o], v: f.v[o], cloud: f.cloud[o], rain: f.rain[o] };
  }

  /* ---------- Particules ---------- */
  const spawn = p => {
    p.x = Math.random() * W;
    p.y = Math.random() * H;
    p.age = 0;
    p.life = 30 + Math.random() * 50;
    return p;
  };
  function flow() {
    if (!fctx) return;
    // Traînées : l'image précédente s'efface doucement au lieu d'être effacée d'un coup.
    fctx.globalCompositeOperation = 'destination-in';
    fctx.fillStyle = 'rgba(0,0,0,0.86)';
    fctx.fillRect(0, 0, W, H);
    fctx.globalCompositeOperation = 'source-over';
    if (!field || motionOff()) return;
    const want = Math.round((W * H) / 1100);
    while (particles.length < want) particles.push(spawn({}));
    particles.length = want;
    const night = altitude(sunAt(shownT), map.getCenter().lat, map.getCenter().lng) < -4 || dark();
    fctx.lineCap = 'round';
    const groups = [[], [], []];
    for (const p of particles) {
      const s = sample(p.x, p.y),
        speed = Math.hypot(s.u, s.v),
        k = 0.045; // px par image et par km/h
      const nx = p.x + s.u * k + (s.u >= 0 ? 0.15 : -0.15),
        ny = p.y + s.v * k;
      if (++p.age > p.life || nx < 0 || ny < 0 || nx > W || ny > H || speed < 1) {
        spawn(p);
        continue;
      }
      groups[speed < 20 ? 0 : speed < 40 ? 1 : 2].push(p.x, p.y, nx, ny);
      p.x = nx;
      p.y = ny;
    }
    const colors = night
      ? ['rgba(205,225,255,.5)', 'rgba(255,255,255,.75)', 'rgba(255,190,140,.9)']
      : ['rgba(24,58,92,.5)', 'rgba(16,44,78,.68)', 'rgba(200,78,44,.8)'];
    groups.forEach((g, n) => {
      if (!g.length) return;
      fctx.strokeStyle = colors[n];
      fctx.lineWidth = n === 2 ? 1.8 : 1.3;
      fctx.beginPath();
      for (let i = 0; i < g.length; i += 4) {
        fctx.moveTo(g[i], g[i + 1]);
        fctx.lineTo(g[i + 2], g[i + 3]);
      }
      fctx.stroke();
    });
    rain(night);
  }
  function rain(night) {
    const want = Math.round(((W * H) / 1400) * Math.min(1, field.rainShare * 1.6));
    while (drops.length < want)
      drops.push({ x: Math.random() * W, y: Math.random() * H, z: 0.6 + Math.random() * 0.8 });
    drops.length = want;
    if (!want) return;
    fctx.strokeStyle = night ? 'rgba(190,215,255,.75)' : 'rgba(40,90,170,.55)';
    fctx.lineWidth = 1.2;
    fctx.beginPath();
    for (const d of drops) {
      const s = sample(d.x, d.y),
        vx = s.u * 0.08,
        vy = 4.5 * d.z;
      if (s.rain > RAIN) {
        fctx.moveTo(d.x, d.y);
        fctx.lineTo(d.x + vx, d.y + vy);
      }
      d.x += vx;
      d.y += vy;
      if (d.y > H || d.x < 0 || d.x > W || (s.rain <= RAIN && Math.random() < 0.08)) {
        d.x = Math.random() * W;
        d.y = Math.random() * H * 0.3;
      }
    }
    fctx.stroke();
  }

  /* ---------- Boucle ---------- */
  function frame() {
    raf = 0;
    if (!active()) return hide();
    show();
    if (Math.abs(targetT - shownT) > 1000) {
      // Glissement doux d'une heure à l'autre ; saut direct au-delà de 12 h (changement de jour).
      shownT = Math.abs(targetT - shownT) > 12 * 3600e3 || motionOff() ? targetT : shownT + (targetT - shownT) * 0.16;
      lightDirty = true;
    } else shownT = targetT;
    if (lightDirty) paintLight();
    flow();
    raf = requestAnimationFrame(frame);
  }
  function hide() {
    for (const el of [lightCanvas, flowCanvas]) if (el) el.hidden = true;
  }
  function show() {
    for (const el of [lightCanvas, flowCanvas]) if (el) el.hidden = false;
  }
  function start() {
    if (!raf && active()) raf = requestAnimationFrame(frame);
  }

  /* ---------- Curseur horaire ---------- */
  function paintTrack() {
    const el = $('hour');
    if (!el) return;
    const ref = selected || (map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : null);
    if (!enabled || !ref) return el.style.removeProperty('--hour-track');
    const x = dateFor(day),
      stops = [];
    for (let h = 0; h <= 23; h++) {
      x.setHours(h, 0, 0, 0);
      stops.push(
        rgb(ramp(SKY, altitude(sunAt(x.getTime()), ref.lat, ref.lon))) + ' ' + ((h / 23) * 100).toFixed(1) + '%'
      );
    }
    el.style.setProperty('--hour-track', 'linear-gradient(90deg,' + stops.join(',') + ')');
  }
  $('hour').addEventListener('input', () => {
    if (hour !== lastHour) {
      lastHour = hour;
      try {
        window.CharlyBridge?.haptic?.();
      } catch (e) {
        /* ancienne version de l'appli : pas de vibration */
      }
    }
  });

  /* ---------- API ---------- */
  function update() {
    if (!map) return;
    mount();
    targetT = instant();
    if (!shownT) shownT = targetT;
    lastHour = hour;
    computeField();
    paintTrack();
    start();
  }
  function setEnabled(on) {
    enabled = on;
    store.set('charly-sky', on);
    if (fctx) fctx.clearRect(0, 0, W, H);
    paintTrack();
    if (on) update();
    else hide();
  }
  document.addEventListener('visibilitychange', start);
  const toggle = $('skySetting');
  if (toggle) {
    toggle.checked = enabled;
    toggle.onchange = () => setEnabled(toggle.checked);
  }
  return {
    update,
    setEnabled,
    sunAt,
    altitude,
    get enabled() {
      return enabled;
    }
  };
})();
Charly.sky = Sky;
if (map) map.loaded() ? Sky.update() : map.once('load', () => Sky.update());
