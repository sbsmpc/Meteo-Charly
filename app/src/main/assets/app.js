'use strict';
/* Météo Charly 1.5 — carte météo pour la vie nomade. */

const $ = id => document.getElementById(id);
const API = 'https://api.open-meteo.com/v1/forecast';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const HOURLY = 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,precipitation_probability,precipitation,is_day';
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,sunrise,sunset';
const FRESH = 15 * 60e3;          // une prévision a plus de 15 min : on la rafraîchit
const KEEP = 7 * 864e5;           // au-delà de 7 jours, elle ne sert plus à rien
const STORE = 'charly-weather-v2';
const SPOTS = SpotData.load([]);

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* stockage plein : tant pis */ } }
};
try { localStorage.removeItem('weather-cache'); } catch (e) { /* ancien format 1.1 */ }

let day = 0, hour = new Date().getHours(), followNow = true;
let map = null, markers = [], visible = [], generation = 0, delay = null, statusTimer = null;
let selected = null, userMarker = null;
let sheetHidden = store.get('charly-sheet-hidden', false) === true;
let showSpots = store.get('charly-show-spots', true);
const cached = new Map();
for (const [k, v] of store.get(STORE, [])) if (v && v.data && v.data.hourly && Date.now() - v.at < KEEP) cached.set(k, v);

/* ---------- Petits outils ---------- */
const pad = n => String(n).padStart(2, '0');
const dateFor = d => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + d); return x; };
const isoDay = d => { const x = dateFor(d); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
const fmt = (o, d) => new Intl.DateTimeFormat('fr-FR', o).format(d);
const key = c => c.lat.toFixed(3) + ',' + c.lon.toFixed(3);
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const mm = v => (Math.round(v * 10) / 10).toLocaleString('fr-FR') + ' mm';
function h(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(cls, text, onclick, label) { const b = h('button', cls, text); b.type = 'button'; if (onclick) b.onclick = onclick; if (label) b.setAttribute('aria-label', label); return b; }
const dayShort = d => d === 0 ? 'Auj.' : d === 1 ? 'Dem.' : cap(fmt({ weekday: 'short' }, dateFor(d)).replace('.', ''));
const dayLong = d => d === 0 ? 'Aujourd’hui' : d === 1 ? 'Demain' : cap(fmt({ weekday: 'long', day: 'numeric', month: 'long' }, dateFor(d)));

function status(text, ms) {
  clearTimeout(statusTimer);
  $('status').textContent = text || '';
  if (text && ms) statusTimer = setTimeout(() => { $('status').textContent = ''; }, ms);
}

/* ---------- Météo : codes WMO, couleurs, verdict ---------- */
function sky(c, night) {
  if (c === 0) return night ? ['🌙', 'Nuit claire'] : ['☀️', 'Grand soleil'];
  if (c === 1) return night ? ['🌙', 'Nuit peu nuageuse'] : ['🌤️', 'Belles éclaircies'];
  if (c === 2) return [night ? '☁️' : '⛅', 'Partiellement nuageux'];
  if (c === 3) return ['☁️', 'Couvert'];
  if (c === 45 || c === 48) return ['🌫️', 'Brouillard'];
  if (c >= 51 && c <= 55) return ['🌦️', 'Bruine'];
  if (c === 56 || c === 57 || c === 66 || c === 67) return ['🧊', 'Pluie verglaçante'];
  if (c >= 61 && c <= 65) return ['🌧️', c === 65 ? 'Forte pluie' : 'Pluie'];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['🌨️', 'Neige'];
  if (c >= 80 && c <= 82) return ['🌦️', c === 82 ? 'Fortes averses' : 'Averses'];
  if (c >= 95) return ['⛈️', 'Orages'];
  return ['⛅', 'Variable'];
}

const STOPS = [[-10, [110, 126, 214]], [0, [110, 172, 230]], [8, [104, 200, 188]], [15, [160, 214, 112]], [22, [250, 208, 82]], [28, [247, 156, 66]], [35, [229, 88, 70]]];
function tempColor(t) {
  if (t <= STOPS[0][0]) return 'rgb(' + STOPS[0][1] + ')';
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i], [t0, c0] = STOPS[i - 1];
    if (t <= t1) { const f = (t - t0) / (t1 - t0); return 'rgb(' + c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',') + ')'; }
  }
  return 'rgb(' + STOPS[STOPS.length - 1][1] + ')';
}

