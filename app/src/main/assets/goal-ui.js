'use strict';
/* #229 : « 🎯 J'y vais ». Sur la fiche d'un lieu (spot, aire, point d'eau, résultat de recherche), un bouton fixe la
   destination ; une pastille sous la barre de recherche la rappelle (« 🎯 Vers Lac du Salagou · 85 km ») tant
   qu'elle est active. Dormir, Bouger, Je dois partir, le départ de nuit et Eau favorisent alors ce qui est en route
   (cap du voyage, heading.js). Arrivé à moins d'1 km, ou 📍 J'y suis sur ce spot : elle s'efface d'elle-même. */
(() => {
  const H = CharlyHeading;
  const pill = h('button', 'goal-pill');
  pill.type = 'button';
  pill.id = 'goalPill';
  pill.hidden = true;
  ($('contextDock') || document.querySelector('header.top'))?.append(pill); // #233 : dans le dock contextuel
  let dlg = null;

  const here = () => {
    const u = typeof userMarker === 'object' && userMarker?.getLngLat?.();
    if (u) return { lat: u.lat, lon: u.lng };
    const t = H.trail();
    return t[t.length - 1] || null;
  };
  const kmTo = g => {
    const o = here();
    return o ? Math.round(H.distance(o, g)) : null;
  };
  const same = (g, p) => !!g && ((p.spotId && g.spotId === p.spotId) || H.distance(g, p) < 0.2);
  function render() {
    const g = H.goal();
    pill.hidden = !g;
    document.body.classList.toggle('has-goal', !!g);
    if (!g) return;
    const km = kmTo(g);
    pill.textContent = tr(km == null ? 'goal.chip' : 'goal.pill', { name: g.name || tr('goal.unnamed'), km });
    pill.setAttribute('aria-label', pill.textContent + ' · ' + tr('goal.pill.aria'));
  }
  function info() {
    const g = H.goal();
    if (!g) return;
    dlg?.remove();
    dlg = h('dialog', 'spot-dialog welcome-dialog goal-info');
    dlg.id = 'goalInfo';
    dlg.setAttribute('aria-labelledby', 'goalInfoTitle');
    const title = h('h2', null, g.name || tr('goal.unnamed'));
    title.id = 'goalInfoTitle';
    const km = kmTo(g),
      actions = h('div', 'welcome-actions');
    actions.append(
      btn('primary', tr('move.seeOnMap'), () => {
        dlg.close();
        const n = g.spotId ? SPOTS.findIndex(x => x.id === g.spotId) : -1;
        if (n >= 0) selectSpot(n);
        else selectPlace({ name: g.name, lat: g.lat, lon: g.lon, kind: 'point' });
      }),
      btn('', tr('goal.clear'), () => {
        H.clearGoal();
        dlg.close();
        status(tr('goal.cleared'), 2500);
      }),
      btn('welcome-later', tr('second.ok'), () => dlg.close())
    );
    dlg.append(
      h('small', 'move-intro-kicker', tr('goal.kicker')),
      title,
      h('p', null, km == null ? tr('goal.lead.noKm') : tr('goal.lead', { km })),
      h('p', 'muted', tr('goal.how')),
      actions
    );
    document.body.append(dlg);
    dlg.showModal();
  }
  pill.onclick = info;
  onBack(77, () => {
    if (!dlg?.open) return false;
    dlg.close();
    return true;
  });
  // Le bouton des fiches : « 🎯 J'y vais », ou « 🎯 Ma destination ✓ » (le retoucher l'efface).
  function button(p, after) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || p.kind === 'me') return null;
    const on = same(H.goal(), p),
      b = btn('goal-btn' + (on ? ' done' : ''), tr(on ? 'goal.btn.on' : 'goal.btn'), () => {
        if (same(H.goal(), p)) {
          H.clearGoal();
          status(tr('goal.cleared'), 2500);
        } else {
          H.setGoal(p);
          status(tr('goal.set', { name: p.name || tr('goal.unnamed') }), 3500);
        }
        after?.();
      });
    b.setAttribute('aria-pressed', String(on));
    return b;
  }
  document.addEventListener('charly-goal', () => {
    render();
    Charly.dock?.render();
  });
  setInterval(render, 60e3); // la distance suit la position
  Charly.goal = { button, render, info };
  render();
})();
