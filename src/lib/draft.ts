import { useState } from 'react';

/**
 * Entwürfe für Formulare: bleiben erhalten, wenn die Seite kurz verlassen wird (Datenschutz lesen,
 * Hilfe öffnen, Sprache wechseln). Nur im Arbeitsspeicher, nichts davon landet auf dem Gerät.
 */
const drafts = new Map<string, unknown>();

/** Wie useState, der Wert überlebt aber das Verlassen der Seite. `form` + `field` ergeben den Schlüssel. */
export function useDraft<T>(form: string, field: string, initial: T): [T, (v: T) => void] {
  const key = `${form}/${field}`;
  const [value, setValue] = useState<T>(() => (drafts.has(key) ? (drafts.get(key) as T) : initial));
  return [value, (v: T) => {
    drafts.set(key, v);
    setValue(v);
  }];
}

export function setDraft(form: string, field: string, value: unknown) {
  drafts.set(`${form}/${field}`, value);
}

/** Liest einen Wert und entfernt ihn. */
export function takeDraft<T>(form: string, field: string): T | undefined {
  const key = `${form}/${field}`;
  const v = drafts.get(key) as T | undefined;
  drafts.delete(key);
  return v;
}

/** Formular fertig oder abgemeldet: alle Eingaben vergessen. */
export function clearDraft(form: string) {
  for (const k of [...drafts.keys()]) if (k.startsWith(`${form}/`)) drafts.delete(k);
}
