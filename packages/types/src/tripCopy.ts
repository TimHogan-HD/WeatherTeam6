import type { OutlookDay } from './index.js';

type MemberCounts = Pick<OutlookDay, 'members_wet' | 'member_count'>;

/** The chance of measurable rain, `members_wet / member_count`. `null` when unknown, never 0. */
export function rainChanceShare(day: MemberCounts): number | null {
  if (day.members_wet === null || day.member_count <= 0) return null;
  return day.members_wet / day.member_count;
}
