/**
 * Karte im Spiel und in der Wiederholung (MapLibre): Kartenstil und 3D wählt jede Person selbst
 * (Knöpfe auf der Karte oder im Profil). Zonen, Punkte und Marker liegen über der Grundkarte.
 */
import maplibregl, { type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import { pinElement, PIN_TIP_OFFSET } from '../lib/pin';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { bbox, circle, pointOnFeature } from '@turf/turf';
import { ZONE_INFO, type MapFeature } from '../lib/engine';
import { restrictedInfo } from '../lib/geo';
import { resolveStyle, setMapSettings, useMapSettings } from '../lib/mapStyle';
import MapStylePicker from './MapStylePicker';
import { t } from '../i18n';
import { esc } from './leafletZones';
import { getCompass, onCompass } from '../lib/compass';

export interface Marker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color: string;
  kind: 'me' | 'player' | 'hunter' | 'ping' | 'fake' | 'challenge' | 'emergency' | 'hotel' | 'pick';
  accuracy?: number | null;
  opacity?: number;
  pulse?: boolean;
  popup?: string;
  /** Kurzer Text im Punkt, z. B. der Buchstabe der Person ("A", "H1") oder die Ping-Nummer ("A3"). */
  text?: string;
  /** Farbiger Ring um den Punkt (z. B. gelb = letzter Ping, rot = Blitzjagd). */
  ring?: string;
  /** Eigener Punkt: Blickrichtung in Grad ab Norden (Kegel vor dem Punkt). */
  heading?: number;
}

interface Props {
  zones: MapFeature[];
  markers: Marker[];
  lines?: { id: string; points: [number, number][]; color: string }[];
  onClick?: (lat: number, lng: number) => void;
  fitKey?: string | number;
  height?: string;
  showDay?: number;
  /** Eigene Knöpfe unten links auf der Karte (bleiben auch im Vollbild sichtbar). */
  children?: ReactNode;
  /** Nur im Vollbild: Anzeige oben auf der Karte (z. B. Zeit, nächster Ping, eigener Buchstabe). */
  fullTop?: ReactNode;
  /** Meldet, ob die Karte gerade im Vollbild ist. */
  onFullscreen?: (on: boolean) => void;
  /** Eigene Ebenen und Knöpfe auf der Karte (z. B. Zeichnen der Hunter). styleVer ändert sich bei jedem neuen Kartenstil. */
  overlay?: (map: maplibregl.Map, styleVer: number) => ReactNode;
}

const POINT_ICON: Record<string, string> = { treffpunkt: '📍', exit: '🏁' };
const TILT = 50;

type FC = GeoJSON.FeatureCollection;
const empty = (): FC => ({ type: 'FeatureCollection', features: [] });

/** Zonen als Flächen mit Zustand (aktuell, später, vorbei) für die Darstellung. */
function zoneData(zones: MapFeature[], day?: number): { areas: FC; rings: FC } {
  const areas: GeoJSON.Feature[] = [];
  const rings: GeoJSON.Feature[] = [];
  for (const f of zones) {
    const k = f.properties.kind;
    if (!ZONE_INFO[k]) continue;
    const color = f.properties.color || ZONE_INFO[k].color;
    if (f.geometry.type === 'Point') {
      if (k === 'exit') {
        const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
        rings.push({ ...circle([lng, lat], (f.properties.radius_m || 30) / 1000, { steps: 48 }), properties: { color } });
      }
      continue;
    }
    const di = f.properties.day_index;
    const state = k !== 'spielfeld' || di == null || day == null ? 'now' : di > day ? 'later' : di < day ? 'past' : 'now';
    areas.push({ type: 'Feature', geometry: f.geometry, properties: { kind: k, color, state, name: f.properties.name || ZONE_INFO[k].label } });
  }
  return { areas: { type: 'FeatureCollection', features: areas }, rings: { type: 'FeatureCollection', features: rings } };
}

/** Schraffur für Gefahrenzonen als kleines Bild. */
function hatchImage(): ImageData {
  const s = 12;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(248,81,73,0.18)';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(248,81,73,0.85)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, s);
  g.lineTo(s, 0);
  g.moveTo(-s / 2, s / 2);
  g.lineTo(s / 2, -s / 2);
  g.moveTo(s / 2, s * 1.5);
  g.lineTo(s * 1.5, s / 2);
  g.stroke();
  return g.getImageData(0, 0, s, s);
}

