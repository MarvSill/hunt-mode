/**
 * Geometrie-Helfer für Karten-Editor und Karte (Turf).
 * Koordinaten wie GeoJSON: [lng, lat].
 */
import { area, bbox, booleanPointInPolygon, buffer, centroid, circle, destination, featureCollection, intersect, pointOnFeature, transformScale, union } from '@turf/turf';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { MapFeature, ZoneKind } from './engine';
import { t, lazy } from '../i18n';

export type Area = Feature<Polygon | MultiPolygon>;

/** Arten von Sperrzonen mit Symbol (Spezifikation 22.3). */
// Nur aussergewöhnlich gefährliche Orte. Für alles andere (Strassen, Schulen, kleine Gewässer …) passt jeder selbst auf sich auf.
export const RESTRICTED_TYPES: Record<string, { label: string; icon: string }> = lazy({
  strasse: { label: 'Autobahn', icon: '🚗' },
  gleise: { label: 'Bahngleise', icon: '🚆' },
  gewaesser: { label: 'Grosses Gewässer (Fluss, See)', icon: '🌊' },
  andere: { label: 'Andere aussergewöhnliche Gefahr', icon: '⚠️' },
});

export function restrictedInfo(type?: string | null) {
  return RESTRICTED_TYPES[type ?? ''] ?? RESTRICTED_TYPES.andere;
}

function isArea(f: MapFeature): boolean {
  return f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon';
}

function asArea(f: MapFeature): Area {
  return { type: 'Feature', geometry: f.geometry as Polygon | MultiPolygon, properties: {} };
}

/** Vereinigung mehrerer Flächen (null, wenn keine). */
export function unionAll(list: Area[]): Area | null {
  if (list.length === 0) return null;
  if (list.length === 1) return list[0];
  return (union(featureCollection(list)) as Area | null) ?? null;
}

/** Spielfeld einer Phase: höchste gezeichnete Phase <= p, sonst das Feld ohne Phase. */
export function fieldOfPhase(features: MapFeature[], phase: number): Area | null {
  const fields = features.filter((f) => f.properties.kind === 'spielfeld' && isArea(f));
  const phased = fields.filter((f) => f.properties.day_index != null && (f.properties.day_index ?? 0) <= Math.max(phase, 1));
  const best = phased.reduce((m, f) => Math.max(m, f.properties.day_index ?? 0), 0);
  const chosen = best > 0 ? phased.filter((f) => f.properties.day_index === best) : fields.filter((f) => f.properties.day_index == null);
  return unionAll(chosen.map(asArea));
}

/** Höchste gezeichnete Phase. */
export function maxPhase(features: MapFeature[]): number {
  return features.reduce((m, f) => (f.properties.kind === 'spielfeld' ? Math.max(m, f.properties.day_index ?? 1) : m), 0);
}

/** Fläche auf einen Container zuschneiden; null, wenn nichts übrig bleibt. */
export function clipTo(shape: Area, container: Area): Area | null {
  const r = intersect(featureCollection([shape, container])) as Area | null;
  if (!r || area(r) < 1) return null;
  return r;
}

/** Wie viel Prozent der Fläche ausserhalb des Containers liegen. */
export function outsideShare(shape: Area, container: Area): number {
  const a = area(shape);
  if (a <= 0) return 0;
  const inside = intersect(featureCollection([shape, container]));
  return 1 - (inside ? area(inside) : 0) / a;
}

export function pointInside(pt: Position, container: Area): boolean {
  return booleanPointInPolygon(pt, container);
}

export function areaKm2(geom: Area | null): number {
  return geom ? area(geom) / 1e6 : 0;
}

/** Linie als Band mit Breite (z. B. Gleise 15 m, Autobahn 30 m). */
export function bandFromLine(coords: Position[], widthM: number): Area {
  return buffer({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }, widthM / 2, { units: 'meters' }) as Area;
}

