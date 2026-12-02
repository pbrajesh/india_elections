-- Lok Sabha general elections 1951-2024: results, constituency boundaries, candidate affidavits.
CREATE SCHEMA loksabha;
COMMENT ON SCHEMA loksabha IS 'Lok Sabha general election results 1951-2024 (ECI statistical reports), constituency boundaries for the 1976 and 2008 delimitations, and candidate affidavit declarations 2004-2024 (MyNeta/ADR).';

CREATE TABLE loksabha.states (
  state_code  text PRIMARY KEY,          -- ECI code (S01..S29, U01..U09); H01.. for units that no longer exist
  state_name  text NOT NULL UNIQUE,
  state_kind  text NOT NULL              -- State / UT / Former unit
);

CREATE TABLE loksabha.elections (
  year         integer PRIMARY KEY,      -- year of poll as ECI labels the report (1985 and 1992 are deferred polls)
  lok_sabha    integer NOT NULL,         -- 1st .. 18th Lok Sabha
  cycle        integer NOT NULL,         -- general election it belongs to (1985 -> 1984, 1992 -> 1991)
  boundary_set text,                     -- which pc_boundaries set draws this election (NULL before 1977)
  delimitation text NOT NULL
);

CREATE TABLE loksabha.parties (
  year        integer NOT NULL REFERENCES loksabha.elections,
  party       text NOT NULL,             -- normalised abbreviation, used in candidates.party
  party_raw   text NOT NULL,             -- abbreviation as printed by ECI that year
  party_name  text,
  party_type  text,                      -- National / State / Registered (unrecognised) / Independent
  family      text,                      -- lineage used for long-run trends (Congress, BJS / BJP, Janata parivar, Left ...)
  PRIMARY KEY (year, party_raw)
);

CREATE TABLE loksabha.pc_boundaries (
  boundary_id    integer PRIMARY KEY,
  boundary_set   text NOT NULL,          -- '1976' (used 1977-2004), '2008' (2009-2019), '2024' (2024)
  state_code     text NOT NULL REFERENCES loksabha.states,
  state_name     text NOT NULL,
  pc_no          integer NOT NULL,
  pc_name        text NOT NULL,
  reserved       text,                   -- GEN / SC / ST where the boundary file says
  label_lat      numeric(9,6) NOT NULL,  -- point guaranteed inside the constituency (markers, labels)
  label_lon      numeric(9,6) NOT NULL,
  centroid_lat   numeric(9,6) NOT NULL,  -- geometric centroid (can fall outside odd shapes)
  centroid_lon   numeric(9,6) NOT NULL,
  min_lat numeric(9,6), min_lon numeric(9,6), max_lat numeric(9,6), max_lon numeric(9,6),
  polygon_parts  integer,
  map_area_sq_km numeric(12,2),
  boundary       jsonb NOT NULL,         -- GeoJSON geometry, WGS84, simplified for web use
  UNIQUE (boundary_set, state_code, pc_no)
);

CREATE TABLE loksabha.constituencies (
  constituency_id integer PRIMARY KEY,   -- one row per seat per election
  year         integer NOT NULL REFERENCES loksabha.elections,
  cycle        integer NOT NULL,
  state_code   text NOT NULL REFERENCES loksabha.states,
  state_name   text NOT NULL,            -- state / UT as it existed then (Bombay, Madras, PEPSU ...)
  state_raw    text NOT NULL,            -- as printed by ECI
  pc_no        integer NOT NULL,
  pc_name      text NOT NULL,
  reserved     text,                     -- GEN / SC / ST
  seats        integer NOT NULL,         -- 2 or 3 for the multi-member seats of 1951 and 1957
  electors     bigint,
  voters       bigint,
  valid_votes  bigint,
  turnout      numeric(6,2),             -- voters / electors, %
  boundary_set text,
  boundary_id  integer REFERENCES loksabha.pc_boundaries,  -- polygon this seat is drawn with (1977 onwards)
  geo_match    text,                     -- how the polygon or point was found
  point_lat    numeric(9,6),             -- marker position; for 1951-1971 an approximate point
  point_lon    numeric(9,6),
  point_source text,
  source_url   text,                     -- ECI statistical report
  UNIQUE (year, state_name, pc_no, pc_name)
);
CREATE INDEX ON loksabha.constituencies (cycle, state_code);
CREATE INDEX ON loksabha.constituencies (boundary_id);

CREATE TABLE loksabha.candidates (
  candidate_id    integer PRIMARY KEY,
  constituency_id integer NOT NULL REFERENCES loksabha.constituencies,
  year         integer NOT NULL,
  candidate_name text NOT NULL,
  sex          text,
  age          integer,
  category     text,                     -- GEN / SC / ST (from 1977 reports onwards, where printed)
  party        text NOT NULL,            -- normalised abbreviation; IND = independent; NOTA from 2014
  party_raw    text NOT NULL,
  party_family text NOT NULL,
  votes        bigint NOT NULL,
  postal_votes bigint,
  vote_share   numeric(7,4),             -- % of valid votes in the constituency (NOTA excluded from the base)
  rank         integer NOT NULL,
  won          boolean NOT NULL,
  uncontested  boolean NOT NULL DEFAULT false
);
CREATE INDEX ON loksabha.candidates (constituency_id);
CREATE INDEX ON loksabha.candidates (year, party);
CREATE INDEX ON loksabha.candidates (year) WHERE won;

CREATE TABLE loksabha.affidavits (
  affidavit_id    integer PRIMARY KEY,
  year            integer NOT NULL,
  state_name      text NOT NULL,
  constituency_name text NOT NULL,
  seat_category   text,
  candidate_name  text NOT NULL,
  party           text,
  criminal_cases  integer,               -- cases pending as declared (not convictions)
  education       text,
  age             integer,
  assets          bigint,                -- total declared assets, rupees (NULL = not given; 0 = declared Nil)
  liabilities     bigint,                -- rupees
  net_worth       bigint,                -- assets - liabilities
  is_winner       boolean NOT NULL,
  is_bye_election boolean NOT NULL,      -- bye-elections listed on the same MyNeta site; not linked to results
  constituency_id integer REFERENCES loksabha.constituencies,
  candidate_id    integer REFERENCES loksabha.candidates,   -- matched result row (NULL if no confident match)
  match_score     integer                -- name match score 72-100
);
CREATE INDEX ON loksabha.affidavits (candidate_id);
CREATE INDEX ON loksabha.affidavits (constituency_id);

CREATE TABLE loksabha.data_notes (
  note_id serial PRIMARY KEY,
  topic   text NOT NULL,
  note    text NOT NULL
);
