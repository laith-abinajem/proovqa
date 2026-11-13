import { Layers } from 'lucide-react';
import { shortUrl } from '../format.js';
import { tr } from '../i18n.js';

/** A menu, dialog or panel Proov opened inside the app while mapping it (scan coverage.appMap). */
export interface AppState {
  role: string;
  url: string;
  kind: 'dialog' | 'menu' | 'panel';
  /** The presses that open it on its page, the last one opening it. */
  path: string[];
  shotKey?: string;
}

const KIND: Record<AppState['kind'], () => string> = {
  dialog: () => tr('Dialog', 'نافذة'),
  menu: () => tr('Menu', 'قائمة'),
  panel: () => tr('Panel', 'لوحة'),
};

/** What Proov opened inside the app without leaving a page, each with how it got there and how it looked. */
export function AppMap({ states }: { states: AppState[] }) {
  if (!states.length) return null;
  return (
    <div className="panel">
      <div className="panel-head">
        <Layers size={15} />
        <b>{tr('Inside the app', 'داخل التطبيق')}</b>
        <span className="sub">
          {tr(
            `${states.length} menus, dialogs and panels opened while mapping, and what is inside them followed. Nothing in them was sent.`,
            `فُتحت ${states.length} من القوائم والنوافذ واللوحات أثناء استكشاف التطبيق، وتُتبّع ما بداخلها. لم يُرسَل شيء منها.`,
          )}
        </span>
      </div>
      <div className="state-grid">
        {states.map((s, i) => (
          <figure key={i} className="state-card">
            {s.shotKey ? (
              <a className="shot-frame" href={`/artifacts/${s.shotKey}`} target="_blank" rel="noreferrer" title={tr('Open full size', 'فتح بالحجم الكامل')}>
                <img src={`/artifacts/${s.shotKey}`} alt={tr(`${KIND[s.kind]()} opened by ${s.path.at(-1) ?? ''}`, `${KIND[s.kind]()} فُتحت بـ ${s.path.at(-1) ?? ''}`)} loading="lazy" />
              </a>
            ) : (
              <div className="shot-frame state-noshot">{tr('No picture', 'لا توجد صورة')}</div>
            )}
            <figcaption>
              <span className="row" style={{ gap: 6 }}>
                <span className="badge">{KIND[s.kind]()}</span>
                <span className="faint">{s.role}</span>
              </span>
              <span className="state-path" dir="ltr">
                {[shortUrl(s.url), ...s.path].join(' › ')}
              </span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
