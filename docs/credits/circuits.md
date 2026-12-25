# Credits: circuit models

Everything in `src/client/three/circuits/` and `src/client/three/circuit.ts` is drawn by code. No 3D models, photos or textures were taken from anywhere. The shapes of the places come from open map data.

## Map data: `public/data/circuits/*.json`

| What | Author | Source | Licence |
| --- | --- | --- | --- |
| Roads, buildings, water, woods, fields, piers, trees, grandstands | © OpenStreetMap contributors | https://www.openstreetmap.org/copyright (read through the Overpass API, https://overpass-api.de, December 2026) | Open Database License (ODbL) 1.0, https://opendatacommons.org/licenses/odbl/1-0/ |
| Height of the land | Terrain Tiles, gathered by Mapzen, hosted by AWS Open Data | https://registry.opendata.aws/terrain-tiles/ | Open data; the sources below ask to be named |
| The lap each circuit is fitted to, and its height | Formula 1 timing feed through OpenF1 | https://openf1.org | Already used by the rest of this project |

The files in `public/data/circuits/` are a database made from OpenStreetMap, so **they are offered under the ODbL 1.0 too**. Each one says so in its `licence` field. `pipeline/fetch_circuits.py` and `pipeline/build_circuits.py` make them again from the sources.

The licence asks for "© OpenStreetMap contributors" wherever the model is shown. `CircuitView` puts it, with a link, in the bottom left corner whenever a circuit is built from the map. Please keep it when the page is restyled.

Terrain Tiles attribution, from https://github.com/tilezen/joerd/blob/master/docs/attribution.md, for the areas used here: ArcticDEM (DigitalGlobe, NSF); Australia (© Commonwealth of Australia, Geoscience Australia, 2017); Austria (© offene Daten Österreichs, Digitales Geländemodell Österreich); Canada (Open Government Licence, Canada); Europe (EU-DEM, produced using Copernicus data and information funded by the European Union); global ETOPO1 (U.S. National Oceanic and Atmospheric Administration); Mexico (source: INEGI, Continental relief, 2016); SRTM and 3DEP (courtesy of the U.S. Geological Survey); United Kingdom (© Environment Agency copyright and/or database right 2015).

## Names and marks

The boards use the marks in `src/client/three/brands.data.ts`; their sources are in `docs/credits/cars.md`. "Singapore Airlines", "Etihad Airways", "Gulf Air", "stc" and "T-Mobile" are set as plain words in the site's own typeface, not in the companies' lettering. Title sponsors come from each event's official name. This is a fan project; the names and marks belong to their owners.

## Looked at, not used

Photo pages on Wikimedia Commons (Circuit of the Americas, Marina Bay, Baku, Las Vegas) were viewed to check run-off paint, kerb colours and board layouts. Nothing from them is in the project.
