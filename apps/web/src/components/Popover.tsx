import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

/** Closes an open dropdown on a click outside it or on Escape. */
export function useDismiss(ref: RefObject<HTMLElement>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [ref, open, close]);
}

/** A pill that opens a small panel of choices under it, like the option buttons of a chat box. */
export function Popover({
  label,
  icon,
  count,
  on = false,
  width = 320,
  title,
  children,
}: {
  label: ReactNode;
  icon?: ReactNode;
  /** A small number on the pill: how many choices inside are switched on. */
  count?: number;
  /** Marks the pill as holding a choice that differs from the default. */
  on?: boolean;
  width?: number;
  title?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Opens upward when the screen has more room above the pill than below it, and never taller than that room.
  const [place, setPlace] = useState<{ up: boolean; maxHeight: number }>({ up: false, maxHeight: 560 });
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!open && r) {
      const below = window.innerHeight - r.bottom - 16;
      const above = r.top - 16;
      const up = below < 360 && above > below;
      setPlace({ up, maxHeight: Math.min(560, Math.max(160, (up ? above : below) - 8)) });
    }
    setOpen((o) => !o);
  };
  return (
    <div ref={ref} className="pop-wrap">
      <button type="button" className={`pill${on ? ' on' : ''}`} aria-expanded={open} aria-haspopup="dialog" title={title} onClick={toggle}>
        {icon}
        {label}
        {count ? <span className="pill-count">{count}</span> : null}
        <ChevronDown size={13} className="pill-caret" />
      </button>
      {open ? (
        <div className={`popover${place.up ? ' up' : ''}`} role="dialog" style={{ width, maxHeight: place.maxHeight }}>
          {children(close)}
        </div>
      ) : null}
    </div>
  );
}

/** One choice in a popover: its name, a line on what it does, and a tick when it is the one chosen. */
export function PopItem({ title, text, chosen = false, onPick, aside }: { title: ReactNode; text?: ReactNode; chosen?: boolean; onPick: () => void; aside?: ReactNode }) {
  return (
    <button type="button" className={`pop-item${chosen ? ' chosen' : ''}`} aria-pressed={chosen} onClick={onPick}>
      <span className="pop-body">
        <span className="pop-title">
          {title}
          {aside ? <span className="pop-aside">{aside}</span> : null}
        </span>
        {text ? <span className="pop-text">{text}</span> : null}
      </span>
      <span className="pop-tick" aria-hidden="true" />
    </button>
  );
}
