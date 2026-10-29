import { AlertTriangle, CheckCircle2, CircleHelp, Loader2, Lock, Send, SquarePen, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api, type CreatedRecord, type FormReport, type FormsCoverage } from '../api.js';
import { plural, shortUrl } from '../format.js';
import { Empty, Stat, useToast } from '../ui.js';

const KIND: Record<FormReport['kind'], string> = { search: 'search', login: 'login', account: 'account', payment: 'payment', newsletter: 'newsletter', data: 'form' };

const CLEANUP: Record<NonNullable<CreatedRecord['cleanup']>['result'], { label: string; tone: string }> = {
  deleted: { label: 'deleted', tone: 'v-ready' },
  gone: { label: 'already gone', tone: 'v-ready' },
  kept: { label: 'remove by hand', tone: 'v-ready-with-risks' },
  failed: { label: 'could not delete', tone: 'v-not-ready' },
};

const RESULT = {
  ok: { icon: <CheckCircle2 size={14} color="var(--verdict-ready)" />, label: 'as expected' },
  bug: { icon: <XCircle size={14} color="var(--verdict-not-ready)" />, label: 'bug' },
  review: { icon: <CircleHelp size={14} color="var(--verdict-risks)" />, label: 'needs review' },
} as const;

/** Counts for the Summary and the tab header. */
export function formCounts(f: FormsCoverage | undefined) {
  const cases = (f?.reports ?? []).flatMap((r) => r.cases);
  return { bugs: cases.filter((c) => c.result === 'bug').length, review: cases.filter((c) => c.result === 'review').length, cases: cases.length };
}

