'use strict';
const WeatherLayers = (() => {
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const compass = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  const cardinal = d => (finite(d) ? compass[Math.round((((d % 360) + 360) % 360) / 45) % 8] : null);
  const arrow = d => (finite(d) ? (((d + 180) % 360) + 360) % 360 : null);
  const energy = (radiation, wp, efficiency) =>
    finite(radiation) &&
    radiation >= 0 &&
    finite(wp) &&
    wp > 0 &&
    finite(efficiency) &&
    efficiency > 0 &&
    efficiency <= 100
      ? ((((radiation / 3.6) * wp) / 1000) * efficiency) / 100
      : null;
  const shade = (v, thresholds, colors) => colors[thresholds.filter(t => v >= t).length];
  const modes = [
    { id: 'weather', icon: '🌤️', name: 'Météo', desc: 'Pictogrammes et températures · heure choisie' },
    { id: 'temperature', icon: '🌡️', name: 'Températures', desc: 'Température en °C · heure choisie' },
    { id: 'rain', icon: '💧', name: 'Pluie', desc: 'Probabilité de pluie en % · heure choisie' },
    { id: 'wind', icon: '↑', name: 'Vent et direction', desc: 'Vitesse en km/h · flèche vers où souffle le vent' },
    { id: 'gust', icon: '💨', name: 'Rafales', desc: 'Rafale prévue en km/h · heure choisie' },
    { id: 'cloud', icon: '☁️', name: 'Nuages', desc: 'Couverture nuageuse en % · heure choisie' },
    { id: 'sun', icon: '☀️', name: 'Ensoleillement', desc: 'Heures de soleil · journée entière' },
    { id: 'discovery', icon: '🧭', name: 'Découverte', desc: 'Activités, patrimoine et loisirs autour de la carte' },
    { id: 'waterpoints', icon: '🚰', name: 'Points d’eau', desc: 'Fontaines, robinets et remplissage du réservoir' },
    { id: 'aires', icon: '🚐', name: 'Aires & vidange', desc: 'Aires de camping-car, parkings autorisés et vidange' },
    { id: 'solar', icon: '⚡', name: 'Production solaire', desc: 'Énergie estimée en kWh · journée entière' }
  ];
  function marker(mode, w, d, settings) {
    const missing = { icon: '–', value: '—', color: '#e8eeed', description: 'Donnée indisponible' };
    const result = (icon, value, color, description, angle) => ({ icon, value, color, description, angle });
    const windColors = ['#c9e9e0', '#f8e2a0', '#f6b687', '#f3a19a'];
    switch (mode) {
      case 'temperature':
        return finite(w.t) ? result('🌡️', Math.round(w.t) + '°', '#e2f0ed', Math.round(w.t) + ' degrés') : missing;
      case 'rain':
        return finite(w.rainP)
          ? result(
              '💧',
              Math.round(w.rainP) + '%',
              shade(w.rainP, [20, 50, 80], ['#e3f2ed', '#c3e2fa', '#9ac8ef', '#92a8e0']),
              Math.round(w.rainP) + ' % de probabilité de pluie'
            )
          : missing;
      case 'wind':
        return finite(w.wind) && finite(w.direction)
          ? result(
              '↑',
              Math.round(w.wind) + '',
              shade(w.wind, [20, 40, 60], windColors),
              'Vent ' + Math.round(w.wind) + ' km/h de ' + cardinal(w.direction),
              arrow(w.direction)
            )
          : missing;
      case 'gust':
        return finite(w.gust)
          ? result(
              '💨',
              Math.round(w.gust) + '',
              shade(w.gust, [30, 50, 70], windColors),
              'Rafales ' + Math.round(w.gust) + ' km/h'
            )
          : missing;
      case 'cloud':
        return finite(w.cloud)
          ? result(
              '☁️',
              Math.round(w.cloud) + '%',
              shade(w.cloud, [25, 50, 75], ['#f9e6a1', '#e0e8e9', '#cbd5df', '#aabacb']),
              Math.round(w.cloud) + ' % de nuages'
            )
          : missing;
      case 'sun':
        return finite(d?.sunshine)
          ? result(
              '☀️',
              (d.sunshine / 3600).toFixed(1) + 'h',
              shade(d.sunshine / 3600, [2, 5, 8], ['#e9edec', '#faedbc', '#ffdf80', '#ffc65c']),
              (d.sunshine / 3600).toFixed(1) + ' heures de soleil'
            )
          : missing;
      case 'solar': {
        const v = energy(d?.radiation, settings.wp, settings.efficiency);
        return v !== null
          ? result(
              '⚡',
              v.toFixed(2),
              shade(d.radiation / 3.6, [1, 3, 5], ['#e9edec', '#faedbc', '#ffdf80', '#ffc65c']),
              v.toFixed(2) + ' kWh estimés'
            )
          : missing;
      }
      default:
        return null;
    }
  }
  return { finite, cardinal, arrow, energy, modes, marker };
})();
