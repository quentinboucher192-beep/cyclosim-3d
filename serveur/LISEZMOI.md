# Le serveur du groupe (« Entre amis »)

Il garde les comptes, les parcours partagés et les classements d'un petit groupe. L'application marche sans lui.

**Ce qu'il ne reçoit jamais** : adresse e-mail, mot de passe, fréquence cardiaque, poids, heure des sorties. Les watts et les W/kg n'y vont qu'avec l'accord de chaque personne. Le tracé reçu est déjà coupé autour du départ et de l'arrivée.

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

Le code du gérant, `OWNER_CODE`, est un secret du Worker : au moins 12 lettres ou chiffres, à inventer. Il s'ajoute dans le tableau de bord Cloudflare (le Worker, puis ses réglages, partie variables et secrets), jamais dans un fichier du projet. Il ne sert qu'une fois : la première personne qui entre avec lui devient gérante du groupe.

Dans l'application, onglet « Entre amis », coller : `https://adresse-du-serveur#OWNER_CODE`. Les invitations se créent ensuite dans « Le groupe et moi ».

## Sur un ordinateur

```sh
OWNER_CODE=<12 lettres ou plus> node node.js 8787 cyclosim.db
```

Le serveur n'écoute que sur l'ordinateur lui-même. Pour les autres, placer devant un serveur web avec HTTPS : l'application refuse le reste.

## Vérifier

```sh
node essai.mjs
```
