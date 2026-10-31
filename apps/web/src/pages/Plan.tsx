import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Me, type Plan, type Usage } from '../api.js';
import { plural } from '../format.js';
import { tr } from '../i18n.js';
import { Bar, Skeleton, useAsync } from '../ui.js';

/** The share of a limit at which the dashboard starts warning (the AI email goes at the same point). */
const WARN_AT = 0.8;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const money = (usd: number) => `$${usd % 1 ? usd.toFixed(2) : usd}`;
const planName = (p: Plan) => tr(p.name, p.nameAr);
const price = (p: Plan) => (p.id === 'internal' ? tr('No limits', 'بلا حدود') : tr(`${money(p.priceUsd ?? 0)} / month`, `${money(p.priceUsd ?? 0)} / شهريًا`));
const columns = (n: number, gap: number) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${n}px, 1fr))`, gap });
const limit = (n: number | null) => (n === null ? tr('no limit', 'بلا حد') : n.toLocaleString());
const ai = (p: Plan) => (p.aiUsdPerMonth === null ? tr('no limit', 'بلا حد') : p.aiUsdPerMonth === 0 ? tr('none', 'لا يوجد') : tr(`${money(p.aiUsdPerMonth)} a month`, `${money(p.aiUsdPerMonth)} شهريًا`));
const tone = (share: number) => (share >= 1 ? 'var(--verdict-not-ready)' : share >= WARN_AT ? 'var(--verdict-risks)' : 'var(--highlight)');

/** "8 of 10 scans used" with a bar that turns amber at 80% and red when used up. */
function Meter({ label, used, of, show = String(used), cap }: { label: string; used: number; of: number | null; show?: string; cap?: string }) {
  const share = of ? used / of : 0;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ fontSize: 13 }}>
        <span className="muted">{label}</span>
        <span className="sp" />
        <b style={of !== null && share >= WARN_AT ? { color: tone(share) } : undefined}>
          {show} <span className="faint">/ {cap ?? limit(of)}</span>
        </b>
      </div>
      {of ? <Bar value={share * 100} color={tone(share)} /> : null}
    </div>
  );
}

/** What is close to its limit this month, in one sentence; null when nothing is. */
export function nearLimit(u: Usage): string | null {
  const { plan, scans, monitors, aiUsd } = u;
  const until = day(u.periodEnd);
  if (plan.scansPerMonth !== null && scans >= plan.scansPerMonth) return tr(`All ${plan.scansPerMonth} scans of this month are used — new scans start again on ${until}, or upgrade now.`, `استُخدمت كل فحوصات هذا الشهر (${plan.scansPerMonth}) — تبدأ الفحوصات من جديد في ${until}، أو رقِّ خطتك الآن.`);
  if (plan.aiUsdPerMonth && aiUsd >= plan.aiUsdPerMonth) return tr(`This month's AI is used — AI steps stop until ${until}; every other check keeps running.`, `استُخدم ذكاء هذا الشهر — تتوقف خطوات الذكاء الاصطناعي حتى ${until}؛ وتستمر بقية الفحوصات.`);
  if (plan.scansPerMonth !== null && scans >= plan.scansPerMonth * WARN_AT) return tr(`${scans} of ${plan.scansPerMonth} scans of this month are used.`, `استُخدم ${scans} من ${plan.scansPerMonth} فحصًا هذا الشهر.`);
  if (plan.aiUsdPerMonth && aiUsd >= plan.aiUsdPerMonth * WARN_AT) return tr(`${Math.round((aiUsd / plan.aiUsdPerMonth) * 100)}% of this month's AI is used.`, `استُخدم ${Math.round((aiUsd / plan.aiUsdPerMonth) * 100)}% من ذكاء هذا الشهر.`);
  if (plan.monitors !== null && monitors >= plan.monitors) return tr(`All ${plural(plan.monitors, 'monitor')} of the plan are in use.`, `كل المراقبات المتاحة في الخطة (${plan.monitors}) مستخدمة.`);
  return null;
}