/** Eigener Punkt: sauberer Kreis, darunter ein weicher Lichtkegel in Blickrichtung, der in der Kreismitte beginnt. */
function meEl(m: Marker): HTMLElement {
  const d = document.createElement('div');
  d.className = 'hm-me';
  d.title = m.label;
  d.style.setProperty('--c', m.color);
  d.innerHTML = `${m.heading != null ? `<svg class="hm-beam" viewBox="-60 -60 120 120" aria-hidden="true">
    <defs><radialGradient id="hm-beam-g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="58">
      <stop offset="0" stop-color="${m.color}" stop-opacity=".7"/><stop offset=".4" stop-color="${m.color}" stop-opacity=".45"/><stop offset="1" stop-color="${m.color}" stop-opacity="0"/>
    </radialGradient></defs><path d="M0,0 L-27.2,-51.2 A58,58 0 0 1 27.2,-51.2 Z" fill="url(#hm-beam-g)"/></svg>` : ''}<span class="hm-me-dot"></span>`;
  d.lastElementChild!.textContent = m.text ?? '';
  return d;
}

/** Alles, was das Aussehen eines Markers bestimmt. Bleibt es gleich, wird der Marker nur verschoben statt neu gebaut. */
const markerSig = (m: Marker) => [m.kind, m.color, m.text, m.ring, m.pulse, m.heading != null, Math.round((m.opacity ?? 1) * 20)].join('|');
const popupText = (m: Marker) => esc(m.popup ? `${m.label} · ${m.popup}` : m.label);

function markerEl(m: Marker): HTMLElement {
  if (m.kind === 'me') return meEl(m);
  const d = document.createElement('div');
  const ping = m.kind === 'ping' || m.kind === 'fake';
  // Mit Nummer etwas grösser, damit sie gut lesbar ist; Pings als abgerundete Raute, Personen rund.
  const size = m.text ? (m.text.length > 2 ? 30 : 26) : ping ? 16 : 18;
  d.className = `hm-mk${m.pulse ? ' pulse' : ''}${m.kind === 'emergency' ? ' sos' : ''}${m.text ? ' num' : ''}${ping ? ' ping' : ''}`;
  d.style.cssText = `width:${size}px;height:${size}px;background:${m.color};opacity:${m.opacity ?? 1};border-radius:${ping ? (m.text ? '8px' : '3px') : '50%'};${ping && !m.text ? 'transform:rotate(45deg);' : ''}`;
  if (m.ring) d.style.boxShadow = `0 0 0 2px #fff, 0 0 0 6px ${m.ring}, 0 3px 8px rgba(0,0,0,.45)`;
  if (m.text) d.textContent = m.text;
  d.title = m.label;
  if (!ping || !m.text) return d;
  // Ping mit Nummer: Kartennadel, deren Spitze genau auf den Ort zeigt.
  const pin = pinElement(m.color, m.text, m.ring, m.opacity ?? 1);
  pin.title = m.label;
  return pin;
}

function pointEl(kind: string): HTMLElement {
  const d = document.createElement('div');
  d.className = 'point-pin';
  d.style.borderColor = ZONE_INFO[kind as keyof typeof ZONE_INFO]?.color ?? '#fff';
  d.textContent = POINT_ICON[kind] ?? '•';
  return d;
}

function badgeEl(f: MapFeature): HTMLElement {
  const d = document.createElement('div');
  const info = restrictedInfo(f.properties.restricted_type);
  d.className = 'zone-badge danger';
  d.title = info.label;
  d.textContent = `⚠️${info.icon === '⚠️' ? '' : info.icon}`;
  return d;
}

/** 3D-Gebäude: vorhandene Ebenen nutzen oder passend zur Kartenquelle ergänzen. */
function ensureBuildings(m: maplibregl.Map, dark: boolean) {
  const style = m.getStyle();
  const own = style.layers.filter((l) => l.type === 'fill-extrusion' && l.id !== 'hm-3d');
  if (own.length || m.getLayer('hm-3d')) return;
  const firstSymbol = style.layers.find((l) => l.type === 'symbol')?.id;
  const src = m.getSource('openmaptiles') ? ['openmaptiles', 'building', 'render_height'] : m.getSource('protomaps') ? ['protomaps', 'buildings', 'height'] : null;
  if (!src) return;
  m.addLayer({
    id: 'hm-3d', type: 'fill-extrusion', source: src[0], 'source-layer': src[1], minzoom: 13,
    paint: {
      'fill-extrusion-color': dark ? '#222c3a' : '#d9d4cc',
      'fill-extrusion-height': ['coalesce', ['get', src[2]], 10],
      'fill-extrusion-base': 0,
      'fill-extrusion-opacity': dark ? 0.9 : 0.75,
    },
  }, firstSymbol);
}

