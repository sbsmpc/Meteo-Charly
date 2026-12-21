'use strict';
/* 3.7 — « Où dort-on ce soir ? » : logique pure (sans DOM), testée seule.
   Lieux de nuit OpenStreetMap (aires de camping-car, campings, parkings autorisés), statistiques de la nuit
   (20 h → 8 h), score sur 100 et phrase lisible d'un coup d'œil. */
const CharlyNight = (() => {
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const clamp = v => Math.max(0, Math.min(1, v));
  const rad = Math.PI / 180;
  const distance = (a, b) => {
    const dlat = (b.lat - a.lat) * rad,
      dlon = (b.lon - a.lon) * rad,
      h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  };
  // Un spot perso est candidat s'il est en favori, si sa catégorie ou ses listes disent « lieu de nuit »
  // (Aire de camping-car, Camping, Parking, Nuit, Bivouac…). Sans catégorie, on regarde le nom et la description.
  // 3.7 : mots entiers seulement (« Bar Los Aires » n'est pas une aire).
  const SLEEP =
    /(^|[^\p{L}])(bivouac|nuit|dormir|dodo|aire|camping|parking|parkplatz|stellplatz|área|area|aparcamiento|aparcament|estacionamiento|autocaravanas?|sosta|van)([^\p{L}]|$)/iu;
  // « Gratuit seulement » (3.9, #7) : une aire OSM doit être déclarée gratuite (prix inconnu = écartée) ;
  // un spot perso est gratuit tant que sa case « Payant » n'est pas cochée (#9).
  const freeOk = c => (c.kind === 'spot' ? !c.paid : c.free === true);
  const sleepSpot = d => {
    if (!d || d.avoid) return false;
    if (d.favorite) return true;
    const tagged = [d.category, ...(d.lists || [])].filter(Boolean).join(' ');
    return tagged ? SLEEP.test(tagged) : SLEEP.test([d.name, d.description].join(' '));
  };

  /* ---------- OpenStreetMap (Postpass, comme les points d'eau) ---------- */
  function sql(b) {
    if (!b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) throw Error('Zone invalide');
    const box = b.map(x => x.toFixed(4)).join(',');
    return (
      'SELECT osm_type,osm_id,tags,ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE geom && ST_MakeEnvelope(' +
      box +
      ",4326) AND (tags->>'tourism' IN ('caravan_site','camp_site') OR (tags->>'amenity'='parking' AND tags->>'motorhome' IN ('yes','designated'))" +
      " OR tags->>'amenity' IN ('drinking_water','water_point') OR tags->>'man_made'='water_tap') LIMIT 1200"
    );
  }
  const KIND = {
    aire: {
      icon: '🚐',
      get label() {
        return tr('aires.kind.aire');
      }
    },
    camping: {
      icon: '⛺',
      get label() {
        return tr('night.kind.camping');
      }
    },
    parking: {
      icon: '🅿️',
      get label() {
        return tr('aires.kind.parking');
      }
    },
    spot: {
      icon: '◆',
      get label() {
        return tr('night.kind.spot');
      }
    }
  };
  // 3.7.3 : payant ou gratuit (fee=yes/no), et tarif quand OSM le donne (charge=« 12 EUR », « €8/night »…).
  function price(charge) {
    const m = String(charge || '').match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b|euros?\b)|€\s*(\d+(?:[.,]\d{1,2})?)/i);
    if (!m) return null;
    const v = parseFloat((m[1] || m[2]).replace(',', '.'));
    if (!Number.isFinite(v)) return null;
    // Au-delà de 100 €, ce n'est pas une nuit (abonnement à l'année, coquille OSM) : payant, tarif inconnu.
    if (v > 100) return { value: v, text: null };
    const unit = /night|nuit|noche|nacht|24\s*h|day|jour|d[ií]a|tag/i.test(charge) ? tr('night.perNight') : '';
    return { value: v, text: CharlyI18n.num(v) + ' €' + unit };
  }
  function cost(t) {
    const p = price(t.charge);
    if (t.fee === 'no' || (p && p.value === 0)) return { free: true, price: null };
    if (t.fee === 'yes' || t.fee === 'donation' || p) return { free: false, price: p ? p.text : null };
    return { free: null, price: null };
  }
  function parse(doc) {
    const sites = [],
      water = [];
    for (const f of doc?.features || []) {
      const c = f?.geometry?.coordinates,
        t = f?.properties?.tags || {};
      if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1])) continue;
      const p = { lat: c[1], lon: c[0] };
      if (['drinking_water', 'water_point'].includes(t.amenity) || t.man_made === 'water_tap') {
        if (t.access !== 'private' && t.access !== 'no' && t.drinking_water !== 'no') water.push(p);
        continue;
      }
      if (['private', 'no'].includes(t.access)) continue;
      let kind = t.tourism === 'caravan_site' ? 'aire' : t.tourism === 'camp_site' ? 'camping' : 'parking';
      // Camping réservé aux tentes ou bivouac de randonnée : pas pour un van.
      if (kind === 'camping' && (t.caravans === 'no' || t.motorhome === 'no' || t.backcountry === 'yes')) continue;
      if (t.disused === 'yes' || t['disused:tourism']) continue;
      sites.push({
        ...p,
        id: (f.properties.osm_type || 'N') + f.properties.osm_id,
        name: t.name || KIND[kind].label,
        named: !!t.name,
        kind,
        ...cost(t),
        water: t.drinking_water === 'yes' || t.water_point === 'yes',
        dump: t.sanitary_dump_station === 'yes' || t.sanitary_dump_station === 'customers',
        power: !!t.power_supply && t.power_supply !== 'no',
        source: 'OSM',
        ...(typeof CharlyLimits === 'object' ? CharlyLimits.fromTags(t) : {}) // 3.9 (#12)
      });
    }
    return { sites, water };
  }
  // Une prévision par case d'environ 10 km : économise le quota Open-Meteo (1 appel par lieu demandé).
  const cell = p => ({ lat: Math.floor(p.lat * 10) / 10 + 0.05, lon: Math.floor(p.lon * 10) / 10 + 0.05 });

  /* ---------- Météo de la nuit ---------- */
  // idx(data, jourISO, heure du téléphone) → index horaire (ForecastTime.hourIndex dans l'appli).
  function nightStats(data, evening, morning, idx) {
    const H = data?.hourly;
    if (!H) return null;
    const rows = [];
    for (const [iso, hours] of [
      [evening, [20, 21, 22, 23]],
      [morning, [0, 1, 2, 3, 4, 5, 6, 7]]
    ])
      for (const hh of hours) {
        const i = idx(data, iso, hh);
        if (i >= 0 && finite(H.temperature_2m?.[i])) rows.push(i);
      }
    if (rows.length < 6) return null;
    const pick = k => rows.map(i => H[k]?.[i]).filter(finite);
    const max = a => (a.length ? Math.max(...a) : null),
      sum = a => a.reduce((s, v) => s + v, 0);
    const clouds = [8, 9, 10]
      .map(hh => idx(data, morning, hh))
      .map(i => H.cloud_cover?.[i])
      .filter(finite);
    return {
      gust: max(pick('wind_gusts_10m')),
      wind: max(pick('wind_speed_10m')),
      rain: Math.round(sum(pick('precipitation')) * 10) / 10,
      prob: max(pick('precipitation_probability')),
      tmin: Math.min(...pick('temperature_2m')),
      morningCloud: clouds.length ? sum(clouds) / clouds.length : null
    };
  }

  /* ---------- Score sur 100 ---------- */
  function score(c) {
    const s = c.stats;
    if (!s) return null;
    const gust = finite(s.gust) ? s.gust : finite(s.wind) ? s.wind * 1.4 : 30;
    const parts = {
      calm: 30 * clamp(1 - (gust - 20) / 30), // le van tangue au-delà de 30-35 km/h en rafales
      dry: 20 * clamp(1 - Math.max(s.rain / 4, ((s.prob ?? 0) - 20) / 80)),
      comfort: 15 * clamp(1 - Math.max(6 - s.tmin, s.tmin - 17, 0) / 10),
      sun: finite(s.morningCloud) ? 15 * clamp(1 - s.morningCloud / 100) : 7,
      water: c.water ? 10 : finite(c.waterM) ? 10 * clamp(1 - (c.waterM - 300) / 1700) : 0,
      near: 10 * clamp(1 - (c.dist / Math.max(10, c.radius)) * 0.8)
    };
    const bonus = c.favorite ? 6 : c.kind === 'spot' ? 4 : c.named ? 1 : 0;
    const total = Math.min(100, Math.round(Object.values(parts).reduce((a, v) => a + v, 0) + bonus));
    return {
      score: total,
      parts,
      verdict: tr(
        total >= 80 ? 'night.v.ideal' : total >= 65 ? 'night.v.good' : total >= 50 ? 'night.v.ok' : 'night.v.rough'
      )
    };
  }

  /* ---------- Phrase ---------- */
  const hhmm = d => CharlyI18n.clock(d.getHours(), d.getMinutes());
  const meters = m =>
    m < 950
      ? Math.round(m / 50) * 50 + ' m'
      : CharlyI18n.num(m / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
  function facts(c) {
    const s = c.stats,
      out = [];
    const g = Math.round(s.gust ?? s.wind ?? 0);
    out.push(
      g <= 20
        ? { icon: '🍃', text: tr('night.f.calm', { n: g }), good: true }
        : g <= 35
          ? { icon: '💨', text: tr('night.f.breeze', { n: g }) }
          : { icon: '🌬️', text: tr('night.f.gale', { n: g }), bad: true }
    );
    out.push(
      s.rain < 0.2 && (s.prob ?? 0) < 35
        ? { icon: '☂️', text: tr('app.dry'), good: true }
        : s.rain < 2
          ? { icon: '🌦️', text: tr('night.f.drops') }
          : { icon: '🌧️', text: tr('night.f.rain', { mm: s.rain }), bad: true }
    );
    out.push({
      icon: '🌡️',
      text: tr('night.f.tmin', { t: Math.round(s.tmin) }),
      good: s.tmin >= 5 && s.tmin <= 17,
      bad: s.tmin < 0 || s.tmin > 22
    });
    if (c.sunrise && finite(s.morningCloud) && s.morningCloud < 55)
      out.push({ icon: '☀️', text: tr('night.f.sunrise', { h: hhmm(c.sunrise) }), good: true });
    else if (finite(s.morningCloud) && s.morningCloud >= 75)
      out.push({ icon: '☁️', text: tr('night.f.cloudyMorning') });
    if (c.water) out.push({ icon: '🚰', text: tr('night.f.water'), good: true });
    else if (finite(c.waterM) && c.waterM < 1500)
      out.push({ icon: '🚰', text: tr('night.f.waterAt', { d: meters(c.waterM) }), good: true });
    return out;
  }
  function sentence(c) {
    const f = facts(c).map(x => x.text);
    return f.length ? f[0].charAt(0).toUpperCase() + f.join(' · ').slice(1) + '.' : '';
  }
  // Le conseil du soir quand même le meilleur choix n'est pas fameux.
  function headline(best) {
    if (!best) return tr('night.h.none');
    const s = best.rank.score;
    return tr(s >= 80 ? 'night.h.great' : s >= 65 ? 'night.h.good' : s >= 50 ? 'night.h.meh' : 'night.h.rough');
  }
  return {
    sql,
    parse,
    price,
    cost,
    cell,
    nightStats,
    score,
    facts,
    sentence,
    headline,
    distance,
    sleepSpot,
    freeOk,
    KIND
  };
})();
