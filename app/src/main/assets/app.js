'use strict';
/* Météo Charly 3.8 — carte météo pour la vie nomade. */

const $ = id => document.getElementById(id);
const API = 'https://api.open-meteo.com/v1/forecast';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
// 13 variables au lieu de 20 : Open-Meteo décompte 1 appel par lieu et par tranche de 10 variables.
// Les maxima/minima/cumuls quotidiens et le jour/nuit sont recalculés localement (completeForecast).
const HOURLY =
  'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,precipitation_probability,precipitation,wind_direction_10m,cloud_cover';
const DAILY = 'sunrise,sunset,sunshine_duration,shortwave_radiation_sum';
const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const FRESH = 30 * 60e3; // les modèles sont recalculés au mieux toutes les heures : 30 min suffisent
const KEEP = 7 * 864e5; // au-delà de 7 jours, elle ne sert plus à rien
const STORE = 'charly-weather-v2';
const SPOTS = SpotData.load(typeof destinations !== 'undefined' ? destinations : []);

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {
      /* stockage plein : tant pis */
    }
  }
};
CharlyI18n.start(); // #81 : langue et textes de la page, avant tout rendu
// Numéro de version : écrit une fois dans index.html (À propos), repris dans les deux textes traduits.
// Audit 5.0 : « 5.0 » comme « 4.8.7 » (sinon, depuis la 4.9, À propos restait en français dans toutes les langues).
{
  const v = (document.getElementById('aboutVersion')?.textContent.match(/\d+\.\d+(?:\.\d+)?/) || [''])[0];
  if (v) {
    document.getElementById('menuAbout').textContent = tr('about.menu', { v });
    document.getElementById('aboutVersion').textContent = tr('about.version', { v });
  }
}
// Boussole Bouger (#122) : rien si animations réduites (réglage de l'app ou du téléphone).
const calmMotion = () =>
  store.get('charly-reduce-motion', false) || matchMedia('(prefers-reduced-motion: reduce)').matches;
// Anime l'aiguille de la boussole visible (celle du jour ou, le soir, la phosphorescente).
function compassMove(cls) {
  for (const x of [...document.querySelectorAll('.nav-compass')].filter(x => x.getClientRects().length)) {
    x.classList.remove('wobble', 'spin');
    void x.getBoundingClientRect(); // relance l'animation à chaque toucher
    x.classList.add(cls);
    x.addEventListener('animationend', () => x.classList.remove(cls), { once: true });
  }
}
// Première ouverture du jour : l'aiguille tremble, comme une boussole qui cherche.
setTimeout(() => {
  const day = new Date().toDateString();
  if (!document.querySelector('.nav-compass') || store.get('charly-compass-day', '') === day || calmMotion()) return;
  store.set('charly-compass-day', day);
  compassMove('wobble');
}, 700);
// Au toucher : l'aiguille tourne comme lancée à la main (élan, deux tours, ralenti, balancement), avec de petits
// « tics » de vibration qui s'espacent avec le ralenti.
document.getElementById('compareOpen')?.addEventListener('click', () => {
  if (calmMotion()) return;
  compassMove('spin');
  for (const t of [0, 70, 150, 240, 350, 480, 640, 840]) setTimeout(() => window.CharlyBridge?.haptic?.(), t);
});
/* #81 : textes affichés par Java (notifications, messages, sélecteurs), dans la langue de l'appli. Java garde
   son français en secours. Clé côté Java → clé du dictionnaire (plusieurs reprennent des textes de l'appli). */
const NATIVE_TEXTS = {
  'files.pickerFailed': 'native.files.pickerFailed',
  'gpx.tooBig': 'native.gpx.tooBig',
  'gpx.tooBigMax': 'native.gpx.tooBigMax',
  'gpx.interrupted': 'native.gpx.interrupted',
  'gpx.exported': 'native.gpx.exported',
  'gpx.ioError': 'native.gpx.ioError',
  'share.none': 'native.share.none',
  'share.chooser': 'native.share.chooser',
  'clip.coords': 'search.gps',
  'photos.choose': 'native.photos.choose',
  'photos.noCamera': 'native.photos.noCamera',
  'photos.noGallery': 'native.photos.noGallery',
  'photos.unreadable': 'native.photos.unreadable',
  'photos.max': 'native.photos.max',
  'channel.alerts': 'native.channel.alerts',
  'channel.alertsDesc': 'native.channel.alertsDesc',
  'channel.night': 'native.channel.night',
  'channel.nightDesc': 'native.channel.nightDesc',
  'test.title': 'native.test.title',
  'test.text': 'native.test.text',
  'alerts.title': 'native.alerts.title',
  'alerts.next24': 'native.alerts.next24',
  'alerts.more': 'native.alerts.more',
  'alerts.line': 'common.colon',
  spot: 'app.spot',
  'hint.title': 'native.hint.title',
  'hint.text': 'native.hint.text',
  'hint.sun': 'move.fact.sun',
  'hint.rain': 'move.fact.rain',
  'hint.nicer': 'move.fact.nicer',
  'hint.channel': 'hint.title',
  'hint.channelDesc': 'native.hint.channelDesc',
  'time.min': 'time.min',
  'time.h': 'time.h',
  'time.hm': 'time.hm',
  'when.now': 'alert.now',
  'when.today': 'alert.from',
  'when.tomorrow': 'alert.fromTomorrow',
  'kind.wind': 'alert.gusts',
  'kind.rain': 'wx.rain',
  'kind.cold': 'alert.cold',
  'kind.heat': 'alert.heat',
  'kind.storm': 'wx.storms'
};
function nativeTexts() {
  // Dans la notification, « rafales 70 km/h, pluie 80 % » : minuscule, sauf en allemand (noms communs).
  const lower = v => (CharlyI18n.lang === 'de' ? v : v.charAt(0).toLocaleLowerCase(CharlyI18n.locale) + v.slice(1));
  return {
    ...Object.fromEntries(
      Object.entries(NATIVE_TEXTS).map(([k, key]) => {
        const v = CharlyI18n.raw(key);
        return [k, k.startsWith('kind.') ? lower(v) : v];
      })
    ),
    // Les 24 heures déjà écrites (« 14 h », « 2 PM ») : Java n'a qu'à choisir.
    hours: Array.from({ length: 24 }, (_, h) => CharlyI18n.clock(h))
  };
}
try {
  window.CharlyBridge?.texts?.(JSON.stringify(nativeTexts()));
} catch (e) {
  /* ancienne appli sans ce pont */
}
try {
  localStorage.removeItem('weather-cache');
} catch (e) {
  /* ancien format 1.1 */
}

let day = 0,
  hour = new Date().getHours(),
  followNow = true;
let map = null,
  visible = [],
  generation = 0,
  delay = null,
  statusTimer = null;
let selected = null,
  userMarker = null,
  offlineMap = false,
  restoreMap = () => {};
let sheetHidden = false;
let showSpots = store.get('charly-show-spots', true);
const cached = new Map();
for (const [k, v] of store.get(STORE, []))
  if (v && v.data && v.data.hourly && Date.now() - v.at < KEEP) cached.set(k, v);

/* ---------- Charly : point d'enregistrement commun des modules ---------- */
// 3.5 : les modules (calques, spots, alertes, comparateur, Découvrir, Services…) se branchent ici, au lieu
// d'accrocher une quarantaine de fonctions à window. Chaque entrée null est fournie par le module indiqué.
// Restent sur window uniquement les points d'entrée appelés par l'activité Android (charlyBack, charlyPause…).
const Charly = {
  layerMode: 'weather', // calque affiché (layers-ui.js), recopié dans window.charlyLayerMode
  universes: new Map(), // univers à repères propres : id du calque → { refresh, draw, focus, setMode, search }
  backHandlers: [], // retour Android : { priority, close } ; close() renvoie true si elle a fermé quelque chose
  // layers-ui.js
  chooseLayer: null,
  layerMarker: null,
  solarCard: null,
  solarVersion: 0,
  // spots.js
  addSpotAt: null,
  editSpot: null,
  toggleFavorite: null,
  spotMapMatch: null,
  installSpotMapActions: null,
  spotMapClickBlocked: null,
  // explorer.js
  spotContext: null,
  // sky.js (3.6) : lumière du soleil, vent et pluie animés
  sky: null,
  // travel.js
  syncAlerts: null,
  watchSpot: null,
  cacheSaved: null,
  // ux.js
  updateOverview: null,
  searchNearby: null,
  parseCoordinates: null
};
function registerUniverse(id, api) {
  Charly.universes.set(id, api);
}
// Univers actif s'il a ses propres repères (Découvrir, Services), sinon undefined (calques météo et énergie).
const activeUniverse = () => Charly.universes.get(Charly.layerMode);
// Priorités : 10–70 fenêtres des modules, 100 état de la carte (app.js).
function onBack(priority, close) {
  Charly.backHandlers.push({ priority, close });
  Charly.backHandlers.sort((a, b) => a.priority - b.priority);
}

/* ---------- Petits outils ---------- */
const pad = n => String(n).padStart(2, '0');
// « 13:00 », ou « 1 PM » en anglais.
const hhmm = (h, m = 0) => (CharlyI18n.h12 ? CharlyI18n.clock(h, m) : pad(h) + ':' + pad(m));
const dateFor = d => {
  const x = new Date();
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() + d);
  return x;
};
const isoDay = d => {
  const x = dateFor(d);
  return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
};
// Audit 5.0 : un Intl.DateTimeFormat par locale et options, plutôt qu'un neuf à chaque date affichée
// (c'était la fonction de l'app la plus coûteuse au démarrage).
const fmtCache = new Map();
const fmt = (o, d) => {
  const k = CharlyI18n.locale + JSON.stringify(o);
  let f = fmtCache.get(k);
  if (!f) fmtCache.set(k, (f = new Intl.DateTimeFormat(CharlyI18n.locale, o)));
  return f.format(d);
};
const key = c => c.lat.toFixed(3) + ',' + c.lon.toFixed(3);
const norm = s =>
  String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const mm = v => (Math.round(v * 10) / 10).toLocaleString(CharlyI18n.locale) + ' mm';
// 3.3 : une requête réseau ne reste plus suspendue indéfiniment (réseau de camping, 4G faible…).
function withTimeout(signal, ms) {
  const t = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : null;
  if (!t) return signal;
  if (!signal) return t;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, t]) : signal;
}
function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return tr('time.justNow');
  if (m < 60) return tr('time.minAgo', { n: m });
  if (m < 24 * 60) return tr('time.hoursAgo', { n: Math.round(m / 60) });
  return tr('time.onDate', {
    date: new Date(t).toLocaleString(CharlyI18n.locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: CharlyI18n.h12
    })
  });
}
// Copie « lat, lon » (6 décimales) : pont Android, sinon presse-papiers du navigateur. Renvoie true si réussi.
async function copyCoords(lat, lon) {
  const v = lat.toFixed(6) + ', ' + lon.toFixed(6);
  try {
    if (window.CharlyBridge?.copy) return !!window.CharlyBridge.copy(v);
    await navigator.clipboard.writeText(v);
    return true;
  } catch {
    return false;
  }
}
// Copie avec message dans la barre d'état (fiches Découvrir, Services, menu d'un spot).
async function copyCoordsWithStatus(lat, lon) {
  status((await copyCoords(lat, lon)) ? tr('app.copied') : tr('app.copyFailed'), 2500);
}
/* #35 : partager un spot ou un lieu par WhatsApp, Signal, SMS… Un texte lisible sans l'app : nom, note,
   coordonnées et deux liens de carte. Ta note part avec : c'est toi qui choisis l'app et le destinataire. */