/** A line above the scan box when the month is nearly used, with the way to more. */
export function PlanNotice() {
  const u = useAsync<Usage>(() => api.usage(), []);
  const note = u.data ? nearLimit(u.data) : null;
  if (!note) return null;
  return (
    <div className="callout info row" style={{ gap: 10, marginBottom: 12 }}>
      <span>{note}</span>
      <span className="sp" />
      <a className="btn sm" href="#/plan">
        {tr('See plans', 'عرض الخطط')}
      </a>
    </div>
  );
}

export function PlanPage({ me }: { me: Me }) {
  const usage = useAsync<Usage>(() => api.usage(), []);
  const plans = useAsync<Plan[]>(() => api.plans(), []);
  const [picked, setPicked] = useState<Plan | null>(null);
  const u = usage.data;
  const manages = me.role === 'owner' || me.role === 'admin';
  const rank = (p: Plan) => p.priceUsd ?? (p.id === 'internal' ? Infinity : 0);

  return (
    <>
      <TopBar crumbs={[{ label: tr('Plan & usage', 'الخطة والاستخدام') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Plan & usage', 'الخطة والاستخدام')}</h1>
            <div className="sub">
              {u
                ? tr(`What ${me.org.name} used this month and what each plan allows. The month starts again on ${day(u.periodEnd)}.`, `ما استخدمته ${me.org.name} هذا الشهر وما تتيحه كل خطة. يبدأ الشهر من جديد في ${day(u.periodEnd)}.`)
                : null}
            </div>
          </div>
        </div>

        <div className="panel panel-pad stack" style={{ gap: 16, marginBottom: 16 }}>
          {!u ? (
            <Skeleton h={120} />
          ) : (
            <>
              <div className="row" style={{ gap: 10 }}>
                <b style={{ fontSize: 17 }}>{tr(`${u.plan.name} plan`, `خطة ${u.plan.nameAr}`)}</b>
                <span className="faint">{price(u.plan)}</span>
              </div>
              {nearLimit(u) ? <div className="callout info">{nearLimit(u)}</div> : null}
              <div style={columns(220, 28)}>
                <Meter label={tr('Scans this month', 'فحوصات هذا الشهر')} used={u.scans} of={u.plan.scansPerMonth} />
                <Meter label={tr('Monitors', 'المراقبات')} used={u.monitors} of={u.plan.monitors} />
                {u.plan.aiUsdPerMonth === 0 ? (
                  <Meter label={tr('AI this month', 'الذكاء الاصطناعي هذا الشهر')} used={0} of={null} show="—" cap={tr('not on this plan', 'غير متاح في هذه الخطة')} />
                ) : (
                  <Meter label={tr('AI this month', 'الذكاء الاصطناعي هذا الشهر')} used={u.aiUsd} of={u.plan.aiUsdPerMonth} show={money(u.aiUsd)} {...(u.plan.aiUsdPerMonth !== null ? { cap: money(u.plan.aiUsdPerMonth) } : {})} />
                )}
              </div>
              <div className="faint" style={{ fontSize: 12.5 }}>
                {tr(`Up to ${limit(u.plan.pagesPerScan)} pages per scan. Monitor runs count as scans. Checks without AI always run, whatever is left.`, `حتى ${limit(u.plan.pagesPerScan)} صفحة في الفحص الواحد. تُحتسب تشغيلات المراقبة فحوصات. الفحوصات التي لا تحتاج ذكاءً اصطناعيًا تعمل دائمًا مهما تبقّى.`)}
              </div>
            </>
          )}
        </div>

        <div style={columns(200, 12)}>
          {(plans.data ?? []).map((p) => {
            const current = u?.plan.id === p.id;
            const up = u ? rank(p) > rank(u.plan) : false;
            return (
              <div key={p.id} className="panel panel-pad stack" style={{ gap: 10, ...(current ? { borderColor: 'var(--highlight)' } : {}) }}>
                <div className="row">
                  <b>{planName(p)}</b>
                  <span className="sp" />
                  {current ? <span className="badge">{tr('Current', 'الحالية')}</span> : null}
                </div>
                <div style={{ fontSize: 20, fontWeight: 600 }}>{price(p)}</div>
                <div className="stack muted" style={{ gap: 4, fontSize: 13 }}>
                  <span>{tr(`${limit(p.scansPerMonth)} scans a month`, `${limit(p.scansPerMonth)} فحص شهريًا`)}</span>
                  <span>{tr(`${limit(p.pagesPerScan)} pages per scan`, `${limit(p.pagesPerScan)} صفحة لكل فحص`)}</span>
                  <span>{tr(p.monitors === null ? 'Unlimited monitors' : plural(p.monitors, 'monitor'), `${limit(p.monitors)} مراقبة`)}</span>
                  <span>{tr(`AI: ${ai(p)}`, `الذكاء الاصطناعي: ${ai(p)}`)}</span>
                </div>
                {current ? null : up ? (
                  manages ? (
                    <button className="btn sm primary" onClick={() => setPicked(p)}>
                      {tr(`Upgrade to ${p.name}`, `الترقية إلى ${p.nameAr}`)}
                    </button>
                  ) : (
                    <span className="faint" style={{ fontSize: 12.5 }}>
                      {tr('Ask an owner or admin to upgrade', 'اطلب من المالك أو المسؤول الترقية')}
                    </span>
                  )
                ) : null}
              </div>
            );
          })}
        </div>

        {picked && u ? <UpgradeStep from={u.plan} to={picked} onClose={() => setPicked(null)} /> : null}
      </div>
    </>
  );
}

/** What an upgrade changes, line by line, before any payment. */
function UpgradeStep({ from, to, onClose }: { from: Plan; to: Plan; onClose: () => void }) {
  const rows: [string, string, string][] = [
    [tr('Scans a month', 'الفحوصات شهريًا'), limit(from.scansPerMonth), limit(to.scansPerMonth)],
    [tr('Pages per scan', 'الصفحات لكل فحص'), limit(from.pagesPerScan), limit(to.pagesPerScan)],
    [tr('Monitors', 'المراقبات'), limit(from.monitors), limit(to.monitors)],
    [tr('AI a month', 'الذكاء الاصطناعي شهريًا'), ai(from), ai(to)],
    [tr('Price', 'السعر'), price(from), price(to)],
  ];
  return (
    <div className="panel panel-pad stack" style={{ gap: 12, marginTop: 16, maxWidth: 640 }} role="dialog" aria-label={tr(`Upgrade to ${to.name}`, `الترقية إلى ${to.nameAr}`)}>
      <b>{tr(`Upgrade to ${to.name}`, `الترقية إلى ${to.nameAr}`)}</b>
      <table className="table">
        <tbody>
          {rows.map(([what, a, b]) => (
            <tr key={what}>
              <td className="muted">{what}</td>
              <td className="faint">{a}</td>
              <td>
                <b>{b}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="faint" style={{ fontSize: 12.5 }}>
        {tr("The new limits start the moment payment goes through; what you used this month counts toward them.", 'تبدأ الحدود الجديدة لحظة إتمام الدفع؛ ويُحتسب ما استخدمته هذا الشهر ضمنها.')}
      </div>
      <div className="callout info">{tr('Payments are not connected yet — they open when Proov is hosted. Until then a plan is changed by Proov on request.', 'الدفع غير متاح بعد — يُفتح عند استضافة Proov. حتى ذلك الحين يغيّر Proov الخطة عند الطلب.')}</div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary" disabled title={tr('Payments open with hosting', 'يُفتح الدفع مع الاستضافة')}>
          {tr('Continue to payment', 'متابعة إلى الدفع')}
        </button>
        <button className="btn" onClick={onClose}>
          {tr('Not now', 'ليس الآن')}
        </button>
      </div>
    </div>
  );
}
