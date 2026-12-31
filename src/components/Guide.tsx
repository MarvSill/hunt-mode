import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../i18n';

export interface GuideStep { target?: string; title: string; text: string }

/** Kleine Helfer-Figur (eigene Zeichnung): rundes Gesicht mit Mütze und Fernglas um den Hals. */
export function GuideBuddy({ size = 64, mood = 'talk' }: { size?: number; mood?: 'talk' | 'happy' }) {
  // Kleiner Späher im Kapuzenpulli mit leuchtendem Visier und Funk-Antenne (Farben wie die App).
  return (
    <svg className={`guide-buddy ${mood}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="gb-visor" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#f26b1d" /><stop offset="1" stopColor="#ffa040" /></linearGradient>
        <linearGradient id="gb-hood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2b3850" /><stop offset="1" stopColor="#161d2a" /></linearGradient>
        <clipPath id="gb-vclip"><rect x="19" y="23" width="26" height="9" rx="4.5" /></clipPath>
      </defs>
      <circle className="gb-ring" cx="32" cy="30" r="22" fill="none" stroke="#ff8c42" strokeWidth="1.5" />
      <ellipse cx="32" cy="61" rx="15" ry="2.5" fill="rgba(0,0,0,.45)" />
      <path d="M11 61c0-11 9-18 21-18s21 7 21 18z" fill="url(#gb-hood)" stroke="#34415a" strokeWidth="1.2" />
      <path d="M28 45l-1 8M36 45l1 8" stroke="#c3ccd8" strokeWidth="1.3" strokeLinecap="round" opacity=".6" />
      <circle cx="27" cy="54" r="1.3" fill="#c3ccd8" opacity=".7" /><circle cx="37" cy="54" r="1.3" fill="#c3ccd8" opacity=".7" />
      <path d="M45 11l4-6" stroke="#34415a" strokeWidth="2" strokeLinecap="round" />
      <circle className="gb-ping" cx="49.5" cy="4.8" r="2.4" fill="#ff8c42" />
      <path d="M32 8c11 0 19 8 19 20 0 9-5 16-11 19H24c-6-3-11-10-11-19 0-12 8-20 19-20z" fill="url(#gb-hood)" stroke="#34415a" strokeWidth="1.2" />
      <path d="M32 15c8 0 13 6 13 13 0 7-5 13-13 13s-13-6-13-13c0-7 5-13 13-13z" fill="#0a0d13" />
      <g className="gb-visor">
        <rect x="19" y="23" width="26" height="9" rx="4.5" fill="url(#gb-visor)" />
        <rect className="gb-scan" x="12" y="23" width="5" height="9" fill="#fff" opacity=".45" clipPath="url(#gb-vclip)" transform="skewX(-20)" />
        {mood === 'happy'
          ? <g stroke="#0a0d13" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M24 29l2.5-2.5L29 29" /><path d="M35 29l2.5-2.5L40 29" /></g>
          : <g className="gb-eyes" fill="#0a0d13"><rect x="24.5" y="25.5" width="4.5" height="4" rx="2" /><rect x="35" y="25.5" width="4.5" height="4" rx="2" /></g>}
      </g>
      <path className="gb-mouth" d="M29 36.5h6" stroke="#ffa040" strokeWidth="2" strokeLinecap="round" />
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
        <GuideBuddy size={mini ? 48 : 66} mood={last ? 'happy' : 'talk'} />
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
