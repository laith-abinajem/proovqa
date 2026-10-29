import { Bot, Eye, Lock, ShieldCheck } from 'lucide-react';
import { TopBar } from '../App.js';
import { ScanBox } from '../components/ScanBox.js';

const SAFETY = [
  { icon: <Lock size={16} />, title: 'Read-only on live sites', text: 'Submit buttons are never clicked, and data-changing requests are blocked while Proov clicks through a live site.' },
  { icon: <ShieldCheck size={16} />, title: 'Your site stays private', text: 'Security details are shown only after you verify you own the domain. Shared links never include them.' },
  { icon: <Bot size={16} />, title: 'A polite bot', text: 'ProovBot obeys robots.txt and tests at most 4 pages at a time. Owners can opt out at any time.' },
  { icon: <Eye size={16} />, title: 'Only proven bugs', text: 'Each finding is reproduced and checked against a rule before it reaches you; doubtful ones go to “Needs review”.' },
];

export function NewScan() {
  return (
    <>
      <TopBar crumbs={[{ label: 'New scan' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <div className="eyebrow lead">New scan</div>
            <h1>Which site should Proov test?</h1>
            <div className="sub">Paste the address of a live site or a staging copy. Use “Preview plan” to see every page and the time it takes before anything runs.</div>
          </div>
        </div>
        <ScanBox autoFocus />
        <h2 className="sec">Scan sizes</h2>
        <div className="panel">
          <div className="grid-cells cols-3">
            <Size name="Quick" pages="≈10 pages" time="~2 min" text="Home and key pages; HTML checks on the rest. Good for a first look." />
            <Size name="Standard" pages="≈40 pages" time="~3 min" text="Every kind of page, screenshots of all of them, 10 full browser tests." />
            <Size name="Deep" pages="≈150 pages" time="~10 min" text="Large stores and SaaS: 30 full browser tests and wider coverage." />
          </div>
        </div>
        <h2 className="sec">Safe by design</h2>
        <div className="panel">
          <div className="grid-cells cols-4">
            {SAFETY.map((x) => (
              <div key={x.title} className="stat">
                <div className="icon-tile">{x.icon}</div>
                <div style={{ fontWeight: 600, marginTop: 12 }}>{x.title}</div>
                <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>
                  {x.text}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Size({ name, pages, time, text }: { name: string; pages: string; time: string; text: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{name}</div>
      <div className="v" style={{ fontSize: 22 }}>
        {pages}
        <small>{time}</small>
      </div>
      <div className="hint" style={{ fontSize: 12.5 }}>
        {text}
      </div>
    </div>
  );
}
