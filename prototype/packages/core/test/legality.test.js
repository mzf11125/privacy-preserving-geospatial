import { describe, it, expect } from 'vitest';
import {
  evaluateLegality, legalityRulesetId, hasKnownLegalStatus, KNOWN_LEGAL_STATUS, FULL_COVERAGE, PROXY_NOTICE,
  LEGALITY_RULE_VERSION, makeReason, reasonSeverity, yieldRulesetId, RULESET_VERSION,
} from '../src/index.js';
import { square } from './fixtures.js';

// Tiny hand written polygons: fine for TESTS, they make no claim about real land.
const conc = (geometry, props = {}) => ({ type: 'Feature', properties: { PROVINCE: 'Riau', LEGAL_STAT: 'HGU', PO_COM: 'Test Co', HGU: 'HGU 1', ...props }, geometry });
const prot = (geometry, name = 'Test Reserve') => ({ type: 'Feature', properties: { name }, geometry });
const plot = (geometry) => ({ plot_id: 'T', geometry });
const C = conc(square(101.0, 0.0, 0.1));
const P = prot(square(101.5, 0.0, 0.1));
const layers = (over = {}) => ({ concessions: [C], protectedAreas: [P], ...over });

describe('evaluateLegality, one test per outcome', () => {
  it('plot fully inside a protected area is Fail unauthorized_land_use', () => {
    const r = evaluateLegality(plot(square(101.52, 0.02, 0.02)), layers());
    expect(r.outcome).toBe('fail');
    expect(r.rule.rule).toBe('unauthorized_land_use');
    expect(r.rule.inputs.overlay).toBe('Test Reserve');
    expect(r.rule.inputs.notice).toBe(PROXY_NOTICE);
  });
  it('protected wins over a concession that also covers the plot', () => {
    const both = layers({ concessions: [conc(square(101.4, -0.1, 0.4))] });
    expect(evaluateLegality(plot(square(101.52, 0.02, 0.02)), both).outcome).toBe('fail');
  });
  it('plot fully inside a concession with a legal status passes this limb, concession_proxy_match', () => {
    const r = evaluateLegality(plot(square(101.02, 0.02, 0.02)), layers());
    expect(r.outcome).toBe('pass');
    expect(r.rule.rule).toBe('concession_proxy_match');
    expect(r.rule.inputs.legalStat).toBe('HGU');
    expect(r.rule.inputs.notice).toBe(PROXY_NOTICE);
  });
  it('plot outside every concession is Review no_concession_match', () => {
    const r = evaluateLegality(plot(square(101.8, 0.5, 0.02)), layers());
    expect(r.outcome).toBe('review');
    expect(r.rule.rule).toBe('no_concession_match');
  });
  it('partial overlap with a concession is Review concession_partial_overlap', () => {
    const r = evaluateLegality(plot(square(101.09, 0.02, 0.02)), layers()); // half in, half out
    expect(r.outcome).toBe('review');
    expect(r.rule.rule).toBe('concession_partial_overlap');
    expect(r.rule.inputs.coverage).toBeGreaterThan(0.4);
    expect(r.rule.inputs.coverage).toBeLessThan(0.6);
  });
  it('partial overlap with a protected area alone is not a Fail', () => {
    const r = evaluateLegality(plot(square(101.59, 0.02, 0.02)), layers());
    expect(r.outcome).toBe('review');
  });
  it('inside a concession whose status is "no data" is Review concession_status_unknown, never Pass', () => {
    const r = evaluateLegality(plot(square(101.02, 0.02, 0.02)), layers({ concessions: [conc(square(101.0, 0.0, 0.1), { LEGAL_STAT: 'no data' })] }));
    expect(r.outcome).toBe('review');
    expect(r.rule.rule).toBe('concession_status_unknown');
  });
  it('two adjacent concessions that together cover the plot pass, coverage is the union', () => {
    const two = layers({ concessions: [conc(square(101.0, 0.0, 0.05)), conc(square(101.05, 0.0, 0.05), { LEGAL_STAT: 'IUP' })] });
    expect(evaluateLegality(plot(square(101.04, 0.02, 0.02)), two).outcome).toBe('pass');
  });
  it('a hole in the concession is not covered', () => {
    const holed = conc({ type: 'Polygon', coordinates: [
      [[101.0, 0.0], [101.1, 0.0], [101.1, 0.1], [101.0, 0.1], [101.0, 0.0]],
      [[101.04, 0.04], [101.04, 0.06], [101.06, 0.06], [101.06, 0.04], [101.04, 0.04]],
    ] });
    expect(evaluateLegality(plot(square(101.045, 0.045, 0.01)), layers({ concessions: [holed] })).rule.rule).toBe('no_concession_match');
  });
});

