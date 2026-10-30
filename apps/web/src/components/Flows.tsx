import { CheckCircle2, CircleHelp, Loader2, Play, Plus, Trash2, Undo2, Workflow, XCircle } from 'lucide-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { api, type FlowRun, type FlowStep, type Project, type RecorderAction, type RecorderState, type SavedFlow } from '../api.js';
import { ago, hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Modal, Skeleton, useAsync, useToast } from '../ui.js';

const OUTCOME = {
  passed: { icon: <CheckCircle2 size={14} color="var(--verdict-ready)" />, label: () => tr('passed', 'نجح'), tone: 'v-ready' },
  failed: { icon: <XCircle size={14} color="var(--verdict-not-ready)" />, label: () => tr('failed', 'فشل'), tone: 'v-not-ready' },
  stopped: { icon: <CircleHelp size={14} color="var(--verdict-risks)" />, label: () => tr('stopped', 'توقّف'), tone: 'v-ready-with-risks' },
} as const;

const ROLE_AR: Record<string, string> = { link: 'الرابط', button: 'الزر', textbox: 'الحقل', checkbox: 'خانة الاختيار', combobox: 'القائمة', radio: 'الخيار', tab: 'التبويب', menuitem: 'عنصر القائمة', option: 'الخيار' };

/** A step in the dashboard's language (the English matches packages/replay describeStep). */
export function stepText(s: FlowStep): string {
  // In Arabic, quoted values keep their own direction ("10 JOD" must not read "JOD 10").
  const iso = (x: string) => tr(x, `\u2068${x}\u2069`);
  const t = s['target'] as { role?: string; name?: string; label?: string; placeholder?: string; text?: string; css: string } | undefined;
  const what = !t
    ? ''
    : t.name
      ? tr(`${t.role ?? 'element'} "${t.name}"`, `${ROLE_AR[t.role ?? ''] ?? 'العنصر'} "${iso(t.name)}"`)
      : t.label
        ? tr(`field "${t.label}"`, `الحقل "${iso(t.label)}"`)
        : t.placeholder
          ? tr(`field "${t.placeholder}"`, `الحقل "${iso(t.placeholder)}"`)
          : t.text
            ? `"${iso(t.text)}"`
            : iso(t.css);
  const v = (k: string) => iso(String(s[k] ?? ''));
  switch (s.kind) {
    case 'goto':
      return tr(`Open ${v('url')}`, `افتح ${v('url')}`);
    case 'click':
      return tr(`Click ${what}`, `انقر ${what}`);
    case 'fill':
      return tr(`Type "${v('value')}" into ${what}`, `اكتب "${v('value')}" في ${what}`);
    case 'select':
      return tr(`Choose "${v('value')}" in ${what}`, `اختر "${v('value')}" في ${what}`);
    case 'press':
      return tr(`Press ${v('key')}`, `اضغط ${v('key')}`);
    case 'expect-text':
      return tr(`Check "${v('text')}" is shown`, `تحقّق من ظهور "${v('text')}"`);
    case 'expect-url':
      return tr(`Check the address contains "${v('contains')}"`, `تحقّق من أن العنوان يحتوي "${v('contains')}"`);
  }
}

