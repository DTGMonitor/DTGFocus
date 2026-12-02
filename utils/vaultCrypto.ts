/**
 * Client-side encryption for the admin password vault.
 *
 * Every admin unlocks the same vault with one shared passphrase. The passphrase
 * is stretched with PBKDF2-SHA256 (salt and iteration count stored in
 * `vault_settings`) into a non-extractable AES-256-GCM key that lives only in
 * this tab's memory. Supabase stores base64 IV + ciphertext and never sees the
 * passphrase, the key or a plaintext secret.
 *
 * See .kiro/specs/password-vault/migrations/001_password_vault.sql.
 */

export const VAULT_ITERATIONS = 600_000; // OWASP 2023 guidance for PBKDF2-SHA256
const VERIFIER_TEXT = 'dtg-focus-vault-v1';

export interface VaultSecret {
  username: string;
  password: string;
  url: string;
  notes: string;
}

export interface Sealed {
  iv: string;
  ciphertext: string;
}

export interface VaultParams {
  salt: string;
  iterations: number;
  verifier_iv: string;
  verifier_ct: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser does not support Web Crypto (the vault needs HTTPS).');
  return s;
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(passphrase: string, saltB64: string, iterations: number): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', salt: fromBase64(saltB64), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealText(key: CryptoKey, text: string): Promise<Sealed> {
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ct)) };
}

/** Throws if the key is wrong or the ciphertext was altered (GCM tag check). */
export async function openText(key: CryptoKey, sealed: Sealed): Promise<string> {
  const pt = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64(sealed.iv) },
    key,
    fromBase64(sealed.ciphertext),
  );
  return dec.decode(pt);
}

export async function sealSecret(key: CryptoKey, secret: VaultSecret): Promise<Sealed> {
  return sealText(key, JSON.stringify(secret));
}

export async function openSecret(key: CryptoKey, sealed: Sealed): Promise<VaultSecret> {
  const raw = JSON.parse(await openText(key, sealed));
  return {
    username: String(raw?.username ?? ''),
    password: String(raw?.password ?? ''),
    url: String(raw?.url ?? ''),
    notes: String(raw?.notes ?? ''),
  };
}

/** New salt + verifier for a passphrase: what `vault_settings` stores. */
export async function createVaultParams(
  passphrase: string,
  iterations = VAULT_ITERATIONS,
): Promise<{ params: VaultParams; key: CryptoKey }> {
  const salt = toBase64(randomBytes(16));
  const key = await deriveKey(passphrase, salt, iterations);
  const v = await sealText(key, VERIFIER_TEXT);
  return { params: { salt, iterations, verifier_iv: v.iv, verifier_ct: v.ciphertext }, key };
}

/** The key for `passphrase`, or null if it is the wrong passphrase. */
export async function unlockVault(passphrase: string, params: VaultParams): Promise<CryptoKey | null> {
  const key = await deriveKey(passphrase, params.salt, params.iterations);
  try {
    const text = await openText(key, { iv: params.verifier_iv, ciphertext: params.verifier_ct });
    return text === VERIFIER_TEXT ? key : null;
  } catch {
    return null;
  }
}

const SETS = {
  lower: 'abcdefghijkmnopqrstuvwxyz',
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  digits: '23456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?',
};

/** Random password with at least one character from each set (no look-alikes like l/1/O/0). */
export function generatePassword(length = 20): string {
  const n = Math.max(8, Math.min(128, Math.floor(length)));
  const sets = Object.values(SETS);
  const all = sets.join('');
  const pick = (chars: string) => {
    // Rejection sampling: no modulo bias.
    const limit = 256 - (256 % chars.length);
    for (;;) {
      const b = randomBytes(1)[0];
      if (b < limit) return chars[b % chars.length];
    }
  };
  const out = sets.map(pick);
  while (out.length < n) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor((randomBytes(4).reduce((a, b) => a * 256 + b, 0) / 2 ** 32) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}
