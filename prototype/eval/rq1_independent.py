#!/usr/bin/env python3
"""EVAL-B RQ1 independent check. Second implementation of the verdict predicate with shapely (GEOS) + pyproj geodesic area,
written from the rule description (thresholds, MIN_OVERLAP 0.0001 ha, severities), NOT from the engine's source.
Inputs : data/corpus/corpus.geojson, results/eval/random-plots.geojson, data/layers/*.geojson, results/eval/engine-verdicts.json
Output : results/eval/rq1.json
Run    : eval/.venv/bin/python -I eval/rq1_independent.py
"""
import json, math, pathlib, collections
from shapely.geometry import shape, Polygon
from shapely.ops import unary_union
from shapely.strtree import STRtree
from shapely.validation import explain_validity
from pyproj import Geod

ROOT = pathlib.Path(__file__).resolve().parent.parent
GEOD = Geod(ellps='WGS84')
INDO = (94.5, -11.5, 141.5, 6.5)
MIN_OVERLAP_HA = 0.0001
import os
def load(p): return json.load(open(ROOT / p))['features']
# Paths can be overridden (env) so the FIXED original plots and a layer set can be run without overwriting the committed ZK-era results.
CORPUS = os.environ.get('RQ1_CORPUS', 'data/corpus/corpus.geojson')
RANDOM = os.environ.get('RQ1_RANDOM', 'results/eval/random-plots.geojson')
ENGINE = os.environ.get('RQ1_ENGINE', 'results/eval/engine-verdicts.json')
LAYERS = os.environ.get('RQ1_LAYERS', 'data/layers')
OUT = os.environ.get('RQ1_OUT', 'results/eval/rq1.json')
corpus = load(CORPUS)
rand = load(RANDOM)
eng = json.load(open(ROOT / ENGINE))
GRID = eng['grid']

def ha(g): return abs(GEOD.geometry_area_perimeter(g)[0]) / 10000.0

class Layer:
    def __init__(self, name):
        feats = load(f'{LAYERS}/{name}.geojson')
        self.geoms = [shape(f['geometry']) for f in feats]
        self.tree = STRtree(self.geoms)
    def hits(self, g):
        return [self.geoms[i] for i in self.tree.query(g, predicate='intersects')]
L = {k: Layer(v) for k, v in {'loss': 'layer_loss', 'base': 'layer_forest_baseline', 'prot': 'layer_protected'}.items()}

_cache = {}
def overlay(pid, g):
    """geometry-only quantities, independent of thresholds"""
    if pid in _cache: return _cache[pid]
    out = {}
    lh = L['loss'].hits(g)
    ov = 0.0
    if lh:
        u = unary_union([x.buffer(0) if not x.is_valid else x for x in lh])
        inter = g.intersection(u)
        ov = ha(inter) if not inter.is_empty else 0.0
    out['loss_ha'] = ov
    bp = 0.0
    for name in ('base', 'prot'):
        hs = L[name].hits(g)
        if hs:
            u = unary_union([x.buffer(0) if not x.is_valid else x for x in hs])
            inter = g.intersection(u)
            a = ha(inter) if not inter.is_empty else 0.0
            bp = max(bp, a)
    out['protbase_ha'] = bp
    _cache[pid] = out
    return out

def geom_checks(geometry):
    """returns list of FAIL/REVIEW rule codes for plot geometry alone, or None if usable"""
    if not geometry or geometry.get('type') not in ('Polygon', 'MultiPolygon'): return ['missing_geometry']
    polys = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
    rings = [r for p in polys for r in p]
    for r in rings:
        if len(r) < 4 or r[0] != r[-1]: return ['invalid_geometry']
    pos = [p for r in rings for p in r]
    if any(abs(y) > 90 or abs(x) > 180 for x, y in pos):
        sw = all(abs(x) <= 90 and abs(y) <= 180 and INDO[0] <= y <= INDO[2] and INDO[1] <= x <= INDO[3] for x, y in pos)
        return ['swapped_lat_lng' if sw else 'coordinate_out_of_range']
    for p in polys:
        if len({(round(x, 6), round(y, 6)) for x, y in p[0][:-1]}) < 3: return ['too_few_vertices']
    out = []
    if not all(INDO[0] <= x <= INDO[2] and INDO[1] <= y <= INDO[3] for x, y in pos):
        sw = all(INDO[0] <= y <= INDO[2] and INDO[1] <= x <= INDO[3] for x, y in pos)
        out.append('swapped_lat_lng' if sw else 'outside_indonesia')
    g = shape(geometry)
    if not g.is_valid: out.append('self_intersection')   # shapely does not split kinks vs other invalidity
    else:
        a = ha(g)
        if a < 0.01: out.append('area_too_small')
        elif a > 5000: out.append('area_too_large')
    return out

