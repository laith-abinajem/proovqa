import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
}

/** Small dropdown menu (closes on outside click / Escape). */
export function Menu({ label, icon, items }: { label: string; icon?: ReactNode; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {icon}
        {label}
        <ChevronDown size={13} />
      </button>
      {open ? (
        <div
          role="menu"
          style={{
            position: 'absolute',
            insetInlineEnd: 0,
            top: 'calc(100% + 6px)',
            minWidth: 250,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: 6,
            zIndex: 40,
            boxShadow: '0 16px 48px rgba(0,0,0,.55)',
          }}
        >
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
