"""Normalise the three Lok Sabha constituency boundary sets into GeoJSON with common properties.

Usage: python -I build_geo.py SOURCES_DIR WORK_DIR

SOURCES_DIR must hold the clones listed in database/build/SOURCES.md:
  datameet__maps/                       (github.com/datameet/maps)
  shijithpk__2024_maps_supplement/      (github.com/shijithpk/2024_maps_supplement)
Writes WORK_DIR/raw_1976.geojson, raw_2008.geojson, raw_2024.geojson.
"""
import glob, json, os, sys
import shapefile
from shapely.geometry import shape, mapping
from shapely.validation import make_valid

from common import canonical_geo_state, clean_pc_name, STATE_CODES

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def fix(geom):
    g = shape(geom)
    if not g.is_valid:
        try:
            g = make_valid(g)
        except Exception:
            g = g.buffer(0)
    if g.geom_type == 'GeometryCollection':
        from shapely.geometry import MultiPolygon
        polys = []
        for p in g.geoms:
            if p.geom_type == 'Polygon': polys.append(p)
            elif p.geom_type == 'MultiPolygon': polys.extend(p.geoms)
        g = MultiPolygon(polys)
    return mapping(g)


def feat(set_, state, pc_no, pc_name, reserved, geom):
    return {'type': 'Feature',
            'properties': {'set': set_, 'st': STATE_CODES[state], 'state': state, 'pc_no': int(pc_no),
                           'pc_name': pc_name, 'reserved': reserved},
            'geometry': fix(geom)}


def dump(name, feats):
    seen = set()
    for f in feats:
        k = (f['properties']['state'], f['properties']['pc_no'])
        assert k not in seen, ('duplicate', name, k)
        seen.add(k)
    with open(os.path.join(out, f'raw_{name}.geojson'), 'w') as fh:
        json.dump({'type': 'FeatureCollection', 'features': feats}, fh)
    print(name, len(feats), 'features')


# 1. 1976 delimitation (used 1977-2004): ECI GIS layers, one shapefile per state.
feats = []
for shp in sorted(glob.glob(os.path.join(src, 'datameet__maps/eci/PC_Data/States/*/*_PC.shp'))):
    r = shapefile.Reader(shp, encoding='latin-1')
    for sr in r.iterShapeRecords():
        rec = sr.record
        state = canonical_geo_state(rec['ST_NAME'])
        res = (rec['PC_TYPE'] or 'GEN').strip().upper() or 'GEN'
        feats.append(feat('1976', state, rec['PC_NO'], clean_pc_name(rec['PC_NAME']), res,
                          sr.shape.__geo_interface__))
dump('1976', feats)

# 2. 2008 delimitation (used 2009-2019): DataMeet india_pc_2019_simplified (CC0).
g = json.load(open(os.path.join(src, 'datameet__maps/parliamentary-constituencies/india_pc_2019_simplified.geojson')))
feats = [feat('2008', canonical_geo_state(f['properties']['st_name']), f['properties']['pc_no'],
              clean_pc_name(f['properties']['pc_name']), (f['properties']['pc_category'] or 'GEN').upper(),
              f['geometry']) for f in g['features']]
# Fix a mislabelled feature: seat 30 in Maharashtra is Mumbai South Central (31 is Mumbai South).
for f in feats:
    p = f['properties']
    if p['state'] == 'Maharashtra' and p['pc_no'] == 30:
        p['pc_name'] = 'Mumbai South Central'
dump('2008', feats)

# 3. 2024 map: 2008 delimitation with the 2023 Assam and J&K delimitation (shijithpk, public domain).
g = json.load(open(os.path.join(src, 'shijithpk__2024_maps_supplement/india_ls_seats_543.geojson')))
feats = [feat('2024', canonical_geo_state(f['properties']['state_ut_name']), f['properties']['ls_seat_code'],
              clean_pc_name(f['properties']['ls_seat_name']), None, f['geometry']) for f in g['features']]
dump('2024', feats)
