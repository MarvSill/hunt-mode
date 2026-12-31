import { describe, expect, it } from 'vitest';
import { configFromPreset } from './presets';
import { validateConfig } from './validation';
import { applyAll, recBlitzCount, recDuration, recPing, recommendations, recJokers, recSplit } from './recommend';

describe('Empfehlungen', () => {
  it('passen zu den Vorlagen', () => {
    for (const id of ['schnell_90min', 'stadtabend_3h', 'wochenende_24h']) {
      const c = configFromPreset(id);
      const r = recommendations(c);
      expect(r.pings.matches, id).toBe(true);
      expect(r.joker.matches, id).toBe(true);
      expect(r.exit.matches || !c.exit.enabled, id).toBe(true);
    }
  });
  it('alle übernommen: alles wie empfohlen und gültig', () => {
    for (const d of [30, 90, 180, 300, 720, 1440, 4320]) {
      const c = configFromPreset('stadtabend_3h');
      c.game.duration_minutes = d;
      c.game.day_length_minutes = Math.min(1440, d);
      const n = applyAll(c);
      const r = recommendations(n);
      for (const [k, v] of Object.entries(r)) expect(v.matches, `${d} ${k}`).toBe(true);
      expect(validateConfig(n).issues.filter((i) => i.level === 'error'), `${d}`).toEqual([]);
    }
  });
  it('Joker liegen in der Spielzeit', () => {
    for (const d of [20, 45, 150, 700, 3000]) for (const j of recJokers(d)) expect(j.after_minutes).toBeLessThanOrEqual(Math.max(0, d - 5));
  });
});

describe('Joker, Aufteilung und Zeit (mit Marvin abgestimmt)', () => {
  const at = (d: number, p: number) => recJokers(d, p).map((j) => `${j.type}@${j.after_minutes}`);
  it('bis 1 h: drei Joker, alle beim 2. Ping', () => expect(at(60, 10)).toEqual(['naehe_radar@10', 'regeneration@10', 'hunter_erfragen@10']));
  it('1 h 30: vierter beim ersten Ping ab 1 h', () => expect(at(90, 10)).toEqual(['naehe_radar@0', 'regeneration@0', 'hunter_erfragen@0', 'naehe_radar@60']));
  it('2 h (Ping 15): fünfter beim ersten Ping ab 1 h 30', () => expect(at(120, 15).slice(3)).toEqual(['naehe_radar@60', 'regeneration@90']));
  it('Regeneration und Nähe-Radar 1 Ping-Abstand, Radar 250 m', () => {
    const j = recJokers(120, 15);
    expect(j.find((x) => x.type === 'regeneration')?.minutes).toBe(15);
    expect(j.find((x) => x.type === 'naehe_radar')).toMatchObject({ minutes: 15, distance_m: 250 });
  });
  it('Aufteilung', () => {
    const s = (n: number) => { const r = recSplit(n); return `${r.hunters}H${r.players}S`; };
    expect([3, 4, 5, 6, 7, 8, 9].map(s)).toEqual(['2H1S', '3H1S', '3H2S', '3H3S', '4H3S', '4H4S', '5H4S']);
  });
  it('Zeit: 30 min pro Spieler', () => expect([1, 2, 3].map(recDuration)).toEqual([30, 60, 90]));
  it('Ping: 30 min alle 5, 1 h alle 10, 2 h alle 15', () => expect([30, 60, 120].map(recPing)).toEqual([5, 10, 15]));
  it('Ping kurz: unter 20 min alle 3, unter 30 min alle 4', () => expect([15, 19, 20, 29, 30].map(recPing)).toEqual([3, 3, 4, 4, 5]));
  it('Blitzjagden: so viele wie Spieler', () => expect([1, 2, 5].map(recBlitzCount)).toEqual([1, 2, 5]));
});
