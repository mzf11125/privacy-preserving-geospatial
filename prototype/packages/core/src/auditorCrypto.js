import {
  createCipheriv, createDecipheriv, createPrivateKey, createPublicKey,
  diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, createHash,
} from 'node:crypto';

/**
 * Auditor-only secrets in the dossier.
 *
 * One random data key per dossier encrypts every plot's secret fields with
 * AES-256-GCM (AEAD). The data key is wrapped separately to each registered
 * auditor public key with X25519 key agreement and HKDF-SHA256. Any one listed
 * auditor can unwrap the key and read the secrets, nobody else can.
 *
 * node:crypto supplies all primitives, so no dependency is added. Test keys are
 * generated in tests and never committed.
 *
 * The ciphertext and the wrapped keys live in the off-chain dossier and are
 * covered by dossier_hash, and therefore by the on chain anchor. The secrets
 * themselves are deliberately NOT put on chain: a public chain is permanent,
 * so a later auditor key leak would expose every historical plot.
 */
export const PLOT_SECRET_ALG = 'aes-256-gcm-v1';
export const KEY_WRAP_ALG = 'x25519-hkdf-sha256-aes-256-gcm-v1';
const HKDF_INFO = Buffer.from('eudr-dossier-data-key-v1', 'utf8');
const KEY_ID_PREFIX = 'aud-';

export function generateAuditorKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const publicDer = publicKey.export({ type: 'spki', format: 'der' });
  const privateDer = privateKey.export({ type: 'pkcs8', format: 'der' });
  return {
    publicKey: publicDer.toString('base64'),
    privateKey: privateDer.toString('base64'),
    keyId: auditorKeyId(publicDer.toString('base64')),
  };
}

export function auditorKeyId(publicKeyBase64) {
  const der = Buffer.from(publicKeyBase64, 'base64');
  return KEY_ID_PREFIX + createHash('sha256').update(der).digest('hex').slice(0, 16);
}

export function generateDossierDataKey() {
  return randomBytes(32);
}

const aad = (scope) => Buffer.from(JSON.stringify(scope), 'utf8');

export function encryptPlotSecret(plaintext, dataKey, { dossierId, plotId }) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', dataKey, iv, { authTagLength: 16 });
  cipher.setAAD(aad({ dossierId, plotId }));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()]);
  return {
    v: 1,
    alg: PLOT_SECRET_ALG,
    iv: iv.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptPlotSecret(envelope, dataKey, { dossierId, plotId }) {
  if (!envelope || envelope.alg !== PLOT_SECRET_ALG || envelope.v !== 1) {
    throw new Error('unsupported plot secret envelope');
  }
  const decipher = createDecipheriv('aes-256-gcm', dataKey, Buffer.from(envelope.iv, 'base64'), { authTagLength: 16 });
  decipher.setAAD(aad({ dossierId, plotId }));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

function deriveKey(privateKeyObject, publicKeyObject, salt) {
  const shared = diffieHellman({ privateKey: privateKeyObject, publicKey: publicKeyObject });
  return Buffer.from(hkdfSync('sha256', shared, salt, HKDF_INFO, 32));
}

/** Wrap the dossier data key to one auditor public key. */
export function wrapDataKeyToAuditor(dataKey, auditorPublicKeyBase64, keyId, context) {
  const ephemeral = generateKeyPairSync('x25519');
  const ephemeralDer = ephemeral.publicKey.export({ type: 'spki', format: 'der' });
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = deriveKey(
    ephemeral.privateKey,
    createPublicKey({ key: Buffer.from(auditorPublicKeyBase64, 'base64'), format: 'der', type: 'spki' }),
    salt,
  );
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(String(context), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(dataKey), cipher.final()]);
  return {
    v: 1,
    alg: KEY_WRAP_ALG,
    keyId,
    ephemeralPublicKey: ephemeralDer.toString('base64'),
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

/** Unwrap the dossier data key with one auditor private key. */
export function unwrapDataKeyForAuditor(wrapped, auditorPrivateKeyBase64, context) {
  if (!wrapped || wrapped.alg !== KEY_WRAP_ALG || wrapped.v !== 1) throw new Error('unsupported key wrap envelope');
  const salt = Buffer.from(wrapped.salt, 'base64');
  const iv = Buffer.from(wrapped.iv, 'base64');
  const key = deriveKey(
    createPrivateKey({ key: Buffer.from(auditorPrivateKeyBase64, 'base64'), format: 'der', type: 'pkcs8' }),
    createPublicKey({ key: Buffer.from(wrapped.ephemeralPublicKey, 'base64'), format: 'der', type: 'spki' }),
    salt,
  );
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(String(context), 'utf8'));
  decipher.setAuthTag(Buffer.from(wrapped.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(wrapped.ciphertext, 'base64')),
    decipher.final(),
  ]);
}
