import { ArrowRight, BadgeCheck, Bot, Layers, RefreshCcw, ServerCog, KeyRound } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api, PRESETS, type Scan } from '../api.js';
import { navigate } from '../router.js';
import { useToast } from '../ui.js';
import { LoginsDialog } from './Logins.js';
import { VerifyDialog } from './VerifyDialog.js';

const ICON: Record<string, ReactNode> = {
  'verify-domain': <BadgeCheck size={16} />,
  'test-account': <KeyRound size={16} />,
  'staging-payments': <ServerCog size={16} />,
  'more-pages': <Layers size={16} />,
  'robots-allow': <Bot size={16} />,
  rerun: <RefreshCcw size={16} />,
};

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};

/** "What we need from you": each coverage gap with the action that closes it. */
export function TodoCards({ todos, scan }: { todos: { key: string; en: string }[]; scan: Scan }) {
  const toast = useToast();
  const [verify, setVerify] = useState(false);
  const [logins, setLogins] = useState(false);
  const [staging, setStaging] = useState('');
  const o = (scan.options ?? {}) as Record<string, unknown>;

  const start = async (body: { target: string; preset?: keyof typeof PRESETS; envType?: 'production' | 'test' }) => {
    try {
      const p = body.preset ? PRESETS[body.preset] : { maxPages: Number(o['maxPages'] ?? 40), maxFullPages: Number(o['maxFullPages'] ?? 10), lightBrowser: o['lightBrowser'] !== false };
      const { scanId } = await api.startScan({ target: body.target, maxPages: p.maxPages, maxFullPages: p.maxFullPages, lightBrowser: p.lightBrowser, envType: body.envType ?? 'production' });
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const action = (key: string): ReactNode => {
    switch (key) {
      case 'verify-domain':
        return (
          <button className="btn sm" onClick={() => setVerify(true)}>
            Verify now
          </button>
        );
      case 'more-pages':
        return (
          <button className="btn sm" onClick={() => void start({ target: scan.target, preset: 'deep' })}>
            Run a Deep scan <ArrowRight size={13} />
          </button>
        );
      case 'rerun':
        return (
          <button className="btn sm" onClick={() => void start({ target: scan.target })}>
            Run again
          </button>
        );
      case 'robots-allow':
        return (
          <a className="btn sm" href="/bot" target="_blank" rel="noreferrer">
            How to allow ProovBot
          </a>
        );
      case 'staging-payments':
        return (
          <form
            className="row"
            style={{ gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (staging.trim()) void start({ target: staging.trim(), envType: 'test' });
            }}
          >
            <input className="input" style={{ width: 220, padding: '5px 9px', fontSize: 12.5 }} placeholder="https://staging.yoursite.com" value={staging} onChange={(e) => setStaging(e.target.value)} />
            <button className="btn sm" disabled={!staging.trim()}>
              Scan staging
            </button>
          </form>
        );
      case 'test-account':
        return (
          <button className="btn sm" onClick={() => setLogins(true)}>
            Add a test login
          </button>
        );
      default:
        return key.startsWith('fix-login:') ? (
          <button className="btn sm" onClick={() => setLogins(true)}>
            Fix the test login
          </button>
        ) : null;
    }
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="title">What we need from you</span>
        <span className="badge">{todos.length}</span>
      </div>
      {todos.map((t) => (
        <div key={t.key} className="todo-card">
          <div className="icon-tile" style={{ flex: 'none' }}>
            {ICON[t.key] ?? (t.key.startsWith('fix-login:') ? <KeyRound size={16} /> : <ArrowRight size={16} />)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="muted" style={{ fontSize: 13.5 }}>
              {t.en}
            </div>
            <div style={{ marginTop: 10 }}>{action(t.key)}</div>
          </div>
        </div>
      ))}
      {verify ? <VerifyDialog projectId={scan.projectId} host={scan.target} onClose={() => setVerify(false)} /> : null}
      {logins ? (
        <LoginsDialog
          projectId={scan.projectId}
          origin={originOf(scan.target)}
          onVerify={() => {
            setLogins(false);
            setVerify(true);
          }}
          onClose={() => setLogins(false)}
        />
      ) : null}
    </div>
  );
}
