import { Copy, ExternalLink, Link2 } from 'lucide-react';
import { useState } from 'react';
import { dateText } from '../format.js';
import { api, PRESETS, type PresetName, type ShareLink } from '../api.js';
import { tr } from '../i18n.js';
import { navigate } from '../router.js';
import { Modal, useAsync, useCopy, useToast } from '../ui.js';

export function ShareDialog({ scanId, onClose }: { scanId: string; onClose: () => void }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const links = useAsync<ShareLink[]>(() => api.shares(scanId), [scanId]);
  const [mode, setMode] = useState('owner');
  const [lang, setLang] = useState('en');
  const [days, setDays] = useState(14);
  const [created, setCreated] = useState<string | null>(null);

  const create = async () => {
    try {
      const r = await api.createShare(scanId, { mode, lang, days });
      setCreated(r.url);
      links.reload();
      void copy(tr('Link', 'الرابط'), r.url);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const revoke = async (id: string) => {
    await api.revokeShare(id);
    links.reload();
    toast(tr('Link revoked', 'تم إبطال الرابط'));
  };

  return (
    <Modal title={tr('Share this report', 'مشاركة هذا التقرير')} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr(
          'Anyone with the link can read the report without an account. Links expire, can be revoked at any time, and never include security details.',
          'يمكن لأي شخص لديه الرابط قراءة التقرير دون حساب. تنتهي صلاحية الروابط ويمكن إبطالها في أي وقت، ولا تتضمن أي تفاصيل أمنية.',
        )}
      </p>
      <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
        <label className="field">
          {tr('Report', 'التقرير')}
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="owner">{tr('Owner summary', 'ملخص للمالك')}</option>
            <option value="developer">{tr('Developer report', 'تقرير للمطوّر')}</option>
          </select>
        </label>
        <label className="field">
          {tr('Language', 'اللغة')}
          <select className="select" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        <label className="field">
          {tr('Expires after', 'تنتهي بعد')}
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 14, 30, 90].map((d) => (
              <option key={d} value={d}>
                {tr(`${d} day${d > 1 ? 's' : ''}`, `${d} يوم`)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" onClick={() => void create()}>
          <Link2 size={14} /> {tr('Create link', 'إنشاء رابط')}
        </button>
      </div>
      {created ? (
        <div className="row" style={{ marginTop: 14 }}>
          <div className="code ellipsis" style={{ flex: 1 }} dir="ltr">
            {created}
          </div>
          <button className="btn sm" onClick={() => void copy(tr('Link', 'الرابط'), created)}>
            <Copy size={13} />
          </button>
          <a className="btn sm" href={created} target="_blank" rel="noreferrer">
            <ExternalLink size={13} />
          </a>
        </div>
      ) : null}
      {links.data?.length ? (
        <>
          <h2 className="sec">{tr('Links', 'الروابط')}</h2>
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Report', 'التقرير')}</th>
                  <th>{tr('Expires', 'تنتهي في')}</th>
                  <th>{tr('Views', 'المشاهدات')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {links.data.map((l) => {
                  const dead = l.revokedAt || new Date(l.expiresAt) < new Date();
                  return (
                    <tr key={l.id}>
                      <td>
                        {l.mode === 'owner' ? tr('Owner summary', 'ملخص للمالك') : tr('Developer report', 'تقرير للمطوّر')} · {l.lang === 'ar' ? 'العربية' : 'English'}
                      </td>
                      <td className="muted">{l.revokedAt ? tr('revoked', 'مُبطَل') : new Date(l.expiresAt) < new Date() ? tr('expired', 'منتهي') : dateText(l.expiresAt)}</td>
                      <td className="num">{l.views}</td>
                      <td style={{ textAlign: 'end' }}>
                        {dead ? null : (
                          <button className="btn sm danger" onClick={() => void revoke(l.id)}>
                            {tr('Revoke', 'إبطال')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {view}
    </Modal>
  );
}

export function MonitorDialog({ target, onClose }: { target: string; onClose: () => void }) {
  const toast = useToast();
  const [site, setSite] = useState(target);
  const [interval, setIntervalHours] = useState(24);
  const [preset, setPreset] = useState<PresetName>('standard');
  const [email, setEmail] = useState('');
  const [slack, setSlack] = useState('');
  const [teams, setTeams] = useState('');
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const p = PRESETS[preset];
      await api.createMonitor({ target: site.trim(), intervalHours: interval, maxPages: p.maxPages, maxFullPages: p.maxFullPages, ...('onlyPage' in p ? { onlyPage: true } : {}), notifyEmail: email.trim() || null, slackWebhook: slack.trim() || null, teamsWebhook: teams.trim() || null, onlyChanges });
      toast(tr('Monitor created', 'تم إنشاء المراقبة'));
      onClose();
      navigate({ name: 'monitors' });
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(false);
    }
  };

  return (
    <Modal title={tr('Monitor this site', 'مراقبة هذا الموقع')} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr(
          'Proov re-scans on a schedule and alerts you only when something changes: new bugs, bugs that came back, or a different verdict.',
          'يعيد Proov الفحص وفق جدول زمني وينبّهك فقط عند حدوث تغيير: أخطاء جديدة، أو أخطاء عادت للظهور، أو حكم مختلف.',
        )}
      </p>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          {tr('Website', 'الموقع')}
          <input className="input" value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://yourstore.com" dir="ltr" />
        </label>
        <div className="row wrap" style={{ gap: 12 }}>
          <label className="field" style={{ flex: 1 }}>
            {tr('Every', 'كل')}
            <select className="select" value={interval} onChange={(e) => setIntervalHours(Number(e.target.value))}>
              <option value={6}>{tr('6 hours', '6 ساعات')}</option>
              <option value={24}>{tr('day', 'يوم')}</option>
              <option value={168}>{tr('week', 'أسبوع')}</option>
            </select>
          </label>
          <label className="field" style={{ flex: 1 }}>
            {tr('Scan size', 'حجم الفحص')}
            <select className="select" value={preset} onChange={(e) => setPreset(e.target.value as PresetName)}>
              {(Object.keys(PRESETS) as PresetName[]).map((p) => (
                <option key={p} value={p}>
                  {PRESETS[p].label} · {PRESETS[p].note}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          {tr('Email alerts to', 'إرسال التنبيهات بالبريد إلى')}
          <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" type="email" dir="ltr" />
        </label>
        <label className="field">
          {tr('Slack webhook (optional)', 'Slack webhook (اختياري)')}
          <input className="input" value={slack} onChange={(e) => setSlack(e.target.value)} placeholder="https://hooks.slack.com/services/…" dir="ltr" />
        </label>
        <label className="field">
          {tr('Microsoft Teams webhook (optional)', 'Microsoft Teams webhook (اختياري)')}
          <input className="input" value={teams} onChange={(e) => setTeams(e.target.value)} placeholder="https://….environment.api.powerplatform.com/…/workflows/…" dir="ltr" />
          <span className="sub">{tr('In Teams: the channel’s ••• → Workflows → "Send webhook alerts to a channel", then copy the link.', 'في Teams: ••• بجانب القناة ← Workflows ← "Send webhook alerts to a channel"، ثم انسخ الرابط.')}</span>
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
          <span>{tr('Only alert when something changed', 'نبّهني فقط عند حدوث تغيير')}</span>
        </label>
        <div className="row">
          <span className="sp" />
          <button className="btn" onClick={onClose}>
            {tr('Cancel', 'إلغاء')}
          </button>
          <button className="btn primary" disabled={busy || !site.trim()} onClick={() => void create()}>
            {tr('Create monitor', 'إنشاء المراقبة')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** "Proov missed a bug": the team tells Proov what this scan did not report. It stays the
 *  organization's own; it teaches Proov what to look for next. */
export function MissedDialog({ scanId, target, onClose }: { scanId: string; target: string; onClose: () => void }) {
  const toast = useToast();
  const [description, setDescription] = useState('');
  const [pageUrl, setPageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api.reportMissed(scanId, description.trim(), pageUrl.trim());
      toast(tr('Thanks — Proov will learn from it. It is listed under Learning.', 'شكراً — سيتعلّم Proov منه. تجده في صفحة التعلّم.'));
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={tr('Proov missed a bug?', 'فات Proov خطأ؟')} onClose={onClose}>
      <form
        className="stack"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (description.trim().length >= 10) void send();
        }}
      >
        <div className="muted" style={{ fontSize: 13 }}>
          {tr(
            'Tell us what was wrong on the site that this scan did not report. It stays in your organization; Proov uses it to learn what to look for.',
            'أخبرنا بما كان خاطئاً في الموقع ولم يذكره هذا الفحص. يبقى داخل مؤسستك؛ ويستخدمه Proov ليتعلّم ما يبحث عنه.',
          )}
        </div>
        <label className="field">
          {tr('What was wrong', 'ما الخطأ')}
          <textarea className="input" rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tr('e.g. The search on Customers finds nothing when the name has capital letters.', 'مثال: البحث في صفحة العملاء لا يجد شيئاً إذا كان في الاسم أحرف كبيرة.')} dir="auto" />
        </label>
        <label className="field">
          {tr('Page (optional)', 'الصفحة (اختياري)')}
          <input className="input" value={pageUrl} onChange={(e) => setPageUrl(e.target.value)} placeholder={`${target.replace(/\/+$/, '')}/…`} dir="ltr" />
        </label>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary sm" disabled={busy || description.trim().length < 10}>
            {tr('Send', 'إرسال')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
