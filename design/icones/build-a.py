#!/usr/bin/env python3
"""Icône « La girouette » (piste A) : une seule source, toutes les déclinaisons.

    python3 design/icones/build-a.py      # depuis la racine du projet
    node design/icones/render-a.js        # PNG + planche de contrôle

Géométrie en coordonnées 1024 = calque adaptatif Android de 108 dp
(seul le centre 171..853, soit 72 dp, est visible).
Pas de <rect> ni de <circle> : uniquement des chemins, pour que la même
donnée serve au SVG et aux VectorDrawable Android.
"""
import os

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
RES = os.path.join(ROOT, 'app', 'src', 'main', 'res')
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')
DESIGN = os.path.dirname(os.path.abspath(__file__))

NIGHT, DUSK, DAWN = '#26286B', '#B9467E', '#FF8F5A'
SUN_IN, SUN_MID, SUN_OUT = '#FFE8A6', '#FFC96B', '#FFB25E'
INK = '#141A3C'


def circle(cx, cy, r):
    return f'M{cx - r} {cy} A{r} {r} 0 1 0 {cx + r} {cy} A{r} {r} 0 1 0 {cx - r} {cy} Z'


def rrect(x, y, w, h, r):
    return (f'M{x + r} {y} L{x + w - r} {y} Q{x + w} {y} {x + w} {y + r} L{x + w} {y + h - r} '
            f'Q{x + w} {y + h} {x + w - r} {y + h} L{x + r} {y + h} Q{x} {y + h} {x} {y + h - r} '
            f'L{x} {y + r} Q{x} {y} {x + r} {y} Z')


# --- Silhouette, version 3.5 : traits épaissis pour rester lisible à 24-48 px ---
MAST = rrect(499, 651, 26, 330, 0)                 # mât : 18 → 26
BALL = circle(512, 651, 30)                        # rotule : r24 → r30
SHAFT = rrect(215, 637, 575, 28, 14)               # flèche : 20 → 28 d'épaisseur
HEAD = 'M770 600 L884 651 L770 702 Z'               # pointe plus grande
TAIL = ('M180 651 L236 588 L288 588 L234 651 L288 714 L236 714 Z '
        'M254 651 L302 598 L336 598 L284 651 L336 704 L302 704 Z')  # empennage plus gras
WINDOWS = (rrect(368, 452, 110, 62, 16) + ' ' + rrect(500, 452, 84, 62, 16) + ' '
           'M608 452 L640 452 Q652 452 660 466 L680 500 Q688 514 672 514 L608 514 Z')
# Caisse remontée à 588 : les moyeux (trous) restent entiers au-dessus de la flèche.
VAN = ('M330 588 L330 472 Q330 420 382 420 L598 420 Q640 420 662 452 L702 518 '
       'Q714 538 714 560 L714 588 Z ' + WINDOWS)
WHEELS = circle(404, 606, 40) + ' ' + circle(404, 606, 14) + ' ' + circle(636, 606, 40) + ' ' + circle(636, 606, 14)

# Les vitres et moyeux sont des trous (evenodd) : vraie transparence, donc corrects
# dans l'icône thématique monochrome comme sur le soleil.
SILHOUETTE = [(MAST, False), (BALL, False), (SHAFT, False), (HEAD, False), (TAIL, False),
              (VAN, True), (WHEELS, True)]

# Calque avant : on recentre et on réduit pour tenir dans la zone sûre (cercle de 66 dp).
SCALE, LIFT = 0.72, -30  # #77 : tout le calque avant dans le cercle sûr de 66 dp (rayon ≤ 33 dp, marge comprise)
SVG_GROUP = f'translate(512 {512 + LIFT}) scale({SCALE}) translate(-512 -512)'

SKY = rrect(0, 0, 1024, 1024, 0)
HALO = circle(512, 528, 236)
SUN = circle(512, 528, 196)


# ---------- SVG ----------
SVG_DEFS = f'''<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="{NIGHT}"/><stop offset=".55" stop-color="{DUSK}"/><stop offset="1" stop-color="{DAWN}"/></linearGradient>
<radialGradient id="sun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="{SUN_IN}"/><stop offset=".7" stop-color="{SUN_MID}"/><stop offset="1" stop-color="{SUN_OUT}"/></radialGradient></defs>'''
SVG_BG = (f'<path d="{SKY}" fill="url(#sky)"/><path d="{HALO}" fill="{SUN_OUT}" opacity=".25"/>'
          f'<path d="{SUN}" fill="url(#sun)"/>')


def svg_fg(color):
    paths = ''.join(f'<path d="{d}"{" fill-rule=\"evenodd\"" if eo else ""}/>' for d, eo in SILHOUETTE)
    return f'<g transform="{SVG_GROUP}" fill="{color}">{paths}</g>'


def svg(body, view='0 0 1024 1024', defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}">{defs}{body}</svg>\n'


# ---------- VectorDrawable ----------
VD_HEAD = ('<?xml version="1.0" encoding="utf-8"?>\n'
           '<!-- Généré par design/icones/build-a.py : ne pas modifier à la main. -->\n'
           '<vector xmlns:android="http://schemas.android.com/apk/res/android"{aapt}\n'
           '    android:width="108dp" android:height="108dp"\n'
           '    android:viewportWidth="1024" android:viewportHeight="1024">\n')


def vd_fg(color):
    paths = ''.join(
        f'    <path android:fillColor="{color}"{" android:fillType=\"evenOdd\"" if eo else ""}\n'
        f'        android:pathData="{d}"/>\n' for d, eo in SILHOUETTE)
    return (VD_HEAD.format(aapt='') +
            f'  <group android:pivotX="512" android:pivotY="512" android:scaleX="{SCALE}" '
            f'android:scaleY="{SCALE}" android:translateY="{LIFT}">\n{paths}  </group>\n</vector>\n')


