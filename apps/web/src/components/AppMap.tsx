import { Layers } from 'lucide-react';
import { shortUrl } from '../format.js';
import { tr } from '../i18n.js';
import { useShotViewer, type Shot } from './ShotViewer.js';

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
  dialog: () => tr('Window', 'نافذة'),
  menu: () => tr('Menu', 'قائمة'),
  panel: () => tr('Panel', 'لوحة'),
};

/** The name a press acted on: 'Click button "Notifications"' → 'Notifications' (the press lines are
 *  packages/replay describeStep's); null for a line that does not click a named thing. */
export function pressedName(line: string): string | null {
  const name = /^Click (?:[a-z-]+ )?"(.+)"$/s.exec(line.trim())?.[1]?.trim();
  return name || null;
}

const readable = (segment: string): string => {
  let s = segment;
  try {
    s = decodeURIComponent(segment);
  } catch {
    // not percent-encoded text: shown as it is
  }
  if (/\d/.test(s)) return s;
  const words = s.replace(/[-_+]+/g, ' ').trim();
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
};

/** The page as a short readable path: 'https://a.io/settings/team-members' → 'Settings / Team members';
 *  '' for the home page; the address as shortUrl gives it when it cannot be read. */
export function pageName(url: string): string {
  let path: string;
  try {
    const u = new URL(url);
    path = u.pathname === '/' && u.hash.startsWith('#/') ? u.hash.slice(1) : u.pathname;
  } catch {
    return shortUrl(url);
  }
  return path.split('/').filter(Boolean).map(readable).join(' / ');
}

/** What a card says, read from how the thing was opened. */
export interface StateCaption {
  /** The thing opened, named after the last press; the press as recorded when it names nothing. */
  title: string;
  /** The last press's name, for "after clicking …"; null when that press is not a click on a named thing. */
  opened: string | null;
  /** The last press as recorded. */
  last: string;
  /** The presses before it, each by its name where it has one. */
  before: string[];
  /** See pageName. */
  page: string;
}

export function stateCaption(s: Pick<AppState, 'url' | 'path'>): StateCaption {
  const presses = (s.path ?? []).map((p) => String(p ?? '').trim()).filter(Boolean);
  const last = presses.at(-1) ?? '';
  const opened = pressedName(last);
  return { title: opened ?? last, opened, last, before: presses.slice(0, -1).map((p) => pressedName(p) ?? p), page: pageName(s.url) };
}

/** Names and addresses keep their own direction inside an Arabic sentence. */
const iso = (x: string) => tr(x, `⁨${x}⁩`);

/** The caption as sentences: the page and the press that opened it; the presses before; the login. */
export function captionLines(s: Pick<AppState, 'url' | 'path' | 'role'>, c: StateCaption = stateCaption(s)): { where: string; before: string | null; as: string | null } {
  const page = c.page ? tr(`On ${iso(c.page)}`, `في ${iso(c.page)}`) : tr('On the home page', 'في الصفحة الرئيسية');
  const after = c.opened ? tr(` · after clicking "${iso(c.opened)}"`, ` · بعد النقر على "${iso(c.opened)}"`) : c.last ? tr(` · after: ${iso(c.last)}`, ` · بعد: ${iso(c.last)}`) : '';
  const chain = c.before.map(iso).join(' › ');
  return {
    where: page + after,
    before: c.before.length ? tr(`after: ${chain}`, `بعد: ${chain}`) : null,
    as: s.role ? tr(`as ${iso(s.role)}`, `بحساب ${iso(s.role)}`) : null,
  };
}

function StateText({ s, c }: { s: AppState; c: StateCaption }) {
  const lines = captionLines(s, c);
  return (
    <>
      <span className="state-head">
        <b className="state-title" dir="auto" title={c.title || undefined}>
          {c.title || KIND[s.kind]()}
        </b>
        <span className="badge">{KIND[s.kind]()}</span>
      </span>
      <span className="state-line" dir="auto" title={shortUrl(s.url)}>
        {lines.where}
      </span>
      {lines.before ? (
        <span className="state-line faint" dir="auto">
          {lines.before}
        </span>
      ) : null}
      {lines.as ? (
        <span className="state-line faint" dir="auto">
          {lines.as}
        </span>
      ) : null}
    </>
  );
}

/** What Proov opened inside the app without leaving a page, each with how it got there and how it looked. */
export function AppMap({ states }: { states: AppState[] }) {
  const viewer = useShotViewer();
  if (!states.length) return null;
  const shots: Shot[] = [];
  const cards = states.map((s) => {
    const c = stateCaption(s);
    const alt = `${KIND[s.kind]()}: ${c.title || shortUrl(s.url)}`;
    if (s.shotKey) shots.push({ src: `/artifacts/${s.shotKey}`, alt, caption: <StateText s={s} c={c} /> });
    return { s, c, alt, at: s.shotKey ? shots.length - 1 : -1 };
  });
  return (
    <div className="panel">
      <div className="panel-head">
        <Layers size={15} />
        <b>{tr('Inside the app', 'داخل التطبيق')}</b>
        <span className="faint num">{states.length}</span>
      </div>
      <p className="state-intro">
        {tr(
          'These are the menus, windows and panels Proov opened to see inside your app. They are not problems: problems are listed under the Findings tab. Nothing in them was sent. Click a picture to look through them all.',
          'هذه هي القوائم والنوافذ واللوحات التي فتحها Proov ليرى ما بداخل تطبيقك، وهي ليست مشكلات: المشكلات مذكورة في تبويب «النتائج». لم يُرسَل شيء منها. انقر على أي صورة لتتصفّحها كلها.',
        )}
      </p>
      <div className="state-grid">
        {cards.map(({ s, c, alt, at }, i) => (
          <figure key={i} className="state-card">
            {at >= 0 ? (
              <button type="button" className="shot-frame" onClick={() => viewer.show(shots, at)} title={tr('View larger', 'عرض أكبر')}>
                <img src={`/artifacts/${s.shotKey}`} alt={alt} loading="lazy" />
              </button>
            ) : (
              <div className="shot-frame state-noshot">{tr('No picture', 'لا توجد صورة')}</div>
            )}
            <figcaption>
              <StateText s={s} c={c} />
            </figcaption>
          </figure>
        ))}
      </div>
      {viewer.view}
    </div>
  );
}
