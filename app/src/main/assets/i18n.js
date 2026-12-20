'use strict';
/* #81 : traductions. Le français reste la langue source : il est écrit dans index.html et dans locales/fr.js, et
   sert de secours pour toute clé absente d'une autre langue. Langue affichée : le choix fait dans Plus › Apparence,
   sinon la première langue préférée d'Android (navigator.languages) dont on a le dictionnaire, sinon l'anglais,
   sinon le français. Tant qu'un seul dictionnaire existe, tout reste en français.
   Usage : tr('cle'), tr('cle', { n: 3, nom: 'Col' }) ; un texte à pluriels est un objet { one, other, … } choisi
   par Intl.PluralRules selon `n`. Dans index.html : data-i18n (texte), data-i18n-aria, data-i18n-title,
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
  function current() {
    if (!lang) {
      const prefs = navigator.languages?.length ? navigator.languages : [navigator.language];
      lang = pick(prefs, available(), forced());
    }
    return lang;
  }
  const available = () => SUPPORTED.filter(l => dicts[l]);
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
  function raw(key, l = current()) {
    return dicts[l]?.[key] ?? dicts.fr?.[key];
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
  function apply(root = document) {
    document.documentElement.lang = current();
    for (const el of root.querySelectorAll('[data-i18n]')) {
      const v = raw(el.dataset.i18n);
      if (typeof v === 'string' && el.textContent !== v) el.textContent = v;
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
        o.textContent = NAMES[l];
        return o;
      })
    );
    select.value = forced() || '';
    select.onchange = () => {
      set(select.value);
      location.reload();
    };
  }
  const dump = l => ({ ...dicts[l] });
  return {
    start,
    dump,
    pick,
    add,
    t,
    raw,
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