function verdict(w) {
  const g = w.gust || 0, t = w.t, c = w.code;
  if (c >= 95) return '⚡ Orages annoncés : on évite les pins, les crêtes et le bivouac sous les arbres.';
  if (g >= 75) return '🌬️ Rafales musclées : auvent rangé, toit baissé, nez du van face au vent.';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return '❄️ Neige : chaînes, antigel, et la couette double épaisseur.';
  if (c === 56 || c === 57 || c === 66 || c === 67) return '🧊 Verglas possible : la route attendra bien un café de plus.';
  if ((w.rain || 0) >= 2 || c === 65 || c === 82) return '☔ Grosse pluie : journée bouquins, thé et câlins dans le van.';
  if (t >= 33) return '🥵 Cagnard : cap sur l’ombre, la mer ou l’altitude. T-shirt facultatif, crème solaire obligatoire.';
  if (t <= 2) return '🥶 Ça pique : chauffage, bouillotte et pantoufles en laine.';
  if (g >= 50) return '💨 Ça souffle : attention aux portes et au linge qui sèche dehors.';
  if ((w.rainP || 0) >= 60) return '🌂 Averses probables : parapluie à portée de main.';
  if (c === 45 || c === 48) return '🌫️ Brouillard : phares allumés et on roule cool.';
  if (w.night && c <= 1) return '✨ Nuit claire : idéal pour compter les étoiles… à deux, c’est mieux.';
  if (c <= 1 && t >= 17 && t <= 29) return '😎 Grand bleu : feu vert pour la route… ou pour la sieste.';
  return '🚐 Rien à signaler : la route est à toi.';
}

/* ---------- Données ---------- */
function at(data, d, hh) {
  const H = data.hourly, i = H.time.indexOf(isoDay(d) + 'T' + pad(hh) + ':00');
  if (i < 0 || H.temperature_2m[i] == null || H.weather_code[i] == null) return null;
  return {
    t: H.temperature_2m[i], feel: H.apparent_temperature?.[i], code: H.weather_code[i],
    wind: H.wind_speed_10m?.[i], gust: H.wind_gusts_10m?.[i], rainP: H.precipitation_probability?.[i],
    rain: H.precipitation?.[i], night: H.is_day?.[i] === 0
  };
}
function dayOf(data, d) {
  const D = data.daily; if (!D) return null;
  const i = D.time.indexOf(isoDay(d)); if (i < 0 || D.temperature_2m_max[i] == null) return null;
  return {
    code: D.weather_code[i], max: D.temperature_2m_max[i], min: D.temperature_2m_min[i], rain: D.precipitation_sum?.[i],
    rainP: D.precipitation_probability_max?.[i], gust: D.wind_gusts_10m_max?.[i], rise: D.sunrise?.[i], set: D.sunset?.[i]
  };
}
const stale = c => { const v = cached.get(key(c)); return !v || Date.now() - v.at > FRESH; };

function saveCache() {
  if (cached.size > 800) for (const k of Array.from(cached.keys()).slice(0, cached.size - 600)) cached.delete(k);
  store.set(STORE, Array.from(cached.entries()).slice(-60));
}

async function fetchMany(places) {
  const q = new URLSearchParams({
    latitude: places.map(c => c.lat.toFixed(4)).join(','), longitude: places.map(c => c.lon.toFixed(4)).join(','),
    hourly: HOURLY, daily: DAILY, forecast_days: '7', timezone: 'auto'
  });
  const r = await fetch(API + '?' + q);
  if (!r.ok) throw Error('HTTP ' + r.status);
  const raw = await r.json(), list = Array.isArray(raw) ? raw : [raw];
  places.forEach((c, i) => {
    const j = list[i];
    if (j && j.hourly && j.hourly.time) { const k = key(c); cached.delete(k); cached.set(k, { at: Date.now(), data: { hourly: j.hourly, daily: j.daily } }); }
  });
  saveCache();
}

