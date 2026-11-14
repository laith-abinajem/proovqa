import { ArrowRight, ArrowUp, Eye, Gauge, GitPullRequest, Globe, Loader2, Lock, MonitorSmartphone, SlidersHorizontal, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ENGINE_LABEL, PRESETS, type Engine, type PlanPreview, type PresetName, type Project, type Usage } from '../api.js';
import { hostOf, shortUrl, siteFor, plural } from '../format.js';
import { LoginsDialog } from './Logins.js';
import { PopItem, Popover } from './Popover.js';
import { VerifyDialog } from './VerifyDialog.js';
import { navigate } from '../router.js';
import { tr } from '../i18n.js';
import { pendingScanTarget, scanStarted } from '../website-handoff.js';
import { Modal, useAsync, useToast } from '../ui.js';

/** What each scan size covers, shown under its name in the size menu. */
const SIZE_TEXT: Record<PresetName, () => string> = {
  page: () => tr('One screen of a big app, also behind its test login.', 'شاشة واحدة من تطبيق كبير، وأيضًا بعد تسجيل الدخول بحساب الاختبار.'),
  quick: () => tr('Home and key pages; HTML checks on the rest. Good for a first look.', 'الصفحة الرئيسية والصفحات المهمة، وفحوصات HTML لبقية الصفحات. مناسب لنظرة أولى.'),
  standard: () => tr('Every kind of page, screenshots of all of them, 10 full browser tests.', 'كل أنواع الصفحات مع لقطات شاشة لها جميعًا، و10 اختبارات كاملة في المتصفح.'),
  deep: () => tr('Large stores and SaaS: 30 full browser tests and wider coverage.', 'للمتاجر الكبيرة ومنصات SaaS: 30 اختبارًا كاملًا في المتصفح وتغطية أوسع.'),
};