describe('fail closed', () => {
  const inside = plot(square(101.02, 0.02, 0.02));
  it('non finite coordinates are Review legality_unrated, never Pass', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const g = { type: 'Polygon', coordinates: [[[bad, 0.02], [101.04, 0.02], [101.04, 0.04], [101.02, 0.04], [bad, 0.02]]] };
      const r = evaluateLegality(plot(g), layers());
      expect(r.outcome).toBe('review');
      expect(r.rule.rule).toBe('legality_unrated');
    }
  });
  it('missing, null and non polygon geometry are Review', () => {
    for (const g of [null, undefined, {}, { type: 'Point', coordinates: [101, 0] }, { type: 'Polygon', coordinates: [] }]) {
      expect(evaluateLegality(plot(g), layers()).outcome).toBe('review');
    }
    expect(evaluateLegality(null, layers()).outcome).toBe('review');
  });
  it('an unclosed ring and a bow-tie are Review', () => {
    const open = { type: 'Polygon', coordinates: [[[101.02, 0.02], [101.04, 0.02], [101.04, 0.04], [101.02, 0.04]]] };
    const bow = { type: 'Polygon', coordinates: [[[101.02, 0.02], [101.04, 0.04], [101.04, 0.02], [101.02, 0.04], [101.02, 0.02]]] };
    expect(evaluateLegality(plot(open), layers()).outcome).toBe('review');
    expect(evaluateLegality(plot(bow), layers()).outcome).toBe('review');
  });
  it('an empty concession layer array is no match, a missing layer is legality_layer_unavailable', () => {
    expect(evaluateLegality(inside, layers({ concessions: [] })).rule.rule).toBe('no_concession_match');
    for (const c of [undefined, null, 'x', {}]) {
      const r = evaluateLegality(inside, layers({ concessions: c }));
      expect(r.outcome).toBe('review');
      expect(r.rule.rule).toBe('legality_layer_unavailable');
    }
    expect(evaluateLegality(inside, {}).rule.rule).toBe('legality_layer_unavailable');
    expect(evaluateLegality(inside, undefined).rule.rule).toBe('legality_layer_unavailable');
  });
  it('a concession feature with a missing or blank province never passes', () => {
    for (const province of [undefined, null, '', '   ', 5]) {
      const r = evaluateLegality(inside, layers({ concessions: [conc(square(101.0, 0.0, 0.1), { PROVINCE: province })] }));
      expect(r.outcome).toBe('review');
      expect(r.rule.rule).toBe('concession_status_unknown');
    }
  });
  it('a missing LEGAL_STAT, a lookalike status and a prototype key never pass', () => {
    for (const LEGAL_STAT of [undefined, null, '', 'hgu', 'HGU ', 'constructor', 7]) {
      const r = evaluateLegality(inside, layers({ concessions: [conc(square(101.0, 0.0, 0.1), { LEGAL_STAT })] }));
      if (LEGAL_STAT === 'HGU ') expect(r.outcome).toBe('pass'); // trimmed exact match only
      else expect(r.outcome, String(LEGAL_STAT)).toBe('review');
    }
  });
  it('a broken concession feature in the layer cannot turn a Review into a Pass or throw', () => {
    const broken = { type: 'Feature', properties: { PROVINCE: 'Riau', LEGAL_STAT: 'HGU' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [NaN, 1], [1, 1], [0, 0]]] } };
    const r = evaluateLegality(plot(square(101.8, 0.5, 0.02)), layers({ concessions: [broken, null, {}, { geometry: null }] }));
    expect(r.outcome).toBe('review');
  });
  it('a plot with zero area is Review', () => {
    const flat = { type: 'Polygon', coordinates: [[[101.02, 0.02], [101.03, 0.02], [101.04, 0.02], [101.02, 0.02]]] };
    expect(evaluateLegality(plot(flat), layers()).outcome).toBe('review');
  });
  it('every Review and Fail reason string says it is an indicative proxy with no legal authority', () => {
    const codes = ['unauthorized_land_use', 'concession_proxy_match', 'no_concession_match', 'concession_partial_overlap', 'concession_status_unknown', 'legality_layer_unavailable', 'legality_unrated'];
    for (const c of codes) {
      const m = makeReason(c, { coverage: 0.5, legalStat: 'HGU', why: 'x' });
      expect(m.messageEn, c).toMatch(/INDICATIVE PROXY, no legal authority/);
      expect(m.message, c).toMatch(/PROKSI INDIKATIF/);
    }
    expect(reasonSeverity('unauthorized_land_use')).toBe('fail');
    expect(reasonSeverity('concession_proxy_match')).toBe('info');
    for (const c of codes.slice(2)) expect(reasonSeverity(c), c).toBe('review');
  });
});

