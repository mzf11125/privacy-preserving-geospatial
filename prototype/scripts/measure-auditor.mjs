#!/usr/bin/env node
// Measures AES-256-GCM plot-secret ciphertext size and encrypt/decrypt time
// over the 67 fixed corpus plots. Keys are generated at runtime and never
// written to disk. No network, no chain, no new dependency.
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import {
  generateAuditorKeyPair, generateDossierDataKey,
  encryptPlotSecret, decryptPlotSecret,
} from '@geotrace/core';

const root = new URL('../', import.meta.url);
const corpus = JSON.parse(readFileSync(new URL('data/corpus/corpus.geojson', root), 'utf8')).features;
if (corpus.length !== 67) throw new Error(`expected 67 corpus plots, got ${corpus.length}`);
const auditor = generateAuditorKeyPair();
void auditor;
const dataKey = generateDossierDataKey();
const encryptMs = [];
const decryptMs = [];
const sizes = [];
for (const f of corpus) {
  const secret = JSON.stringify({
    geometry: f.geometry,
    area: 5,
    claimedKg: 100,
    harvests: [{ date: '2026-01-05', kg: 100 }],
  });
  const scope = { dossierId: 'measure', plotId: f.properties.id };
  const t0 = performance.now();
  const envelope = encryptPlotSecret(secret, dataKey, scope);
  const t1 = performance.now();
  const plain = decryptPlotSecret(envelope, dataKey, scope);
  const t2 = performance.now();
  if (plain !== secret) throw new Error('round trip failed');
  encryptMs.push(t1 - t0);
  decryptMs.push(t2 - t1);
  sizes.push(Buffer.byteLength(JSON.stringify(envelope), 'utf8'));
}
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const result = {
  plots: corpus.length,
  algorithm: 'aes-256-gcm, x25519/hkdf-sha256 data key wrapping',
  medianCiphertextBytes: median(sizes),
  minCiphertextBytes: Math.min(...sizes),
  maxCiphertextBytes: Math.max(...sizes),
  medianEncryptMs: Number(median(encryptMs).toFixed(4)),
  medianDecryptMs: Number(median(decryptMs).toFixed(4)),
  measuredLocally: true,
  keysGeneratedAtRuntime: true,
};
writeFileSync(new URL('results/auditor-crypto.json', root), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