function shareText(p) {
  const lat = p.lat.toFixed(6),
    lon = p.lon.toFixed(6),
    note = String(p.description || '')
      .replace(/\s+/g, ' ')
      .trim();
  return [
    '📍 ' + (p.name || tr('app.share.somePlace')),
    p.avoid ? tr('app.avoidPlace') : null,
    note ? (note.length > 280 ? note.slice(0, 279) + '…' : note) : null,
    lat + ', ' + lon,
    'Google Maps : https://maps.google.com/?q=' + lat + ',' + lon,
    'OpenStreetMap : https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=16/' + lat + '/' + lon,
    tr('app.share.footer')
  ]
    .filter(Boolean)
    .join('\n');
}
// #36 : une liste de spots (filtre de « Mes spots ») en un seul message, 100 spots au plus.
const LIST_MAX = 100;
function listShareText(spots, title) {
  const some = spots.slice(0, LIST_MAX),
    n = spots.length;
  const lines = [
    '📋 ' +
      title +
      ' · ' +
      tr('common.spots', { n }) +
      (n > LIST_MAX ? ' ' + tr('app.share.first', { n: LIST_MAX }) : '')
  ];
  for (const d of some) {
    const lat = d.lat.toFixed(6),
      lon = d.lon.toFixed(6);
    lines.push(
      '',
      SpotTypes.of(d).emoji + ' ' + d.name + (d.avoid ? ' ' + tr('app.share.avoid') : d.paid ? ' €' : ''),
      lat + ', ' + lon + ' · https://maps.google.com/?q=' + lat + ',' + lon
    );
  }
  lines.push('', tr('app.share.footer'));
  return lines.join('\n');
}
/** Feuille de partage d'Android, sinon partage du navigateur, sinon copie. Renvoie 'shared', 'copied' ou 'failed'. */
async function shareRaw(title, text) {
  try {
    if (window.CharlyBridge?.share) return (window.CharlyBridge.share(title, text), 'shared');
    if (navigator.share) return (await navigator.share({ title, text }), 'shared');
  } catch (e) {
    if (e?.name === 'AbortError') return 'shared'; // partage annulé par l'utilisateur
  }
  try {
    await navigator.clipboard.writeText(text);
    status(tr('app.share.copied'), 3500);
    return 'copied';
  } catch {
    status(tr('spots.shareFailed').replace(/\.$/, ''), 2500);
    return 'failed';
  }
}
const sharePlace = p => shareRaw(p.name || tr('app.share.somePlace'), shareText(p));
Charly.sharePlace = sharePlace;
Charly.shareSpots = (spots, title) => shareRaw(title, listShareText(spots, title));
// Lieu affichable (fiche météo) d'un spot, à partir de son indice dans SPOTS.
const spotSub = d => {
  if (d.avoid) return tr('app.avoid') + ' · ' + d.country;
  const t = SpotTypes.of(d); // #36 : type, payant, favori
  return [
    t.emoji + ' ' + (SpotTypes.catLabel(d.category) || tr('app.spot')),
    d.country,
    d.paid ? tr('app.paid') : null,
    d.favorite ? tr('app.favorite') : null
  ]
    .filter(Boolean)
    .join(' · ');
};
// #202 : la météo de l'heure sur un lieu, si elle est en cache, gardée avec la visite (apprentissage, #193).
Charly.wxSnapshot = p => {
  const rec = p && cached.get(key(p)),
    w = rec && Date.now() - rec.at < KEEP ? at(rec.data, 0, new Date().getHours()) : null;
  return w ? { t: w.t, code: w.code, wind: w.wind, rainP: w.rainP } : undefined;
};
function spotPlace(i) {
  const d = SPOTS[i];
  return {
    name: d.name,
    sub: spotSub(d),
    avoid: d.avoid,
    lat: d.lat,
    lon: d.lon,
    kind: 'spot',
    index: i,
    spotId: d.id,
    description: d.description || ''
  };
}
// 3.5 : question dans l'application (remplace confirm(), dont la boîte système détonnait). Promesse de booléen.
let askResolve = null;
function ask(text, yes = tr('ui.askYes'), no = tr('ui.askNo')) {
  const dlg = $('askDialog');
  askResolve?.(false);
  $('askText').textContent = text;
  $('askYes').textContent = yes;
  $('askNo').textContent = no;
  dlg.showModal();
  $('askYes').focus();
  return new Promise(resolve => {
    askResolve = answer => {
      askResolve = null;
      if (dlg.open) dlg.close();
      resolve(answer);
    };
  });
}
$('askYes').onclick = () => askResolve?.(true);
$('askNo').onclick = () => askResolve?.(false);
$('askDialog').addEventListener('cancel', e => {
  e.preventDefault();
  askResolve?.(false);
});
onBack(5, () => {
  if (!askResolve) return false;
  askResolve(false);
  return true;
});
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(cls, text, onclick, label) {
  const b = h('button', cls, text);
  b.type = 'button';
  if (onclick) b.onclick = onclick;
  if (label) b.setAttribute('aria-label', label);
  return b;
}
const dayShort = d =>
  d === 0
    ? tr('date.todayShort')
    : d === 1
      ? tr('date.tomorrowShort')
      : cap(fmt({ weekday: 'short' }, dateFor(d)).replace('.', ''));
const dayLong = d =>
  d === 0
    ? tr('date.today')
    : d === 1
      ? tr('date.tomorrow')
      : cap(fmt({ weekday: 'long', day: 'numeric', month: 'long' }, dateFor(d)));

function status(text, ms) {
  clearTimeout(statusTimer);
  $('status').textContent = text || '';
  if (text && ms)
    statusTimer = setTimeout(() => {
      $('status').textContent = '';
    }, ms);
}

/* ---------- Météo : codes WMO, couleurs, verdict ---------- */
function sky(c, night) {
  if (c === 0) return night ? ['🌙', tr('wx.clearNight')] : ['☀️', tr('wx.sunny')];
  if (c === 1) return night ? ['🌙', tr('wx.fewCloudsNight')] : ['🌤️', tr('wx.sunnySpells')];
  if (c === 2) return [night ? '☁️' : '⛅', tr('wx.partlyCloudy')];
  if (c === 3) return ['☁️', tr('wx.overcast')];
  if (c === 45 || c === 48) return ['🌫️', tr('wx.fog')];
  if (c >= 51 && c <= 55) return ['🌦️', tr('wx.drizzle')];
  if (c === 56 || c === 57 || c === 66 || c === 67) return ['🧊', tr('wx.freezingRain')];
  if (c >= 61 && c <= 65) return ['🌧️', c === 65 ? tr('wx.heavyRain') : tr('wx.rain')];
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return ['🌨️', tr('wx.snow')];
  if (c >= 80 && c <= 82) return ['🌦️', c === 82 ? tr('wx.heavyShowers') : tr('wx.showers')];
  if (c >= 95) return ['⛈️', tr('wx.storms')];
  return ['⛅', tr('wx.variable')];
}

const STOPS = [
  [-10, [110, 126, 214]],
  [0, [110, 172, 230]],
  [8, [104, 200, 188]],
  [15, [160, 214, 112]],
  [22, [250, 208, 82]],
  [28, [247, 156, 66]],
  [35, [229, 88, 70]]
];
function tempColor(t) {
  if (t <= STOPS[0][0]) return 'rgb(' + STOPS[0][1] + ')';
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i],
      [t0, c0] = STOPS[i - 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return 'rgb(' + c0.map((v, j) => Math.round(v + (c1[j] - v) * f)).join(',') + ')';
    }
  }
  return 'rgb(' + STOPS[STOPS.length - 1][1] + ')';
}

function verdict(w) {
  const g = w.gust || 0,
    t = w.t,
    c = w.code;
  if (c >= 95) return tr('tip.storm');
  if (g >= 75) return tr('tip.gale');
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return tr('tip.snow');
  if (c === 56 || c === 57 || c === 66 || c === 67) return tr('tip.ice');
  if ((w.rain || 0) >= 2 || c === 65 || c === 82) return tr('tip.rain');
  if (t >= 33) return tr('tip.heat');
  if (t <= 2) return tr('tip.cold');
  if (g >= 50) return tr('tip.wind');
  if ((w.rainP || 0) >= 60) return tr('tip.showers');
  if (c === 45 || c === 48) return tr('tip.fog');
  if (w.night && c <= 1) return tr('tip.stars');
  if (c <= 1 && t >= 17 && t <= 29) return tr('tip.blueSky');
  return tr('tip.nothing');
}

/* ---------- Données ---------- */
function at(data, d, hh) {
  const H = data.hourly,
    i = ForecastTime.hourIndex(data, isoDay(d), hh); // 3.5 : heure du téléphone → heure du lieu
  if (i < 0 || H.temperature_2m[i] == null || H.weather_code[i] == null) return null;
  return {
    t: H.temperature_2m[i],
    feel: H.apparent_temperature?.[i],
    code: H.weather_code[i],
    wind: H.wind_speed_10m?.[i],
    gust: H.wind_gusts_10m?.[i],
    rainP: H.precipitation_probability?.[i],
    rain: H.precipitation?.[i],
    direction: H.wind_direction_10m?.[i],
    cloud: H.cloud_cover?.[i],
    night: H.is_day?.[i] === 0
  };
}
function dayOf(data, d) {
  const D = data.daily;
  if (!D) return null;
  const i = ForecastTime.indexOf(D.time, isoDay(d));
  if (i < 0 || D.temperature_2m_max[i] == null) return null;
  return {
    code: D.weather_code[i],
    max: D.temperature_2m_max[i],
    min: D.temperature_2m_min[i],
    rain: D.precipitation_sum?.[i],
    rainP: D.precipitation_probability_max?.[i],
    gust: D.wind_gusts_10m_max?.[i],
    rise: D.sunrise?.[i],
    set: D.sunset?.[i],
    sunshine: D.sunshine_duration?.[i],
    radiation: D.shortwave_radiation_sum?.[i]
  };
}
const stale = (c, maxAge = FRESH) => {
  const v = cached.get(key(c));
  return (
    !v ||
    Date.now() - v.at > maxAge ||
    !Array.isArray(v.data.hourly?.wind_direction_10m) ||
    !Array.isArray(v.data.hourly?.cloud_cover) ||
    !Array.isArray(v.data.daily?.shortwave_radiation_sum)
  );
};

// L'écriture localStorage (~0,7 Mo de JSON) est synchrone : on la regroupe au lieu de la refaire à chaque déplacement de carte.
let cacheTimer = null;
function flushCache() {
  clearTimeout(cacheTimer);
  cacheTimer = null;
  store.set(STORE, Array.from(cached.entries()).slice(-60));
}
function saveCache() {
  if (cached.size > 800) for (const k of Array.from(cached.keys()).slice(0, cached.size - 600)) cached.delete(k);
  clearTimeout(cacheTimer);
  cacheTimer = setTimeout(flushCache, 2000);
  if (Charly.cacheSaved) Charly.cacheSaved();
}

