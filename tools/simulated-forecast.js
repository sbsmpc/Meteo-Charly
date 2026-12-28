'use strict';
// Prévisions Open-Meteo simulées pour les captures (Store et aide), quand le serveur refuse (429).
// Partagé par store-screenshots.js et help-screenshots.js (--meteo-simulee).
// Prévisions vraisemblables (beau temps d'hiver méditerranéen, un peu différent d'un lieu à l'autre).
function simulatedForecast(u) {
  const lats = u.searchParams.get('latitude').split(',').map(Number),
    lons = u.searchParams.get('longitude').split(',').map(Number),
    start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 1);
  const pad = n => String(n).padStart(2, '0'),
    time = Array.from({ length: 24 * 9 }, (_, i) => {
      const d = new Date(start.getTime() + i * 3600e3);
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':00';
    }),
    days = [...new Set(time.map(t => t.slice(0, 10)))];
  const one = (lat, lon) => {
    const seed = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233)) % 1,
      day = h => h >= 8 && h < 17;
    const v = (k, i) => {
      const h = i % 24,
        d = Math.floor(i / 24),
        warm = 9 + 6 * Math.max(0, Math.sin(((h - 8) / 10) * Math.PI)) - (lat - 43.4) * 3 + (d % 3) - seed * 2;
      switch (k) {
        case 'temperature_2m':
          return Math.round(warm * 10) / 10;
        case 'apparent_temperature':
          return Math.round((warm - 2) * 10) / 10;
        case 'weather_code':
          return d === 3 && h > 12 ? 61 : seed > 0.6 && h % 5 === 0 ? 2 : day(h) ? (seed > 0.4 ? 1 : 0) : 0;
        case 'wind_speed_10m':
          return Math.round(10 + seed * 12 + (h % 6));
        case 'wind_gusts_10m':
          return Math.round(22 + seed * 20 + (h % 6) * 2);
        case 'wind_direction_10m':
          return 310 + Math.round(seed * 30);
        case 'precipitation_probability':
          return d === 3 && h > 12 ? 70 : Math.round(seed * 15);
        case 'precipitation':
          return d === 3 && h > 12 ? 0.8 : 0;
        case 'cloud_cover':
          return Math.round(10 + seed * 35 + (d === 3 ? 50 : 0));
        case 'is_day':
          return day(h) ? 1 : 0;
        default:
          return 0;
      }
    };
    const hourly = { time };
    for (const k of (u.searchParams.get('hourly') || '').split(',').filter(Boolean))
      hourly[k] = time.map((_, i) => v(k, i));
    const daily = { time: days };
    for (const k of (u.searchParams.get('daily') || '').split(',').filter(Boolean))
      daily[k] = days.map((x, i) => {
        const hs = time.map((_, j) => j).filter(j => Math.floor(j / 24) === i);
        if (k === 'sunrise') return x + 'T08:05';
        if (k === 'sunset') return x + 'T17:22';
        if (k === 'sunshine_duration') return i === 3 ? 9000 : 27000 - seed * 4000;
        if (k === 'shortwave_radiation_sum') return i === 3 ? 4 : 9 - seed;
        if (k === 'temperature_2m_max') return Math.max(...hs.map(j => v('temperature_2m', j)));
        if (k === 'temperature_2m_min') return Math.min(...hs.map(j => v('temperature_2m', j)));
        if (k === 'precipitation_sum') return i === 3 ? 3.2 : 0;
        if (k === 'precipitation_probability_max') return i === 3 ? 70 : Math.round(seed * 15);
        if (k === 'wind_gusts_10m_max') return Math.max(...hs.map(j => v('wind_gusts_10m', j)));
        if (k === 'weather_code') return i === 3 ? 61 : seed > 0.6 ? 2 : 1;
        return 0;
      });
    return { latitude: lat, longitude: lon, utc_offset_seconds: 3600, timezone: 'Europe/Paris', hourly, daily };
  };
  const all = lats.map((lat, i) => one(lat, lons[i]));
  return all.length === 1 ? all[0] : all;
}
module.exports = { simulatedForecast };
