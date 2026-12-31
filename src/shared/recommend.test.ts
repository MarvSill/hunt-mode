import { describe, expect, it } from 'vitest';
import { configFromPreset } from './presets';
import { validateConfig } from './validation';
import { applyAll, recommendations, recJokers } from './recommend';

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