// Reconstitue les champs que l'on ne demande plus à l'API, pour garder exactement le format de données de la 2.3.
function completeForecast(j) {
  const H = j.hourly,
    D = j.daily || (j.daily = { time: [] });
  if (!Array.isArray(D.time) || !Array.isArray(H.time)) return j;
  const index = new Map(D.time.map((t, i) => [t, i])),
    n = D.time.length,
    blank = () => new Array(n).fill(null);
  if (!Array.isArray(H.is_day))
    H.is_day = H.time.map(t => {
      const i = index.get(t.slice(0, 10)),
        rise = D.sunrise?.[i],
        set = D.sunset?.[i];
      if (typeof rise !== 'string' || typeof set !== 'string') return null;
      const mid = t.slice(0, 14) + '30'; // milieu du créneau horaire
      return mid >= rise && mid < set ? 1 : 0;
    });
  const need = [
    'weather_code',
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
    'precipitation_probability_max',
    'wind_gusts_10m_max'
  ].filter(k => !Array.isArray(D[k]));
  if (!need.length) return j;
  const out = Object.fromEntries(need.map(k => [k, blank()]));
  const fold = (k, i, v, f) => {
    if (out[k] && typeof v === 'number' && Number.isFinite(v)) out[k][i] = out[k][i] == null ? v : f(out[k][i], v);
  };
  H.time.forEach((t, h) => {
    const i = index.get(t.slice(0, 10));
    if (i == null) return;
    fold('weather_code', i, H.weather_code?.[h], Math.max); // code WMO le plus sévère de la journée
    fold('temperature_2m_max', i, H.temperature_2m?.[h], Math.max);
    fold('temperature_2m_min', i, H.temperature_2m?.[h], Math.min);
    fold('precipitation_sum', i, H.precipitation?.[h], (a, b) => a + b);
    fold('precipitation_probability_max', i, H.precipitation_probability?.[h], Math.max);
    fold('wind_gusts_10m_max', i, H.wind_gusts_10m?.[h], Math.max);
  });
  if (out.precipitation_sum)
    out.precipitation_sum = out.precipitation_sum.map(v => (v == null ? null : Math.round(v * 100) / 100));
  Object.assign(D, out);
  return j;
}

async function fetchMany(places, signal) {
  const q = new URLSearchParams({
    latitude: places.map(c => c.lat.toFixed(4)).join(','),
    longitude: places.map(c => c.lon.toFixed(4)).join(','),
    hourly: HOURLY,
    daily: DAILY,
    forecast_days: '7',
    timezone: 'auto'
  });
  const r = await fetch(API + '?' + q, { signal: withTimeout(signal, 20000) });
  if (!r.ok) throw Error('HTTP ' + r.status);
  const raw = await r.json(),
    list = Array.isArray(raw) ? raw : [raw];
  places.forEach((c, i) => {
    const j = list[i];
    if (j && j.hourly && j.hourly.time) {
      completeForecast(j);
      const k = key(c);
      cached.delete(k);
      cached.set(k, { at: Date.now(), data: { hourly: j.hourly, daily: j.daily, offset: j.utc_offset_seconds } });
    }
  });
  saveCache();
}

/* ---------- Sélecteur jour / heure ---------- */
// 3.3 : les 7 boutons de jour ne sont reconstruits qu'au changement de date, plus à chaque mouvement du curseur.
let daysBuiltFor = '';
function syncControls() {
  const days = $('days');
  if (daysBuiltFor !== isoDay(0)) {
    daysBuiltFor = isoDay(0);
    days.replaceChildren();
    for (let i = 0; i < 7; i++) {
      const b = btn('', dayShort(i), () => {
        day = i;
        followNow = false;
        syncControls();
        draw();
      });
      b.append(h('strong', null, dateFor(i).getDate()));
      days.append(b);
    }
  }
  Array.from(days.children).forEach((b, i) => {
    b.classList.toggle('active', i === day);
    b.setAttribute('aria-pressed', String(i === day));
  });
  $('dateLabel').textContent = dayLong(day);
  $('hour').value = hour;
  $('hourLabel').textContent = hhmm(hour);
  $('miniDate').textContent = dayLong(day) + ' · ' + hhmm(hour);
  $('now').classList.toggle('on', followNow);
}
let drawFrame = 0;
function drawSoon() {
  if (!drawFrame)
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      draw();
    });
}
$('hour').addEventListener('input', e => {
  hour = +e.target.value;
  followNow = false;
  syncControls();
  drawSoon();
});
$('now').onclick = () => {
  goNow();
  draw();
};
function goNow() {
  day = 0;
  hour = new Date().getHours();
  followNow = true;
  syncControls();
}
let sheetMode = 'compact'; // 3.4 : chaque démarrage sur le panneau moyen.
function setSheetMode(mode, refreshMap = true) {
  if (mode !== sheetMode && mode !== 'detail') $('sheet').scrollTop = 0;
  sheetMode = mode;
  sheetHidden = mode === 'immersive';
  $('sheet').hidden = false;
  document.body.dataset.sheet = mode;
  document.body.classList.remove('sheet-hidden', 'collapsed');
  const toggle = $('toggleSheet');
  toggle.setAttribute('aria-expanded', String(!sheetHidden));
  for (const [id, v] of [
    ['sheetImmersive', 'immersive'],
    ['sheetCompact', 'compact'],
    ['sheetDetail', 'detail']
  ])
    $(id).setAttribute('aria-pressed', String(mode === v));
  $('handle').setAttribute('aria-label', tr('app.sheet.' + mode));
  store.set('charly-sheet-mode', mode);
  store.set('charly-sheet-hidden', sheetHidden);
  if (refreshMap && map) {
    schedule();
    if (selected && !sheetHidden) requestAnimationFrame(() => ensureVisible(selected));
  }
}
// 3.7.4 : ouvrir un lieu (Me localiser, repère, recherche) montre le panneau moyen, jamais le grand d'office ;
// seul un geste de l'utilisateur (glisser, poignée, bouton « détaillé ») l'agrandit, et ce choix est respecté.
function setSheetHidden(hidden, refreshMap = true) {
  setSheetMode(hidden ? 'immersive' : sheetMode === 'detail' ? 'detail' : 'compact', refreshMap);
}
$('toggleSheet').onclick = () => setSheetMode('compact');
$('sheetImmersive').onclick = () => setSheetMode('immersive');
$('sheetCompact').onclick = () => setSheetMode('compact');
$('sheetDetail').onclick = () => setSheetMode('detail');
$('handle').onclick = () =>
  setSheetMode(sheetMode === 'immersive' ? 'compact' : sheetMode === 'compact' ? 'detail' : 'immersive');
// 3.9.1 : « À propos » dit ce qui vit sur ce téléphone (spots, véhicule, date des aires embarquées).
function openAbout() {
  const list = $('aboutLocal'),
    mine = SPOTS.filter(d => !d.avoid).length,
    avoid = SPOTS.length - mine,
    v = typeof Vehicle === 'object' ? Vehicle.get() : {};
  const items = [
    mine ? tr('common.spots', { n: mine }) + (avoid ? ' ' + tr('about.avoid', { n: avoid }) : '') : tr('about.noSpot'),
    v.height != null || v.weight != null
      ? tr('about.vehicle', {
          v: [v.height != null && CharlyLimits.meters(v.height), v.weight != null && CharlyLimits.tons(v.weight)]
            .filter(Boolean)
            .join(' · ')
        })
      : tr('about.noVehicle')
  ];
  list.replaceChildren(...items.map(t => h('li', null, t)));
  // #26 : la trace qui donne le cap du voyage, effaçable.
  const trail = CharlyHeading.trail(),
    cap = CharlyHeading.current(),
    route = h(
      'li',
      'about-trail',
      trail.length
        ? tr('about.trail', { n: trail.length }) +
            (cap ? tr('about.heading', { dir: cap.name, arrow: cap.arrow }) : '') +
            ' '
        : tr('about.noTrail')
    );
  if (trail.length)
    route.append(
      btn('about-clear', tr('common.clear'), () => {
        CharlyHeading.clear();
        CharlyLearn.clear(); // #193 : les « Y aller » gardés pour tes goûts partent avec la trace
        route.textContent = tr('about.trailCleared');
      })
    );
  list.append(route);
  const aires = h('li', null, tr('about.aires.loading'));
  list.append(aires);
  Promise.resolve(Charly.aires?.load()).then(() => {
    const A = Charly.aires;
    aires.textContent =
      !A || A.failed
        ? tr('about.aires.none')
        : tr('about.aires', { n: A.places.length }) +
          (A.generated
            ? ' ' +
              tr('about.aires.date', {
                date: new Date(A.generated + 'T12:00:00').toLocaleDateString(CharlyI18n.locale, {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric'
                })
              })
            : '');
  });
  $('about').showModal();
}
$('info').onclick = openAbout;
$('close').onclick = () => $('about').close();

/* ---------- Villes visibles ---------- */
// Groupes d'écran : un repère chiffré représente les lieux qui se chevauchent.
function screenGroups(points, radius, limit) {
  const groups = [],
    bounds = map.getBounds();
  for (const p of points) {
    if (!bounds.contains([p.lon, p.lat])) continue;
    const q = map.project([p.lon, p.lat]),
      g = groups.find(g => Math.hypot(g.x - q.x, g.y - q.y) < radius);
    if (g) g.points.push(p);
    else if (groups.length < limit) groups.push({ x: q.x, y: q.y, points: [p] });
  }
  return groups;
}
function openMarkerGroup(group, showList) {
  if (map.getZoom() >= 16) {
    showList();
    return;
  }
  const p = group.points[0];
  map.easeTo({
    center: [p.lon, p.lat],
    zoom: Math.min(17, map.getZoom() + 2),
    duration: document.body.classList.contains('reduce-motion') ? 0 : 450
  });
}
// 3.5 : réservoir de repères pour les calques Découvrir et Services. Jusqu'en 3.4, chaque rendu (chaque image
// du curseur horaire, chaque fin de déplacement) détruisait puis recréait jusqu'à 150 marqueurs DOM.
// Un repère est maintenant conservé tant que sa clé existe ; seules ses données (lues au clic) sont mises à jour.
function pinPool() {
  const pool = new Map();
  return {
    // entries : [{ key, lon, lat, data, create(entry) → élément, onClick(data) }]
    sync(entries) {
      const seen = new Set();
      for (const e of entries) {
        seen.add(e.key);
        let rec = pool.get(e.key);
        if (!rec) {
          rec = { data: e.data, onClick: e.onClick };
          const el = e.create(e);
          el.addEventListener('click', ev => {
            ev.stopPropagation();
            rec.onClick(rec.data);
          });
          rec.marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([e.lon, e.lat]).addTo(map);
          pool.set(e.key, rec);
        } else {
          rec.data = e.data;
          rec.onClick = e.onClick;
        }
      }
      for (const [k, rec] of pool)
        if (!seen.has(k)) {
          rec.marker.remove();
          pool.delete(k);
        }
    },
    clear() {
      for (const rec of pool.values()) rec.marker.remove();
      pool.clear();
    },
    get size() {
      return pool.size;
    }
  };
}
function blockers() {
  return [
    document.querySelector('.top'),
    $('sheet'),
    document.querySelector('.tools'),
    document.querySelector('.map-modes'),
    $('layerLegend'),
    document.querySelector('.bottom-nav'),
    $('status')
  ].map(e => e.getBoundingClientRect());
}
function findCities() {
  const style = map.getStyle();
  const layers = style
    ? style.layers.filter(l => l['source-layer'] === 'place' && l.type === 'symbol').map(l => l.id)
    : [];
  const w = map.getContainer().clientWidth,
    hgt = map.getContainer().clientHeight;
  const all = [],
    seen = new Set(),
    bounds = map.getBounds();
  if (offlineMap && showSpots)
    SPOTS.forEach((d, i) => {
      if (
        !d.avoid &&
        cached.has(key(d)) &&
        (!Charly.spotMapMatch || Charly.spotMapMatch(d)) &&
        bounds.contains([d.lon, d.lat])
      ) {
        all.push({ ...d, kind: 'spot', index: i, spotId: d.id, rank: 1 });
        seen.add(key(d));
      }
    });
  for (const f of layers.length ? map.queryRenderedFeatures({ layers }) : []) {
    if (f.geometry.type !== 'Point') continue;
    const p = f.properties,
      cls = p.class || p.type || '';
    const rank = { city: 0, town: 1, village: 2, municipality: 2, hamlet: 3, suburb: 4 }[cls];
    if (rank == null) continue;
    const name = p['name:fr'] || p.name || p['name:latin'];
    if (!name) continue;
    let [lon, lat] = f.geometry.coordinates;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const c = { name, lat, lon, kind: 'city', rank: rank * 100 + (Number(p.rank) || 0) };
    if (!seen.has(key(c))) {
      seen.add(key(c));
      all.push(c);
    }
  }
  if (selected && selected.kind !== 'me' && bounds.contains([selected.lon, selected.lat])) {
    const k = key(selected);
    for (let i = all.length - 1; i >= 0; i--) if (key(all[i]) === k) all.splice(i, 1);
    if (!selected.avoid) all.unshift({ ...selected, rank: -1 });
  }
  all.sort((a, b) => a.rank - b.rank);
  const rects = blockers(),
    chosen = [],
    pts = [];
  for (const c of all) {
    const p = map.project([c.lon, c.lat]);
    if (p.x < 40 || p.x > w - 40 || p.y < 40 || p.y > hgt - 10) continue;
    if (
      c.rank >= 0 &&
      rects.some(r => p.x > r.left - 50 && p.x < r.right + 50 && p.y > r.top - 6 && p.y < r.bottom + 46)
    )
      continue;
    if (pts.some(q => Math.abs(q.x - p.x) < 104 && Math.abs(q.y - p.y) < 48)) continue;
    pts.push(p);
    chosen.push(c);
    if (chosen.length >= 35) break;
  }
  return chosen;
}

