-- One row per constituency per election with winner, runner-up and margin.
CREATE VIEW loksabha.v_constituency_results AS
WITH ranked AS (
  SELECT c.*, row_number() OVER (PARTITION BY c.constituency_id ORDER BY c.won DESC, c.votes DESC) AS pos
  FROM loksabha.candidates c WHERE c.party <> 'NOTA')
SELECT k.constituency_id, k.year, k.cycle, k.state_code, k.state_name, k.pc_no, k.pc_name, k.reserved, k.seats,
       k.electors, k.voters, k.valid_votes, k.turnout, k.boundary_id, k.point_lat, k.point_lon,
       w.candidate_id AS winner_id, w.candidate_name AS winner, w.party AS winner_party, w.party_family AS winner_family,
       w.votes AS winner_votes, w.vote_share AS winner_share, w.uncontested,
       r.candidate_name AS runner_up, r.party AS runner_up_party, r.votes AS runner_up_votes, r.vote_share AS runner_up_share,
       CASE WHEN k.seats = 1 THEN w.votes - r.votes END AS margin_votes,
       CASE WHEN k.seats = 1 THEN round(w.vote_share - r.vote_share, 2) END AS margin_pct,
       (SELECT count(*) FROM loksabha.candidates x WHERE x.constituency_id = k.constituency_id AND x.party <> 'NOTA')::int AS contestants,
       (SELECT votes FROM loksabha.candidates x WHERE x.constituency_id = k.constituency_id AND x.party = 'NOTA') AS nota_votes
FROM loksabha.constituencies k
LEFT JOIN ranked w ON w.constituency_id = k.constituency_id AND w.pos = 1
LEFT JOIN ranked r ON r.constituency_id = k.constituency_id AND r.pos = k.seats + 1;
COMMENT ON VIEW loksabha.v_constituency_results IS 'Winner (first winner for multi-member seats), runner-up (best loser) and margin per constituency per election.';

-- Seats and votes per party per general election (deferred polls of 1985/1992 rolled into 1984/1991).
CREATE VIEW loksabha.v_party_national AS
WITH t AS (SELECT k.cycle, sum(c.votes) FILTER (WHERE c.party <> 'NOTA') AS v, sum(c.won::int) AS s
           FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id) GROUP BY k.cycle)
SELECT k.cycle AS year, c.party, max(c.party_family) AS family, count(*)::int AS contested,
       sum(c.won::int)::int AS won, sum(c.votes) AS votes,
       round(100.0 * sum(c.votes) / t.v, 2) AS vote_share, round(100.0 * sum(c.won::int) / t.s, 2) AS seat_share
FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id) JOIN t USING (cycle)
WHERE c.party <> 'NOTA'
GROUP BY k.cycle, c.party, t.v, t.s;

CREATE VIEW loksabha.v_party_state AS
WITH t AS (SELECT k.cycle, k.state_code, sum(c.votes) FILTER (WHERE c.party <> 'NOTA') AS v, sum(c.won::int) AS s
           FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id) GROUP BY k.cycle, k.state_code)
SELECT k.cycle AS year, k.state_code, max(k.state_name) AS state_name, c.party, max(c.party_family) AS family,
       count(*)::int AS contested, sum(c.won::int)::int AS won, t.s::int AS state_seats, sum(c.votes) AS votes,
       round(100.0 * sum(c.votes) / nullif(t.v, 0), 2) AS vote_share
FROM loksabha.candidates c JOIN loksabha.constituencies k USING (constituency_id) JOIN t USING (cycle, state_code)
WHERE c.party <> 'NOTA'
GROUP BY k.cycle, k.state_code, c.party, t.v, t.s;

CREATE VIEW loksabha.v_election_summary AS
SELECT k.cycle AS year, min(e.lok_sabha) AS lok_sabha, sum(k.seats)::int AS seats, count(*)::int AS constituencies,
       (SELECT count(*) FROM loksabha.candidates c JOIN loksabha.constituencies x USING (constituency_id)
         WHERE x.cycle = k.cycle AND c.party <> 'NOTA')::int AS candidates,
       sum(k.electors) AS electors, sum(k.voters) AS voters, sum(k.valid_votes) AS valid_votes,
       round(100.0 * sum(k.voters) FILTER (WHERE k.electors IS NOT NULL)
             / sum(k.electors) FILTER (WHERE k.voters IS NOT NULL), 2) AS turnout
FROM loksabha.constituencies k JOIN loksabha.elections e USING (year)
GROUP BY k.cycle;

-- Candidates with their affidavit declaration (2004-2024).
CREATE VIEW loksabha.v_candidate_profile AS
SELECT c.candidate_id, c.year, k.state_name, k.pc_no, k.pc_name, c.candidate_name, c.party, c.votes, c.vote_share,
       c.rank, c.won, c.sex, coalesce(a.age, c.age) AS age,
       a.affidavit_id, a.education, a.criminal_cases, a.assets, a.liabilities, a.net_worth
FROM loksabha.candidates c
JOIN loksabha.constituencies k USING (constituency_id)
LEFT JOIN loksabha.affidavits a ON a.candidate_id = c.candidate_id;