/** Every form Proov found, and what each test case did. */
export function FormsTab({ forms: initial, scanId }: { forms: FormsCoverage | undefined; scanId: string }) {
  const [forms, setForms] = useState(initial);
  const [cleaning, setCleaning] = useState(false);
  const toast = useToast();
  const reports = forms?.reports ?? [];
  const records = reports.flatMap((r) => r.records ?? []);
  const left = records.filter((x) => x.cleanup?.result !== 'deleted' && x.cleanup?.result !== 'gone').length;
  const clean = async () => {
    setCleaning(true);
    try {
      const r = await api.cleanupScan(scanId);
      setForms((f) => (f ? { ...f, reports: r.reports, cleanup: r.summary } : f));
      toast(`${r.summary.deleted} deleted · ${r.summary.kept + r.summary.failed} to remove by hand`);
    } catch (e) {
      toast(`Could not delete: ${(e as Error).message}`);
    } finally {
      setCleaning(false);
    }
  };
  const [open, setOpen] = useState<number | null>(reports.findIndex((r) => r.cases.some((c) => c.result === 'bug')) >= 0 ? reports.findIndex((r) => r.cases.some((c) => c.result === 'bug')) : 0);
  if (!forms || !reports.length) {
    return (
      <div className="panel">
        <Empty icon={<SquarePen size={18} />} title="No forms on the tested pages">
          Forms are tested on every page Proov tests in a browser, including the pages behind a test login.
        </Empty>
      </div>
    );
  }
  const n = formCounts(forms);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Stat label="Forms" value={forms.found} hint={`${forms.tested} tested`} />
          <Stat label="Test cases" value={n.cases} hint="empty, required, wrong values, Arabic, correct entry" />
          <Stat label="Problems" value={n.bugs} hint={`${n.review} need review`} tone={n.bugs ? 'bad' : undefined} />
          <Stat label="Sent to the site" value={forms.submitted ? forms.created : 'off'} hint={forms.submitted ? 'test records created' : 'nothing reached the site'} />
        </div>
        {!forms.submitted ? (
          <div className="callout info" style={{ margin: 12 }}>
            Sending was off: Proov filled every form and checked what the page does, and stopped every request before it reached the site. Run again with <b>Submit forms with test data</b> to
            test what the server accepts — it creates test records marked “Proov test”.
          </div>
        ) : forms.created ? (
          <div className="callout row wrap" style={{ margin: 12, gap: 10 }}>
            <span style={{ flex: '1 1 340px' }}>
              {plural(forms.created, 'test record')} created on the site (names “Proov Test”, messages marked “[QA TEST — please ignore]”).{' '}
              {forms.cleanup
                ? `Cleanup: ${forms.cleanup.deleted + forms.cleanup.gone} removed, ${forms.cleanup.kept + forms.cleanup.failed} to remove by hand — each form below says which and how to find it.`
                : 'Proov deletes the ones whose address the site gave, after reading each back and seeing its own test data; the rest are listed for you.'}
            </span>
            {records.length && left ? (
              <button type="button" className="btn sm" onClick={() => void clean()} disabled={cleaning}>
                {cleaning ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} Delete test records
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {reports.map((r, i) => {
        const bugs = r.cases.filter((c) => c.result === 'bug').length;
        const review = r.cases.filter((c) => c.result === 'review').length;
        const isOpen = open === i;
        return (
          <div key={i} className="panel">
            <button className="panel-head" style={{ width: '100%', background: 'none', border: 0, textAlign: 'start', cursor: 'pointer', color: 'inherit' }} onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
              <SquarePen size={14} />
              <span className="title ellipsis">
                “{r.submitLabel || KIND[r.kind]}” on {shortUrl(r.pageUrl)}
              </span>
              <span className="badge">{KIND[r.kind]}</span>
              {r.role ? (
                <span className="badge">
                  <Lock size={10} /> {r.role}
                </span>
              ) : null}
              {r.openedWith ? <span className="badge">opens with “{r.openedWith}”</span> : null}
              <span className="sp" />
              {!r.tested ? <span className="badge">not tested</span> : bugs ? <span className="badge v-not-ready">{plural(bugs, 'problem')}</span> : review ? <span className="badge v-ready-with-risks">{review} to review</span> : <span className="badge v-ready">all as expected</span>}
              {r.created ? (
                <span className="badge" title="Test records this form created on the site">
                  <Send size={10} /> {r.created} sent
                </span>
              ) : null}
            </button>
            {isOpen ? (
              <div className="panel-pad stack" style={{ gap: 12, borderTop: '1px solid var(--border)' }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  {r.fields.map((f, k) => (
                    <span key={k} className="badge" title={f.type}>
                      {f.label || f.type}
                      {f.required ? <b style={{ color: 'var(--verdict-not-ready)' }}> *</b> : null}
                      <span className="faint"> · {f.type}</span>
                    </span>
                  ))}
                </div>
                {r.note ? (
                  <div className="faint row" style={{ gap: 6, fontSize: 13 }}>
                    <AlertTriangle size={13} /> {r.note}
                  </div>
                ) : null}
                {r.cases.length ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th>Case</th>
                          <th>Entered</th>
                          <th>Should be</th>
                          <th>Result</th>
                          <th>What happened</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.cases.map((c, k) => (
                          <tr key={k}>
                            <td style={{ fontWeight: 500, minWidth: 150, maxWidth: 230 }}>{c.name}</td>
                            <td className="faint" style={{ maxWidth: 200 }}>
                              <div className="ellipsis" title={c.entered} dir="auto">
                                {c.entered}
                              </div>
                            </td>
                            <td className="nowrap faint">{c.expected}</td>
                            <td className="nowrap">
                              <span className="row" style={{ gap: 5 }}>
                                {RESULT[c.result].icon} {RESULT[c.result].label}
                              </span>
                            </td>
                            <td style={{ minWidth: 280 }}>
                              {c.detail}
                              {c.sent ? (
                                <span className="badge" style={{ marginInlineStart: 6 }}>
                                  sent{c.status ? ` · HTTP ${c.status}` : ''}
                                </span>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {r.records?.length ? (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 6 }}>
                      Test records this form created
                    </div>
                    <div className="stack" style={{ gap: 4, fontSize: 13 }}>
                      {r.records.map((x, k) => (
                        <div key={k} className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                          <span className={`badge ${x.cleanup ? CLEANUP[x.cleanup.result].tone : ''}`}>{x.cleanup ? CLEANUP[x.cleanup.result].label : 'on the site'}</span>
                          <span>
                            <b>{x.case}</b> <span className="faint">· {x.resource ? shortUrl(x.resource) : 'no address given'}</span>
                            {x.cleanup ? <div className="faint">{x.cleanup.detail}</div> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {r.shotKey ? (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 6 }}>
                      After the correct entry
                    </div>
                    <div className="shot-frame" style={{ maxHeight: 360, overflow: 'auto' }}>
                      <img src={`/artifacts/${r.shotKey}`} alt="The page after sending the correct entry" loading="lazy" />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
