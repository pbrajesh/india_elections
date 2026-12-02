# Sources used by the build

Clone these into one folder (`SOURCES`), each as `owner__repo`:

| Folder | Repository | What is used | Licence |
|---|---|---|---|
| `sameerumralkar__india-lok-sabha-results` | github.com/sameerumralkar/india-lok-sabha-results | `data/lok_sabha.db`: every Lok Sabha result 1951–2024 parsed from the ECI statistical reports (each row keeps its ECI source URL) | code MIT; data is ECI's published statistics |
| `AandK1412__myneta-dashboard` | github.com/AandK1412/myneta-dashboard | `docs/data/candidates.csv`: MyNeta (ADR) transcriptions of candidate affidavits, 2004–2024 | MIT; data from MyNeta/ADR |
| `datameet__maps` | github.com/datameet/maps | `eci/PC_Data` (ECI GIS layers, 1976 delimitation) and `parliamentary-constituencies/india_pc_2019_simplified.geojson` (2008 delimitation) | MIT / CC0 (simplified PC file) |
| `shijithpk__2024_maps_supplement` | github.com/shijithpk/2024_maps_supplement | `india_ls_seats_543.geojson` (2008 delimitation with the 2023 Assam and J&K changes) | public domain (Unlicense) |

The 1951–1971 dot positions also use the Census 2011 district geocodes from the
india_census project (`census2011/csv/*.csv` and `india-census-map/database/district_geo.sql`), passed as `CENSUS`.

```bash
python3 -m venv venv && venv/bin/pip install pyshp shapely pyproj rapidfuzz "psycopg[binary]"
SOURCES=~/src WORK=/tmp/work CENSUS=~/india_census_files DSN=postgresql://user:pass@localhost/india_census \
  PY=venv/bin/python ./build.sh
```
