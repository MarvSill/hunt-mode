import { describe, expect, it } from 'vitest';
import { blitzMinutes, recommendedQueries, withPingInterval } from './blitz';
import { defaultConfig, parseConfig } from './config';
import { configFromPreset, PRESETS } from './presets';

describe('Blitzjagd', () => {
  it('dauert höchstens 2 × Ping-Abstand, ausser der Host stellt etwas anderes ein', () => {
    expect(blitzMinutes(parseConfig({ ping: { interval_minutes: 5 } }))).toBe(10);
    expect(blitzMinutes(parseConfig({ ping: { interval_minutes: 15 } }))).toBe(30);
    expect(blitzMinutes(parseConfig({ ping: { interval_minutes: 5 }, speedhunt: { max_minutes: 7 } }))).toBe(7);
  });
  it('empfiehlt die Abfragen nach dem Ping-Abstand', () => {
    expect([1, 5, 6, 15, 16, 60].map(recommendedQueries)).toEqual([2, 2, 3, 3, 4, 4]);
  });
  it('zieht die Abfragen mit, aber nicht, wenn sie selbst gewählt sind', () => {
    const c = defaultConfig();
    expect(withPingInterval(c, 5).speedhunt.queries).toBe(2);
    c.speedhunt.queries = 6;
    expect(withPingInterval(c, 5).speedhunt.queries).toBe(6);
  });
  it('Standard und Vorlagen folgen der Empfehlung', () => {
    for (const c of [defaultConfig(), ...PRESETS.map((p) => configFromPreset(p.id))]) expect(c.speedhunt.queries).toBe(recommendedQueries(c.ping.interval_minutes));
  });
});
