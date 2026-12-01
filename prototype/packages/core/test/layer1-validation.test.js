import { describe, it, expect } from 'vitest';
import { extractEvidenceBundle, InvalidManifestError, validateIntent } from '../src/index.js';

const ok = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000bEEF', amountWei: '1000', plots: [] };
const issuesOf = (m) => { try { extractEvidenceBundle(m); return null; } catch (e) { expect(e).toBeInstanceOf(InvalidManifestError); return e.issues.map((i) => i.field); } };

describe('F7 Layer 1 intent validation', () => {
  it('accepts a well-formed intent', () => {
    expect(extractEvidenceBundle(ok).bundle.intent).toEqual({ escrowId: ok.escrowId, payee: ok.receiver, amount: '1000' });
  });
  it('accepts a manifest with no intent fields at all', () => {
    expect(extractEvidenceBundle({ plots: [] }).bundle.intent).toEqual({ escrowId: null, payee: null, amount: null });
  });
  it.each([
    ['too short', '0x1234'],
    ['no 0x prefix', 'bEEF000000000000000000000000000000000000'],
    ['non-hex characters', '0xZZ00000000000000000000000000000000000000'],
    ['41 hex characters', `0x${'a'.repeat(41)}`],
    ['empty string', ''],
  ])('rejects malformed receiver (%s)', (_n, receiver) => { expect(issuesOf({ ...ok, receiver })).toContain('receiver'); });
  it.each([
    ['object', { address: ok.receiver }],
    ['array', [ok.receiver]],
    ['number', 12345],
    ['boolean', true],
  ])('rejects a non-string receiver (%s)', (_n, receiver) => { expect(issuesOf({ ...ok, receiver })).toContain('receiver'); });
  it.each([
    ['negative', '-1'],
    ['negative number', -5],
    ['decimal', '1.5'],
    ['hex', '0x10'],
    ['exponent', '1e18'],
    ['leading zeros', '007'],
    ['above uint256', (2n ** 256n).toString()],
    ['huge digits', '9'.repeat(200)],
    ['number type', 1000],
    ['object', { v: 1 }],
    ['empty', ''],
  ])('rejects bad amount (%s)', (_n, amountWei) => { expect(issuesOf({ ...ok, amountWei })).toContain('amountWei'); });
  it('accepts exactly uint256 max and zero', () => {
    expect(issuesOf({ ...ok, amountWei: (2n ** 256n - 1n).toString() })).toBeNull();
    expect(issuesOf({ ...ok, amountWei: '0' })).toBeNull();
  });
  it('rejects a short escrowId', () => { expect(issuesOf({ ...ok, escrowId: '0x6573' })).toContain('escrowId'); });
  it('rejects non-object manifests', () => {
    for (const m of [null, undefined, 'x', 3, [], true]) expect(issuesOf(m)).toContain('manifest');
  });
  it('rejects a non-array plots field and too many plots', () => {
    expect(issuesOf({ ...ok, plots: {} })).toContain('plots');
    expect(issuesOf({ ...ok, plots: new Array(501).fill({}) })).toContain('plots');
  });
  it('reports every problem at once', () => {
    expect(issuesOf({ ...ok, receiver: 'x', amountWei: '-1', escrowId: '0x1' }).sort()).toEqual(['amountWei', 'escrowId', 'receiver']);
  });
  it('validateIntent never returns an unvalidated value', () => {
    const { intent, issues } = validateIntent({ receiver: { a: 1 }, amountWei: '-1' });
    expect(issues).toHaveLength(2);
    expect(intent).toEqual({ escrowId: null, payee: null, amount: null });
  });
});
