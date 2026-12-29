# Traffic lights and stop signs of the map (assets/signs/signs.bin.br)

From the open map of OpenStreetMap, © its contributors, licence ODbL, as published by Overture Maps
(`theme=base/type=infrastructure` for the signs, `theme=transportation/type=segment` for the roads).

1. `voir.py` finds the parts of the files that touch the area, `points.py` keeps the stops and the lights;
2. `routes.py` keeps the lines of the roads there;
3. `sens.py` gives each sign the way of travel it applies to (tag `direction`, or the nearest junction);
4. `pack.py assets/signs/signs.bin.br` writes the file read by `src/main/signs.js`.

Needs Python with pyarrow, numpy, requests and brotli.