/* ---------- Sélecteur jour / heure ---------- */
function syncControls() {
  const days = $('days'); days.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const b = btn(i === day ? 'active' : '', dayShort(i), () => { day = i; followNow = false; syncControls(); draw(); });
    b.setAttribute('aria-pressed', String(i === day));
    b.append(h('strong', null, dateFor(i).getDate()));
    days.append(b);
  }
  $('dateLabel').textContent = dayLong(day);
  $('hour').value = hour;
  $('hourLabel').textContent = pad(hour) + ':00';
  $('now').classList.toggle('on', followNow);
}
$('hour').addEventListener('input', e => { hour = +e.target.value; followNow = false; syncControls(); draw(); });
$('now').onclick = () => { goNow(); draw(); };
function goNow() { day = 0; hour = new Date().getHours(); followNow = true; syncControls(); }
function setSheetHidden(hidden, refreshMap = true) {
  sheetHidden = hidden;
  document.body.classList.toggle('sheet-hidden', hidden);
  $('sheet').hidden = hidden;
  const toggle = $('toggleSheet');
  toggle.setAttribute('aria-expanded', String(!hidden));
  toggle.setAttribute('aria-label', hidden ? 'Afficher les prévisions' : 'Masquer les prévisions');
  toggle.title = hidden ? 'Afficher les prévisions' : 'Masquer les prévisions';
  toggle.firstElementChild.textContent = hidden ? '▴' : '▾';
  store.set('charly-sheet-hidden', hidden);
  if (refreshMap && map) schedule();
}
$('toggleSheet').onclick = () => setSheetHidden(!sheetHidden);
$('handle').onclick = () => setSheetHidden(true);
$('info').onclick = () => $('about').showModal();
$('close').onclick = () => $('about').close();

/* ---------- Villes visibles ---------- */
function blockers() {
  return [document.querySelector('.top'), $('sheet'), document.querySelector('.tools')].map(e => e.getBoundingClientRect());
}
function findCities() {
  const style = map.getStyle();
  const layers = style ? style.layers.filter(l => l['source-layer'] === 'place' && l.type === 'symbol').map(l => l.id) : [];
  const w = map.getContainer().clientWidth, hgt = map.getContainer().clientHeight;
  const all = [], seen = new Set();
  for (const f of layers.length ? map.queryRenderedFeatures({ layers }) : []) {
    if (f.geometry.type !== 'Point') continue;
    const p = f.properties, cls = p.class || p.type || '';
    const rank = { city: 0, town: 1, village: 2, municipality: 2, hamlet: 3, suburb: 4 }[cls];
    if (rank == null) continue;
    const name = p['name:fr'] || p.name || p['name:latin']; if (!name) continue;
    let [lon, lat] = f.geometry.coordinates; lon = ((lon + 180) % 360 + 360) % 360 - 180;
    const c = { name, lat, lon, kind: 'city', rank: rank * 100 + (Number(p.rank) || 0) };
    if (!seen.has(key(c))) { seen.add(key(c)); all.push(c); }
  }
  if (selected && selected.kind !== 'me' && map.getBounds().contains([selected.lon, selected.lat])) {
    const k = key(selected);
    for (let i = all.length - 1; i >= 0; i--) if (key(all[i]) === k) all.splice(i, 1);
    all.unshift({ ...selected, rank: -1 });
  }
  all.sort((a, b) => a.rank - b.rank);
  const rects = blockers(), chosen = [], pts = [];
  for (const c of all) {
    const p = map.project([c.lon, c.lat]);
    if (p.x < 40 || p.x > w - 40 || p.y < 40 || p.y > hgt - 10) continue;
    if (c.rank >= 0 && rects.some(r => p.x > r.left - 50 && p.x < r.right + 50 && p.y > r.top - 6 && p.y < r.bottom + 46)) continue;
    if (pts.some(q => Math.abs(q.x - p.x) < 104 && Math.abs(q.y - p.y) < 48)) continue;
    pts.push(p); chosen.push(c);
    if (chosen.length >= 35) break;
  }
  return chosen;
}