function setBuildingsVisible(m: maplibregl.Map, on: boolean) {
  for (const l of m.getStyle().layers) {
    if (l.type === 'fill-extrusion') m.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
  }
}

function addOverlays(m: maplibregl.Map, dark: boolean, tilt: boolean) {
  if (!m.hasImage('hm-hatch')) m.addImage('hm-hatch', hatchImage());
  ensureBuildings(m, dark);
  setBuildingsVisible(m, tilt);
  const firstSymbol = m.getStyle().layers.find((l) => l.type === 'symbol')?.id;
  for (const id of ['hm-zones', 'hm-rings', 'hm-lines', 'hm-acc']) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: empty() });
  const field = ['all', ['==', ['get', 'kind'], 'spielfeld']] as maplibregl.FilterSpecification;
  m.addLayer({ id: 'hm-field-fill', type: 'fill', source: 'hm-zones', filter: ['all', field, ['==', ['get', 'state'], 'now']] as maplibregl.FilterSpecification,
    paint: { 'fill-color': ['get', 'color'], 'fill-opacity': dark ? 0.1 : 0.07 } }, firstSymbol);
  m.addLayer({ id: 'hm-danger', type: 'fill', source: 'hm-zones', filter: ['==', ['get', 'kind'], 'sperrzone'], paint: { 'fill-pattern': 'hm-hatch' } }, firstSymbol);
  m.addLayer({ id: 'hm-danger-line', type: 'line', source: 'hm-zones', filter: ['==', ['get', 'kind'], 'sperrzone'], paint: { 'line-color': '#f85149', 'line-width': 2 } });
  m.addLayer({ id: 'hm-field-glow', type: 'line', source: 'hm-zones', filter: ['all', field, ['==', ['get', 'state'], 'now']] as maplibregl.FilterSpecification,
    paint: { 'line-color': ['get', 'color'], 'line-width': 12, 'line-opacity': dark ? 0.35 : 0.22, 'line-blur': 7 } });
  m.addLayer({ id: 'hm-field-line', type: 'line', source: 'hm-zones', filter: ['all', field, ['==', ['get', 'state'], 'now']] as maplibregl.FilterSpecification,
    paint: { 'line-color': ['get', 'color'], 'line-width': 3 } });
  m.addLayer({ id: 'hm-field-later', type: 'line', source: 'hm-zones', filter: ['all', field, ['==', ['get', 'state'], 'later']] as maplibregl.FilterSpecification,
    paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [2, 2] } });
  m.addLayer({ id: 'hm-field-past', type: 'line', source: 'hm-zones', filter: ['all', field, ['==', ['get', 'state'], 'past']] as maplibregl.FilterSpecification,
    paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': 0.25 } });
  m.addLayer({ id: 'hm-rings', type: 'line', source: 'hm-rings', paint: { 'line-color': dark ? '#f0f6fc' : '#57606a', 'line-width': 2, 'line-dasharray': [2, 2] } });
  m.addLayer({ id: 'hm-acc', type: 'fill', source: 'hm-acc', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.1 } });
  m.addLayer({ id: 'hm-lines', type: 'line', source: 'hm-lines', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.75 } });
}

