import { useState } from 'react';
import { api } from '../api.js';
import { hostOf } from '../format.js';
import { Modal, Skeleton, useAsync } from '../ui.js';

/** Domain-ownership check: meta tag, file or DNS record. */
export function VerifyDialog({ projectId, host, onClose }: { projectId: string; host: string; onClose: () => void }) {
  const v = useAsync(() => api.verification(projectId), [projectId]);
  const [result, setResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const check = async (m: 'meta' | 'file' | 'dns') => setResult(await api.verify(projectId, m));
  return (
    <Modal title={`Verify you own ${hostOf(host)}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Add <b>one</b> of these to your site, then press its Check button. Verification unlocks click-through checks (dead buttons) and full security details.
      </p>
      {v.data ? (
        <div className="stack" style={{ gap: 14 }}>
          {(
            [
              ['meta', 'Meta tag (easiest)', v.data.methods.meta],
              ['file', 'File', v.data.methods.file],
              ['dns', 'DNS TXT record', v.data.methods.dns],
            ] as const
          ).map(([m, label, text]) => (
            <div key={m}>
              <div className="row">
                <span className="eyebrow">{label}</span>
                <span className="sp" />
                <button className="btn sm" onClick={() => void check(m)}>
                  Check
                </button>
              </div>
              <div className="code" style={{ marginTop: 6 }}>
                {text}
              </div>
            </div>
          ))}
          {result ? <div className={result.ok ? 'callout info' : 'callout'}>{result.ok ? '✓ Verified — active checks are on from the next scan.' : result.detail}</div> : null}
        </div>
      ) : (
        <Skeleton h={120} />
      )}
    </Modal>
  );
}
