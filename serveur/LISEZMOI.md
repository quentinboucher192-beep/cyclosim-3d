# Le serveur des clans (onglet « Clans »)

Il garde les comptes, les clans, les parcours partagés et les classements. L'application marche sans lui.

**Ce qu'il ne reçoit jamais** : adresse e-mail, mot de passe, fréquence cardiaque, poids, heure des sorties. Les watts et les W/kg n'y vont qu'avec l'accord de chaque personne. Le tracé reçu est déjà coupé autour du départ et de l'arrivée. L'application compare elle-même les sorties aux parcours ouverts à tous : le serveur n'apprend pas où l'on roule.

**Les clans** : public (on entre en un clic), sur demande (le chef ou un adjoint accepte) ou privé (invisible, sur invitation). Un seul clan par personne, 100 membres au plus. Chaque parcours est pour le clan, pour tout le monde ou pour soi seul.

## Chez Cloudflare (offre gratuite)

Il faut un compte Cloudflare et Node.js 22.19 ou plus récent. Depuis ce dossier :

```sh
npm install
npx cf auth login
npx cf deploy
npx cf d1 list
npx cf d1 migrations apply <identifiant de la base cyclosim-amis>
```

`cf deploy` crée la base et affiche l'adresse du serveur (`https://cyclosim-amis.….workers.dev`).

Le code du gérant, `OWNER_CODE`, est un secret du Worker : au moins 12 lettres ou chiffres, à inventer. Il s'ajoute dans le tableau de bord Cloudflare (le Worker, puis ses réglages, partie variables et secrets), jamais dans un fichier du projet. Il ne sert qu'une fois : la première personne qui entre avec lui gère le serveur (elle voit tous les signalements).

Dans l'application, onglet « Clans », coller : `https://adresse-du-serveur#OWNER_CODE`. Les invitations se créent ensuite dans « Mon clan ».

Une base d'avant les clans se met à jour avec la même commande `migrations apply` : le groupe devient un clan privé, son gérant en est le chef, rien n'est perdu. À faire juste avant de déployer le nouveau serveur, après une copie de la base.

## Ouvrir à tous

La personne qui gère le serveur a une page « Serveur » dans l'onglet « Clans » : signalements, comptes, adresse de contact et nom à afficher, et l'interrupteur « Ouvert à tous » (fermé au début). Une fois ouvert, l'adresse du serveur suffit pour créer un compte ; la même adresse, dans un navigateur, montre les règles et la page sur les données (`src/legal.js`, à faire relire avant d'ouvrir).

Contre les robots : un petit calcul demandé à l'ordinateur, 5 comptes par jour et par connexion, un nombre d'inscriptions par jour, des limites sur les partages et les signalements.

## La saison des clans

Chaque mois, les clans publics et sur demande marquent des points sur les segments des
parcours ouverts à tous (règle en tête de `src/season.js`). Le classement est recompté
quand quelqu'un le regarde, au plus toutes les trois minutes. Les anciens classements
restent ; le détail des temps d'une saison est effacé le 3 du mois suivant.

## Rouler ensemble

Chaque sortie a sa salle (`src/room.js`) : chez Cloudflare un Durable Object de la classe
`Room`, lié au Worker sous le nom `ROOMS` (`new_sqlite_classes`, permis dans l'offre
gratuite) ; sur un ordinateur, rien à régler. Une salle ne garde rien : elle ne fait que
passer les positions, une fois par seconde. L'offre gratuite permet environ 28 heures de
salle ouverte par jour, quel que soit le nombre de personnes dedans.

## Sur un ordinateur

```sh
OWNER_CODE=<12 lettres ou plus> node node.js 8787 cyclosim.db
```

Le serveur n'écoute que sur l'ordinateur lui-même. Pour les autres, placer devant un serveur web avec HTTPS : l'application refuse le reste.

## Vérifier

```sh
node essai.mjs
```
