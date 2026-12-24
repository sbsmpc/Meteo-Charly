# Google Play : signature et formulaires de la Play Console

Brouillons préparés pour la première publication (#49). Rien ici ne remplace la lecture des écrans de la Play Console au moment de remplir : Google y change régulièrement l'ordre et le libellé des questions. Chaque réponse rappelle **pourquoi**, pour pouvoir trancher si la question a bougé.

## 1. Signature : Play App Signing et clé d'envoi (#42)

Pour une nouvelle app, Google Play impose **Play App Signing** : Google garde la **clé de signature de l'app** et signe lui-même les APK installés depuis le Store. Nous lui envoyons des bundles (`.aab`, voir `PUBLICATION.md`) signés avec une **clé d'envoi** (*upload key*), qui ne sert qu'à prouver que l'envoi vient de nous.

Clé officielle actuelle (celle des APK GitHub) : PKCS12, alias `meteo`, RSA 2048 bits, valide jusqu'en 2054 (Google exige au moins jusqu'au 22 octobre 2033), empreinte SHA-256 du certificat `31:E4:53:05:E0:76:8F:91:BA:B3:8D:C4:91:D6:CE:59:F2:8D:34:77:25:C6:4D:38:30:4D:AA:3A:A0:08:03:D5`.

### Les deux options

| | **A. Google crée la clé de l'app** | **B. On confie la clé actuelle à Google** |
|---|---|---|
| Ce qu'on fait | Rien de spécial : la clé actuelle (ou une nouvelle) sert de clé d'envoi | Export chiffré de la clé actuelle avec l'outil PEPK, puis une **nouvelle** clé d'envoi |
| Empreinte de l'app du Store | Différente de celle des APK GitHub | **La même** que les APK GitHub |
| Passer de l'APK GitHub au Store (ou l'inverse) | Impossible sans désinstaller : Android refuse la mise à jour, **les spots sont perdus** si on n'a pas exporté son GPX avant | Une simple mise à jour, spots conservés |
| IzzyOnDroid / F-Droid (même clé que GitHub) | Incompatibles avec le Store | Compatibles avec le Store |
| Qui détient la clé de l'app | Google seul | Toi **et** Google |
| Clé d'envoi perdue ou volée | Réinitialisable par le support Google | Pareil |
| Clé de l'app perdue (de ton côté) | Sans effet sur le Store, mais plus de mises à jour GitHub signées pareil | Sans effet sur le Store ; Google la garde aussi |

### Recommandation : option B

Des personnes utilisent déjà les APK GitHub de Météo Charly, et la liste de spots vit dans l'app. Avec l'option A, quiconque voudrait passer au Store devrait exporter ses spots, désinstaller, réinstaller et réimporter, et en oubliant l'export, il perdrait tout. L'option B évite ce piège pour un coût faible : de toute façon, avec Play App Signing, c'est Google qui signe ce que le Store installe.

**Décision du propriétaire** : A ou B, à noter dans #42. Ce choix est **définitif** pour l'app du Store : Google ne permet pas ensuite de revenir à une autre clé d'app sans passer par une « mise à niveau de clé », qui ne vaut que pour les nouvelles installations.

### Commandes pour l'option B (sur ta machine, jamais dans le dépôt)

1. Play Console › l'app › Test et publication › Configuration › **Signature de l'app** › « Utiliser une autre clé de signature » › **« Exporter et importer une clé depuis un keystore Java »**. Télécharger `pepk.jar` et la clé publique de chiffrement proposée (`encryption_public_key.pem`).
2. Export chiffré de la clé actuelle :

   ```bash
   java -jar pepk.jar --keystore=/chemin/prive/Meteo-Charly-signature.jks --alias=meteo \
     --output=meteo-charly-cle-app.zip --include-cert --rsa-aes-encryption \
     --encryption-key-path=encryption_public_key.pem
   ```

   PEPK demande les mots de passe du keystore et de la clé. Importer `meteo-charly-cle-app.zip` dans la Console, puis supprimer ce zip.
