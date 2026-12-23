# Historique des versions publiques

## 5.0 (en préparation)
- **📍 J'y suis : tes visites** (#202) : sous le titre de la fiche d'un de tes spots, **📍 J'y suis** note ta visite du jour, et la ligne d'à côté rappelle la dernière (« Dernière visite 12 août 2026 · 3 visites »). Le bouton devient **✓ Vu aujourd'hui** ; un second toucher le même jour annule. Une visite par jour et par spot. À **moins de 300 m** d'un de tes spots, Charly propose « Tu es à … ? » (**📍 J'y suis** ou **Pas maintenant**), une seule fois par spot et par jour, sans jamais rien noter seul. Sur une **aire intégrée**, J'y suis ouvre l'ajout du lieu à tes spots, visite du jour comprise. L'éditeur gagne une section **Mes visites** (✕ pour retirer une date, ＋ pour noter un passage d'avant), **Mes spots** une pastille de tri **🗓️ Visités** (de la plus récente aux jamais visités) et la mention « 📍 vu le 12 août » sous chaque spot. La météo du moment est gardée avec la visite, pour que Charly apprenne ce que tu aimes (#193). Les visites partent avec l'export GPX et reviennent à l'import ; les lieux à éviter n'ont pas le bouton.
- **Charly test a son icône** (#203) : l'APK d'essai a un fond vert, un bandeau orange « TEST » et une pastille « T » sur l'icône monochrome. On le distingue d'un coup d'œil de l'app officielle, qui ne change pas.

## 4.8.9 — Bouger voit plus loin, Charly parle 5 langues
- **Catégorie de spot dans ta langue** : en anglais, en allemand, en espagnol ou en italien, toucher la pastille « Motorhome area » écrivait « Aire de camping-car » dans le champ en dessous. Le champ, les suggestions, la liste Mes spots, son filtre et la fiche du lieu montrent maintenant le nom traduit. La valeur enregistrée reste la même (en français) : icônes, Dormir et Eau continuent de reconnaître le type, et tes spots existants n'ont rien à changer. Un nom traduit tapé à la main (« car park ») est reconnu aussi.
- **Recherche, champ vide** (#197) : toucher le champ sans rien taper affiche une ligne d'aide (« Tape une ville, une adresse, un nom de spot ou des coordonnées GPS »). Sans favori ni spot vu récemment, Charly montre **tes 3 spots les plus proches** (hors lieux à éviter) avec leur météo express ; le bouton devient « Voir mes N spots ». Sans aucun spot, « 📍 Ajouter mon premier spot » ouvre l'éditeur. Avant, une installation neuve n'affichait qu'un « Mon spot · 1 » solitaire.
- **Indice de confiance de Bouger** (#192) : sur « Bouge ! », une pastille sous le verdict dit si les grands modèles météo sont d'accord. ✅ **Charly est sûr de lui** (les 4 voient le même gain, à une heure et demie près), 🟡 **Plutôt sûr** (3 sur 4, ou d'accord pour partir mais pas sur le gain), ❔ **Prévision incertaine** (avec l'heure où ils divergent). Un toucher ouvre le **gain prévu par chaque modèle** : 🇪🇺 européen (ECMWF), 🇩🇪 allemand (ICON), 🇺🇸 américain (GFS), 🇫🇷 français (Météo-France). Chacun refait le calcul de Bouger (même critère, mêmes goûts, même route). L'indice informe, il ne change pas le spot proposé. Une seule requête (ici et le spot gagnant, 4 modèles), lancée après l'affichage et gardée une heure ; rien sur « Reste. », hors connexion, en cas de quota dépassé, ou si moins de 2 modèles couvrent le lieu. Masqué en panneau réduit.
- **Mes goûts météo** (#193, étape 1) : dans Plus › Réglages, une nouvelle section règle ta **température idéale** (curseur de 10 à 32°) et ton rapport au **vent** (🍃 Je l'évite, Ça va, 🪁 J'adore). Bouger s'en sert pour noter chaque heure : le critère douceur (calque Temp.) vise ta température, et la ligne Critère l'affiche (« douceur (24°) ») ; les rafales retirent des points dès 12 km/h si tu évites le vent, dès 20 km/h comme avant si « ça va », dès 32 km/h si tu l'adores. Avant, la température idéale était bloquée à 22° sans réglage visible ; l'ancienne préférence de la 3.4 sert de valeur de départ. Dormir ne change pas.
- **Bouger cherche aussi parmi les aires intégrées** (#187) : en plus de tes spots, Charly compare les **50 aires et parkings intégrés les plus proches** du départ, jusqu'à 3 h 30 de route et dans le gabarit de ton véhicule (les vidanges n'en font pas partie). Même sans aucun spot, Bouger peut donc répondre « Bouge ! » dès le premier lancement. À gain égal, tes spots passent devant : une aire doit rapporter un quart de bonne heure de plus. Une aire gagnante porte « 🚐 Aire découverte par Charly », avec **＋ Adopter** pour l'ajouter à tes spots ; « Voir la météo » ouvre sa fiche. La puce **🚐 + aires** les retire de la comparaison, et ce choix est gardé. Le statut dit combien d'aires ont été comparées. Pour le quota Open-Meteo, on reste à 50 aires : sans prévision en cache, une ouverture de Bouger fait 3 requêtes groupées (ici et 50 lieux, par 20) en plus de celles de tes spots, et les prévisions servent une heure. Tes spots sont demandés d'abord : si le quota coupe en route, ils ont leur prévision.
- **Bouger montre le gain** (#188) : sur « Bouge ! », le panneau s'abaisse un instant et la carte cadre ton départ et le spot gagnant. Une flèche s'y dessine de ton ciel (🌧️) vers le sien (☀️, avec un halo), étiquetée « 40 min · +7 h de soleil ». Puis le panneau remonte avec une **frise Ici / Là-bas** heure par heure jusqu'au soir, qui suit le critère du calque : pictogrammes du ciel, risque de pluie en %, rafales en km/h ou température en °C, en couleurs (bon, moyen, mauvais). La route y est hachurée 🚐, et une phrase dit l'heure d'arrivée, jusqu'à quand ça dure et le gain. La frise remplace les barres Soleil / Pluie / Rafales. Le moment carte n'a lieu qu'une fois par ouverture ; un toucher sur le panneau l'arrête. Panneau réduit par choix ou « Réduire les animations » : la flèche s'affiche directement.
- **« Voir la météo » montre aussi d'où tu pars** (#182) : depuis Bouger (« Bouge ! », « Je dois partir », départ de nuit) ou Dormir, la fiche du lieu s'ouvre et la carte cadre ensemble le lieu et ton point de départ, au-dessus de la fiche. La distance se voit d'un coup d'œil ; avant, la carte se centrait sur le lieu seul et ta position sortait souvent de l'écran.
- **L'app parle italien** (#120) : les 1 101 textes sont traduits (tutoiement, ton de Charly, vocabulaire du van : area sosta, scarico, camper). « Bouger » devient **Muoversi** (« Muoviti! / Resta. »). Un téléphone réglé en italien bascule tout seul ; sinon, Altro › Impostazioni › Lingua. Les heures s'écrivent à l'italienne (14:00). Brouillon à faire relire par un italophone ; l'aide et la fiche Play Store restent en anglais pour l'instant.
- **L'app parle allemand** (#120) : les 1 054 textes sont traduits (du, ton de Charly, vocabulaire du van : Stellplatz, Entsorgung, Höhenbegrenzung). « Bouger » devient **Weiter** (« Fahr los! / Bleib. »). Un téléphone réglé en allemand bascule tout seul. Brouillon à faire relire par un germanophone ; l'aide et la fiche Play Store restent en anglais pour l'instant.
- **L'app parle espagnol** (#120) : les 1 054 textes sont traduits (tutoiement, ton de Charly, vocabulaire du van : área, vaciado, gálibo, furgo). Un téléphone réglé en espagnol bascule tout seul ; sinon, Plus › Ajustes › Idioma. Les heures s'écrivent à l'espagnole (14:00). Brouillon à faire relire par un hispanophone ; l'aide et la fiche Play Store restent en anglais pour l'instant.
- **Panneau agrandi sans filet** (#183) : en faisant défiler une fiche, le haut du titre et du ✕ dépassait d'un pixel au-dessus de la poignée et dans ses coins, en filet clair sur le thème sombre. La poignée couvre maintenant tout le haut du panneau.

## 4.8.8 — Le bouton Météo suit ton calque
- **Le bouton Météo suit le calque** (#174, #175) : choisir **Vent** donne au bouton Météo une icône de vent, dans la couleur de sa pastille, et la fiche d'un lieu met le vent en grand (vitesse, flèche de direction, rafales). Même chose pour Pluie (probabilité, cumul, créneau), Rafales, Nuages, Soleil (heures de soleil) et Solaire (production du jour). La température rejoint les tuiles, la frise des heures montre le même critère, et la pastille **Calque Vent ›** rouvre les calques. Météo et Temp. ne changent pas ; Découvrir, Points d'eau et Aires gardent le dernier calque météo.
- **Accueil du bouton Météo** (#176) : au premier toucher sur Météo (pas au lancement), un écran sur le modèle de l'accueil de Bouger explique que le bouton suit le calque : où le choisir, ce qui passe en grand, la frise qui suit. Il ne s'affiche qu'une fois ; « Tout savoir sur les calques » ouvre l'aide.

## 4.8.7 — Chercher autour d’un lieu, Eau qui suit la carte
- **Chercher autour d'un lieu** (#168) : chaque résultat de la barre de recherche (ville, spot, adresse) porte un bouton **🔎 Autour**. La pastille « Autour de : … » se pose, avec un rayon de 2, 5, 10 ou 20 km et trois choix seulement, ce dont le van a besoin : **💧 Eau**, **♻️ Vidange**, **🚐 Aire**. Les résultats sont numérotés, triés par distance à ce lieu et visibles sur la carte ; un résultat ouvre sa fiche. Taper « eau près de Gap » pose le lieu tout seul. **Changer** garde ce qu'on cherche, le **✕** revient à la recherche normale. La recherche se limite à notre base de lieux (intégrée, sans réseau) et à tes spots ; les aires interdites au gabarit du véhicule sont écartées, comme dans Bouger.
- **Eau : la carte cadre et suit les propositions, comme Dormir** (#169) : à l'arrivée des trois points d'eau (ou de vidange), la carte se cadrait pendant que le panneau montait encore, et des gouttes restaient cachées dessous. Elle se cadre maintenant sur la place finale du panneau et se recadre si sa taille change. Panneau réduit, glisser d'une proposition à l'autre recentre la carte sur celle du milieu et met sa goutte en évidence. C'est le même comportement dans « Je dois partir » et au départ de nuit.

## 4.8.6 — Mes spots autour de moi, retour à Plus
- **Mes spots, nouvel écran** (#161) : la liste suit le style des autres écrans (en-tête vert, cartes, bouton en bas). Elle s'ouvre sur ce qui t'entoure : les spots **les plus proches** d'abord, numérotés, avec la distance et la météo de l'heure quand la prévision est déjà là, et une **mini-carte** des six premiers (un toucher sur un numéro retrouve le spot). Des pastilles trient (**Près de moi**, **A → Z**) ou filtrent (**★ Favoris**, **⛔ À éviter**) ; recherche et filtres détaillés se replient sous **Rechercher et filtrer**. Import, export, partage, lieu à éviter et filtre de la carte passent dans le menu **⋯** ; les actions d'un spot derrière son **⋮**. **＋ Ajouter un spot** reste toujours visible.
- **Retour à Plus** (#160) : comme l'Aide, Réglages, Mon véhicule et Mon solaire s'ouvrent par-dessus Plus ; les fermer (✕ ou retour) y ramène, avec des résumés à jour. Mon solaire ouvert depuis le ⚙ de la carte solaire se referme sur la carte.
- **Bouger, panneau moyen qui grandissait tout seul** (#157) : dans « Je dois partir », passer d'une proposition à l'autre d'un glissé horizontal agrandissait le panneau. Le téléphone annule le geste pour faire défiler les cartes, et cette annulation était prise pour un glissé vers le haut. Seul un vrai glissé vertical change maintenant la taille du panneau.

## 4.8.5 — Bouger suit ta route et ton calque, nouveaux écrans Spot et Calques
- **Tarif farfelu** : un tarif OpenStreetMap de plus de 100 € (« 282 € » pour une aire, sans doute un abonnement à l'année) s'affichait comme le prix de la nuit dans Dormir et les aires. Il est ignoré : le lieu reste « € payant ».
- **Bouger regarde devant** (#151) : les nomades suivent une direction et reviennent rarement en arrière. Comme Dormir, Bouger, « Je dois partir » et le départ de nuit lisent le cap de tes positions des 7 derniers jours : les spots **dans ton sens** passent devant et sont marqués comme tels, un spot **en arrière** doit rapporter une demi-bonne heure de plus. Le statut rappelle le cap (« 🧭 Cap sud ↓ ») ; la puce 🧭 de Dormir coupe ce réglage partout.
- **Bouger suit le calque** (#147) : le calque affiché choisit ce que Charly cherche. Pluie → **au sec**, Vent et Rafales → **à l'abri du vent**, Temp. → **douceur** (ta température idéale) ; Météo, Nuages, Soleil et Solaire gardent le **meilleur temps**. La phrase du verdict met en premier ce qui compte (« rafales 25 au lieu de 60 km/h »), une ligne **🧭 Critère** sous le titre le rappelle et ouvre Calques d'un toucher, et l'écran Calques prévient quand un calque change le critère. « Je dois partir », Eau et le départ de nuit ne changent pas.
- **Écran Calques, aperçu d'abord** (#144) : en haut, un aperçu montre le calque sur le lieu que tu regardes, avec la même étiquette que sur la carte (sans lieu choisi, trois villes d'exemple). Huit pastilles rondes, une couleur chacune, remplacent les cartes pâles et le paragraphe d'explication. Un toucher applique le calque tout de suite, sans fermer : la carte change derrière, l'aperçu aussi, et **Voir la carte** referme. L'aide décrivait encore Découverte et les points d'eau comme des calques ; elle est à jour.
- **Ajouter un spot, nouvel écran** (#142) : trois étapes en cartes, aux couleurs de Plus. **Où ?** : deux gros boutons (Ma position, Sur la carte), puis la position choisie s'affiche en vert, avec sa précision ; la saisie des coordonnées se déplie à la demande. **Quoi ?** : le nom et des pastilles de catégorie (🌲 Nature, 🚐 Aire, ⛺ Camping, 🅿️ Parking, 🏛️ Visite, 🔧 Service), la saisie libre restant possible. **Options** : trois tuiles, ★ Favori, € Payant, ⛔ À éviter (les cases Favori et Payant étaient de travers). Pays, listes et description sont repliés, et « Enregistrer le spot » reste toujours visible. Chaque oubli a son message (« Donne un nom à ce spot. ») et le curseur se place dessus ; tout se remplit au clavier.

## 4.8.4 — Panneaux mieux calés, spot posé à la cible
- **Bouger, panneau moyen** (#148) : réduit, le panneau gardait presque toute la hauteur et son contenu défilait sous le doigt, sans que le panneau bouge. Il se cale maintenant sur la réponse de Charly (« Bouge ! », destination, « Y aller ») sans défiler, et tout le panneau se glisse : vers le haut, il s'agrandit. « Reste. », « Je dois partir » et Eau tiennent aussi sans défilement.
- **Ajouter un spot › Sur la carte** (#143) : le choix semblait ne rien faire. Une cible rouge s'affiche au centre de la carte, les panneaux se rangent, on fait glisser la carte dessous et **Placer ici** valide (la carte s'ouvre sur les coordonnées déjà saisies). Toucher directement un endroit marche toujours ; retour ou **Annuler** revient au formulaire.
- **Mon solaire, sa propre fenêtre** (#146) : la puissance et le rendement des panneaux quittent l'écran Calques. On les règle par **Plus › Mon solaire** ou le ⚙ de la carte solaire.
- **Panneau qui s'agrandit** (#135) : le glissé sur la barre du panneau agit dès 24 px parcourus, sans attendre que le doigt se lève. Android annule parfois la fin du geste, et le panneau d'un spot restait alors petit, sans accès à « Modifier » ni aux photos.

## 4.8.3 — Réglages rangés, barre du bas fiable
- **Plus › Mon véhicule** (#129) : Mes spots avait deux portes (la ★ de la recherche et une carte de Plus), ce qui semait le doute. La carte de Plus devient **Mon véhicule** (bleu, petit van) : elle affiche ta hauteur et ton poids (« 2,90 m · 3,5 t ») et ouvre une fenêtre à part. Les réglages s'allègent d'autant. Mes spots s'ouvre par la ★, et l'aide en ligne le dit.
- **Écran Réglages** (#134) : Apparence, Taille du texte, Langue et « Carte et animations » quittent le bas de Plus pour un écran à part, rangé par groupes, avec des interrupteurs à la place des cases à cocher. On l'ouvre par une 5e carte gris ardoise, pleine largeur, qui résume tes choix (« Jour · Français · Texte normal »). Plus ne garde que ses cartes et « À propos ».
- **Barre du bas** : elle ne disparaît plus quand on touche la ★ (elle ne se cache que pendant la saisie d'une recherche).
- **Barre du bas, encore** : elle ne se cache plus que lorsque le clavier est vraiment ouvert. Avant, fermer le clavier par le bouton retour, ou revenir de Mes spots, laissait la carte seule, sans panneau ni barre (ou un vide bleu en bas de l'écran).
- **Partir de nuit** : la barre du bas et les barres d'Android passent au noir avec la feuille de nuit, au lieu de rester claires dessous.
- **Ajouter un spot** : enregistrer sans nom ni coordonnées ne faisait rien, sans un mot (Android n'affiche pas les bulles du navigateur). Un message rouge s'affiche, et le champ à remplir est entouré et sélectionné.

## 4.8.2 — Mes spots à portée de pouce
- **La boussole tourne au toucher** (#122) : un appui sur Bouger lance l'aiguille comme une boussole qu'on fait tourner à la main : deux tours qui ralentissent, un léger dépassement, puis elle se pose sur son cap. Le téléphone vibre par petits crans qui s'espacent. Rien si les animations sont réduites.
- **Plus, quatre cartes couleur** (#123, #125) : Mes spots en vert, Alertes en rose-orangé, Mon solaire en jaune et une nouvelle carte **Aide** en bleu nuit. Elles ont des icônes dessinées à la place des emojis, et chaque carte dit où on en est (« 179 spots · 12 favoris », « Aujourd'hui ≈ 1,2 kWh »). L'aide n'est plus cachée en bas du menu. Les réglages suivent, sous leur propre titre.
- **Mes spots en un geste** (#124) : une pastille ★ verte dans la barre de recherche ouvre la liste. Un toucher sur le champ vide propose tes favoris, du plus proche au plus loin, avec leur météo du moment, puis les spots vus récemment et « Tous mes spots ».

## 4.8.1 — Bouger en grand
- **Bouger, la réponse de Charly en grand** : le panneau s'ouvre presque en plein écran, avec un titre bien visible et les réglages (jour, position) sur une seule ligne. « Bouge ! » s'affiche en très grand sur un dégradé coucher de soleil, avec la destination, la comparaison ici / là-bas (soleil, pluie, rafales) et « Y aller » à portée de pouce. Une petite boussole cherche son cap puis pointe vers la destination. Les autres bons plans suivent. Eau, « Je dois partir » et départ de nuit gardent la carte visible pour leurs repères.
- **Heures à l'anglaise** : en anglais, l'heure de la journée s'écrit « 2 PM » partout (liste heure par heure, curseur, lever et coucher du soleil, Bouger, Dormir, alertes et notifications). En français, rien ne change.
- **« 7 JOURS » traduit** (« 7 DAYS ») dans la fiche détaillée d'un lieu.

## 4.8.0 — Météo Charly parle anglais
- **L'app en anglais** (#81) : tous les textes sont traduits, des fiches aux verdicts de Charly, jusqu'aux notifications d'alerte et aux messages d'Android. Un téléphone réglé en anglais, ou dans une langue pas encore traduite, affiche l'app en anglais ; **Plus › Apparence › Langue** permet de choisir. Dates, heures et nombres suivent la langue (« from 14:00 », « 3 hr »). Les lieux OpenStreetMap prennent leur nom dans la langue choisie quand il existe.
- **Prête pour d'autres langues** (#81) : chaque langue se traduit avec Poedit, dans un fichier `po/xx.po` (allemand, espagnol, italien et néerlandais sont prêts à remplir ; mode d'emploi : `po/README.md`). Une langue s'active toute seule à 80 % traduite. Les phrases sont entières, pour que chaque langue garde sa grammaire, et un même texte ne se traduit qu'une fois (« Fermer » l'était 13 fois).
- **Bouger : une vraie boussole** : le bouton se lisait comme une cible. Il devient un cadran blanc avec une aiguille rouge et bleu nuit, inclinée « vers ailleurs ». Le soir, « Partir » prend la même boussole en version phosphorescente. À la première ouverture du jour, l'aiguille tremble avant de trouver son cap (rien si les animations sont réduites).
- **Détails** : « +1 lieu » au lieu de « +1 lieux » dans le résumé des alertes.

## 4.7.0 — Alertes météo fiables, même là où l’on dort
- **Alertes météo fiables et lisibles** (#99) : la notification dit quoi, combien et quand (« Col venteux : rafales 85 km/h dès 14 h »), une par lieu, et la toucher ouvre le spot. La nuit (22 h – 7 h), elle arrive sans son, sauf orage ou rafales dans les 6 h. Une alerte déjà signalée ne revient pas quand une autre s'y ajoute. L'écran Alertes dit si Android bloque les notifications (bouton vers les réglages), quand a eu lieu la dernière vérification et la dernière alerte, et propose **🔔 Tester une notification**.
- **Alertes là où je dors** (#88) : la dernière position connue ou la destination « Y aller » est surveillée 36 h, même hors favoris, arrondie à ~1 km et sans GPS en arrière-plan (option cochée par défaut, confidentialité mise à jour).

## 4.6.0 — Nouvelle barre, eau hors connexion et départ de nuit
- **Nouvelle barre du bas** (#96) : cinq boutons, Météo · Dormir · **Bouger** · Eau · **Plus**. Bouger trône au centre, en grosse pastille aux couleurs de l'icône ; de 21 h à 6 h, il devient **Partir** (un van phares allumés) et ouvre directement le départ de nuit. **Plus** remplace le menu ☰ du haut : la recherche prend toute la largeur. L'onglet actif colore son icône : soleil jaune, lune jaune pâle, goutte bleue. Aide et captures du Store mises à jour.
- **Partir de nuit** (#93) : délogé à 3 h du matin ? Bouger affiche **🌙 Délogé ? Partir maintenant** de 21 h à 6 h. Un geste, et Charly propose le lieu de nuit le plus proche à plus de 3 km (tes spots de nuit, puis les aires et parkings intégrés), sans attendre le réseau, sur un écran sombre avec un gros **🧭 Y aller**. La météo de la nuit fait passer derrière un lieu trop venté ou trop arrosé.
- **Eau hors connexion** (#91) : les robinets et bornes trouvés en ligne sont gardés 60 jours, par zone. Sans réseau, le panneau Eau et le calque Points d'eau les retrouvent et disent de quand ils datent. Moins de 7 jours : rien n'est redemandé. Plus › Alertes & hors connexion : **💧 Enregistrer l'eau autour de moi** (≈ 100 km), et « Télécharger » prend aussi l'eau autour des spots choisis.

## 4.4.0 — Mode d’emploi illustré
- **Mode d'emploi illustré** (#80) : chaque fonction expliquée pas à pas, avec une capture, en français et en anglais. Dans l'app (menu ☰ › ❓ Aide, consultable sans réseau), avec des raccourcis depuis Bouger, l'écran de localisation et *À propos*, et en ligne : https://sbsmpc.github.io/Meteo-Charly/aide.html
- **Mon véhicule** (#86) : hauteur et poids enregistrés dès la saisie, plus seulement à la sortie du champ. Ils ne disparaissent plus quand le menu est fermé clavier ouvert ou l'app quittée juste après.
- **Menu ☰ allégé** (#87) : « Afficher les spots » (déjà sur la carte) et « Mes raccourcis » retirés. Chaque univers rouvre simplement le dernier calque choisi.
- **Icône** (#77) : icône du Store en PNG 32 bits sRGB, dessin adaptatif resserré dans la zone sûre d'Android.
- Publication (#82) : note pour les relecteurs Google, contrôle hebdomadaire des liens morts, site https://sbsmpc.github.io/Meteo-Charly/ avec une page d'accueil.

## 4.3.1 — Retours de terrain
- **Panneaux Eau et Bouger en taille moyenne** (#71) : les puces 💧 Eau / ♻️ Vidange et « 🚐 Je dois partir » restent à portée de pouce, sans agrandir le panneau.
- **Fiches de point d'eau et de vidange** (#72) : 📤 Partager remplace 🌤️ Météo.
- **Agrandir un panneau sur téléphone** (#73) : le glissé n'est plus perdu en route, toucher l'en-tête d'un panneau réduit l'agrandit, et la poignée est plus haute.
- **◎ Me localiser** (#74) : si l'autorisation a été retirée dans les réglages d'Android, l'écran d'explication revient avant la question d'Android.
- Publication : script `tools/sign.sh` pour signer l'APK et le bundle en tapant seulement le mot de passe (#69).

## 4.3.0 — En route pour le Play Store
- **Repères numérotés au-dessus du camping-car** : une suggestion d'Eau ou de « Je dois partir » tout près de toi n'est plus cachée sous ton médaillon.
- **Bouger** : un gain qui s'arrondit à zéro ne donne plus « ne rapporte que 0 bonne heure », mais « Nulle part mieux à portée de volant ».
- Fiche du Store : six captures à jour (types de spots, Eau et « Je dois partir » sur la carte), descriptions complétées (photos, partage, types).
- Politique de confidentialité en ligne, en français et en anglais : https://sbsmpc.github.io/Meteo-Charly/privacy.html
- Publication : l'app est aussi construite en bundle Google Play (.aab), en vue de sa publication sur le Play Store.

## 4.2.0 — Carte allégée, Eau sur la carte, la carte s'ouvre sur toi
- **Carte allégée** (#50) : la météo ne s'affiche plus sur toutes les villes, mais seulement **sur le lieu choisi**. Toucher le nom d'une ville donne sa météo, toucher ailleurs donne celle du point touché ; les spots restent touchables. L'ancien affichage reste disponible : menu ☰ › « Météo sur toutes les villes ».
- **Eau sur la carte** (#53) : les trois suggestions apparaissent en même temps sur la carte, en gouttes 💧 (ou ♻️ pour une vidange) numérotées 1, 2, 3 comme leurs cartes. La carte se cadre pour les montrer au-dessus du panneau ; toucher une goutte réduit le panneau et met sa carte en avant.
- **« Voir la fiche » zoome sur la goutte** (#54) : la fiche s'ouvre, la carte zoome sur le point, mis en évidence et net au-dessus de la fiche. En la fermant, on retrouve les trois suggestions.
- **Panneau Eau (et Bouger) réductible** (#55), comme Dormir : poignée à toucher ou à glisser, retour Android qui réduit avant de fermer ; réduit, il ne garde que le verdict et une bande de cartes. Toucher de nouveau l'onglet le déplie et relance la recherche.
- **« Je dois partir » sur la carte** (#59) : dans Bouger, les propositions apparaissent sur la carte, numérotées 1, 2, 3 comme leurs cartes, avec le ciel à l'arrivée (☀️ ⛅ ☁️ 🌧️). Toucher un repère réduit le panneau et met sa proposition en avant, comme dans Eau.
- **Pourquoi ta position ?** (#51) : au premier lancement, un écran explique à quoi sert la localisation (carte sur toi, Dormir, Eau, Bouger) et ce qu'il advient de ta position, avant la question d'Android. « Plus tard » dit comment l'activer ensuite ; après deux refus, quand Android ne redemande plus, un écran ouvre directement les réglages de l'app (le bouton ◎ y mène aussi). L'accueil des spots vient ensuite.
- **La carte s'ouvre sur toi** (#52) : si la position est autorisée, l'app se centre sur ton camping-car et affiche la météo du lieu à chaque démarrage, sans question. Si tu bouges la carte avant que le GPS réponde, elle reste où tu l'as mise.

## 4.1.0 — Tes spots, partagés et illustrés
- **Partager un spot** (#35) : bouton « 📤 Partager » sur la fiche et dans le menu ••• du spot. WhatsApp, Signal, SMS ou toute autre app : le message contient le nom, ta note (280 caractères au plus), les coordonnées, un lien Google Maps et un lien OpenStreetMap, lisibles sans l'app. Un lieu à éviter part avec son avertissement.
- **Photos de spot** (#34) : jusqu'à 6 photos par spot, prises à l'appareil photo ou choisies dans la galerie, en bandeau sur la fiche dépliée ; visionneuse plein écran (glisser pour passer à la suivante, retour pour fermer, suppression confirmée). Les photos restent sur le téléphone, réduites à 1600 px et débarrassées de leurs métadonnées (position GPS comprise). Aucune nouvelle autorisation Android.
- **Spots exploitables** (#36) :
  - chaque spot prend l'icône et la couleur de son type, déduit de sa catégorie : 🚐 aire, ⛺ camping, 🅿️ parking, 🌲 nature, 🏛️ visite, 🔧 service, 🍷 terroir, 🏠 amis ; une autre catégorie garde sa propre couleur ;
  - de près, la carte montre ces icônes, avec un badge **€** sur les spots payants et ★ sur les favoris ; de loin, des points de la couleur du type ;
  - la fiche, la pastille météo et « Mes spots » affichent aussi le type et le « € » ; les catégories du filtre ont leur emoji ;
  - **« 📤 Partager la liste »** dans « Mes spots » envoie la sélection affichée (une liste, une catégorie, les favoris…) en un seul message : emoji du type, nom, « € », coordonnées et lien Google Maps de chaque spot, 100 au plus. Au-delà de 20 spots, l'app demande confirmation.

## 4.0.4 — Android 16
- **API cible 36 (Android 16)**, exigée par Google Play depuis août 2026 (#17). Compilation avec la plateforme 36 et les build-tools 36.0.0.
- **Affichage bord à bord** : imposé par Android 15 et plus, il est désormais géré par l'app. La carte reste entre les barres système, la barre d'état garde le bleu Charly (ou la nuit), et le clavier ne cache plus la recherche. Même rendu dès Android 11.
- **Retour prédictif** : le geste retour d'Android 13 et plus passe par la nouvelle interface. Il ferme toujours d'abord la fiche, la recherche ou le panneau ouvert.
- **Correctif** : sur les téléphones de 360 px de large, le bouton ☰ sortait de l'écran ; la recherche rétrécit maintenant pour lui laisser sa place.
- **Métadonnées Fastlane** (titre, descriptions en français et en anglais, icône, bannière, notes de version, captures) pour IzzyOnDroid, F-Droid et plus tard Google Play.

## 4.0.3 — Eau, cap du voyage, Dormir réductible, « Je dois partir »
*(La 4.0.2 n'a pas été publiée : tout est ici.)*

- **Cap du voyage** (#26) : Dormir propose en priorité les lieux devant toi. Le cap se déduit tout seul de ton trajet de la semaine (positions de « Me localiser », Dormir, Bouger, et destinations « Y aller »), par exemple « 🧭 Cap sud ↓ » après une descente depuis Lyon. Les lieux devant passent avant, ceux de derrière restent visibles, et la note de la nuit ne change pas. Pas de cap si tu tournes autour d'un lieu. La trace reste sur le téléphone (14 jours au plus) ; la puce coupe le cap, À propos efface la trace.
- **Onglet Eau** : deux puces pour dire ce que tu cherches, 💧 **Eau** ou ♻️ **Vidange**, et une puce **Gratuit**. Gratuit écarte les lieux payants et ceux dont le prix est inconnu ; tes spots restent, sauf si leur case « Payant » est cochée. Les choix sont gardés d'une fois sur l'autre.
- Pour une vidange, Charly s'appuie sur les près de 8 000 vidanges d'Europe intégrées à l'app : la recherche marche aussi sans réseau.
- **Accueil de Bouger** : à la première ouverture, un écran illustré explique le principe (Charly compare ici et tes spots jusqu'à 3 h 30 de route, et ne te dit de bouger que si le soleil gagné vaut le trajet). Le calcul se fait déjà derrière ; « C'est parti ! », Échap ou retour mène au verdict. Le bouton **?** du panneau le rouvre.
- **Dormir réductible** (#27) : une poignée en haut du panneau le réduit à une bande (titre, phrase de Charly, cartes compactes) pour voir la carte, et la carte se recadre. On peut aussi glisser la poignée, toucher de nouveau l'onglet Dormir ou toucher un repère. Le retour Android réduit d'abord, puis ferme. La hauteur choisie est gardée.
- **Bouger : « Je dois partir »** (#28) : quand le verdict est « Reste. », un bouton propose quand même le meilleur ailleurs, pour le jour où il faut partir (délogé, lieu bruyant…). Les spots sont classés par le temps sur place, moins 10 points par heure de route, au-delà de 3 km. Chacun est dit franchement « Mieux qu'ici », « Comme ici » ou « Moins beau qu'ici ». Le soir, le classement se fait sur la météo du lendemain matin. Le mode ne dure que le temps d'une ouverture.

## 4.0.1 — Retours de route
- **Recherche de coordonnées dans tous les formats** : celles copiées de Google Maps en français (« 39,7494120, -0,1712880 »), à point (« 39.749, -0.171 »), en degrés-minutes-secondes (« 39°44'57.9"N 0°10'16.6"W »), ou un lien Google Maps, OpenStreetMap ou `geo:` collé tel quel.
- **Recherche d'adresses** : rues, numéros, plages, lieux-dits, via Photon (données OpenStreetMap), avec les résultats proches de la carte en premier. Les villes restent proposées en tête.
- **Mes spots d'un geste** : un bouton sur la carte les masque ou les affiche (le réglage du menu suit).

## 4.0 — Une seule barre, quatre questions
- **Nouvelle interface** : une seule barre en bas, ☀️ **Météo** · 🌙 **Dormir** · 💧 **Eau** · 🧭 **Bouger**. Chaque onglet répond tout de suite, sans bouton « Rechercher » ; le toucher de nouveau relance le calcul. La barre reste visible au-dessus des panneaux, et l'app rouvre sur le dernier onglet utilisé.
- **Eau** : le point d'eau ou la vidange les plus proches, maintenant (plus de choix du jour). **Bouger** se concentre sur le meilleur temps, aujourd'hui ou demain.
- **Menu ☰** en haut : Mes spots, alertes, solaire, véhicule, apparence, À propos. Les **calques** (météo et soleil) ont leur bouton sur la carte.
- Retirés de l'écran : les quatre univers, le bouton flottant « Où dort-on », les boutons de taille du panneau. « Découvrir » quitte l'app.
- **Barrières de hauteur voisines** (#16) : un portique à moins de 60 m d'un parking ou d'une vidange plus bas que ton véhicule donne un avertissement « ⚠️ Portique de 2,15 m à 3 m : vérifie l'entrée », sans jamais écarter le lieu. Les aires dédiées ne sont pas concernées. Données Europe recollectées.
- **Ta position** : nouveau repère, un rond avec le van, une pointe exactement sur ta position et une pulsation douce (coupée avec « Réduire les animations »).
- **À propos** refait : ce qui vit sur ton téléphone (spots, véhicule, aires embarquées et leur date), ta vie privée en trois lignes, tous les crédits avec leur licence (Open-Meteo, OpenFreeMap, OpenStreetMap, Postpass, Wikipédia, MapLibre), liens vers le code, les signalements et la confidentialité.
- **Construction reproductible** : deux compilations du même code donnent le même APK, octet pour octet (préparation F-Droid / IzzyOnDroid, #17).
- Correctif : fermer le menu ne masque plus les prévisions.

## 3.9 — Aires & vidange
- 🚐 **Aires & vidange** dans l'univers Services : aires de camping-car, parkings autorisés aux camping-cars et aires de vidange de toute l'Europe (et du Maroc), près de 30 000 lieux intégrés à l'app et consultables sans réseau. Filtres (aires, parkings, vidange, eau sur place, gratuit), prix et services quand OpenStreetMap les connaît.
- **Adopter** : un lieu public rejoint tes spots en un geste, nom et catégorie préremplis ; un lieu déjà dans tes spots est reconnu.
- « Mettre à jour cette zone » interroge OpenStreetMap en direct ; le résultat est gardé sur le téléphone.
- Services rouvre le dernier calque utilisé (points d'eau ou aires).
- **Où dort-on ce soir ?** : nouveau filtre « Gratuit seulement » ; les aires au prix inconnu sont écartées, tes spots restent sauf si leur case « Payant » est cochée (#7).
- **Bouger ?** simplifié à deux envies : ☀️ *Meilleur temps* et 💧 *Besoin d'eau*, qui propose les trois lieux avec eau les plus proches en route, aires embarquées comprises, même hors connexion (#8).
- 🚐 **Mon véhicule** (Plus) : hauteur et poids, vides = aucune limitation (#13). Les aires et parkings trop bas ou interdits à ton poids (`maxheight` / `maxweight` d'OpenStreetMap) sont écartés de « Où dort-on ce soir ? » et de « Besoin d'eau », et signalés en retrait dans la couche Aires, avec la limite dans la fiche (#12). Une limite inconnue n'écarte jamais un lieu.
- **Spot payant** : nouvelle case « Payant € » dans la fiche d'un spot, décochée par défaut (= gratuit), gardée dans l'export GPX ; adopter une aire payante la coche d'office (#9).

## 3.8.2 — la grande mise à jour

Deuxième version publique. La numérotation rejoint celle du développement : les versions 1.6 à 3.8.1 n'ont pas été publiées séparément, tout ce qui suit arrive d'un coup.

**Nouveau**
- 🌙 **Où dort-on ce soir ?** Aires, campings et parkings autorisés autour de toi (OpenStreetMap), météo de la nuit (rafales, pluie, froid, soleil au réveil), podium de trois avec prix quand il est connu.
- 🧭 **Bouger ?** (remplace la comparaison) : verdict « Bouge ! » ou « Reste. » qui tient compte du temps de route ; envie soleil, au sec, calme ou douceur ; aujourd'hui ou demain.
- **Ciel vivant** : lumière du soleil à l'heure choisie, vent en particules, pluie animée (désactivable).
- Quatre univers sur la carte : Météo (dix calques), **Découvrir** (lieux à visiter via Wikipédia et OpenStreetMap), **Services** (points d'eau), **Énergie** (ensoleillement et potentiel solaire de tes panneaux). Barre repliable.
- **Alertes météo** facultatives sur tes favoris (rafales, pluie, froid, chaleur, orages) et **prévisions hors connexion** pour tes spots.
- Spots : catégories, listes, favoris, **lieux à éviter**, appui long pour créer, rappel de sauvegarde GPX, annulation d'une suppression.
- Accueil au premier lancement : ajouter un premier spot, importer un GPX ou explorer d'abord.
- Nouvelle icône « la girouette » (icône adaptative Android, version monochrome, écran de démarrage).
- Thème sombre, taille du texte réglable, réduction des animations ; navigation basse Explorer, Mes spots, Bouger ?, Plus.

**Fiabilité**
- Prévisions à l'heure du lieu (un spot portugais consulté depuis la France n'est plus décalé d'une heure).
- Un spot enregistré illisible ne fait plus perdre les autres ; copie de secours automatique.
- Moins de requêtes Open-Meteo (13 variables au lieu de 20, prévisions réutilisées), délais limités sur les réseaux lents, retour automatique de la carte quand le réseau revient.
- Réseau capricieux : la carte ne reste plus vide 15 s quand le fond est indisponible, toucher un spot recentre la carte même pendant le chargement, et les lieux de « Où dort-on ce soir ? » s'affichent sans attendre la fin du chargement.
- Mise à jour depuis une version précédente : tes spots, favoris et listes restent sur le téléphone.
- Tests automatisés de la logique et de l'interface, sur des spots fictifs.

**Confidentialité**
- Nouveaux services contactés, uniquement à la demande : Postpass/Geofabrik (OpenStreetMap) et Wikipédia. Voir [PRIVACY.md](PRIVACY.md).

## 1.5 — première version publique
- Démarrage sans aucun spot préenregistré.
- Carte météo interactive, détails à 7 jours et prévisions horaires, GPS et gestion locale des spots.
- Import/export GPX, ajout, édition, suppression, recherche et filtres.
- Documentation, confidentialité, licence MIT et compilation reproductible depuis les sources (hors variations de signature et d'environnement).
- Les spots déjà enregistrés restent disponibles lors d'une mise à jour compatible.
