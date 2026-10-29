import { Bot, Copy, GitBranch, Plug, Terminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { TopBar } from '../App.js';
import { api, type Health } from '../api.js';
import { useAsync, useCopy } from '../ui.js';

const origin = typeof window === 'undefined' ? 'http://localhost:3001' : window.location.origin;

const CI_YAML = `# .github/workflows/proov.yml — fail the build when the site is not ready
name: Proov QA
on: [deployment_status]
jobs:
  proov:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - run: npx proov ci "\${{ github.event.deployment_status.target_url }}" \\
          --api "\${{ secrets.PROOV_API_URL }}" --fail-on S2 --junit proov.xml
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: proov-report, path: proov.xml }`;

export function SettingsPage() {
  const health = useAsync<Health>(() => api.health(), []);
  const { copy, view } = useCopy();
  const mcp = `claude mcp add proov -e PROOV_API_URL=${origin} -- <proov-repo>/node_modules/.bin/tsx <proov-repo>/apps/mcp/src/bin.ts`;
  const cli = `pnpm proov ci https://staging.yoursite.com --api ${origin} --fail-on S2 --junit proov.xml`;
  return (
    <>
      <TopBar crumbs={[{ label: 'Integrations' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>Integrations</h1>
            <div className="sub">Run Proov from your terminal, your CI pipeline or your coding agent.</div>
          </div>
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <Block icon={<Terminal size={16} />} title="Command line" text="Run a scan and fail on bugs at or above a severity. Exit codes: 0 passed · 1 failed the gate · 2 scan failed · 3 timed out.">
            <Snippet text={cli} onCopy={() => void copy('Command', cli)} />
          </Block>
          <Block icon={<GitBranch size={16} />} title="GitHub Actions" text="Test every preview deployment and attach the JUnit report to the run. Ready for when Proov is hosted and the CLI is published to npm — today the same command runs from this repo (above).">
            <Snippet text={CI_YAML} onCopy={() => void copy('Workflow', CI_YAML)} />
          </Block>
          <Block icon={<Plug size={16} />} title="Coding agents (MCP)" text="Claude Code, Cursor and other MCP clients can start scans, read verified bugs and fetch fix prompts. Tools: start_scan, wait_for_scan, get_scan, list_findings, get_fix_prompt, preview_plan.">
            <Snippet text={mcp} onCopy={() => void copy('Command', mcp)} />
          </Block>
          <Block icon={<Bot size={16} />} title="ProovBot" text="Send this page to site owners and IT: what our bot does, its user agent, robots.txt rules and how to allow it through a firewall.">
            <a className="btn sm" href="/bot" target="_blank" rel="noreferrer">
              Open the ProovBot page
            </a>
          </Block>
          <div className="panel">
            <div className="panel-head">
              <span className="title">System</span>
            </div>
            <div className="panel-pad kv">
              <div>API</div>
              <div className="mono">{origin}</div>
              <div>Storage</div>
              <div>{health.data ? (health.data.storage === 'ok' ? 'OK' : health.data.storage) : '…'}</div>
              <div>AI agent</div>
              <div>{health.data ? (health.data.ai ? 'On' : 'Off — add ANTHROPIC_API_KEY to enable login, checkout and feature tests') : '…'}</div>
              <div>Local dev trust</div>
              <div>{health.data ? (health.data.trust ? 'On (every site treated as verified — development only)' : 'Off') : '…'}</div>
            </div>
          </div>
        </div>
      </div>
      {view}
    </>
  );
}

function Block({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <div className="panel">
      <div className="panel-pad row" style={{ alignItems: 'flex-start', gap: 14 }}>
        <div className="icon-tile">{icon}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{title}</div>
          <div className="muted" style={{ fontSize: 13, margin: '4px 0 12px' }}>
            {text}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function Snippet({ text, onCopy }: { text: string; onCopy: () => void }) {
  return (
    <div style={{ position: 'relative' }}>
      <pre className="code" style={{ margin: 0, paddingInlineEnd: 44 }}>
        {text}
      </pre>
      <button className="btn ghost sm" style={{ position: 'absolute', top: 6, insetInlineEnd: 6 }} onClick={onCopy} aria-label="Copy">
        <Copy size={13} />
      </button>
    </div>
  );
}