/** Fläche um Mittelpunkt skalieren wie die Engine (Faktor pro Achse = sqrt der Flächenquote). */
export function shrinkArea(field: Area, center: Position, percent: number, step: number): Area {
  const factor = Math.sqrt(Math.pow(1 - percent / 100, step));
  return transformScale(field, factor, { origin: center }) as Area;
}

export function centerOf(field: Area, exit?: Position | null): Position {
  if (exit && pointInside(exit, field)) return exit;
  return centroid(field).geometry.coordinates;
}

/** Welche Zonen nur innerhalb des Spielfelds liegen dürfen. */
export const INSIDE_FIELD: ZoneKind[] = ['sperrzone'];

export interface MapIssue { level: 'error' | 'warning'; text: string }

export interface MapCheckInput {
  features: MapFeature[];
  exitEnabled: boolean;
  phases: number;
  autoShrink: boolean;
  manualShrink: boolean;
  /** Innerste Zone (Spielfeld der letzten Phase), falls bekannt. */
  finalField?: Area | null;
  /** Empfohlene Fläche des Spielfelds in km² (siehe recommendedFieldKm2). */
  recommendedKm2: number;
}

function distM(a: Position, b: Position): number {
  const R = 6371000;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** Prüfungen vor dem Start (Spezifikation 22.4), so weit sie im Browser gehen. */
export function checkMap(i: MapCheckInput): MapIssue[] {
  const out: MapIssue[] = [];
  const f = i.features;
  const pts = (k: ZoneKind) => f.filter((x) => x.properties.kind === k && x.geometry.type === 'Point').map((x) => (x.geometry as GeoJSON.Point).coordinates);
  const field1 = fieldOfPhase(f, 1);
  const last = fieldOfPhase(f, i.phases);
  const restricted = unionAll(f.filter((x) => x.properties.kind === 'sperrzone' && isArea(x)).map(asArea));

  if (!field1) out.push({ level: 'error', text: t('Es fehlt das Spielfeld.') });
  const meet = pts('treffpunkt');
  const exits = pts('exit');
  if (meet.length === 0) out.push({ level: 'error', text: t('Setze den Startpunkt, an dem alle starten.') });
  if (i.exitEnabled && exits.length < 4) out.push({ level: 'error', text: t('Setze mindestens 4 Fluchtpunkt-Kandidaten (jetzt {0}) oder schalte den Fluchtpunkt in den Regeln aus.', { 0: exits.length }) });
  if (field1) {
    if (meet.some((p) => !pointInside(p, field1))) out.push({ level: 'error', text: t('Der Startpunkt liegt ausserhalb des Spielfelds.') });
    const lastField = i.finalField ?? last ?? field1;
    if (exits.some((p) => !pointInside(p, lastField))) {
      out.push({ level: 'error', text: i.phases > 1
        ? t('Alle Fluchtpunkte müssen in der innersten Zone liegen (Spielfeld der letzten Phase), sonst sind sie am Ende nicht erreichbar.')
        : t('Ein Fluchtpunkt liegt ausserhalb des Spielfelds.') });
    }
    const km2 = areaKm2(field1);
    if (km2 > 500) out.push({ level: 'warning', text: t('Das Spielfeld ist grösser als 500 km².') });
    if (km2 > 0 && km2 < 0.02) out.push({ level: 'warning', text: t('Das Spielfeld ist sehr klein (unter 0,02 km²).') });
    if (restricted && areaKm2(restricted) > 0.4 * km2) out.push({ level: 'warning', text: t('Sperrzonen bedecken mehr als 40 % des Spielfelds.') });
    if (i.recommendedKm2 > 0 && (km2 < i.recommendedKm2 / 2 || km2 > i.recommendedKm2 * 2)) {
      out.push({ level: 'warning', text: t('Das Spielfeld hat {0} km², empfohlen sind etwa {1} km² (nur ein Richtwert, die passende Grösse hängt auch von der Umgebung ab).', { 0: km2.toFixed(2), 1: i.recommendedKm2.toFixed(1) }) });
    }
  }
  if (restricted) {
    if ([...meet, ...exits].some((p) => pointInside(p, restricted))) out.push({ level: 'error', text: t('Der Startpunkt oder ein Fluchtpunkt liegt in einer Gefahrenzone.') });
  }
  if (i.manualShrink && i.phases > 1) {
    for (let p = 2; p <= i.phases; p++) {
      const has = f.some((x) => x.properties.kind === 'spielfeld' && x.properties.day_index === p);
      if (!has) out.push({ level: 'warning', text: t('Für Phase {0} ist kein eigenes Spielfeld gezeichnet (es gilt das vorherige).', { 0: p }) });
    }
    for (const x of f.filter((z) => z.properties.kind === 'spielfeld' && (z.properties.day_index ?? 1) > 1 && !z.properties.grows)) {
      const prev = fieldOfPhase(f, (x.properties.day_index ?? 2) - 1);
      if (prev && outsideShare(asArea(x), prev) > 0.01) out.push({ level: 'error', text: t('Das Spielfeld von Phase {0} ist grösser als das vorherige (oder als „vergrössert“ markieren).', { 0: x.properties.day_index }) });
    }
  }
  return out;
}

/**
 * Empfohlene Fläche des Spielfelds in km² (Formel von Marvin, Runde 21):
 * Fläche = 1,5 km² × max(1, (Ping-Abstand ÷ 5 min)^1,14 × (Pings pro Spieler ÷ 4)^0,5) × (Hunter ÷ 2)^0,3 × Fortbewegung (Formel v9)
 * - Doppelt so viele Hunter ergeben etwa 23 % mehr Fläche
 * - Pings pro Spieler = Spieldauer ÷ Ping-Abstand ÷ Anzahl Spieler: halb so viele Spieler in der halben Zeit ergeben gleich viel Fläche
 * - Fortbewegung: zu Fuss 1, Velo/Trottinett 2, ÖV 3 (das schnellste erlaubte Mittel zählt)
 * Ein langer Ping-Abstand heisst, die Spieler kommen weiter weg; mehr Pings heissen mehr Chancen für die Hunter.
 * Nur ein Richtwert: die passende Grösse hängt auch von der Umgebung ab.
 */
export function recommendedFieldKm2(i: { pingMinutes: number; durationMinutes: number; players: number; hunters: number; motorized: boolean; bikes: boolean }): number {
  const ping = Math.max(1, i.pingMinutes);
  const pings = Math.max(1, i.durationMinutes / ping) / Math.max(1, i.players);
  const move = i.motorized ? 3 : i.bikes ? 2 : 1;
  const time = Math.max(1, (ping / 5) ** 1.14 * (pings / 4) ** 0.5);
  return 1.5 * time * (Math.max(1, i.hunters) / 2) ** 0.3 * move;
}

/** Rechteck (3 : 2, breiter als hoch) mit gewünschter Fläche um einen Mittelpunkt. */
export function rectWithArea(center: Position, km2: number): Area {
  const h = Math.sqrt((km2 * 2) / 3) * 1000; // Höhe in m
  const w = (h * 3) / 2;
  const n = destination(center, h / 2, 0, { units: 'meters' }).geometry.coordinates[1];
  const sLat = destination(center, h / 2, 180, { units: 'meters' }).geometry.coordinates[1];
  const e = destination(center, w / 2, 90, { units: 'meters' }).geometry.coordinates[0];
  const wLng = destination(center, w / 2, 270, { units: 'meters' }).geometry.coordinates[0];
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[wLng, sLat], [e, sLat], [e, n], [wLng, n], [wLng, sLat]]] } };
}

