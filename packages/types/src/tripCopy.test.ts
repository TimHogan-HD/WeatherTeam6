import { describe, expect, it } from 'vitest';
import { rainChanceShare } from './tripCopy.js';

describe('rainChanceShare', () => {
  it('is the share of members wet, and unknown rather than zero without a count', () => {
    expect(rainChanceShare({ members_wet: 9, member_count: 50 })).toBe(0.18);
    expect(rainChanceShare({ members_wet: null, member_count: 50 })).toBeNull();
    expect(rainChanceShare({ members_wet: 0, member_count: 0 })).toBeNull();
  });
});