async function refresh() {
  if (!map || !map.getStyle()) return;
  const universe = activeUniverse();
  if (universe) {
    universe.refresh();
    if (offlineMap) restoreMap();
    return;
  }
  if (navigator.onLine === false || offlineMap) {
    visible = findCities();
    draw();
    status(offlineMap ? tr('app.status.simpleMapSaved') : tr('app.status.offlineSaved'));
    if (offlineMap) restoreMap();
    return;
  }
  const ticket = ++generation;
  visible = findCities();
  draw();
  if (!visible.length) {
    if (!map.loaded()) {
      map.once('idle', schedule);
      return;
    }
    if (!selected) status(map.getZoom() < 5 ? tr('app.status.zoomIn') : tr('app.status.noCity'), 3000);
    return;
  }
  const missing = visible.filter(stale);
  if (!missing.length) {
    if ($('status').textContent === tr('app.status.refreshing')) status('');
    return;
  }
  status(tr('app.status.refreshing'));
  try {
    await fetchMany(missing);
    Charly.net?.ok(); // #228
    if (ticket === generation) {
      draw();
      status('');
    }
  } catch (e) {
    if (navigator.onLine !== false) Charly.net?.fail(); // #228 : réseau là, météo muette
    if (ticket === generation)
      status(navigator.onLine === false ? tr('app.status.offlineLast') : tr('app.status.unreachableLast'), 6000);
  }
}
function schedule() {
  clearTimeout(delay);
  delay = setTimeout(refresh, 350);
}

