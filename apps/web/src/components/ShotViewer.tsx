import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { currentLang, tr } from '../i18n.js';

/** One picture in the viewer. */
export interface Shot {
  src: string;
  /** What the picture shows, for screen readers. */
  alt: string;
  caption?: ReactNode;
}

export type ViewerAction = 'prev' | 'next' | 'close';

/** The index kept inside the set: 0 for an empty set or a number that is not one. */
export function clampIndex(i: number, count: number): number {
  if (count <= 0 || !Number.isFinite(i)) return 0;
  return Math.min(Math.max(Math.trunc(i), 0), count - 1);
}

/** One picture back or forward; it stops at the first and the last rather than going round. */
export const moveIndex = (i: number, count: number, by: -1 | 1): number => clampIndex(clampIndex(i, count) + by, count);

/** What a key does in the viewer. ← and → follow the reading direction, so in Arabic → goes back.
 *  A key held with Alt, Ctrl or Cmd is the browser's (Alt+← is "back"). */
export function keyAction(e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }, rtl: boolean): ViewerAction | null {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.key === 'Escape') return 'close';
  if (e.key === 'ArrowLeft') return rtl ? 'next' : 'prev';
  if (e.key === 'ArrowRight') return rtl ? 'prev' : 'next';
  return null;
}

/** A picture far taller than wide (a whole-page screenshot) is shown at full width and scrolled, not shrunk to a strip. */
export const isTall = (width: number, height: number): boolean => width > 0 && height / width > 2.5;

/** A set of pictures, one large at a time, with previous / next, the arrow keys and Esc. */
export function ShotViewer({ shots, start, onClose }: { shots: Shot[]; start: number; onClose: () => void }) {
  const [at, setAt] = useState(() => clampIndex(start, shots.length));
  const [tallSrc, setTallSrc] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const go = useCallback((by: -1 | 1) => setAt((i) => moveIndex(i, shots.length, by)), [shots.length]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const act = keyAction(e, currentLang() === 'ar');
      if (!act) return;
      // Taken before a drawer underneath sees it, so Esc closes the viewer and nothing else.
      e.preventDefault();
      e.stopPropagation();
      if (act === 'close') onClose();
      else go(act === 'prev' ? -1 : 1);
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [go, onClose]);

  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => {
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  const shot = shots[clampIndex(at, shots.length)];
  if (!shot) return null;
  const many = shots.length > 1;
  // On the page's body, so a dialog or list it is opened from cannot clip, move or style it.
  return createPortal(
    <>
      <div className="overlay viewer-overlay" onClick={onClose} />
      <div className="viewer" role="dialog" aria-modal="true" aria-label={tr('Pictures', 'الصور')} tabIndex={-1} ref={box}>
        <div className="viewer-head">
          {many ? (
            <span className="viewer-count num" aria-live="polite">
              {tr(`${at + 1} of ${shots.length}`, `${at + 1} من ${shots.length}`)}
            </span>
          ) : null}
          <span className="sp" />
          <a className="btn ghost sm" href={shot.src} target="_blank" rel="noreferrer">
            <ExternalLink size={13} /> {tr('Open full size', 'فتح بالحجم الكامل')}
          </a>
          <button type="button" className="btn ghost icon" onClick={onClose} aria-label={tr('Close', 'إغلاق')}>
            <X size={16} />
          </button>
        </div>
        <div className={`viewer-stage${many ? '' : ' one'}`}>
          {many ? (
            <button type="button" className="viewer-nav" onClick={() => go(-1)} disabled={at === 0} aria-label={tr('Previous picture', 'الصورة السابقة')}>
              <ChevronLeft size={20} className="flip-rtl" />
            </button>
          ) : null}
          <div className={`viewer-pic${tallSrc === shot.src ? ' tall' : ''}`}>
            <img
              key={shot.src}
              src={shot.src}
              alt={shot.alt}
              onLoad={(e) => {
                if (isTall(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)) setTallSrc(shot.src);
              }}
            />
          </div>
          {many ? (
            <button type="button" className="viewer-nav" onClick={() => go(1)} disabled={at === shots.length - 1} aria-label={tr('Next picture', 'الصورة التالية')}>
              <ChevronRight size={20} className="flip-rtl" />
            </button>
          ) : null}
        </div>
        {shot.caption ? <div className="viewer-caption">{shot.caption}</div> : null}
      </div>
    </>,
    document.body,
  );
}

/** The viewer as a hook: `show(shots, i)` opens it at picture i; render `view` once in the component. */
export function useShotViewer(): { show: (shots: Shot[], at: number) => void; view: ReactNode } {
  const [open, setOpen] = useState<{ shots: Shot[]; at: number } | null>(null);
  const show = useCallback((shots: Shot[], at: number) => setOpen({ shots, at }), []);
  const close = useCallback(() => setOpen(null), []);
  return { show, view: open ? <ShotViewer shots={open.shots} start={open.at} onClose={close} /> : null };
}
