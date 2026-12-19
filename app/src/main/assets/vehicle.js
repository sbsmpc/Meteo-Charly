'use strict';
/* 3.9 (#13) : « Mon véhicule » dans Plus — hauteur et poids, vides = aucune limitation.
   Gardés sur le téléphone seulement. Les écrans qui proposent des lieux lisent Vehicle.get(). */
const Vehicle = (() => {
  const KEY = 'charly-vehicle',
    listeners = [];
  let value = CharlyLimits.vehicle(store.get(KEY, {}) || {});
  const text = v => (v == null ? '' : String(v).replace('.', ','));
  function note() {
    const parts = [];
    if (value.height != null) parts.push(CharlyLimits.meters(value.height));
    if (value.weight != null) parts.push(CharlyLimits.tons(value.weight));
    $('vehicleNote').textContent = parts.length
      ? 'Charly écarte les lieux trop bas ou interdits au-delà de ' + parts.join(' · ') + '.'
      : 'Aucune limitation : tous les lieux sont proposés.';
  }
  // 4.4 : enregistré à chaque frappe valide, pas seulement à la sortie du champ. Sur téléphone, « change »
  // n'arrive pas toujours (menu fermé clavier ouvert, app quittée ou mise à jour juste après la saisie).
  // silent : pendant la frappe, on ne gronde pas une saisie en cours (« 2, » avant « 2,9 »).
  function save(silent) {
    const raw = { height: $('vehicleHeight').value.trim(), weight: $('vehicleWeight').value.trim() },
      next = CharlyLimits.vehicle(raw);
    const bad = [];
    if (raw.height && next.height == null) bad.push('hauteur entre 1 et 6 m');
    if (raw.weight && next.weight == null) bad.push('poids entre 0,5 et 60 t');
    if (bad.length) {
      if (silent === true) return;
      $('vehicleNote').textContent = 'À corriger : ' + bad.join(', ') + '.';
      return;
    }
    if (next.height === value.height && next.weight === value.weight) return note();
    value = next;
    store.set(KEY, value);
    note();
    for (const f of listeners) f(value);
  }
  $('vehicleHeight').value = text(value.height);
  $('vehicleWeight').value = text(value.weight);
  for (const id of ['vehicleHeight', 'vehicleWeight']) {
    $(id).onchange = () => save();
    $(id).oninput = () => save(true);
  }
  $('menuDialog').addEventListener('close', () => save(true));
  addEventListener('pagehide', () => save(true));
  note();
  return {
    get: () => value,
    onChange: f => listeners.push(f),
    // Ce qui coince pour ce lieu avec ce véhicule ([] si tout passe ou si l'on ne sait pas).
    problems: p => CharlyLimits.problems(p, value),
    // #16 : ce qui mérite un coup d'œil (limite voisine), jamais bloquant.
    warnings: p => CharlyLimits.warnings(p, value)
  };
})();
