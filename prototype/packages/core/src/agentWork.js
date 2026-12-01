import { evaluateRules } from './rules.js';
import { computeMassBalance } from './massBalance.js';
import { reasonSeverity } from './reasons.js';

// Everything except hazard-layer intersections is a geometry/plausibility issue
const HAZARD_RULES = new Set(['high_risk_intersection', 'loss_minor_overlap', 'protected_area_intersection']);
const isGeometryRule = (rule) => !HAZARD_RULES.has(rule) && reasonSeverity(rule) !== 'info';

/** Agents are pure: reference layers, mass-balance inputs and the evidence
 * checklist are injected by the caller. */

/** Geometry Agent: real topology/area/duplicate checks across every plot. */
export function runGeometryAgent(plots, layers, options) {
  const geometryIssues = [];
  for (const plot of plots) {
    const rules = evaluateRules(plot, layers, options);
    for (const r of rules) {
      if (isGeometryRule(r.rule)) {
        geometryIssues.push({ plot_id: plot.plot_id, rule: r.rule, label: r.label });
      }
    }
  }
  const seenIds = new Set();
  const duplicates = [];
  for (const plot of plots) {
    if (seenIds.has(plot.plot_id)) duplicates.push(plot.plot_id);
    seenIds.add(plot.plot_id);
  }
  const totalIssues = geometryIssues.length + duplicates.length;
  return {
    count: `${plots.length - totalIssues}/${plots.length} valid`,
    summary: totalIssues === 0
      ? `${plots.length} plot diperiksa, semua topologi dan luas konsisten.`
      : `${totalIssues} isu ditemukan: ${geometryIssues.map(i => i.label).join(', ')}${duplicates.length ? `, ${duplicates.length} Plot ID duplikat` : ''}.`,
    issues: geometryIssues,
  };
}

/** Deforestation Agent: real GFC2020 / protected-area intersection screening. */
export function runDeforestationAgent(plots, layers, options) {
  const flags = [];
  for (const plot of plots) {
    const rules = evaluateRules(plot, layers, options);
    const hazard = rules.find(r => r.rule === 'high_risk_intersection' || r.rule === 'protected_area_intersection');
    if (hazard) flags.push({ plot_id: plot.plot_id, rule: hazard.rule, label: hazard.label });
  }
  return {
    count: `${flags.length} flags`,
    summary: flags.length === 0
      ? `${plots.length} plot diperiksa terhadap JRC GFC2020, tidak ada intersection.`
      : `${flags.length} plot beririsan dengan area risiko: ${flags.map(f => f.plot_id).join(', ')}.`,
    flags,
  };
}

/** Traceability Agent: real mass-balance reconciliation. */
export function runTraceabilityAgent(massBalanceInputs) {
  const { available, valid } = computeMassBalance(massBalanceInputs);
  return {
    count: valid ? 'Balanced' : 'Imbalance',
    summary: `Saldo tersedia ${available.toLocaleString('id-ID')} MT (${massBalanceInputs.verifiedInflow.toLocaleString('id-ID')} in / ${massBalanceInputs.verifiedOutflow.toLocaleString('id-ID')} out) — ${valid ? 'rekonsiliasi valid' : 'saldo negatif, perlu investigasi'}.`,
    available,
    valid,
  };
}

/** Anomaly Agent: real duplicate-ID and area-outlier detection (z-score). */
export function runAnomalyAgent(plots) {
  if (plots.length === 0) return { count: '0 alerts', summary: 'Belum ada plot terdaftar untuk diperiksa.', duplicateIds: [], outliers: [] };
  const seenIds = new Set();
  const duplicateIds = [];
  for (const plot of plots) {
    if (seenIds.has(plot.plot_id)) duplicateIds.push(plot.plot_id);
    seenIds.add(plot.plot_id);
  }

  const areas = plots.map(p => p.area);
  const mean = areas.reduce((s, a) => s + a, 0) / areas.length;
  const variance = areas.reduce((s, a) => s + (a - mean) ** 2, 0) / areas.length;
  const stdDev = Math.sqrt(variance);
  const outliers = plots.filter(p => stdDev > 0 && Math.abs(p.area - mean) / stdDev > 2.5);

  const totalAnomalies = duplicateIds.length + outliers.length;
  return {
    count: `${totalAnomalies} alerts`,
    summary: totalAnomalies === 0
      ? `Tidak ada duplikasi Plot ID atau outlier luas (>2,5σ dari rata-rata ${mean.toFixed(1)} ha) terdeteksi.`
      : `${duplicateIds.length} Plot ID duplikat, ${outliers.length} outlier luas terdeteksi (rata-rata ${mean.toFixed(1)} ha, σ=${stdDev.toFixed(1)}).`,
    duplicateIds,
    outliers: outliers.map(p => p.plot_id),
  };
}

/** Dossier Agent: real evidence-checklist completeness. */
export function runDossierAgent(dossierChecklist) {
  if (dossierChecklist.length === 0) return { count: '0% complete', summary: 'Checklist evidence kosong.', pct: 0 };
  const completed = dossierChecklist.filter(c => c.status === 'complete').length;
  const pct = Math.round((completed / dossierChecklist.length) * 100);
  return {
    count: `${pct}% complete`,
    summary: `${completed}/${dossierChecklist.length} item evidence checklist lengkap (${pct}%).`,
    pct,
  };
}
