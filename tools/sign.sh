#!/usr/bin/env bash
# #69 : signer une release sur sa machine en tapant seulement le mot de passe.
#   bash tools/sign.sh Meteo-Charly-4.3.0-non-signe.apk   → Meteo-Charly-4.3.0.apk + .sha256 (clé de l'app, apksigner)
#   bash tools/sign.sh Meteo-Charly-4.3.0-non-signe.aab   → Meteo-Charly-4.3.0.aab + .sha256 (clé d'envoi Play, jarsigner)
#   -f : remplacer un fichier signé qui existe déjà.
# Réglages (facultatifs), par variables d'environnement :
#   METEO_APP_KEYSTORE   clé de l'app     (défaut ~/Cles/Meteo-Charly-signature-1.2.jks, alias METEO_APP_ALIAS=meteo)
#   METEO_UPLOAD_KEYSTORE clé d'envoi     (défaut ~/Cles/meteo-charly-envoi.jks, alias METEO_UPLOAD_ALIAS=envoi)
#   APKSIGNER            chemin d'apksigner (défaut : ~/Android/android-16, ANDROID_HOME, puis le PATH)
#   METEO_APP_SHA256 / METEO_UPLOAD_SHA256 : empreintes attendues (les vraies par défaut ; la CI les change).
# Le mot de passe est lu sans écho et passé aux outils par une variable d'environnement : jamais en argument,
# donc jamais dans l'historique ni dans la liste des processus.
set -euo pipefail

APP_SHA256="${METEO_APP_SHA256:-31e45305e0768f91bab38dc491d6ce59f28d347725c64d38304daa3aa00803d5}"
UPLOAD_SHA256="${METEO_UPLOAD_SHA256:-ecbb925c9d4f1ecab2d3b7c5dd30215897148383d46a9e9be835e1eda851e741}"

die() {
  echo "✗ $*" >&2
  exit 1
}
ok() { echo "✓ $*"; }

force=0
if [[ "${1:-}" == -f ]]; then
  force=1
  shift
fi
[[ $# -eq 1 ]] || die "Usage : bash tools/sign.sh [-f] Meteo-Charly-X.Y.Z-non-signe.apk|.aab"
in="$1"
[[ -f "$in" ]] || die "Fichier introuvable : $in"
dir="$(cd "$(dirname "$in")" && pwd)"
name="$(basename "$in")"
case "$name" in
  *-non-signe.apk) kind=apk ;;
  *-non-signe.aab) kind=aab ;;
  *) die "Le nom doit finir par -non-signe.apk ou -non-signe.aab (fichiers fournis par Claude ou par build.sh)." ;;
esac
out="$dir/${name/-non-signe/}"
if [[ -e "$out" && $force -ne 1 ]]; then die "$(basename "$out") existe déjà (ajouter -f pour le remplacer)."; fi

# Somme du fichier non signé, si la liste l'accompagne.
if [[ -f "$dir/SHA256SUMS-non-signes.txt" ]]; then
  line="$(grep -F "  $name" "$dir/SHA256SUMS-non-signes.txt" || true)"
  if [[ -n "$line" ]]; then
    (cd "$dir" && echo "$line" | sha256sum -c --quiet -) || die "$name ne correspond pas à SHA256SUMS-non-signes.txt : ne pas signer."
    ok "Somme de $name conforme"
  fi
fi

# Empreinte SHA-256 (64 caractères hexadécimaux, minuscules) d'une sortie d'outil.
fingerprint() { grep -Eio 'SHA-?256[^:]*: *([0-9a-f]{2}:?){32}' | head -1 | sed -E 's/^[^:]*: *//; s/://g' | tr 'A-F' 'a-f'; }

