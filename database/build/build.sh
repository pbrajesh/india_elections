#!/usr/bin/env bash
# Rebuild everything: boundaries, Postgres schema, dump, web topojson.
#   SOURCES=/path/to/clones WORK=/tmp/work CENSUS=/path/to/census/files DSN=postgresql://... ./build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$HERE/../.."
PY=${PY:-python3}
MAPSHAPER=${MAPSHAPER:-npx -y mapshaper@0.6}
mkdir -p "$WORK"
$PY "$HERE/build_geo.py" "$SOURCES" "$WORK"
for s in 1976 2008 2024; do
  pct=25%; [ $s = 2008 ] && pct=50%   # the 2008 file is already simplified at source
  $MAPSHAPER -i "$WORK/raw_$s.geojson" -clean -simplify $pct weighted keep-shapes -clean \
    -o "$WORK/simp_$s.geojson" precision=0.0001
  $MAPSHAPER -i "$WORK/simp_$s.geojson" name=pcs -dissolve st copy-fields=state + name=states \
    -target pcs,states -o "$REPO/web/public/geo/pc_$s.topo.json" format=topojson combine-layers quantization=1e5
done
$PY "$HERE/build_db.py" "$SOURCES" "$WORK" "$CENSUS" "$DSN"
pg_dump "$DSN" -n loksabha --no-owner --no-privileges -f "$REPO/database/loksabha_dump.sql"
