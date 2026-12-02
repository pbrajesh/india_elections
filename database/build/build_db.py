"""Build the `loksabha` Postgres schema from the source datasets.

Usage:
  python build_db.py SOURCES_DIR GEO_DIR CENSUS_DIR "postgresql://user:pass@host/db"

  SOURCES_DIR  clones listed in SOURCES.md
  GEO_DIR      output of build_geo.py + mapshaper (simp_<set>.geojson)
  CENSUS_DIR   folder holding census2011/csv/districts.csv and
               india-census-map/database/district_geo.sql (used only to place
               1951-1971 constituencies, which have no boundary file)

The schema is dropped and rebuilt. Afterwards run pg_dump (see README).
"""
import csv, gzip, json, math, os, re, sqlite3, sys
from collections import defaultdict

import psycopg
from pyproj import Geod
from rapidfuzz import fuzz
from shapely.geometry import shape
from shapely.ops import polylabel, unary_union

from common import STATE_CODES, clean_pc_name, name_key

SRC, GEO, CENSUS, DSN = sys.argv[1:5]
HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS_DB = os.path.join(SRC, 'sameerumralkar__india-lok-sabha-results/data/lok_sabha.db')
AFFIDAVITS = os.path.join(SRC, 'AandK1412__myneta-dashboard/docs/data/candidates.csv')

notes = []  # (topic, note)

# --------------------------------------------------------------------------------------
# Which boundary set each election uses, and which modern states a historic unit covers
# --------------------------------------------------------------------------------------
def boundary_set(year):
    if year <= 1971: return None
    if year <= 2004: return '1976'
    if year <= 2019: return '2008'
    return '2024'

DELIMITATION = {None: 'pre-1976 (1951, 1956, 1961 and 1966 delimitations; no boundary file)',
                '1976': 'Delimitation of 1976 (used 1977-2004)',
                '2008': 'Delimitation of 2008 (used 2009-2019)',
                '2024': 'Delimitation of 2008, with the 2023 Assam and J&K delimitation (used 2024)'}

STATE_GROUP = {
    'Andhra Pradesh': ['Andhra Pradesh', 'Telangana'], 'Telangana': ['Telangana', 'Andhra Pradesh'],
    'Bihar': ['Bihar', 'Jharkhand'], 'Jharkhand': ['Jharkhand', 'Bihar'],
    'Madhya Pradesh': ['Madhya Pradesh', 'Chhattisgarh'], 'Chhattisgarh': ['Chhattisgarh', 'Madhya Pradesh'],
    'Uttar Pradesh': ['Uttar Pradesh', 'Uttarakhand'], 'Uttarakhand': ['Uttarakhand', 'Uttar Pradesh'],
    'Jammu & Kashmir': ['Jammu & Kashmir', 'Ladakh'], 'Ladakh': ['Ladakh', 'Jammu & Kashmir'],
    'Dadra & Nagar Haveli': ['Dadra & Nagar Haveli', 'Dadra & Nagar Haveli and Daman & Diu'],
    'Daman & Diu': ['Daman & Diu', 'Dadra & Nagar Haveli and Daman & Diu'],
    'Dadra & Nagar Haveli and Daman & Diu': ['Dadra & Nagar Haveli and Daman & Diu', 'Dadra & Nagar Haveli', 'Daman & Diu'],
    'Goa, Daman & Diu': ['Goa', 'Daman & Diu', 'Dadra & Nagar Haveli and Daman & Diu'],
    # Pre-1977 units: the modern states their territory falls in
    'Assam': ['Assam', 'Meghalaya', 'Mizoram', 'Nagaland', 'Arunachal Pradesh'],
    'Punjab': ['Punjab', 'Haryana', 'Himachal Pradesh', 'Chandigarh'],
    'Ajmer': ['Rajasthan'], 'Bhopal': ['Madhya Pradesh'], 'Bilaspur': ['Himachal Pradesh'],
    'Bombay': ['Maharashtra', 'Gujarat', 'Karnataka'], 'Coorg': ['Karnataka'],
    'Hyderabad': ['Telangana', 'Andhra Pradesh', 'Maharashtra', 'Karnataka'], 'Kutch': ['Gujarat'],
    'Madhya Bharat': ['Madhya Pradesh'], 'Madras': ['Tamil Nadu', 'Andhra Pradesh', 'Kerala', 'Karnataka'],
    'Mysore': ['Karnataka'], 'PEPSU': ['Punjab', 'Haryana', 'Himachal Pradesh'],
    'Saurashtra': ['Gujarat'], 'Travancore-Cochin': ['Kerala', 'Tamil Nadu'], 'Vindhya Pradesh': ['Madhya Pradesh'],
    'Tamil Nadu': ['Tamil Nadu', 'Puducherry'], 'Karnataka': ['Karnataka'], 'Kerala': ['Kerala'],
    'Maharashtra': ['Maharashtra'], 'Gujarat': ['Gujarat'],
}
def group(state):
    return STATE_GROUP.get(state, [state])