/** Kreisförmiges Spielfeld mit gewünschter Fläche um einen Mittelpunkt. */
export function circleWithArea(center: Position, km2: number): Area {
  const r = Math.sqrt(km2 / Math.PI) * 1000;
  return circle(center, r, { units: 'meters', steps: 64 }) as Area;
}

/** Punkt sicher im Gebiet (Schwerpunkt, sonst ein Punkt auf der Fläche). */
export function middleOf(field: Area): Position {
  const c = centroid(field).geometry.coordinates;
  return pointInside(c, field) ? c : pointOnFeature(field).geometry.coordinates;
}

const blockedAt = (pt: Position, blocked: Area | null) => !!blocked && pointInside(pt, blocked);

/** Punkt im Abstand von `meters` zum Startpunkt, möglichst im Gebiet und nicht gesperrt. */
export function pointAtDistance(from: Position, meters: number, field: Area | null, blocked: Area | null = null): Position {
  let first: Position | null = null;
  for (let b = 0; b < 360; b += 30) {
    const pt = destination(from, meters, b, { units: 'meters' }).geometry.coordinates;
    first ??= pt;
    if ((!field || pointInside(pt, field)) && !blockedAt(pt, blocked)) return pt;
  }
  return first!;
}

/** Bis zu n gut verteilte Punkte im Gebiet, weit weg von `avoid`, nicht in gesperrten Flächen. */
export function spreadPoints(field: Area, n: number, avoid: Position[] = [], blocked: Area | null = null): Position[] {
  const [w, s, e, nn] = bbox(field);
  const grid: Position[] = [];
  const steps = 16;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const pt: Position = [w + ((e - w) * i) / steps, s + ((nn - s) * j) / steps];
      if (pointInside(pt, field) && !blockedAt(pt, blocked)) grid.push(pt);
    }
  }
  const chosen: Position[] = [];
  const far = (pt: Position) => Math.min(Infinity, ...[...avoid, ...chosen].map((q) => distM(pt, q)));
  while (chosen.length < n && grid.length) {
    let best = 0;
    for (let i = 1; i < grid.length; i++) if (far(grid[i]) > far(grid[best])) best = i;
    chosen.push(grid.splice(best, 1)[0]);
  }
  return chosen;
}

