'use strict';
const WeatherLayers = (() => {
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  // #81 : points cardinaux de la langue de l'app (N, NE, E, SE, S, SO, O, NO en français).
  const cardinal = d => (finite(d) ? tr('compass.' + (Math.round((((d % 360) + 360) % 360) / 45) % 8)) : null);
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
    // #81 : nom et description dans la langue de l'app (locales : layer.<id>, layer.<id>.desc).
    {
      id: 'weather',
      icon: '🌤️',
      get name() {
        return tr('nav.weather');
      },
      get desc() {
        return tr('layer.weather.desc');
      }
    },
    {
      id: 'temperature',
      icon: '🌡️',
      get name() {
        return tr('layer.temperature');
      },
      get desc() {
        return tr('layer.temperature.desc');
      }
    },
    {
      id: 'rain',
      icon: '💧',
      get name() {
        return tr('wx.rain');
      },
      get desc() {
        return tr('layer.rain.desc');
      }
    },
    {
      id: 'wind',
      icon: '↑',
      get name() {
        return tr('layer.wind');
      },
      get desc() {
        return tr('layer.wind.desc');
      }
    },
    {
      id: 'gust',
      icon: '💨',
      get name() {
        return tr('alert.gusts');
      },
      get desc() {
        return tr('layer.gust.desc');
      }
    },
    {
      id: 'cloud',
      icon: '☁️',
      get name() {
        return tr('app.clouds');
      },
      get desc() {
        return tr('layer.cloud.desc');
      }
    },
    {
      id: 'sun',
      icon: '☀️',
      get name() {
        return tr('layer.sun');
      },
      get desc() {
        return tr('layer.sun.desc');
      }
    },
    {
      id: 'discovery',
      icon: '🧭',
      get name() {
        return tr('layer.discovery');
      },
      get desc() {
        return tr('layer.discovery.desc');
      }
    },
    {
      id: 'waterpoints',
      icon: '🚰',
      get name() {
        return tr('layer.waterpoints');
      },
      get desc() {
        return tr('layer.waterpoints.desc');
      }
    },
    {
      id: 'aires',
      icon: '🚐',
      get name() {
        return tr('layer.aires');
      },
      get desc() {
        return tr('layer.aires.desc');
      }
    },
    {
      id: 'solar',
      icon: '⚡',
      get name() {
        return tr('layer.solar');
      },
      get desc() {
        return tr('layer.solar.desc');
      }
    }
  ];
  function marker(mode, w, d, settings) {
    const missing = { icon: '–', value: '—', color: '#e8eeed', description: tr('layer.missing') };
    const result = (icon, value, color, description, angle) => ({ icon, value, color, description, angle });
    const windColors = ['#c9e9e0', '#f8e2a0', '#f6b687', '#f3a19a'];
    switch (mode) {
      case 'temperature':
        return finite(w.t)
          ? result('🌡️', Math.round(w.t) + '°', '#e2f0ed', tr('app.degrees', { n: Math.round(w.t) }))
          : missing;
      case 'rain':
        return finite(w.rainP)
          ? result(
              '💧',
              Math.round(w.rainP) + '%',
              shade(w.rainP, [20, 50, 80], ['#e3f2ed', '#c3e2fa', '#9ac8ef', '#92a8e0']),
              tr('layer.rainP', { n: Math.round(w.rainP) })
            )
          : missing;
      case 'wind':
        return finite(w.wind) && finite(w.direction)
          ? result(
              '↑',
              Math.round(w.wind) + '',
              shade(w.wind, [20, 40, 60], windColors),
              tr('layer.windDesc', { n: Math.round(w.wind), dir: cardinal(w.direction) }),
              arrow(w.direction)
            )
          : missing;
      case 'gust':
        return finite(w.gust)
          ? result(
              '💨',
              Math.round(w.gust) + '',
              shade(w.gust, [30, 50, 70], windColors),
              tr('layer.gustDesc', { n: Math.round(w.gust) })
            )
          : missing;
      case 'cloud':
        return finite(w.cloud)
          ? result(
              '☁️',
              Math.round(w.cloud) + '%',
              shade(w.cloud, [25, 50, 75], ['#f9e6a1', '#e0e8e9', '#cbd5df', '#aabacb']),
              tr('layer.cloudDesc', { n: Math.round(w.cloud) })
            )
          : missing;
      case 'sun':
        return finite(d?.sunshine)
          ? result(
              '☀️',
              (d.sunshine / 3600).toFixed(1) + 'h',
              shade(d.sunshine / 3600, [2, 5, 8], ['#e9edec', '#faedbc', '#ffdf80', '#ffc65c']),
              tr('layer.sunDesc', { n: (d.sunshine / 3600).toFixed(1) })
            )
          : missing;
      case 'solar': {
        const v = energy(d?.radiation, settings.wp, settings.efficiency);
        return v !== null
          ? result(
              '⚡',
              v.toFixed(2),
              shade(d.radiation / 3.6, [1, 3, 5], ['#e9edec', '#faedbc', '#ffdf80', '#ffc65c']),
              tr('layer.solarDesc', { n: v.toFixed(2) })
            )
          : missing;
      }
      default:
        return null;
    }
  }
  return { finite, cardinal, arrow, energy, modes, marker };
})();
