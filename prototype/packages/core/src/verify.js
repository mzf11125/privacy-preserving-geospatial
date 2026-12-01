import { computeGeoVerdict, EMPTY_LAYERS } from './rules.js';
import { hasGeometry, normalizeGeometry, polygonAreaHa, polygonsOf, overlapRatio, polygonsIntersect } from './geometry.js';
import { keccakJson } from './hash.js';
import { makeReason } from './reasons.js';

export const RULESET_VERSION = 'EUDR-ID-HONESTY-1.0.0';

/** Overlap above this share of the new polygon is treated as a duplicate. */
export const DUPLICATE_OVERLAP_RATIO = 0.5;

export { normalizeGeometry };

/** Build a closed GeoJSON polygon from clicked/typed [lng, lat] vertices. */
export function ringFromVertices(vertices) {
  if (vertices.length < 3) return null;
  return { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] };
}

/** "lat, lng" per line (or "lat lng") -> [[lng, lat], ...] */
export function parseCoordinates(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/[\s,;]+/).filter(Boolean).map(Number);
    if (parts.length < 2) continue;
    const [lat, lng] = parts;
    if (parts.length !== 2 || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    out.push([lng, lat]);
  }
  return out;
}

export function computeGeoHash(geometry) {
  return keccakJson(normalizeGeometry(geometry));
}

/** Compare a new geometry against already-registered plots (injected set).
 * Overlap is exact geodesic area of the intersection, holes respected. */
export function checkOverlaps(geometry, existingPlots, selfId) {
  if (!hasGeometry(geometry)) return [];
  const canonical = normalizeGeometry(geometry);
  const geoHash = computeGeoHash(canonical);
  const hits = [];
  for (const other of existingPlots) {
    if (other.plot_id === selfId || !hasGeometry(other.geometry)) continue;
    if (computeGeoHash(other.geometry) === geoHash) {
      hits.push({ plot_id: other.plot_id, ratio: 1, identical: true });
    } else if (polygonsIntersect(canonical, other.geometry)) {
      hits.push({ plot_id: other.plot_id, ratio: Math.round(overlapRatio(canonical, normalizeGeometry(other.geometry)) * 100) / 100, identical: false });
    }
  }
  return hits;
}

/** Build an analyzer function (documents) => results[] that calls an HTTP
 * Document Agent endpoint. Never throws; failures become `error` results. */
export function createHttpDocumentAnalyzer({ endpoint, fetchImpl = globalThis.fetch, headers = {} }) {
  return async (documents) => {
    const results = [];
    for (const doc of documents) {
      const label = doc.label || doc.type;
      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ documentText: doc.text, documentType: doc.type }),
        });
        const data = await res.json();
        if (res.ok) results.push({ type: doc.type, label, issues: data.issues || [], confidence: data.confidence ?? null, summary: data.summary || '' });
        else results.push({ type: doc.type, label, error: data.error?.message || data.error || `HTTP ${res.status}` });
      } catch (err) {
        results.push({ type: doc.type, label, error: err?.message || 'Network error' });
      }
    }
    return results;
  };
}

/** Back-compat helper: analyze documents against the given endpoint. */
export function analyzeDocuments(documents, fetchImpl = globalThis.fetch, endpoint = '/api/analyze-document') {
  return createHttpDocumentAnalyzer({ endpoint, fetchImpl })(documents);
}

const unavailableAnalyzer = async (documents) => documents.map(d => ({
  type: d.type, label: d.label || d.type, error: 'Document analyzer not configured',
}));

/**
 * Run the full verification for one plot draft. Pure given its injected
 * dependencies. Returns { verdict: 'Pass'|'Review'|'Fail', riskScore, reasons,
 * evidenceHash, geoHash, area, geometry, evidence, log }.
 *
 * draft: { plot_id, location, geometry, area?, documents? }
 * options: {
 *   layers:           { post2020Loss, forestBaselines, protectedAreas }
 *   existingPlots:    registered plots [{ plot_id, geometry }]
 *   analyzeDocuments: async (documents) => results[]   (Document Agent)
 *   limits:           { minAreaHa, maxAreaHa }
 *   onProgress(entry)
 * }
 */
