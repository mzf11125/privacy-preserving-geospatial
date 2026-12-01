import { computeMassBalance } from './massBalance.js';

/** Progress states for a gate that is not yet satisfied. A satisfied gate reports
 *  `state: 'complete'` — the three states below exist so a brand-new tenant sees
 *  "not started" instead of a red "blocked", and an active problem shows its reason. */
export const GATE_STATES = ['notStarted', 'inProgress', 'blocked', 'complete'];

const state = (satisfied, { started, blocked = false } = {}) =>
  (satisfied ? 'complete' : blocked ? 'blocked' : started ? 'inProgress' : 'notStarted');

const gate = (id, satisfied, opts = {}) => ({
  id,
  satisfied,
  state: state(satisfied, opts),
  reasons: opts.reasons || [],
  nextAction: opts.nextAction || null,
});

/**
 * Derive the six compliance gates from state.
 *
 * Returns the historical booleans (`gate1`..`gate6` — unchanged meaning: "the gate is met")
 * plus `gates[]`, one entry per gate with `state` (notStarted | inProgress | blocked |
 * complete), `reasons[]` and a machine-readable `nextAction` for the UI to act on.
 *
 * options.massBalanceInputs is injected (falls back to state.massBalanceInputs);
 * without inputs the traceability gate cannot close.
 */