# Hand fixes where the constituency name changed between the result report and the boundary file.
# (year-range, state, result name key) -> boundary name
NAME_FIX = {}

def state_kind(name, code):
    if code.startswith('H'): return 'Former unit'
    return 'UT' if code.startswith('U') else 'State'

# --------------------------------------------------------------------------------------
# Boundaries
# --------------------------------------------------------------------------------------
geod = Geod(ellps='WGS84')
boundaries = []   # dicts
by_set = defaultdict(list)
for bset in ('1976', '2008', '2024'):
    fc = json.load(open(os.path.join(GEO, f'simp_{bset}.geojson')))
    for f in fc['features']:
        p, g = f['properties'], shape(f['geometry'])
        polys = list(getattr(g, 'geoms', [g]))
        biggest = max(polys, key=lambda q: q.area)
        lab = polylabel(biggest, tolerance=0.001)
        c = g.centroid
        minx, miny, maxx, maxy = g.bounds
        area = abs(geod.geometry_area_perimeter(g)[0]) / 1e6
        b = dict(boundary_id=len(boundaries) + 1, boundary_set=bset, state_code=p['st'], state_name=p['state'],
                 pc_no=int(p['pc_no']), pc_name=p['pc_name'], reserved=p.get('reserved'),
                 label_lat=round(lab.y, 6), label_lon=round(lab.x, 6),
                 centroid_lat=round(c.y, 6), centroid_lon=round(c.x, 6),
                 min_lat=round(miny, 6), min_lon=round(minx, 6), max_lat=round(maxy, 6), max_lon=round(maxx, 6),
                 polygon_parts=len(polys), map_area_sq_km=round(area, 2),
                 boundary=json.dumps(f['geometry'], separators=(',', ':')), key=name_key(p['pc_name']))
        boundaries.append(b)
        by_set[bset].append(b)
print('boundaries', len(boundaries))

# --------------------------------------------------------------------------------------
# Results
# --------------------------------------------------------------------------------------
src = sqlite3.connect(RESULTS_DB)
src.row_factory = sqlite3.Row
elections = [dict(r) for r in src.execute('SELECT * FROM elections ORDER BY year')]
consts = [dict(r) for r in src.execute('SELECT * FROM constituencies ORDER BY year, state, pc_no')]
cands = [dict(r) for r in src.execute('SELECT * FROM candidates ORDER BY id')]
parties = [dict(r) for r in src.execute('SELECT * FROM parties')]
for r in src.execute('SELECT note FROM data_notes'):
    notes.append(('results', r[0]))

for s in {c['state'] for c in consts}:
    assert s in STATE_CODES, ('state code missing', s)

def score(a, b):
    return max(fuzz.ratio(a, b), fuzz.token_sort_ratio(a, b), 100 if a.replace(' ', '') == b.replace(' ', '') else 0)

def match_boundary(c):
    """Find the boundary polygon for a result constituency."""
    bset = boundary_set(c['year'])
    states = group(c['state'])
    pool = [b for b in by_set[bset] if b['state_name'] in states]
    key = name_key(clean_pc_name(c['pc_name']))
    # same state and number, name agrees
    same = [b for b in pool if b['state_name'] == c['state'] and b['pc_no'] == c['pc_no']]
    if same and score(key, same[0]['key']) >= 75:
        return same[0], 'number+name'
    best = max(pool, key=lambda b: score(key, b['key']), default=None)
    if best and score(key, best['key']) >= 85:
        return best, 'name'
    # a name with two parts (e.g. "Bhiwani-Mahendragarh"): try the leading part
    if best:
        first = key.split()[0]
        hits = [b for b in pool if b['key'].split()[0] == first]
        if len(hits) == 1 and len(first) >= 4:
            return hits[0], 'name (first word)'
    if same:
        return same[0], 'number only'
    return None, None

