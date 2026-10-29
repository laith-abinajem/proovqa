import { ChevronRight, Lock, Map as MapIcon } from 'lucide-react';
import { useState } from 'react';
import type { PageResult } from '../api.js';
import { plural } from '../format.js';
import { tr } from '../i18n.js';
import { Empty } from '../ui.js';

/** One address segment of the site, with the pages at and under it. */
export interface MapNode {
  segment: string;
  path: string;
  pages: PageResult[];
  children: MapNode[];
  /** Every page at or under this node. */
  total: number;
  issues: number;
}

/** The tested pages as a tree by address: "/", then "/products", "/products/mug" … */
export function buildSiteMap(pages: PageResult[]): MapNode {
  const root: MapNode = { segment: '/', path: '/', pages: [], children: [], total: 0, issues: 0 };
  for (const p of pages) {
    let parts: string[] = [];
    try {
      parts = new URL(p.url).pathname.split('/').filter(Boolean);
    } catch {
      parts = [p.url];
    }
    let node = root;
    node.total++;
    if (p.findings) node.issues++;
    for (const seg of parts) {
      let next = node.children.find((c) => c.segment === seg);
      if (!next) {
        next = { segment: seg, path: `${node.path === '/' ? '' : node.path}/${seg}`, pages: [], children: [], total: 0, issues: 0 };
        node.children.push(next);
      }
      node = next;
      node.total++;
      if (p.findings) node.issues++;
    }
    node.pages.push(p);
  }
  const sort = (n: MapNode) => {
    n.children.sort((a, b) => b.issues - a.issues || a.segment.localeCompare(b.segment));
    n.children.forEach(sort);
  };
  sort(root);
  return root;
}

const DOT: Record<PageResult['status'], string> = { pass: 'var(--verdict-ready)', issues: 'var(--verdict-not-ready)', blocked: 'var(--verdict-risks)', 'not-tested': 'var(--text-faint)' };

/** A page's result in Arabic, for the badge tooltip (the English tooltip shows the raw status). */
const STATUS_AR: Record<PageResult['status'], string> = { pass: 'ناجحة', issues: 'فيها نتائج', blocked: 'محجوبة', 'not-tested': 'لم تُفحص' };

function Node({ n, depth, onOpen }: { n: MapNode; depth: number; onOpen: (p: PageResult) => void }) {
  const [open, setOpen] = useState(depth < 2);
  const MAX = 25;
  return (
    <div>
      <div className="row" style={{ gap: 6, paddingInlineStart: depth * 16, minHeight: 26 }}>
        {n.children.length ? (
          <button type="button" className="btn ghost icon sm" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? tr('Collapse', 'طيّ') : tr('Expand', 'توسيع')} style={{ transform: open ? 'rotate(90deg)' : undefined }}>
            {/* Open, the button turns the chevron down; closed, it points the reading way. */}
            <ChevronRight size={13} className={open ? undefined : 'flip-rtl'} />
          </button>
        ) : (
          <span style={{ width: 22 }} />
        )}
        <span className="mono" style={{ fontSize: 12.5 }} dir="ltr">
          {depth ? n.segment : n.path}
        </span>
        {n.pages.map((p) => (
          <button key={`${p.role ?? ''}${p.url}`} type="button" className="badge" onClick={() => onOpen(p)} title={tr(`${p.status} · ${p.depth} pass${p.findings ? ` · ${plural(p.findings, 'finding')}` : ''}`, `${STATUS_AR[p.status]} · فحص ${p.depth === 'full' ? 'كامل' : 'سريع'}${p.findings ? ` · ${plural(p.findings, 'finding')}` : ''}`)}>
            <span style={{ width: 7, height: 7, borderRadius: 7, background: DOT[p.status], display: 'inline-block' }} />
            {p.depth === 'full' ? tr('full', 'كامل') : p.status === 'not-tested' ? tr('not tested', 'لم تُفحص') : tr('light', 'خفيف')}
            {p.role ? (
              <>
                {' '}
                <Lock size={10} /> {p.role}
              </>
            ) : null}
            {p.findings ? <b style={{ color: 'var(--verdict-not-ready)' }}> {p.findings}</b> : null}
          </button>
        ))}
        {n.children.length ? <span className="faint" style={{ fontSize: 12 }}>{tr(`${n.total} page${n.total === 1 ? '' : 's'}${n.issues ? ` · ${n.issues} with findings` : ''}`, `${plural(n.total, 'page')}${n.issues ? ` · ${n.issues} فيها نتائج` : ''}`)}</span> : null}
      </div>
      {open
        ? n.children.slice(0, MAX).map((c) => <Node key={c.path} n={c} depth={depth + 1} onOpen={onOpen} />)
        : null}
      {open && n.children.length > MAX ? (
        <div className="faint" style={{ paddingInlineStart: (depth + 1) * 16 + 28, fontSize: 12 }}>
          {tr(`… ${n.children.length - MAX} more`, `… و${n.children.length - MAX} غيرها`)}
        </div>
      ) : null}
    </div>
  );
}

/** Every page Proov saw, by address, coloured by result. */
export function SiteMap({ pages, onOpen }: { pages: PageResult[]; onOpen: (p: PageResult) => void }) {
  if (!pages.length) {
    return (
      <div className="panel">
        <Empty icon={<MapIcon size={18} />} title={tr('No pages', 'لا توجد صفحات')} />
      </div>
    );
  }
  const root = buildSiteMap(pages);
  return (
    <div className="panel">
      <div className="panel-head">
        <MapIcon size={14} /> <span className="title">{tr('Site map', 'خريطة الموقع')}</span>
        <span className="sp" />
        <span className="faint" style={{ fontSize: 12 }}>
          <span style={{ color: DOT.pass }}>●</span> {tr('passed', 'ناجحة')} · <span style={{ color: DOT.issues }}>●</span> {tr('findings', 'فيها نتائج')} · <span style={{ color: DOT.blocked }}>●</span> {tr('blocked', 'محجوبة')} · <span style={{ color: DOT['not-tested'] }}>●</span> {tr('not tested', 'لم تُفحص')}
        </span>
      </div>
      <div className="panel-pad" style={{ overflowX: 'auto' }}>
        <Node n={root} depth={0} onOpen={onOpen} />
      </div>
    </div>
  );
}