// seeded generator so a failure is reproducible
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

describe('property tests (seeded, 300 random plots each)', () => {
  const r = rng(42);
  const randSquareIn = (x0, y0, w) => { const d = 0.001 + r() * (w * 0.4); return square(x0 + r() * (w - d), y0 + r() * (w - d), d); };
  it('a plot strictly inside a known concession and outside protected areas always passes', () => {
    for (let i = 0; i < 300; i++) {
      const out = evaluateLegality(plot(randSquareIn(101.0, 0.0, 0.1)), layers());
      expect(out.rule.rule).toBe('concession_proxy_match');
    }
  });
  it('a plot strictly inside a protected area always fails, whatever the concessions say', () => {
    for (let i = 0; i < 300; i++) {
      const g = randSquareIn(101.5, 0.0, 0.1);
      expect(evaluateLegality(plot(g), layers()).outcome).toBe('fail');
      expect(evaluateLegality(plot(g), layers({ concessions: [] })).outcome).toBe('fail');
    }
  });
  it('a plot touching neither layer never passes and never fails', () => {
    for (let i = 0; i < 300; i++) {
      const out = evaluateLegality(plot(randSquareIn(102.5, 1.0, 0.3)), layers());
      expect(out.rule.rule).toBe('no_concession_match');
    }
  });
  it('feature order does not change the outcome', () => {
    const many = [conc(square(101.0, 0.0, 0.05)), conc(square(101.05, 0.0, 0.05)), conc(square(101.02, 0.04, 0.06), { LEGAL_STAT: 'no data' })];
    for (let i = 0; i < 100; i++) {
      const g = randSquareIn(101.0, 0.0, 0.1);
      const a = evaluateLegality(plot(g), layers({ concessions: many }));
      const b = evaluateLegality(plot(g), layers({ concessions: [...many].reverse() }));
      expect(b.rule.rule).toBe(a.rule.rule);
      expect(b.outcome).toBe(a.outcome);
    }
  });
  it('making every concession status unknown can only remove a Pass, never create one', () => {
    for (let i = 0; i < 200; i++) {
      const g = randSquareIn(100.98, -0.02, 0.14);
      const known = evaluateLegality(plot(g), layers());
      const unknown = evaluateLegality(plot(g), layers({ concessions: [conc(square(101.0, 0.0, 0.1), { LEGAL_STAT: 'no data' })] }));
      expect(unknown.outcome).not.toBe('pass');
      if (known.outcome === 'review') expect(unknown.outcome).toBe('review');
    }
  });
  it('never throws and never passes on arbitrary garbage input', () => {
    const junk = [null, undefined, NaN, 'x', 0, [], {}, { type: 'Polygon' }, { type: 'MultiPolygon', coordinates: [[[[NaN, NaN]]]] },
      { type: 'Polygon', coordinates: [[[1, 1], [1, 1], [1, 1], [1, 1]]] }, { type: 'Polygon', coordinates: 'abc' }, { type: 'Polygon', coordinates: [[['a', 'b'], [1, 2], [3, 4], ['a', 'b']]] }];
    for (const g of junk) for (const l of [layers(), {}, undefined, { concessions: junk, protectedAreas: junk }]) {
      const out = evaluateLegality(plot(g), l);
      expect(out.outcome).not.toBe('pass');
    }
  });
});

