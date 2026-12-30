# CycloSim 3D

Simulateur de vélo d'intérieur en 3D pour Windows.

- Home trainer et capteurs en Bluetooth.
- Import GPX/TCX, parcours en boucle ou en aller-retour.
- Séances d'intervalles avec mode ERG.
- Envoi des sorties sur Strava.
- Replay 3D et export MP4 avec les données affichées.

## Installation

Téléchargez `CycloSim-3D-Setup-<version>.exe` dans les [Releases](https://github.com/quentinboucher192-beep/cyclosim-3d/releases/latest) et lancez-le (une version précédente est mise à jour, vos données sont conservées). Les versions suivantes s'installent ensuite toutes seules (voir « Mises à jour automatiques »). L'installateur n'est pas signé : si Windows SmartScreen affiche « Windows a protégé votre ordinateur », cliquez sur **Informations complémentaires → Exécuter quand même**.

Vos données (parcours, séances, sorties, réglages) sont dans `%APPDATA%\CycloSim 3D\data`. Le bouton **Réglages → Ouvrir le dossier des données** ouvre ce dossier. La désinstallation conserve ces données.

## Nouveautés de la version 1.4.2
- **Onglet Segments** : marquez vos propres segments sur vos GPX et suivez vos meilleurs passages, toutes sorties confondues.
  - « Nouveau segment » : choisissez un parcours, faites glisser la souris sur le profil du début à la fin, ou partez d'une montée proposée, puis ajustez à 10 m près. Une montée peut aussi devenir un segment depuis la fiche d'un parcours.
  - « Créer sur la carte » (aussi dans « Carte GPX ») : cliquez le départ puis l'arrivée, le segment suit la route ; sur un GPX choisi, il se marque sur sa trace.
  - Pour chaque segment : meilleurs W/kg bruts (puissance moyenne réelle ÷ votre poids ce jour-là), meilleure vitesse moyenne, meilleure puissance moyenne, puis le classement de vos passages (temps, cardio, date). Un clic sur une sortie y montre le passage.
  - Les sorties déjà faites comptent, même celles importées de Strava ou roulées sur un autre GPX de la même route. Un passage compte s'il va du début à la fin, dans le sens du parcours.
  - « Rouler ce segment » lance le parcours sur cette portion.
  - Pendant la sortie, une bannière au milieu de l'écran annonce chaque segment (nom, type, pente moyenne, distance, record actuel). Le temps et les W/kg sont suivis en direct face au record, et le résultat s'affiche à la fin du segment. Fonctionne aussi en boucle, en aller-retour et sur un autre GPX de la même route.
- **Pentes maximales corrigées** : l'altitude des GPX est bruitée, et la pente était calculée sur 10 m. Elle est maintenant filtrée selon le bruit mesuré, les tunnels et les ponts sont franchis au niveau de la route, et la pente max est celle des 100 m les plus raides. Les parcours déjà enregistrés sont mis à jour à l'ouverture de l'onglet Parcours.
- **Cycliste fluide** : il avance maintenant à chaque image, sans à-coups.
- **Jauge de résistance** sous la pente, pendant la sortie et dans « Tester la résistance » : part de la pente la plus raide que le home trainer sait imiter (8 % sur un home trainer limité à 20 % = 40 %), négative et bleue dans les descentes.
- **Renommer** un parcours, un segment ou un morceau de musique fonctionne de nouveau au clavier.
- Profils sans rayures : les couleurs des pentes se fondent l'une dans l'autre.

## Nouveautés de la version 1.4.0
- **Relief réel et photos aériennes** (import d'un GPX, ou Parcours → détail → « Relief réel et photos ») :
  - le vrai relief autour du parcours est téléchargé : montagnes, vallées et cols sont à leur place, détaillés jusqu'à 8 km et visibles jusqu'à l'horizon (≈ 20 km) ;
  - le sol est recouvert des vraies photos aériennes : IGN en France (20 cm par pixel au bord de la route, 80 cm sur les pentes autour, 7 m sur les montagnes alentour), Sentinel-2 ailleurs ;
  - des arbres en 3D sont plantés là où la photo montre une forêt (épicéas aux branches tombantes en altitude, feuillus en plaine), de l'herbe en 3D pousse le long de la route ;
  - en France, les **vrais bâtiments en 3D** (IGN BD TOPO) : forme, hauteur et toit réels, façades selon l'usage (maison, chalet, immeuble avec commerces, résidence de montagne à balcons de bois, hangar, église), couleur des toits prise sur la photo ;
  - la taille du téléchargement est annoncée en Mo avant de commencer (en France, compter 1,5 à 2 Mo par km de parcours : ≈ 30 Mo pour Les Houches – Argentière, 16 km), puis une barre montre la progression ; un téléchargement interrompu reprend où il s'était arrêté. Tout est téléchargé une seule fois, à l'import : pendant la sortie, rien n'est téléchargé ;
  - option : recaler l'altitude du tracé sur le relief (GPX sans altitude, ou altitude GPS bruitée), avec retour possible à l'altitude du GPX.
  Le relief et les photos restent sur l'ordinateur et servent aussi au replay et aux MP4. Réglages → « Relief réel et photos aériennes » : source des photos, taille du cache, vider le cache.
- Les sorties déjà faites sur un parcours se mettent à jour avec le nouveau relief (« Corriger poids / relief »), MP4 compris.
- **Un décor vivant** : les nuages se forment et défilent dans le ciel, leurs ombres glissent sur les montagnes et la route ; les arbres et l'herbe bougent au vent, par rafales ; les rivières coulent et les lacs scintillent au soleil (IGN BD TOPO) ; des rapaces tournent dans les thermiques et des vols de petits oiseaux traversent la route.
- **Portions du parcours** : chaque parcours est découpé là où le terrain change, en montées (du pied au sommet, catégorie 4 à HC), descentes, faux-plats, parties vallonnées et plates, nommées d'après les cols et les lieux traversés (« Montée vers la Joux », « Vallonné vers les Praz de Chamonix »). Dans la fiche du parcours, vous pouvez renommer, déplacer, couper, fusionner, ajouter ou supprimer chaque portion, à la souris sur le profil ou au clavier ; dès le premier changement, le découpage est le vôtre et ne change plus tout seul. Pendant la sortie, un bandeau indique la portion en cours et la distance restante avant la suivante. Avec l'option « Bannière », portion par portion ou pour toutes, la portion est annoncée en grand au milieu de l'écran quand vous en franchissez le début.
- Route plus réaliste : grain de l'enrobé, traces des roues, rapiéçages, fissures colmatées, peinture usée ; balises blanches à bande noire sur le bord hors des villages.

Sources : relief Terrain Tiles (Mapzen, AWS Open Data : SRTM, EU-DEM Copernicus, GMTED, ETOPO1) ; photos aériennes © IGN – BD ORTHO®, Licence Ouverte Etalab ; plan, itinéraires, altitudes et recherche de lieux de la carte GPX © IGN – Géoplateforme, Licence Ouverte Etalab ; bâtiments, rivières et noms de lieux © IGN – BD TOPO®, Licence Ouverte Etalab ; commandes vocales par Vosk et son modèle français (Alpha Cephei, Apache 2.0) ; limites et noms des communes © IGN – ADMIN EXPRESS COG CARTO, Licence Ouverte Etalab ; prévisions météo d'Open-Meteo.com (CC BY 4.0) ; photos des lieux de Wikimedia Commons, téléchargées à la demande, chacune sous la licence et avec l'auteur affichés sous la photo ; Sentinel-2 cloudless par EOX IT Services GmbH (CC BY 4.0, contient des données Copernicus Sentinel modifiées 2016).

## Nouveautés de la version 1.3.0
- **Puissance au survol** (Séances) : passez la souris sur un bloc d'une carte ou de l'éditeur. Le bloc affiche sa puissance (W, % FTP, W/kg), sa zone et ses horaires de début et de fin.
- **Séance sur mesure** (Séances → « Séance sur mesure ») :
  - choisissez un objectif (endurance, tempo, sweet spot, seuil, over-under, VO2max, anaérobie, sprints, pyramide, récupération), une durée (20 min à 4 h) et un niveau ;
  - l'assistant construit la séance (échauffement, blocs, récupérations, retour au calme) à partir de votre FTP ;
  - vous pouvez la rouler tout de suite, l'enregistrer ou la retoucher dans l'éditeur.
  Le bouton « dupliquer » de l'éditeur copie un bloc.
- **Import des sorties Strava** (Historique → « Importer de Strava ») :
  - seules les sorties enregistrées avec un vrai capteur de puissance sont proposées ;
  - le tracé GPS est ajouté aux Parcours (option) ;
  - les sorties importées comptent dans les records et les statistiques, et se rejouent en 3D.
  Une connexion Strava faite avec une version précédente doit être refaite une fois, pour accorder la lecture des activités.
- **Corriger poids / relief** (détail d'une sortie, ou bouton du replay) :
  - la sortie est recalculée avec le bon poids (même puissance, même physique) ou avec le relief mis à jour du parcours ;
  - un tableau montre avant / après (vitesse, distance, temps, dénivelé) ;
  - le replay et les MP4 générés ensuite utilisent la version corrigée ;
  - « Revenir à l'original » annule la correction.
  Si la sortie était déjà sur Strava, CycloSim le signale et propose de renvoyer la version corrigée. Strava ne remplace pas un fichier : supprimez d'abord l'ancienne activité sur Strava.
- **Analyse de la séance** (détail de chaque sortie et fin de sortie) :
  - une note sur 100, avec deux listes « À garder » et « À améliorer » ;
  - pour une séance structurée : respect de chaque effort (pastilles vertes ou rouges), régularité, efforts qui faiblissent en fin de séance, récupérations, cadence ;
  - pour une sortie libre : départ trop rapide, fin de sortie, lissage de la puissance, gestion des montées et des descentes ;
  - dans tous les cas : dérive cardiaque et cadence.
  La note apparaît aussi dans l'Historique.

## Nouveautés de la version 1.2.1

- **Pilotage de la résistance fiabilisé** : le logiciel attend la confirmation du home trainer à chaque commande et affiche ce qu'il en est.
  - Sous la pente pendant la sortie : « Home trainer : 4,2 % ✓ » quand le home trainer a confirmé ; sinon « non confirmé » ou « ⚠ Résistance refusée », avec une alerte après 10 s de sortie.
  - Si une autre application garde le contrôle du home trainer (MyWhoosh, Zwift, application du fabricant sur le téléphone…), c'est indiqué et le logiciel redemande le contrôle tout seul.
  - **Appareils → Tester la résistance** : 6 s de plat, 12 s à 8 %, 6 s de plat. Le logiciel compare vos watts et dit si la résistance suit la pente.
  - Avertissement si le home trainer est connecté comme « Capteur de puissance » (la résistance n'est alors pas pilotée).
- **Fichier d'analyse** (bouton « Analyse » dans l'Historique, ou « Fichier d'analyse » dans le détail d'une sortie) : un fichier CSV seconde par seconde, lisible dans Excel. Il contient :
  - vitesse, puissance, cadence, FC, pente du parcours ;
  - pente envoyée au home trainer et pente qu'il a confirmée ;
  - vitesse et puissance mesurées par le home trainer lui-même ;
  - réglages, appareils, résumé et journal Bluetooth de la sortie.
  Les sorties faites avant la 1.2.1 s'exportent aussi, sans les colonnes du home trainer.
- **Test FTP en rampe** (Séances) :
  - 5 min d'échauffement, puis la puissance monte de 20 W chaque minute en ERG, à partir de la moitié de votre FTP (au moins 100 W).
  - Le test s'arrête quand la cadence passe sous 50 rpm pendant 5 s, avec le bouton « Fin du test » ou avec la touche N.
  - FTP = 75 % de la meilleure minute, avec une proposition de mettre à jour le profil.
- **Balises de records** : le détail d'une sortie affiche le déroulé (puissance sur le profil). Les balises encadrent la portion de chaque record battu ; cliquez sur une durée (5 s, 1 min, 20 min, 30 min…) pour encadrer sa portion.
- **Pédalage sans capteur de cadence** : le cycliste pédale aussi pendant la sortie, dans le replay et dans les MP4 quand la sortie n'a pas de cadence (il restait figé en roue libre).

## Nouveautés de la version 1.2

- **Mises à jour automatiques** du logiciel (détails ci-dessous).
- **Nouveau cycliste en 3D** :
  - Corps modélisé (muscles, mains gantées sur les cocottes, chaussures et chaussettes).
  - Maillot avec panneaux, bandes et poches ; cuissard à bretelles ; casque ventilé ; lunettes enveloppantes.
  - Vélo de route moderne : cadre aéro laqué, jantes carbone hautes, freins à disque, double plateau, cassette, chaîne et dérailleurs, cintre route, bidon et compteur.
- **Animation plus réaliste** :
  - Coup de pédale avec mouvement de la cheville ; le haut du corps bouge avec l'effort.
  - Le cycliste se penche dans les virages.
  - Il se met en danseuse dans les pentes raides (le vélo se balance) et passe en bas du cintre au-delà de 41 km/h.
  - En roue libre, les manivelles se mettent à l'horizontale.
  - La posture suit le réglage « Position sur le vélo » : mains en haut, cocottes, en bas ou aéro.
- **Profil → Apparence en 3D** : aperçu du cycliste qui tourne (glisser pour le faire pivoter), couleurs du maillot, du casque et du vélo, et teint de peau.
- **Se parler en roulant** : discussion vocale dans une sortie à plusieurs, la musique se coupe quand quelqu’un parle, rien n’est enregistré.
- **Routes à 1, 2, 3 ou 4 voies** : largeur et marquages d’après les données de l’IGN, lignes de rive des deux côtés.
- **Aspiration à plusieurs** : jusqu’à 36 % de résistance de l’air en moins dans les roues, gain affiché en direct ; un segment ne compte dans les records que si l’on est resté devant du début à la fin.
- **Mon clan voit mes sorties** : dans Profil, un choix éteint au départ, avec les statistiques montrées cochées une par une.
- **Sur ma montre** : le tracé, l’altitude et les montées d’un parcours dans un fichier pour montre ou compteur Garmin.
- **Segments** : recherche, filtres, tri, favoris et groupes par parcours, pour s'y retrouver même avec 200 segments.
- **Plusieurs vélos** (aéro, acier, chrono, gravel, grimpeur) à gagner avec des pièces ramassées en roulant : seule l'image change, jamais la vitesse.
- **Musique pendant la sortie**, avec une playlist modifiable (détails ci-dessous).
- **Sons du décor** : pluie, vent, oiseaux, animaux de la nuit, torrents, chacun réglable (Réglages → Sons du décor, ou le bouton oiseau en roulant).

## Musique

La musique démarre en même temps que la sortie et s'arrête à l'arrivée. Tout se règle dans **Réglages → Musique**.

- **Ambiances générées** : six musiques originales créées par le logiciel pendant que vous roulez. Ce n'est jamais deux fois le même morceau (tempo, tonalité, mélodie et arrangement changent à chaque fois).
  - Récup Chill
  - Lo-fi Échauffement
  - Synthwave Rouleur
  - Tempo Électro
  - Montée Épique
  - Sprint Drum & Bass
- **Vos morceaux** : bouton « Importer des morceaux ».
  - Formats : MP3, M4A, AAC, OGG, OPUS, WAV et FLAC.
  - Les fichiers sont copiés dans le dossier des données, donc la playlist marche même si vous déplacez les originaux.
  - Le titre et l'artiste sont lus dans les tags du MP3.
- **Playlist modifiable** :
  - Cocher ou décocher un morceau pour l'inclure ou non.
  - Cliquer sur le nom pour le renommer.
  - Changer l'ordre avec les flèches ou en glissant la ligne.
  - Écouter un extrait avec ▶ ; supprimer avec la corbeille.
  - « Restaurer les ambiances » remet les ambiances supprimées.
- **Options** :
  - **Lecture aléatoire** : les derniers morceaux joués ne reviennent pas tout de suite.
  - **S'adapte à l'effort** : ambiances plus calmes en récupération et plus rythmées quand vous poussez fort. Le son des ambiances générées s'ouvre aussi avec vos watts.
  - **Pause avec la sortie** : la musique se met en pause avec la sortie.
  - Volume.
- **Pendant la sortie** : le lecteur se trouve dans la barre du bas (précédent, lecture / pause, suivant, volume). Raccourcis clavier dans le tableau ci-dessous. Un morceau illisible est signalé puis sauté.

## Mises à jour automatiques

- **Fonctionnement** :
  - Au démarrage, puis toutes les 4 heures, CycloSim 3D vérifie s'il existe une nouvelle version.
  - Si c'est le cas, il la télécharge en arrière-plan. Une notification et un encadré dans la barre latérale vous préviennent quand elle est prête.
  - Elle s'installe **à la fermeture du logiciel**, ou tout de suite avec **Redémarrer et installer**.
  - L'application ne redémarre jamais d'elle-même, donc une sortie n'est jamais interrompue.
- **Réglages → Mises à jour du logiciel** : version installée, bouton **Rechercher les mises à jour**, nouveautés de la version disponible et case pour désactiver le mode automatique.
- **Contrôle du fichier** : le fichier téléchargé est vérifié (empreinte SHA-512) avant installation. Vos données ne sont pas touchées.

## Nouveautés de la version 1.1

- **Parcours (gestion des GPX)** :
  - Recherche, filtres (favoris, mes GPX, Strava, démo) et tri.
  - Favoris ★ et compteur de sorties par parcours.
  - Dossiers et sous-dossiers : glissez une carte sur un dossier, ou choisissez-le dans le menu de la carte. Un dossier supprimé ne supprime jamais ses parcours. Un dossier entier de fichiers GPX s'importe d'un coup, avec ses sous-dossiers.
  - Vue satellite sur chaque carte et en grand dans la fiche. Son poids est annoncé avant le téléchargement, qui ne se fait qu'une fois, jamais pendant une sortie. Les grands classiques ont déjà la leur.
  - Fiche détaillée : profil, carte, dénivelés, portions (modifiables, lançables en boucle en un clic) et vos sorties sur ce parcours.
  - Export en GPX et création du parcours en sens inverse.
- **Profil** : poids avec historique des pesées et graphique, FTP, FC max, zones de puissance et cardiaques. Estimation de la FTP (95 % du meilleur 20 min).
- **Statistiques** :
  - Meilleures puissances sur 5 s, 15 s, 1, 2, 5, 8, 10, 15, 20, 30 et 45 min, 1 h et 2 h, en W et W/kg avec la date et la sortie.
  - Courbe de puissance, totaux et volume par semaine ou par mois, sur 7 j, 30 j, 90 j, 12 mois ou depuis le début.
- **Fin de sortie** :
  - Fiche avec vos meilleures puissances et les records battus.
  - Bloc Strava : titre et description modifiables, bouton « Envoyer sur Strava », option d'envoi automatique.
  - La même fiche s'ouvre depuis l'Historique (bouton « Détails »).

## Matériel compatible

| Type | Protocole Bluetooth | Usage |
| --- | --- | --- |
| Home trainer connecté | FTMS (Fitness Machine Service) | Puissance, cadence, pente simulée, ERG |
| Home trainer Tacx | FE-C over BLE | Puissance, cadence, pente simulée, ERG |
| Home trainer Wahoo d'avant le FTMS (KICKR SNAP, premiers KICKR) | Commandes Wahoo, dans le service de puissance | Puissance, pente simulée, ERG (cadence selon le modèle) |
| Capteur de puissance | Cycling Power (CPS) | Puissance, cadence |
| Capteur de cadence | CSC | Cadence |
| Ceinture cardio ou montre | Heart Rate (HRS) | Fréquence cardiaque |

**Cardio avec une montre** : activez la diffusion de la fréquence cardiaque sur la montre. Sur Garmin, c'est « Diffuser la fréquence cardiaque » (les anciens modèles diffusent seulement en ANT+, que CycloSim ne lit pas). Polar, Coros et Suunto ont aussi un mode de diffusion. La montre apparaît alors dans **Appareils → Ceinture cardio**. L'Apple Watch a besoin d'une application tierce de diffusion.

La plupart des home trainers récents parlent FTMS : Wahoo KICKR/KICKR Core (firmware à jour), Elite, Saris, JetBlack, Van Rysel/Decathlon, Zwift Hub, Tacx récents… Les Wahoo plus anciens, dont le KICKR SNAP, sont pilotés avec les commandes propres à Wahoo. Le PC doit avoir le Bluetooth 4.0+ (Bluetooth Low Energy), intégré ou via un dongle USB.

Sans matériel, le **simulateur** (onglet Appareils) génère une puissance réglable aux flèches ↑/↓.

## Strava

1. Sur https://www.strava.com/settings/api, créez une application :
   - Nom : au choix.
   - Site web : `http://localhost`.
   - Domaine de rappel d'autorisation : `localhost`.
2. Dans CycloSim 3D, ouvrez **Réglages → Strava**, collez le *Client ID* et le *Client Secret*, puis cliquez sur **Connecter**.
3. À la fin de chaque sortie, la fiche récapitulative propose **Envoyer sur Strava**, avec un titre et une description modifiables. Cochez « Envoyer automatiquement » pour ne plus avoir à cliquer.
4. Les sorties arrivent en « Vélo virtuel » (fichier FIT). Une sortie oubliée s'envoie depuis l'Historique, et vos itinéraires Strava s'importent depuis l'onglet Parcours.

## Pendant la sortie

| Touche | Action |
| --- | --- |
| Espace | Pause / reprise |
| C | Changer de caméra |
| + / − | Ressenti des pentes (part envoyée au home trainer) |
| ↑ / ↓ (Maj : ±50 W) | Puissance du simulateur (±10 W) |
| N | Passer au bloc suivant de la séance ; pendant un test en rampe : arrêter le test (l'intensité se règle par pas de 5 % dans le panneau de séance) |
| E | Activer / désactiver l'ERG |
| M | Musique : lecture / pause |
| K / L | Musique : morceau précédent / suivant |
| O / P | Musique : volume − / + |
| S | Sons du décor : couper / remettre |
| F11 | Plein écran |
| Échap | Terminer la sortie |

Le cycliste roule toujours au milieu de la route. La pente envoyée au home trainer suit le profil du parcours, avec un ressenti réglable de 0 à 100 % : à 50 % (réglage de départ), une montée à 8 % se pédale comme du 4 %, une descente à −8 % comme du −2 %. La vitesse virtuelle est calculée avec la vraie pente (gravité, résistance au roulement, aérodynamique, altitude).

## Dépannage

- **La 3D ne s'affiche pas** : mettez à jour le pilote graphique, ou cochez **Réglages → Dépannage : dessiner la 3D sans la carte graphique**. C'est beaucoup plus lent ; si l'application ne s'affiche pas mieux ainsi, elle revient en arrière toute seule.
- **La fenêtre reste toute blanche** (version 1.4.4 ou plus ancienne, option « Rendu 3D logiciel » cochée) : fermez CycloSim, ouvrez `%APPDATA%\CycloSim 3D\data\settings.json` avec le Bloc-notes et remplacez `"softwareGL":true` par `"softwareGL":false`.
- **Le home trainer n'apparaît pas** : fermez Zwift, MyWhoosh, l'appli du fabricant… Un appareil Bluetooth ne peut être connecté qu'à une seule application à la fois.

## Développement

```bash
npm install
npm start          # lance l'application
npm run dist:win   # construit release/CycloSim-3D-Setup-<version>.exe
```

Sous Linux ou macOS, `scripts/build-win.cjs` construit l'installateur Windows sans Wine.

`npx electron tools/make-views.mjs` refait les vues satellite livrées avec l'application (`assets/views`) : à relancer quand un grand classique est ajouté. Crédits dans `assets/views/CREDITS.txt`.

### Publier une mise à jour

Les mises à jour sont distribuées par les *Releases* GitHub du dépôt public `quentinboucher192-beep/cyclosim-3d` (voir `build.publish` dans `package.json`). La publication est automatique :

1. Augmentez `version` dans `package.json` (par exemple 1.4.3) et écrivez les nouveautés dans `RELEASE_NOTES.md`. Le logiciel les affiche.
2. Envoyez le tout sur `main`. Le workflow `.github/workflows/release.yml` construit l'installateur et crée la release `v<version>` avec ses trois fichiers : l'installateur, son `.blockmap` et `latest.yml`.

Une version qui a déjà sa release n'est pas refaite. Le déroulement se voit dans l'onglet « Actions » du dépôt.

Sans GitHub Actions : `GH_TOKEN=<jeton GitHub> npm run publish:win`.

Pour héberger les mises à jour ailleurs, déposez les trois fichiers dans un dossier web et lancez l'application avec la variable d'environnement `CYCLOSIM_UPDATE_URL=https://votre-serveur/dossier/`.
