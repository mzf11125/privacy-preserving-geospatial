import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { loadAgeTiles, createOracle, buildTileManifest } from '../src/index.js';
import { writeSyntheticGeoTiff } from './synthTiff.js';

const sq = (lng, lat, d = 0.002) => ({
  type: 'Polygon',
  coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]],
});

describe('ageLayer with synthetic GeoTIFF rasters', () => {
  let dir;
  let ageLayer;
  let oracle;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'geotrace-age-test-'));
    // 10x10 raster at 0.001 deg/px (~111 m/px) covering lon [101.000, 101.010], lat [0.000, 0.010]
    const pixels = new Array(100).fill(0);
    // Top-left 4x4 (lon 101.000..101.004, lat 0.006..0.010): planted 2010 -> age 11 at ref 2021 (prime)
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) pixels[r * 10 + c] = 2010;
    // Top-right 4x4 (lon 101.006..101.010, lat 0.006..0.010): half 2010 (prime), half 1995 (old) -> mixed
    for (let r = 0; r < 4; r++) {
      for (let c = 6; c < 8; c++) pixels[r * 10 + c] = 2010;
      for (let c = 8; c < 10; c++) pixels[r * 10 + c] = 1995;
    }
    // Bottom-left 4x4 (lon 101.000..101.004, lat 0.000..0.004): 0 (non-palm)
    // Bottom-right 4x4 (lon 101.006..101.010, lat 0.000..0.004): planted 2022 -> future relative to 2021
    for (let r = 6; r < 10; r++) for (let c = 6; c < 10; c++) pixels[r * 10 + c] = 2022;

    writeSyntheticGeoTiff(join(dir, 'synth.tif'), {
      width: 10, height: 10, originX: 101.0, originY: 0.010, scaleX: 0.001, scaleY: 0.001, pixels,
    });

    const manifestPath = join(dir, 'manifest.json');
    writeFileSync(manifestPath, JSON.stringify(buildTileManifest(dir, 'synthetic')));
    ageLayer = loadAgeTiles(dir, { doi: '10.0000/test', version: 'test-1', sha256: 'abc123' }, { manifestPath });
    const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
    oracle = createOracle({
      chain: { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) },
      layers: {
        layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [] }),
        ageFor: ageLayer.ageFor,
        ageDataset: ageLayer.datasetMeta,
      },
      datasetEpoch: 1,
      wallet: '0x1111111111111111111111111111111111111111',
      now: () => 1_700_000_000_000,
    });
  });

  afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

  it('derives prime age class from synthetic GeoTIFF and signs within cap', async () => {
    const res = ageLayer.ageFor(sq(101.001, 0.007, 0.002), { referenceYear: 2021 });
    expect(res.ok).toBe(true);
    expect(res.ageClass).toBe('prime');
    expect(res.majorityPlantingYear).toBe(2010);
    expect(res.majorityShare).toBeCloseTo(1, 6);

    const r = await oracle.attest({
      escrowId: `0x${'ab'.repeat(32)}`,
      receiver: '0x000000000000000000000000000000000000beef',
      amountWei: '1',
      plots: [{ plot_id: 'p1', geometry: sq(101.001, 0.007, 0.002) }],
      deliveries: [{ plot_id: 'p1', ffbKg: 100 }],
    });
    expect(r.signed).toBe(true);
    expect(r.geo.production.ok).toBe(true);
  });

  it('fails closed on non-palm plot (no_palm_pixels)', async () => {
    const r = await oracle.attest({
      escrowId: `0x${'ab'.repeat(32)}`,
      receiver: '0x000000000000000000000000000000000000beef',
      amountWei: '1',
      plots: [{ plot_id: 'p0', geometry: sq(101.001, 0.001, 0.002) }],
      deliveries: [{ plot_id: 'p0', ffbKg: 1 }],
    });
    expect(r.signed).toBe(false);
    expect(r.refusal.verdict).toBe('Review');
    expect(r.geo.production.unrated[0].why).toBe('no_palm_pixels');
  });

  it('fails closed on mixed-age plot beyond tolerance (mixed_age_classes)', async () => {
    const r = await oracle.attest({
      escrowId: `0x${'ab'.repeat(32)}`,
      receiver: '0x000000000000000000000000000000000000beef',
      amountWei: '1',
      plots: [{ plot_id: 'pm', geometry: sq(101.006, 0.006, 0.004) }],
      deliveries: [{ plot_id: 'pm', ffbKg: 1 }],
    });
    expect(r.signed).toBe(false);
    expect(r.geo.production.unrated[0].why).toBe('mixed_age_classes');
  });

  it('fails closed on plot outside tiles (outside_tiles)', async () => {
    const r = await oracle.attest({
      escrowId: `0x${'ab'.repeat(32)}`,
      receiver: '0x000000000000000000000000000000000000beef',
      amountWei: '1',
      plots: [{ plot_id: 'po', geometry: sq(102.5, 0.5, 0.002) }],
      deliveries: [{ plot_id: 'po', ffbKg: 1 }],
    });
    expect(r.signed).toBe(false);
    expect(r.geo.production.unrated[0].why).toBe('outside_tiles');
  });

  it('fails closed when planting year is after referenceYear (2022 at ref 2021), but rates at ref 2026', () => {
    const at2021 = ageLayer.ageFor(sq(101.007, 0.001, 0.002), { referenceYear: 2021 });
    expect(at2021.ok).toBe(false);
    expect(at2021.why).toBe('invalid_planting_year');

    const at2026 = ageLayer.ageFor(sq(101.007, 0.001, 0.002), { referenceYear: 2026 });
    expect(at2026.ok).toBe(true);
    expect(at2026.ageClass).toBe('young');
  });
});