def vd_bg():
    return (VD_HEAD.format(aapt='\n    xmlns:aapt="http://schemas.android.com/aapt"') + f'''  <path android:pathData="{SKY}">
    <aapt:attr name="android:fillColor">
      <gradient android:type="linear" android:startX="512" android:startY="0" android:endX="512" android:endY="1024">
        <item android:offset="0" android:color="{NIGHT}"/>
        <item android:offset="0.55" android:color="{DUSK}"/>
        <item android:offset="1" android:color="{DAWN}"/>
      </gradient>
    </aapt:attr>
  </path>
  <path android:fillColor="{SUN_OUT}" android:fillAlpha="0.25" android:pathData="{HALO}"/>
  <path android:pathData="{SUN}">
    <aapt:attr name="android:fillColor">
      <gradient android:type="radial" android:centerX="512" android:centerY="528" android:gradientRadius="196">
        <item android:offset="0" android:color="{SUN_IN}"/>
        <item android:offset="0.7" android:color="{SUN_MID}"/>
        <item android:offset="1" android:color="{SUN_OUT}"/>
      </gradient>
    </aapt:attr>
  </path>
</vector>
''')


ADAPTIVE = '''<?xml version="1.0" encoding="utf-8"?>
<!-- Généré par design/icones/build-a.py. Android 8+ : icône adaptative ; Android 13+ : icône thématique. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@drawable/ic_launcher_background"/>
  <foreground android:drawable="@drawable/ic_launcher_foreground"/>
  <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
'''

# Notification : 24 dp, blanc sur transparent. Dessin simplifié (pas de soleil, pas de vitres
# multiples) : flèche, pointe, empennage, van avec une vitre, mât.
N_PATHS = [
    ('M4 13.1 L17.5 13.1 L17.5 10.6 L23.2 14 L17.5 17.4 L17.5 14.9 L4 14.9 Z', False),  # flèche + pointe
    ('M0.6 14 L3.4 10.6 L5.6 10.6 L3.2 14 L5.6 17.4 L3.4 17.4 Z', False),              # empennage
    ('M11 14 L13 14 L13 23 L11 23 Z', False),                                          # mât
    ('M6.5 10.2 L6.5 5.6 Q6.5 4 8.1 4 L14.2 4 Q15.3 4 15.9 4.9 L17.2 7 Q17.6 7.6 17.6 8.4 '
     'L17.6 10.2 Z M8 5.4 L11.4 5.4 L11.4 7.6 L8 7.6 Z M12.6 5.4 L14.6 5.4 L15.8 7.6 L12.6 7.6 Z', True),  # van
    ('M7.5 10.6 A1.5 1.5 0 1 0 10.5 10.6 A1.5 1.5 0 1 0 7.5 10.6 Z '
     'M13.5 10.6 A1.5 1.5 0 1 0 16.5 10.6 A1.5 1.5 0 1 0 13.5 10.6 Z', False),           # roues
]


def vd_notify():
    paths = ''.join(
        f'  <path android:fillColor="#FFFFFFFF"{" android:fillType=\"evenOdd\"" if eo else ""}\n'
        f'      android:pathData="{d}"/>\n' for d, eo in N_PATHS)
    return ('<?xml version="1.0" encoding="utf-8"?>\n'
            '<!-- Généré par design/icones/build-a.py : girouette monochrome (blanc sur transparent, exigé par Android). -->\n'
            '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            '    android:width="24dp" android:height="24dp"\n'
            '    android:viewportWidth="24" android:viewportHeight="24">\n' + paths + '</vector>\n')


def svg_notify():
    paths = ''.join(f'<path d="{d}"{" fill-rule=\"evenodd\"" if eo else ""}/>' for d, eo in N_PATHS)
    return svg(f'<g fill="#fff">{paths}</g>', '0 0 24 24')


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    print('  ', os.path.relpath(path, ROOT))


if __name__ == '__main__':
    write(os.path.join(DESIGN, 'A-girouette.svg'), svg(SVG_BG + svg_fg(INK), defs=SVG_DEFS))
    write(os.path.join(DESIGN, 'A-girouette-bg.svg'), svg(SVG_BG, defs=SVG_DEFS))
    write(os.path.join(DESIGN, 'A-girouette-fg.svg'), svg(svg_fg(INK)))
    write(os.path.join(DESIGN, 'A-girouette-mono.svg'), svg(svg_fg('#fff')))
    write(os.path.join(DESIGN, 'A-girouette-notif.svg'), svg_notify())
    # Logo et favicon de l'app : seulement la partie visible de l'icône adaptative.
    write(os.path.join(ASSETS, 'icon.svg'), svg(SVG_BG + svg_fg(INK), '171 171 682 682', SVG_DEFS))
    write(os.path.join(RES, 'drawable', 'ic_launcher_background.xml'), vd_bg())
    write(os.path.join(RES, 'drawable', 'ic_launcher_foreground.xml'), vd_fg(INK))
    write(os.path.join(RES, 'drawable', 'ic_launcher_monochrome.xml'), vd_fg('#FFFFFFFF'))
    write(os.path.join(RES, 'drawable', 'ic_notify.xml'), vd_notify())
    write(os.path.join(RES, 'mipmap-anydpi-v26', 'ic_launcher.xml'), ADAPTIVE)
    write(os.path.join(RES, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), ADAPTIVE)
