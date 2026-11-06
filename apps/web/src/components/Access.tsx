import { Braces, Copy, KeyRound, Loader2, Phone, RefreshCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, type SiteAccess } from '../api.js';
import { hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { Modal, Skeleton, useAsync, useCopy, useToast } from '../ui.js';

/** The Cloudflare WAF custom-rule expression that lets requests with Proov's bypass header in. */
export const cloudflareRule = (header: string, value: string) => `(http.request.headers["${header}"][0] eq "${value}")`;

/** How Proov reaches a protected site: a firewall bypass header and a staging password. */
export function AccessDialog({ projectId, origin, onClose }: { projectId: string; origin: string; onClose: () => void }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const res = useAsync<SiteAccess>(() => api.access(projectId), [projectId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [staging, setStaging] = useState({ username: '', password: '' });
  const [apiToken, setApiToken] = useState('');
  const [testPhone, setTestPhone] = useState('');
  const host = hostOf(origin);
  const a = res.data;

  const act = async (key: string, run: () => Promise<unknown>, done: string): Promise<boolean> => {
    setBusy(key);
    try {
      await run();
      res.reload();
      toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message, true);
      return false;
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };
  const twice = (key: string, run: () => void) => (confirm === key ? run() : setConfirm(key));

  return (
    <Modal title={tr(`Site access · ${host}`, `الوصول إلى الموقع · ${host}`)} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('For sites behind a firewall, bot protection or a staging password. Proov sends these only to', 'للمواقع المحمية بجدار حماية أو بحماية من البوتات أو بكلمة مرور لبيئة الاختبار. لا يرسل Proov هذه البيانات إلا إلى')}{' '}
        <b dir="ltr">{host}</b>{' '}
        {tr('and its subdomains — never to the other services its pages load (analytics, CDNs, payments).', 'ونطاقاته الفرعية — ولا يرسلها أبدًا إلى الخدمات الأخرى التي تحمّلها صفحاته (التحليلات وشبكات CDN والمدفوعات).')}
      </p>
      {!a ? (
        <Skeleton h={160} />
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          {!a.readable ? <div className="callout">{tr('These settings were saved under an older vault key. Make a new bypass header and enter the staging password again.', 'حُفظت هذه الإعدادات بمفتاح خزنة قديم. أنشئ ترويسة تجاوز جديدة وأدخل كلمة مرور بيئة الاختبار مرة أخرى.')}</div> : null}

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <ShieldCheck size={16} />
              <b>{tr('Firewall bypass header', 'ترويسة تجاوز جدار الحماية')}</b>
              <span className="sp" />
              {a.bypass ? <span className="badge v-ready">{tr('on', 'مفعّلة')}</span> : <span className="badge">{tr('off', 'متوقفة')}</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              {tr(
                'Bot protection (Cloudflare, Sucuri, Imperva…) may block ProovBot. Instead of allowing our IP addresses — which would let every Proov user past your firewall — add a skip rule for this secret header. Only requests that carry it get through.',
                'قد تحظر أنظمة الحماية من البوتات (Cloudflare وSucuri وImperva…) ProovBot. بدل السماح لعناوين IP الخاصة بنا — ما يتيح لكل مستخدمي Proov تجاوز جدار الحماية لديك — أضف قاعدة تخطٍّ لهذه الترويسة السرية. لا تمر إلا الطلبات التي تحملها.',
              )}
            </div>
            {a.bypass ? (
              <>
                <CopyLine label={tr('Header', 'الترويسة')} value={a.bypass.header} onCopy={copy} />
                <CopyLine label={tr('Value', 'القيمة')} value={a.bypass.value} onCopy={copy} />
                <div className="eyebrow" style={{ marginTop: 6 }}>
                  {tr('Cloudflare: Security → WAF → Custom rules → Create rule → Edit expression', 'في Cloudflare: Security ← WAF ← Custom rules ← Create rule ← Edit expression')}
                </div>
                <CopyLine label={tr('Expression', 'التعبير')} value={cloudflareRule(a.bypass.header, a.bypass.value)} onCopy={copy} />
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {tr('Action:', 'الإجراء:')} <b>Skip</b>{' '}
                  {tr(
                    '— all remaining custom rules, rate limiting rules, managed rules and Super Bot Fight Mode; also tick Browser Integrity Check. Other firewalls: allow requests whose',
                    '— لكل ما تبقى من custom rules وrate limiting rules وmanaged rules وSuper Bot Fight Mode، وحدّد أيضًا Browser Integrity Check. في جدران الحماية الأخرى: اسمح بالطلبات التي تحمل الترويسة',
                  )}{' '}
                  <span className="mono" dir="ltr">{a.bypass.header}</span>{' '}
                  {tr('header equals the value.', 'بالقيمة نفسها.')}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn sm" disabled={busy !== null} onClick={() => twice('rotate', () => void act('rotate', () => api.rotateBypass(projectId), tr('New secret made — update your firewall rule', 'أُنشئت قيمة سرية جديدة — حدّث قاعدة جدار الحماية')))}>
                    {busy === 'rotate' ? <Loader2 size={13} className="spin" /> : <RefreshCcw size={13} />} {confirm === 'rotate' ? tr('The old one stops working — sure?', 'ستتوقف القيمة القديمة عن العمل — هل أنت متأكد؟') : tr('Make a new secret', 'إنشاء قيمة سرية جديدة')}
                  </button>
                  <button className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('bypass-off', () => void act('bypass-off', () => api.removeBypass(projectId), tr('Bypass header removed', 'تمت إزالة ترويسة التجاوز')))}>
                    <Trash2 size={13} /> {confirm === 'bypass-off' ? tr('Remove?', 'إزالة؟') : tr('Remove', 'إزالة')}
                  </button>
                </div>
              </>
            ) : (
              <div>
                <button className="btn primary sm" disabled={busy !== null} onClick={() => void act('create', () => api.rotateBypass(projectId), tr('Bypass header created', 'تم إنشاء ترويسة التجاوز'))}>
                  {busy === 'create' ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />} {tr('Create a bypass header', 'إنشاء ترويسة تجاوز')}
                </button>
              </div>
            )}
          </div>

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <KeyRound size={16} />
              <b>{tr('Staging password', 'كلمة مرور بيئة الاختبار')}</b>
              <span className="sp" />
              {a.basicAuth ? <span className="badge v-ready">{tr(`saved for ${a.basicAuth.username}`, `محفوظة للمستخدم ${a.basicAuth.username}`)}</span> : <span className="badge">{tr('off', 'متوقفة')}</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              {tr(
                'For staging or preview sites where the browser asks for a username and password before showing anything (HTTP basic auth). This is not a test account — add those in Logins.',
                'لمواقع الاختبار أو المعاينة التي يطلب فيها المتصفح اسم مستخدم وكلمة مرور قبل عرض أي شيء (HTTP basic auth). هذا ليس حساب اختبار — أضف حسابات الاختبار في قسم تسجيلات الدخول.',
              )}
            </div>
            <form
              className="row wrap"
              style={{ gap: 8, alignItems: 'flex-end' }}
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (staging.username.trim() && staging.password)
                  void act('staging', () => api.setStagingPassword(projectId, { username: staging.username.trim(), password: staging.password }), tr('Staging password saved', 'تم حفظ كلمة مرور بيئة الاختبار')).then((ok) => {
                    if (ok) setStaging({ username: '', password: '' });
                  });
              }}
            >
              <label className="field" style={{ flex: '1 1 180px' }}>
                {tr('Username', 'اسم المستخدم')}
                <input className="input" value={staging.username} onChange={(e) => setStaging({ ...staging, username: e.target.value })} placeholder={a.basicAuth?.username ?? ''} dir="ltr" />
              </label>
              <label className="field" style={{ flex: '1 1 180px' }}>
                {tr('Password', 'كلمة المرور')}
                <input className="input" type="password" autoComplete="new-password" value={staging.password} onChange={(e) => setStaging({ ...staging, password: e.target.value })} dir="ltr" />
              </label>
              <button className="btn sm" disabled={busy !== null || !staging.username.trim() || !staging.password}>
                {busy === 'staging' ? <Loader2 size={13} className="spin" /> : null} {a.basicAuth ? tr('Replace', 'استبدال') : tr('Save', 'حفظ')}
              </button>
              {a.basicAuth ? (
                <button type="button" className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('staging-off', () => void act('staging-off', () => api.removeStagingPassword(projectId), tr('Staging password removed', 'تمت إزالة كلمة مرور بيئة الاختبار')))}>
                  <Trash2 size={13} /> {confirm === 'staging-off' ? tr('Remove?', 'إزالة؟') : tr('Remove', 'إزالة')}
                </button>
              ) : null}
            </form>
          </div>

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <Braces size={16} />
              <b>{tr('API token', 'رمز API')}</b>
              <span className="sp" />
              {a.apiToken ? <span className="badge v-ready">{tr('saved', 'محفوظ')}</span> : <span className="badge">{tr('off', 'متوقف')}</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              {tr(
                'For a backend with no login page. Proov sends it as a bearer token when it tests your API, and compares the answer with no token at all. Use a token for a test account.',
                'للخلفيات التي لا تملك صفحة تسجيل دخول. يرسله Proov كرمز Bearer عند اختبار الـ API، ويقارن الرد برد دون أي رمز. استخدم رمزاً لحساب اختبار.',
              )}
            </div>
            <form
              className="row wrap"
              style={{ gap: 8, alignItems: 'flex-end' }}
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (apiToken.trim())
                  void act('api-token', () => api.setApiToken(projectId, apiToken.trim()), tr('API token saved', 'تم حفظ رمز API')).then((ok) => {
                    if (ok) setApiToken('');
                  });
              }}
            >
              <label className="field" style={{ flex: '1 1 260px' }}>
                {tr('Token', 'الرمز')}
                <input className="input" type="password" autoComplete="new-password" value={apiToken} onChange={(e) => setApiToken(e.target.value)} dir="ltr" />
              </label>
              <button className="btn sm" disabled={busy !== null || !apiToken.trim()}>
                {busy === 'api-token' ? <Loader2 size={13} className="spin" /> : null} {a.apiToken ? tr('Replace', 'استبدال') : tr('Save', 'حفظ')}
              </button>
              {a.apiToken ? (
                <button type="button" className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('api-token-off', () => void act('api-token-off', () => api.removeApiToken(projectId), tr('API token removed', 'تمت إزالة رمز API')))}>
                  <Trash2 size={13} /> {confirm === 'api-token-off' ? tr('Remove?', 'إزالة؟') : tr('Remove', 'إزالة')}
                </button>
              ) : null}
            </form>
          </div>

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <Phone size={16} />
              <b>{tr('Test phone number', 'رقم هاتف للاختبار')}</b>
              <span className="sp" />
              {a.testPhone ? <span className="badge v-ready">{tr('saved', 'محفوظ')}</span> : <span className="badge">{tr('off', 'متوقف')}</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              {tr(
                "For forms that take only a local number, such as 05… in Saudi Arabia. Proov otherwise enters a reserved fictional number, and it never makes up a local one, which could be a real person's. Use a number of your own: a form may send it a message, and a page that shows it back can appear in a screenshot.",
                'للنماذج التي لا تقبل إلا رقماً محلياً، مثل 05… في السعودية. وإلا يُدخل Proov رقماً وهمياً محجوزاً، ولا يختلق رقماً محلياً قد يكون لشخص حقيقي. استخدم رقماً يخصك: فقد يرسل إليه النموذج رسالة، وقد تظهر في لقطة شاشة صفحةٌ تعرضه.',
              )}
            </div>
            <form
              className="row wrap"
              style={{ gap: 8, alignItems: 'flex-end' }}
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (testPhone.trim())
                  void act('test-phone', () => api.setTestPhone(projectId, testPhone.trim()), tr('Test phone number saved', 'تم حفظ رقم الاختبار')).then((ok) => {
                    if (ok) setTestPhone('');
                  });
              }}
            >
              <label className="field" style={{ flex: '1 1 260px' }}>
                {tr('Number', 'الرقم')}
                <input className="input" type="tel" autoComplete="off" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} dir="ltr" />
              </label>
              <button className="btn sm" disabled={busy !== null || !testPhone.trim()}>
                {busy === 'test-phone' ? <Loader2 size={13} className="spin" /> : null} {a.testPhone ? tr('Replace', 'استبدال') : tr('Save', 'حفظ')}
              </button>
              {a.testPhone ? (
                <button type="button" className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('test-phone-off', () => void act('test-phone-off', () => api.removeTestPhone(projectId), tr('Test phone number removed', 'تمت إزالة رقم الاختبار')))}>
                  <Trash2 size={13} /> {confirm === 'test-phone-off' ? tr('Remove?', 'إزالة؟') : tr('Remove', 'إزالة')}
                </button>
              ) : null}
            </form>
          </div>
        </div>
      )}
      {view}
    </Modal>
  );
}

function CopyLine({ label, value, onCopy }: { label: string; value: string; onCopy: (label: string, text: string) => Promise<void> }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <span className="faint" style={{ width: 84, flex: 'none', fontSize: 12.5 }}>
        {label}
      </span>
      <div className="code ellipsis" style={{ flex: 1, minWidth: 0 }} dir="ltr">
        {value}
      </div>
      <button type="button" className="btn ghost sm" title={tr(`Copy ${label.toLowerCase()}`, `نسخ ${label}`)} onClick={() => void onCopy(label, value)}>
        <Copy size={12} />
      </button>
    </div>
  );
}
