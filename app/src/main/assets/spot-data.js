'use strict';
const SpotData = (() => {
  const KEY = 'charly-spots-v1';
  const clean = (s, n) =>
    String(s ?? '')
      .trim()
      .slice(0, n);
  function valid(d) {
    return (
      d &&
      typeof d.lat === 'number' &&
      typeof d.lon === 'number' &&
      Number.isFinite(d.lat) &&
      Number.isFinite(d.lon) &&
      Math.abs(d.lat) <= 90 &&
      Math.abs(d.lon) <= 180 &&
      clean(d.name, 160)
    );
  }
  function normalize(d, id) {
    return {
      id: clean(d.id || id, 100),
      name: clean(d.name, 160),
      country: clean(d.country, 80) || 'Non renseigné',
      lat: d.lat,
      lon: d.lon,
      description: clean(d.description, 4000),
      category: clean(d.category, 80),
      favorite: d.favorite === true,
      avoid: d.avoid === true,
      paid: d.paid === true, // 3.9 (#9) : décoché = gratuit
      lists: Array.isArray(d.lists) ? [...new Set(d.lists.map(x => clean(x, 80)).filter(Boolean))].slice(0, 50) : [],
      visits: visits(d.visits)
    };
  }
  /* #202 : visites, une par jour (« 2026-08-12 »), la plus récente d'abord. La météo du jour (wx) est gardée quand
     l'app l'avait : elle servira à apprendre ce que tu aimes (#193). Une date seule (ancien format, GPX) est acceptée. */
  const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const num = v => (Number.isFinite(+v) && v !== null && v !== '' ? Math.round(+v * 10) / 10 : undefined);
  function visits(a) {
    if (!Array.isArray(a)) return [];
    const by = new Map();
    for (const v of a) {
      const day = typeof v === 'string' ? v : v && v.d;
      if (typeof day !== 'string' || !DAY.test(day) || by.get(day)?.wx) continue;
      const w = v && typeof v === 'object' && v.wx && typeof v.wx === 'object' ? v.wx : null,
        wx = w ? { t: num(w.t), code: num(w.code), wind: num(w.wind), rainP: num(w.rainP) } : null;
      if (wx) for (const k of Object.keys(wx)) if (wx[k] === undefined) delete wx[k];
      // Même jour noté deux fois (import d'un GPX) : la version qui a la météo l'emporte, pour qu'un export enrichi
      // (météo retrouvée des anciennes visites) complète les visites déjà là.
      if (wx && Object.keys(wx).length) by.set(day, { d: day, wx });
      else if (!by.has(day)) by.set(day, { d: day });
    }
    return [...by.values()].sort((x, y) => (x.d < y.d ? 1 : -1)).slice(0, 1000);
  }
  // Fusion à l'import (GPX) : les visites des deux côtés, sans doublon de jour (celle qui a la météo est gardée).
  const mergeVisits = (a, b) => visits([...(a || []), ...(b || [])]);
  // 3.5 : jusqu'en 3.4, UN seul spot illisible faisait recharger les spots d'origine, puis écraser
  // la sauvegarde : ajouts, favoris, catégories et lieux à éviter étaient perdus sans message.
  // Désormais les spots lisibles sont conservés et l'original est copié dans BACKUP avant toute réécriture.
  const BACKUP = KEY + '-backup';
  let issue = '';
  function backup(raw) {
    try {
      localStorage.setItem(BACKUP, raw);
      return true;
    } catch {
      return false;
    }
  }
  function load(seed) {
    issue = '';
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch {}
    if (raw !== null) {
      let a = null;
      try {
        a = JSON.parse(raw);
      } catch {}
      if (Array.isArray(a)) {
        const ok = a.filter(valid),
          out = ok.map((d, i) => normalize(d, 'saved-' + i));
        if (ok.length === a.length) return seedCategories(out, seed);
        const lost = a.length - ok.length;
        // Sans copie de secours possible, on n'écrit rien : la sauvegarde d'origine reste intacte.
        if (backup(raw))
          try {
            save(out);
          } catch {}
        issue = tr('spotData.lost', { n: lost }) + ' · ' + tr('spotData.backupKept');
        return out;
      }
      // Sauvegarde illisible : copie de secours, puis liste d'origine affichée SANS écraser la sauvegarde.
      backup(raw);
      issue = tr('spotData.unreadable');
      return seed.filter(valid).map((d, i) => normalize(d, 'initial-' + i));
    }
    const out = seed.filter(valid).map((d, i) => normalize(d, 'initial-' + i));
    try {
      save(out);
    } catch {}
    return out;
  }
  // 3.7 : les spots d'origine ont reçu une catégorie. Une seule fois, on la recopie dans la sauvegarde du téléphone
  // pour les spots retrouvés aux mêmes coordonnées et restés SANS catégorie : un choix fait à la main n'est jamais écrasé.
  const SEEDED = 'charly-seed-categories-v1';
  function seedCategories(out, seed) {
    try {
      if (localStorage.getItem(SEEDED)) return out;
    } catch {
      return out;
    }
    let changed = 0;
    for (const d of out) {
      if (d.category) continue;
      const s = seed.find(x => x && x.category && Math.abs(x.lat - d.lat) < 1e-6 && Math.abs(x.lon - d.lon) < 1e-6);
      if (s) {
        d.category = clean(s.category, 80);
        changed++;
      }
    }
    try {
      if (changed) save(out);
      localStorage.setItem(SEEDED, String(changed));
    } catch {
      /* stockage plein : on réessaiera au prochain démarrage */
    }
    return out;
  }
  // Les spots passent avant le cache météo : si le stockage est plein, on libère ce cache (reconstructible) et on réessaie.
  function save(a) {
    const json = JSON.stringify(a);
    try {
      localStorage.setItem(KEY, json);
    } catch (e) {
      localStorage.removeItem('charly-weather-v2');
      localStorage.setItem(KEY, json);
    }
  }
  function id() {
    return 'spot-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }
  const duplicate = (a, d) => a.some(x => Math.abs(x.lat - d.lat) <= 0.00001 && Math.abs(x.lon - d.lon) <= 0.00001);
  const xml = s =>
    String(s ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  function exportGPX(a) {
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Météo Charly" xmlns="http://www.topografix.com/GPX/1/1" xmlns:charly="https://meteo-charly.local/gpx">\n' +
      a
        .map(
          d =>
            '<wpt lat="' +
            d.lat +
            '" lon="' +
            d.lon +
            '"><name>' +
            xml(d.name) +
            '</name><desc>' +
            xml(d.description) +
            '</desc><extensions><charly:country>' +
            xml(d.country) +
            '</charly:country><charly:category>' +
            xml(d.category) +
            '</charly:category><charly:favorite>' +
            String(!!d.favorite) +
            '</charly:favorite><charly:avoid>' +
            String(!!d.avoid) +
            '</charly:avoid>' +
            (d.paid ? '<charly:paid>true</charly:paid>' : '') +
            (d.lists || []).map(x => '<charly:list>' + xml(x) + '</charly:list>').join('') +
            (d.visits || [])
              .map(
                v =>
                  '<charly:visit' +
                  Object.entries(v.wx || {})
                    .map(([k, x]) => ' ' + k + '="' + x + '"')
                    .join('') +
                  '>' +
                  v.d +
                  '</charly:visit>'
              )
              .join('') +
            '</extensions></wpt>'
        )
        .join('\n') +
      '\n</gpx>'
    );
  }
  function parseGPX(text) {
    if (typeof text !== 'string' || text.length > 10000000 || /<!DOCTYPE|<!ENTITY/i.test(text))
      throw Error(tr('spotData.gpxBad'));
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'gpx')
      throw Error(tr('spotData.gpxInvalid'));
    const nodes = Array.from(doc.getElementsByTagNameNS('*', 'wpt'));
    if (nodes.length > 10000) throw Error(tr('spotData.gpxMax'));
    const child = (n, name) => Array.from(n.children).find(e => e.localName === name)?.textContent || '';
    let invalid = 0;
    const points = [];
    for (const n of nodes) {
      const lat = n.getAttribute('lat'),
        lon = n.getAttribute('lon');
      const ext = Array.from(n.getElementsByTagNameNS('*', 'country'))[0];
      const d = {
        name: child(n, 'name') || tr('spotData.imported'),
        country: ext?.textContent || 'Non renseigné',
        lat: lat == null || !lat.trim() ? NaN : Number(lat),
        lon: lon == null || !lon.trim() ? NaN : Number(lon),
        description: child(n, 'desc'),
        category: n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'category')[0]?.textContent,
        favorite: n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'favorite')[0]?.textContent === 'true',
        avoid: n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'avoid')[0]?.textContent === 'true',
        paid: n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'paid')[0]?.textContent === 'true',
        lists: Array.from(n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'list')).map(e => e.textContent),
        visits: Array.from(n.getElementsByTagNameNS('https://meteo-charly.local/gpx', 'visit')).map(e => ({
          d: e.textContent.trim(),
          wx: Object.fromEntries(['t', 'code', 'wind', 'rainP'].map(k => [k, e.getAttribute(k)]))
        }))
      };
      if (valid(d)) points.push(normalize(d, id()));
      else invalid++;
    }
    return { points, invalid };
  }
  return {
    load,
    save,
    id,
    valid,
    normalize,
    duplicate,
    exportGPX,
    visits,
    mergeVisits,
    parseGPX,
    get issue() {
      return issue;
    },
    BACKUP
  };
})();
