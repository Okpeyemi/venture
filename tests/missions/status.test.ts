import { describe, expect, it } from 'vitest';
import { canTransition, nextStatuses, STATUS_LABEL } from '@/lib/missions/status';

describe('canTransition', () => {
  it('allows draft → targeting', () => {
    expect(canTransition('draft', 'targeting')).toBe(true);
  });
  it('rejects draft → published (must go through targeting + shortlisted)', () => {
    expect(canTransition('draft', 'published')).toBe(false);
  });
  it('allows shortlisted → published', () => {
    expect(canTransition('shortlisted', 'published')).toBe(true);
  });
  it('allows backward shortlisted → targeting', () => {
    expect(canTransition('shortlisted', 'targeting')).toBe(true);
  });
  it('allows archive from any non-published state', () => {
    expect(canTransition('draft', 'archived')).toBe(true);
    expect(canTransition('targeting', 'archived')).toBe(true);
    expect(canTransition('shortlisted', 'archived')).toBe(true);
    expect(canTransition('published', 'archived')).toBe(true);
  });
  it('allows resurrecting archived → draft', () => {
    expect(canTransition('archived', 'draft')).toBe(true);
  });
  it('rejects archived → published directly', () => {
    expect(canTransition('archived', 'published')).toBe(false);
  });
});

describe('nextStatuses', () => {
  it('returns the current status as a no-op option', () => {
    expect(nextStatuses('draft')).toContain('draft');
  });
});

describe('STATUS_LABEL', () => {
  it('has a French label per status', () => {
    expect(STATUS_LABEL.draft).toBe('Brouillon');
    expect(STATUS_LABEL.shortlisted).toBe('Shortlistée');
  });
});
