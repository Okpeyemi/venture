import { describe, expect, it } from 'vitest';
import { isAuthorizedEmail } from '@/lib/auth/whitelist';

describe('isAuthorizedEmail', () => {
  const whitelist = ['admin@example.com', 'second@example.com'];

  it('returns true for an exact match', () => {
    expect(isAuthorizedEmail('admin@example.com', whitelist)).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isAuthorizedEmail('ADMIN@Example.com', whitelist)).toBe(true);
  });

  it('returns false for an email not in the list', () => {
    expect(isAuthorizedEmail('attacker@evil.com', whitelist)).toBe(false);
  });

  it('returns false for null/undefined/empty input', () => {
    expect(isAuthorizedEmail(null, whitelist)).toBe(false);
    expect(isAuthorizedEmail(undefined, whitelist)).toBe(false);
    expect(isAuthorizedEmail('', whitelist)).toBe(false);
  });
});
