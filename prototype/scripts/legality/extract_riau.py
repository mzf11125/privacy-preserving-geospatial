# Extract the Riau subset (PROVINCE == "Riau") of the Greenpeace Indonesia Oil Palm Concessions Map Nov 2020
# into one GeoJSON FeatureCollection. The input is UNTRUSTED data: it is only parsed by pyshp, never executed.
# No geometry is simplified, snapped or edited. Properties are copied verbatim (whitespace trimmed only).
# Usage: nice -n 10 .venv-legality/bin/python -I prototype/scripts/legality/extract_riau.py <shp-dir> <out.geojson>
import sys, json, hashlib, shapefile
d, out = sys.argv[1], sys.argv[2]
r = shapefile.Reader(d + '/Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020', encoding='utf-8', encodingErrors='replace')
names = [f[0] for f in r.fields[1:]]
KEEP = ['PROVINCE', 'DISTRICT', 'LEGAL_STAT', 'HGU', 'IUP', 'PELEPASAN', 'IJIN_LOKAS', 'PO_COM', 'PO_GROUP', 'SOURCES', 'LIC_PROCES', 'commodity', 'HECTARES']
feats = []
for i, (rec, shp) in enumerate(zip(r.iterRecords(), r.iterShapes())):
    o = dict(zip(names, rec))
    if (o['PROVINCE'] or '').strip() != 'Riau':
        continue
    props = {k: (o[k].strip() if isinstance(o[k], str) else o[k]) for k in KEEP}
    props['src_index'] = i  # row index in the source shapefile
    feats.append({'type': 'Feature', 'id': 'conc-%d' % i, 'properties': props, 'geometry': shp.__geo_interface__})
fc = {'type': 'FeatureCollection', 'name': 'greenpeace_concessions_riau', 'features': feats}
with open(out, 'w') as f:
    json.dump(fc, f, separators=(',', ':'), ensure_ascii=False)
print('features', len(feats))
print('sha256', hashlib.sha256(open(out, 'rb').read()).hexdigest())
