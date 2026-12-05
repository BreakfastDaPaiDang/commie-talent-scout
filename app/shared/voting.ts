export const votingStart = '2026-11';
export const votingStartUtc = '2026-10-31T16:00:00.000Z';
export function votingMonth(at: string) {
  return new Date(Date.parse(at) + 8 * 3600000).toISOString().slice(0, 7);
}
export function monthDistance(from: string, to: string) {
  const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  return index(to) - index(from);
}
export type Credit = {
  at: string; points: number; kind: 'observation' | 'archive' | 'task' | 'knowledge';
  title: string; url: string;
};
export type VotingRecord = {
  account: string; name: string; membership: string | null; eligible: boolean; held: boolean;
  month: string; threshold: number; points: number; lastQualified: string | null;
  history: {month: string; points: number}[]; evidence: Credit[];
};
export type VotingOverview = {
  record: VotingRecord;
  totals: {followed: number; pendingFollowUp: number; completed: number; open: number; adopted: number; pendingKnowledge: number};
};
export function summarizeVoting(account: string, name: string, membership: string | null, eligible: boolean,
  credits: Credit[], month: string, threshold: number): VotingRecord {
  const totals = new Map<string, number>();
  for (const credit of credits) {
    const period = votingMonth(credit.at);
    if (period >= votingStart && period <= month) totals.set(period, (totals.get(period) ?? 0) + credit.points);
  }
  const history = [...totals].sort(([a], [b]) => b.localeCompare(a)).map(([month, points]) => ({month, points}));
  const lastQualified = history.find(row => row.points >= threshold)?.month ?? null;
  return {account, name, membership, eligible, month, threshold, points: totals.get(month) ?? 0, lastQualified,
    held: eligible && !!lastQualified && monthDistance(lastQualified, month) <= 2,
    history, evidence: credits.filter(c => votingMonth(c.at) >= votingStart).sort((a,b) => b.at.localeCompare(a.at))};
}