export function deriveGates(stateInput, options = {}) {
  const { plots, alerts, dossier, apiLogs, supplyChain } = stateInput;
  const massBalanceInputs = options.massBalanceInputs ?? stateInput.massBalanceInputs;
  const hasData = (plots || []).length > 0;

  const gate1 = plots.length >= 10;
  const gate1Detail = gate('gate1', gate1, {
    started: hasData,
    reasons: gate1 ? [] : [{ code: 'plots_below_target', message: `${plots.length} dari 10 plot terdaftar`, messageEn: `${plots.length} of 10 plots registered` }],
    nextAction: gate1 ? null : 'register_plots',
  });

  const verifiedPlots = plots.filter(p => p.geo_verification_status === 'compliant' || p.geo_verification_status === 'review');
  const rejectedPlots = plots.filter(p => p.geo_verification_status === 'rejected');
  const hasHighRiskReviewed = rejectedPlots.length <= 3;
  const gate2 = verifiedPlots.length >= 10 && hasHighRiskReviewed;
  const gate2Detail = gate('gate2', gate2, {
    started: hasData,
    blocked: hasData && !hasHighRiskReviewed,
    reasons: gate2 ? []
      : !hasHighRiskReviewed
        ? [{ code: 'too_many_rejected_plots', message: `${rejectedPlots.length} plot ditolak (maksimal 3)`, messageEn: `${rejectedPlots.length} rejected plots (max 3)` }]
        : [{ code: 'verified_plots_below_target', message: `${verifiedPlots.length} dari 10 plot terverifikasi`, messageEn: `${verifiedPlots.length} of 10 verified plots` }],
    nextAction: gate2 ? null : hasHighRiskReviewed ? 'verify_plots' : 'investigate_rejected_plots',
  });

  // Traceability gate: mass balance reconciles and every harvest traces back
  // to a registered plot that has not been rejected.
  const plotStatus = new Map(plots.map(p => [p.plot_id, p.geo_verification_status]));
  const harvests = (supplyChain || {}).harvests || [];
  const untraceable = harvests.filter(h => !plotStatus.has(h.plot_id) || plotStatus.get(h.plot_id) === 'rejected');
  const balance = massBalanceInputs ? computeMassBalance(massBalanceInputs) : null;
  const gate3 = harvests.length > 0 && untraceable.length === 0 && Boolean(massBalanceInputs) && balance.valid;
  const gate3Detail = gate('gate3', gate3, {
    started: harvests.length > 0,
    blocked: harvests.length > 0 && (untraceable.length > 0 || (balance && !balance.valid)),
    reasons: gate3
      ? []
      : harvests.length === 0
        ? [{ code: 'no_harvests', message: 'Belum ada catatan panen', messageEn: 'No harvest events recorded yet' }]
        : untraceable.length > 0
          ? [{ code: 'harvests_not_traceable', message: `${untraceable.length} catatan panen tidak tertelusuri ke plot terdaftar`, messageEn: `${untraceable.length} harvest(s) do not trace to a registered plot` }]
          : !massBalanceInputs
            ? [{ code: 'mass_balance_missing', message: 'Data neraca massa belum tersedia', messageEn: 'No mass balance inputs' }]
            : [{ code: 'mass_balance_negative', message: `Neraca massa ${balance.available.toFixed(3)} t (harus >= 0)`, messageEn: `Mass balance is ${balance.available.toFixed(3)} t (must be >= 0)` }],
    nextAction: gate3 ? null : harvests.length === 0 ? 'record_harvests' : untraceable.length > 0 ? 'fix_traceability' : 'balance_shipment',
  });

  const openAlerts = (alerts || []).filter(a => a.status === 'open');
  const materialAlerts = openAlerts.filter(a => a.severity === 'high');
  // An open high-severity alert blocks gate4 even before any plot is registered; with no
  // plots *and* no alerts the gate is simply "not started" instead of a vacuous pass.
  const gate4 = materialAlerts.length === 0 && hasData;
  const gate4Detail = gate('gate4', gate4, {
    started: hasData || openAlerts.length > 0,
    blocked: materialAlerts.length > 0,
    reasons: materialAlerts.length > 0
      ? [{ code: 'open_high_alerts', message: `${materialAlerts.length} peringatan severity tinggi masih terbuka`, messageEn: `${materialAlerts.length} high-severity alert(s) open` }]
      : !hasData
        ? [{ code: 'no_activity', message: 'Belum ada plot untuk dipantau', messageEn: 'No plots to monitor yet' }]
        : [],
    nextAction: gate4 ? null : materialAlerts.length > 0 ? 'resolve_alerts' : 'register_plots',
  });

  const gate5 = (dossier || {}).approval_status === 'Approved';
  const gate5Detail = gate('gate5', gate5, {
    started: Boolean(stateInput.dossierRow),
    blocked: (dossier || {}).approval_status === 'Rejected',
    reasons: gate5
      ? []
      : !stateInput.dossierRow
        ? [{ code: 'no_dossier', message: 'Belum ada dossier yang dibuat', messageEn: 'No dossier has been built yet' }]
        : dossier.approval_status === 'Rejected'
          ? [{ code: 'dossier_rejected', message: 'Dossier ditolak oleh reviewer', messageEn: 'The dossier was rejected by a reviewer' }]
          : [{ code: 'dossier_pending_review', message: 'Dossier menunggu persetujuan reviewer', messageEn: 'The dossier is waiting for reviewer approval' }],
    nextAction: gate5 ? null : !stateInput.dossierRow ? 'build_dossier' : dossier.approval_status === 'Rejected' ? 'rebuild_dossier' : 'approve_dossier',
  });

  const erpLogs = (apiLogs || []).filter(l => l.path === '/api/v1/dossier' && l.method === 'PUT' && l.ok);
  const gate6 = erpLogs.length > 0;
  const pushes = (apiLogs || []).filter(l => l.path === '/api/v1/dossier' && l.method === 'PUT');
  const gate6Detail = gate('gate6', gate6, {
    started: Boolean(stateInput.dossierRow),
    blocked: pushes.length > 0 && erpLogs.length === 0,
    reasons: gate6
      ? []
      : pushes.length > 0
        ? [{ code: 'push_failing', message: 'Pengiriman dossier terakhir gagal', messageEn: 'The most recent dossier pushes failed' }]
        : !stateInput.dossierRow
          ? [{ code: 'no_dossier', message: 'Belum ada dossier yang dibuat', messageEn: 'No dossier has been built yet' }]
          : [{ code: 'not_pushed', message: 'Dossier belum dikirim ke sistem downstream', messageEn: 'The dossier has not been pushed to a downstream system yet' }],
    nextAction: gate6 ? null : pushes.length > 0 ? 'fix_webhook' : 'push_dossier',
  });

  return {
    gate1, gate2, gate3, gate4, gate5, gate6,
    gates: [gate1Detail, gate2Detail, gate3Detail, gate4Detail, gate5Detail, gate6Detail],
  };
}
