import { useState } from 'react';
import { api } from '../api.js';
import { hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { Modal, Skeleton, useAsync } from '../ui.js';

/** Domain-ownership check: meta tag, file or DNS record. */
export function VerifyDialog({ projectId, host, onClose }: { projectId: string; host: string; onClose: () => void }) {
  const v = useAsync(() => api.verification(projectId), [projectId]);
  const [result, setResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const check = async (m: 'meta' | 'file' | 'dns') => setResult(await api.verify(projectId, m));
  return (
    <Modal title={tr(`Verify you own ${hostOf(host)}`, `أثبت ملكيتك لـ ${hostOf(host)}`)} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Add', 'أضف')} <b>{tr('one', 'واحداً فقط')}</b>{' '}
        {tr(
          'of these to your site, then press its Check button. Verification unlocks click-through checks (dead buttons) and full security details.',
          'مما يلي إلى موقعك، ثم اضغط زر «تحقّق» بجانبه. يفعّل التوثيق اختبار النقر على العناصر (الأزرار المعطّلة) وتفاصيل الأمان الكاملة.',
        )}
      </p>
      {v.data ? (
        <div className="stack" style={{ gap: 14 }}>
          {(
            [
              ['meta', tr('Meta tag (easiest)', 'وسم meta (الأسهل)'), v.data.methods.meta],
              ['file', tr('File', 'ملف'), v.data.methods.file],
              ['dns', tr('DNS TXT record', 'سجل DNS من نوع TXT'), v.data.methods.dns],
            ] as const
          ).map(([m, label, text]) => (
            <div key={m}>
              <div className="row">
                <span className="eyebrow">{label}</span>
                <span className="sp" />
                <button className="btn sm" onClick={() => void check(m)}>
                  {tr('Check', 'تحقّق')}
                </button>
              </div>
              <div className="code" style={{ marginTop: 6 }} dir="ltr">
                {text}
              </div>
            </div>
          ))}
          {result ? <div className={result.ok ? 'callout info' : 'callout'}>{result.ok ? tr('✓ Verified — active checks are on from the next scan.', '✓ تم التوثيق — تعمل الفحوص النشطة بدءاً من الفحص القادم.') : result.detail}</div> : null}
        </div>
      ) : (
        <Skeleton h={120} />
      )}
    </Modal>
  );
}
