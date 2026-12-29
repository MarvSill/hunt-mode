import { describe, expect, it } from 'vitest';
import { latestBuild } from './update';

describe('Android-Update', () => {
  it('liest die Versionsnummer aus dem Beschrieb', () => {
    expect(latestBuild('Hunt Mode für Android, Version 1.0.78 (2026-12-27). Auf dem Handy …')).toBe(78);
    expect(latestBuild('Hunt Mode für Android, Version 1.148 (2026-12-29). Auf dem Handy …')).toBe(148);
  });
  it('ohne Nummer kein Hinweis', () => {
    expect(latestBuild('Hunt Mode für Android.')).toBeNull();
    expect(latestBuild(undefined)).toBeNull();
  });
});
