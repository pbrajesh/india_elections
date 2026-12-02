import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { query, pool } from './db.js';

const app = express();
app.use(cors());

// Results never change while the API runs: cache every read.
const cache = new Map();
const cached = (key, fn) => {
  if (!cache.has(key)) cache.set(key, fn().catch(err => { cache.delete(key); throw err; }));
  return cache.get(key);
};
const wrap = fn => (req, res, next) =>
  Promise.resolve(fn(req, res)).then(data => (data === undefined ? res.status(404).json({ error: 'not found' }) : res.json(data))).catch(next);
const intParam = (v, name) => {
  const n = Number(v);
  if (!Number.isInteger(n)) { const e = new Error(`${name} must be a whole number`); e.status = 400; throw e; }
  return n;
};

app.get('/api/health', wrap(async () => {
  const [r] = await query(`SELECT current_database() AS database, now() AS time,
                                  (SELECT count(*)::int FROM loksabha.candidates) AS candidates`);
  return { ok: true, ...r };
}));

// Elections, states and the main parties: everything the filters need.
app.get('/api/meta', wrap(() => cached('meta', async () => {
  const elections = await query(`
    SELECT e.year, e.lok_sabha, e.boundary_set, e.delimitation, s.seats, s.candidates, s.turnout
    FROM loksabha.elections e JOIN loksabha.v_election_summary s USING (year)
    ORDER BY e.year DESC`);
  const states = await query(`
    SELECT k.cycle AS year, k.state_code, k.state_name, count(*)::int AS seats
    FROM loksabha.constituencies k GROUP BY 1, 2, 3 ORDER BY 1, 3`);
  const parties = await query(`
    SELECT p.party, max(pn.party_name) AS party_name, max(p.family) AS family, sum(p.won)::int AS seats_all_time
    FROM loksabha.v_party_national p
    LEFT JOIN LATERAL (SELECT party_name FROM loksabha.parties x WHERE x.party = p.party AND x.party_name IS NOT NULL
                       ORDER BY x.year DESC LIMIT 1) pn ON true
    GROUP BY p.party HAVING sum(p.won) > 0 ORDER BY 4 DESC`);
  const affidavitYears = (await query(`SELECT DISTINCT year FROM loksabha.affidavits ORDER BY 1 DESC`)).map(r => r.year);
  return { elections, states, parties, affidavitYears };
})));

// Every constituency of one general election with winner, runner-up, margin and the winner's affidavit.
app.get('/api/results/:year', wrap(req => {
  const year = intParam(req.params.year, 'year');
  return cached('results' + year, () => query(`
    SELECT r.constituency_id, r.year, r.state_code, r.state_name, r.pc_no, r.pc_name, r.reserved, r.seats,
           r.electors, r.voters, r.turnout::float8, r.contestants, r.nota_votes,
           r.winner_id, r.winner, r.winner_party, r.winner_family, r.winner_votes, r.winner_share::float8, r.uncontested,
           r.runner_up, r.runner_up_party, r.runner_up_votes, r.runner_up_share::float8, r.margin_votes, r.margin_pct::float8,
           b.boundary_set, b.state_code || '-' || b.pc_no AS geo_key,
           r.point_lat::float8 AS lat, r.point_lon::float8 AS lon,
           a.criminal_cases AS winner_criminal_cases, a.assets AS winner_assets, a.education AS winner_education
    FROM loksabha.v_constituency_results r
    LEFT JOIN loksabha.pc_boundaries b USING (boundary_id)
    LEFT JOIN loksabha.affidavits a ON a.candidate_id = r.winner_id
    WHERE r.cycle = $1
    ORDER BY r.state_name, r.pc_no`, [year]));
}));

// Party seats and vote share for one election, nationally or in one state.
app.get('/api/parties/:year', wrap(req => {
  const year = intParam(req.params.year, 'year');
  const state = req.query.state ? String(req.query.state) : null;
  return cached(`parties${year}-${state}`, () => state
    ? query(`SELECT party, family, contested, won, votes, vote_share::float8 FROM loksabha.v_party_state
             WHERE year = $1 AND state_code = $2 ORDER BY won DESC, votes DESC`, [year, state])
    : query(`SELECT party, family, contested, won, votes, vote_share::float8, seat_share::float8
             FROM loksabha.v_party_national WHERE year = $1 ORDER BY won DESC, votes DESC`, [year]));
}));

// One party's vote share and rank in every constituency of one election.
app.get('/api/party-share/:year/:party', wrap(req => {
  const year = intParam(req.params.year, 'year');
  const party = String(req.params.party);
  return cached(`share${year}-${party}`, () => query(`
    SELECT c.constituency_id, max(c.vote_share)::float8 AS vote_share, min(c.rank) AS rank, bool_or(c.won) AS won
    FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id)
    WHERE k.cycle = $1 AND c.party = $2 GROUP BY c.constituency_id`, [year, party]));
}));

// Seats per party in every election (for the trend chart), optionally for one party.
app.get('/api/trends', wrap(req => {
  const party = req.query.party ? String(req.query.party) : null;
  return cached('trends' + party, () => query(`
    SELECT year, party, won, vote_share::float8 FROM loksabha.v_party_national
    WHERE ($1::text IS NULL AND won >= 10) OR party = $1 ORDER BY year, won DESC`, [party]));
}));