FAIL_GEOM = {'missing_geometry', 'invalid_geometry', 'coordinate_out_of_range', 'swapped_lat_lng', 'too_few_vertices', 'self_intersection', 'outside_indonesia', 'area_too_small'}

def verdict(feat, min_ha, frac):
    gc = geom_checks(feat['geometry'])
    if gc and any(c in FAIL_GEOM for c in gc): return 'Fail', gc, None
    g = shape(feat['geometry'])
    ov = overlay(feat['id'], g)
    pha = ha(g)
    rules = list(gc)
    status = 'Review' if gc else 'Pass'
    if ov['loss_ha'] > MIN_OVERLAP_HA:
        material = ov['loss_ha'] >= max(min_ha, pha * frac)
        rules.append('high_risk_intersection' if material else 'loss_minor_overlap')
        status = 'Fail' if material else ('Review' if status != 'Fail' else status)
    if ov['protbase_ha'] > MIN_OVERLAP_HA:
        rules.append('protected_area_intersection')
        if status == 'Pass': status = 'Review'
    return status, rules, ov['loss_ha']

CODE = {'compliant': 'Pass', 'review': 'Review', 'rejected': 'Fail'}
DEF = (0.1, 0.05)
key = lambda a, b: f'{a}|{b}'
res = {'method': 'shapely %s + pyproj geodesic WGS84; written from rule spec' % __import__('shapely').__version__, 'grid': GRID}

# ---------- A. corpus: labels vs engine vs independent at default thresholds
cat = collections.defaultdict(lambda: collections.Counter())
rowsA = []
for f, e in zip(corpus, eng['corpus'][key(*DEF)]):
    lab = f['properties']['expected_verdict']
    ind, rules, loss_ha = verdict(f, *DEF)
    en = CODE[e['status']]
    c = f['properties']['category']
    cat[c]['n'] += 1
    cat[c]['ind==label'] += ind == lab
    cat[c]['eng==label'] += en == lab
    cat[c]['ind==eng'] += ind == en
    if not (ind == lab == en): rowsA.append({'id': f['id'], 'category': c, 'label': lab, 'engine': en, 'independent': ind, 'ind_rules': rules, 'eng_rules': e['rules'], 'loss_ha_ind': loss_ha, 'loss_ha_eng': e['overlapHa']})
res['A_corpus_default'] = {'by_category': {k: dict(v) for k, v in cat.items()}, 'total': sum(v['n'] for v in cat.values()),
    'ind_eq_label': sum(v['ind==label'] for v in cat.values()), 'eng_eq_label': sum(v['eng==label'] for v in cat.values()), 'ind_eq_eng': sum(v['ind==eng'] for v in cat.values()), 'disagreements': rowsA}

# ---------- B. random plots: engine vs independent at default
conf = collections.Counter(); diffs = []; rowsB = []; rel = []; top = []
for f, e in zip(rand, eng['random'][key(*DEF)]):
    ind, rules, loss_ha = verdict(f, *DEF)
    en = CODE[e['status']]
    conf[(en, ind)] += 1
    d = abs((loss_ha or 0) - (e['overlapHa'] or 0)); diffs.append(d)
    m_ = max(loss_ha or 0, e['overlapHa'] or 0)
    if m_ > 0.001: rel.append(d / m_)
    top.append((d, f['id'], loss_ha, e['overlapHa'], e['plotHa'], len(L['loss'].hits(shape(f['geometry'])))))
    if ind != en: rowsB.append({'id': f['id'], 'engine': en, 'independent': ind, 'eng_rules': e['rules'], 'ind_rules': rules, 'loss_ha_ind': loss_ha, 'loss_ha_eng': e['overlapHa'], 'plot_ha_eng': e['plotHa']})
