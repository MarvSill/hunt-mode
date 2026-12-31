/**
 * Empfehlungen beim Erstellen: zu jeder Schnell-Einstellung ein Vorschlag, der zur Spieldauer und zur Zahl der
 * Spieler passt. Abgeleitet aus den Vorlagen (Schnell 90 min, Stadtabend 3 h, Wochenende 24 h).
 */
import type { GameConfig } from './config';
import { autoBlitzMinutes, recommendedQueries } from './blitz';
import { durationText } from './timeRules';
import { t } from '../i18n';

export type RecKey = 'roles' | 'time' | 'pings' | 'blitz' | 'exit' | 'joker' | 'transport';
export interface Rec { text: string; matches: boolean; apply: (c: GameConfig) => GameConfig }

type JokerEntry = GameConfig['joker']['types'][number];

/**
 * Aufteilung nach Anzahl Personen (mit Marvin abgestimmt): 2 = 1 + 1, 3 = 2 Hunter + 1 Spieler, 4 = 3 + 1, 5 = 3 + 2,
 * ab 6 halb-halb, bei ungerader Zahl ein Hunter mehr.
 */
export function recSplit(people: number): { players: number; hunters: number } {
  const n = Math.max(2, Math.round(people));
  const players = n <= 2 ? 1 : n <= 4 ? 1 : Math.floor(n / 2);
  return { players, hunters: n - players };
}
/** Hunter zu einer Zahl Spieler: 1 Spieler 2 Hunter, 2 Spieler 3 Hunter, sonst so viele wie Spieler. */
export const recHunters = (players: number) => (players <= 1 ? 2 : players === 2 ? 3 : players);
/** Spielzeit: 30 min pro Spieler. Mehr Hunter ändern die Zeit nicht, nur die Grösse des Spielfelds (Formel). */
export const recDuration = (players: number) => 30 * Math.max(1, players);
export const recHeadStart = (d: number) => (d <= 90 ? 5 : d <= 180 ? 10 : d <= 360 ? 15 : d <= 720 ? 20 : 30);
export const recPing = (d: number) => (d < 20 ? 3 : d < 30 ? 4 : d <= 45 ? 5 : d <= 90 ? 10 : d <= 180 ? 15 : d <= 360 ? 20 : d <= 720 ? 30 : 45);
/** So viele Blitzjagden wie Spieler (nie zweimal hintereinander dieselbe Person). */
export const recBlitzCount = (players: number) => Math.max(1, players);
/** Fluchtpunkt immer an (abschaltbar); die App setzt auf der Karte selbst 4 Kandidaten. */
export const recExit = (_d: number) => true;
/** Zeit bis alle am Fluchtpunkt sind (nach Spielende): kurze Spiele 30 min, sonst 60 min. */
export const recExitArrive = (d: number) => (d <= 60 ? 30 : 60);
export const recExitReveal = (d: number) => (d <= 60 ? 10 : d <= 180 ? 20 : d <= 720 ? 30 : 60);
export const recFootOnly = (d: number) => d <= 120;

/**
 * Joker (mit Marvin abgestimmt): jeder Spieler bekommt je 1 Nähe-Radar, Regeneration und Hunter-Standorte.
 * Über 1 h Spielzeit für jede weitere halbe Stunde 1 Joker mehr, der Reihe nach Nähe-Radar, Regeneration, Hunter-Standorte.
 * Frei: bis 1 h alle beim 2. Ping; sonst die ersten drei beim 1. Ping (Jagdbeginn), der 4. beim ersten Ping ab 1 h,
 * der 5. beim ersten Ping ab 1 h 30 usw. Regeneration und Nähe-Radar wirken 1 Ping-Abstand, Nähe-Radar 250 m.
 * Jeden Joker hat man höchstens einmal (der Server lässt einen doppelten wegfallen).
 */
export function recJokers(d: number, ping = recPing(d)): JokerEntry[] {
  const order = ['naehe_radar', 'regeneration', 'hunter_erfragen'] as const;
  const p = Math.max(1, ping);
  const entry = (type: (typeof order)[number], after: number): JokerEntry => ({
    type, after_minutes: after,
    ...(type === 'hunter_erfragen' ? {} : { minutes: Math.min(1440, p) }),
    ...(type === 'naehe_radar' ? { distance_m: 250 } : {}),
  } as JokerEntry);
  const first = d <= 60 ? p : 0;
  const list = order.map((x) => entry(x, first));
  const extra = d > 60 ? Math.floor((d - 60) / 30) : 0;
  for (let k = 0; k < extra; k++) {
    const at = Math.ceil((60 + k * 30) / p) * p;
    if (at <= d - 5) list.push(entry(order[k % 3], at));
  }
  return list;
}

/** Gleich, egal in welcher Reihenfolge die Felder stehen. */
const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, norm(x)]))
  : v);
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const edit = (c: GameConfig, fn: (n: GameConfig) => void) => { const n = structuredClone(c); fn(n); return n; };

