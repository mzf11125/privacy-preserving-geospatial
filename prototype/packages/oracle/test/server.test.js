import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { createOracle } from '../src/oracle.js';
import { createOracleServer } from '../src/server.js';
import { setInternalErrorLogger, getInternalErrorCounts } from '@geotrace/core';

const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const sq = (lng, lat, d = 0.002) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] });
const good = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000bEEF', amountWei: '1', plots: [{ plot_id: 'Y', geometry: sq(101.5, 0.1) }] };

describe('F7 oracle HTTP errors', () => {
  const oracle = createOracle({ chain, layers: { layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [] }) }, datasetEpoch: 1, wallet: '0x1111111111111111111111111111111111111111' });
  const server = createOracleServer(oracle, { maxBodyBytes: 20_000 });
  let base;
  beforeAll(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
  afterAll(() => new Promise((r) => server.close(r)));
  const post = (body, path = '/attest') => fetch(base + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

  it('200 and a signature for a good manifest', async () => {
    const r = await post(good);
    expect(r.status).toBe(200);
    expect((await r.json()).signed).toBe(true);
  });
  it.each([['object', { a: 1 }], ['string', '5'], ['array', [5]]])('a %s declaredAreaHa is not signed (declared_area_invalid, Review)', async (_n, v) => {
    const r = await post({ ...good, plots: [{ ...good.plots[0], declaredAreaHa: v }] });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.signed).toBe(false);
    expect(j.refusal.verdict).toBe('Review');
    expect(j.refusal.reasons).toContain('declared_area_invalid');
  });
  it('400 for invalid JSON', async () => {
    const r = await post('{not json');
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('invalid_json');
  });
  it.each([
    ['malformed receiver', { ...good, receiver: '0x12' }, 'receiver'],
    ['object receiver', { ...good, receiver: { a: 1 } }, 'receiver'],
    ['negative amount', { ...good, amountWei: '-5' }, 'amountWei'],
    ['huge amount', { ...good, amountWei: '9'.repeat(100) }, 'amountWei'],
  ])('422 with the field named for %s', async (_n, body, field) => {
    const r = await post(body);
    expect(r.status).toBe(422);
    const j = await r.json();
    expect(j.error).toBe('invalid_manifest');
    expect(j.issues.map((i) => i.field)).toContain(field);
  });
  it('422 for a JSON body that is not an object', async () => {
    expect((await post('[1,2]')).status).toBe(422);
    expect((await post('null')).status).toBe(422);
  });
  it('200 and signed:false for a 5,000 level GeometryCollection body, never a 500', async () => {
    const r = await post(`{"plots":[{"plot_id":"a","geometry":{"type":"GeometryCollection","geometries":[${'['.repeat(5000)}1${']'.repeat(5000)}]}}]}`);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.signed).toBe(false);
    expect(j.refusal.reasons).toEqual(['manifest_too_large']);
  });
  it('413 for a body over the limit', async () => {
    const r = await post({ ...good, notes: 'x'.repeat(30_000) });
    expect(r.status).toBe(413);
  });
  it('404 for another path and 405 for another method', async () => {
    expect((await post(good, '/other')).status).toBe(404);
    expect((await fetch(`${base}/attest`)).status).toBe(405);
  });
});

describe('signer or KMS outage is a 5xx, never a 200 Refused', () => {
  const failing = { ...chain, signTypedData: async () => { throw new Error('KMS unavailable: connection refused'); } };
  const oracle = createOracle({ chain: failing, layers: { layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [] }) }, datasetEpoch: 1, wallet: '0x1111111111111111111111111111111111111111' });
  const server = createOracleServer(oracle);
  let base;
  beforeAll(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
  afterAll(() => new Promise((r) => server.close(r)));

  it('oracle.attest throws OracleInfrastructureError signer_unavailable, nothing is signed', async () => {
    const logged = [];
    setInternalErrorLogger((c, d) => logged.push({ c, d }));
    const before = getInternalErrorCounts().signer_unavailable;
    await expect(oracle.attest(good)).rejects.toMatchObject({ name: 'OracleInfrastructureError', reason: 'signer_unavailable' });
    expect(getInternalErrorCounts().signer_unavailable).toBe(before + 1);
    expect(logged[0].d.message).toContain('KMS unavailable');
    expect(logged[0].d.stack).toContain('KMS unavailable');
    setInternalErrorLogger();
  });
  it('HTTP 503 with error signer_unavailable, no signature, and the message is not leaked to the client', async () => {
    setInternalErrorLogger(() => {});
    const r = await fetch(`${base}/attest`, { method: 'POST', body: JSON.stringify(good) });
    expect(r.status).toBe(503);
    const text = await r.text();
    expect(JSON.parse(text)).toEqual({ error: 'signer_unavailable' });
    expect(text).not.toContain('KMS');
    setInternalErrorLogger();
  });
  it('hostile input still gets a 200 refusal with no signature while the signer is down', async () => {
    const r = await fetch(`${base}/attest`, { method: 'POST', body: `{"plots":[{"plot_id":"a","geometry":{"type":"GeometryCollection","geometries":[${'['.repeat(5000)}1${']'.repeat(5000)}]}}]}` });
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.signed).toBe(false);
    expect(j.signature).toBeUndefined();
  });
});
