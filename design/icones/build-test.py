#!/usr/bin/env python3
"""#203 : icône de « Charly test » (METEO_VARIANT=test), tirée de l'icône officielle.

Fond vert au lieu du dégradé violet-orange, bandeau orange « TEST » sous le van (premier plan), pastille « T » sur
l'icône monochrome (Android 13+). Écrit app/src/variant-test/res/drawable/, que build.sh substitue aux fichiers
officiels pour la seule variante d'essai : l'app officielle ne change pas.
    python3 design/icones/build-test.py
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[2]
MAIN = ROOT / 'app/src/main/res/drawable'
OUT = ROOT / 'app/src/variant-test/res/drawable'
HEAD = '<!-- Généré par design/icones/build-test.py (#203) depuis l\'icône officielle : ne pas modifier à la main. -->'

# Lettres en barres (boîte 48 × 70, trait 16) : une icône vectorielle Android ne sait pas écrire de texte.
GLYPHS = {
    'T': [(0, 0, 48, 16), (16, 0, 16, 70)],
    'E': [(0, 0, 16, 70), (0, 0, 46, 16), (0, 27, 38, 16), (0, 54, 46, 16)],
    'S': [(0, 0, 48, 16), (0, 0, 16, 43), (0, 27, 48, 16), (32, 27, 16, 43), (0, 54, 48, 16)],
}


def word(text, cx, top, scale, gap=14):
    width = (len(text) * 48 + (len(text) - 1) * gap) * scale
    x0, parts = cx - width / 2, []
    for i, ch in enumerate(text):
        ox = x0 + i * (48 + gap) * scale
        for x, y, w, h in GLYPHS[ch]:
            X, Y, W, H = ox + x * scale, top + y * scale, w * scale, h * scale
            parts.append(f'M{X:.1f} {Y:.1f} L{X + W:.1f} {Y:.1f} L{X + W:.1f} {Y + H:.1f} L{X:.1f} {Y + H:.1f} Z')
    return ' '.join(parts)


def head(xml):
    return re.sub(r'<!--.*?-->', HEAD, xml, count=1, flags=re.S)


def close(xml, extra):
    i = xml.rindex('</vector>')
    return xml[:i] + extra + xml[i:]


OUT.mkdir(parents=True, exist_ok=True)

# Fond : même composition (soleil compris), dégradé vert au lieu de violet-orange.
bg = head((MAIN / 'ic_launcher_background.xml').read_text())
for old, new in (('#26286B', '#0B3D33'), ('#B9467E', '#17795A'), ('#FF8F5A', '#7FD36B')):
    assert old in bg, old
    bg = bg.replace(old, new)
(OUT / 'ic_launcher_background.xml').write_text(bg)

# Premier plan : le van, puis le bandeau, légèrement incliné, dans la zone sûre (cercle de rayon 313 autour du centre).
BAND = (
    '  <group android:pivotX="512" android:pivotY="712" android:rotation="-8">\n'
    '    <path android:fillColor="#33000000" android:pathData="M150 662 L874 662 L874 778 L150 778 Z"/>\n'
    '    <path android:fillColor="#FF6B2C" android:pathData="M150 652 L874 652 L874 768 L150 768 Z"/>\n'
    f'    <path android:fillColor="#FFFFFF" android:pathData="{word("TEST", 512, 668, 1.2)}"/>\n'
    '  </group>\n'
)
fg = head((MAIN / 'ic_launcher_foreground.xml').read_text())
(OUT / 'ic_launcher_foreground.xml').write_text(close(fg, BAND))

# Monochrome : le van, et une pastille « T » en haut à droite (Android la teinte lui-même). Le « T » est un trou
# dans la pastille (evenOdd) : ses deux barres ne se chevauchent pas, sinon le recouvrement redeviendrait plein.
T = 'M669 334 L741 334 L741 352 L669 352 Z M696 352 L714 352 L714 414 L696 414 Z'
MONO = (
    '  <path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"\n'
    f'      android:pathData="M647 374 A58 58 0 1 0 763 374 A58 58 0 1 0 647 374 Z {T}"/>\n'
)
mono = head((MAIN / 'ic_launcher_monochrome.xml').read_text())
(OUT / 'ic_launcher_monochrome.xml').write_text(close(mono, MONO))
print('✓ Icône Charly test écrite dans', OUT.relative_to(ROOT))