export function recommendations(c: GameConfig): Record<RecKey, Rec> {
  const d = c.game.duration_minutes;
  const p = c.roles.players_max;
  const ping = recPing(d);
  const jokers = recJokers(d, c.ping.interval_minutes);
  const foot = recFootOnly(d);
  return {
    roles: {
      text: t('{0} Hunter bei {1} Spielern (mehr Hunter als Spieler, ab 6 Personen etwa halb-halb).', { 0: recHunters(p), 1: p }),
      matches: c.roles.hunters_max === recHunters(p),
      apply: (x) => edit(x, (n) => { n.roles.hunters_max = recHunters(n.roles.players_max); }),
    },
    time: {
      text: t('Bei {0} Spielzeit: {1} Vorsprung, die Hunter warten am Startpunkt.', { 0: durationText(d), 1: durationText(recHeadStart(d)) }),
      matches: c.start.head_start_minutes === recHeadStart(d) && c.start.hunters_must_stay_in_hq,
      apply: (x) => edit(x, (n) => { n.start.head_start_minutes = recHeadStart(d); n.start.hunters_must_stay_in_hq = true; }),
    },
    pings: {
      text: t('Bei {0} Spielzeit: Ping alle {1}, die Hunter sehen, wann er kommt.', { 0: durationText(d), 1: durationText(ping) }),
      matches: c.ping.interval_minutes === ping && c.ping.reveal_schedule_to_taskforce,
      apply: (x) => edit(x, (n) => {
        if (n.speedhunt.queries === recommendedQueries(n.ping.interval_minutes)) n.speedhunt.queries = recommendedQueries(ping);
        n.ping.interval_minutes = ping;
        n.ping.reveal_schedule_to_taskforce = true;
      }),
    },
    blitz: {
      text: t('{0} Blitzjagden im Spiel, je {1} Abfragen, höchstens {2}.', { 0: recBlitzCount(p), 1: recommendedQueries(c.ping.interval_minutes), 2: durationText(autoBlitzMinutes(c.ping.interval_minutes)) }),
      matches: c.speedhunt.enabled && (c.speedhunt.quota_per_day[0] ?? 0) === recBlitzCount(p) && c.speedhunt.queries === recommendedQueries(c.ping.interval_minutes) && c.speedhunt.max_minutes === 0,
      apply: (x) => edit(x, (n) => { n.speedhunt.enabled = true; n.speedhunt.quota_per_day = [recBlitzCount(n.roles.players_max)]; n.speedhunt.queries = recommendedQueries(n.ping.interval_minutes); n.speedhunt.max_minutes = 0; }),
    },
    exit: recExit(d)
      ? {
        text: t('Mit Fluchtpunkt: bekannt {0} vor Schluss, danach höchstens {1} bis alle da sind.', { 0: durationText(recExitReveal(d)), 1: durationText(recExitArrive(d)) }),
        matches: c.exit.enabled && c.exit.reveal_minutes_before_end === recExitReveal(d) && c.exit.arrival_deadline_offset_minutes === recExitArrive(d),
        apply: (x) => edit(x, (n) => { n.exit.enabled = true; n.exit.reveal_minutes_before_end = recExitReveal(d); n.exit.arrival_deadline_offset_minutes = recExitArrive(d); }),
      }
      : {
        text: t('Bei kurzen Spielen ohne Fluchtpunkt: wer bis zum Schluss frei bleibt, gewinnt.'),
        matches: !c.exit.enabled,
        apply: (x) => edit(x, (n) => { n.exit.enabled = false; }),
      },
    joker: {
      text: t('{0} Joker, frei nach {1}.', { 0: jokers.length, 1: jokers.map((j) => durationText(j.after_minutes)).join(', ') }),
      matches: c.joker.enabled && same(c.joker.types, jokers),
      apply: (x) => edit(x, (n) => { n.joker.enabled = true; n.joker.types = recJokers(n.game.duration_minutes, n.ping.interval_minutes); }),
    },
    transport: {
      text: foot ? t('Bei kurzen Spielen nur zu Fuss.') : t('ÖV, Taxi, Auto, Velo und Trottinett erlaubt, so kommt man weiter.'),
      matches: c.transport.motorized_allowed === !foot && c.transport.bikes_allowed === !foot,
      apply: (x) => edit(x, (n) => { n.transport.motorized_allowed = !foot; n.transport.bikes_allowed = !foot; }),
    },
  };
}

/** Alle Empfehlungen auf einmal (Reihenfolge wichtig: Pings vor Blitzjagd, weil die Abfragen davon abhängen). */
export function applyAll(c: GameConfig): GameConfig {
  let n = c;
  for (const k of ['roles', 'time', 'pings', 'blitz', 'exit', 'joker', 'transport'] as RecKey[]) n = recommendations(n)[k].apply(n);
  return n;
}
