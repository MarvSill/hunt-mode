import { describe, expect, it } from 'vitest';
import { headingFromAngles } from './compass';

describe('Blickrichtung aus den Drehwinkeln', () => {
  it('flach in der Hand', () => {
    expect(headingFromAngles(0, 0, 0)).toBeCloseTo(0, 3);
    expect(headingFromAngles(270, 0, 0)).toBeCloseTo(90, 3); // nach Osten
    expect(headingFromAngles(90, 0, 0)).toBeCloseTo(270, 3);
  });
  it('bleibt gleich, wenn man das Handy aufrichtet', () => {
    for (const beta of [0, 30, 60, 90, 110]) expect(headingFromAngles(300, beta, 0)).toBeCloseTo(60, 3);
  });
  it('quer gehalten', () => {
    // Nach links gedreht (Bildschirm-Winkel 90): die rechte Kante zeigt nach vorne.
    expect(headingFromAngles(90, 0, 0, 90)).toBeCloseTo(0, 3);
  });
});
