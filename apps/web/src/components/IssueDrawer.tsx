import type { Finding, PageResult } from '../api.js';
import { tr } from '../i18n.js';
import { Drawer } from '../ui.js';
import { FindingDetail, type VerdictUpdate } from './FindingDetail.js';

/** A finding in a side drawer (used where there is no room for the split view). */
export function IssueDrawer({ finding, pages, onClose, onChanged }: { finding: Finding; pages?: PageResult[]; onClose: () => void; onChanged: (f: Finding, v?: VerdictUpdate) => void }) {
  return (
    <Drawer title={tr('Finding', 'النتيجة')} onClose={onClose}>
      <FindingDetail finding={finding} {...(pages ? { pages } : {})} onChanged={onChanged} />
    </Drawer>
  );
}
