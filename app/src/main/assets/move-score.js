'use strict';
/* 3.8 : « Je bouge ou je reste ? » — logique pure, testée sans navigateur.
   On ne compare plus « où fait-il le plus beau » mais « est-ce que ça vaut la route ».
   Unité commune : la « bonne heure » (une heure de jour notée de 0 à 1 selon l'envie).
   Rester : on profite d'ici dès maintenant. Partir : la route ne rapporte rien, on ne profite du spot qu'à l'arrivée.
   Le gain est la différence de bonnes heures jusqu'à 20 h. */
const CharlyMove = (() => {
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const clamp = v => Math.max(0, Math.min(1, v));
  const END = 20; // fin de journée utile (heure du téléphone)
  const ROAD = 1.3, // détour route / vol d'oiseau
    SPEED = 65; // km/h moyens en van, pauses comprises
  const MAX_DRIVE = 3.5; // au-delà, ce n'est plus « bouger », c'est un voyage
  // #187 : les aires intégrées entrent dans la comparaison ; à gain égal, ton spot passe devant
  // (une aire doit rapporter un quart de bonne heure de plus).
  const AIRE_HANDICAP = 0.25;
  const BANDS = [
    { id: 'near', max: 0.75, min: 1 }, // libellés : move.band.<id> (locales)
    { id: 'hour', max: 1.5, min: 1.5 },
    { id: 'far', max: MAX_DRIVE, min: 3 }
  ];
  // Poids par envie : soleil, sec, calme, douceur.
  const WANTS = {
    sun: { sun: 0.6, dry: 0.25, warm: 0.15 },
    dry: { dry: 0.7, sun: 0.15, calm: 0.15 },
    calm: { calm: 0.7, dry: 0.2, sun: 0.1 },
    mild: { warm: 0.6, sun: 0.2, dry: 0.2 }
  };
  const MAX_KM = (MAX_DRIVE * SPEED) / ROAD;
  // #147 : le calque affiché choisit le critère de « meilleur temps » (les autres calques gardent 'sun').
  const LAYER_WANT = { rain: 'dry', wind: 'calm', gust: 'calm', temperature: 'mild' };
  const layerWant = mode => LAYER_WANT[mode] || 'sun';
  const critName = c =>
    c === 'mild' && typeof CharlyTastes === 'object'
      ? tr('move.crit.mildAt', { t: CharlyTastes.get().temp }) // #193 : « douceur (24°) »
      : tr(c === 'dry' ? 'app.dry' : 'move.crit.' + c); // « au sec » existe déjà

  const distance = (a, b) => {
    const rad = Math.PI / 180,
      dlat = (b.lat - a.lat) * rad,
      dlon = (b.lon - a.lon) * rad;
    const x = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
  };
  const drive = km => (km * ROAD) / SPEED; // heures
  function duration(h) {
    const m = Math.max(5, Math.round((h * 60) / 5) * 5);
    return m < 60
      ? tr('time.min', { n: m })
      : m % 60
        ? tr('time.hm', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') })
        : tr('time.h', { h: m / 60 });
  }

  /* #193 : tolérance au vent (Réglages › Mes goûts météo). Une heure est pleinement « calme » jusqu'à `from` km/h
     de rafales, puis perd sa note sur `span` km/h. « Ça va » garde les valeurs d'origine (20, puis 40). */
  const WIND = { low: { from: 12, span: 30 }, normal: { from: 20, span: 40 }, high: { from: 32, span: 48 } };
  let wind = WIND.normal;
  const setWind = level => (wind = WIND[level] || WIND.normal);
  // Une heure notée selon l'envie ; null si une donnée manque.
  function hourScore(H, i, want, ideal) {
    const t = H.temperature_2m?.[i],
      gust = H.wind_gusts_10m?.[i],
      prob = H.precipitation_probability?.[i],
      rain = H.precipitation?.[i],
      cloud = H.cloud_cover?.[i],
      code = H.weather_code?.[i];
    if (![t, gust, prob, rain, code].every(finite)) return null;
    const wet = code >= 51 || rain >= 0.3;
    const sun = wet ? 0 : finite(cloud) ? clamp(1 - cloud / 100) : ({ 0: 1, 1: 0.8, 2: 0.45, 3: 0.1 }[code] ?? 0);
    const parts = {
      sun,
      dry: clamp(1 - Math.max(prob / 100, rain / 2)),
      calm: clamp(1 - Math.max(0, gust - wind.from) / wind.span),
      warm: clamp(1 - Math.abs(t - ideal) / 12)
    };
    const w = WANTS[want] || WANTS.sun;
    let q = 0;
    for (const k in w) q += w[k] * parts[k];
    return { q, t, gust, prob, rain, code, ...parts };
  }

  // Bilan d'un lieu de l'heure `from` (incluse) à END, heures du téléphone, heures de jour seulement.
  function stats(data, date, from, want, ideal, hourIndex) {
    const H = data?.hourly;
    if (!H || !Array.isArray(H.time)) return null;
    const s = { hours: 0, value: 0, sunHours: 0, probMax: 0, gustMax: 0, tMax: -Infinity, rain: 0, code: 0 };
    for (let h = Math.max(0, Math.ceil(from)); h < END; h++) {
      const i = hourIndex(data, date, h);
      if (i < 0) return null;
      const day = H.is_day?.[i];
      if (day === 0 || (day == null && (h < 9 || h > 18))) continue;
      const r = hourScore(H, i, want, ideal);
      if (!r) return null;
      s.hours++;
      s.value += r.q;
      s.sunHours += r.sun;
      s.probMax = Math.max(s.probMax, r.prob);
      s.gustMax = Math.max(s.gustMax, r.gust);
      s.tMax = Math.max(s.tMax, r.t);
      s.rain += r.rain;
      s.code = Math.max(s.code, r.code);
    }
    s.quality = s.hours ? Math.round((s.value / s.hours) * 100) : null;
    if (!s.hours) s.tMax = null;
    return s;
  }

  /* #188 : la frise « Ici / Là-bas » : le détail heure par heure de `from` à END (heures du téléphone).
     Chaque heure : { h, night, r } (r = hourScore, null si une donnée manque). La frise colore selon le seul
     critère du calque (part), pas selon la note pondérée : une heure « bonne » y vaut au moins GOOD. */
  const PART = { sun: 'sun', dry: 'dry', calm: 'calm', mild: 'warm' };
  const GOOD = 0.6;
  const part = want => PART[want] || 'sun';
  function series(data, date, from, want, ideal, hourIndex) {
    const H = data?.hourly,
      out = [];
    if (!H || !Array.isArray(H.time)) return out;
    for (let h = Math.max(0, Math.floor(from)); h < END; h++) {
      const i = hourIndex(data, date, h),
        day = i < 0 ? null : H.is_day?.[i];
      out.push({
        h,
        night: day === 0 || (day == null && (h < 9 || h > 18)),
        r: i < 0 ? null : hourScore(H, i, want, ideal)
      });
    }
    return out;
  }
  const isGood = (x, want) => !x.night && !!x.r && x.r[part(want)] >= GOOD;
  // Bonnes heures (selon le critère) à partir de l'heure `from`.
  const goodHours = (rows, want, from) => rows.filter(x => x.h >= from && isGood(x, want)).length;
  // Fin de la première belle série à partir de `from` (heure de fin, exclue), ou null.
  function goodUntil(rows, want, from) {
    const start = rows.findIndex(x => x.h >= from && isGood(x, want));
    if (start < 0) return null;
    let i = start;
    while (i + 1 < rows.length && isGood(rows[i + 1], want)) i++;
    return rows[i].h + 1;
  }

  /* #192 : indice de confiance. `runs` : un calcul de Bouger par modèle météo, { verdict, gain } (gain null : modèle
     absent ou incomplet ici). Sûr : tous disent « Bouge ! » et leurs gains restent à SPREAD bonne heure près ;
     plutôt sûr : la majorité ; sinon incertain. Moins de 2 modèles utilisables : pas d'indice. */
  const SPREAD = 1.5;
  function confidence(runs) {
    const ok = runs.filter(r => r && Number.isFinite(r.gain));
    if (ok.length < 2) return null;
    const yes = ok.filter(r => r.verdict === 'move'),
      gains = yes.map(r => r.gain);
    let level = 'doubt',
      split = false;
    if (yes.length === ok.length) {
      split = Math.max(...gains) - Math.min(...gains) > SPREAD;
      level = split ? 'likely' : 'sure';
    } else if (yes.length > ok.length / 2) level = 'likely';
    return { level, n: ok.length, agree: yes.length, split };
  }
  // Première heure (à partir de `from`) où les modèles ne sont plus d'accord sur le critère là-bas.
  function divergeAt(seriesList, want, from) {
    const hours = (seriesList[0] || []).map(x => x.h);
    for (const h of hours) {
      if (h < from) continue;
      const votes = seriesList
        .map(s => s.find(x => x.h === h))
        .filter(x => x && !x.night && x.r)
        .map(x => isGood(x, want));
      if (votes.length >= 2 && votes.some(Boolean) && !votes.every(Boolean)) return h;
    }
    return null;
  }

  // Ce que le spot apporte de plus qu'ici, en mots.
  // #147 : le fait qui compte pour le critère passe en premier, et son seuil est plus fin.
  const ORDER = {
    sun: ['sun', 'rain', 'gust', 'temp'],
    dry: ['rain', 'sun', 'gust', 'temp'],
    calm: ['gust', 'rain', 'sun', 'temp'],
    mild: ['temp', 'sun', 'rain', 'gust']
  };
  const FALLBACK = {
    sun: 'move.fact.nicer',
    dry: 'move.fact.drier',
    calm: 'move.fact.calmer',
    mild: 'move.fact.milder'
  };
  function facts(here, there, want, ideal) {
    const order = ORDER[want] || ORDER.sun,
      first = order[0];
    const found = {};
    const sun = Math.round(there.sunHours - here.sunHours);
    if (sun >= 1) found.sun = tr('move.fact.sun', { n: sun });
    if (here.probMax - there.probMax >= (first === 'rain' ? 15 : 25))
      found.rain = tr('move.fact.rain', { there: Math.round(there.probMax), here: Math.round(here.probMax) });
    if (here.gustMax - there.gustMax >= (first === 'gust' ? 10 : 15))
      found.gust = tr('move.fact.gust', { there: Math.round(there.gustMax), here: Math.round(here.gustMax) });
    const dt = Math.round(there.tMax - here.tMax);
    if (Math.abs(dt) >= (first === 'temp' ? 2 : 3) && Math.abs(there.tMax - ideal) < Math.abs(here.tMax - ideal))
      found.temp = (dt > 0 ? '+' : '−') + Math.abs(dt) + '°';
    const out = order.filter(k => found[k]).map(k => found[k]);
    if (!out.length) out.push(tr(FALLBACK[want] || FALLBACK.sun));
    return out;
  }

  /* here : { data } ; spots : [{ d, data, km }] ; when : { date, today, now } (now = heure décimale du téléphone).
     Renvoie le bilan d'ici, les options par rayon d'action et le verdict. */
  /* #151 : `bias(place)` → { points, side } (CharlyHeading.bias, cap du voyage). Devant : +8 / +4 points,
     derrière : −4 / −8. Bouger : 16 points = une demi-bonne heure, un spot derrière doit donc gagner plus. */
  const NO_BIAS = { points: 0, side: null };
  const sideOf = (bias, d) => (bias ? bias(d) || NO_BIAS : NO_BIAS);
  function plan({ here, spots, date, today, now, want = 'sun', ideal = 22, hourIndex, bias = null }) {
    const depart = today ? Math.max(8, now) : 9;
    const late = today && END - Math.ceil(depart) < 3;
    const H = stats(here.data, date, depart, want, ideal, hourIndex);
    if (!H) return { error: 'here' };
    const rows = [];
    for (const x of spots) {
      if (x.km < 3 || x.km > MAX_KM) continue;
      const hours = drive(x.km),
        arrive = depart + Math.max(1, Math.ceil(hours)); // ranger le camp + route : au moins une heure perdue
      if (END - arrive < 2) continue;
      const S = stats(x.data, date, arrive, want, ideal, hourIndex);
      if (!S || !S.hours) continue;
      const band = BANDS.find(b => hours <= b.max),
        gain = S.value - H.value,
        { points, side } = sideOf(bias, x.d);
      rows.push({
        ...x,
        band,
        drive: hours,
        arrive,
        stats: S,
        gain,
        side,
        score: gain + points / 16 - (x.d.aire ? AIRE_HANDICAP : 0)
      });
    }
    rows.sort((a, b) => b.score - a.score || a.km - b.km);
    const options = [];
    for (const b of BANDS) {
      const best = rows.find(r => r.band === b && r.score >= b.min && r.gain > 0);
      if (best) options.push({ ...best, facts: facts(H, best.stats, want, ideal) });
    }
    const top = rows[0] || null;
    return {
      depart,
      late,
      here: H,
      options,
      verdict: options.length ? 'move' : 'stay',
      best: options.length ? options.reduce((a, b) => (b.score > a.score ? b : a)) : null,
      runnerUp: top,
      compared: rows.length,
      comparedAires: rows.filter(r => r.d.aire).length
    };
  }

  /* #28 : « Je dois partir » — on part quoi qu'il arrive (délogé, lieu bruyant…). Pas de seuil « ça vaut la route » :
     le meilleur ailleurs (à plus de 3 km d'ici), classé par la qualité moyenne du temps sur place,
     moins 10 points par heure de route. Arrivée après la tombée du jour : `tomorrow` (données du lendemain)
     sert à classer, sinon le plus près d'abord. Chaque option dit si c'est mieux, pareil ou moins bien qu'ici. */
  const PER_HOUR = 10,
    SAME = 8; // écart de qualité (sur 100) en dessous duquel c'est « comme ici »
  function escape({
    here,
    spots,
    date,
    today,
    now,
    want = 'sun',
    ideal = 22,
    hourIndex,
    tomorrow = null,
    bias = null
  }) {
    const depart = today ? Math.max(8, now) : 9;
    const H = stats(here.data, date, depart, want, ideal, hourIndex) || { hours: 0, quality: null };
    const rows = [];
    for (const x of spots) {
      if (x.km < 3 || x.km > MAX_KM) continue;
      const hours = drive(x.km),
        arrive = depart + Math.max(1, Math.ceil(hours));
      let S = END - arrive >= 1 ? stats(x.data, date, arrive, want, ideal, hourIndex) : null,
        nextDay = false;
      if ((!S || !S.hours) && tomorrow) {
        S = stats(x.data, tomorrow, 8, want, ideal, hourIndex);
        nextDay = !!S?.hours;
      }
      if (S && !S.hours) S = null;
      const band = BANDS.find(b => hours <= b.max),
        { points, side } = sideOf(bias, x.d);
      const score = S ? S.quality - PER_HOUR * hours + points : null;
      rows.push({ ...x, band, drive: hours, arrive, stats: S, nextDay, score, side });
    }
    rows.sort((a, b) =>
      a.score == null || b.score == null
        ? (a.score == null) - (b.score == null) || a.km - b.km
        : b.score - a.score || a.km - b.km
    );
    // Comparé à ici : même base horaire quand c'est possible (aujourd'hui), sinon la qualité seule.
    const vs = r => {
      if (!r.stats || H.quality == null || r.nextDay) return null;
      const d = r.stats.quality - H.quality;
      return d >= SAME ? 'better' : d <= -SAME ? 'worse' : 'same';
    };
    const options = [];
    for (const b of BANDS) {
      const best = rows.find(r => r.band === b);
      if (best)
        options.push({
          ...best,
          vs: vs(best),
          facts: best.stats && vs(best) === 'better' && !best.nextDay ? facts(H, best.stats, want, ideal) : []
        });
    }
    const best = options.length ? options.find(o => o.d === rows[0].d) || options[0] : null;
    return { depart, here: H, options, best, compared: rows.length, verdict: 'forced' };
  }

  /* 3.9 : « Besoin d'eau » — pas de pari météo : les trois lieux avec eau les plus proches en route,
     à plus de 300 m les uns des autres. places : [{ lat, lon, name, ... }]. */
  // #229 : avec un cap ou une destination (bias), ce qui est en route passe devant, ce qui est derrière recule.
  const WATER_FACTOR = { 12: 0.5, 8: 0.6, 4: 0.8, 0: 1, '-4': 1.3, '-8': 1.6 };
  function water({ origin, places, limit = 3, bias = null }) {
    const rows = [];
    for (const d of places) {
      const km = distance(origin, d);
      if (km <= MAX_KM) rows.push({ d, km, rank: km * (bias ? (WATER_FACTOR[bias(d).points] ?? 1) : 1) });
    }
    rows.sort((a, b) => a.rank - b.rank);
    const options = [];
    for (const r of rows) {
      if (options.length >= limit) break;
      if (options.some(o => distance(o.d, r.d) < 0.3)) continue;
      const hours = drive(r.km);
      options.push({ ...r, drive: hours, band: BANDS.find(b => hours <= b.max) || BANDS[BANDS.length - 1] });
    }
    return { options, compared: rows.length };
  }

  /* 4.5 (#88) : « Je dois partir » de nuit (délogé à 3 h du matin). Pas de pari météo pour demain : le lieu de nuit
     le plus proche à plus de 3 km, en un coup d'œil. Coût en minutes de route, plus des pénalités :
     aire publique +8, parking +12 (souvent moins calme), nuit agitée (rafales > 50 km/h ou > 4 mm de pluie) +15 ;
     favori −5. Au plus `limit` lieux, à plus de 300 m les uns des autres. Une heure de route au plus, puis
     jusqu'à MAX_KM seulement si rien de plus près. candidates : [{ lat, lon, name, kind, favorite, night }]. */
  const NIGHT_PENALTY = { spot: 0, aire: 8, parking: 12 };
  const roughNight = n => !!n && ((n.gust ?? 0) > 50 || (n.rain ?? 0) > 4);
  function nightEscape({ origin, candidates, limit = 3, bias = null }) {
    const rows = [];
    for (const c of candidates || []) {
      if (!Number.isFinite(c?.lat) || !Number.isFinite(c?.lon)) continue;
      const km = distance(origin, c);
      if (km < 3 || km > MAX_KM) continue;
      const hours = drive(km),
        rough = roughNight(c.night);
      const { points, side } = sideOf(bias, c); // #151 : en minutes, devant −8, derrière +8
      const cost = hours * 60 + (NIGHT_PENALTY[c.kind] ?? 10) + (rough ? 15 : 0) - (c.favorite ? 5 : 0) - points;
      rows.push({ d: c, km, drive: hours, cost, rough, side, band: BANDS.find(b => hours <= b.max) });
    }
    rows.sort((a, b) => a.cost - b.cost || a.km - b.km);
    const pick = list => {
      const out = [];
      for (const r of list) {
        if (out.length >= limit) break;
        if (!out.some(o => distance(o.d, r.d) < 0.3)) out.push(r);
      }
      return out;
    };
    const close = rows.filter(r => r.drive <= 1);
    const options = pick(close.length ? close : rows);
    return { options, best: options[0] || null, compared: rows.length, verdict: 'night', far: !close.length };
  }

  return {
    plan,
    escape,
    nightEscape,
    water,
    stats,
    hourScore,
    series,
    part,
    isGood,
    goodHours,
    goodUntil,
    confidence,
    divergeAt,
    SPREAD,
    GOOD,
    facts,
    distance,
    drive,
    duration,
    BANDS,
    WANTS,
    ORDER,
    layerWant,
    critName,
    setWind,
    WIND,
    MAX_KM,
    AIRE_HANDICAP,
    END
  };
})();