/** The scan box, like a chat box: paste an address, set the options from the pills under it, send. */
export function ScanBox({ autoFocus = false, initial = '' }: { autoFocus?: boolean; initial?: string }) {
  const toast = useToast();
  const [target, setTarget] = useState(() => initial || pendingScanTarget());
  // An address that came filled in (from Proov's website) is not looked at until the person types: a link makes no request.
  const [typed, setTyped] = useState(false);
  const [preset, setPreset] = useState<PresetName>('standard');
  const [env, setEnv] = useState<'production' | 'test'>('production');
  const [busy, setBusy] = useState<'scan' | 'preview' | null>(null);
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const [loggedIn, setLoggedIn] = useState(true);
  const [submitForms, setSubmitForms] = useState(false);
  const [writeTogether, setWriteTogether] = useState(false);
  const [rateLimits, setRateLimits] = useState(false);
  // The main journeys (money tour, the app behind a login): on by default, with the AI.
  const [journeys, setJourneys] = useState(true);
  // Many users at once: 0 = off; a live site allows up to 10, staging up to 25.
  const [users, setUsers] = useState(0);
  const [engines, setEngines] = useState<Engine[]>([...PRESETS.standard.engines]);
  const pickPreset = (p: PresetName) => {
    setPreset(p);
    setEngines([...PRESETS[p].engines]);
  };
  const advancedOn = [submitForms, writeTogether && env === 'test' && submitForms, rateLimits, users > 0].filter(Boolean).length;
  // Test a change: what it should now do, and the ticket it comes from (read from the site's tracker).
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeSummary, setChangeSummary] = useState('');
  const [changeTicket, setChangeTicket] = useState('');
  const change = changeOpen && (changeSummary.trim() || changeTicket.trim()) ? { ...(changeSummary.trim() ? { summary: changeSummary.trim() } : {}), ...(changeTicket.trim() ? { ticket: changeTicket.trim() } : {}) } : null;
  const toggleEngine = (e: Engine) => setEngines((list) => (list.includes(e) ? list.filter((x) => x !== e) : [...list, e]));
  const sites = useAsync<Project[]>(() => api.projects(), []);
  // The plan's pages per scan, shown beside a size that asks for more (the scan is brought down to it).
  const usage = useAsync<Usage>(() => api.usage(), []);
  const planPages = usage.data?.plan.pagesPerScan ?? null;
  const site = useMemo(() => siteFor(target, sites.data ?? []), [target, sites.data]);
  // The sites scanned last, offered under the empty box to fill it with one click.
  const recent = useMemo(
    () =>
      (sites.data ?? [])
        .filter((p) => p.origin?.startsWith('http') && p.lastScan)
        .sort((a, b) => b.lastScan!.createdAt.localeCompare(a.lastScan!.createdAt))
        .slice(0, 4),
    [sites.data],
  );
  const roles = site?.logins.map((l) => l.role) ?? [];
  // A site that opens with a login page and has no test login yet: offer to add one first.
  const [wall, setWall] = useState<{ target: string; loginUrl: string } | null>(null);
  const [loginsFor, setLoginsFor] = useState<{ projectId: string; origin: string; loginUrl: string } | null>(null);
  const [verifyFor, setVerifyFor] = useState<{ projectId: string; origin: string } | null>(null);
  useEffect(() => {
    const t = target.trim();
    if (!typed || roles.length || !/^https?:\/\/[^\s/]+/i.test(t)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      // A check that fails only means no hint here; the scan itself reports a login wall.
      api.loginCheck(t).then(
        (r) => !cancelled && setWall(r.loginWall && r.loginUrl ? { target: t, loginUrl: r.loginUrl } : null),
        () => !cancelled && setWall(null),
      );
    }, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [target, typed, roles.length]);
  const showWall = !!wall && wall.target === target.trim() && !roles.length;
  const addLogin = async (at: { target: string; loginUrl: string } | null = wall) => {
    if (!at) return;
    try {
      const s = await api.ensureSite(at.target);
      setLoginsFor({ projectId: s.id, origin: s.origin, loginUrl: at.loginUrl });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  // Asked before a scan of a site that opens with a sign-in page and has no test login: a visitor sees only that page.
  const [ask, setAsk] = useState<{ target: string; loginUrl: string } | null>(null);
  // Asked before a test-data scan when the last one chose the account's place by itself, and so created nothing.
  const [placeAsk, setPlaceAsk] = useState<{ projectId: string; role: string; chose: string } | null>(null);
  const [placeName, setPlaceName] = useState('');

  const body = () => {
    const p = PRESETS[preset];
    const { maxPages, maxFullPages, lightBrowser } = p;
    return {
      target: target.trim(),
      maxPages,
      ...('onlyPage' in p ? { onlyPage: true } : {}),
      maxFullPages,
      lightBrowser,
      engines,
      envType: env,
      ...(submitForms ? { submitForms: true } : {}),
      ...(writeTogether && env === 'test' && submitForms ? { writeTogether: true } : {}),
      ...(rateLimits ? { rateLimits: true } : {}),
      ...(!journeys ? { journeys: false } : {}),
      ...(users ? { concurrency: { sessions: env === 'test' ? users : Math.min(users, 10) } } : {}),
      ...(roles.length && !loggedIn ? { logins: false } : {}),
      ...(change ? { change } : {}),
    };
  };

  const start = async (asVisitor = false, placeAnswered = false) => {
    const t = target.trim();
    if (!t) return;
    const held = site?.heldPlace;
    if (!asVisitor && !placeAnswered && held && site.verified && env === 'test' && loggedIn) {
      setPlaceAsk({ projectId: site.id, ...held });
      setPlaceName(held.chose.length <= 60 ? held.chose : '');
      return;
    }
    setBusy('scan');
    if (!asVisitor && !roles.length) {
      // A check that fails only means no question here; the scan itself reports a login wall.
      const signIn = wall && wall.target === t ? wall : await api.loginCheck(t).then((r) => (r.loginWall && r.loginUrl ? { target: t, loginUrl: r.loginUrl } : null), () => null);
      if (signIn) {
        setAsk(signIn);
        setBusy(null);
        return;
      }
    }
    try {
      const { scanId, note } = await api.startScan(body());
      scanStarted();
      if (note) toast(note);
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(null);
    }
  };
  const savePlace = async () => {
    const at = placeAsk;
    const name = placeName.trim();
    if (!at || !name) return;
    setBusy('scan');
    try {
      const { logins } = await api.logins(at.projectId);
      const l = logins.find((x) => x.role === at.role);
      if (!l) throw new Error(tr(`The "${at.role}" test login is no longer saved.`, `لم يعد حساب الاختبار "${at.role}" محفوظًا.`));
      await api.saveLogin(at.projectId, { role: l.role, loginUrl: l.loginUrl, username: l.username, kind: l.kind, entryChoice: name });
      setPlaceAsk(null);
      sites.reload();
      await start(false, true);
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(null);
    }
  };
  const preview = async () => {
    if (!target.trim()) return;
    setBusy('preview');
    try {
      const { envType: _env, ...b } = body();
      setPlan(await api.preview(b));
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <div className="composer-main">
          <Globe size={18} className="composer-lead" aria-hidden="true" />
          <input
            className="composer-input"
            autoFocus={autoFocus}
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              setTyped(true);
            }}
            placeholder="https://yourstore.com"
            aria-label={tr('Website address', 'عنوان الموقع')}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
          />
        </div>
        {changeOpen ? (
          <div className="composer-change">
            <div className="row" style={{ gap: 8 }}>
              <GitPullRequest size={14} className="faint" />
              <span className="composer-label">{tr('Test a change', 'اختبر تغييرًا')}</span>
              <span className="sp" />
              <button type="button" className="icon-btn sm" onClick={() => setChangeOpen(false)} aria-label={tr('Close the change test', 'أغلق اختبار التغيير')}>
                <X size={14} />
              </button>
            </div>
            <textarea
              className="input"
              rows={3}
              dir="auto"
              maxLength={4000}
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              aria-label={tr('What changed — what should the site do now?', 'ما الذي تغيّر — ماذا يجب أن يفعل الموقع الآن؟')}
              placeholder={tr('What changed? e.g. Invoices can now be exported as PDF; the discount code applies 10% at checkout.', 'ما الذي تغيّر؟ مثال: يمكن الآن تصدير الفواتير بصيغة PDF؛ ورمز الخصم يطبّق 10% عند الدفع.')}
            />
            <input className="input" dir="ltr" maxLength={300} value={changeTicket} onChange={(e) => setChangeTicket(e.target.value)} aria-label={tr('Ticket (optional): a key or link', 'التذكرة (اختياري): رمز أو رابط')} placeholder={tr('Ticket (optional): WEB-123 · #45 · a link', 'التذكرة (اختياري): WEB-123 · #45 · رابط')} />
            <div className="faint" style={{ fontSize: 12 }}>
              {tr(
                'Proov reads the ticket from the site’s connected tracker, plans checks for the change and runs each in a real browser, the affected pages first. Clicking through a site needs its owner verified.',
                'يقرأ Proov التذكرة من أداة التتبّع المتصلة بالموقع، ويخطّط فحوصًا للتغيير ويشغّل كلًّا منها في متصفح حقيقي، والصفحات المتأثرة أولًا. يتطلب التنقّل في الموقع توثيق مالكه.',
              )}
            </div>
          </div>
        ) : null}
        <div className="composer-bar">
          <Popover
            icon={<Gauge size={14} />}
            label={
              planPages !== null && PRESETS[preset].maxPages > planPages ? (
                <>
                  {PRESETS[preset].label}
                  <span className="pill-warn">{tr(`up to ${planPages} pages`, `حتى ${planPages} صفحة`)}</span>
                </>
              ) : (
                PRESETS[preset].label
              )
            }
            title={tr('Scan size', 'حجم الفحص')}
            width={340}
          >
            {(close) =>
              (Object.keys(PRESETS) as PresetName[]).map((p) => (
                <PopItem
                  key={p}
                  title={PRESETS[p].label}
                  aside={PRESETS[p].note}
                  text={
                    planPages !== null && PRESETS[p].maxPages > planPages
                      ? tr(`${SIZE_TEXT[p]()} Your ${usage.data!.plan.name} plan stops at ${planPages} pages.`, `${SIZE_TEXT[p]()} خطة ${usage.data!.plan.nameAr} تتوقف عند ${planPages} صفحة.`)
                      : SIZE_TEXT[p]()
                  }
                  chosen={preset === p}
                  onPick={() => {
                    pickPreset(p);
                    close();
                  }}
                />
              ))
            }
          </Popover>
          <Popover icon={<Globe size={14} />} label={env === 'production' ? tr('Live site', 'الموقع المباشر') : tr('Staging / test', 'بيئة تجريبية')} on={env === 'test'} title={tr('Environment', 'البيئة')} width={320}>
            {(close) => (
              <>
                <PopItem title={tr('Live site', 'الموقع المباشر')} text={tr('Read-only: nothing is sent, ordered or changed.', 'قراءة فقط: لا يُرسل شيء ولا يُطلب ولا يُغيَّر.')} chosen={env === 'production'} onPick={() => {
                    setEnv('production');
                    close();
                  }} />
                <PopItem title={tr('Staging / test', 'بيئة تجريبية / اختبار')} text={tr('A copy you can write to: more tests can run.', 'نسخة يمكن الكتابة فيها: تعمل اختبارات أكثر.')} chosen={env === 'test'} onPick={() => {
                    setEnv('test');
                    close();
                  }} />
              </>
            )}
          </Popover>
          <Popover
            icon={<MonitorSmartphone size={14} />}
            label={engines.length ? `Chrome + ${engines.map((e) => ENGINE_LABEL[e]).join(' + ')}` : 'Chrome'}
            on={engines.length > 0}
            title={tr("Also check the key pages in Safari's engine (as an iPhone) and Firefox", 'افحص الصفحات الأساسية أيضًا بمحرك Safari (كجهاز iPhone) وفي Firefox')}
            width={300}
          >
            {() => (
              <>
                <div className="pop-head">{tr('Every scan runs in Chrome. Also check the key pages in:', 'كل فحص يعمل في Chrome. افحص الصفحات الأساسية أيضًا في:')}</div>
                {(Object.keys(ENGINE_LABEL) as Engine[]).map((e) => (
                  <PopItem key={e} title={ENGINE_LABEL[e]} text={e === 'webkit' ? tr("Safari's engine, as an iPhone", 'محرك Safari، كجهاز iPhone') : undefined} chosen={engines.includes(e)} onPick={() => toggleEngine(e)} />
                ))}
              </>
            )}
          </Popover>
          {roles.length ? (
            <Popover icon={<Lock size={14} />} label={loggedIn ? tr(`As ${roles.join(', ')}`, `بحساب ${roles.join('، ')}`) : tr('Visitor only', 'زائر فقط')} on={loggedIn} title={tr('Uses the test logins saved for this site (Sites → Logins)', 'يستخدم حسابات الاختبار المحفوظة لهذا الموقع (المواقع ← حسابات الاختبار)')} width={300}>
              {(close) => (
                <>
                  <PopItem title={tr('Also logged in', 'أيضًا بعد تسجيل الدخول')} text={tr(`Tests the pages only ${roles.join(', ')} can see.`, `يختبر الصفحات التي لا يراها إلا ${roles.join('، ')}.`)} chosen={loggedIn} onPick={() => {
                    setLoggedIn(true);
                    close();
                  }} />
                  <PopItem title={tr('Visitor only', 'زائر فقط')} text={tr('What anyone sees without logging in.', 'ما يراه أي شخص دون تسجيل الدخول.')} chosen={!loggedIn} onPick={() => {
                    setLoggedIn(false);
                    close();
                  }} />
                </>
              )}
            </Popover>
          ) : null}
          <button type="button" className={`pill${changeOpen ? ' on' : ''}`} aria-pressed={changeOpen} onClick={() => setChangeOpen(!changeOpen)}>
            <GitPullRequest size={14} />
            {tr('Test a change', 'اختبر تغييرًا')}
          </button>
          <Popover icon={<SlidersHorizontal size={14} />} label={tr('Advanced', 'متقدم')} count={advancedOn} on={advancedOn > 0} width={420}>
            {() => (
              <div className="pop-options">
                <Option
                  checked={journeys}
                  disabled={'onlyPage' in PRESETS[preset] || !!change}
                  onChange={setJourneys}
                  title={tr('Walk the main journeys (AI)', 'السير في الرحلات الرئيسية (بالذكاء الاصطناعي)')}
                  text={
                    'onlyPage' in PRESETS[preset] || change
                      ? tr('Not with “This page” or a change test: those stay on what you asked for.', 'لا يعمل مع «هذه الصفحة» أو اختبار تغيير: يبقيان على ما طلبته.')
                      : tr(
                          'Verified sites: from a product to the checkout, and the app behind each test login, step by step like a customer. Proov never pays, places an order or creates an account; past a cart it needs “Submit forms with test data” or a test site.',
                          'للمواقع المُوثَّقة: من المنتج حتى صفحة الدفع، والتطبيق خلف كل حساب اختبار، خطوة بخطوة كالعميل. لا يدفع Proov ولا يُرسل طلبًا ولا ينشئ حسابًا أبدًا؛ وبعد السلة يحتاج «إرسال النماذج ببيانات اختبار» أو موقع اختبار.',
                        )
                  }
                />
                <Option
                  checked={submitForms}
                  onChange={setSubmitForms}
                  title={tr('Submit forms with test data', 'إرسال النماذج ببيانات اختبار')}
                  text={tr(
                    'Correct entries (and up to two wrong ones the page lets out) reach the site as records marked “Proov test”. Off: forms are only filled and checked in the page. Login, payment and account forms are never sent.',
                    'تصل الإدخالات الصحيحة (وحتى إدخالين خاطئين إن سمحت الصفحة بمرورهما) إلى الموقع كسجلات موسومة بـ «Proov test». عند الإيقاف: تُعبّأ النماذج وتُفحص داخل الصفحة فقط. لا تُرسَل نماذج الدخول والدفع والحساب أبدًا.',
                  )}
                />
                <Option
                  checked={writeTogether}
                  disabled={env !== 'test' || !submitForms}
                  onChange={setWriteTogether}
                  title={tr('Several users saving at once', 'عدة مستخدمين يحفظون في وقت واحد')}
                  text={
                    env !== 'test' || !submitForms
                      ? tr('Needs “Staging / test” and “Submit forms with test data”.', 'يتطلب «بيئة تجريبية / اختبار» و«إرسال النماذج ببيانات اختبار».')
                      : tr('Each saved form is sent again in a row, by 5 sessions at the same moment, and by a double click: finds saves that fail or duplicate only together.', 'كل نموذج محفوظ يُرسَل مجددًا بالتتابع، ومن 5 جلسات في اللحظة نفسها، وبنقرتين سريعتين: يكشف الحفظ الذي يفشل أو يتكرر عند التزامن فقط.')
                  }
                />
                <Option
                  checked={rateLimits}
                  onChange={setRateLimits}
                  title={tr('Check rate limits', 'فحص حدود المحاولات')}
                  text={tr(
                    'Verified sites only — ticking it is your authorization. About 15 wrong logins with a made-up account and a few password-reset requests, each from a fresh browser.',
                    'للمواقع المُوثَّقة فقط — وتحديده هو تفويضك. نحو 15 محاولة دخول خاطئة بحساب مختلَق وبضعة طلبات لاستعادة كلمة المرور، كلٌّ من متصفح جديد.',
                  )}
                />
                <label className="opt">
                  <Users size={14} style={{ marginTop: 2, flex: 'none' }} />
                  <span style={{ flex: 1 }}>
                    <span className="opt-title">{tr('Many users at once', 'عدة مستخدمين في وقت واحد')}</span>
                    <span className="opt-text">
                      {tr(
                        'Verified sites only. Sessions log in together, then load the key pages and repeat the site’s own API reads in short capped bursts — reads only.',
                        'للمواقع المُوثَّقة فقط. تسجّل الجلسات الدخول معًا، ثم تُحمّل الصفحات الأساسية وتُكرّر قراءات API الخاصة بالموقع على دفعات قصيرة ومحدودة — قراءة فقط.',
                      )}
                    </span>
                  </span>
                  <select className="select" style={{ padding: '3px 8px', fontSize: 12.5 }} value={users} onChange={(e) => setUsers(Number(e.target.value))}>
                    <option value={0}>{tr('off', 'إيقاف')}</option>
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    {env === 'test' ? <option value={25}>25</option> : null}
                  </select>
                </label>
              </div>
            )}
          </Popover>
          <span className="sp" />
          <button type="button" className="icon-btn" onClick={() => void preview()} disabled={!target.trim() || busy !== null} title={tr('Preview plan: every page and the time it takes', 'معاينة الخطة: كل صفحة والوقت الذي تستغرقه')} aria-label={tr('Preview plan', 'معاينة الخطة')}>
            {busy === 'preview' ? <Loader2 size={16} className="spin" /> : <Eye size={16} />}
          </button>
          <button className="send-btn" disabled={!target.trim() || busy !== null} title={tr('Scan', 'فحص')} aria-label={tr('Scan', 'فحص')}>
            {busy === 'scan' ? <Loader2 size={16} className="spin" /> : <ArrowUp size={17} />}
          </button>
        </div>
        {showWall ? (
          <div className="callout info row wrap composer-note">
            <Lock size={15} style={{ flex: 'none' }} />
            <span style={{ flex: '1 1 320px' }}>
              {tr('This site opens with a login page (', 'يفتح هذا الموقع على صفحة دخول (')}
              <span className="mono" dir="ltr">
                {shortUrl(wall!.loginUrl)}
              </span>
              {tr(
                '). Without a test login Proov can only test what a visitor sees — mostly that login page.',
                '). بدون حساب اختبار لا يستطيع Proov إلا اختبار ما يراه الزائر — وهو غالبًا صفحة الدخول هذه.',
              )}
            </span>
            <button type="button" className="btn primary sm" onClick={() => void addLogin(wall)}>
              <Lock size={13} /> {tr('Add a test login', 'إضافة حساب اختبار')}
            </button>
          </div>
        ) : null}
      </form>
      {!target.trim() && recent.length ? (
        <div className="suggest" aria-label={tr('Your sites', 'مواقعك')}>
          {recent.map((p) => (
            <button
              key={p.id}
              type="button"
              className="pill"
              onClick={() => {
                setTarget(`${p.origin}/`);
                setTyped(true);
              }}
            >
              {hostOf(p.origin!)}
            </button>
          ))}
        </div>
      ) : null}
      {plan ? <PlanModal plan={plan} onClose={() => setPlan(null)} onStart={() => void start()} /> : null}
      {ask ? (
        <Modal title={tr('This site opens with a sign-in page', 'يفتح هذا الموقع على صفحة تسجيل دخول')} onClose={() => setAsk(null)}>
          <p style={{ marginTop: 0 }}>
            {tr('Without a test login, Proov can test only what a visitor sees — mostly the sign-in page (', 'بدون حساب اختبار، لا يختبر Proov إلا ما يراه الزائر — وهو غالبًا صفحة الدخول (')}
            <span className="mono" dir="ltr">
              {shortUrl(ask.loginUrl)}
            </span>
            {tr('). Add a test account to have the app itself tested: every section, its menus, and each organization it can work in.', '). أضف حساب اختبار ليُختبر التطبيق نفسه: كل قسم وقوائمه وكل مؤسسة يعمل فيها.')}
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAsk(null);
                void start(true);
              }}
            >
              {tr('Scan as a visitor only', 'افحص كزائر فقط')}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const at = ask;
                setAsk(null);
                void addLogin(at);
              }}
            >
              <Lock size={13} /> {tr('Add a test login', 'إضافة حساب اختبار')}
            </button>
          </div>
        </Modal>
      ) : null}
      {placeAsk ? (
        <Modal title={tr('Which organization should Proov test in?', 'في أي مؤسسة يختبر Proov؟')} onClose={() => setPlaceAsk(null)}>
          <p style={{ marginTop: 0 }}>
            {tr(
              `Last time, "${placeAsk.role}" could open more than one place and Proov picked "${placeAsk.chose}" by itself, so it created nothing there: no record was saved and no form was sent. Name the place where test records may be made, as the app shows it.`,
              `في المرة السابقة كان بإمكان الحساب "${placeAsk.role}" فتح أكثر من مكان، فاختار Proov "${placeAsk.chose}" بنفسه، لذلك لم ينشئ فيه شيئًا: لم يحفظ أي سجل ولم يرسل أي نموذج. اكتب اسم المكان الذي يمكن إنشاء سجلات الاختبار فيه كما يعرضه التطبيق.`,
            )}
          </p>
          <input
            className="input"
            autoFocus
            dir="auto"
            maxLength={120}
            value={placeName}
            onChange={(e) => setPlaceName(e.target.value)}
            aria-label={tr('The organization to test in', 'المؤسسة التي يُختبر فيها')}
            placeholder={tr('e.g. Acme Test Shop', 'مثال: متجر الاختبار')}
          />
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() => {
                setPlaceAsk(null);
                void start(false, true);
              }}
            >
              {tr('Scan without creating records', 'افحص دون إنشاء سجلات')}
            </button>
            <button type="button" className="btn primary" disabled={busy !== null || !placeName.trim()} onClick={() => void savePlace()}>
              {busy === 'scan' ? <Loader2 size={13} className="spin" /> : null} {tr('Save and scan', 'احفظ وافحص')}
            </button>
          </div>
        </Modal>
      ) : null}
      {loginsFor ? (
        <LoginsDialog
          projectId={loginsFor.projectId}
          origin={loginsFor.origin}
          loginUrl={loginsFor.loginUrl}
          onVerify={() => {
            setVerifyFor({ projectId: loginsFor.projectId, origin: loginsFor.origin });
            setLoginsFor(null);
          }}
          onClose={() => {
            setLoginsFor(null);
            sites.reload();
          }}
        />
      ) : null}
      {verifyFor ? <VerifyDialog projectId={verifyFor.projectId} host={verifyFor.origin} onClose={() => setVerifyFor(null)} /> : null}
    </>
  );
}