// One constituency: all candidates with their affidavit, plus the seat's results in other elections.
app.get('/api/constituencies/:id', wrap(async req => {
  const id = intParam(req.params.id, 'id');
  const [c] = await query(`
    SELECT r.*, r.turnout::float8 AS turnout, r.winner_share::float8 AS winner_share, r.margin_pct::float8 AS margin_pct,
           k.state_raw, k.geo_match, k.point_source, k.source_url, e.lok_sabha, e.delimitation,
           b.pc_name AS map_name, b.boundary_set, b.map_area_sq_km::float8,
           b.label_lat::float8, b.label_lon::float8, b.min_lat::float8, b.min_lon::float8, b.max_lat::float8, b.max_lon::float8
    FROM loksabha.v_constituency_results r
    JOIN loksabha.constituencies k USING (constituency_id)
    JOIN loksabha.elections e ON e.year = k.year
    LEFT JOIN loksabha.pc_boundaries b ON b.boundary_id = k.boundary_id
    WHERE r.constituency_id = $1`, [id]);
  if (!c) return undefined;
  c.candidates = await query(`
    SELECT c.candidate_id, c.candidate_name, c.sex, coalesce(a.age, c.age) AS age, c.category, c.party, c.votes,
           c.postal_votes, c.vote_share::float8, c.rank, c.won, c.uncontested, p.party_name,
           a.affidavit_id, a.education, a.criminal_cases, a.assets, a.liabilities, a.net_worth
    FROM loksabha.candidates c
    LEFT JOIN loksabha.affidavits a ON a.candidate_id = c.candidate_id
    LEFT JOIN loksabha.parties p ON p.year = c.year AND p.party_raw = c.party_raw
    WHERE c.constituency_id = $1 ORDER BY c.rank`, [id]);
  // Same seat in other elections: same state and the same name, ignoring case and (SC)/(ST).
  c.history = await query(`
    SELECT r.constituency_id, r.cycle AS year, r.pc_name, r.winner, r.winner_party, r.winner_share::float8,
           r.margin_pct::float8, r.turnout::float8
    FROM loksabha.v_constituency_results r
    WHERE r.state_code = $1
      AND upper(regexp_replace(r.pc_name, '\\s*\\((SC|ST)\\)\\s*$', '', 'i')) = upper(regexp_replace($2, '\\s*\\((SC|ST)\\)\\s*$', '', 'i'))
    ORDER BY r.cycle`, [c.state_code, c.pc_name]);
  return c;
}));

// Find candidates by name (any election).
app.get('/api/search', wrap(req => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 3) return [];
  return query(`
    SELECT c.candidate_id, c.candidate_name, c.party, c.year, c.won, c.votes, k.constituency_id, k.cycle, k.state_name, k.pc_name
    FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id)
    WHERE c.candidate_name ILIKE '%' || $1 || '%' OR k.pc_name ILIKE '%' || $1 || '%'
    ORDER BY c.won DESC, c.year DESC, c.votes DESC LIMIT 50`, [q.replace(/[%_\\]/g, m => '\\' + m)]);
}));

// Affidavit summary per party for one election (2004-2024), nationally or for one state.
app.get('/api/affidavits/:year', wrap(req => {
  const year = intParam(req.params.year, 'year');
  const state = req.query.state ? String(req.query.state) : null;
  return cached(`aff${year}-${state}`, () => query(`
    SELECT coalesce(c.party, 'All') AS party,
           count(*)::int AS candidates,
           count(*) FILTER (WHERE c.won)::int AS winners,
           count(*) FILTER (WHERE a.criminal_cases > 0)::int AS with_cases,
           count(*) FILTER (WHERE c.won AND a.criminal_cases > 0)::int AS winners_with_cases,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY a.assets) AS median_assets,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY a.assets) FILTER (WHERE c.won) AS median_assets_winners,
           count(a.assets)::int AS with_assets
    FROM loksabha.affidavits a
    JOIN loksabha.candidates c ON c.candidate_id = a.candidate_id
    JOIN loksabha.constituencies k ON k.constituency_id = c.constituency_id
    WHERE k.cycle = $1 AND ($2::text IS NULL OR k.state_code = $2)
    GROUP BY GROUPING SETS ((c.party), ())
    HAVING count(*) FILTER (WHERE c.won) > 0 OR c.party IS NULL
    ORDER BY (c.party IS NOT NULL), winners DESC`, [year, state]));
}));

// Boundaries straight from Postgres, as GeoJSON (the web app uses the bundled TopoJSON instead).
app.get('/api/geo/:set.geojson', wrap(req => {
  const set = String(req.params.set);
  if (!['1976', '2008', '2024'].includes(set)) return undefined;
  return cached('geo' + set, async () => {
    const rows = await query(`
      SELECT boundary_id, state_code, state_name, pc_no, pc_name, label_lat::float8, label_lon::float8, boundary
      FROM loksabha.pc_boundaries WHERE boundary_set = $1 ORDER BY state_code, pc_no`, [set]);
    return { type: 'FeatureCollection', features: rows.map(({ boundary, ...p }) => ({ type: 'Feature', properties: p, geometry: boundary })) };
  });
}));

app.get('/api/notes', wrap(() => query(`SELECT topic, note FROM loksabha.data_notes ORDER BY note_id`)));

// Serve the built Angular app, if present (npm run build in ../web).
const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, '../../web/dist/india-elections-map/browser');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.message });
});

const port = Number(process.env.PORT ?? 3000);
pool.query('SELECT 1 FROM loksabha.elections LIMIT 1')
  .then(() => console.log('Connected to Postgres.'))
  .catch(err => console.error('Cannot read loksabha.elections. Check .env and that the dump is loaded:', err.message));
app.listen(port, () => console.log(`API on http://localhost:${port}`));
