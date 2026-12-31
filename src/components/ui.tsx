import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Icon, { type IconName } from './Icon';
import { STATUS_LABELS } from '../lib/games';
import { t } from '../i18n';

/**
 * Gemeinsame Bausteine, damit alle Seiten gleich aufgebaut sind:
 * grosser Titel, Listen mit Icon und Wert, Reiter, Status-Chips, farbige Buchstaben-Avatare, Fenster von unten.
 */

const AVATAR_COLORS = ['#ff4d57', '#60a5fa', '#34d399', '#f5b83d', '#c084fc', '#f472b6', '#22d3ee', '#fb923c'];

/** Jede Person bekommt immer dieselbe Farbe (aus ihrer ID oder ihrem Namen). */
export function personColor(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function Avatar({ name, id, size = 40 }: { name: string; id?: string; size?: number }) {
  const c = personColor(id ?? name);
  return (
    <span className="av" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.42), color: c, background: `${c}22`, borderColor: `${c}55` }}>
      {(name.trim().charAt(0) || '?').toUpperCase()}
    </span>
  );
}

export function AvatarStack({ people, max = 5 }: { people: { name: string; id?: string }[]; max?: number }) {
  const shown = people.slice(0, max);
  return (
    <span className="avs">
      {shown.map((p, i) => <Avatar key={(p.id ?? p.name) + i} name={p.name} id={p.id} size={26} />)}
      {people.length > max && <span className="av more" style={{ width: 26, height: 26, fontSize: 11 }}>+{people.length - max}</span>}
    </span>
  );
}

/** Grosser Seitentitel links, rechts höchstens ein Knopf. */
export function PageHeader({ title, sub, back, right }: { title: ReactNode; sub?: ReactNode; back?: string; right?: ReactNode }) {
  return (
    <div className="page-head">
      {back && <Link to={back} className="iconbtn" aria-label={t('Zurück')}><Icon name="back" /></Link>}
      <div className="spacer">
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      {right}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div className="section-title split"><span>{children}</span>{right}</div>;
}

const STATUS_TONE: Record<string, string> = {
  entwurf: '', geplant: 'b', lobby: 'y', vorsprung: 'g', laeuft: 'g', pausiert: 'y', finale: 'g', beendet: '', archiviert: '',
};

/** Status als farbiger Chip: Lobby gelb, Geplant blau, Läuft grün. */
export function StatusChip({ status, children }: { status: string; children?: ReactNode }) {
  return <span className={`chip-s ${STATUS_TONE[status] ?? ''}`}>{children ?? STATUS_LABELS[status] ?? status}</span>;
}

export function Chip({ tone = '', children }: { tone?: '' | 'g' | 'y' | 'b' | 'r'; children: ReactNode }) {
  return <span className={`chip-s ${tone}`}>{children}</span>;
}

/** Zeile in einer Liste: Icon links, Text, Wert rechts, Pfeil. Mit `to` ein Link, mit `onClick` ein Knopf. */
export function ListRow({ icon, color = '#94a1b2', title, sub, value, to, onClick, danger, chevron = true, children }: {
  icon?: IconName; color?: string; title: ReactNode; sub?: ReactNode; value?: ReactNode; to?: string; onClick?: () => void; danger?: boolean; chevron?: boolean; children?: ReactNode;
}) {
  const inner = (
    <>
      {icon && <span className="ri" style={{ background: `${color}22`, color }}><Icon name={icon} size={19} /></span>}
      <span className="spacer">
        <span className={`t${danger ? ' danger-text' : ''}`}>{title}</span>
        {sub && <span className="s">{sub}</span>}
      </span>
      {value !== undefined && <span className="v">{value}</span>}
      {children}
      {(to || onClick) && chevron && <span className="chev"><Icon name="chevron" size={19} /></span>}
    </>
  );
  if (to) return <Link to={to} className="lrow">{inner}</Link>;
  if (onClick) return <button type="button" className="lrow" onClick={onClick}>{inner}</button>;
  return <div className="lrow">{inner}</div>;
}

export function ListBox({ children }: { children: ReactNode }) {
  return <div className="lbox">{children}</div>;
}

/** Reiter wie bei iOS. */
export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; badge?: number }[] }) {
  return (
    <div className="seg" role="tablist">
      {items.map((it) => (
        <button key={it.id} type="button" role="tab" aria-selected={value === it.id} className={value === it.id ? 'on' : ''} onClick={() => onChange(it.id)}>
          {it.label}{it.badge ? <b>{it.badge}</b> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * Griff oben an einem Fenster von unten: hoch- und runterziehen ändert die Höhe des Fensters
 * (mehr Karte oder mehr Inhalt). Kurz antippen ändert nichts.
 */
export function Grip() {
  function down(e: React.PointerEvent<HTMLDivElement>) {
    const card = e.currentTarget.parentElement;
    if (!card) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = card.getBoundingClientRect().height;
    const bottom = card.getBoundingClientRect().bottom;
    const move = (ev: PointerEvent) => {
      const h = Math.max(160, Math.min(bottom - 40, startH + (startY - ev.clientY)));
      card.style.height = `${h}px`;
      card.style.maxHeight = 'none';
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  return <div className="sheet-grip drag" onPointerDown={down} onClick={(e) => e.stopPropagation()} aria-hidden="true"><i /></div>;
}

/** Fenster von unten. Schliesst mit Tippen auf den Hintergrund oder Escape. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  const kb = useKeyboardInset(open);
  if (!open) return null;
  return (
    <div className="sheet-bg" style={kb ? { bottom: kb } : undefined} onClick={onClose}>
      <div className="bsheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <Grip />
        <div className="sheet-head"><h2>{title}</h2><button type="button" className="iconbtn" aria-label={t('Schliessen')} onClick={onClose}><Icon name="x" size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

/**
 * Höhe der Bildschirm-Tastatur. Auf dem iPhone schiebt die Tastatur die Seite nicht hoch, sondern liegt darüber;
 * damit Fenster unten (Bottom-Sheets) über der Tastatur bleiben, rücken sie um diese Höhe nach oben.
 */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const update = () => {
      const h = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      setInset(h > 80 ? h : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); setInset(0); };
  }, [active]);
  return inset;
}

/** Code-Eingabe mit einzelnen Kästchen (ein echtes Eingabefeld liegt darüber, damit Einfügen und Autofill gehen). */
export function CodeBoxes({ value, onChange, length = 6, autoFocus, label }: { value: string; onChange: (v: string) => void; length?: number; autoFocus?: boolean; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) ref.current?.focus(); }, [autoFocus]);
  return (
    <div className="code6" onClick={() => ref.current?.focus()}>
      {Array.from({ length }, (_, i) => (
        <span key={i} className={`${value[i] ? 'f' : ''}${i === Math.min(value.length, length - 1) ? ' c' : ''}`}>{value[i] ?? ''}</span>
      ))}
      <input ref={ref} aria-label={label} inputMode="numeric" autoComplete="one-time-code" maxLength={length} value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))} />
    </div>
  );
}

