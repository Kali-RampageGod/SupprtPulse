import { describe, expect, it } from 'vitest';
import {
  extractBearerToken,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/server/auth';

describe('server auth and tenant session tokens', () => {
  it('hashes and verifies passwords with scrypt + unique salts', () => {
    const first = hashPassword('Sup3rS3cure!');
    const second = hashPassword('Sup3rS3cure!');

    expect(first.salt).not.toBe(second.salt);
    expect(verifyPassword('Sup3rS3cure!', first.salt, first.hash)).toBe(true);
    expect(verifyPassword('WrongPassword', first.salt, first.hash)).toBe(false);
  });

  it('signs and verifies tenant-scoped Bearer tokens and rejects tampered payloads', () => {
    const token = signSessionToken({
      userId: 'usr_1',
      memberId: 'mem_1',
      tenantId: 'tnt_acme',
      email: 'claire@acmecloud.io',
      name: 'Claire Lindholm',
      role: 'Owner',
    });

    const verified = verifySessionToken(token);
    expect(verified?.tenantId).toBe('tnt_acme');
    expect(verified?.email).toBe('claire@acmecloud.io');

    // Tamper with signature
    const [payloadPart] = token.split('.');
    const tampered = `${payloadPart}.invalidsignature`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('extracts Bearer tokens cleanly from Authorization headers', () => {
    expect(extractBearerToken('Bearer abc.def')).toBe('abc.def');
    expect(extractBearerToken('Basic xyz')).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });
});
