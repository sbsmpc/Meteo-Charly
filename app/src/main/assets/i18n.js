'use strict';
/* #81 : traductions. Le français reste la langue source : il est écrit dans index.html et dans locales/fr.js, et
   sert de dernier secours (après l'anglais) pour toute clé absente d'une autre langue. Langue affichée : le choix fait dans Plus › Apparence,
   sinon la première langue préférée d'Android (navigator.languages) dont on a le dictionnaire, sinon l'anglais,
   sinon le français. Tant qu'un seul dictionnaire existe, tout reste en français.
   Usage : tr('cle'), tr('cle', { n: 3, nom: 'Col' }) ; un texte à pluriels est un objet { one, other, … } choisi
   par Intl.PluralRules selon `n`. Dans index.html : data-i18n (texte), data-i18n-html, data-i18n-aria, data-i18n-title,
   data-i18n-placeholder. Les dictionnaires (locales/xx.js) sont des scripts classiques qui appellent
   CharlyI18n.add('xx', { … }). */
const CharlyI18n = (() => {
  const SUPPORTED = ['fr', 'en', 'de', 'es', 'it', 'nl'],
    LOCALES = { fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT', nl: 'nl-NL' },
    NAMES = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano', nl: 'Nederlands' },
    KEY = 'charly-lang',
    dicts = {};
  let lang = null;

  /* Choix de la langue (pure) : `forced` s'il est disponible, sinon la première langue préférée disponible,
     sinon l'anglais, sinon le français. « de-AT », « nl_BE » ou « EN » comptent pour de, nl, en. */
  function pick(preferred, available, forced) {
    const ok = l => available.includes(l);
    if (forced && ok(forced)) return forced;
    for (const p of preferred || []) {
      const base = String(p).slice(0, 2).toLowerCase();
      if (ok(base)) return base;
    }
    return ok('en') ? 'en' : 'fr';
  }
  function forced() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      return SUPPORTED.includes(v) ? v : null;
    } catch {
      return null;
    }
  }
  /* Une langue s'impose toute seule quand 80 % des textes sont traduits (le reste s'affiche en français) ;
     avant, on peut déjà la choisir dans Plus › Apparence pour la relire. */
  const READY = 0.8;
  const size = l => Object.keys(dicts[l] || {}).length;
  const share = l => (l === 'fr' ? 1 : size(l) / Math.max(1, size('fr')));
  const available = () => SUPPORTED.filter(l => l === 'fr' || size(l) > 0);
  const ready = () => SUPPORTED.filter(l => dicts[l] && share(l) >= READY);
  function current() {
    if (!lang) {
      const nav = typeof navigator === 'object' ? navigator : {}, // hors navigateur (tests Node) : français
        prefs = nav.languages?.length ? nav.languages : [nav.language],
        f = available().includes(forced()) ? forced() : null;
      lang = pick(prefs, f ? [...ready(), f] : ready(), f);
    }
    return lang;
  }
  function add(l, dict) {
    dicts[l] = { ...dicts[l], ...dict };
    lang = null; // un dictionnaire de plus peut changer la langue choisie
  }
  const locale = () => LOCALES[current()];
  const num = (n, o) => Number(n).toLocaleString(locale(), o);
  function plural(v, n) {
    if (!v || typeof v !== 'object') return v;
    const rule = Number.isFinite(n) ? new Intl.PluralRules(locale()).select(n) : 'other';
    return v[rule] ?? v.other;
  }
  // Secours d'un texte pas encore traduit : l'anglais (plus compris hors de France), puis le français.
  function raw(key, l = current()) {
    return dicts[l]?.[key] ?? (l === 'fr' ? undefined : dicts.en?.[key]) ?? dicts.fr?.[key];
  }
  function t(key, vars = {}) {
    let v = plural(raw(key), vars.n);
    if (v == null) return key;
    return String(v).replace(/\{(\w+)\}/g, (m, k) =>
      k in vars ? (typeof vars[k] === 'number' ? num(vars[k]) : String(vars[k])) : m
    );
  }
  // Textes de la page : seul ce qui a une clé change ; sans traduction, le français déjà écrit reste.
  const ATTRS = [
    ['i18nAria', 'aria-label'],
    ['i18nTitle', 'title'],
    ['i18nPlaceholder', 'placeholder']
  ];
  // La page est écrite en français : en français, rien à réécrire. data-i18n-html garde gras et liens (textes de
  // nos dictionnaires uniquement, jamais de données reçues).
  function apply(root = document) {
    document.documentElement.lang = current();
    if (current() === 'fr') return;
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const v = raw(el.dataset.i18n);
      if (typeof v === 'string' && el.textContent !== v) el.textContent = v;
    }
    for (const el of root.querySelectorAll('[data-i18n-html]')) {
      const v = raw(el.dataset.i18nHtml);
      if (typeof v === 'string') el.innerHTML = v;
    }
    for (const [data, attr] of ATTRS)
      for (const el of root.querySelectorAll('[data-' + data.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + ']')) {
        const v = raw(el.dataset[data]);
        if (typeof v === 'string') el.setAttribute(attr, v);
      }
  }
  function set(l) {
    try {
      if (l && SUPPORTED.includes(l)) localStorage.setItem(KEY, JSON.stringify(l));
      else localStorage.removeItem(KEY);
    } catch {}
    lang = null;
  }
  /* Au démarrage (app.js) : textes de la page, et réglage « Langue » de Plus › Apparence dès que deux langues
     existent. Changer de langue recharge l'app : tous les textes, formats et services repartent dans la bonne. */
  function start() {
    apply();
    const box = document.getElementById('langSetting'),
      select = document.getElementById('langSelect'),
      langs = available();
    if (!box || !select) return;
    box.hidden = langs.length < 2;
    if (box.hidden) return;
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = t('lang.auto');
    select.replaceChildren(
      auto,
      ...langs.map(l => {
        const o = document.createElement('option');
        o.value = l;
        o.textContent = NAMES[l] + (share(l) < READY ? ' · ' + Math.floor(share(l) * 100) + ' %' : '');
        return o;
      })
    );
    select.value = forced() || '';
    select.onchange = () => {
      set(select.value);
      location.reload();
    };
  }
  // Heure de la journée : 12 h (« 2 PM ») en anglais, sinon les textes de la langue (« 14 h », « 14 h 30 »).
  const H12 = { en: true };
  const h12 = () => !!H12[current()];
  function clock(h, m = 0) {
    if (h12())
      return new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        minute: m ? '2-digit' : undefined,
        timeZone: 'UTC'
      }).format(Date.UTC(2000, 0, 1, h, m));
    return t(m === 30 ? 'time.clockHalf' : m ? 'time.clockHM' : 'time.clock', { h, m: String(m).padStart(2, '0') });
  }
  // Heure courte des listes (« 14h », « 2 PM »).
  const hourShort = h => (h12() ? clock(h) : t('time.hourShort', { h: String(h).padStart(2, '0') }));
  const dump = l => ({ ...dicts[l] });
  return {
    start,
    dump,
    ready,
    share,
    pick,
    add,
    t,
    raw,
    clock,
    hourShort,
    get h12() {
      return h12();
    },
    apply,
    set,
    num,
    available,
    forced,
    get lang() {
      return current();
    },
    get locale() {
      return locale();
    },
    SUPPORTED,
    NAMES
  };
})();
const tr = CharlyI18n.t;
// Hors navigateur (outils et tests Node, par require) : le français, langue source, est chargé d'office.
if (typeof module !== 'undefined' && typeof require === 'function') {
  const fs = require('node:fs'),
    path = require('node:path');
  new Function('CharlyI18n', fs.readFileSync(path.join(__dirname, 'locales/fr.js'), 'utf8'))(CharlyI18n);
  module.exports = CharlyI18n;
}