# Points for constituencies without a boundary set (1951-1971): a later constituency of the
# same name, else a Census 2011 district of the same name, inside the modern states the unit covers.
districts = []
st2011 = {r[0]: r[1] for r in csv.reader(open(os.path.join(CENSUS, 'census2011/csv/states.csv')))}
d2state = {int(r[0]): st2011[r[1]] for r in csv.reader(open(os.path.join(CENSUS, 'census2011/csv/districts.csv')))}
FIX2011 = {'Jammu and Kashmir': 'Jammu & Kashmir', 'NCT of Delhi': 'Delhi', 'Andaman and Nicobar Islands': 'Andaman & Nicobar Islands',
           'Dadra and Nagar Haveli': 'Dadra & Nagar Haveli', 'Daman and Diu': 'Daman & Diu'}
for line in open(os.path.join(CENSUS, 'india-census-map/database/district_geo.sql')):
    m = re.match(r"INSERT INTO census2011\.district_geo VALUES \((\d+),'((?:[^']|'')*)',[-\d.]+,[-\d.]+,([-\d.]+),([-\d.]+),", line)
    if m:
        st = d2state[int(m[1])]
        st = FIX2011.get(st, st)
        nm = re.sub(r'\(.*?\)', '', m[2].replace("''", "'"))
        districts.append(dict(state_name=st, name=nm, key=name_key(nm), lat=float(m[3]), lon=float(m[4])))
# Telangana districts were in Andhra Pradesh in 2011; the groups above already cover both.
print('census districts for point matching', len(districts))

point_pool = [dict(state_name=b['state_name'], name=b['pc_name'], key=b['key'], lat=b['label_lat'], lon=b['label_lon'],
                   src=f"constituency {b['pc_name']} ({b['boundary_set']} map)")
              for b in sorted(boundaries, key=lambda b: b['boundary_set'])]
point_pool += [dict(d, src=f"district {d['name']} (Census 2011)") for d in districts]

def match_point(c):
    states = set(group(c['state']))
    if c['state'] == 'Madhya Pradesh' and c['year'] <= 1956:   # Vidarbha was part of Madhya Pradesh until 1956
        states |= {'Chhattisgarh', 'Maharashtra'}
    pool = [p for p in point_pool if p['state_name'] in states]
    key = name_key(clean_pc_name(c['pc_name']))
    best = max(pool, key=lambda p: score(key, p['key']), default=None)
    if best and score(key, best['key']) >= 88:
        return best, 'name'
    # multi-part names like "CACHAR LUSHAI HILLS" or "SURGUJA RAIGARH": first word that matches
    for w in key.split():
        if len(w) < 4 or w in ('NORTH', 'SOUTH', 'EAST', 'WEST', 'CENTRAL', 'OUTER', 'INNER', 'CITY', 'HILLS', 'DISTRICT', 'DISTRICTS', 'RESERVED', 'GENERAL', 'CUM'):
            continue
        hits = [p for p in pool if p['key'] == w or (len(w) >= 5 and score(w, p['key']) >= 90)]
        if hits:
            return hits[0], 'name (one word)'
    return None, None

cid_of = {}
unmatched = defaultdict(list)
for i, c in enumerate(consts, start=1):
    c['constituency_id'] = i
    c['cycle'] = next(e['cycle'] for e in elections if e['year'] == c['year'])
    c['boundary_set'] = boundary_set(c['year'])
    c['boundary_id'] = c['geo_match'] = c['point_lat'] = c['point_lon'] = c['point_source'] = None
    if c['boundary_set']:
        b, how = match_boundary(c)
        if b:
            c.update(boundary_id=b['boundary_id'], geo_match=how, point_lat=b['label_lat'], point_lon=b['label_lon'],
                     point_source=f"label point of boundary {b['pc_name']}")
    else:
        p, how = match_point(c)
        if p:
            c.update(geo_match='approximate point: ' + how, point_lat=p['lat'], point_lon=p['lon'], point_source=p['src'])
    if not c['point_lat']:
        unmatched[c['year']].append(f"{c['state']}/{c['pc_no']} {c['pc_name']}")
    cid_of[(c['year'], c['state'], c['pc_no'], c['pc_name'])] = i

# A boundary must not be claimed twice in one election
dupes = defaultdict(list)
for c in consts:
    if c['boundary_id']:
        dupes[(c['year'], c['boundary_id'])].append(c)
