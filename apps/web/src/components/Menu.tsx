import { ChevronDown } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useDismiss } from './Popover.js';

export interface MenuItem {
  label: string;
  hint?: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
}

const MENU_WIDTH = 250;

/** Small dropdown menu (closes on outside click / Escape). */
export function Menu({ label, icon, items }: { label: string; icon?: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  // Opens toward the side with room: rightward from a button on the left, leftward near the right edge.
  const [alignEnd, setAlignEnd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, open, useCallback(() => setOpen(false), []));
  const toggle = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!open && r) setAlignEnd(document.documentElement.dir === 'rtl' ? r.right - MENU_WIDTH < 16 : r.left + MENU_WIDTH > window.innerWidth - 16);
    setOpen((o) => !o);
  };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn sm" onClick={toggle} aria-expanded={open}>
        {icon}
        {label}
        <ChevronDown size={13} />
      </button>
      {open ? (
        <div role="menu" className={`popover${alignEnd ? ' end' : ''}`} style={{ minWidth: MENU_WIDTH }}>
          {items.map((it) => {
            const inner = (
              <>
                <span className="row" style={{ gap: 8 }}>
                  {it.icon}
                  {it.label}
                </span>
                {it.hint ? (
                  <span className="faint" style={{ fontSize: 11.5, display: 'block', marginTop: 1 }}>
                    {it.hint}
                  </span>
                ) : null}
              </>
            );
            const style = { display: 'block', width: '100%', textAlign: 'start' as const, padding: '7px 10px', borderRadius: 7, fontSize: 13, background: 'transparent', border: 0 };
            return it.href ? (
              <a key={it.label} role="menuitem" href={it.href} target={it.href.startsWith('/api/') && !it.href.includes('report') ? undefined : '_blank'} rel="noreferrer" style={style} className="menu-item" onClick={() => setOpen(false)}>
                {inner}
              </a>
            ) : (
              <button
                key={it.label}
                role="menuitem"
                style={style}
                className="menu-item"
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
              >
                {inner}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