N = len(rand)
res['B_random_default'] = {'n': N, 'agree': sum(v for (a, b), v in conf.items() if a == b), 'confusion_engine_rows_independent_cols': {f'{a}->{b}': v for (a, b), v in sorted(conf.items())},
    'loss_overlap_abs_diff_ha': {'mean': sum(diffs) / N, 'max': max(diffs), 'n_gt_0.01ha': sum(d > 0.01 for d in diffs)},
    'overlap_rel_diff': {'n': len(rel), 'median': sorted(rel)[len(rel)//2], 'p95': sorted(rel)[int(len(rel)*.95)], 'max': max(rel)}, 'top5_overlap_diffs': [dict(zip(['abs_diff_ha','id','ind_ha','eng_ha','plot_ha','n_loss_features_hit'], x)) for x in sorted(top, reverse=True)[:5]], 'class_share_independent': dict(collections.Counter(verdict(f, *DEF)[0] for f in rand)), 'disagreements_first20': rowsB[:20], 'n_disagreements': len(rowsB)}

# ---------- C. sensitivity grid
sens = []
base_corpus = {f['id']: verdict(f, *DEF)[0] for f in corpus}
base_rand = {f['id']: verdict(f, *DEF)[0] for f in rand}
for mh in GRID['minHa']:
    for fr in GRID['fraction']:
        k = key(mh, fr)
        c_ind = {f['id']: verdict(f, mh, fr)[0] for f in corpus}
        r_ind = {f['id']: verdict(f, mh, fr)[0] for f in rand}
        c_eng = {f['id']: CODE[e['status']] for f, e in zip(corpus, eng['corpus'][k])}
        r_eng = {f['id']: CODE[e['status']] for f, e in zip(rand, eng['random'][k])}
        # T1: construction labels (corpus). positive = payment must be blocked (label != Pass); Pass verdict on a positive = FN.
        fn = sum(1 for f in corpus if f['properties']['expected_verdict'] != 'Pass' and c_ind[f['id']] == 'Pass')
        fp = sum(1 for f in corpus if f['properties']['expected_verdict'] == 'Pass' and c_ind[f['id']] != 'Pass')
        fail_as_review = sum(1 for f in corpus if f['properties']['expected_verdict'] == 'Fail' and c_ind[f['id']] == 'Review')
        review_as_fail = sum(1 for f in corpus if f['properties']['expected_verdict'] == 'Review' and c_ind[f['id']] == 'Fail')
        # T2: policy truth = default-threshold verdict on the random set; deviations are releases (more Pass) or blocks (fewer Pass)
        more_release = sum(1 for i in r_ind if base_rand[i] != 'Pass' and r_ind[i] == 'Pass')
        more_block = sum(1 for i in r_ind if base_rand[i] == 'Pass' and r_ind[i] != 'Pass')
        flips_total = sum(1 for i in r_ind if base_rand[i] != r_ind[i])
        sens.append({'minHa': mh, 'fraction': fr,
            'corpus_vs_labels': {'FN_unsafe_release': fn, 'FP_wrongly_blocked': fp, 'fail_downgraded_to_review': fail_as_review, 'review_upgraded_to_fail': review_as_fail, 'verdict_counts': dict(collections.Counter(c_ind.values()))},
            'random': {'counts_independent': dict(collections.Counter(r_ind.values())), 'flips_vs_default': flips_total, 'extra_release_vs_default': more_release, 'extra_block_vs_default': more_block, 'engine_eq_independent': sum(r_ind[i] == r_eng[i] for i in r_ind), 'n': N},
            'corpus_engine_eq_independent': sum(c_ind[i] == c_eng[i] for i in c_ind)})
grid_dis = []
for mh in GRID['minHa']:
    for fr in GRID['fraction']:
        k = key(mh, fr)
        for f, e in zip(rand, eng['random'][k]):
            ind, rules, lh = verdict(f, mh, fr)
            if ind != CODE[e['status']]:
                grid_dis.append({'minHa': mh, 'fraction': fr, 'id': f['id'], 'engine': CODE[e['status']], 'independent': ind, 'loss_ha_ind': lh, 'loss_ha_eng': e['overlapHa'], 'plot_ha_eng': e['plotHa'], 'threshold_ind': max(mh, ha(shape(f['geometry'])) * fr)})
res['grid_disagreements_engine_vs_independent'] = grid_dis
res['C_sensitivity'] = sens
json.dump(res, open(ROOT / OUT, 'w'), indent=1)
print(json.dumps({'A': {k: res['A_corpus_default'][k] for k in ('total', 'ind_eq_label', 'eng_eq_label', 'ind_eq_eng')}, 'B': {k: res['B_random_default'][k] for k in ('n', 'agree', 'confusion_engine_rows_independent_cols', 'loss_overlap_abs_diff_ha', 'class_share_independent')}}, indent=1))