for (y, bid), lst in dupes.items():
    if len(lst) > 1:
        # keep the best (number+name first), drop the others
        lst.sort(key=lambda c: ['number+name', 'name', 'name (first word)', 'number only'].index(c['geo_match']))
        for c in lst[1:]:
            unmatched[y].append(f"{c['state']}/{c['pc_no']} {c['pc_name']} (boundary clash)")
            c.update(boundary_id=None, geo_match=None, point_lat=None, point_lon=None, point_source=None)

for y in sorted({c['year'] for c in consts}):
    tot = sum(1 for c in consts if c['year'] == y)
    print(y, 'located', tot - len(unmatched[y]), 'of', tot, unmatched[y][:12])
    if unmatched[y]:
        notes.append(('map', f"{y}: {len(unmatched[y])} of {tot} constituencies could not be placed on the map: " + '; '.join(unmatched[y])))

for c in cands:
    c['constituency_id'] = cid_of[(c['year'], c['state'], c['pc_no'], c['pc_name'])]

# --------------------------------------------------------------------------------------
# Affidavits (MyNeta / ADR transcriptions of the candidates' sworn affidavits), 2004-2024
# --------------------------------------------------------------------------------------
def person_key(s):
    s = s.upper()
    s = re.sub(r'\b(DR|ADV|ADVOCATE|PROF|SHRI|SMT|KUMARI|KU|MR|MRS|MS|ALIAS|URF|ER|CAPT|COL|COLONEL|GEN|LATE|SRI|THIRU|TMT)\b\.?', ' ', s)
    s = re.sub(r'[^A-Z ]', ' ', s)
    return ' '.join(s.split())

aff = list(csv.DictReader(open(AFFIDAVITS, encoding='utf-8')))
cands_by_cid = defaultdict(list)
for c in cands:
    cands_by_cid[c['constituency_id']].append(c)
cons_by_year = defaultdict(list)
for c in consts:
    cons_by_year[c['year']].append(c)

def to_num(v, kind=int):
    v = (v or '').strip()
    if v == '' or v.lower() in ('none', 'nan'): return None
    try: return kind(float(v))
    except ValueError: return None

aff_rows = []
aff_by_const = defaultdict(list)
const_cache = {}
for i, a in enumerate(aff, start=1):
    y = int(a['election_year'])
    row = dict(affidavit_id=i, year=y, state_name=a['state'], constituency_name=a['constituency'],
               seat_category=a['seat_category'] or None, candidate_name=a['name'], party=a['party'] or None,
               criminal_cases=to_num(a['criminal_cases']), education=a['education'] or None, age=to_num(a['age']),
               assets=to_num(a['assets']), liabilities=to_num(a['liabilities']), net_worth=to_num(a['net_worth']),
               is_winner=a['is_winner'] == 'True', is_bye_election=a['is_bye_election'] == 'True',
               constituency_id=None, candidate_id=None, match_score=None)
    aff_rows.append(row)
    if row['is_bye_election']:
        continue
    ck = (y, a['state'], a['constituency'])
    if ck not in const_cache:
        states = set(group(a['state'])) | {a['state']}
        pool = [c for c in cons_by_year[y] if c['state'] in states or a['state'] in group(c['state'])]
        key = name_key(clean_pc_name(a['constituency']))
        best = max(pool, key=lambda c: score(key, name_key(clean_pc_name(c['pc_name']))), default=None)
        ok = best and score(key, name_key(clean_pc_name(best['pc_name']))) >= 80
        const_cache[ck] = best['constituency_id'] if ok else None
    row['constituency_id'] = const_cache[ck]
    if row['constituency_id']:
        aff_by_const[row['constituency_id']].append(row)

# Within each constituency, pair affidavits with result rows by name (party agreement breaks ties).
for cid, rows in aff_by_const.items():
    pairs = []
    for a in rows:
        ak = person_key(a['candidate_name'])
        for c in cands_by_cid[cid]:
            if c['party'] == 'NOTA': continue
            ck = person_key(c['candidate'])
            s = max(fuzz.token_sort_ratio(ak, ck), fuzz.token_set_ratio(ak, ck) - 5,
                    fuzz.ratio(ak.replace(' ', ''), ck.replace(' ', '')))
            ap = (a['party'] or '').upper()
            abbr = bool(re.fullmatch(r'[A-Z().\-]{2,10}', ap))
            if ap and (ap == c['party'] or ap == c['party_raw']):
                s += 8; need = 72        # same party in the same seat: almost surely the same person
            elif abbr:
                need = 90                # both sides give an abbreviation and they differ
            else:
                need = 78                # MyNeta gives the full party name; cannot compare
            if a['is_winner'] and c['won']: s += 4
            if s >= need:
                pairs.append((s, a['affidavit_id'], c['id'], a, c))
    pairs.sort(key=lambda p: -p[0])
    used_a, used_c = set(), set()
    for s, aid, cid2, a, c in pairs:
        if aid in used_a or cid2 in used_c: continue
        used_a.add(aid); used_c.add(cid2)
        a['candidate_id'] = cid2
        a['match_score'] = min(100, round(s))