export async function verifyPlot(draft, {
  layers = EMPTY_LAYERS, existingPlots = [], analyzeDocuments: analyze = unavailableAnalyzer, limits, onProgress, coverage,
} = {}) {
  const log = [];
  const emit = (agent, text) => {
    const entry = { agent, text, time: new Date().toISOString() };
    log.push(entry);
    onProgress?.(entry);
  };

  const reasons = [];
  const hasRing = hasGeometry(draft.geometry);
  const geometry = hasRing ? normalizeGeometry(draft.geometry) : draft.geometry;
  const measuredArea = hasRing ? Math.round(polygonAreaHa(geometry) * 100) / 100 : 0;
  const area = draft.area ?? measuredArea;
  const plot = { plot_id: draft.plot_id, location: draft.location, area, geometry };

  // 1. Geometry plausibility + deforestation + protected-area screening.
  const geo = computeGeoVerdict(plot, layers, { limits });
  const vertexCount = hasRing ? (polygonsOf(geometry) || []).reduce((s, p) => s + p[0].length - 1, 0) : 0;
  emit('Geometry', hasRing
    ? `Poligon ${vertexCount} titik, luas terukur ${measuredArea.toLocaleString('id-ID')} ha.`
    : 'Geometri tidak ditemukan.');
  for (const r of geo.rules) reasons.push(makeReason(r.rule, r.inputs));
  // 1b. Fail-closed coverage: never claim a clean result when a required layer is
  // missing or the plot falls outside the loaded data window. Review is not signable.
  if (coverage?.layers) {
    const unavailable = Object.entries(coverage.layers).filter(([, c]) => !c.hasCoverage).map(([id]) => id);
    if (unavailable.length) reasons.push(makeReason('layer_unavailable', { layers: unavailable }));
    const outside = Object.entries(coverage.layers).filter(([, c]) => c.hasCoverage && !c.inside).map(([id]) => id);
    if (outside.length) reasons.push(makeReason('outside_layer_coverage', { layers: outside }));
  }
  const lossHit = geo.rules.some(r => r.rule === 'high_risk_intersection');
  const protectedHit = geo.rules.some(r => r.rule === 'protected_area_intersection');
  emit('Deforestation', lossHit || protectedHit
    ? `Intersection ditemukan pada layer deforestasi pasca-2020 (Hansen-based proxy) atau kawasan lindung yang dimuat.`
    : `Tidak ada intersection dengan layer deforestasi pasca-2020 (Hansen-based proxy) atau kawasan lindung yang dimuat.`);

  // 2. Overlap / duplicate check against every plot already registered.
  const geometryUsable = hasRing && !geo.rules.some(r => ['invalid_geometry', 'coordinate_out_of_range', 'swapped_lat_lng', 'too_few_vertices', 'self_intersection', 'invalid_polygon'].includes(r.rule));
  const overlaps = geometryUsable ? checkOverlaps(geometry, existingPlots, draft.plot_id) : [];
  let overlapFail = false;
  for (const o of overlaps) {
    if (o.identical || o.ratio > DUPLICATE_OVERLAP_RATIO) {
      overlapFail = true;
      reasons.push(makeReason('duplicate_polygon', o));
    } else {
      reasons.push(makeReason('plot_overlap', o));
    }
  }
  emit('Overlap', overlaps.length === 0 ? `Tidak tumpang tindih dengan ${existingPlots.length} plot terdaftar.` : `${overlaps.length} plot beririsan: ${overlaps.map(o => o.plot_id).join(', ')}.`);

  // 3. Document Agent (optional input; failures are reported, not hidden).
  const documents = draft.documents || [];
  let documentResults = [];
  if (documents.length > 0) {
    documentResults = await analyze(documents);
    for (const d of documentResults) {
      if (d.error) {
        reasons.push(makeReason('document_check_unavailable', { label: d.label, error: d.error }));
        continue;
      }
      for (const issue of d.issues) {
        if (issue.severity === 'high') reasons.push(makeReason('document_issue_high', { label: d.label, description: issue.description }));
        else if (issue.severity === 'medium') reasons.push(makeReason('document_issue_medium', { label: d.label, description: issue.description }));
      }
    }
    const errored = documentResults.filter(d => d.error).length;
    emit('Document', errored === documentResults.length
      ? `Document Agent tidak tersedia: ${documentResults[0].error}`
      : `${documentResults.length - errored}/${documentResults.length} dokumen dianalisis, ${documentResults.reduce((s, d) => s + (d.issues?.length || 0), 0)} isu.`);
  } else {
    emit('Document', 'Tidak ada dokumen diunggah, pemeriksaan legalitas dilewati.');
  }

  // 4. Combine into one verdict.
  const hasFail = overlapFail || geo.status === 'rejected';
  const hasReview = reasons.some(r => r.severity === 'review');
  const mediumDocIssues = reasons.filter(r => r.code === 'document_issue_medium').length;
  const verdict = hasFail ? 'Fail' : (hasReview || mediumDocIssues >= 3) ? 'Review' : 'Pass';
  if (verdict === 'Review' && !hasReview) reasons.push(makeReason('document_issue_accumulated', { count: mediumDocIssues }));

  let riskScore = geo.riskScore + overlaps.length * 8 + mediumDocIssues * 3 + reasons.filter(r => r.code === 'document_issue_high').length * 10;
  if (overlapFail) riskScore = Math.max(riskScore, 85);
  if (verdict === 'Fail') riskScore = Math.max(riskScore, 80);
  else if (verdict === 'Review') riskScore = Math.min(Math.max(riskScore, 35), 79);
  else riskScore = Math.min(riskScore, 34);
  riskScore = Math.max(0, Math.min(100, Math.round(riskScore)));

  const geoHash = hasRing ? computeGeoHash(geometry) : null;
  const evidence = {
    rulesetVersion: RULESET_VERSION,
    input: { plot_id: draft.plot_id, location: draft.location, area, geoHash },
    rules: geo.rules.map(r => ({ rule: r.rule, inputs: r.inputs })),
    overlaps,
    documents: documentResults.map(d => ({ type: d.type, error: d.error || null, issues: d.issues || [], confidence: d.confidence ?? null })),
    verdict,
    riskScore,
  };
  const evidenceHash = keccakJson(evidence);
  emit('Verdict', `${verdict} · skor risiko ${riskScore}/100 · evidence ${evidenceHash.slice(0, 10)}…`);

  return { verdict, riskScore, reasons, evidenceHash, geoHash, area, geometry, evidence, log };
}
