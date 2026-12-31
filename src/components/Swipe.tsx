import { useRef, useState, type ReactNode } from 'react';

/**
 * Zur Seite wischen = wegwischen (wie Meldungen auf dem Handy). Mit `up` auch nach oben wegwischen (für Meldungen,
 * die oben hereinkommen). Ein kurzes Antippen bleibt ein normaler Klick.
 */
export default function Swipe({ onDismiss, children, className, role, up }: { onDismiss: () => void; children: ReactNode; className?: string; role?: string; up?: boolean }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [gone, setGone] = useState<'x' | 'y' | null>(null);
  const moved = Math.max(Math.abs(dx), Math.abs(dy));
  const transform = gone === 'x' ? `translateX(${dx > 0 ? 120 : -120}%)` : gone === 'y' ? 'translateY(-160%)' : `translate(${dx}px, ${dy}px)`;
  return (
    <div
      className={className}
      role={role}
      style={{ transform, opacity: gone ? 0 : 1 - Math.min(0.7, moved / 300), transition: start.current ? 'none' : 'transform .2s, opacity .2s', touchAction: up ? 'none' : 'pan-y' }}
      onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || s.id !== e.pointerId) return;
        const x = e.clientX - s.x;
        const y = e.clientY - s.y;
        if (Math.abs(x) > 8 && Math.abs(x) > Math.abs(y)) { setDx(x); setDy(0); }
        else if (up && y < -8 && Math.abs(y) > Math.abs(x)) { setDy(y); setDx(0); }
      }}
      onPointerUp={() => {
        start.current = null;
        const side = Math.abs(dx) > 90;
        const top = up && dy < -40;
        if (side || top) {
          setGone(side ? 'x' : 'y');
          setTimeout(onDismiss, 180);
        } else { setDx(0); setDy(0); }
      }}
      onPointerCancel={() => { start.current = null; setDx(0); setDy(0); }}
    >
      {children}
    </div>
  );
}
