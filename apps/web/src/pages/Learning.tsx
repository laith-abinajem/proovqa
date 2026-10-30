import { Sparkles } from 'lucide-react';
import { TopBar } from '../App.js';
import { api, type Pattern } from '../api.js';
import { CATEGORY_LABEL } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, SeverityTag, Skeleton, Stat, useAsync } from '../ui.js';

export function Learning() {
  const res = useAsync<Pattern[]>(() => api.patterns(), []);
  const rows = res.data ?? [];
  const confirmed = rows.reduce((n, r) => n + r.approved, 0);
  const rejected = rows.reduce((n, r) => n + r.rejected, 0);
  return (
    <>
      <TopBar crumbs={[{ label: tr('Learning', 'التعلّم') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('What Proov has learned', 'ما تعلّمه Proov')}</h1>
            <div className="sub">{tr('The issues found on your sites, and how often Proov finds each across every site it tests. Each “Not a bug” you mark makes the rule more careful; each accepted finding confirms it.', 'المشكلات التي وُجدت في مواقعك، وكم مرة يجد Proov كلًّا منها في كل المواقع التي يختبرها. كل نتيجة تضع عليها «ليس خطأ» تجعل القاعدة أكثر حذرًا، وكل نتيجة مقبولة تؤكدها.')}</div>
          </div>
        </div>
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="grid-cells cols-3">
            <Stat label={tr('Issue types seen', 'أنواع المشكلات المرصودة')} value={rows.length} />
            <Stat label={tr('Confirmed by people', 'أكدها المراجعون')} value={confirmed} hint={tr("accepted risk or won't fix", 'خطر مقبول أو لن تُصلح')} />
            <Stat label={tr('Rejected by people', 'رفضها المراجعون')} value={rejected} hint={tr('marked not a bug', 'وُسمت بأنها ليست خطأ')} />
          </div>
        </div>
        <div className="panel">
          {res.loading ? (
            <div className="panel-pad">
              <Skeleton h={120} />
            </div>
          ) : rows.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Issue', 'المشكلة')}</th>
                  <th>{tr('Area', 'المجال')}</th>
                  <th>{tr('Severity', 'الخطورة')}</th>
                  <th>{tr('Sites', 'المواقع')}</th>
                  <th>{tr('Times found', 'مرات الرصد')}</th>
                  <th>{tr('Confirmed / rejected', 'مؤكدة / مرفوضة')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ruleId}>
                    <td>
                      {r.title}
                      <div className="mono faint" style={{ fontSize: 11.5 }} dir="ltr">
                        {r.ruleId}
                      </div>
                    </td>
                    <td className="muted">{CATEGORY_LABEL[r.category] ?? r.category}</td>
                    <td>
                      <SeverityTag value={r.severity} />
                    </td>
                    <td className="num">{r.sitesSeen}</td>
                    <td className="num">{r.occurrences}</td>
                    <td className="num muted">
                      {r.approved} / {r.rejected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Sparkles size={18} />} title={tr('Nothing learned yet', 'لا يوجد ما تعلّمه بعد')}>
              {tr('Run a few scans — the issues they find appear here, with how often Proov sees each on other sites.', 'شغّل بعض الفحوصات — ستظهر هنا المشكلات التي تجدها، مع عدد مرات رصد Proov لكل منها في مواقع أخرى.')}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
