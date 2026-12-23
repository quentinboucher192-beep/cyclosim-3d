## CycloSim 3D 1.6.3 — la 3D ne s’arrête plus près des cascades, et des vidéos MP4 d’une taille normale

- **La vraie cause des arrêts de la 3D est corrigée.** Sous Windows, l’eau des cascades et leur brume demandaient à la carte graphique une opération qu’elle refuse dès que les ombres sont actives (qualités moyenne et haute, vidéos). La carte lâchait alors toute la 3D. Les cascades sont de retour, avec leurs ombres.
- **Vidéos MP4 : 1 Go maximum jusqu’à une heure de film.** L’export pouvait annoncer plus de 100 Go pour une sortie de 50 minutes. CycloSim pèse maintenant ce qui est réellement écrit et corrige le débit pour tenir la limite.
- **La taille annoncée est plus juste** : elle ne se base plus sur les premières images, bien plus lourdes que les autres.
- **Films longs plus rapides à faire** : chaque image y est redessinée moins de fois. Avant l’export, CycloSim prévient quand un film sera long et propose un réglage plus adapté.
- Quand la carte graphique ne tient pas la qualité maximale, la fenêtre d’export le dit clairement.
