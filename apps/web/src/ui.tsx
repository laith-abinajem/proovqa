// Shared UI components (built only on the token-driven classes in styles.css).

import { grade as gradeOf } from '@proov/core/score';
import { X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Finding, Severity } from './api.js';
import { CATEGORY_LABEL, SEVERITY_LABEL, VERDICT_LABEL } from './format.js';
import { tr } from './i18n.js';

export function VerdictBadge({ value, large = false }: { value: string; large?: boolean }) {
  return <span className={`badge with-dot verdict v-${value}${large ? ' lg' : ''}`}>{VERDICT_LABEL[value] ?? value}</span>;
}

export function SeverityTag({ value }: { value: Severity }) {
  return (
    <span className={`sev sev-${value}`} title={SEVERITY_LABEL[value]}>
      {value}
    </span>
  );
}

/** A finding's area as a label (Performance, Security …); the dot's color is the area's. */
export function CategoryTag({ value }: { value: string }) {
  return <span className={`badge with-dot cat cat-${value}`}>{CATEGORY_LABEL[value] ?? value}</span>;
}

export function Grade({ score, large = false }: { score: number | null | undefined; large?: boolean }) {
  const g = gradeOf(score ?? null);
  const cls = g ? `grade-${g[0]}` : 'grade-none';
  return <span className={`grade ${cls}${large ? ' lg' : ''}`}>{g ?? '—'}</span>;
}

export function scoreColor(n: number | null | undefined): string {
  if (n === null || n === undefined) return 'var(--text-faint)';
  return n >= 85 ? 'var(--verdict-ready)' : n >= 65 ? 'var(--verdict-risks)' : 'var(--verdict-not-ready)';
}

export function ScoreRing({ score }: { score: number | null }) {
  return (
    <div className="ring" style={{ ['--p' as string]: score ?? 0, ['--c' as string]: scoreColor(score) }}>
      <div>{score ?? '—'}</div>
    </div>
  );
}

export function Bar({ value, color }: { value: number; color?: string }) {
  return (
    <div className="bar">
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color ?? 'var(--highlight)' }} />
    </div>
  );
}

const SEV_VARS: Record<Severity, string> = { S1: 'var(--severity-s1)', S2: 'var(--severity-s2)', S3: 'var(--severity-s3)', S4: 'var(--severity-s4)' };

/** Stacked bar of open bugs by severity. */
export function SeverityBar({ counts }: { counts: Partial<Record<Severity, number>> }) {
  const total = (['S1', 'S2', 'S3', 'S4'] as Severity[]).reduce((s, k) => s + (counts[k] ?? 0), 0);
  if (!total) return <span className="faint">—</span>;
  return (
    <div className="sevbar" title={(['S1', 'S2', 'S3', 'S4'] as Severity[]).map((k) => `${k}: ${counts[k] ?? 0}`).join(' · ')}>
      {(['S1', 'S2', 'S3', 'S4'] as Severity[]).map((k) => (counts[k] ? <i key={k} style={{ width: `${((counts[k] ?? 0) / total) * 100}%`, background: SEV_VARS[k] }} /> : null))}
    </div>
  );
}

export function severityCounts(findings: Finding[]): Record<Severity, number> {
  const c: Record<Severity, number> = { S1: 0, S2: 0, S3: 0, S4: 0 };
  for (const f of findings) if ((f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open') c[f.severity]++;
  return c;
}

const STAT_TONE = { bad: 'var(--verdict-not-ready)', warn: 'var(--verdict-risks)' } as const;

export function Stat({ label, value, unit, hint, tone }: { label: string; value: ReactNode; unit?: string | undefined; hint?: ReactNode; tone?: keyof typeof STAT_TONE | undefined }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="v" style={tone ? { color: STAT_TONE[tone] } : undefined}>
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon ? <div className="icon-tile">{icon}</div> : null}
      <div style={{ color: 'var(--text)', fontWeight: 600 }}>{title}</div>
      {children ? <div style={{ marginTop: 6 }}>{children}</div> : null}
    </div>
  );
}

export function Skeleton({ h = 16, w = '100%' }: { h?: number; w?: number | string }) {
  return <div className="skeleton" style={{ height: h, width: w }} />;
}

export function Modal({ title, onClose, children, wide = false }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEscape(onClose);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" style={wide ? { width: 'min(1040px, calc(100vw - 32px))' } : undefined}>
        <div className="head">
          <div style={{ fontWeight: 600 }}>{title}</div>
          <span className="sp" />
          <button className="btn ghost icon" onClick={onClose} aria-label={tr('Close', 'إغلاق')}>
            <X size={16} />
          </button>
        </div>
        <div className="body">{children}</div>
      </div>
    </>
  );
}

export function Drawer({ title, onClose, children, actions }: { title: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEscape(onClose);
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="head">
          <div style={{ fontWeight: 600, minWidth: 0 }} className="ellipsis">
            {title}
          </div>
          <span className="sp" />
          {actions}
          <button className="btn ghost icon" onClick={onClose} aria-label={tr('Close', 'إغلاق')}>
            <X size={16} />
          </button>
        </div>
        <div className="body">{children}</div>
      </aside>
    </>
  );
}

function useEscape(fn: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && fn();
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, [fn]);
}

// ---- toasts ----
interface ToastMsg {
  id: number;
  text: string;
  err?: boolean;
}
const ToastCtx = createContext<(text: string, err?: boolean) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const push = useCallback((text: string, err = false) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, err }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast${t.err ? ' err' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Copy text; falls back to a modal with the text when the clipboard is unavailable. */
export function useCopy() {
  const toast = useToast();
  const [fallback, setFallback] = useState<{ label: string; text: string } | null>(null);
  const copy = useCallback(
    async (label: string, text: string | Promise<string>) => {
      let value = '';
      try {
        value = await text;
        await navigator.clipboard.writeText(value);
        toast(tr(`${label} copied`, `تم نسخ ${label}`));
      } catch (e) {
        if (value) setFallback({ label, text: value });
        else toast((e as Error).message, true);
      }
    },
    [toast],
  );
  const view = fallback ? (
    <Modal title={fallback.label} onClose={() => setFallback(null)}>
      <div className="faint" style={{ marginBottom: 8 }}>
        {tr('Copy it from here:', 'انسخه من هنا:')}
      </div>
      <pre className="code" style={{ maxHeight: '60vh', overflow: 'auto' }} dir="ltr">
        {fallback.text}
      </pre>
    </Modal>
  ) : null;
  return { copy, view };
}

/** Poll a loader while `active` is true. */
export function usePoll(fn: () => void, ms: number, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const t = setInterval(fn, ms);
    return () => clearInterval(t);
  }, [fn, ms, active]);
}

export function useAsync<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (d) => {
        if (!live) return;
        setData(d);
        setError(null);
        setLoading(false);
      },
      (e: unknown) => {
        if (!live) return;
        setError((e as Error).message);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
    // `load` changes every render; the caller lists what it depends on in `deps`.
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}
