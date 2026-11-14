import { Building2 } from 'lucide-react';
import { tr } from '../i18n.js';

type Reach = 'menu' | 'address' | 'refused' | 'elsewhere' | 'unchecked';

/** Every place one account works in, and how each section is reached in each (scan coverage.places). */
export interface PlacesCoverage {
  role: string;
  places: { name: string; entered: boolean; confirmed: boolean; why?: string; sections: number; states: number }[];
  rows: { route: string; example: string; reach: Reach[] }[];
}

const CELL: Record<Reach, { mark: string; cls: string; label: () => string }> = {
  menu: { mark: '✓', cls: 'reach-menu', label: () => tr('In its menus', 'في قوائمه') },
  address: { mark: '!', cls: 'reach-address', label: () => tr('Opens only by its address', 'يفتح بعنوانه فقط') },
  refused: { mark: '✕', cls: 'reach-refused', label: () => tr('Refused', 'مرفوض') },
  elsewhere: { mark: '↪', cls: 'reach-refused', label: () => tr('Sent elsewhere', 'يُحوَّل إلى مكان آخر') },
  unchecked: { mark: '—', cls: 'reach-unchecked', label: () => tr('Not tried', 'لم يُجرَّب') },
};

/** Sections against places: a section a place's menus hide but its address opens is marked for a person to judge. */
export function Places({ tables }: { tables: PlacesCoverage[] }) {
  if (!tables.length) return null;
  return (
    <>
      {tables.map((t) => {
        const holes = t.rows.reduce((n, r) => n + r.reach.filter((x) => x === 'address').length, 0);
        return (
          <div className="panel" key={t.role}>
            <div className="panel-head">
              <Building2 size={15} />
              <b>{tr(`Every place, as "${t.role}"`, `كل مكان، بحساب "${t.role}"`)}</b>
              <span className="sub">
                {tr(
                  `${t.places.filter((p) => p.entered).length} of ${t.places.length} entered, each with a login of its own; each section by how it is reached there.`,
                  `دُخل ${t.places.filter((p) => p.entered).length} من ${t.places.length}، كلٌّ بتسجيل دخول خاص به؛ وكل قسم بحسب طريقة الوصول إليه هناك.`,
                )}
              </span>
            </div>
            {holes ? (
              <div className="callout" style={{ margin: '12px 16px 0' }}>
                {tr(
                  `${holes} section(s) open by their address in a place whose menus do not offer them. If that place should not see them, it is a permissions hole: Findings → Needs review lists each.`,
                  `${holes} قسم يفتح بعنوانه في مكان لا تعرضه قوائمه. إن لم يكن من حق ذلك المكان رؤيته فهذه ثغرة صلاحيات: كلٌّ منها في النتائج ← بحاجة إلى مراجعة.`,
                )}
              </div>
            ) : null}
            <div style={{ overflowX: 'auto' }}>
              <table className="table places-table">
                <thead>
                  <tr>
                    <th>{tr('Section', 'القسم')}</th>
                    {t.places.map((p, i) => (
                      <th key={i} title={p.entered ? p.name : `${p.name} — ${p.why ?? tr('not entered', 'لم يُدخل')}`}>
                        <span className="place-name">{p.name}</span>
                        {i === 0 ? <span className="faint place-sub">{tr('tested', 'مُختبَر')}</span> : null}
                        {!p.entered ? <span className="faint place-sub">{tr('not entered', 'لم يُدخل')}</span> : null}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.map((r) => (
                    <tr key={r.route}>
                      <td className="mono" dir="ltr">
                        <a href={r.example} target="_blank" rel="noreferrer">
                          {r.route}
                        </a>
                      </td>
                      {r.reach.map((x, i) => (
                        <td key={i}>
                          <span className={`reach ${CELL[x].cls}`} title={CELL[x].label()} aria-label={CELL[x].label()}>
                            {CELL[x].mark}
                          </span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="faint places-key">
              {(Object.keys(CELL) as Reach[]).map((k) => (
                <span key={k}>
                  <span className={`reach ${CELL[k].cls}`}>{CELL[k].mark}</span> {CELL[k].label()}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}