ask_password() {
  local what="$1"
  [[ -n "${METEO_SIGN_PASSWORD:-}" ]] && return # CI : clé jetable
  read -rsp "Mot de passe de la $what : " METEO_SIGN_PASSWORD
  echo
  [[ -n "$METEO_SIGN_PASSWORD" ]] || die "Mot de passe vide."
}
export METEO_SIGN_PASSWORD
errlog="$(mktemp)"
trap 'unset METEO_SIGN_PASSWORD; rm -f "$errlog"' EXIT
# Échec d'un outil Java : une ligne claire plutôt que sa pile d'appels.
refused() {
  if grep -qi "password was incorrect\|password.*incorrect" "$errlog"; then die "Mot de passe incorrect."; fi
  grep -v '^\s*at \|^Picked up\|^\s*\.\.\. ' "$errlog" | head -3 >&2
  die "Signature refusée."
}

if [[ $kind == apk ]]; then
  key="${METEO_APP_KEYSTORE:-$HOME/Cles/Meteo-Charly-signature-1.2.jks}"
  alias="${METEO_APP_ALIAS:-meteo}"
  [[ -f "$key" ]] || die "Clé de l'app introuvable : $key (régler METEO_APP_KEYSTORE)"
  signer="${APKSIGNER:-}"
  if [[ -z "$signer" ]]; then
    for c in "$HOME/Android/android-16/apksigner" "${ANDROID_HOME:-/nonexistent}/build-tools/36.0.0/apksigner"; do
      [[ -x "$c" ]] && signer="$c" && break
    done
  fi
  [[ -n "$signer" ]] || signer="$(command -v apksigner || true)"
  [[ -n "$signer" && -x "$signer" ]] || die "apksigner introuvable : voir docs/PUBLICATION.md (outils de compilation Android) ou régler APKSIGNER."
  zipalign="$(dirname "$signer")/zipalign"
  if [[ -x "$zipalign" ]]; then
    "$zipalign" -c 4 "$in" || die "$name n'est pas aligné : il faut l'APK produit par METEO_UNSIGNED=1 bash build.sh."
  fi
  ask_password "clé de l'app ($(basename "$key"))"
  rm -f "$out"
  "$signer" sign --ks "$key" --ks-key-alias "$alias" --ks-pass env:METEO_SIGN_PASSWORD --out "$out" "$in" \
    2> "$errlog" || refused
  rm -f "$out.idsig"
  got="$("$signer" verify --print-certs "$out" | fingerprint)"
  expected="$APP_SHA256"
else
  key="${METEO_UPLOAD_KEYSTORE:-$HOME/Cles/meteo-charly-envoi.jks}"
  alias="${METEO_UPLOAD_ALIAS:-envoi}"
  [[ -f "$key" ]] || die "Clé d'envoi introuvable : $key (régler METEO_UPLOAD_KEYSTORE)"
  command -v jarsigner > /dev/null || die "jarsigner introuvable : sudo dnf install java-latest-openjdk-devel"
  ask_password "clé d'envoi ($(basename "$key"))"
  rm -f "$out"
  jarsigner -J-Duser.language=en -keystore "$key" -storepass:env METEO_SIGN_PASSWORD \
    -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "$out" "$in" "$alias" > "$errlog" 2>&1 || refused
  jarsigner -J-Duser.language=en -verify "$out" | grep -q "jar verified" || die "Vérification du bundle signé en échec."
  got="$(keytool -J-Duser.language=en -printcert -jarfile "$out" | fingerprint)"
  expected="$UPLOAD_SHA256"
fi

if [[ "$got" != "$expected" ]]; then
  rm -f "$out"
  die "Mauvaise clé : empreinte $got au lieu de $expected. Fichier signé supprimé."
fi
ok "Signé avec la bonne clé (SHA-256 ${got:0:8}…${got: -6})"
(cd "$dir" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
ok "$(basename "$out")"
ok "$(basename "$out").sha256"
if [[ $kind == apk ]]; then
  echo "À joindre au brouillon de release GitHub : ces deux fichiers, et pas le -non-signe."
else
  echo "À envoyer dans la Play Console : $(basename "$out")."
fi
