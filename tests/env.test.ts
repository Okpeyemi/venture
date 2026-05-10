import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';

describe('parseEnv', () => {
  const valid = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJfake',
    SUPABASE_SERVICE_ROLE_KEY: 'eyJsecret',
    VOYAGE_API_KEY: 'pa-test-key',
    ADMIN_EMAIL_WHITELIST: 'a@b.com,c@d.com',
    CLIENT_TOKEN_SECRET: 'a'.repeat(32),
    DAILY_LLM_SPEND_CAP_EUR: '5',
    DEFAULT_CLIENT_TOKEN_TTL_DAYS: '30',
  };

  it('parses a valid env object', () => {
    const env = parseEnv(valid);
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe('https://abc.supabase.co');
    expect(env.ADMIN_EMAIL_WHITELIST).toEqual(['a@b.com', 'c@d.com']);
    expect(env.DAILY_LLM_SPEND_CAP_EUR).toBe(5);
    expect(env.DEFAULT_CLIENT_TOKEN_TTL_DAYS).toBe(30);
  });

  it('throws when a required field is missing', () => {
    const { NEXT_PUBLIC_SUPABASE_URL: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('throws when CLIENT_TOKEN_SECRET is too short', () => {
    expect(() => parseEnv({ ...valid, CLIENT_TOKEN_SECRET: 'short' })).toThrow();
  });

  it('throws when ADMIN_EMAIL_WHITELIST has no entries', () => {
    expect(() => parseEnv({ ...valid, ADMIN_EMAIL_WHITELIST: '' })).toThrow();
  });

  it('throws when VOYAGE_API_KEY is missing', () => {
    const { VOYAGE_API_KEY: _omit, ...rest } = valid;
    expect(() => parseEnv(rest)).toThrow(/VOYAGE_API_KEY/);
  });
});
