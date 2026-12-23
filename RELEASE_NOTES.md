## CycloSim 3D 1.6.2 — correctif : la 3D ne redémarre plus sans fin

Sur certains ordinateurs, la 3D atteignait 100 %, puis recommençait encore et encore, jusqu’à un écran noir.

- **Le décor est envoyé à la carte graphique comme dans la 1.5.1** : les nouveautés de la 1.6 les plus exigeantes pour elle (images compressées, format des ombres) sont retirées.
- **Si la carte refuse un élément du décor, CycloSim le repère**, le laisse de côté et continue avec le reste.
- **Plus jamais de boucle** : après trois arrêts, votre sortie continue sans la 3D et s’enregistre normalement, avec un bouton pour réessayer.
- Le message jaune de « Performances logicielles » ne vous demande plus d’installer un pilote qui est déjà là : il propose de relancer CycloSim.
- Le rapport note ce que la carte dessinait au moment de l’arrêt.
- Quitter une sortie ou un replay pendant que la 3D redémarre n’affiche plus de message d’erreur.