function PlanModal({ plan, onClose, onStart }: { plan: PlanPreview; onClose: () => void; onStart: () => void }) {
  if (!plan.ok) {
    return (
      <Modal title={tr("This site can't be scanned", 'لا يمكن فحص هذا الموقع')} onClose={onClose}>
        <div className="callout">{plan.reason}</div>
      </Modal>
    );
  }
  const n = (k: string) => plan.pages.filter((p) => p.pass === k).length;
  const minutes = Math.max(1, Math.ceil(plan.estimateSeconds / 60));
  return (
    <Modal title={tr(`Test plan · ${plan.startUrl ?? ''}`, `خطة الاختبار · ${plan.startUrl ?? ''}`)} onClose={onClose} wide>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="grid-cells cols-4">
          <Cell
            label={tr('Pages planned', 'الصفحات المخطط لها')}
            value={plan.pages.length}
            hint={tr(`${plan.discoveredTotal} discovered${plan.capped ? ' (capped)' : ''}`, `المكتشفة: ${plan.discoveredTotal}${plan.capped ? ' (بلغت الحد الأقصى)' : ''}`)}
          />
          <Cell label={tr('Full browser tests', 'اختبارات المتصفح الكاملة')} value={n('full')} hint={tr(`${n('light')} light checks`, `فحوص خفيفة: ${n('light')}`)} />
          <Cell label={tr('Page kinds', 'أنواع الصفحات')} value={plan.templates} hint={plan.profile ? [plan.profile.platform, ...(plan.profile.profiles ?? [])].filter(Boolean).join(' · ') : ''} />
          <Cell
            label={tr('Estimated time', 'الوقت المتوقع')}
            value={`~${minutes}`}
            hint={plan.logins ? tr('minutes, incl. logged-in pages', 'دقائق، مع صفحات ما بعد تسجيل الدخول') : tr('minutes', 'دقائق')}
          />
        </div>
      </div>
      {plan.apiOnly ? (
        <div className="callout info" style={{ marginBottom: 16 }}>
          {tr(
            'This address has no pages and its API answers, so Proov tests its API. If it should show a website, the website is down.',
            'لا صفحات في هذا العنوان وواجهته البرمجية تجيب، لذا يختبر Proov الواجهة البرمجية. إن كان ينبغي أن يعرض موقعاً، فالموقع متوقف.',
          )}
        </div>
      ) : null}
      {plan.logins ? (
        <div className="callout info row" style={{ gap: 8, marginBottom: 16 }}>
          <Lock size={14} style={{ flex: 'none' }} />
          <span>
            {tr('Also logs in as ', 'يسجّل الدخول أيضًا بحساب ')}
            <b>{plan.logins.roles.join(tr(', ', '، '))}</b>
            {tr(
              ` and tests the pages only ${plan.logins.roles.length > 1 ? 'those accounts' : 'that account'} can see (about ${Math.max(1, Math.round(plan.logins.extraSeconds / 60))} min more). They are not listed here: they are found after logging in.`,
              ` ويختبر الصفحات التي لا يراها إلا ${plan.logins.roles.length > 1 ? 'هذه الحسابات' : 'هذا الحساب'} (نحو ${Math.max(1, Math.round(plan.logins.extraSeconds / 60))} دقيقة إضافية). لا تظهر هنا لأنها تُكتشف بعد تسجيل الدخول.`,
            )}
          </span>
        </div>
      ) : null}
      <div className="panel" style={{ maxHeight: '46vh', overflow: 'auto' }}>
        <table className="table">
          <thead>
            <tr>
              <th>{tr('Page', 'الصفحة')}</th>
              <th>{tr('Kind', 'النوع')}</th>
              <th>{tr('Test', 'الاختبار')}</th>
            </tr>
          </thead>
          <tbody>
            {plan.pages.map((p) => (
              <tr key={p.url}>
                <td style={{ maxWidth: 420 }}>
                  <div className="ellipsis">{p.title || p.url}</div>
                  <div className="faint ellipsis" style={{ fontSize: 12 }} dir="ltr">
                    {p.url}
                  </div>
                </td>
                <td className="mono faint" style={{ fontSize: 12 }} dir="ltr">
                  {p.pattern}
                </td>
                <td className="nowrap">
                  {p.pass === 'full' ? (
                    <span className="badge" style={{ color: 'var(--highlight)' }}>
                      {tr(`Full browser${p.critical ? ' · key page' : ''}`, `متصفح كامل${p.critical ? ' · صفحة أساسية' : ''}`)}
                    </span>
                  ) : p.pass === 'light' ? (
                    <span className="badge">{tr('Light', 'خفيف')}</span>
                  ) : (
                    <span className="badge v-not-ready">HTTP {p.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        {plan.skippedByRobots ? (
          <span className="faint">{tr(`${plural(plan.skippedByRobots, 'page')} skipped by robots.txt`, `صفحات تخطّاها الفحص بسبب robots.txt: ${plan.skippedByRobots}`)}</span>
        ) : null}
        <span className="sp" />
        <button className="btn" onClick={onClose}>
          {tr('Close', 'إغلاق')}
        </button>
        <button className="btn primary" onClick={onStart}>
          {tr('Start this scan', 'بدء هذا الفحص')} <ArrowRight size={14} className="flip-rtl" />
        </button>
      </div>
    </Modal>
  );
}

function Cell({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="v">{value}</div>
      {hint ? <div className="hint ellipsis">{hint}</div> : null}
    </div>
  );
}

/** One opt-in test: a checkbox, its name and what it does, in words a person reads before ticking. */
function Option({ checked, onChange, title, text, disabled = false }: { checked: boolean; onChange: (v: boolean) => void; title: string; text: string; disabled?: boolean }) {
  return (
    <label className={`opt${disabled ? ' off' : ''}`}>
      <input type="checkbox" checked={checked && !disabled} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="opt-title">{title}</span>
        <span className="opt-text">{text}</span>
      </span>
    </label>
  );
}
