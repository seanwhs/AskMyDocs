// Local mastery tracker (localStorage only) + JSON export/import.
export type LabEntry = { completed: boolean; at: string; score?: number };
export type SelfCheck = { correct: boolean; at: string };
export type Mastery = {
  version: 1;
  visited: Record<string, string>;      // pageId -> ISO timestamp
  labs: Record<string, LabEntry>;       // labId -> entry
  selfCheck: Record<string, SelfCheck>; // questionId -> entry
  game: { highScore: number; at: string } | null;
};
const KEY = "aizp.mastery.v1";
const empty = (): Mastery => ({ version: 1, visited: {}, labs: {}, selfCheck: {}, game: null });

export function load(): Mastery {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const m = JSON.parse(raw) as Mastery;
    return { ...empty(), ...m };
  } catch { return empty(); }
}
function save(m: Mastery) { localStorage.setItem(KEY, JSON.stringify(m)); }
export function markVisited(pageId: string) {
  const m = load(); const first = !m.visited[pageId];
  if (first) { m.visited[pageId] = new Date().toISOString(); save(m); }
  return first;
}
export function markVisitedAt(pageId: string, iso: string) {
  const m = load(); m.visited[pageId] = iso; save(m);
}
export function setLab(labId: string, patch: Partial<LabEntry>) {
  const m = load();
  const prev = m.labs[labId] ?? { completed: false, at: new Date().toISOString() };
  m.labs[labId] = { ...prev, ...patch, at: patch.at ?? prev.at };
  save(m);
}
export function setSelfCheck(qid: string, correct: boolean) {
  const m = load(); m.selfCheck[qid] = { correct, at: new Date().toISOString() }; save(m);
}
export function setGame(score: number) {
  const m = load();
  if (!m.game || score > m.game.highScore) m.game = { highScore: score, at: new Date().toISOString() };
  save(m);
}
export function reset() { save(empty()); }
export function exportJSON(): string { return JSON.stringify(load(), null, 2); }
export function importJSON(text: string): Mastery {
  const parsed = JSON.parse(text) as Mastery;
  if (parsed.version !== 1 || typeof parsed !== "object") throw new Error("Unrecognized mastery JSON (expected version 1)");
  save({ ...empty(), ...parsed });
  return load();
}
export function stats(m: Mastery, totalLabs: number, totalQ: number) {
  return {
    visited: Object.keys(m.visited).length,
    labsDone: Object.values(m.labs).filter((l) => l.completed).length,
    labsTotal: totalLabs,
    selfCorrect: Object.values(m.selfCheck).filter((s) => s.correct).length,
    selfTotal: totalQ,
    gameHigh: m.game?.highScore ?? 0,
    lastActivity: Object.values(m.visited).concat(Object.values(m.labs).map((l) => l.at)).sort().pop() ?? null,
  };
}