/** A site's recorded flows: replayed in every scan; recorded here by clicking through the site. */
export function FlowsDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const flows = useAsync<SavedFlow[]>(() => api.flows(project.id), [project.id]);
  const [recording, setRecording] = useState<(RecorderState & { id: string }) | null>(null);
  const [startAs, setStartAs] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [runs, setRuns] = useState<Record<string, FlowRun>>({});
  const toast = useToast();
  const host = hostOf(project.origin ?? project.name);

  const start = async () => {
    setBusy('start');
    try {
      setRecording(await api.startRecorder(project.id, startAs || undefined));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const run = async (f: SavedFlow) => {
    setBusy(f.id);
    try {
      const r = await api.runFlow(f.id);
      setRuns((x) => ({ ...x, [f.id]: r }));
      flows.reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (f: SavedFlow) => {
    if (!window.confirm(tr(`Delete the flow "${f.name}"?`, `حذف المسار "${f.name}"؟`))) return;
    await api.deleteFlow(f.id).catch((e: unknown) => toast((e as Error).message));
    flows.reload();
  };

  if (recording) {
    return (
      <Modal title={tr(`Record a flow · ${host}`, `تسجيل مسار · ${host}`)} onClose={() => void api.stopRecorder(recording.id).finally(() => setRecording(null))} wide>
        <RecorderView
          initial={recording}
          onDone={(saved) => {
            setRecording(null);
            if (saved) {
              toast(tr(`Flow "${saved.name}" saved — every scan replays it`, `حُفظ المسار "${saved.name}" — يُعاد تشغيله في كل فحص`));
              flows.reload();
            }
          }}
        />
      </Modal>
    );
  }

  return (
    <Modal title={tr(`Flows · ${host}`, `المسارات · ${host}`)} onClose={onClose} wide>
      <div className="stack" style={{ gap: 14 }}>
        <div className="faint" style={{ fontSize: 13 }}>
          {tr(
            'A flow is a journey you click through once — sign up, add to cart, book — and every scan replays it in a fresh browser. A step that no longer works is a bug. Replays write nothing unless the scan may send test data; delete, cancel and log-out steps are never replayed; passwords are never recorded (start the flow logged in instead).',
            'المسار رحلة تمرّ بها مرة واحدة بالنقر — تسجيل، إضافة إلى السلة، حجز — ويعيد كل فحص تشغيلها في متصفح جديد. الخطوة التي لم تعد تعمل خطأ. لا تكتب الإعادة أي شيء ما لم يُسمح للفحص بإرسال بيانات اختبار؛ لا تُعاد خطوات الحذف والإلغاء وتسجيل الخروج أبداً؛ ولا تُسجَّل كلمات المرور أبداً (ابدأ المسار مسجّلاً الدخول بدلاً من ذلك).',
          )}
        </div>
        <div className="panel panel-pad row wrap" style={{ gap: 10 }}>
          <Workflow size={16} />
          <span style={{ fontWeight: 600 }}>{tr('Record a flow', 'سجّل مساراً')}</span>
          <label className="row" style={{ gap: 6 }}>
            {tr('Start as', 'ابدأ بصفة')}
            <select className="select" value={startAs} onChange={(e) => setStartAs(e.target.value)}>
              <option value="">{tr('a visitor', 'زائر')}</option>
              {project.logins.map((l) => (
                <option key={l.role} value={l.role}>
                  {tr(`logged in as "${l.role}"`, `مسجّل الدخول باسم "${l.role}"`)}
                </option>
              ))}
            </select>
          </label>
          <span className="sp" />
          {/* The server decides who may record (verified owners); its answer shows as a message. */}
          <button type="button" className="btn primary sm" onClick={() => void start()} disabled={!!busy}>
            {busy === 'start' ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} {tr('Start recording', 'ابدأ التسجيل')}
          </button>
        </div>

        {flows.loading && !flows.data ? (
          <Skeleton h={80} />
        ) : !flows.data?.length ? (
          <div className="panel">
            <Empty icon={<Workflow size={18} />} title={tr('No flows yet', 'لا مسارات بعد')}>
              {tr('Record the journeys your customers must be able to finish.', 'سجّل الرحلات التي يجب أن يتمكن عملاؤك من إكمالها.')}
            </Empty>
          </div>
        ) : (
          flows.data.map((f) => {
            const last = runs[f.id] ?? f.lastResult;
            return (
              <div key={f.id} className="panel">
                <div className="panel-head">
                  <Workflow size={14} />
                  <span className="title ellipsis">{f.name}</span>
                  {f.role ? <span className="badge">{tr(`as "${f.role}"`, `باسم "${f.role}"`)}</span> : null}
                  <span className="badge">{tr(`${f.steps.length} steps`, `الخطوات: ${f.steps.length}`)}</span>
                  {last ? (
                    <span className={`badge ${OUTCOME[last.outcome].tone}`} title={last.message}>
                      {OUTCOME[last.outcome].label()} · {ago(last.ranAt)}
                    </span>
                  ) : (
                    <span className="badge">{tr('not run yet', 'لم يُشغَّل بعد')}</span>
                  )}
                  <span className="sp" />
                  <button type="button" className="btn sm" onClick={() => void run(f)} disabled={!!busy}>
                    {busy === f.id ? <Loader2 size={13} className="spin" /> : <Play size={13} />} {tr('Run now', 'شغّله الآن')}
                  </button>
                  <button type="button" className="btn ghost sm danger" onClick={() => void remove(f)} aria-label={tr('Delete flow', 'حذف المسار')}>
                    <Trash2 size={13} />
                  </button>
                </div>
                {last ? (
                  <div className="panel-pad stack" style={{ gap: 6, fontSize: 13 }}>
                    {last.steps.map((s, i) => (
                      <div key={i} className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
                        {s.ok ? <CheckCircle2 size={13} color="var(--verdict-ready)" /> : <XCircle size={13} color={last.outcome === 'stopped' ? 'var(--verdict-risks)' : 'var(--verdict-not-ready)'} />}
                        <span dir="auto">
                          {i + 1}. {f.steps[i] ? stepText(f.steps[i]!) : s.step}
                          {s.note ? <span className="faint"> — {s.note}</span> : null}
                        </span>
                      </div>
                    ))}
                    {last.message && last.outcome !== 'passed' ? (
                      <div className="faint" dir="auto">
                        {last.message}
                      </div>
                    ) : null}
                    {runs[f.id]?.shot ? (
                      <div className="shot-frame" style={{ maxHeight: 280, overflow: 'auto' }}>
                        <img src={runs[f.id]!.shot} alt={tr('The page when the replay ended', 'الصفحة عند انتهاء الإعادة')} />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}

/** The live recording: the page as a picture to click on, and the steps so far. */
function RecorderView({ initial, onDone }: { initial: RecorderState & { id: string }; onDone: (saved: SavedFlow | null) => void }) {
  const sid = initial.id;
  const [s, setS] = useState<RecorderState>(initial);
  const [shotAt, setShotAt] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [check, setCheck] = useState('');
  const [name, setName] = useState('');
  const toast = useToast();

  const act = async (a: RecorderAction) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await api.recorderAction(sid, a);
      setS(next);
      setShotAt(Date.now());
      if (next.message) toast(next.message);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // The page can change on its own (a timer, a slow load): refresh the picture now and then.
  useEffect(() => {
    const t = setInterval(() => setShotAt(Date.now()), 4000);
    return () => clearInterval(t);
  }, []);
  const click = (e: MouseEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const r = img.getBoundingClientRect();
    void act({ kind: 'click', x: Math.round(((e.clientX - r.left) / r.width) * s.width), y: Math.round(((e.clientY - r.top) / r.height) * s.height) });
  };
  const save = async () => {
    try {
      onDone(await api.saveRecorder(sid, name.trim()));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div className="row" style={{ gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 560px', minWidth: 0 }}>
        <div className="row" style={{ gap: 6, marginBottom: 8 }}>
          <input className="input mono" style={{ flex: 1, fontSize: 12.5 }} dir="ltr" defaultValue={s.url} key={s.url} onKeyDown={(e) => e.key === 'Enter' && void act({ kind: 'goto', url: (e.target as HTMLInputElement).value })} aria-label={tr('Address', 'العنوان')} />
          {busy ? <Loader2 size={16} className="spin" /> : null}
        </div>
        <div className="shot-frame" style={{ cursor: busy ? 'progress' : 'crosshair' }}>
          <img src={`/api/recorder/${sid}/screen.jpg?t=${shotAt}`} alt={tr('The page — click to act on it', 'الصفحة — انقر للتفاعل معها')} onClick={click} style={{ display: 'block', width: '100%' }} />
        </div>
        {s.options?.length ? (
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            <span className="faint">{tr('Choose:', 'اختر:')}</span>
            {s.options.map((o) => (
              <button key={o.value} type="button" className="btn sm" onClick={() => void act({ kind: 'choose', value: o.value })}>
                {o.label || o.value}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="stack" style={{ flex: '0 1 320px', gap: 10, minWidth: 260 }}>
        <div className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">{tr('Type into the field you clicked', 'اكتب في الحقل الذي نقرت عليه')}</div>
          <div className="row" style={{ gap: 6 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && text) {
                  void act({ kind: 'type', text });
                  setText('');
                }
              }}
            />
            <button type="button" className="btn sm" disabled={!text || busy} onClick={() => (void act({ kind: 'type', text }), setText(''))}>
              {tr('Type', 'اكتب')}
            </button>
          </div>
          <div className="row" style={{ gap: 6 }}>
            {(['Enter', 'Tab', 'Escape'] as const).map((k) => (
              <button key={k} type="button" className="btn ghost sm" disabled={busy} onClick={() => void act({ kind: 'press', key: k })}>
                {k}
              </button>
            ))}
          </div>
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">{tr('Check that this text is shown', 'تحقّق من ظهور هذا النص')}</div>
          <div className="row" style={{ gap: 6 }}>
            <input className="input" style={{ flex: 1 }} value={check} onChange={(e) => setCheck(e.target.value)} placeholder={tr('e.g. Added to cart', 'مثال: أُضيف إلى السلة')} />
            <button type="button" className="btn sm" disabled={!check.trim() || busy} onClick={() => (void act({ kind: 'expect', text: check }), setCheck(''))}>
              {tr('Add check', 'أضف تحقّقاً')}
            </button>
          </div>
        </div>
        <div className="stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 6 }}>
            <div className="eyebrow">{tr(`Steps · ${s.steps.length}`, `الخطوات · ${s.steps.length}`)}</div>
            <span className="sp" />
            <button type="button" className="btn ghost sm" disabled={!s.summary.length || busy} onClick={() => void act({ kind: 'undo' })}>
              <Undo2 size={13} /> {tr('Undo last', 'تراجع عن الأخيرة')}
            </button>
          </div>
          <ol style={{ margin: 0, paddingInlineStart: 20, fontSize: 13, maxHeight: 220, overflow: 'auto' }}>
            {s.steps.map((step, i) => (
              <li key={i} dir="auto">
                {stepText(step)}
              </li>
            ))}
          </ol>
          {!s.summary.length ? <div className="faint" style={{ fontSize: 13 }}>{tr('Click on the page to start.', 'انقر على الصفحة للبدء.')}</div> : null}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Name, e.g. Buy a mug', 'الاسم، مثال: شراء كوب')} />
          <button type="button" className="btn primary sm" disabled={!name.trim() || !s.summary.length || busy} onClick={() => void save()}>
            {tr('Save flow', 'احفظ المسار')}
          </button>
        </div>
      </div>
    </div>
  );
}
