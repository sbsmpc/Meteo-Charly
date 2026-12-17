'use strict';
/* 3.5 : heure du téléphone ↔ heure locale du lieu.
   Open-Meteo renvoie les créneaux horaires à l'heure locale du lieu (timezone=auto) avec son décalage
   utc_offset_seconds. Le curseur, lui, suit l'heure du téléphone : sans conversion, un spot portugais
   consulté depuis la France affichait la prévision d'une heure plus tard. */
const ForecastTime = (() => {
  const pad = n => String(n).padStart(2, '0');
  const indexes = new WeakMap(); // tableau hourly.time → Map(créneau → indice), au lieu d'un indexOf à chaque lecture
  function indexOf(times, slot) {
    if (!Array.isArray(times)) return -1;
    let m = indexes.get(times);
    if (!m) {
      m = new Map(times.map((t, i) => [t, i]));
      indexes.set(times, m);
    }
    const i = m.get(slot);
    return i == null ? -1 : i;
  }
  // date ISO (AAAA-MM-JJ) + heure, à l'heure du téléphone → créneau « AAAA-MM-JJTHH:00 » à l'heure du lieu.
  // Sans décalage connu (anciennes prévisions enregistrées), on garde le comportement de la 3.4.
  function slot(data, date, hour) {
    const plain = date + 'T' + pad(hour) + ':00',
      off = data && data.offset;
    if (typeof off !== 'number' || !Number.isFinite(off)) return plain;
    const [y, m, d] = date.split('-').map(Number);
    const x = new Date(new Date(y, m - 1, d, hour).getTime() + off * 1000);
    return (
      x.getUTCFullYear() +
      '-' +
      pad(x.getUTCMonth() + 1) +
      '-' +
      pad(x.getUTCDate()) +
      'T' +
      pad(x.getUTCHours()) +
      ':00'
    );
  }
  // Indice horaire pour l'heure du téléphone, ou -1.
  const hourIndex = (data, date, hour) => indexOf(data && data.hourly && data.hourly.time, slot(data, date, hour));
  // Heure locale du lieu (« 13:00 ») si elle diffère de celle du téléphone, sinon null.
  function localLabel(data, date, hour) {
    const s = slot(data, date, hour);
    return s.slice(11, 13) === pad(hour) ? null : s.slice(11, 16);
  }
  return { slot, indexOf, hourIndex, localLabel };
})();