/* ---------- Marqueurs ---------- */
let allPills = store.get('charly-all-pills', false) === true; // #50 : météo sur toutes les villes (option)
$('allPills').checked = allPills;
$('allPills').onchange = () => {
  allPills = $('allPills').checked;
  store.set('charly-all-pills', allPills);
  draw();
};
// #50 : toucher la carte (onglet Météo) choisit la ville dont le nom est sous le doigt, sinon le point touché.
function pickWeatherAt(e) {
  if (activeUniverse() || (document.body.dataset.tab || 'weather') !== 'weather') return;
  if (Charly.spotMapClickBlocked && Charly.spotMapClickBlocked()) return;
  const p = e.point,
    near = (r, layers) =>
      map.queryRenderedFeatures(
        [
          [p.x - r, p.y - r],
          [p.x + r, p.y + r]
        ],
        layers ? { layers } : undefined
      );
  if (showSpots && spotLayers().length && near(16, spotLayers()).length) return; // un spot : géré plus haut
  if (typeof MapPlaces !== 'undefined' && MapPlaces.at(p)) return; // #208 : une aire, un point d'eau
  const labels = near(28).filter(
    f => f.layer.type === 'symbol' && f.sourceLayer === 'place' && f.geometry.type === 'Point'
  );
  labels.sort((a, b) => map.project(a.geometry.coordinates).dist(p) - map.project(b.geometry.coordinates).dist(p));
  const f = labels[0],
    name = f && (f.properties['name:fr'] || f.properties.name || f.properties['name:latin']);
  if (name) {
    let [lon, lat] = f.geometry.coordinates;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    selectPlace({ name, lat, lon, kind: 'city' }, { fly: false });
    return;
  }
  const { lat, lng } = e.lngLat;
  selectPlace({ name: tr('app.mapPoint'), lat: +lat.toFixed(5), lon: +lng.toFixed(5), kind: 'point' }, { fly: false });
}
// #221 : nom proposé pour un spot posé à ta position : la ville ou le village le plus proche affiché par la carte
// (à moins de 10 km), sinon rien. Hors ligne et sans service extérieur.
function townNear(p) {
  if (!map?.getStyle()) return '';
  let best = '',
    km = 10;
  for (const [id, s] of Object.entries(map.getStyle().sources || {})) {
    if (s.type !== 'vector') continue;
    let list = [];
    try {
      list = map.querySourceFeatures(id, { sourceLayer: 'place' });
    } catch {}
    for (const f of list) {
      if (f.geometry?.type !== 'Point' || !/^(city|town|village|hamlet|suburb)$/.test(f.properties?.class || ''))
        continue;
      const name = f.properties['name:fr'] || f.properties.name || f.properties['name:latin'];
      const [lon, lat] = f.geometry.coordinates,
        d = CharlyMove.distance(p, { lat, lon });
      if (name && d < km) {
        km = d;
        best = name;
      }
    }
  }
  return String(best).slice(0, 80);
}
// 3.3 : les repères météo sont réutilisés d'un rendu à l'autre. Le curseur horaire ne détruit et ne recrée
// plus ~35 éléments DOM et marqueurs MapLibre à chaque image : seuls leurs textes et couleurs changent.
const markerPool = new Map(); // clé du lieu → { marker, el, ico, temp, name, c }
function clearMarkers() {
  for (const m of markerPool.values()) m.marker.remove();
  markerPool.clear();
}
// #36 : sur la pastille météo, l'emoji du type et « € » si le spot est payant.
function spotPillName(c) {
  const d = SPOTS[c.index]?.id === c.spotId ? SPOTS[c.index] : SPOTS.find(x => x.id === c.spotId);
  return d ? SpotTypes.of(d).emoji + ' ' + c.name + (d.paid && !d.avoid ? ' €' : '') : c.name;
}
function weatherMarker(k, c) {
  let m = markerPool.get(k);
  if (m) {
    if (m.c.lat !== c.lat || m.c.lon !== c.lon) m.marker.setLngLat([c.lon, c.lat]);
    m.c = c;
    return m;
  }
  const el = btn('wx'),
    ico = h('span', 'wx-ico'),
    temp = h('span', 'wx-temp'),
    name = h('span', 'wx-name');
  el.append(ico, temp, name);
  m = {
    el,
    ico,
    temp,
    name,
    c,
    marker: new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -6] })
      .setLngLat([c.lon, c.lat])
      .addTo(map)
  };
  // Appui long sur un spot : menu d'actions. L'état est lu au moment du geste (m.c peut changer).
  let holdTimer = null,
    holdAt = null,
    held = false;
  const spotId = () => m.c.kind === 'spot' && m.c.spotId;
  const cancelHold = () => {
    clearTimeout(holdTimer);
    holdTimer = null;
    holdAt = null;
  };
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !spotId()) return;
    held = false;
    holdAt = [e.clientX, e.clientY];
    holdTimer = setTimeout(() => {
      held = true;
      cancelHold();
      Charly.spotContext?.(spotId());
    }, 650);
  });
  el.addEventListener('pointermove', e => {
    if (holdAt && Math.hypot(e.clientX - holdAt[0], e.clientY - holdAt[1]) > 12) cancelHold();
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(event, cancelHold);
  el.addEventListener('contextmenu', e => {
    if (!spotId()) return;
    e.preventDefault();
    e.stopPropagation();
    cancelHold();
    held = true;
    Charly.spotContext?.(spotId());
  });
  el.addEventListener('click', ev => {
    ev.stopPropagation();
    if (held) {
      held = false;
      return;
    }
    const c = m.c;
    if (selected && key(selected) === key(c)) {
      setSheetHidden(false);
      return;
    }
    selectPlace(
      {
        name: c.name,
        sub: c.sub || '',
        lat: c.lat,
        lon: c.lon,
        kind: c.kind || 'city',
        index: c.index,
        spotId: c.spotId,
        description: c.description
      },
      { fly: false }
    );
  });
  markerPool.set(k, m);
  return m;
}
function draw() {
  Charly.sky?.update();
  renderPlace();
  Charly.updateOverview?.();
  if (!map || !map.getStyle()) return;
  const universe = activeUniverse();
  if (universe) {
    clearMarkers();
    universe.draw();
    return;
  }
  const sk = selected ? key(selected) : null,
    shown = new Set();
  let n = 0;
  // #50 : carte allégée. Par défaut, une seule pastille météo, sur le lieu choisi ; l'ancien affichage
  // (toutes les villes) reste une option du menu.
  const places = allPills ? visible : selected && selected.kind !== 'me' ? [selected] : [];
  for (const c of places) {
    const k = key(c),
      rec = cached.get(k);
    if (!rec || Date.now() - rec.at > KEEP) continue;
    const w = at(rec.data, day, hour);
    if (!w) continue;
    const layer = Charly.layerMarker ? Charly.layerMarker(w, dayOf(rec.data, day)) : null;
    const [ico, label] = sky(w.code, w.night),
      t = Math.round(w.t);
    const m = weatherMarker(k, c);
    shown.add(k);
    m.el.classList.toggle('selected', k === sk);
    m.el.setAttribute('aria-label', c.name + ', ' + (layer?.description || tr('app.degrees', { n: t }) + ', ' + label));
    m.temp.textContent = layer?.value ?? t + '°';
    m.temp.style.background = layer?.color ?? tempColor(w.t);
    m.ico.textContent = layer?.icon ?? ico;
    const rotate = layer?.angle != null;
    m.ico.classList.toggle('wind-arrow', rotate);
    m.ico.style.display = rotate ? 'inline-block' : '';
    m.ico.style.transform = rotate ? 'rotate(' + layer.angle + 'deg)' : '';
    const pill = c.kind === 'spot' ? spotPillName(c) : c.name;
    if (m.name.textContent !== pill) m.name.textContent = pill;
    n++;
  }
  for (const [k, m] of markerPool)
    if (!shown.has(k)) {
      m.marker.remove();
      markerPool.delete(k);
    }
  $('count').textContent = !allPills
    ? selected
      ? tr('app.count.another')
      : tr('app.count.tap')
    : n
      ? tr('app.count.places', { n })
      : tr('ui.count');
}

/* ---------- Fiche détaillée d’un lieu ---------- */
function stat(icon, label, value, note, warn) {
  const s = h('div', 'stat' + (warn ? ' warn' : ''));
  s.append(h('span', null, icon + ' ' + label), h('b', null, value));
  if (note) s.append(h('small', null, note));
  return s;
}

/* #175 : le panneau met en avant le critère du calque choisi (Vent, Pluie, Solaire…).
   Météo et Températures gardent l'affichage habituel (température en grand). */
const FOCUS_COLORS = {
  rain: '#4f8fe0',
  wind: '#2bb3a3',
  gust: '#8a6cff',
  cloud: '#8aa1b5',
  sun: '#ffc93c',
  solar: '#ffb02e'
};
const FOCUS_TILE = { rain: 'rain', wind: 'wind', gust: 'wind', cloud: 'cloud', sun: 'sun', solar: 'sun' };
const hourValue = (wx, x) =>
  wx === 'wind' && Number.isFinite(x.wind)
    ? String(Math.round(x.wind))
    : wx === 'gust' && Number.isFinite(x.gust)
      ? String(Math.round(x.gust))
      : wx === 'rain'
        ? (x.rainP ?? 0) + '%'
        : wx === 'cloud' && Number.isFinite(x.cloud)
          ? Math.round(x.cloud) + '%'
          : null;
const decimal = v => CharlyI18n.num(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const riseSet = dd =>
  dd?.rise
    ? hhmm(+dd.rise.slice(11, 13), +dd.rise.slice(14, 16)) + '–' + hhmm(+dd.set.slice(11, 13), +dd.set.slice(14, 16))
    : '';
// Créneau où il pleut le plus probablement (≥ 50 %), sur le jour choisi.
function rainWindow(d) {
  const wet = [];
  for (let i = 0; i < 24; i++) if ((at(d, day, i)?.rainP || 0) >= 50) wet.push(i);
  if (!wet.length) return '';
  return tr('focus.rainWindow', { from: hhmm(wet[0]), to: hhmm(Math.min(23, wet[wet.length - 1] + 1)) });
}
function focusOf(wx, w, dd, d) {
  if (!(wx in FOCUS_COLORS)) return null;
  const join = (...a) => a.filter(Boolean).join(' · '),
    emoji = e => h('span', 'now-ico', e),
    dir = WeatherLayers.cardinal(w.direction),
    from = dir ? tr('app.windFrom', { dir }) : '';
  const f = { color: FOCUS_COLORS[wx] };
  if (wx === 'wind') {
    // La flèche montre où va le vent (la direction donnée est celle d'où il vient).
    const arrow = h('span', 'now-ico focus-arrow');
    arrow.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l6 14-6-3-6 3z"/></svg>';
    if (Number.isFinite(w.direction)) arrow.firstChild.style.transform = 'rotate(' + (w.direction + 180) + 'deg)';
    return Object.assign(f, {
      ico: arrow,
      value: String(Math.round(w.wind ?? 0)),
      unit: 'km/h',
      line: join(from, w.gust != null ? tr('app.gusts', { n: Math.round(w.gust) }) : '')
    });
  }
  if (wx === 'gust')
    return Object.assign(f, {
      ico: emoji('💨'),
      value: String(Math.round(w.gust ?? w.wind ?? 0)),
      unit: 'km/h',
      line: join(tr('app.wind') + ' ' + Math.round(w.wind ?? 0) + ' km/h', from)
    });
  if (wx === 'rain')
    return Object.assign(f, {
      ico: emoji(w.rain ? '🌧️' : '💧'),
      value: String(w.rainP ?? 0),
      unit: '%',
      line: join(w.rain ? mm(w.rain) : tr('app.dry'), rainWindow(d))
    });
  if (wx === 'cloud')
    return Object.assign(f, {
      ico: emoji(sky(w.code, w.night)[0]),
      value: String(Math.round(w.cloud ?? 0)),
      unit: '%',
      line: sky(w.code, w.night)[1]
    });
  if (wx === 'sun') {
    const hours = Number.isFinite(dd?.sunshine) ? dd.sunshine / 3600 : null;
    return Object.assign(f, {
      ico: emoji('☀️'),
      value: hours === null ? '—' : decimal(hours),
      unit: 'h',
      line: riseSet(dd) ? tr('app.sun') + ' ' + riseSet(dd) : ''
    });
  }
  const kwh = Charly.solarKwh?.(dd) ?? null;
  return Object.assign(f, {
    ico: emoji('⚡'),
    value: kwh === null ? '—' : decimal(kwh),
    unit: 'kWh',
    line: join(
      Charly.solarSetup?.(),
      Number.isFinite(dd?.sunshine) ? tr('solar.sun', { n: decimal(dd.sunshine / 3600) }) : ''
    )
  });
}

let dayParts = { sig: '', nodes: [], strip: null };
function buildDayParts(d) {
  const nodes = [];
  if (Charly.solarCard) {
    const solar = Charly.solarCard(d);
    if (solar) nodes.push(solar);
  }
  // Heure par heure, sur le jour choisi
  nodes.push(h('div', 'section-title', tr('app.hourly') + ' · ' + dayLong(day).toUpperCase()));
  const strip = h('div', 'hours');
  for (let i = 0; i < 24; i++) {
    const x = at(d, day, i);
    if (!x) continue;
    const b = btn(
      '',
      null,
      () => {
        hour = i;
        followNow = false;
        syncControls();
        draw();
      },
      tr('app.hours', { n: i })
    );
    b.dataset.h = i;
    const v = hourValue(Charly.wxLayer, x);
    b.append(
      h('span', null, CharlyI18n.hourShort(i)),
      h('i', null, sky(x.code, x.night)[0]),
      h('b', null, v ?? Math.round(x.t) + '°'),
      h('small', null, v == null && (x.rainP || 0) >= 20 ? x.rainP + '%' : v == null ? '' : Math.round(x.t) + '°')
    );
    strip.append(b);
  }
  nodes.push(strip);
  // Semaine
  const week = [];
  for (let i = 0; i < 7; i++) {
    const x = dayOf(d, i);
    if (x) week.push([i, x]);
  }
  if (week.length) {
    nodes.push(h('div', 'section-title', tr('app.week')));
    const lo = Math.min(...week.map(([, x]) => x.min)),
      hi = Math.max(...week.map(([, x]) => x.max)),
      span = Math.max(1, hi - lo);
    const list = h('div', 'week');
    for (const [i, x] of week) {
      const b = btn(i === day ? 'active' : '', null, () => {
        day = i;
        followNow = false;
        syncControls();
        draw();
      });
      const bar = h('div', 'bar'),
        fill = h('i');
      fill.style.left = ((x.min - lo) / span) * 100 + '%';
      fill.style.width = Math.max(4, ((x.max - x.min) / span) * 100) + '%';
      fill.style.background = 'linear-gradient(90deg,' + tempColor(x.min) + ',' + tempColor(x.max) + ')';
      bar.append(fill);
      b.append(
        h('span', 'w-day', dayShort(i)),
        h('span', 'w-ico', sky(x.code, false)[0]),
        h('span', 'w-rain', (x.rainP || 0) >= 20 ? '💧' + x.rainP + '%' : ''),
        h('span', 'w-min', Math.round(x.min) + '°'),
        bar,
        h('span', 'w-max', Math.round(x.max) + '°')
      );
      b.setAttribute(
        'aria-label',
        tr('app.dayRange', { day: dayLong(i), min: Math.round(x.min), max: Math.round(x.max) })
      );
      list.append(b);
    }
    nodes.push(list);
  }
  return { nodes, strip };
}

function renderPlace(message) {
  const box = $('place');
  if (!selected) return;
  const p = selected,
    rec = cached.get(key(p));
  const head = h('div', 'place-head'),
    title = h('div');
  title.append(
    h('h2', null, p.name),
    h('small', null, [p.sub, p.lat.toFixed(4) + ', ' + p.lon.toFixed(4)].filter(Boolean).join(' · '))
  );
  head.append(title, btn('icon-btn', '✕', closePlace, tr('app.closePlace')));
  const parts = [head];
  if (p.avoid)
    parts.push(h('div', 'avoid-banner', tr('app.avoidPlace') + (p.description ? ' · ' + p.description : '')));
  // #202 : « J'y suis », sous le titre, pour tes spots (pas les lieux à éviter).
  if (p.kind === 'spot' && !p.avoid && typeof Visits !== 'undefined') {
    const d = SPOTS.find(x => x.id === p.spotId);
    if (d) parts.push(Visits.row(d));
  }
  // #221 : à ta position, garder l'endroit doit se faire d'un geste, même panneau réduit (sous le titre).
  if (p.kind === 'me' && Charly.addSpotAt) {
    const row = h('div', 'visit-row here-add');
    row.append(
      btn('visit-btn', tr('ui.spotAdd'), () => Charly.addSpotAt(p.lat, p.lon, townNear(p)), tr('app.addHere.aria')),
      h('span', 'visit-last', tr('app.addHere'))
    );
    parts.push(row);
  }
  if (p.kind === 'spot' && Charly.photos) parts.push(Charly.photos.strip(p.spotId)); // #34
  if (rec) {
    const old = Date.now() - rec.at > FRESH;
    parts.push(
      h(
        'small',
        'freshness' + (old ? ' old' : ''),
        (old ? '⚠ ' : '✓ ') + tr('app.saved', { when: ago(rec.at) }) + (old ? ' · ' + tr('app.notRefreshed') : '')
      )
    );
  }
  const scrollHours = box.querySelector('.hours')?.scrollLeft;
  let reused = null,
    firstDay = -1;

  if (!rec || Date.now() - rec.at > KEEP)
    parts.push(
      h('div', 'loading', message || (navigator.onLine === false ? tr('app.offlineNone') : tr('app.loadingWeather')))
    );
  else {
    const d = rec.data,
      w = at(d, day, hour),
      dd = dayOf(d, day);
    if (!w) parts.push(h('div', 'loading', tr('app.noSlot')));
    else {
      const [ico, label] = sky(w.code, w.night);
      const now = h('div', 'now'),
        wx = Charly.wxLayer || 'weather',
        focus = focusOf(wx, w, dd, d);
      now.style.setProperty('--tc', focus ? focus.color : tempColor(w.t));
      const main = h('div', 'now-main');
      if (focus) {
        // #175 : le critère du calque passe en grand ; la température rejoint les tuiles.
        now.classList.add('focus');
        now.dataset.focus = wx;
        const big = h('div', 'now-temp', focus.value);
        if (focus.unit) big.append(h('small', null, focus.unit));
        main.append(big, h('div', 'now-desc', focus.line));
        const name = Charly.layerShort(wx);
        const pill = btn(
          'focus-pill',
          tr('focus.pill', { layer: name }) + ' ›',
          () => Charly.openLayers?.(),
          tr('focus.pill.aria', { layer: name })
        );
        pill.style.setProperty('--tc', focus.color);
        parts.push(pill);
      } else
        main.append(
          h('div', 'now-temp', Math.round(w.t) + '°'),
          h('div', 'now-desc', label + (w.feel != null ? ' · ' + tr('app.feels', { t: Math.round(w.feel) }) : ''))
        );
      const when = h('div', 'now-when'),
        there = ForecastTime.localLabel(d, isoDay(day), hour);
      when.append(
        h('strong', null, dayLong(day)),
        h(
          'span',
          null,
          hhmm(hour) + (there ? ' · ' + tr('app.localTime', { t: hhmm(+there.slice(0, 2), +there.slice(3, 5)) }) : '')
        )
      );
      now.append(focus ? focus.ico : h('span', 'now-ico', ico), main, when);
      parts.push(now, h('p', 'verdict', verdict(w)));

      const stats = h('div', 'stats'),
        replaced = focus ? FOCUS_TILE[wx] : null,
        tempTile = () =>
          stat(
            '🌡️',
            tr('app.temp'),
            Math.round(w.t) + '°',
            w.feel != null ? tr('app.feels', { t: Math.round(w.feel) }) : label
          );
      if (replaced) stats.append(tempTile());
      if (replaced !== 'wind')
        stats.append(
          stat(
            '💨',
            tr('app.wind'),
            Math.round(w.wind ?? 0) + ' km/h',
            [
              WeatherLayers.cardinal(w.direction)
                ? tr('app.windFrom', { dir: WeatherLayers.cardinal(w.direction) })
                : '',
              w.gust != null ? tr('app.gusts', { n: Math.round(w.gust) }) : ''
            ]
              .filter(Boolean)
              .join(' · '),
            (w.gust || 0) >= 50
          )
        );
      if (replaced !== 'rain')
        stats.append(
          stat('💧', tr('wx.rain'), (w.rainP ?? '—') + ' %', w.rain ? mm(w.rain) : tr('app.dry'), (w.rainP || 0) >= 60)
        );
      if (dd && dd.rise && replaced !== 'sun')
        stats.append(
          stat(
            '🌅',
            tr('app.sun'),
            hhmm(+dd.rise.slice(11, 13), +dd.rise.slice(14, 16)) +
              '–' +
              hhmm(+dd.set.slice(11, 13), +dd.set.slice(14, 16)),
            dd.rain ? tr('app.dayRain', { mm: mm(dd.rain) }) : tr('app.dryDay')
          )
        );
      if (Number.isFinite(w.cloud) && replaced !== 'cloud')
        stats.append(stat('☁️', tr('app.clouds'), Math.round(w.cloud) + ' %'));
      parts.push(stats);
    }

    // 3.3 : solaire, bande horaire et semaine ne dépendent que du lieu, du jour et des prévisions.
    // Ils sont construits une fois et réutilisés tant que seule l'heure change (curseur horaire fluide).
    const sig =
      key(p) + '|' + rec.at + '|' + isoDay(day) + '|' + (Charly.solarVersion || 0) + '|' + (Charly.wxLayer || '');
    if (dayParts.sig !== sig) dayParts = { sig, ...buildDayParts(d) };
    for (const b of dayParts.strip.children) {
      const on = +b.dataset.h === hour;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    reused = dayParts.nodes;
    firstDay = parts.length;
    parts.push(...dayParts.nodes);
  }

  // Actions
  const actions = h('div', 'actions');
  const copyLabel = tr('app.copyGps');
  const copy = btn('', copyLabel, async () => {
    const ok = await copyCoords(p.lat, p.lon);
    copy.textContent = ok ? '✓ ' + tr('app.copied') : tr('app.copyFailed');
    setTimeout(() => {
      copy.textContent = copyLabel;
    }, 1800);
  });
  actions.append(copy);
  if (p.kind === 'spot' && Charly.editSpot) {
    actions.append(btn('', tr('app.edit'), () => Charly.editSpot(p.spotId)));
    if (Charly.spotContext) actions.append(btn('', tr('app.spotActions'), () => Charly.spotContext(p.spotId)));
  } else if (Charly.addSpotAt) {
    actions.append(
      btn('', tr('ui.spotAdd'), () => Charly.addSpotAt(p.lat, p.lon, p.kind === 'me' ? townNear(p) : p.name))
    );
    actions.append(btn('avoid-button', tr('app.avoid'), () => Charly.addSpotAt(p.lat, p.lon, p.name, '', '', true)));
  }
  // #35 : un spot partage aussi sa note ; un lieu quelconque, son nom et ses coordonnées.
  actions.append(
    btn('', tr('app.share'), () => {
      const d = p.kind === 'spot' ? SPOTS.find(x => x.id === p.spotId) : null;
      sharePlace(d || p);
    })
  );
  // #229 : « 🎯 J'y vais », la destination qui oriente Dormir, Bouger, Eau…
  const goal = !p.avoid && Charly.goal?.button(p, () => renderPlace());
  if (goal) actions.append(goal);
  if (p.kind !== 'me' && !p.avoid) actions.append(btn('primary', tr('app.goThere'), () => navigateTo(p)));
  else if (p.kind === 'me') actions.append(btn('primary', tr('app.recenter'), () => flyToPlace(p, true)));
  parts.push(actions);

  // Blocs du jour déjà en place : on ne remplace que ce qui les entoure (pas de détachement, pas de re-mise en page complète).
  if (
    reused &&
    reused.length &&
    reused[0].parentNode === box &&
    reused.every((n, i) => box.children[firstDay + i] === n)
  ) {
    const before = parts.slice(0, firstDay),
      after = parts.slice(firstDay + reused.length);
    for (const n of Array.from(box.children)) if (!reused.includes(n)) n.remove();
    reused[0].before(...before);
    reused[reused.length - 1].after(...after);
  } else box.replaceChildren(...parts);
  const strip = box.querySelector('.hours');
  if (strip) {
    if (scrollHours != null) strip.scrollLeft = scrollHours;
    const act = strip.querySelector('.active');
    if (
      act &&
      (act.offsetLeft < strip.scrollLeft || act.offsetLeft + act.offsetWidth > strip.scrollLeft + strip.clientWidth)
    )
      strip.scrollLeft = act.offsetLeft - strip.clientWidth / 2 + act.offsetWidth / 2;
  }
}

function navigateTo(p) {
  CharlyHeading.record(p.lat, p.lon, 'goal'); // #26 : là où on va dit la direction du voyage
  if (window.CharlyBridge && window.CharlyBridge.navigate) window.CharlyBridge.navigate(p.lat, p.lon, p.name);
  else window.open('https://www.google.com/maps/dir/?api=1&destination=' + p.lat + ',' + p.lon, '_blank', 'noopener');
}

function selectPlace(p, opt = {}) {
  const universe = activeUniverse();
  if (universe) {
    universe.focus(p);
    return;
  }
  selected = p;
  if (opt.reveal !== false) setSheetHidden(false, false);
  document.body.classList.add('has-place');
  document.body.classList.remove('collapsed');
  $('place').hidden = false;
  $('sheet').scrollTop = 0;
  highlightSpot();
  renderPlace();
  // #182 : depuis Bouger ou Dormir, la carte cadre le lieu ET le point de départ (la distance d'un coup d'œil).
  if (opt.from) frameWithOrigin(p, opt.from);
  else if (opt.fly !== false) requestAnimationFrame(() => flyToPlace(p));
  else {
    draw();
    schedule();
    requestAnimationFrame(() => ensureVisible(p));
  }
  if (p.kind !== 'me') store.set('charly-last-place', p);
  if (p.kind === 'spot')
    store.set(
      'charly-recent-spots',
      [p.spotId, ...store.get('charly-recent-spots', []).filter(x => x !== p.spotId)].slice(0, 6)
    );
  if (Charly.syncAlerts) Charly.syncAlerts();
  if (stale(p) && navigator.onLine !== false)
    fetchMany([p])
      .then(() => draw())
      .catch(() => {
        if (selected === p && !cached.has(key(p)))
          renderPlace(
            navigator.onLine === false ? tr('app.offlineNoForecast') : tr('night.noWeather').replace(/\.$/, '')
          );
      });
}

function closePlace() {
  selected = null;
  if (Charly.syncAlerts) Charly.syncAlerts();
  document.body.classList.remove('has-place');
  if (sheetMode === 'detail') setSheetMode('compact', false);
  $('place').hidden = true;
  $('place').replaceChildren();
  store.set('charly-last-place', null);
  highlightSpot();
  draw();
  schedule();
}

// Zone de carte réellement visible entre la barre de recherche et le panneau (déplié au maximum).
function freeArea() {
  const H = map.getContainer().clientHeight,
    W = map.getContainer().clientWidth;
  const top =
    Math.max(
      document.querySelector('.top').getBoundingClientRect().bottom,
      document.querySelector('.map-modes').getBoundingClientRect().bottom
    ) + 10;
  const wide = window.innerWidth >= 760;
  const bottom = wide
    ? document.querySelector('.bottom-nav').getBoundingClientRect().top - 15
    : $('sheet').getBoundingClientRect().top - 12;
  const left = wide && !sheetHidden ? $('sheet').getBoundingClientRect().right + 10 : 0;
  return { top, bottom, left, right: W, H, W };
}
function flyToPlace(p, keepZoom) {
  // Pas de test isStyleLoaded() : MapLibre répond « non » tant que des tuiles arrivent (réseau lent, carte
  // qui bouge), et le spot touché n'était alors jamais recentré. La caméra n'a pas besoin du style chargé.
  if (!map) return;
  const a = freeArea();
  const target = [(a.left + a.right) / 2, (a.top + a.bottom) / 2 + 24];
  map.flyTo({
    center: [p.lon, p.lat],
    zoom: keepZoom ? map.getZoom() : Math.max(map.getZoom(), 10),
    offset: [target[0] - a.W / 2, target[1] - a.H / 2],
    duration: document.body.classList.contains('reduce-motion') ? 0 : 650
  });
}
// #182 : cadre le lieu et le point de départ (position, centre de la carte) dans la partie libre de la carte,
// au-dessus de la fiche. Mesuré après la mise en page de la fiche, puis recadré si sa hauteur a bougé.
function frameWithOrigin(p, from) {
  if (!map) return;
  if (!from || !Number.isFinite(from.lat) || !Number.isFinite(from.lon))
    return requestAnimationFrame(() => flyToPlace(p));
  let last = null;
  const fit = () => {
    const a = freeArea();
    const padding = { top: a.top + 56, bottom: Math.max(16, a.H - a.bottom + 16), left: a.left + 96, right: 96 }; // l'étiquette météo est centrée sur le point;
    if (padding.top + padding.bottom > a.H - 80 || padding.left + padding.right > a.W - 60) return flyToPlace(p);
    last = a.bottom;
    if (map.getPitch()) map.jumpTo({ pitch: 0 }); // Dormir incline la carte : on revient à plat pour cadrer
    map.fitBounds(
      [
        [Math.min(p.lon, from.lon), Math.min(p.lat, from.lat)],
        [Math.max(p.lon, from.lon), Math.max(p.lat, from.lat)]
      ],
      { padding, maxZoom: 13, duration: document.body.classList.contains('reduce-motion') ? 0 : 650 }
    );
  };
  requestAnimationFrame(() => requestAnimationFrame(fit));
  setTimeout(() => {
    if (last !== null && Math.abs(freeArea().bottom - last) > 8) fit();
  }, 320);
}
function ensureVisible(p) {
  if (!map) return;
  const a = freeArea(),
    q = map.project([p.lon, p.lat]);
  if (q.y < a.top + 40 || q.y > a.bottom || q.x < a.left + 30 || q.x > a.right - 30) flyToPlace(p, true);
}

/* ---------- Mes spots ---------- */
const ICON_ZOOM = 8; // #36 : à partir de ce zoom, icône du type (emoji, € si payant, ★ si favori)
const spotLayers = () => ['charly-dots', 'charly-icons'].filter(id => map.getLayer(id));
function spotFeatures() {
  return SPOTS.map((d, i) => ({
    type: 'Feature',
    id: i,
    geometry: { type: 'Point', coordinates: [d.lon, d.lat] },
    properties: {
      index: i,
      name: d.name,
      favorite: !!d.favorite,
      avoid: !!d.avoid,
      color: SpotTypes.of(d).color, // #36 : couleur et icône du type
      icon: SpotTypes.iconName(d)
    }
  })).filter(f => !Charly.spotMapMatch || Charly.spotMapMatch(SPOTS[f.id]));
}
function updateSpots() {
  if (map && map.getStyle() && map.getSource('charly-spots'))
    map.getSource('charly-spots').setData({ type: 'FeatureCollection', features: spotFeatures() });
  highlightSpot();
  if (typeof MapPlaces !== 'undefined') MapPlaces.update(); // une aire adoptée perd son point
}
// Source et couches des spots : à refaire après chaque changement de fond (setStyle les efface).
function addSpotLayers() {
  if (!map.getStyle() || map.getSource('charly-spots')) return;
  const features = spotFeatures();
  map.addSource('charly-spots', { type: 'geojson', data: { type: 'FeatureCollection', features } });
  const vis = showSpots ? 'visible' : 'none';
  map.addLayer({
    id: 'charly-halo',
    type: 'circle',
    source: 'charly-spots',
    layout: { visibility: vis },
    filter: ['==', ['get', 'index'], -1],
    paint: {
      'circle-radius': 19,
      'circle-color': '#1678bb',
      'circle-opacity': 0.22,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#1678bb'
    }
  });
  map.addLayer({
    id: 'charly-dots',
    type: 'circle',
    source: 'charly-spots',
    layout: { visibility: vis },
    paint: {
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['zoom'],
        3,
        ['case', ['get', 'avoid'], 7, 3.5],
        10,
        ['case', ['get', 'avoid'], 9, 6],
        15,
        ['case', ['get', 'avoid'], 10, 8]
      ],
      'circle-color': ['get', 'color'],
      'circle-stroke-width': 2,
      'circle-stroke-color': ['case', ['get', 'avoid'], '#fff0f0', ['get', 'favorite'], '#ffce54', '#ffffff'],
      // #36 : de près, l'icône du type prend le relais (le point reste pour le toucher).
      'circle-opacity': ['step', ['zoom'], 1, ICON_ZOOM, 0],
      'circle-stroke-opacity': ['step', ['zoom'], 1, ICON_ZOOM, 0]
    }
  });
  map.addLayer({
    id: 'charly-icons',
    type: 'symbol',
    source: 'charly-spots',
    minzoom: ICON_ZOOM,
    layout: {
      visibility: vis,
      'icon-image': ['get', 'icon'],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['case', ['get', 'favorite'], 1, 0]
    }
  });
  if (map.getStyle().glyphs)
    try {
      map.addLayer({
        id: 'charly-labels',
        type: 'symbol',
        source: 'charly-spots',
        minzoom: 11,
        layout: {
          visibility: vis,
          'text-field': ['case', ['get', 'avoid'], ['concat', '⛔ ', ['get', 'name']], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 12,
          'text-offset': [0, 1.5],
          'text-anchor': 'top',
          'text-max-width': 9
        },
        paint: {
          'text-color': ['case', ['get', 'avoid'], '#a8192c', '#105282'],
          'text-halo-color': '#ffffff',
          'text-halo-width': 1.6
        }
      });
    } catch (e) {
      /* étiquettes facultatives */
    }
  applySpotsVisibility();
  highlightSpot();
  if (typeof MapPlaces !== 'undefined') MapPlaces.add(); // #208 : aires et eau, sous les spots
}
// Gestionnaires d'événements : une seule fois (ils survivent aux changements de style).
function addSpots() {
  addSpotLayers();
  map.on('click', e => {
    if (!showSpots || (Charly.spotMapClickBlocked && Charly.spotMapClickBlocked())) return;
    const p = e.point,
      r = 16;
    const fs = map.queryRenderedFeatures(
      [
        [p.x - r, p.y - r],
        [p.x + r, p.y + r]
      ],
      { layers: spotLayers() }
    );
    if (!fs.length) return;
    fs.sort((a, b) => map.project(a.geometry.coordinates).dist(p) - map.project(b.geometry.coordinates).dist(p));
    selectSpot(fs[0].properties.index);
  });
  map.on('click', pickWeatherAt);
  for (const id of ['charly-dots', 'charly-icons']) {
    map.on('mouseenter', id, () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', id, () => {
      map.getCanvas().style.cursor = '';
    });
  }
  // #36 : icônes de spot dessinées à la demande (et redessinées après un changement de fond de carte).
  map.on('styleimagemissing', e => {
    if (!String(e.id).startsWith('spot:') || map.hasImage(e.id)) return;
    const img = SpotTypes.draw(e.id, 2);
    if (img) map.addImage(e.id, img, { pixelRatio: 2 });
  });
  highlightSpot();
}
function selectSpot(i, opt) {
  if (!SPOTS[i]) return;
  if (activeUniverse()) Charly.chooseLayer?.('weather');
  selectPlace(spotPlace(i), opt);
}
function highlightSpot() {
  if (!map || !map.getStyle() || !map.getLayer('charly-halo')) return;
  map.setFilter('charly-halo', ['==', ['get', 'index'], selected && selected.kind === 'spot' ? selected.index : -1]);
}
function applySpotsVisibility() {
  // 4.0.1 : même interrupteur sur la carte, à portée de pouce.
  $('spotsFab').setAttribute('aria-pressed', String(showSpots));
  $('spotsFab').setAttribute('aria-label', showSpots ? tr('ui.spotsFab') : tr('app.showSpots'));
  $('spotsFab').title = showSpots ? tr('ui.spotsFab') : tr('app.showSpots');
  if (!map || !map.getStyle()) return;
  for (const id of ['charly-dots', 'charly-icons', 'charly-halo', 'charly-labels'])
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', showSpots ? 'visible' : 'none');
}
// #208 : aussi l'interrupteur « Mes spots » du menu Calques.
Charly.setShowSpots = v => {
  showSpots = !!v;
  store.set('charly-show-spots', showSpots);
  applySpotsVisibility();
  status(showSpots ? tr('app.spotsShown') : tr('app.spotsHidden'), 1500);
};
$('spotsFab').onclick = () => Charly.setShowSpots(!showSpots);

/* ---------- Recherche ---------- */
// 3.3 : texte normalisé mémorisé par spot (persist() crée de nouveaux objets quand un spot change).
const spotText = new WeakMap();
function textOf(d) {
  let t = spotText.get(d);
  if (!t) {
    t = {
      name: norm(d.name),
      all: [d.name, d.country, d.category, d.description].map(s => norm(s || '')).join('\u0001')
    };
    spotText.set(d, t);
  }
  return t;
}
function localMatches(q) {
  const n = norm(q),
    out = [];
  SPOTS.forEach((d, i) => {
    const t = textOf(d);
    if (t.all.includes(n)) out.push({ d, i, score: t.name.startsWith(n) ? 0 : 1 });
  });
  return out.sort((a, b) => a.score - b.score).slice(0, 6);
}
function resultButton(icon, title, sub, onclick) {
  const b = btn('', null, () => {
    hideResults();
    onclick();
  });
  const t = h('span');
  t.append(document.createTextNode(title));
  if (sub) t.append(h('span', 'r-sub', sub));
  b.append(h('span', 'r-ico', icon), t);
  return b;
}
// #168 : bouton « 🔎 Autour » à côté d'un résultat (around.js).
const withAround = (b, place) => (Charly.around ? Charly.around.decorate(b, place) : b);
function renderResults(local, remote) {
  if (Charly.around?.render()) return; // ancrage posé ou « X près de Y » en cours
  const box = $('results'),
    parts = [];
  const q = $('query').value.trim(),
    gps = Charly.parseCoordinates?.(q);
  if (gps)
    parts.push(
      h('h3', null, tr('search.gpsTitle')),
      resultButton('⌖', gps.lat.toFixed(5) + ', ' + gps.lon.toFixed(5), tr('search.showOnMap'), () =>
        selectPlace({ ...gps, name: tr('search.gps'), kind: 'search', sub: tr('search.typed') })
      )
    );
  const nearby = Charly.searchNearby?.(q) || [];
  if (nearby.length) {
    parts.push(h('h3', null, tr('search.nearby')));
    for (const x of nearby) parts.push(resultButton(x.icon, x.name, x.sub, x.open));
  }
  if (local.length) {
    parts.push(h('h3', null, tr('search.mySpots')));
    for (const { d, i } of local)
      parts.push(
        withAround(
          resultButton(d.avoid ? '⛔' : '◆', d.name, (d.avoid ? tr('app.avoidShort') + ' · ' : '') + d.country, () => {
            if (!showSpots) {
              showSpots = true;
              applySpotsVisibility();
            }
            selectSpot(i);
          }),
          d
        )
      );
  }
  if (remote === 'loading') parts.push(h('div', 'r-empty', tr('search.loading')));
  else if (remote === 'error') parts.push(h('div', 'r-empty', tr('search.error')));
  else if (Array.isArray(remote)) {
    // 4.0.1 : villes (Open-Meteo) puis adresses et lieux (Photon, OpenStreetMap).
    const groups = [
      [tr('search.cities'), remote.filter(x => x.group === 'city')],
      [tr('search.addresses'), remote.filter(x => x.group === 'address')]
    ];
    for (const [title, list] of groups) {
      if (!list.length) continue;
      parts.push(h('h3', null, title));
      for (const c of list)
        parts.push(
          withAround(
            resultButton(c.group === 'city' ? '⌖' : '📍', c.name, c.sub, () => {
              $('query').value = c.name;
              selectPlace({ name: c.name, sub: c.sub, lat: c.lat, lon: c.lon, kind: 'search' });
            }),
            c
          )
        );
    }
    if (!remote.length && !local.length && !gps && !nearby.length)
      parts.push(h('div', 'r-empty', tr('search.nothing')));
  } else if (navigator.onLine === false) parts.push(h('div', 'r-empty', tr('search.offline')));
  else if (q.length < 3) parts.push(h('div', 'r-empty', tr('search.moreLetters')));
  box.replaceChildren(...parts);
  box.hidden = false;
}
// #124 : champ vide touché → favoris (les plus proches de la carte), spots vus récemment, puis « Voir mes spots ».
// #197 : une ligne d'aide en tête ; sans favori ni récent, les 3 spots les plus proches ; sans spot, « Ajouter mon premier spot ».
function quickWx(d) {
  const rec = cached.get(key(d));
  if (!rec || Date.now() - rec.at > KEEP) return null;
  const w = at(rec.data, 0, new Date().getHours());
  return w ? sky(w.code, w.night)[0] + ' ' + Math.round(w.t) + '°' : null;
}
function openSpotList() {
  hideResults();
  $('query').blur();
  $('manageSpots').click();
}
function renderQuickSpots() {
  const hint = h('p', 'r-hint', tr('search.hint'));
  if (!SPOTS.length) {
    const add = btn('r-all r-add', null, () => {
      hideResults();
      $('query').blur();
      Charly.newSpot?.();
    });
    add.append(h('span', null, tr('ui.welcomeAdd')), h('span', null, '›'));
    $('results').replaceChildren(hint, add);
    $('results').hidden = false;
    return;
  }
  const c = map?.getCenter(),
    here = c ? { lat: c.lat, lon: c.lng } : null,
    far = d => (here ? CharlyHeading.distance(here, d) : 0);
  const row = (d, icon, cls) => {
    const k = far(d),
      b = resultButton(
        icon,
        d.name,
        [d.country, here ? Math.round(k) + ' km' : null].filter(Boolean).join(' · '),
        () => {
          if (!showSpots) {
            showSpots = true;
            applySpotsVisibility();
          }
          selectSpot(SPOTS.indexOf(d));
        }
      ),
      wx = quickWx(d);
    b.classList.add(cls);
    if (wx) b.append(h('span', 'r-wx', wx));
    return b;
  };
  const parts = [hint],
    favs = SPOTS.filter(d => d.favorite && !d.avoid)
      .sort((a, b) => far(a) - far(b))
      .slice(0, 5),
    recent = store
      .get('charly-recent-spots', [])
      .map(id => SPOTS.find(d => d.id === id))
      .filter(d => d && !favs.includes(d))
      .slice(0, 3);
  if (favs.length) parts.push(h('h3', null, tr('search.favorites')), ...favs.map(d => row(d, '★', 'r-fav')));
  if (recent.length) parts.push(h('h3', null, tr('search.recent')), ...recent.map(d => row(d, '🕘', 'r-recent')));
  if (!favs.length && !recent.length) {
    const near = SPOTS.filter(d => !d.avoid)
      .sort((a, b) => far(a) - far(b))
      .slice(0, 3);
    if (near.length) parts.push(h('h3', null, tr('search.closest')), ...near.map(d => row(d, '◆', 'r-near')));
  }
  const all = btn('r-all', null, openSpotList);
  all.append(h('span', null, tr('search.allSpots', { n: SPOTS.length })), h('span', null, '›'));
  parts.push(all);
  $('results').replaceChildren(...parts);
  $('results').hidden = false;
}
$('manageSpots').addEventListener('click', hideResults); // la ★ ouvre Mes spots (spots.js)
// 3.3 : les villes sont cherchées automatiquement après une courte pause de frappe (plus besoin d'Entrée).
const geoCache = new Map();
let geoTimer = null,
  geoController = null;
function remoteFor(q) {
  return geoCache.has(q) ? geoCache.get(q) : null;
}
function hideResults() {
  $('results').hidden = true;
}
const wantsCities = q => q.length >= 3 && navigator.onLine !== false && !Charly.parseCoordinates?.(q);
async function searchCities(q) {
  clearTimeout(geoTimer);
  const current = () => $('query').value.trim() === q;
  if (geoCache.has(q)) {
    if (current()) renderResults(localMatches(q), geoCache.get(q));
    return;
  }
  geoController?.abort();
  const ctl = (geoController = new AbortController());
  try {
    const getJSON = async url => {
      const r = await fetch(url, { signal: withTimeout(ctl.signal, 10000) });
      if (!r.ok) throw Error(r.status);
      return r.json();
    };
    const c = map?.getCenter(),
      [cities, addresses] = await Promise.allSettled([
        getJSON(GEO + '?' + new URLSearchParams({ name: q, count: 8, language: 'fr' })),
        getJSON(CharlyGeoSearch.photonUrl(q, c ? { lat: c.lat, lon: c.lng } : null))
      ]);
    if (cities.status === 'rejected' && addresses.status === 'rejected') throw Error();
    const list = (cities.value?.results || []).map(x => ({
      group: 'city',
      name: x.name,
      sub: [x.admin1, x.country].filter(Boolean).join(', '),
      lat: x.latitude,
      lon: x.longitude
    }));
    // Une ville déjà proposée n'est pas répétée dans les adresses.
    for (const a of CharlyGeoSearch.photon(addresses.value))
      if (!list.some(x => x.name === a.name && Math.abs(x.lat - a.lat) < 0.05 && Math.abs(x.lon - a.lon) < 0.05))
        list.push({ ...a, group: 'address' });
    geoCache.set(q, list);
    if (geoCache.size > 40) geoCache.delete(geoCache.keys().next().value);
    if (current()) renderResults(localMatches(q), list);
  } catch (err) {
    if (geoController === ctl && current()) renderResults(localMatches(q), 'error');
  } finally {
    if (geoController === ctl) geoController = null;
  }
}
$('query').addEventListener('input', () => {
  const q = $('query').value.trim();
  clearTimeout(geoTimer);
  if (Charly.around?.input(q)) {
    geoController?.abort();
    return;
  }
  if (q.length < 2) {
    geoController?.abort();
    if (q) hideResults();
    else renderQuickSpots();
    return;
  }
  const cached = remoteFor(q),
    auto = !cached && wantsCities(q);
  renderResults(localMatches(q), cached || (auto ? 'loading' : null));
  if (auto) geoTimer = setTimeout(() => searchCities(q), 450);
});
$('query').addEventListener('focus', () => {
  const q = $('query').value.trim();
  if (Charly.around?.render()) return;
  if (q.length >= 2) renderResults(localMatches(q), remoteFor(q));
  else if (!q) renderQuickSpots();
});
// Barre du bas et panneaux ne se cachent que clavier ouvert (body.typing), plus au seul focus du champ :
// Android peut rendre le focus à la recherche sans clavier (fermeture de Mes spots), ou fermer le clavier par
// le bouton retour en laissant le focus ; l'écran restait alors sans panneau ni barre du bas. Le clavier
// rétrécit la WebView (marge ime de MainActivity) : la hauteur le révèle.
let fullH = innerHeight,
  fullW = innerWidth,
  keyboard = false;
function syncTyping() {
  if (innerWidth !== fullW) [fullW, fullH] = [innerWidth, innerHeight]; // rotation
  fullH = Math.max(fullH, innerHeight);
  const was = keyboard,
    focused = document.activeElement === $('query');
  keyboard = innerHeight < fullH - 120;
  if (was && !keyboard && focused) {
    $('query').blur();
    if (!$('query').value.trim()) hideResults();
  }
  document.body.classList.toggle('typing', keyboard && document.activeElement === $('query'));
}
addEventListener('resize', syncTyping);
$('query').addEventListener('focus', syncTyping);
$('query').addEventListener('blur', syncTyping);
$('search').onsubmit = async e => {
  e.preventDefault();
  const q = $('query').value.trim();
  if (Charly.around?.submit()) return $('query').blur();
  if (!q) return;
  $('query').blur();
  const local = localMatches(q);
  if (Charly.parseCoordinates?.(q)) {
    renderResults(local, []);
    return;
  }
  renderResults(local, remoteFor(q) || 'loading');
  await searchCities(q);
};
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('.top')) hideResults();
});

