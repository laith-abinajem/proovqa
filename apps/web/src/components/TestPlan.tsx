import { ClipboardList } from 'lucide-react';
import type { Journeys } from '../api.js';
import { tr } from '../i18n.js';
import { Bar } from '../ui.js';
import type { PlacesCoverage } from './Places.js';

interface Row {
  label: string;
  done: number;
  of: number;
  note?: string;
}

/** What the scan set out to cover and how much of it it did: pages, journeys, forms and places, from its coverage. */
export function planRows(cov: Record<string, unknown>, journeys: Journeys | null): Row[] {
  const rows: Row[] = [];
  const found = Number(cov['pagesDiscovered'] ?? 0);
  if (found) rows.push({ label: tr('Pages tested', 'الصفحات المختبرة'), done: Math.min(found, Number(cov['pagesTested'] ?? 0)), of: found });
  const walked = journeys?.results ?? [];
  if (walked.length) {
    const passed = walked.filter((j) => j.outcome === 'passed').length;
    const failed = walked.filter((j) => j.outcome === 'failed').length;
    rows.push({
      label: tr('Journeys walked to an answer', 'رحلات وصلت إلى نتيجة'),
      done: passed + failed,
      of: walked.length,
      note: tr(`${passed} work · ${failed} broken · ${walked.length - passed - failed} not proven`, `${passed} تعمل · ${failed} معطلة · ${walked.length - passed - failed} لم تثبت`),
    });
  }
  const forms = ((cov['forms'] as { reports?: { tested: boolean }[] } | undefined)?.reports ?? []);
  if (forms.length) rows.push({ label: tr('Forms tested', 'النماذج المختبرة'), done: forms.filter((f) => f.tested).length, of: forms.length });
  const places = (cov['places'] as PlacesCoverage[] | undefined) ?? [];
  const offered = places.reduce((n, t) => n + t.places.length, 0);
  if (offered) rows.push({ label: tr('Places entered', 'الأماكن التي دُخلت'), done: places.reduce((n, t) => n + t.places.filter((p) => p.entered).length, 0), of: offered });
  return rows;
}

/** The share covered: each part counts the same, as each is a different kind of risk. */
export function coveredShare(rows: Row[]): number | null {
  const parts = rows.filter((r) => r.of > 0);
  return parts.length ? Math.round((parts.reduce((s, r) => s + r.done / r.of, 0) / parts.length) * 100) : null;
}

export function TestPlan({ cov, journeys }: { cov: Record<string, unknown>; journeys: Journeys | null }) {
  const rows = planRows(cov, journeys);
  const share = coveredShare(rows);
  if (share === null) return null;
  const purpose = (cov['appBrief'] as { purpose?: string } | undefined)?.purpose;
  const opened = ((cov['appMap'] as unknown[] | undefined) ?? []).length;
  return (
    <div className="panel">
      <div className="panel-head">
        <ClipboardList size={15} />
        <b>{tr('Test plan', 'خطة الاختبار')}</b>
        {purpose ? <span className="sub">{purpose}</span> : null}
      </div>
      <div className="plan-body">
        <div className="plan-share">
          <span className="plan-number">{share}%</span>
          <span className="faint">{tr('of the plan covered', 'من الخطة مُغطّى')}</span>
        </div>
        <div className="plan-rows">
          {rows.map((r) => (
            <div className="plan-row" key={r.label}>
              <span>{r.label}</span>
              <Bar value={(r.done / r.of) * 100} />
              <span className="num">
                {r.done} / {r.of}
              </span>
              {r.note ? <span className="faint plan-note">{r.note}</span> : null}
            </div>
          ))}
          {opened ? (
            <div className="faint plan-note">
              {tr(`${opened} menus, dialogs and panels opened inside the app and checked (Inside the app, below).`, `فُتحت ${opened} من القوائم والنوافذ واللوحات داخل التطبيق وفُحصت (داخل التطبيق، أدناه).`)}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
