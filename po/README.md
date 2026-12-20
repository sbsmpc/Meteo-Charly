# Traduire Météo Charly

Un fichier par langue : `en.po` (anglais), `de.po` (allemand), `es.po` (espagnol), `it.po` (italien), `nl.po` (néerlandais). Le texte source est le **français**.

## Avec Poedit (Fedora : `sudo dnf install poedit`)

1. Ouvre `po/xx.po` dans Poedit.
2. Pour chaque ligne, tape la traduction en bas. Le français est en haut ; le **contexte** (la clé, par exemple `ui.menuClose.aria`) dit où le texte apparaît, et les **notes** donnent les consignes :
   - `{n}`, `{nom}`… sont des variables : à garder telles quelles ;
   - `<b>`, `<a href=…>`, `<br>` sont des balises : à garder, seul le texte se traduit ;
   - « aria-label » : lu par le lecteur d'écran, invisible à l'écran.
3. Pas sûr d'une traduction ? Marque-la **« À revoir »** (_Needs work_) : elle reste dans le fichier mais n'entre pas dans l'app.
4. Enregistre. Le fichier `.mo` que Poedit crée à côté ne sert pas : il peut être supprimé.

Ton de Charly : chaleureux, un brin d'humour, tutoiement (_du_, _tú_, _tu_, _je_). Les textes allemands sont souvent 30 % plus longs : préfère les formules courtes pour les boutons et les onglets.

## Faire entrer les traductions dans l'app

```bash
node tools/i18n-po.js import
```

Les traductions passent dans `app/src/main/assets/locales/xx.js` (une variable oubliée est signalée et ignorée). Une langue s'affiche toute seule sur les téléphones réglés dans cette langue quand **80 %** des textes sont traduits ; avant, on peut déjà la choisir dans **Plus › Apparence › Langue** pour la relire.

Quand des textes français changent ou s'ajoutent :

```bash
node tools/i18n-po.js export
```

met à jour tous les `.po` : traductions gardées, texte français modifié → « à revoir », nouveaux textes à traduire. L'en-tête est réécrit : le nom et l'e-mail que Poedit y ajoute ne sont jamais publiés.