async function refresh() {
  if (!map) return;
  const ticket = ++generation;
  visible = findCities(); draw();
  if (!visible.length) {
    if (!map.loaded()) { map.once('idle', schedule); return; }
    if (!selected) status(map.getZoom() < 5 ? 'Zoome pour voir les villes' : 'Aucune ville par ici', 3000);
    return;
  }
  const missing = visible.filter(stale);
  if (!missing.length) { if ($('status').textContent.startsWith('Actualisation')) status(''); return; }
  status('Actualisation météo…');
  try {
    await fetchMany(missing);
    if (ticket === generation) { draw(); status(''); }
  } catch (e) {
    if (ticket === generation) status(navigator.onLine === false ? 'Hors ligne · dernières prévisions connues' : 'Météo injoignable · dernières prévisions connues', 6000);
  }
}
function schedule() { clearTimeout(delay); delay = setTimeout(refresh, 350); }

/* ---------- Marqueurs ---------- */
function draw() {
  renderPlace();
  if (!map) return;
  markers.forEach(m => m.remove()); markers = [];
  const sk = selected ? key(selected) : null;
  let n = 0;
  for (const c of visible) {
    const rec = cached.get(key(c)); if (!rec) continue;
    const w = at(rec.data, day, hour); if (!w) continue;
    const [ico, label] = sky(w.code, w.night), t = Math.round(w.t);
    const el = btn('wx' + (key(c) === sk ? ' selected' : ''), null, null, c.name + ', ' + t + ' degrés, ' + label);
    const temp = h('span', 'wx-temp', t + '°'); temp.style.background = tempColor(w.t);
    el.append(h('span', 'wx-ico', ico), temp, h('span', 'wx-name', c.name));
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      if (key(c) === sk) { setSheetHidden(false); return; }
      selectPlace({ name: c.name, sub: c.sub || '', lat: c.lat, lon: c.lon, kind: c.kind || 'city', index: c.index }, { fly: false });
    });
    markers.push(new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] }).setLngLat([c.lon, c.lat]).addTo(map));
    n++;
  }
  $('count').textContent = n ? n + (n > 1 ? ' lieux' : ' lieu') + ' sur la carte' : 'Déplace la carte pour explorer';
}

/* ---------- Fiche détaillée d’un lieu ---------- */
function stat(icon, label, value, note, warn) {
  const s = h('div', 'stat' + (warn ? ' warn' : ''));
  s.append(h('span', null, icon + ' ' + label), h('b', null, value));
  if (note) s.append(h('small', null, note));
  return s;
}