/** Liegt ein Fluchtpunkt richtig: in der kleinsten Zone und nicht in einer Gefahrenzone? */
export function exitPlaceOk(pt: Position, inner: Area, blocked: Area | null, radiusM = 0): boolean {
  if (!pointInside(pt, inner) || blockedAt(pt, blocked)) return false;
  // Der ganze Ankunftskreis muss in der innersten Zone liegen (nicht nur die Mitte).
  if (radiusM <= 0) return true;
  return [0, 45, 90, 135, 180, 225, 270, 315].every((b) => {
    const q = destination(pt, radiusM, b, { units: 'meters' }).geometry.coordinates;
    return pointInside(q, inner) && !blockedAt(q, blocked);
  });
}

/**
 * Nächster erlaubter Ort für einen Fluchtpunkt: in `inner`, nicht in `blocked`, mit etwas Abstand zum Rand
 * und möglichst nicht direkt neben einem anderen Fluchtpunkt (`others`). null, wenn es keinen gibt.
 */
export function nearestExitPlace(pt: Position, inner: Area, blocked: Area | null, others: Position[] = [], radiusM = 0): Position | null {
  const [w, s, e, n] = bbox(inner);
  const steps = 60;
  const ok = (p: Position) => exitPlaceOk(p, inner, blocked, radiusM);
  // Mit 15 m Abstand zum Rand und zu Gefahrenzonen, damit der Punkt sicher drin liegt.
  const roomy = (p: Position) => ok(p) && [0, 90, 180, 270].every((b) => ok(destination(p, 15, b, { units: 'meters' }).geometry.coordinates));
  let best: Position | null = null;
  let bestScore = Infinity;
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const p: Position = [w + ((e - w) * i) / steps, s + ((n - s) * j) / steps];
      if (!ok(p)) continue;
      // Strafe für zu wenig Platz und für Nähe zu anderen Fluchtpunkten (unter 100 m).
      const near = others.some((o) => distM(p, o) < 100) ? 400 : 0;
      const score = distM(p, pt) + (roomy(p) ? 0 : 200) + near;
      if (score < bestScore) { bestScore = score; best = p; }
    }
  }
  return best;
}
