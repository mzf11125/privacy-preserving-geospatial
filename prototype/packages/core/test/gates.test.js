import { describe, it, expect } from 'vitest';
import { deriveGates, GATE_STATES } from '../src/gates.js';

const plot = (id, status = 'compliant') => ({
  plot_id: id, area: 5, geo_verification_status: status, geospatial_risk_score: 5, geometry: null,
});
const many = (n, status) => Array.from({ length: n }, (_, i) => plot(`P-${i}`, status));
const base = (over = {}) => ({
  plots: [], alerts: [], apiLogs: [], dossier: null, dossierRow: null,
  supplyChain: { harvests: [] },
  massBalanceInputs: { openingStock: 0, verifiedInflow: 0, verifiedOutflow: 0, recordedLosses: 0 },
  ...over,
});
const byId = (gates) => Object.fromEntries(gates.map((g) => [g.id, g]));

describe('deriveGates: three progress states per gate, booleans unchanged', () => {
  it('an empty tenant is notStarted everywhere — never a red "blocked"', () => {
    const g = deriveGates(base());
    expect(g).toMatchObject({ gate1: false, gate2: false, gate3: false, gate4: false, gate5: false, gate6: false });
    expect(g.gates).toHaveLength(6);
    for (const detail of g.gates) {
      expect(GATE_STATES).toContain(detail.state);
      expect(detail.state).toBe('notStarted');
      expect(detail.satisfied).toBe(false);
      expect(detail.reasons.length).toBeGreaterThan(0);
      expect(detail.nextAction).toBeTruthy();
    }
    expect(byId(g.gates).gate4.reasons[0].code).toBe('no_activity');
    expect(byId(g.gates).gate4.nextAction).toBe('register_plots');
  });

  it('gate1 and gate2 move notStarted -> inProgress -> complete as plots accumulate', () => {
    const few = byId(deriveGates(base({ plots: many(4) })).gates);
    expect(few.gate1.state).toBe('inProgress');
    expect(few.gate1.reasons[0]).toMatchObject({ code: 'plots_below_target' });
    expect(deriveGates(base({ plots: many(4) })).gate1).toBe(false);

    const enough = deriveGates(base({ plots: many(10) }));
    expect(enough.gate1).toBe(true);
    expect(byId(enough.gates).gate1.state).toBe('complete');
    expect(byId(enough.gates).gate1.nextAction).toBeNull();
    expect(enough.gate2).toBe(true);
  });

  it('rejected plots block gate2 with a reason', () => {
    const g = deriveGates(base({ plots: [...many(10), plot('BAD-1', 'rejected'), plot('BAD-2', 'rejected'), plot('BAD-3', 'rejected'), plot('BAD-4', 'rejected')] }));
    expect(g.gate2).toBe(false);
    const d = byId(g.gates).gate2;
    expect(d.state).toBe('blocked');
    expect(d.reasons[0].code).toBe('too_many_rejected_plots');
    expect(d.nextAction).toBe('investigate_rejected_plots');
  });

  it('gate3 blocks on untraceable harvests and on a negative mass balance', () => {
    const planted = base({
      plots: many(3),
      supplyChain: { harvests: [{ plot_id: 'GONE' }] },
      massBalanceInputs: { openingStock: 0, verifiedInflow: 10, verifiedOutflow: 0, recordedLosses: 0 },
    });
    const g = deriveGates(planted);
    expect(g.gate3).toBe(false);
    expect(byId(g.gates).gate3).toMatchObject({ state: 'blocked', nextAction: 'fix_traceability' });
    expect(byId(g.gates).gate3.reasons[0].code).toBe('harvests_not_traceable');

    const negative = deriveGates(base({
      plots: many(3),
      supplyChain: { harvests: [{ plot_id: 'P-0' }] },
      massBalanceInputs: { openingStock: 0, verifiedInflow: 1, verifiedOutflow: 5, recordedLosses: 0 },
    }));
    expect(negative.gate3).toBe(false);
    expect(byId(negative.gates).gate3.reasons[0].code).toBe('mass_balance_negative');

    const good = deriveGates(base({
      plots: many(3),
      supplyChain: { harvests: [{ plot_id: 'P-0' }] },
      massBalanceInputs: { openingStock: 0, verifiedInflow: 10, verifiedOutflow: 5, recordedLosses: 1 },
    }));
    expect(good.gate3).toBe(true);
    expect(byId(good.gates).gate3.state).toBe('complete');
  });

  it('gate4: open high alerts block with a reason, acknowledging clears it', () => {
    const planted = base({ plots: many(3), alerts: [{ status: 'open', severity: 'high' }] });
    const g = deriveGates(planted);
    expect(g.gate4).toBe(false);
    expect(byId(g.gates).gate4).toMatchObject({ state: 'blocked', nextAction: 'resolve_alerts' });
    expect(byId(g.gates).gate4.reasons[0]).toMatchObject({ code: 'open_high_alerts' });

    const acked = deriveGates(base({ plots: many(3), alerts: [{ status: 'acknowledged', severity: 'high' }, { status: 'open', severity: 'low' }] }));
    expect(acked.gate4).toBe(true);
    expect(byId(acked.gates).gate4.state).toBe('complete');
  });

  it('gate5 and gate6 follow the dossier lifecycle with their reasons', () => {
    const none = deriveGates(base({ plots: many(3) }));
    expect(none.gate5).toBe(false);
    expect(byId(none.gates).gate5).toMatchObject({ state: 'notStarted', nextAction: 'build_dossier' });
    expect(byId(none.gates).gate5.reasons[0].code).toBe('no_dossier');

    const pending = deriveGates(base({ plots: many(3), dossier: { approval_status: 'Pending' }, dossierRow: { hash: '0x1' } }));
    expect(byId(pending.gates).gate5).toMatchObject({ state: 'inProgress', nextAction: 'approve_dossier' });

    const rejected = deriveGates(base({ plots: many(3), dossier: { approval_status: 'Rejected' }, dossierRow: { hash: '0x1' } }));
    expect(rejected.gate5).toBe(false);
    expect(byId(rejected.gates).gate5).toMatchObject({ state: 'blocked', nextAction: 'rebuild_dossier' });

    const approved = deriveGates(base({ plots: many(3), dossier: { approval_status: 'Approved' }, dossierRow: { hash: '0x1' } }));
    expect(approved.gate5).toBe(true);

    const pushed = deriveGates(base({
      plots: many(3), dossier: { approval_status: 'Approved' }, dossierRow: { hash: '0x1' },
      apiLogs: [{ path: '/api/v1/dossier', method: 'PUT', ok: true }],
    }));
    expect(pushed.gate6).toBe(true);
    expect(byId(pushed.gates).gate6.state).toBe('complete');

    const failing = deriveGates(base({
      plots: many(3), dossier: { approval_status: 'Approved' }, dossierRow: { hash: '0x1' },
      apiLogs: [{ path: '/api/v1/dossier', method: 'PUT', ok: false }],
    }));
    expect(failing.gate6).toBe(false);
    expect(byId(failing.gates).gate6).toMatchObject({ state: 'blocked', nextAction: 'fix_webhook' });
    expect(byId(failing.gates).gate6.reasons[0].code).toBe('push_failing');
  });

  it('every gate detail carries the documented shape', () => {
    const { gates } = deriveGates(base({ plots: many(11), dossier: { approval_status: 'Approved' }, dossierRow: { hash: '0x1' } }));
    expect(gates.map((g) => g.id)).toEqual(['gate1', 'gate2', 'gate3', 'gate4', 'gate5', 'gate6']);
    for (const g of gates) {
      expect(typeof g.satisfied).toBe('boolean');
      expect(GATE_STATES).toContain(g.state);
      expect(Array.isArray(g.reasons)).toBe(true);
      for (const r of g.reasons) expect(typeof r.code).toBe('string');
      expect(g.nextAction === null || typeof g.nextAction === 'string').toBe(true);
      if (g.state === 'complete') { expect(g.satisfied).toBe(true); expect(g.nextAction).toBeNull(); }
      if (!g.satisfied && g.state === 'notStarted') expect(g.nextAction).toBeTruthy();
    }
  });
});