3. Nouvelle clé d'envoi, distincte de la clé de l'app (si elle fuit, Google la remplace ; la clé de l'app, elle, ne fuit pas) :

   ```bash
   keytool -genkeypair -v -keystore /chemin/prive/meteo-charly-envoi.jks -alias envoi \
     -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Meteo Charly envoi"
   keytool -export -rfc -keystore /chemin/prive/meteo-charly-envoi.jks -alias envoi -file envoi.pem
   ```

   Importer `envoi.pem` dans la Console comme certificat de la clé d'envoi.
4. Signer chaque bundle avec la clé d'envoi :

   ```bash
   export METEO_BUNDLETOOL=/chemin/bundletool-all-1.18.3.jar METEO_KEYSTORE=/chemin/prive/meteo-charly-envoi.jks METEO_KEY_ALIAS=envoi
   read -rsp "Mot de passe : " METEO_KEYSTORE_PASSWORD; echo; export METEO_KEYSTORE_PASSWORD
   METEO_BUNDLE=1 bash build.sh      # → build/meteo-charly.aab
   unset METEO_KEYSTORE_PASSWORD
   ```

5. Vérification après le premier envoi : la page « Signature de l'app » doit afficher, pour la **clé de signature de l'app**, l'empreinte SHA-256 `31:E4:53:05:…:03:D5` ci-dessus.

Pour l'option A, seules les étapes 3 et 4 s'appliquent (ou la clé actuelle comme clé d'envoi), en laissant Google générer la clé de l'app.

Sauvegarder les deux keystores et leurs mots de passe hors du dépôt, à deux endroits.

## 2. Sécurité des données (*Data safety*) (#45)

Rappel de la règle de Google : une donnée est **collectée** dès qu'elle quitte le téléphone, même vers un service tiers appelé directement par l'app, même sans serveur à nous. Elle est **partagée** si elle est transmise à un tiers, sauf exceptions (dont : transfert à un prestataire qui la traite pour le service, ou action de l'utilisateur dont il attend ce transfert).

### Vue d'ensemble

| Question | Réponse | Pourquoi |
|---|---|---|
| L'app collecte-t-elle ou partage-t-elle des données des types requis ? | **Oui** | La position et le texte des recherches partent vers les services météo et de recherche |
| Toutes les données collectées sont-elles chiffrées en transit ? | **Oui** | Toutes les requêtes passent en HTTPS (Open-Meteo, OpenFreeMap, Photon, Postpass, Wikipédia) |
| Proposez-vous un moyen de demander la suppression des données ? | **Non** (pas de compte, rien n'est stocké chez nous) | Il n'existe aucun serveur Météo Charly ; les données locales s'effacent avec l'app ou ses données |

### Types de données

| Type | Collecté | Partagé | Éphémère | Obligatoire | Finalité | Notes |
|---|---|---|---|---|---|---|
| **Position approximative** | Oui | Non | Oui | Facultative | Fonctionnement de l'app | Coordonnées envoyées à Open-Meteo pour la météo du lieu, à Postpass pour l'eau et les aires autour ; carte centrée sur toi au démarrage si autorisé |
| **Position précise** | Oui | Non | Oui | Facultative | Fonctionnement de l'app | Même usage ; l'app demande `ACCESS_FINE_LOCATION` |
| **Activité dans l'app › Historique des recherches** | Oui | Non | Oui | Facultative | Fonctionnement de l'app | Texte tapé dans la recherche, envoyé à Open-Meteo (villes) et Photon (adresses) |
| Photos et vidéos | **Non** | Non | | | | Les photos de spots ne quittent jamais le téléphone |
| Fichiers et documents | **Non** | Non | | | | Import/export GPX par le sélecteur Android, sans envoi |
| Informations personnelles, financières, contacts, messages, santé, identifiants d'appareil | **Non** | Non | | | | Aucun compte, aucun identifiant publicitaire |
| Infos et performances de l'app (plantages, diagnostics) | **Non** | Non | | | | Aucun module de rapports de plantage ni d'analyse |

« Partagé : non » s'appuie sur les exceptions de Google : chaque envoi suit une demande de l'utilisateur (« quelle météo ici ? », « où trouver de l'eau ? »), et ces services ne font que répondre à la requête. « Éphémère : oui » : l'app ne conserve pas ces données au-delà de la réponse (seuls le cache météo et le trajet récent restent **sur le téléphone**). Si tu préfères la prudence, cocher « Partagé : oui » pour la position n'a aucune conséquence sur la publication ; c'est seulement moins flatteur sur la fiche.

Les alertes météo sont en pause (#165). Seule l'option **Bouge demain** (#189), désactivée par défaut, fait une requête météo en arrière-plan : une fois par soir, à la demande de l'utilisateur qui l'a activée, pour sa dernière position connue (jamais relue en arrière-plan) et ses spots. Elle relève de la même déclaration que la position : à la demande de l'utilisateur, éphémère.

## 3. Classification du contenu (questionnaire IARC) (#45)

- Catégorie : **Utilitaire, productivité, communication ou autre** (pas un jeu).
- Violence, peur, sexualité, langage grossier, substances, jeux d'argent : **Non** partout.
- Les utilisateurs peuvent-ils interagir ou échanger du contenu entre eux dans l'app ? **Non** (le partage d'un spot passe par une autre app choisie par l'utilisateur, WhatsApp, SMS…, sans échange dans Météo Charly).
- L'app partage-t-elle la position actuelle de l'utilisateur avec d'autres utilisateurs ? **Non**.
- Achats numériques : **Non**.
- Résultat attendu : **Tout public** (PEGI 3, ESRB Everyone).

## 4. Public cible et contenu (#45)

- Tranches d'âge visées : **18 ans et plus**. L'app ne vise pas les enfants (voyage en van, conduite) : pas de programme « Famille ».
- L'app pourrait-elle attirer involontairement des enfants ? **Non**.

## 5. Autres déclarations (#45)

| Déclaration | Réponse |
|---|---|
| Annonces (publicité) | **Non**, l'app ne contient pas de publicité |
| Identifiant publicitaire | **Non**, l'app ne l'utilise pas (cible Android 16, pas de permission `AD_ID`) |
| Accès à l'app | **Toutes les fonctionnalités sont disponibles sans restriction** : aucun compte, aucun identifiant à fournir |
| App d'actualités | **Non** |
| App gouvernementale | **Non** |
| Fonctionnalités financières | **Aucune** |
| Santé | **Aucune** |
| Localisation en arrière-plan | **Non** : seules `ACCESS_FINE_LOCATION` et `ACCESS_COARSE_LOCATION` sont demandées, au premier plan ; pas de déclaration particulière |
| Autres permissions sensibles | `POST_NOTIFICATIONS` et `RECEIVE_BOOT_COMPLETED` restent déclarées dans le manifeste pour la reprise des alertes (#165), mais ne sont ni demandées ni utilisées : aucune ne demande de formulaire |
| Politique de confidentialité | https://sbsmpc.github.io/Meteo-Charly/privacy.html (en ligne depuis la 4.2.0, #43) |
| Catégorie de l'app | **Météo** (ou *Voyages et infos locales*), voir #44 |
| Coordonnées | Une adresse e-mail de contact est **obligatoire** et publique sur la fiche : à choisir par le propriétaire (une adresse dédiée est conseillée) |

## 6. Fiche du Store (#44)

Les textes et les images viennent de `fastlane/metadata/android/` : les copier dans Play Console › Présence sur le Store › Fiche principale (français par défaut, puis « Gérer les traductions » › anglais).

| Champ | Source | Limite | Actuel |
|---|---|---|---|
| Nom de l'app | `title.txt` | 30 caractères | « Météo Charly », 12 |
| Description courte | `short_description.txt` | 80 | fr 72, en 79 |
| Description complète | `full_description.txt` (HTML simple accepté) | 4000 | fr ≈ 2 350, en ≈ 1 500 |
| Icône | `images/icon.png` | 512 × 512, PNG 32 bits sRGB, carré plein (#77, généré par `design/icones/render-a.js`) | ✓ |
| Image de présentation | `images/featureGraphic.png` | 1024 × 500 | ✓ |
| Captures téléphone | `images/phoneScreenshots/1.png` à `8.png` | 2 à 8, rapport ≤ 2:1 | 8, en 1080 × 1920 |

- **Captures** : `node tools/store-screenshots.js` les refait, avec de vraies données réseau et des spots fictifs (« Spot exemple ») ; `--en` produit celles de la fiche anglaise, app et spots d'exemple en anglais (« Sample spot »). L'image de présentation se refait avec `node design/fiche/render.js`, dans les deux langues. Ordre : 1 météo d'un spot, 2 Dormir, 3 Bouger, 4 Eau sur la carte, 5 thème sombre, 6 « Je dois partir » sur la carte.
- **Captures tablette** : facultatives ; sans elles, la fiche ne met pas l'app en avant sur tablette, rien de plus.
- **Catégorie** : **Météo**. *Voyages et infos locales* est l'alternative, mais la concurrence y est plus forte et l'app y serait moins identifiable.
- **Tags** (5 au plus, choisis dans la liste de Google) : ceux qui parlent de météo, de prévisions, de camping, de voyage et de cartes.
- **Coordonnées** : e-mail de contact **public** (à choisir, une adresse dédiée est conseillée), site web facultatif : https://github.com/sbsmpc/Meteo-Charly.
- **Politique de confidentialité** : https://sbsmpc.github.io/Meteo-Charly/privacy.html.

## 7. Derniers points de conformité (#82)

### Une app, pas une « enveloppe web »
Google Play refuse les apps qui se contentent d'afficher un site web (règles *Fonctionnalités minimales* et *WebView*). Charly utilise une WebView, mais ce n'est pas un site emballé. Le texte ci-dessous est à coller dans Play Console › Publication › **Notes pour l'examen** (ou à envoyer en réponse à un refus) :

> Météo Charly is not a website wrapper. The whole interface (HTML, CSS, JavaScript, MapLibre) is bundled inside the APK; the app never loads a remote web page. It works offline with built-in data (about 1.8 MB of motorhome areas, dump stations and water points for Europe), and uses native Android features:
> - Android location permission and settings shortcut;
> - GPX import/export through the system file picker;
> - photos from the camera or gallery (own content provider), kept on the device;
> - Android share sheet for spots and lists; clipboard for GPS coordinates;
> - navigation to a place in the user's maps app;
> - predictive back gesture, edge-to-edge layout, adaptive and themed launcher icon.
> No account is needed and all features are available to reviewers without restriction.

La description du Store met déjà ces fonctions en avant : hors connexion, GPX, photos, partage.

### Liens morts et textes de remplissage
- `node tools/check-links.js` vérifie les liens externes de l'app, de la fiche et des documents publics. Nos propres pages (`https://sbsmpc.github.io/Meteo-Charly/…`) se vérifient dans `docs/`, car elles ne sont publiées qu'à la fusion sur main. Le workflow **Liens morts** le lance chaque lundi, à la main, et sur les PR qui touchent aux textes. Un 404, un 410 ou un domaine introuvable le fait échouer ; un refus de robot (403, 429) ou un délai dépassé ne donne qu'un avertissement. Ce workflow n'est pas un contrôle obligatoire pour fusionner : un site tiers en panne ne bloque pas une PR. Hors de GitHub (bac à sable, réseau filtré), les domaines bloqués apparaissent comme « introuvables ».
- `tests/finitions.test.js` refuse « TODO », « lorem », « bientôt disponible », « à venir »… dans l'interface et la fiche du Store, ainsi que tout lien non HTTPS.

### Pays de distribution
Play Console › Production (et chaque piste de test) › **Pays et régions**. Proposition : **tous les pays**.
- Les prévisions Open-Meteo et la carte OpenStreetMap sont mondiales ; les aires et points d'eau intégrés couvrent l'Europe.
- L'app est disponible en français et en anglais (#81) ; l'espagnol est en cours (#120).
- Aucune restriction légale connue (pas de paiement, pas de contenu réglementé).

Alternative prudente pour le test fermé (#47) : France, Belgique, Suisse, Luxembourg, Canada, puis tous les pays en production.

### Coordonnées
- **E-mail de contact** : obligatoire et **public** sur la fiche. À choisir par le propriétaire ; une adresse dédiée est conseillée. Elle n'est écrite **ni dans le dépôt ni dans les issues**.
- **Site web** (facultatif) : https://github.com/sbsmpc/Meteo-Charly
- **Politique de confidentialité** : https://sbsmpc.github.io/Meteo-Charly/privacy.html

### Décisions de configuration
- **Minification : non.** Le code Java pèse 39 Ko de DEX et n'utilise aucune bibliothèque ; le code web est libre (MIT) et lisible exprès. La minification (R8, ProGuard) est une recommandation de Google, pas une obligation, et n'apporterait que quelques kilo-octets. Le fichier de désobscurcissement demandé par la Console est donc sans objet.
- **Débogage : désactivé.** APK non `debuggable` (vérifié sur la 4.3.1), débogage de la WebView jamais activé, aucun journal (`console.log`, `Log.d`).
- **Réseau : HTTPS seulement** (`usesCleartextTraffic="false"`) ; sauvegarde automatique Android désactivée (`allowBackup="false"`).
- **Mentions légales, CLUF : pas de CLUF propre.** L'app est un logiciel libre sous licence MIT (texte dans *À propos* et dans `LICENSE`) ; la politique de confidentialité couvre les données ; Google Play applique ses conditions par défaut à défaut de CLUF.
- **Sans objet** : compte et suppression de compte, compte de démo, achats intégrés et abonnements, tout ce qui concerne iOS.
