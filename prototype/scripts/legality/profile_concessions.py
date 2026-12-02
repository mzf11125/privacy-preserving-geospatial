# Profile the Greenpeace Indonesia oil palm concessions shapefile (UNTRUSTED input, read only, no code from it is run).
# Usage: nice -n 10 .venv-legality/bin/python -I prototype/scripts/legality/profile_concessions.py <dir>
import sys, collections, json, shapefile
d = sys.argv[1]
r = shapefile.Reader(d + '/Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020', encoding='utf-8', encodingErrors='replace')
names = [f[0] for f in r.fields[1:]]
n = len(r)
print('features', n, 'shapeTypeName', r.shapeTypeName, 'bbox', r.bbox)
prov = collections.Counter(); legal = collections.Counter(); null_geom = 0
for rec, shp in zip(r.iterRecords(), r.iterShapes()):
    o = dict(zip(names, rec))
    prov[o['PROVINCE']] += 1; legal[o['LEGAL_STAT']] += 1
    if shp.shapeType == 0: null_geom += 1
print('null geometry', null_geom)
print('PROVINCE', json.dumps(prov.most_common(), ensure_ascii=False))
print('LEGAL_STAT', json.dumps(legal.most_common(), ensure_ascii=False))
