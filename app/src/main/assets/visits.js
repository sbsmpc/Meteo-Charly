'use strict';
/* #202 : « J'y suis ». Une visite par jour et par spot, notée d'un toucher sur la fiche (un second toucher le même
   jour l'annule), proposée par le GPS à moins de 300 m d'un de tes spots (une fois par spot et par jour, jamais
   notée sans toi), ou ajoutée après coup dans l'éditeur. Les données vivent dans le spot (spot-data.js) ;
   ici, l'affichage : ligne de la fiche, pastille de la liste, bulle GPS. */
const Visits = (() => {
  const NEAR = 0.3, // km
    ASKED = 'charly-visit-asked';
  const today = () => isoDay(0);
  const asDate = s => new Date(s + 'T12:00:00');
  const long = s => fmt({ day: 'numeric', month: 'long', year: 'numeric' }, asDate(s));
  // Court : « 12 août » cette année, « 3 mai 2025 » avant.
  const short = s =>
    fmt(
      s.slice(0, 4) === today().slice(0, 4)
        ? { day: 'numeric', month: 'long' }
        : { day: 'numeric', month: 'short', year: 'numeric' },
      asDate(s)
    );
  const of = d => d?.visits || [];
  const visitedToday = d => of(d).some(v => v.d === today());

  /** Ligne sous le titre de la fiche d'un de tes spots : le bouton et la dernière visite. */
  function row(d) {
    const v = of(d),
      done = visitedToday(d),
      box = h('div', 'visit-row'),
      b = btn(
        'visit-btn' + (done ? ' done' : ''),
        done ? tr('visits.done') : tr('visits.here'),
        () => Charly.toggleVisit?.(d.id),
        tr(done ? 'visits.done.aria' : 'visits.here.aria', { name: d.name })
      );
    b.setAttribute('aria-pressed', String(done));
    const text = h('span', 'visit-last');
    if (done)
      text.append(
        h('b', null, tr('visits.count', { n: v.length })),
        v.length > 1 ? ' · ' + tr('visits.first', { date: long(v.at(-1).d) }) : ' · ' + tr('visits.firstTime')
      );
    else if (v.length)
      text.append(tr('visits.last'), h('br'), h('b', null, long(v[0].d)), ' · ' + tr('visits.count', { n: v.length }));
    else text.append(tr('visits.none'));
    box.append(b, text);
    return box;
  }

  /** Pastille de la liste « Mes spots » ; « jamais visité » seulement quand on trie par visites. */
  function badge(d, never) {
    const v = of(d);
    if (v.length) {
      // #231 : la météo de ce jour-là, quand elle est connue (« vu le 14 janv. 2024 · ☀️ 16° »).
      const w = v[0].wx,
        wx =
          w && Number.isFinite(+w.t) && w.t !== null && w.t !== ''
            ? ' · ' +
              (Number.isFinite(+w.code) && w.code !== null && w.code !== '' ? sky(+w.code, false)[0] + ' ' : '') +
              Math.round(+w.t) +
              '°'
            : '';
      return h('small', 'visit-seen', '📍 ' + tr('visits.seen', { date: short(v[0].d) }) + wx);
    }
    return never ? h('small', 'visit-seen never', tr('visits.never')) : null;
  }

  /* ---------- Proposition GPS ---------- */
  let bubble = null,
    bubbleTimer = null;
  function close() {
    clearTimeout(bubbleTimer);
    bubble?.remove();
    bubble = null;
  }
  /** Position trouvée : si un de tes spots est à moins de 300 m, Charly propose de noter la visite. */
  function suggest(lat, lon, accuracy) {
    if (accuracy != null && accuracy > 2 * NEAR * 1000) return; // position trop floue pour en juger
    const here = { lat, lon };
    let best = null,
      km = NEAR;
    for (const d of SPOTS) {
      if (d.avoid) continue;
      const x = CharlyHeading.distance(here, d);
      if (x <= km) [best, km] = [d, x];
    }
    if (!best || visitedToday(best)) return;
    const t = today(),
      asked = store.get(ASKED, {}) || {};
    if (asked[best.id] === t) return;
    // Seuls les refus du jour comptent : on ne garde pas l'historique.
    store.set(ASKED, { ...Object.fromEntries(Object.entries(asked).filter(([, v]) => v === t)), [best.id]: t });
    show(best, km);
  }
  function show(d, km) {
    close();
    const v = of(d),
      el = h('div', 'visit-bubble'),
      text = h('span', 'visit-bubble-text'),
      acts = h('div', 'visit-bubble-acts');
    el.setAttribute('role', 'status');
    text.append(
      h('strong', null, tr('visits.ask', { name: d.name })),
      h(
        'small',
        null,
        tr('visits.askAt', { m: Math.max(10, Math.round((km * 1000) / 10) * 10) }) +
          (v.length ? ' · ' + tr('visits.askLast', { date: short(v[0].d) }) : '')
      )
    );
    acts.append(
      btn('visit-btn', tr('visits.here'), () => {
        close();
        Charly.toggleVisit?.(d.id);
      }),
      btn('visit-later', tr('visits.later'), close)
    );
    el.append(h('span', 'visit-bubble-ico', '📍'), text, acts);
    document.body.append(el);
    bubble = el;
    bubbleTimer = setTimeout(close, 60000);
  }

  return { today, long, short, row, badge, suggest, visitedToday, close };
})();