function renderPlace(message) {
  const box = $('place');
  if (!selected) return;
  const p = selected, rec = cached.get(key(p));
  const head = h('div', 'place-head'), title = h('div');
  title.append(h('h2', null, p.name), h('small', null, [p.sub, p.lat.toFixed(4) + ', ' + p.lon.toFixed(4)].filter(Boolean).join(' · ')));
  head.append(title, btn('icon-btn', '✕', closePlace, 'Fermer la fiche'));
  const parts = [head];
  const scrollHours = box.querySelector('.hours')?.scrollLeft;

  if (!rec) parts.push(h('div', 'loading', message || 'Chargement de la météo…'));
  else {
    const d = rec.data, w = at(d, day, hour), dd = dayOf(d, day);
    if (!w) parts.push(h('div', 'loading', 'Pas de prévision pour ce créneau'));
    else {
      const [ico, label] = sky(w.code, w.night);
      const now = h('div', 'now'); now.style.setProperty('--tc', tempColor(w.t));
      const main = h('div', 'now-main');
      main.append(h('div', 'now-temp', Math.round(w.t) + '°'), h('div', 'now-desc', label + (w.feel != null ? ' · ressenti ' + Math.round(w.feel) + '°' : '')));
      const when = h('div', 'now-when'); when.append(h('strong', null, dayLong(day)), h('span', null, pad(hour) + ':00'));
      now.append(h('span', 'now-ico', ico), main, when);
      parts.push(now, h('p', 'verdict', verdict(w)));

      const stats = h('div', 'stats');
      stats.append(stat('💨', 'Vent', Math.round(w.wind ?? 0) + ' km/h', w.gust != null ? 'rafales ' + Math.round(w.gust) : '', (w.gust || 0) >= 50));
      stats.append(stat('💧', 'Pluie', (w.rainP ?? '—') + ' %', w.rain ? mm(w.rain) : 'au sec', (w.rainP || 0) >= 60));
      if (dd && dd.rise) stats.append(stat('🌅', 'Soleil', dd.rise.slice(11) + '–' + dd.set.slice(11), dd.rain ? mm(dd.rain) + ' sur la journée' : 'journée sèche'));
      parts.push(stats);
    }

    // Heure par heure, sur le jour choisi
    parts.push(h('div', 'section-title', 'HEURE PAR HEURE · ' + dayLong(day).toUpperCase()));
    const strip = h('div', 'hours');
    for (let i = 0; i < 24; i++) {
      const x = at(d, day, i); if (!x) continue;
      const b = btn(i === hour ? 'active' : '', null, () => { hour = i; followNow = false; syncControls(); draw(); }, i + ' heures');
      b.append(h('span', null, pad(i) + 'h'), h('i', null, sky(x.code, x.night)[0]), h('b', null, Math.round(x.t) + '°'), h('small', null, (x.rainP || 0) >= 20 ? x.rainP + '%' : ''));
      strip.append(b);
    }
    parts.push(strip);

    // Semaine
    const week = [];
    for (let i = 0; i < 7; i++) { const x = dayOf(d, i); if (x) week.push([i, x]); }
    if (week.length) {
      parts.push(h('div', 'section-title', '7 JOURS'));
      const lo = Math.min(...week.map(([, x]) => x.min)), hi = Math.max(...week.map(([, x]) => x.max)), span = Math.max(1, hi - lo);
      const list = h('div', 'week');
      for (const [i, x] of week) {
        const b = btn(i === day ? 'active' : '', null, () => { day = i; followNow = false; syncControls(); draw(); });
        const bar = h('div', 'bar'), fill = h('i');
        fill.style.left = ((x.min - lo) / span * 100) + '%';
        fill.style.width = Math.max(4, (x.max - x.min) / span * 100) + '%';
        fill.style.background = 'linear-gradient(90deg,' + tempColor(x.min) + ',' + tempColor(x.max) + ')';
        bar.append(fill);
        b.append(h('span', 'w-day', dayShort(i)), h('span', 'w-ico', sky(x.code, false)[0]),
          h('span', 'w-rain', (x.rainP || 0) >= 20 ? '💧' + x.rainP + '%' : ''), h('span', 'w-min', Math.round(x.min) + '°'), bar, h('span', 'w-max', Math.round(x.max) + '°'));
        b.setAttribute('aria-label', dayLong(i) + ', de ' + Math.round(x.min) + ' à ' + Math.round(x.max) + ' degrés');
        list.append(b);
      }
      parts.push(list);
    }
  }

  // Actions
  const actions = h('div', 'actions');
  const copyLabel = '📋 Copier GPS';
  const copy = btn('', copyLabel, async () => {
    const v = p.lat.toFixed(6) + ', ' + p.lon.toFixed(6);
    let ok = false;
    try {
      if (window.CharlyBridge) ok = !!window.CharlyBridge.copy(v);
      else { await navigator.clipboard.writeText(v); ok = true; }
    } catch (e) { ok = false; }
    copy.textContent = ok ? '✓ Coordonnées copiées' : 'Copie impossible';
    setTimeout(() => { copy.textContent = copyLabel; }, 1800);
  });
  actions.append(copy);
  if (p.kind === 'spot' && window.editSpotById) actions.append(btn('', '✎ Modifier', () => window.editSpotById(p.spotId)));
  else if (window.addSpotAt) actions.append(btn('', '＋ Spot', () => window.addSpotAt(p.lat,p.lon,p.name)));
  if (p.kind !== 'me') actions.append(btn('primary', '🧭 Y aller', () => navigateTo(p)));
  else actions.append(btn('primary', '◎ Recentrer', () => flyToPlace(p, true)));
  parts.push(actions);

  box.replaceChildren(...parts);
  const strip = box.querySelector('.hours');
  if (strip) {
    if (scrollHours != null) strip.scrollLeft = scrollHours;
    const act = strip.querySelector('.active');
    if (act && (act.offsetLeft < strip.scrollLeft || act.offsetLeft + act.offsetWidth > strip.scrollLeft + strip.clientWidth))
      strip.scrollLeft = act.offsetLeft - strip.clientWidth / 2 + act.offsetWidth / 2;
  }
}

