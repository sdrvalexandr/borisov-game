export interface LeaderboardEntry {
  rank: number;
  name: string;
  score: number;
}

export interface ScoreSubmission {
  rank: number;
  name: string;
  score: number;
  submitted: number;
  improved: boolean;
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const response = await fetch('/api/leaderboard');
  if (!response.ok) throw new Error('Не удалось загрузить таблицу');
  const body = await response.json() as { entries?: LeaderboardEntry[] };
  return Array.isArray(body.entries) ? body.entries : [];
}

export async function submitScore(name: string, score: number): Promise<ScoreSubmission> {
  const response = await fetch('/api/leaderboard', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, score }),
  });
  const body = await response.json().catch(() => null) as (ScoreSubmission & { error?: string }) | null;
  if (!response.ok || !body || typeof body.rank !== 'number') {
    throw new Error(body?.error || 'Не удалось записать результат');
  }
  return body;
}
