# India Lok Sabha Elections (Postgres + Node API + Angular map)

Every Lok Sabha general election from **1951 to 2024**, constituency by constituency and candidate by candidate,
on a map of India with the constituency boundaries of each delimitation, plus the **affidavit declarations**
(education, criminal cases, assets, liabilities) of candidates from 2004 to 2024.

A sibling of [india_census](https://github.com/pbrajesh/india_census): it loads into the same `india_census`
database as a new schema, `loksabha`.

![2024 results](docs/screenshot-2024.png)

```
india_elections/
  database/loksabha_dump.sql   the whole schema `loksabha` (pg_dump, plain SQL, ~18 MB)
  database/build/              scripts that rebuild it from the sources
  api/                         Node/Express API over Postgres
  web/                         Angular app (D3 map; boundaries bundled in web/public/geo)
```

## What's in the database (schema `loksabha`)

| Object | Rows | What it holds |
|---|---|---|
| `elections` | 20 | year, Lok Sabha number, cycle (the deferred polls of 1985 and 1992 roll into 1984 and 1991), which boundary set draws it |
| `states` | 53 | ECI state codes (S01…, U01…) plus codes for former units (Bombay, Madras, PEPSU, Hyderabad …) |
| `constituencies` | 9,353 | one row per seat per election: state as it was then, PC number and name, SC/ST reservation, seats (2–3 for some 1951/57 seats), electors, voters, valid votes, turnout, link to its boundary polygon, a marker point, ECI source URL |
| `candidates` | 101,205 | one row per candidate (and NOTA from 2014): party, votes, postal votes, vote share, rank, won, unopposed; sex, age and category where ECI printed them |
| `parties` | 3,588 | party abbreviation per year with full name, type (National/State/Registered) and lineage family |
| `affidavits` | 34,286 | 2004–2024 affidavits: education, criminal cases pending, assets, liabilities, net worth, age; 33,617 linked to their `candidates` row |
| `pc_boundaries` | 1,629 | 543 constituency polygons for each of three maps (1976 delimitation, 2008 delimitation, 2024 map), with label point, centroid, bounding box, area and the GeoJSON outline |
| `data_notes` | 17 | known quirks and every seat that could not be placed on the map |

Views: `v_constituency_results` (winner, runner-up, margin, NOTA per seat), `v_party_national`, `v_party_state`,
`v_election_summary`, `v_candidate_profile` (each candidate with their affidavit).

```sql
-- Seats and vote share of BJS/BJP and INC in Uttar Pradesh in every election
SELECT year, party, won, state_seats, vote_share FROM loksabha.v_party_state
WHERE state_name = 'Uttar Pradesh' AND party IN ('INC', 'BJS', 'BJP') ORDER BY year, party;

-- 2024 winners who declared criminal cases, with assets
SELECT state_name, pc_name, candidate_name, party, criminal_cases, assets
FROM loksabha.v_candidate_profile WHERE year = 2024 AND won AND criminal_cases > 0 ORDER BY criminal_cases DESC;
```

## Run it on Windows

You need **Node.js 22 LTS** and `psql`. Open **Command Prompt** in the `india_elections` folder.

### 1. Load the data (once)

```bat
psql "postgresql://USER@HOST:5432/india_census" -v ON_ERROR_STOP=1 -f database\loksabha_dump.sql
```

It creates schema `loksabha` and fails if that schema already exists (drop it first to reload:
`DROP SCHEMA loksabha CASCADE;`). It needs no PostGIS and no superuser.

### 2. Start the API

```bat
cd api
copy .env.example .env
notepad .env
npm install
npm start
```

Put your connection in `.env` (`DATABASE_URL`, or the `PG*` values). You should see `Connected to Postgres.`;
check http://localhost:3000/api/health.

### 3. Start the Angular app (second Command Prompt)

```bat
cd web
npm install
npm start
```

Open **http://localhost:4200**. The dev server forwards `/api` to port 3000 (`web/proxy.conf.json`).
For one process only: `npm run build` in `web`, then `npm start` in `api` and open http://localhost:3000.

## What the app does

* **Filters:** election (1951–2024), state/UT (zooms to it), party, colour-by, constituency (type-ahead), and a
  candidate search across all elections.
* **Colour by:** winning party; a party's vote share (pick the party) or the winner's share; victory margin;
  turnout; and for 2004 onwards the winner's declared criminal cases or assets.
* **Click a constituency** for every candidate with votes and share, their affidavit (education, cases, assets,
  liabilities on hover), NOTA, margin, and the seat's winners in other elections (click one to jump there).
* Party table (click to filter), a party's seats in every election, an affidavit summary per party
  (winners with cases, median assets), and a constituency list with CSV download.
* **1951–1971:** no boundary maps exist for these delimitations, so each seat is a dot placed at a later
  constituency or Census 2011 district of the same name (94–98% of seats placed; the rest are listed in
  `data_notes`).

![Maharashtra 2014, criminal cases](docs/screenshot-2014-maharashtra.png)

## API endpoints

| Endpoint | Returns |
|---|---|
| `GET /api/meta` | elections, states per election, parties that ever won a seat, affidavit years |
| `GET /api/results/:year` | every seat: winner, runner-up, margin, turnout, map key, marker point, winner's affidavit |
| `GET /api/parties/:year[?state=S13]` | seats and vote share per party, nationally or in one state |
| `GET /api/party-share/:year/:party` | that party's vote share and rank in every seat |
| `GET /api/trends?party=BJP` | seats and vote share of a party in every election |
| `GET /api/constituencies/:id` | one seat: all candidates with affidavits, and the seat in other elections |
| `GET /api/search?q=name` | candidates or constituencies by name, any election |
| `GET /api/affidavits/:year[?state=]` | per party: winners with criminal cases, median assets |
| `GET /api/geo/:set.geojson` | boundaries (`1976`, `2008`, `2024`) as GeoJSON, from Postgres |
| `GET /api/notes` | the data notes |

## Sources and caveats

* **Results:** the Election Commission of India's statistical reports for each general election. ECI's sites
  could not be reached from the build environment, so the results come from the open
  [india-lok-sabha-results](https://github.com/sameerumralkar/india-lok-sabha-results) database, which parses
  those reports and checks them: candidate votes add up to ECI's valid-vote total in every seat (1951–2009), and
  national seat and vote figures match ECI (INC 364 in 1951, BLD 295 in 1977, BJP 282 in 2014, BJP 240 / INC 99
  in 2024). Every row keeps the URL of its ECI report.
* **Vote share** is over valid votes, excluding NOTA, as ECI computes it (BJP 2024: 36.93%; press figures
  that include NOTA are about 0.4 points lower).
* **State names** are as they were at the time (Bombay, Madras, Hyderabad, PEPSU …); only renames are
  normalised (Orissa → Odisha). Undivided Andhra Pradesh is "Andhra Pradesh" until 2014.
* **ECI reuses party codes:** `SP` is the Socialist Party in the 1950s–70s and the Samajwadi Party from 1996;
  the map colours them differently.
* **Affidavits:** ECI publishes affidavits only as scanned PDFs. The figures here are
  [MyNeta](https://www.myneta.info/) (Association for Democratic Reforms) transcriptions, via the
  [myneta-dashboard](https://github.com/AandK1412/myneta-dashboard) dataset. They are self-declared and
  unaudited. "Criminal cases" means cases pending, not convictions. About a quarter of rows have no asset figure
  in that dataset (including some well-known candidates); these are NULL, never zero. 2004 coverage is partial
  (4,268 affidavits for 5,435 candidates). Bye-election rows are kept but not linked. Affidavits are linked to
  result rows by constituency and fuzzy name match (with party agreement); 98–100% link per year, and the
  2024 count of winners with criminal cases (251 of 543) matches ADR's published figure.
* **Boundaries:**
  * 1977–2004: Delimitation of 1976, from ECI's own GIS layers (via DataMeet).
  * 2009–2019: Delimitation of 2008, DataMeet `india_pc_2019_simplified` (CC0).
  * 2024: the 2008 map with the 2023 Assam and J&K delimitation, by shijithpk (public domain).
  * The maps follow India's official boundary. Results join to polygons by state, number and name, so seats in
    states that were later split (Bihar/Jharkhand before 2000, undivided Andhra Pradesh in 2009) still draw.
    Every seat from 1977 onwards is drawn.
* Before 1977 there are no boundary maps, hence the dots (see above).

## Rebuild

See `database/build/SOURCES.md`. `database/build/build.sh` normalises the three boundary sets, simplifies them
with mapshaper, writes `web/public/geo/pc_*.topo.json`, builds the schema with `build_db.py`, and dumps it.