/* ---------- Ma position ---------- */
function showUser(lat, lon) {
  if (!map) return;
  if (!userMarker) {
    const el = btn(
      'me-camper',
      null,
      event => {
        event.stopPropagation();
        const point = userMarker.getLngLat();
        if (activeUniverse()) Charly.chooseLayer?.('weather');
        selectPlace(
          { name: tr('ui.locate'), sub: tr('app.hereNow'), lat: point.lat, lon: point.lng, kind: 'me' },
          { fly: false }
        );
      },
      tr('app.myVan.aria')
    );
    const image = h('img');
    image.src = './me-van.svg'; // 3.9.1 : médaillon assorti à l'icône de l'app
    image.alt = '';
    image.draggable = false;
    el.append(image);
    // Le bout de la pointe (11 px sous le médaillon) tombe pile sur la position.
    userMarker = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -11] });
  }
  userMarker.setLngLat([lon, lat]).addTo(map);
}
$('locate').onclick = async () => {
  if (!navigator.geolocation) return status(tr('spots.noGeo').replace(/\.$/, ''), 4000);
  if (await Charly.location?.askAgain()) return; // retours 4.3 : l'explication d'abord, si l'autorisation manque
  $('locate').classList.add('busy');
  status(tr('app.locating'));
  navigator.geolocation.getCurrentPosition(
    pos => {
      $('locate').classList.remove('busy');
      status('');
      // #26 : un point de plus pour le cap du voyage ; la position pourra ensuite être relue sans question.
      Charly.location.found(pos);
    },
    err => {
      $('locate').classList.remove('busy');
      if (err.code === 1)
        Charly.location.refused(); // #51 : bloquée pour de bon → écran des réglages
      else status(tr('app.positionNotFound'), 5000);
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
  );
};

/* ---------- Cycle de vie (appelé par l’activité Android) ---------- */
window.charlyBack = () => Charly.backHandlers.some(h => h.close() === true);
onBack(100, () => {
  if ($('about').open) {
    $('about').close();
    return true;
  }
  if (!$('results').hidden) {
    hideResults();
    return true;
  }
  if (selected) {
    closePlace();
    return true;
  }
  // 3.5 : seul le panneau détaillé se replie ; depuis le panneau compact ou immersif, retour quitte l'application
  // (la 3.4 imposait un appui de plus pour passer en immersif).
  if (sheetMode === 'detail') {
    setSheetMode('compact');
    return true;
  }
  return false;
});
window.charlyPause = () => {
  if (cacheTimer) flushCache();
};
window.addEventListener('pagehide', window.charlyPause);
window.charlyResume = () => {
  restoreMap();
  if (followNow) goNow();
  else syncControls();
  draw();
  schedule();
  if (selected && stale(selected))
    fetchMany([selected])
      .then(() => draw())
      .catch(() => {});
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) window.charlyPause();
  else window.charlyResume();
});
setInterval(() => {
  if (followNow && new Date().getHours() !== hour) {
    goNow();
    draw();
  }
}, 60e3);

