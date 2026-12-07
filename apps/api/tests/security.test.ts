import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptSecret, encryptSecret, hashPassword, newTotpSecret, totp, verifyPassword, verifyTotp } from '../src/security.js';

process.env.SESSION_SECRET = 'test-only-secret-with-at-least-thirty-two-characters';

test('password hashes use per-password salts and reject wrong passwords', async () => {
  const first = await hashPassword('A unique strong password 123!');
  const second = await hashPassword('A unique strong password 123!');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('A unique strong password 123!', first), true);
  assert.equal(await verifyPassword('wrong password', first), false);
});

test('TOTP accepts the current and adjacent time step only', () => {
  const secret = newTotpSecret();
  const at = 1_700_000_000_000;
  const code = totp(secret, at);
  assert.equal(verifyTotp(secret, code, at), true);
  assert.equal(verifyTotp(secret, code, at + 30_000), true);
  assert.equal(verifyTotp(secret, code, at + 90_000), false);
});

test('encrypted MFA secrets reject altered ciphertext', () => {
  const encrypted = encryptSecret('JBSWY3DPEHPK3PXP');
  assert.equal(decryptSecret(encrypted), 'JBSWY3DPEHPK3PXP');
  const [iv, tag, payload] = encrypted.split('.');
  assert(iv && tag && payload);
  const tampered = `${iv}.${tag[0] === 'A' ? 'B' : 'A'}${tag.slice(1)}.${payload}`;
  assert.throws(() => decryptSecret(tampered));
});