function navigateTo(p) {
  if (window.CharlyBridge && window.CharlyBridge.navigate) window.CharlyBridge.navigate(p.lat, p.lon, p.name);
  else window.open('https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lon, '_blank', 'noopener');
}

function selectPlace(p, opt = {}) {
  selected = p;
  if (opt.reveal !== false) setSheetHidden(false, false);
  document.body.classList.add('has-place');
  document.body.classList.remove('collapsed');
  $('place').hidden = false;
  $('sheet').scrollTop = 0;
  highlightSpot();
  renderPlace();
  if (opt.fly !== false) requestAnimationFrame(() => flyToPlace(p));
  else { draw(); schedule(); requestAnimationFrame(() => ensureVisible(p)); }
  if (p.kind !== 'me') store.set('charly-last-place', p);
  if (stale(p)) fetchMany([p]).then(() => draw()).catch(() => {
    if (selected === p && !cached.has(key(p))) renderPlace(navigator.onLine === false ? 'Hors ligne : pas encore de prévision pour ce lieu' : 'Météo indisponible pour l’instant');
  });
}

function closePlace() {
  selected = null;
  document.body.classList.remove('has-place');
  $('place').hidden = true; $('place').replaceChildren();
  store.set('charly-last-place', null);
  highlightSpot(); draw(); schedule();
}

// Zone de carte réellement visible entre la barre de recherche et le panneau (déplié au maximum).
function freeArea() {
  const H = map.getContainer().clientHeight, W = map.getContainer().clientWidth;
  const top = document.querySelector('.top').getBoundingClientRect().bottom + 10;
  const wide = window.innerWidth >= 760;
  const bottom = wide || sheetHidden ? H - 20 : Math.min($('sheet').getBoundingClientRect().top, H * 0.36) - 10;
  const left = wide && !sheetHidden ? $('sheet').getBoundingClientRect().right + 10 : 0;
  return { top, bottom, left, right: W, H, W };
}
function flyToPlace(p, keepZoom) {
  if (!map) return;
  const a = freeArea();
  const target = [(a.left + a.right) / 2, (a.top + a.bottom) / 2 + 24];
  map.flyTo({ center: [p.lon, p.lat], zoom: keepZoom ? map.getZoom() : Math.max(map.getZoom(), 10),
    offset: [target[0] - a.W / 2, target[1] - a.H / 2], duration: 900, essential: true });
}
function ensureVisible(p) {
  if (!map) return;
  const a = freeArea(), q = map.project([p.lon, p.lat]);
  if (q.y < a.top + 40 || q.y > a.bottom || q.x < a.left + 30 || q.x > a.right - 30) flyToPlace(p, true);
}

/* ---------- Mes spots ---------- */
function spotFeatures() {
  return SPOTS.map((d, i) => ({ type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [d.lon, d.lat] }, properties: { index: i, name: d.name } }));
}
function updateSpots() {
  if (map && map.getSource('charly-spots')) map.getSource('charly-spots').setData({type:'FeatureCollection', features:spotFeatures()});
  highlightSpot();
}
function addSpots() {
  const features = spotFeatures();
  map.addSource('charly-spots', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  const vis = showSpots ? 'visible' : 'none';
  map.addLayer({ id: 'charly-halo', type: 'circle', source: 'charly-spots', layout: { visibility: vis }, filter: ['==', ['get', 'index'], -1],
    paint: { 'circle-radius': 16, 'circle-color': '#17807a', 'circle-opacity': 0.22, 'circle-stroke-width': 2, 'circle-stroke-color': '#17807a' } });
  map.addLayer({ id: 'charly-dots', type: 'circle', source: 'charly-spots', layout: { visibility: vis },
    paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3.5, 10, 6, 15, 8], 'circle-color': '#0f4c4f', 'circle-stroke-width': 2, 'circle-stroke-color': '#ffc94a' } });
  try {
    map.addLayer({ id: 'charly-labels', type: 'symbol', source: 'charly-spots', minzoom: 11, layout: { visibility: vis, 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-max-width': 9 },
      paint: { 'text-color': '#0f4c4f', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
  } catch (e) { /* étiquettes facultatives */ }
  map.on('click', e => {
    if (!showSpots || (window.spotMapClickBlocked && window.spotMapClickBlocked())) return;
    const p = e.point, r = 16;
    const fs = map.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: ['charly-dots'] });
    if (!fs.length) return;
    fs.sort((a, b) => map.project(a.geometry.coordinates).dist(p) - map.project(b.geometry.coordinates).dist(p));
    selectSpot(fs[0].properties.index);
  });
  map.on('mouseenter', 'charly-dots', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'charly-dots', () => { map.getCanvas().style.cursor = ''; });
  highlightSpot();
}
function selectSpot(i) {
  const d = SPOTS[i]; if (!d) return;
  selectPlace({ name: d.name, sub: '◆ ' + d.country, lat: d.lat, lon: d.lon, kind: 'spot', index: i, spotId: d.id, description: d.description || '' });
}
function highlightSpot() {
  if (!map || !map.getLayer('charly-halo')) return;
  map.setFilter('charly-halo', ['==', ['get', 'index'], selected && selected.kind === 'spot' ? selected.index : -1]);
}
function applySpotsVisibility() {
  $('favorites').setAttribute('aria-pressed', String(showSpots));
  if (!map) return;
  for (const id of ['charly-dots', 'charly-halo', 'charly-labels']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', showSpots ? 'visible' : 'none');
}
$('favorites').onclick = () => {
  showSpots = !showSpots; store.set('charly-show-spots', showSpots); applySpotsVisibility();
  status(showSpots ? '◆ Spots affichés' : 'Spots masqués', 1500);
};

/* ---------- Recherche ---------- */
function localMatches(q) {
  const n = norm(q), out = [];
  SPOTS.forEach((d, i) => { const name = norm(d.name); if (name.includes(n)) out.push({ d, i, score: name.startsWith(n) ? 0 : 1 }); });
  return out.sort((a, b) => a.score - b.score).slice(0, 6);
}
function resultButton(icon, title, sub, onclick) {
  const b = btn('', null, () => { hideResults(); onclick(); });
  const t = h('span'); t.append(document.createTextNode(title)); if (sub) t.append(h('span', 'r-sub', sub));
  b.append(h('span', 'r-ico', icon), t);
  return b;
}
function renderResults(local, remote) {
  const box = $('results'), parts = [];
  if (local.length) {
    parts.push(h('h3', null, 'MES SPOTS'));
    for (const { d, i } of local) parts.push(resultButton('◆', d.name, d.country, () => { if (!showSpots) { showSpots = true; applySpotsVisibility(); } selectSpot(i); }));
  }
  if (remote === 'loading') parts.push(h('div', 'r-empty', 'Recherche des villes…'));
  else if (remote === 'error') parts.push(h('div', 'r-empty', 'Recherche de villes indisponible (connexion ?)'));
  else if (Array.isArray(remote)) {
    if (remote.length) {
      parts.push(h('h3', null, 'VILLES'));
      for (const c of remote) {
        const sub = [c.admin1, c.country].filter(Boolean).join(', ');
        parts.push(resultButton('⌖', c.name, sub, () => {
          $('query').value = c.name;
          selectPlace({ name: c.name, sub, lat: c.latitude, lon: c.longitude, kind: 'search' });
        }));
      }
    } else if (!local.length) parts.push(h('div', 'r-empty', 'Rien trouvé. Même Charly ne connaît pas ce coin-là.'));
  } else if (!local.length) parts.push(h('div', 'r-empty', 'Appuie sur Entrée pour chercher une ville'));
  else parts.push(h('div', 'r-empty', 'Entrée pour chercher aussi les villes'));
  box.replaceChildren(...parts);
  box.hidden = false;
}
let lastRemote = { q: '', list: null };
function remoteFor(q) { return lastRemote.q === q ? lastRemote.list : null; }
function hideResults() { $('results').hidden = true; }
$('query').addEventListener('input', () => {
  const q = $('query').value.trim();
  if (q.length < 2) { hideResults(); return; }
  renderResults(localMatches(q), remoteFor(q));
});
$('query').addEventListener('focus', () => { if ($('query').value.trim().length >= 2) renderResults(localMatches($('query').value.trim()), remoteFor($('query').value.trim())); });
$('search').onsubmit = async e => {
  e.preventDefault();
  const q = $('query').value.trim(); if (!q) return;
  $('query').blur();
  const local = localMatches(q);
  renderResults(local, 'loading');
  try {
    const r = await fetch(GEO + '?' + new URLSearchParams({ name: q, count: 8, language: 'fr' }));
    if (!r.ok) throw Error();
    const j = await r.json();
    lastRemote = { q, list: j.results || [] };
    if ($('query').value.trim() === q) renderResults(local, lastRemote.list);
  } catch (err) { renderResults(local, 'error'); }
};
document.addEventListener('pointerdown', e => { if (!e.target.closest('.top')) hideResults(); });

/* ---------- Ma position ---------- */
function showUser(lat, lon) {
  if (!map) return;
  if (!userMarker) {
    const el = btn('me-camper', null, event => {
      event.stopPropagation();
      const point = userMarker.getLngLat();
      selectPlace({ name: 'Ma position', sub: 'Ici et maintenant', lat: point.lat, lon: point.lng, kind: 'me' }, { fly: false });
    }, 'Mon camping-car · afficher la météo');
    const image = h('img'); image.src = './campervan.svg'; image.alt = ''; image.draggable = false;
    el.append(image);
    userMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' });
  }
  userMarker.setLngLat([lon, lat]).addTo(map);
}
$('locate').onclick = () => {
  if (!navigator.geolocation) return status('Géolocalisation indisponible', 4000);
  $('locate').classList.add('busy');
  status('Je cherche où tu es garé…');
  navigator.geolocation.getCurrentPosition(pos => {
    $('locate').classList.remove('busy'); status('');
    const lat = pos.coords.latitude, lon = pos.coords.longitude;
    showUser(lat, lon);
    selectPlace({ name: 'Ma position', sub: 'Ici et maintenant', lat, lon, kind: 'me' });
  }, err => {
    $('locate').classList.remove('busy');
    status(err.code === 1 ? 'Position refusée · autorise-la dans les réglages Android' : 'Position introuvable pour l’instant', 5000);
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
};

/* ---------- Cycle de vie (appelé par l’activité Android) ---------- */
window.charlyBack = () => {
  if (window.spotBack && window.spotBack()) return true;
  if ($('about').open) { $('about').close(); return true; }
  if (!$('results').hidden) { hideResults(); return true; }
  if (selected) { closePlace(); return true; }
  return false;
};
window.charlyResume = () => {
  if (followNow) goNow(); else syncControls();
  draw(); schedule();
  if (selected && stale(selected)) fetchMany([selected]).then(() => draw()).catch(() => {});
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) window.charlyResume(); });
setInterval(() => { if (followNow && new Date().getHours() !== hour) { goNow(); draw(); } }, 60e3);

new ResizeObserver(() => {
  document.documentElement.style.setProperty('--sheet-h', $('sheet').offsetHeight + 'px');
}).observe($('sheet'));

/* ---------- Démarrage ---------- */
syncControls();
setSheetHidden(sheetHidden, false);
applySpotsVisibility();
try {
  const view = store.get('charly-view', null);
  map = new maplibregl.Map({
    container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
    center: view && Array.isArray(view.c) ? view.c : [5, 46], zoom: view && typeof view.z === 'number' ? view.z : 5,
    minZoom: 2, maxZoom: 17, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false
  });
  map.touchZoomRotate.disableRotation();
  map.on('load', () => {
    addSpots();
    if(window.installSpotMapActions) window.installSpotMapActions();
    status('');
    const last = store.get('charly-last-place', null);
    if (last && last.kind === 'spot') {
      const i = last.spotId ? SPOTS.findIndex(d=>d.id===last.spotId) : SPOTS.findIndex(d=>d.lat===last.lat && d.lon===last.lon && d.name===last.name);
      if(i>=0){const d=SPOTS[i];selectPlace({name:d.name,sub:'◆ '+d.country,lat:d.lat,lon:d.lon,kind:'spot',index:i,spotId:d.id,description:d.description},{fly:false,reveal:false});}
    } else if (last && typeof last.lat === 'number' && typeof last.lon === 'number') selectPlace(last, { fly: false, reveal: false });
    schedule();
  });
  map.on('moveend', () => { schedule(); const c = map.getCenter(); store.set('charly-view', { c: [+c.lng.toFixed(5), +c.lat.toFixed(5)], z: +map.getZoom().toFixed(2) }); });
  map.on('error', () => { if (!map.isStyleLoaded()) status('Carte indisponible · vérifie la connexion'); });
} catch (e) {
  status('Carte indisponible : WebGL ou connexion nécessaire');
}
