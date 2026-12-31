import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n';

export interface GuideStep { target?: string; title: string; text: string }

/** Kleine Helfer-Figur (eigene Zeichnung): rundes Gesicht mit Mütze und Fernglas um den Hals. */
export function GuideBuddy({ size = 64, mood = 'talk' }: { size?: number; mood?: 'talk' | 'happy' }) {
  return (
    <svg className={`guide-buddy ${mood}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="gb-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffb36b" /><stop offset="1" stopColor="#ff7a45" /></linearGradient>
      </defs>
      <ellipse cx="32" cy="60" rx="16" ry="3" fill="rgba(0,0,0,.35)" />
      <path d="M14 58c0-10 8-16 18-16s18 6 18 16z" fill="#1f6feb" />
      <circle cx="32" cy="30" r="17" fill="url(#gb-face)" />
      <path d="M14 26c2-11 10-16 18-16s16 5 18 16c-6-3-12-4-18-4s-12 1-18 4z" fill="#ff4d57" />
      <rect x="27" y="7" width="10" height="5" rx="2.5" fill="#ff4d57" />
      <g className="gb-eyes" fill="#0a0d13">
        <ellipse cx="25.5" cy="31" rx="2.4" ry="3" />
        <ellipse cx="38.5" cy="31" rx="2.4" ry="3" />
      </g>
      <circle cx="26.3" cy="30" r=".8" fill="#fff" /><circle cx="39.3" cy="30" r=".8" fill="#fff" />
      <circle cx="21" cy="37" r="2.4" fill="#ff4d57" opacity=".45" /><circle cx="43" cy="37" r="2.4" fill="#ff4d57" opacity=".45" />
      <path className="gb-mouth" d="M27 38.5c2.5 3 7.5 3 10 0" stroke="#0a0d13" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <g transform="translate(24 47)">
        <rect x="0" y="0" width="7" height="8" rx="2.5" fill="#0a0d13" /><rect x="9" y="0" width="7" height="8" rx="2.5" fill="#0a0d13" />
        <rect x="6" y="2" width="4" height="3" fill="#0a0d13" />
        <circle cx="3.5" cy="6" r="1.6" fill="#7fb4ff" /><circle cx="12.5" cy="6" r="1.6" fill="#7fb4ff" />
      </g>
    </svg>
  );
}

/**
 * Helfer, der Schritt für Schritt durch eine Seite führt. Startet nur auf Wunsch.
 * `target` ist der Wert eines data-guide-Attributs; das Element wird hervorgehoben.
 * Die Karte stellt sich immer dorthin (oben oder unten), wo sie das gezeigte Element nicht verdeckt,
 * und lässt sich mit einem Tipp auf die Figur klein machen. Die Seite bleibt bedienbar.
 */
export default function Guide({ steps, onClose }: { steps: GuideStep[]; onClose: () => void }) {
  // Nur Schritte, deren Element gerade sichtbar ist (nicht in zugeklappten Teilen).
  const list = steps.filter((s) => !s.target || (document.querySelector(`[data-guide="${s.target}"]`)?.getBoundingClientRect().height ?? 0) > 4);
  const [i, setI] = useState(0);
  const [top, setTop] = useState(false);
  const [mini, setMini] = useState(false);
  /** Genaue Lage in einer freien Lücke (sonst oben oder unten). */
  const [pos, setPos] = useState<{ top: number; above: boolean } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = list[Math.min(i, list.length - 1)];
  const target = step?.target;

  const place = useCallback(() => {
    if (!card.current) return;
    const el = target ? document.querySelector(`[data-guide="${target}"]`) : null;
    const h = card.current.getBoundingClientRect().height;
    const vh = window.innerHeight;
    const pad = 8;
    // Nie verdecken: das gezeigte Element, Knöpfe zum Weitergehen, Kopf- und Fussleiste.
    const blocked: [number, number][] = [];
    const tr = el?.getBoundingClientRect();
    if (tr) blocked.push([tr.top - pad, tr.bottom + pad]);
    document.querySelectorAll('.wiz-foot, .tabbar, nav, .topbar, .wiz-top, button.primary.big, .sticky-cta').forEach((x) => {
      const r = x.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.top < vh) blocked.push([r.top - pad, r.bottom + pad]);
    });
    blocked.sort((x, y) => x[0] - y[0]);
    // Freie Lücken auf dem Bildschirm, gross genug für den Helfer.
    const gaps: [number, number][] = [];
    let cur = pad;
    for (const [t0, t1] of blocked) { if (t0 - cur >= h) gaps.push([cur, t0]); cur = Math.max(cur, t1); }
    if (vh - pad - cur >= h) gaps.push([cur, vh - pad]);
    if (gaps.length) {
      // Die Lücke am nächsten beim gezeigten Element (bei gleicher Nähe lieber darunter).
      const mid = tr ? (tr.top + tr.bottom) / 2 : vh;
      const dist = (g: [number, number]) => (tr ? (g[0] >= tr.bottom ? g[0] - tr.bottom : tr.top - g[1] + 1) : vh - g[1]);
      const g = [...gaps].sort((x, y) => dist(x) - dist(y))[0];
      const y = g[0] >= mid ? g[0] : g[1] - h;
      setPos({ top: Math.round(y), above: tr ? y < tr.top : false });
      return;
    }
    setPos(null);
    setTop(tr ? vh - tr.bottom < tr.top : false);
  }, [target]);

  useEffect(() => {
    if (!target) { setTop(false); return; }
    const el = document.querySelector(`[data-guide="${target}"]`);
    if (!el) return;
    el.classList.add('guide-focus');
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const tm = setTimeout(place, 450);
    return () => { clearTimeout(tm); el.classList.remove('guide-focus'); };
  }, [target, i, place]);

  useLayoutEffect(() => { place(); }, [place, mini]);
  useEffect(() => {
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place); window.removeEventListener('resize', place); };
  }, [place]);

  if (!step) return null;
  const last = i >= list.length - 1;
  return (
    <div ref={card} className={`guide-card${pos ? ' at' : top ? ' top' : ''}${pos?.above ? ' above' : ''}${mini ? ' mini' : ''}`} role="dialog" aria-label={t('Helfer')}
      style={pos ? { top: pos.top, bottom: 'auto' } : undefined}>
      <button type="button" className="guide-me" onClick={() => setMini((m) => !m)} aria-label={mini ? t('Helfer gross') : t('Helfer klein machen')}>
        <GuideBuddy size={mini ? 44 : 58} mood={last ? 'happy' : 'talk'} />
      </button>
      {!mini && (
        <div className="guide-bubble">
          <div className="guide-head">
            <span className="guide-step">{t('Schritt {0} von {1}', { 0: i + 1, 1: list.length })}</span>
            <button type="button" className="guide-x" onClick={onClose} aria-label={t('Helfer schliessen')}>✕</button>
          </div>
          <strong>{step.title}</strong>
          <span className="guide-text">{step.text}</span>
          <div className="guide-dots" aria-hidden="true">{list.map((_, k) => <i key={k} className={k === i ? 'on' : k < i ? 'ok' : ''} />)}</div>
          <div className="guide-nav">
            {i > 0 && <button type="button" className="ghost small" onClick={() => setI(i - 1)}>{t('Zurück')}</button>}
            <span className="spacer" />
            {!last
              ? <button type="button" className="primary small" onClick={() => setI(i + 1)}>{t('Weiter')}</button>
              : <button type="button" className="primary small" onClick={onClose}>{t('Fertig')}</button>}
          </div>
        </div>
      )}
      {mini && <span className="guide-mini-t">{step.title}</span>}
    </div>
  );
}
