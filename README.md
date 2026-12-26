# midlandweather

This gathers the weather for [midlandweather.pages.dev](https://midlandweather.pages.dev), a free page for Midland, Ontario. GitHub is asked every 10 minutes and gathers again once the numbers are 40 minutes old. GitHub skips some of those times, so a gap can be longer.

Each round asks public feeds, works out the hours ahead for Midland, and leaves the files on the [live release](../../releases/tag/live). The page reads them from there. There are no passwords in this repository.

This is not a warning service. For warnings, use [weather.gc.ca](https://weather.gc.ca). Nothing here says ice is safe.

## Where the numbers come from

- **Environment and Climate Change Canada:** forecasts, model runs, stations, warnings and climate records. Contains information licenced under the Data Server End-use Licence of Environment and Climate Change Canada.
- **NOAA:** Lake Huron water temperature and the northern lights index.
- **OpenStreetMap:** the roads in `data/routes.json` and `data/map.json`, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL.
- **Heights** in `data/terrain.bin`: Terrain Tiles on AWS, from Natural Resources Canada, USGS and SRTM. Contains information licensed under the Open Government Licence – Canada.

Water levels are not in this repository or its files.

## How it runs

- `.github/workflows/hourly.yml` starts it.
- `run.mjs` does one round.
- `web/gather.mjs` asks the feeds and writes the files.

The files are copied here from the project that builds the page, so changes are made there first.
