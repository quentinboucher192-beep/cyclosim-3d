## CycloSim 3D 1.4.7 — priorité au jeu, mémoire rendue

- **Priorité pendant la sortie** : CycloSim passe devant les autres programmes tant que la 3D est à l'écran, puis leur rend leur place.
- **Mémoire** : après une sortie, tout le décor 3D restait en mémoire jusqu'à la suivante. Il est maintenant rendu tout de suite, et une sortie en occupe moins.
- **Fin de sortie** : le décor est rangé peu à peu pendant que le résumé s'affiche. L'application ne reste plus bloquée.
- **Chargement suivant plus court** : Windows garde désormais toutes les matières déjà préparées. Avant, la réserve était trop petite pour un décor entier.
- **Qui occupe votre ordinateur ?** Dans l'onglet « Performances logiciel », un nouveau bouton affiche les programmes qui prennent le plus de processeur et de mémoire. Ils sont aussi nommés dans le rapport : la liste restait vide sur un ordinateur très chargé.
- **Pilote graphique** : s'il redémarre pendant une sortie, la 3D se reconstruit toute seule et la sortie continue.