general = [a for a in aff_rows if not a['is_bye_election']]
for y in sorted({a['year'] for a in general}):
    ys = [a for a in general if a['year'] == y]
    m = sum(1 for a in ys if a['candidate_id'])
    winners = sum(1 for c in cands if c['year'] == y and c['won'])
    wm = len({a['candidate_id'] for a in ys if a['candidate_id']} & {c['id'] for c in cands if c['year'] == y and c['won']})
    print('affidavits', y, len(ys), 'matched', m, f'({100*m/len(ys):.1f}%)', 'winners with affidavit', wm, 'of', winners)
    notes.append(('affidavits', f'{y}: {m} of {len(ys)} affidavits ({100*m/len(ys):.1f}%) linked to a result row; '
                                f'{wm} of {winners} winners have a linked affidavit'))

# --------------------------------------------------------------------------------------
# Write to Postgres
# --------------------------------------------------------------------------------------
schema_sql = open(os.path.join(HERE, 'schema.sql')).read()
with psycopg.connect(DSN, autocommit=False) as db:
    db.execute('DROP SCHEMA IF EXISTS loksabha CASCADE')
    db.execute(schema_sql)

    def copy(table, cols, rows):
        with db.cursor().copy(f"COPY loksabha.{table} ({','.join(cols)}) FROM STDIN") as cp:
            for r in rows:
                cp.write_row([r[k] for k in cols])

    used_states = {c['state'] for c in consts} | {b['state_name'] for b in boundaries}
    copy('states', ['state_code', 'state_name', 'state_kind'],
         [dict(state_code=STATE_CODES[s], state_name=s, state_kind=state_kind(s, STATE_CODES[s])) for s in sorted(used_states)])
    copy('elections', ['year', 'lok_sabha', 'cycle', 'boundary_set', 'delimitation'],
         [dict(e, boundary_set=boundary_set(e['year']), delimitation=DELIMITATION[boundary_set(e['year'])]) for e in elections])
    copy('parties', ['year', 'party', 'party_raw', 'party_name', 'party_type', 'family'],
         [dict(p, party_name=p['name']) for p in parties])
    copy('pc_boundaries', ['boundary_id', 'boundary_set', 'state_code', 'state_name', 'pc_no', 'pc_name', 'reserved',
                           'label_lat', 'label_lon', 'centroid_lat', 'centroid_lon', 'min_lat', 'min_lon', 'max_lat',
                           'max_lon', 'polygon_parts', 'map_area_sq_km', 'boundary'], boundaries)
    copy('constituencies', ['constituency_id', 'year', 'cycle', 'state_code', 'state_name', 'state_raw', 'pc_no', 'pc_name',
                            'reserved', 'seats', 'electors', 'voters', 'valid_votes', 'turnout', 'boundary_set',
                            'boundary_id', 'geo_match', 'point_lat', 'point_lon', 'point_source', 'source_url'],
         [dict(c, state_code=STATE_CODES[c['state']], state_name=c['state'], source_url=c['source']) for c in consts])
    copy('candidates', ['candidate_id', 'constituency_id', 'year', 'candidate_name', 'sex', 'age', 'category', 'party',
                        'party_raw', 'party_family', 'votes', 'postal_votes', 'vote_share', 'rank', 'won', 'uncontested'],
         [dict(c, candidate_id=c['id'], candidate_name=c['candidate'], postal_votes=c['postal'],
               won=bool(c['won']), uncontested=bool(c['uncontested'])) for c in cands])
    copy('affidavits', ['affidavit_id', 'year', 'state_name', 'constituency_name', 'seat_category', 'candidate_name',
                        'party', 'criminal_cases', 'education', 'age', 'assets', 'liabilities', 'net_worth', 'is_winner',
                        'is_bye_election', 'constituency_id', 'candidate_id', 'match_score'], aff_rows)
    copy('data_notes', ['topic', 'note'], [dict(topic=t, note=n) for t, n in notes])
    db.execute(open(os.path.join(HERE, 'views.sql')).read())
    db.execute('ANALYZE')
    db.commit()
print('done')
