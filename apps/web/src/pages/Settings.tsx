import { Bot, Copy, GitBranch, KeyRound, Plug, Terminal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { TopBar } from '../App.js';
import { api, type ApiKey, type Health } from '../api.js';
import { dateTimeText } from '../format.js';
import { tr } from '../i18n.js';
import { useAsync, useCopy, useToast } from '../ui.js';

const origin = typeof window === 'undefined' ? 'http://localhost:3001' : window.location.origin;

const CI_YAML = `# .github/workflows/proov.yml — test every preview deployment; fail on the bugs the change
# introduced (compared with production) and keep one Proov comment on the pull request.
name: Proov QA
on: [deployment_status]
permissions: { contents: read, pull-requests: write }
jobs:
  proov:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      # Event values reach the scripts as environment variables, never pasted into them.
      - env:
          PREVIEW_URL: \${{ github.event.deployment_status.target_url }}
          PRODUCTION_URL: \${{ vars.PRODUCTION_URL }}
          PROOV_API_URL: \${{ secrets.PROOV_API_URL }}
          PROOV_API_KEY: \${{ secrets.PROOV_API_KEY }}
        run: npx proov ci "$PREVIEW_URL" --baseline "$PRODUCTION_URL" --new-only --fail-on S2 --junit proov.xml --summary proov.md
      # One Proov comment per pull request, found by its hidden mark — never another tool's comment.
      # A deployment without an open pull request (production) has nothing to comment on.
      - if: always()
        env:
          GH_TOKEN: \${{ github.token }}
          SHA: \${{ github.event.deployment.sha }}
        run: |
          [ -f proov.md ] || exit 0
          pr=$(gh pr list --repo "$GITHUB_REPOSITORY" --state open --search "$SHA" --json number -q '.[0].number')
          if [ -z "$pr" ]; then echo "No open pull request for $SHA, so no comment."; exit 0; fi
          id=$(gh api "repos/$GITHUB_REPOSITORY/issues/$pr/comments" --paginate -q '.[] | select(.body | contains("<!-- proov-pr-summary -->")) | .id' | tail -n 1)
          if [ -n "$id" ]; then gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -F body=@proov.md > /dev/null
          else gh pr comment "$pr" --repo "$GITHUB_REPOSITORY" --body-file proov.md; fi
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: proov-report
          path: |
            proov.xml
            proov.md`;

export function SettingsPage() {
  const health = useAsync<Health>(() => api.health(), []);
  const { copy, view } = useCopy();
  const mcp = `claude mcp add proov -e PROOV_API_URL=${origin} -e PROOV_API_KEY=<your key> -- <proov-repo>/node_modules/.bin/tsx <proov-repo>/apps/mcp/src/bin.ts`;
  const cli = `PROOV_API_KEY=<your key> pnpm proov ci https://staging.yoursite.com --api ${origin} --fail-on S2 --junit proov.xml`;
  return (
    <>
      <TopBar crumbs={[{ label: tr('Integrations', 'التكاملات') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Integrations', 'التكاملات')}</h1>
            <div className="sub">{tr('Run Proov from your terminal, your CI pipeline or your coding agent.', 'شغّل Proov من الطرفية أو من مسار CI أو من وكيل البرمجة لديك.')}</div>
          </div>
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <Block
            icon={<KeyRound size={16} />}
            title={tr('API keys', 'مفاتيح API')}
            text={tr(
              'For the command line, CI and coding agents: set PROOV_API_KEY. A key is shown once when you make it, can do what a member can (scan and read), and stops working the moment you revoke it.',
              'لسطر الأوامر وCI ووكلاء البرمجة: اضبط PROOV_API_KEY. يظهر المفتاح مرة واحدة عند إنشائه، ويستطيع ما يستطيعه العضو (الفحص والقراءة)، ويتوقف عن العمل لحظة إلغائه.',
            )}
          >
            <KeysPanel />
          </Block>
          <Block icon={<Terminal size={16} />} title={tr('Command line', 'سطر الأوامر')} text={tr('Run a scan and fail on bugs at or above a severity. Exit codes: 0 passed · 1 failed the gate · 2 scan failed · 3 timed out.', 'شغّل فحصًا يفشل عند وجود أخطاء بدرجة خطورة محددة أو أعلى. رموز الخروج: 0 نجح · 1 لم يجتز الشرط · 2 فشل الفحص · 3 انتهت المهلة.')}>
            <Snippet text={cli} onCopy={() => void copy(tr('Command', 'الأمر'), cli)} />
          </Block>
          <Block icon={<GitBranch size={16} />} title="GitHub Actions" text={tr('Test every preview deployment and attach the JUnit report to the run. Ready for when Proov is hosted and the CLI is published to npm — today the same command runs from this repo (above).', 'اختبر كل نشر تجريبي وأرفق تقرير JUnit بالتشغيل. جاهز لحين استضافة Proov ونشر CLI على npm — أما اليوم فيعمل الأمر نفسه من هذا المستودع (أعلاه).')}>
            <Snippet text={CI_YAML} onCopy={() => void copy(tr('Workflow', 'سير العمل'), CI_YAML)} />
          </Block>
          <Block icon={<Plug size={16} />} title={tr('Coding agents (MCP)', 'وكلاء البرمجة (MCP)')} text={tr('Claude Code, Cursor and other MCP clients can start scans, read verified bugs, see their screenshots, fetch fix prompts and send bugs to your issue tracker. Tools: start_scan, wait_for_scan, get_scan, list_findings, get_evidence, get_fix_prompt, send_to_tracker, preview_plan, list_scans, list_monitors, create_monitor, pause_monitor, run_monitor, list_flows, run_flow.', 'يمكن لـ Claude Code وCursor وغيرهما من عملاء MCP بدء الفحوصات وقراءة الأخطاء المؤكدة ورؤية لقطاتها وجلب أوامر الإصلاح وإرسال الأخطاء إلى نظام التذاكر لديك. الأدوات: start_scan, wait_for_scan, get_scan, list_findings, get_evidence, get_fix_prompt, send_to_tracker, preview_plan, list_scans, list_monitors, create_monitor, pause_monitor, run_monitor, list_flows, run_flow.')}>
            <Snippet text={mcp} onCopy={() => void copy(tr('Command', 'الأمر'), mcp)} />
          </Block>
          <Block icon={<Bot size={16} />} title="ProovBot" text={tr('Send this page to site owners and IT: what our bot does, its user agent, robots.txt rules and how to allow it through a firewall.', 'أرسل هذه الصفحة إلى أصحاب المواقع وفرق تقنية المعلومات: ما يفعله الروبوت، ووكيل المستخدم الخاص به، وقواعد robots.txt، وكيفية السماح له عبر جدار الحماية.')}>
            <a className="btn sm" href="/bot" target="_blank" rel="noreferrer">
              {tr('Open the ProovBot page', 'افتح صفحة ProovBot')}
            </a>
          </Block>
          <div className="panel">
            <div className="panel-head">
              <span className="title">{tr('System', 'النظام')}</span>
            </div>
            <div className="panel-pad kv">
              <div>API</div>
              <div className="mono" dir="ltr">{origin}</div>
              <div>{tr('Storage', 'التخزين')}</div>
              <div>{health.data ? (health.data.storage === 'ok' ? tr('OK', 'سليم') : health.data.storage) : '…'}</div>
              <div>{tr('AI agent', 'وكيل الذكاء الاصطناعي')}</div>
              <div>{health.data ? (health.data.ai ? tr('On', 'يعمل') : tr('Off — add ANTHROPIC_API_KEY to enable login, checkout and feature tests', 'متوقف — أضف ANTHROPIC_API_KEY لتفعيل اختبارات تسجيل الدخول والدفع والميزات')) : '…'}</div>
              <div>{tr('Local dev trust', 'الثقة في التطوير المحلي')}</div>
              <div>{health.data ? (health.data.trust ? tr('On (every site treated as verified — development only)', 'مفعّلة (يُعامل كل موقع كموقع موثّق — للتطوير فقط)') : tr('Off', 'غير مفعّلة')) : '…'}</div>
            </div>
          </div>
        </div>
      </div>
      {view}
    </>
  );
}

function KeysPanel() {
  const keys = useAsync<ApiKey[]>(() => api.keys(), []);
  const [name, setName] = useState('');
  const [made, setMade] = useState<string | null>(null);
  const toast = useToast();
  const { copy, view } = useCopy();
  const create = async () => {
    try {
      const k = await api.createKey(name.trim());
      setMade(k.key);
      setName('');
      keys.reload();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const revoke = async (k: ApiKey) => {
    try {
      await api.revokeKey(k.id);
      keys.reload();
      toast(tr(`Revoked "${k.name}"`, `أُلغي "${k.name}"`));
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  return (
    <div className="stack" style={{ gap: 10 }}>
      {made ? (
        <div className="callout info stack" style={{ gap: 6 }}>
          <b>{tr('Copy this key now — it is not shown again.', 'انسخ هذا المفتاح الآن — لن يظهر مرة أخرى.')}</b>
          <Snippet text={made} onCopy={() => void copy(tr('API key', 'مفتاح API'), made)} />
        </div>
      ) : null}
      <div className="row" style={{ gap: 8 }}>
        <input className="input" style={{ flex: 1 }} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr('Name, e.g. GitHub Actions', 'الاسم، مثلاً GitHub Actions')} />
        <button className="btn sm" disabled={!name.trim()} onClick={() => void create()}>
          {tr('Create key', 'إنشاء مفتاح')}
        </button>
      </div>
      {(keys.data ?? []).map((k) => (
        <div key={k.id} className="row" style={{ gap: 10, fontSize: 13 }}>
          <b>{k.name}</b>
          <span className="mono faint" dir="ltr">
            {k.prefix}…
          </span>
          <span className="faint">
            {k.revokedAt
              ? tr('revoked', 'مُلغى')
              : k.lastUsedAt
                ? tr(`last used ${dateTimeText(k.lastUsedAt)}`, `آخر استخدام ${dateTimeText(k.lastUsedAt)}`)
                : tr('never used', 'لم يُستخدم بعد')}
          </span>
          <span className="sp" />
          {k.revokedAt ? null : (
            <button className="btn sm" onClick={() => void revoke(k)}>
              {tr('Revoke', 'إلغاء')}
            </button>
          )}
        </div>
      ))}
      {view}
    </div>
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
    <div style={{ position: 'relative' }} dir="ltr">
      <pre className="code" style={{ margin: 0, paddingInlineEnd: 44 }}>
        {text}
      </pre>
      <button className="btn ghost sm" style={{ position: 'absolute', top: 6, insetInlineEnd: 6 }} onClick={onCopy} aria-label={tr('Copy', 'نسخ')}>
        <Copy size={13} />
      </button>
    </div>
  );
}
