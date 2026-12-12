/** Blitzjagd: Höchstdauer und empfohlene Anzahl Abfragen, beides aus dem Ping-Abstand (Marvin, 2026-12-12). */
import type { GameConfig } from './config';

/** Höchstdauer ohne eigene Einstellung: 2 × Ping-Abstand (gleiche Rechnung wie speedhunt_minutes in der Datenbank). */
export const autoBlitzMinutes = (pingMinutes: number) => Math.max(2, 2 * pingMinutes);

/** Höchstdauer, die im Spiel gilt. */
export const blitzMinutes = (c: GameConfig) => c.speedhunt.max_minutes || autoBlitzMinutes(c.ping.interval_minutes);

/** Empfohlene Standort-Abfragen: bis 5 min Abstand 2, bis 15 min 3, darüber 4. */
export const recommendedQueries = (pingMinutes: number) => (pingMinutes <= 5 ? 2 : pingMinutes <= 15 ? 3 : 4);

/** Neuer Ping-Abstand: die Abfragen ziehen mit, solange der Host sie nicht selbst geändert hat. */
export function withPingInterval(c: GameConfig, minutes: number): GameConfig {
  const next = structuredClone(c);
  next.ping.interval_minutes = minutes;
  if (c.speedhunt.queries === recommendedQueries(c.ping.interval_minutes)) next.speedhunt.queries = recommendedQueries(minutes);
  return next;
}