// 3.5 : une seule écriture par changement réel de hauteur (chaque écriture recalcule le style de toute la page).
let sheetH = -1;
new ResizeObserver(() => {
  const v = $('sheet').offsetHeight;
  if (v === sheetH) return;
  sheetH = v;
  document.documentElement.style.setProperty('--sheet-h', v + 'px');
}).observe($('sheet'));

/* ---------- Démarrage ---------- */
syncControls();
setSheetMode(sheetMode, false);
applySpotsVisibility();
try {
  const view = store.get('charly-view', null);
  offlineMap = navigator.onLine === false;
  const bareStyle = {
    version: 8,
    sources: {},
    layers: [{ id: 'offline-background', type: 'background', paint: { 'background-color': '#e2edf5' } }]
  };
  map = new maplibregl.Map({
    container: 'map',
    style: offlineMap ? bareStyle : STYLE_URL,
    center: view && Array.isArray(view.c) ? view.c : [2.85, 42.9],
    zoom: view && typeof view.z === 'number' ? view.z : 7,
    minZoom: 2,
    maxZoom: 17,
    attributionControl: { compact: true },
    dragRotate: false,
    pitchWithRotate: false
  });
  map.touchZoomRotate.disableRotation();
  let initialized = false;
  function mapReady() {
    if (initialized) return;
    initialized = true;
    addSpots();
    if (Charly.installSpotMapActions) Charly.installSpotMapActions();
    status(offlineMap ? tr('app.map.simple') : '');
    const last = activeUniverse() ? null : store.get('charly-last-place', null);
    if (last && last.kind === 'spot') {
      const i = last.spotId
        ? SPOTS.findIndex(d => d.id === last.spotId)
        : SPOTS.findIndex(d => d.lat === last.lat && d.lon === last.lon && d.name === last.name);
      if (i >= 0) selectPlace(spotPlace(i), { fly: false, reveal: false });
    } else if (last && typeof last.lat === 'number' && typeof last.lon === 'number')
      selectPlace(last, { fly: false, reveal: false });
    schedule();
    // #52 : la carte va sur toi si la position est autorisée (location.js peut se charger après ce moment).
    Charly.mapIsReady = true;
    Charly.location?.centerAtStart();
  }
  map.on('load', mapReady);
  map.on('style.load', mapReady);
  function fallback() {
    if (initialized || offlineMap) return;
    offlineMap = true;
    map.setStyle(bareStyle, { diff: false });
    status(tr('app.map.fallback'));
  }
  // 2.4 : la 2.3 restait en carte simplifiée jusqu'au redémarrage si elle avait été lancée sans réseau.
  let restoring = false,
    lastRestore = 0;
  function useBare(message) {
    restoring = false;
    offlineMap = true;
    map.once('style.load', () => {
      addSpotLayers();
      schedule();
    });
    map.setStyle(bareStyle, { diff: false });
    status(message, 5000);
  }
  restoreMap = () => {
    if (!initialized || !offlineMap || restoring || navigator.onLine === false || Date.now() - lastRestore < 90e3)
      return;
    restoring = true;
    lastRestore = Date.now();
    status(tr('app.map.restoring'));
    // 3.8.2 : un échec du fond (réseau encore absent) rend tout de suite la carte simplifiée, au lieu de laisser
    // la carte sans style — donc sans spots ni calques — jusqu'à l'abandon au bout de 15 s.
    let arrived = false;
    const fail = () => {
      if (!restoring || arrived) return;
      clearTimeout(giveUp);
      map.off('error', fail);
      useBare(tr('app.map.stillDown'));
    };
    const giveUp = setTimeout(fail, 15000);
    map.on('error', fail);
    map.once('style.load', () => {
      arrived = true;
      map.off('error', fail);
      clearTimeout(giveUp);
      if (!restoring) return;
      restoring = false;
      offlineMap = false;
      addSpotLayers();
      status(tr('app.map.restored'), 2500);
      schedule();
    });
    map.setStyle(STYLE_URL, { diff: false });
  };
  window.addEventListener('online', () => {
    lastRestore = 0;
    restoreMap();
  });
  setInterval(restoreMap, 60e3);
  setTimeout(() => {
    if (!initialized) fallback();
  }, 12000);
  map.on('moveend', () => {
    schedule();
    const c = map.getCenter();
    store.set('charly-view', { c: [+c.lng.toFixed(5), +c.lat.toFixed(5)], z: +map.getZoom().toFixed(2) });
  });
  map.on('error', () => {
    if (!map.isStyleLoaded() && !initialized) fallback();
  });
} catch (e) {
  status(tr('app.map.none'));
}
