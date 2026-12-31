import { describe, expect, it } from 'vitest';
import { emergencyNumbers } from './emergency';

describe('Notrufnummern', () => {
  it('Schweiz: Polizei, Sanität, 112', () => expect(emergencyNumbers('CH').map((x) => x.n)).toEqual(['117', '144', '112']));
  it('USA: 911', () => expect(emergencyNumbers('US').map((x) => x.n)).toEqual(['911']));
  it('Japan: 110 und 119', () => expect(emergencyNumbers('JP').map((x) => x.n)).toEqual(['110', '119']));
  it('unbekannt: 112', () => expect(emergencyNumbers(null).map((x) => x.n)).toEqual(['112']));
  it('nie mehr als drei Knöpfe', () => expect(emergencyNumbers('AT').length).toBe(3));
});