/** Leerer Zustand, der erklärt, was man tun kann. */
export function EmptyState({ icon, title, text, children }: { icon: IconName; title: ReactNode; text: ReactNode; children?: ReactNode }) {
  return (
    <div className="empty-x">
      <div className="empty-ico"><Icon name={icon} size={44} /></div>
      <div className="empty-t">{title}</div>
      <div className="muted">{text}</div>
      {children}
    </div>
  );
}

/** Ring-Countdown: pct = wie viel noch übrig ist (0 bis 1), in der Mitte gross die Zeit. */
export function Ring({ pct, big, small, size = 92 }: { pct: number; big: ReactNode; small?: ReactNode; size?: number }) {
  const p = Math.max(0, Math.min(1, Number.isFinite(pct) ? pct : 0));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="43" stroke="var(--surface-3)" strokeWidth="9" fill="none" />
        <circle cx="50" cy="50" r="43" stroke="url(#hm-ring)" strokeWidth="9" fill="none" strokeLinecap="round" strokeDasharray={`${270 * p} 270`} transform="rotate(-90 50 50)" />
        <defs><linearGradient id="hm-ring"><stop offset="0" stopColor="#0a6f7a" /><stop offset="1" stopColor="#118b96" /></linearGradient></defs>
      </svg>
      <div className="ring-in"><div className="ring-big">{big}</div>{small && <div className="ring-small">{small}</div>}</div>
    </div>
  );
}

/** Farbiger Buchstabe einer Person im Spiel (A, B, H1 …) in ihrer Spielfarbe. */
export function TagAvatar({ tag, color, size = 36 }: { tag: string; color: string; size?: number }) {
  return <span className="av" style={{ width: size, height: size, fontSize: Math.round(size * (tag.length > 1 ? 0.34 : 0.42)), color, background: `${color}22`, borderColor: `${color}66` }}>{tag}</span>;
}
