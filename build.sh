#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
: "${SDK:?Définir ANDROID_HOME vers le SDK Android (plateforme 36 et build-tools 36.0.0)}"
TOOLS="$SDK/build-tools/36.0.0"
JAR="$SDK/platforms/android-36/android.jar"
# Clean only generated files; never remove the signing key.
rm -rf build/classes build/dex
mkdir -p build/classes build/dex
# #203 : la variante d'essai a sa propre icône (fond vert, bandeau « TEST ») : ses dessins remplacent ceux de l'app
# dans une copie des ressources. design/icones/build-test.py les régénère depuis l'icône officielle.
RES=app/src/main/res
if [[ "${METEO_VARIANT:-}" == test ]]; then
  RES=build/res-test
  rm -rf "$RES" && cp -R app/src/main/res "$RES"
  cp app/src/variant-test/res/drawable/ic_launcher_*.xml "$RES/drawable/"
  grep -q 'build-test.py' "$RES/drawable/ic_launcher_foreground.xml" || { echo "Icône de Charly test introuvable." >&2; exit 1; }
fi
"$TOOLS/aapt2" compile --dir "$RES" -o build/res.zip
# METEO_VARIANT=test : APK d'essai installable À CÔTÉ de l'app officielle (autre identifiant, nom « Charly test »,
# données séparées). Sans cela, Android le prend pour une mise à jour de l'app installée et le refuse.
MANIFEST=app/src/main/AndroidManifest.xml
RENAME=()
if [[ "${METEO_VARIANT:-}" == test ]]; then
  MANIFEST=build/AndroidManifest-test.xml
  # L'autorité du fournisseur de l'appareil photo (#34) doit suivre l'identifiant, sinon les deux apps se gênent.
  sed -e 's/android:label="Météo Charly"/android:label="Charly test"/' \
    -e 's/android:authorities="fr.meteoch.charly.camera"/android:authorities="fr.meteoch.charly.test.camera"/' \
    app/src/main/AndroidManifest.xml > "$MANIFEST"
  grep -q 'android:label="Charly test"' "$MANIFEST" || { echo "Nom de l'app introuvable dans le manifeste." >&2; exit 1; }
  RENAME=(--rename-manifest-package fr.meteoch.charly.test)
  echo "Variante d'essai : fr.meteoch.charly.test (« Charly test »)."