/** Eigene Knöpfe: Vollbild, auf das Spielfeld, immer nach Norden. 3D geht mit zwei Fingern (Häuser erscheinen dann von selbst). */
class Buttons implements maplibregl.IControl {
  private box?: HTMLDivElement;
  northBtn?: HTMLButtonElement;
  fullBtn?: HTMLButtonElement;
  constructor(private opts: { toggleFull: () => void; fit: () => void; north: () => boolean }) {}
  onAdd() {
    const box = document.createElement('div');
    box.className = 'maplibregl-ctrl maplibregl-ctrl-group hm-map-buttons';
    const btn = (text: string, title: string, fn: (b: HTMLButtonElement) => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
      box.appendChild(b);
      return b;
    };
    this.fullBtn = btn('⛶', t('Vollbild'), () => this.opts.toggleFull());
    btn('⌖', t('Auf das Spielfeld zoomen'), () => this.opts.fit());
    const n = btn('N', t('Immer nach Norden ausrichten'), () => setMapSettings({ north: !this.opts.north() }));
    n.classList.toggle('on', this.opts.north());
    this.northBtn = n;
    this.box = box;
    return box;
  }
  onRemove() {
    this.box?.remove();
  }
}

export default function MapView({ zones, markers, lines, onClick, fitKey, height = '60dvh', showDay, children, fullTop, onFullscreen, overlay }: Props) {
  const [mapObj, setMapObj] = useState<maplibregl.Map | null>(null);
  const [styleVer, setStyleVer] = useState(0);
  const settings = useMapSettings();
  const [full, setFull] = useState(false);
  const fullRef = useRef(false);
  const onFullRef = useRef(onFullscreen);
  onFullRef.current = onFullscreen;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const htmlMarkers = useRef(new Map<string, { mk: maplibregl.Marker; sig: string; text: string; lat: number; lng: number }>());
  const drawnLayers = useRef('');
  /** Lichtkegel: Richtung ab Norden und der Winkel, auf dem er gerade steht (fortlaufend, damit er immer den kurzen Weg dreht). */
  const beam = useRef({ deg: 0, shown: 0 });
  const zoneMarkers = useRef<maplibregl.Marker[]>([]);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;
  const fitted = useRef<string | number | undefined>(undefined);
  const centered = useRef(false);
  const pendingFit = useRef<maplibregl.LngLatBoundsLike | null>(null);
  const buttons = useRef<Buttons | null>(null);
  const props = useRef({ zones, markers, lines, showDay });
  props.current = { zones, markers, lines, showDay };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  function bounds(): maplibregl.LngLatBoundsLike | null {
    const areas = props.current.zones.filter((z) => z.geometry.type !== 'Point' && ZONE_INFO[z.properties.kind]);
    const list = areas.length ? areas : props.current.zones;
    if (!list.length) return null;
    const [w, s, e, n] = bbox({ type: 'FeatureCollection', features: list as GeoJSON.Feature[] });
    return [[w, s], [e, n]];
  }

  function fit(animate: boolean) {
    const m = map.current;
    const b = bounds();
    if (!m || !b) return false;
    if (el.current && el.current.clientWidth === 0) {
      pendingFit.current = b;
      return true;
    }
    m.fitBounds(b, { padding: 24, duration: animate ? 600 : 0, pitch: settingsRef.current.tilt ? TILT : 0 });
    return true;
  }

  function drawZones() {
    const m = map.current;
    if (!m || !ready.current) return;
    const { areas, rings } = zoneData(props.current.zones, props.current.showDay);
    (m.getSource('hm-zones') as GeoJSONSource | undefined)?.setData(areas);
    (m.getSource('hm-rings') as GeoJSONSource | undefined)?.setData(rings);
    for (const mk of zoneMarkers.current) mk.remove();
    zoneMarkers.current = [];
    for (const f of props.current.zones) {
      const k = f.properties.kind;
      if (!ZONE_INFO[k]) continue;
      const name = f.properties.name || ZONE_INFO[k].label;
      if (f.geometry.type === 'Point') {
        const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
        const mk = new maplibregl.Marker({ element: pointEl(k) }).setLngLat([lng, lat])
          .setPopup(new maplibregl.Popup({ offset: 18, closeButton: false }).setHTML(esc(`${k === 'exit' ? t('FLUCHTPUNKT: ') : ''}${name}`)))
          .addTo(m);
        zoneMarkers.current.push(mk);
      } else if (k === 'sperrzone' && settingsRef.current.dangerIcons !== false) {
        const [lng, lat] = pointOnFeature(f as GeoJSON.Feature).geometry.coordinates;
        const mk = new maplibregl.Marker({ element: badgeEl(f) }).setLngLat([lng, lat])
          .setPopup(new maplibregl.Popup({ offset: 12, closeButton: false }).setHTML(esc(t('GEFAHR ({0}): ', { 0: restrictedInfo(f.properties.restricted_type).label }) + name)))
          .addTo(m);
        zoneMarkers.current.push(mk);
      }
    }
  }

  function drawMarkers() {
    const m = map.current;
    if (!m || !ready.current) return;
    const { markers: list, lines: ls } = props.current;
    if (!centered.current && list.length && !bounds()) {
      m.jumpTo({ center: [list[0].lng, list[0].lat], zoom: 15 });
      centered.current = true;
    }
    const people = list.filter((x) => x.accuracy && (x.accuracy > 15 || x.kind === 'hotel') && ['me', 'player', 'hunter', 'hotel'].includes(x.kind));
    const layers = JSON.stringify([ls ?? [], people.map((x) => [x.lng, x.lat, x.accuracy, x.color])]);
    if (layers !== drawnLayers.current) {
      drawnLayers.current = layers;
      (m.getSource('hm-lines') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: (ls ?? []).filter((l) => l.points.length > 1).map((l) => ({
          type: 'Feature', properties: { color: l.color }, geometry: { type: 'LineString', coordinates: l.points.map(([la, ln]) => [ln, la]) },
        })),
      });
      (m.getSource('hm-acc') as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: people.map((x) => ({ ...circle([x.lng, x.lat], (x.accuracy ?? 0) / 1000, { steps: 40 }), properties: { color: x.color } })),
      });
    }
    // Nur ändern, was sich geändert hat: alle Marker jedes Mal neu zu bauen, liess die Karte ruckeln.
    const drawn = htmlMarkers.current;
    const keep = new Set<string>();
    for (const x of list) {
      const id = keep.has(x.id) ? `${x.id}#${keep.size}` : x.id;
      keep.add(id);
      const sig = markerSig(x);
      const text = popupText(x);
      const old = drawn.get(id);
      if (old && old.sig === sig) {
        if (old.lat !== x.lat || old.lng !== x.lng) old.mk.setLngLat([x.lng, x.lat]);
        if (old.text !== text) {
          old.mk.getPopup()?.setHTML(text);
          old.mk.getElement().title = x.label;
        }
        Object.assign(old, { text, lat: x.lat, lng: x.lng });
        continue;
      }
      old?.mk.remove();
      const pin = (x.kind === 'ping' || x.kind === 'fake') && !!x.text;
      const mk = new maplibregl.Marker({ element: markerEl(x), anchor: pin ? 'bottom' : 'center', offset: pin ? [0, PIN_TIP_OFFSET] : [0, 0] }).setLngLat([x.lng, x.lat])
        .setPopup(new maplibregl.Popup({ offset: pin ? 38 : 12, closeButton: false }).setHTML(text))
        .addTo(m);
      if (x.kind === 'me') mk.getElement().style.zIndex = '5';
      drawn.set(id, { mk, sig, text, lat: x.lat, lng: x.lng });
    }
    for (const [id, old] of drawn) if (!keep.has(id)) { old.mk.remove(); drawn.delete(id); }
    const me = list.find((x) => x.kind === 'me' && x.heading != null);
    if (me) turnBeam(getCompass() ?? me.heading!);
  }

  /** Lichtkegel des eigenen Punkts drehen (Blickrichtung minus Drehung der Karte). */
  function turnBeam(deg = beam.current.deg) {
    const b = beam.current;
    b.deg = deg;
    const want = deg - (map.current?.getBearing() ?? 0);
    b.shown += (((want - b.shown) % 360) + 540) % 360 - 180;
    const svg = el.current?.querySelector<SVGElement>('.hm-beam');
    if (svg) svg.style.transform = `rotate(${b.shown}deg)`;
  }
  useEffect(() => onCompass((d) => turnBeam(d)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Karte anlegen
  useEffect(() => {
    if (!el.current || map.current) return;
    const s = resolveStyle(settingsRef.current.style);
    const m = new maplibregl.Map({
      container: el.current,
      style: s.url as string | StyleSpecification,
      center: [8.5417, 47.3769],
      zoom: 13,
      pitch: settingsRef.current.tilt ? TILT : 0,
      maxPitch: 70,
      attributionControl: { compact: true },
    });
    // Nur Zoom-Knöpfe: Norden gibt es einmal (Knopf "N"), 3D mit zwei Fingern.
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    buttons.current = new Buttons({ toggleFull: () => { fullRef.current = !fullRef.current; setFull(fullRef.current); }, fit: () => fit(true), north: () => settingsRef.current.north });
    m.addControl(buttons.current, 'top-right');
    m.on('click', (e) => clickRef.current?.(e.lngLat.lat, e.lngLat.lng));
    // Häuser in 3D, sobald die Karte geneigt ist (zwei Finger nach oben schieben).
    m.on('pitchend', () => { if (ready.current) setBuildingsVisible(m, m.getPitch() > 5); });
    m.on('rotate', () => turnBeam());
    m.on('style.load', () => {
      addOverlays(m, resolveStyle(settingsRef.current.style).dark, settingsRef.current.tilt);
      ready.current = true;
      drawnLayers.current = '';
      setStyleVer((v) => v + 1);
      drawZones();
      drawMarkers();
      if (!centered.current && fit(false)) {
        fitted.current = fitKeyRef.current;
        centered.current = true;
      }
    });
    map.current = m;
    setMapObj(m);
    const ro = new ResizeObserver(() => {
      m.resize();
      if (pendingFit.current && el.current && el.current.clientWidth > 0) {
        m.fitBounds(pendingFit.current, { padding: 24, duration: 0, pitch: settingsRef.current.tilt ? TILT : 0 });
        pendingFit.current = null;
      }
    });
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
      htmlMarkers.current.clear();
      map.current = null;
      setMapObj(null);
      ready.current = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fitKeyRef = useRef(fitKey);
  fitKeyRef.current = fitKey;

  // Stil gewechselt: neue Grundkarte, Zonen und Marker werden in "style.load" neu gezeichnet.
  const styleId = resolveStyle(settings.style).id;
  const lastId = useRef(styleId);
  useEffect(() => {
    const m = map.current;
    if (!m || lastId.current === styleId) return;
    lastId.current = styleId;
    const styleUrl = resolveStyle(settings.style).url;
    ready.current = false;
    // Ganz neu laden (ohne Diff), damit "style.load" sicher kommt und die eigenen Ebenen neu gezeichnet werden.
    m.setStyle(styleUrl as unknown as StyleSpecification, { diff: false });
  }, [styleId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Symbole der Gefahrenzonen ein/aus
  useEffect(() => { drawZones(); }, [settings.dangerIcons]); // eslint-disable-line react-hooks/exhaustive-deps

  // Immer nach Norden: Drehen sperren und auf Norden stellen.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    buttons.current?.northBtn?.classList.toggle('on', settings.north);
    if (settings.north) {
      m.dragRotate.disable();
      m.touchZoomRotate.disableRotation();
      m.keyboard.disableRotation();
      m.easeTo({ bearing: 0, duration: 400 });
    } else {
      m.dragRotate.enable();
      m.touchZoomRotate.enableRotation();
      m.keyboard.enableRotation();
    }
  }, [settings.north]);

  // 3D an/aus
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.easeTo({ pitch: settings.tilt ? TILT : 0, duration: 700 });
    if (ready.current) setBuildingsVisible(m, settings.tilt);
  }, [settings.tilt]);

  useEffect(() => {
    drawZones();
    if (ready.current && (fitted.current !== fitKey || fitKey === undefined) && fit(false)) {
      fitted.current = fitKey;
      centered.current = true;
    }
  }, [zones, fitKey, showDay]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    drawMarkers();
  }, [markers, lines]); // eslint-disable-line react-hooks/exhaustive-deps

  // Vollbild an/aus
  useEffect(() => {
    document.body.classList.toggle('no-scroll', full);
    if (buttons.current?.fullBtn) buttons.current.fullBtn.textContent = full ? '✕' : '⛶';
    onFullRef.current?.(full);
    const tm = setTimeout(() => map.current?.resize(), 50);
    return () => clearTimeout(tm);
  }, [full]);
  useEffect(() => () => document.body.classList.remove('no-scroll'), []);

  return (
    <div className={`map-wrap${full ? ' map-fullscreen' : ''}`}>
      <div ref={el} className="map" style={{ height }} />
      {full && fullTop ? <div className="map-overlay-top">{fullTop}</div> : <div className="map-overlay-tl"><MapStylePicker /></div>}
      {children && <div className="map-overlay-bl">{children}</div>}
      {overlay && mapObj && styleVer > 0 && overlay(mapObj, styleVer)}
    </div>
  );
}