describe('legalityRulesetId binds the layer', () => {
  const base = yieldRulesetId();
  const d = { id: 'layer-a', version: 'v1', sha256: 'a'.repeat(64), featureCount: 795 };
  it('is the base id plus a +LEGAL hash, deterministic', () => {
    const id = legalityRulesetId(base, d);
    expect(id.startsWith(`${base}+LEGAL:0x`)).toBe(true);
    expect(id).toBe(legalityRulesetId(base, { ...d }));
    expect(base.startsWith(RULESET_VERSION)).toBe(true);
  });
  it('changes when the sha256, version, id or feature count changes', () => {
    const id = legalityRulesetId(base, d);
    for (const o of [{ sha256: 'b'.repeat(64) }, { version: 'v2' }, { id: 'layer-b' }, { featureCount: 796 }]) {
      expect(legalityRulesetId(base, { ...d, ...o })).not.toBe(id);
    }
    expect(legalityRulesetId(`${base}x`, d)).not.toBe(id);
  });
  it('rejects a malformed descriptor', () => {
    for (const bad of [undefined, null, {}, { ...d, sha256: 'A'.repeat(64) }, { ...d, sha256: 'ab' }, { ...d, version: '' }, { ...d, id: 5 }, { ...d, featureCount: -1 }, { ...d, featureCount: 1.5 }]) {
      expect(() => legalityRulesetId(base, bad)).toThrow(TypeError);
    }
    expect(() => legalityRulesetId('', d)).toThrow(TypeError);
  });
  it('constants are the documented ones', () => {
    expect(LEGALITY_RULE_VERSION).toBe('LEGALITY-PROXY-1');
    expect(FULL_COVERAGE).toBe(0.999);
    expect(KNOWN_LEGAL_STATUS).not.toContain('no data');
    expect(hasKnownLegalStatus({ LEGAL_STAT: 'IUP', PROVINCE: 'Riau' })).toBe(true);
    expect(hasKnownLegalStatus({ LEGAL_STAT: 'IUP' })).toBe(false);
  });
  it('binds optional supportedRegion descriptor when provided', () => {
    const reg = { id: 'reg-a', version: 'v1', sha256: 'e'.repeat(64), featureCount: 1 };
    const without = legalityRulesetId(base, d);
    const withReg = legalityRulesetId(base, { ...d, supportedRegion: reg });
    expect(withReg).not.toBe(without);
    expect(legalityRulesetId(base, { ...d, supportedRegion: { ...reg, sha256: 'f'.repeat(64) } })).not.toBe(withReg);
  });
});

describe('supportedRegion filter', () => {
  const region = { type: 'Feature', properties: { NAME: 'Indonesia' }, geometry: square(100.8, -0.2, 1.0) };
  const foreignProt = prot(square(103.4, 1.7, 0.2), 'Foreign Reserve');

  it('plot inside supportedRegion evaluates protectedAreas and concessions normally', () => {
    expect(evaluateLegality(plot(square(101.02, 0.02, 0.02)), layers({ supportedRegion: region })).outcome).toBe('pass');
    expect(evaluateLegality(plot(square(101.52, 0.02, 0.02)), layers({ supportedRegion: region })).outcome).toBe('fail');
  });
  it('plot outside supportedRegion is Review outside_supported_region, never Fail even on foreign protected overlap', () => {
    const r = evaluateLegality(plot(square(103.45, 1.75, 0.02)), layers({ protectedAreas: [foreignProt], supportedRegion: region }));
    expect(r.outcome).toBe('review');
    expect(r.rule.rule).toBe('outside_supported_region');
    expect(r.rule.inputs.notice).toBe(PROXY_NOTICE);
    expect(reasonSeverity('outside_supported_region')).toBe('review');
    expect(makeReason('outside_supported_region').severity).toBe('review');
  });
  it('plot straddling supportedRegion boundary is Review outside_supported_region', () => {
    const r = evaluateLegality(plot(square(101.79, 0.02, 0.02)), layers({ supportedRegion: region }));
    expect(r.outcome).toBe('review');
    expect(r.rule.rule).toBe('outside_supported_region');
  });
  it('accepts FeatureCollection, Polygon, Feature[] and fails closed on invalid supportedRegion', () => {
    const inside = plot(square(101.02, 0.02, 0.02));
    expect(evaluateLegality(inside, layers({ supportedRegion: { type: 'FeatureCollection', features: [region] } })).outcome).toBe('pass');
    expect(evaluateLegality(inside, layers({ supportedRegion: region.geometry })).outcome).toBe('pass');
    expect(evaluateLegality(inside, layers({ supportedRegion: [region] })).outcome).toBe('pass');
    expect(evaluateLegality(inside, layers({ supportedRegion: [] })).rule.rule).toBe('outside_supported_region');
    expect(evaluateLegality(inside, layers({ supportedRegion: 'invalid' })).rule.rule).toBe('legality_layer_unavailable');
  });
});