fi
"$TOOLS/aapt2" link -I "$JAR" --manifest "$MANIFEST" ${RENAME[@]+"${RENAME[@]}"} -A app/src/main/assets -o build/unsigned.apk build/res.zip
javac -source 8 -target 8 -classpath "$JAR" -d build/classes $(find app/src/main/java -name '*.java')
"$TOOLS/d8" --lib "$JAR" --min-api 26 --output build/dex $(find build/classes -name '*.class')
# Compilation reproductible (F-Droid, IzzyOnDroid) : date, droits et attributs fixes pour classes.dex.
chmod 644 build/dex/classes.dex
TZ=UTC touch -d '1980-01-01 00:00:00' build/dex/classes.dex
(cd build/dex && TZ=UTC zip -q -X ../unsigned.apk classes.dex)
"$TOOLS/zipalign" -f 4 build/unsigned.apk build/aligned.apk
# METEO_BUNDLE=1 : Android App Bundle (.aab) pour Google Play (#41), à la place de l'APK. Il faut bundletool
# (METEO_BUNDLETOOL=chemin du « bundletool-all-X.Y.Z.jar »). Signé par jarsigner si METEO_KEYSTORE est donné
# (clé d'envoi Play), sinon non signé (CI : on vérifie seulement qu'il se construit).
if [[ "${METEO_BUNDLE:-}" == 1 ]]; then
  [[ "${METEO_VARIANT:-}" != test ]] || { echo "Pas de bundle pour la variante d'essai." >&2; exit 1; }
  BT="${METEO_BUNDLETOOL:?Définir METEO_BUNDLETOOL vers bundletool-all-X.Y.Z.jar}"
  [[ -f "$BT" ]] || { echo "bundletool introuvable : $BT" >&2; exit 1; }
  rm -rf build/base build/base.zip build/meteo-charly.aab build/meteo-charly-non-signe.aab
  # Mêmes ressources et assets que l'APK, mais au format protobuf qu'attend un bundle.
  "$TOOLS/aapt2" link --proto-format -I "$JAR" --manifest "$MANIFEST" -A app/src/main/assets -o build/proto.apk build/res.zip
  mkdir -p build/base/manifest build/base/dex
  (cd build/base && unzip -q ../proto.apk)
  mv build/base/AndroidManifest.xml build/base/manifest/
  cp build/dex/classes.dex build/base/dex/
  # Module reproductible : dates et droits fixes, ordre de tri stable.
  find build/base -type f -exec chmod 644 {} + -exec env TZ=UTC touch -d '1980-01-01 00:00:00' {} +
  (cd build/base && find . -type f | LC_ALL=C sort | sed 's#^\./##' | TZ=UTC zip -q -X -@ ../base.zip)
  java -jar "$BT" build-bundle --modules=build/base.zip --output=build/meteo-charly-non-signe.aab
  if [[ -z "${METEO_KEYSTORE:-}" ]]; then
    echo "Bundle non signé : build/meteo-charly-non-signe.aab"
    exit 0
  fi
  [[ -f "$METEO_KEYSTORE" ]] || { echo "Clé de signature introuvable." >&2; exit 1; }
  : "${METEO_KEYSTORE_PASSWORD:?Définir le mot de passe de la clé privée}"
  export METEO_KEYSTORE_PASSWORD
  export METEO_KEY_PASSWORD="${METEO_KEY_PASSWORD:-$METEO_KEYSTORE_PASSWORD}"
  cp build/meteo-charly-non-signe.aab build/meteo-charly.aab
  jarsigner -keystore "$METEO_KEYSTORE" -storepass:env METEO_KEYSTORE_PASSWORD -keypass:env METEO_KEY_PASSWORD \
    -sigalg SHA256withRSA -digestalg SHA-256 build/meteo-charly.aab "${METEO_KEY_ALIAS:-meteo}" > /dev/null
  jarsigner -verify -strict build/meteo-charly.aab > /dev/null && echo "Bundle signé : build/meteo-charly.aab"
  exit 0
fi
# METEO_UNSIGNED=1 : APK aligné mais NON signé, à signer ailleurs avec la clé officielle (qui reste hors de GitHub).
if [[ "${METEO_UNSIGNED:-}" == 1 ]]; then
  cp build/aligned.apk build/meteo-charly-non-signe.apk
  echo "APK non signé : build/meteo-charly-non-signe.apk (à signer avec apksigner et la clé officielle)."
  exit 0
fi
if [[ -n "${METEO_KEYSTORE:-}" ]]; then
  KEY="$METEO_KEYSTORE"
  [[ -f "$KEY" ]] || { echo "Clé de signature introuvable." >&2; exit 1; }
  : "${METEO_KEYSTORE_PASSWORD:?Définir le mot de passe de la clé privée}"
  export METEO_KEYSTORE_PASSWORD
  export METEO_KEY_PASSWORD="${METEO_KEY_PASSWORD:-$METEO_KEYSTORE_PASSWORD}"
  ALIAS="${METEO_KEY_ALIAS:-meteo}"
else
  KEY="$HOME/.android/meteo-charly-debug.jks"
  mkdir -p "$(dirname "$KEY")"
  if [[ ! -f "$KEY" ]]; then
    keytool -genkeypair -keystore "$KEY" -storepass android -keypass android -alias meteo -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Meteo Charly Debug"
  fi
  export METEO_KEYSTORE_PASSWORD=android METEO_KEY_PASSWORD=android
  ALIAS=meteo
  echo "Compilation de test : signature locale de développement."
fi
"$TOOLS/apksigner" sign --ks "$KEY" --ks-key-alias "$ALIAS" --ks-pass env:METEO_KEYSTORE_PASSWORD --key-pass env:METEO_KEY_PASSWORD --out build/meteo-charly.apk build/aligned.apk
"$TOOLS/apksigner" verify --verbose build/meteo-charly.apk
