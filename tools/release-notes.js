'use strict';
// Notes d'une release, tirées de la section « ## X.Y.Z » de CHANGELOG.md (utilisé par les workflows de release).
//   node tools/release-notes.js 4.0.2              → notes, puis la ligne de vérification SHA-256
//   node tools/release-notes.js 4.0.2 --unsigned   → avec l'avertissement « APK non signé » en tête
//   node tools/release-notes.js 4.0.2 --attach     → avec un rappel (commentaire invisible) des fichiers à joindre
const fs = require('node:fs'),
  path = require('node:path');

function section(changelog, version) {
  const lines = changelog.split('\n'),
    start = lines.findIndex(l => l.startsWith('## ' + version + ' ') || l === '## ' + version);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim();
}

function notes(changelog, version, { unsigned = false, attach = false } = {}) {
  const apk = 'Meteo-Charly-' + version + '.apk';
  let out = section(changelog, version) || 'Voir CHANGELOG.md.';
  if (unsigned)
    out =
      '> ⚠️ **Brouillon : APK NON SIGNÉ.** Le signer avec la clé officielle, remplacer le fichier et ajouter son SHA-256 avant de publier.\n\n' +
      out;
  if (attach)
    out =
      '<!-- Avant « Publish » : joindre ' +
      apk +
      ' (signé avec la clé officielle) et ' +
      apk +
      '.sha256. -->\n\n' +
      out;
  return out + '\n\n---\nVérifier le téléchargement : `sha256sum -c ' + apk + '.sha256`\n';
}

module.exports = { section, notes };

if (require.main === module) {
  const [version, ...flags] = process.argv.slice(2);
  if (!/^\d+\.\d+(\.\d+)?$/.test(version || '')) {
    console.error('Usage : node tools/release-notes.js X.Y.Z [--unsigned] [--attach]');
    process.exit(2);
  }
  const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  process.stdout.write(
    notes(changelog, version, { unsigned: flags.includes('--unsigned'), attach: flags.includes('--attach') })
  );
}
