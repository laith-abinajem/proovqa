// The local dashboard — one self-contained page. Enter a URL/file, run a scan, see the
// verdict and findings, open the bilingual report. Styled to match the Proov look.

export const DASHBOARD_HTML = `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proov · local dashboard</title>
<style>
  :root{--bg:#000;--surface:#0a0a0b;--border:#1a1a1d;--text:#fafafa;--muted:#878790;--faint:#55555e;
    --s1:#ff5f6d;--s2:#e0a44c;--s3:#f5c53d;--s4:#8b94a6;--ready:#27d18c;--risks:#f5b23d;--notready:#ff5f6d}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,system-ui,sans-serif;line-height:1.5}
  .wrap{max-width:900px;margin:0 auto;padding:28px 20px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:20px;margin-bottom:6px}
  .logo{width:28px;height:28px;border-radius:8px;background:var(--text);color:#000;display:grid;place-items:center;font-weight:700}
  .muted{color:var(--muted);font-size:14px}
  .row{display:flex;gap:8px;margin:22px 0}
  input{flex:1;background:var(--surface);border:1px solid var(--border);border-radius:10px;color:var(--text);font:inherit;padding:11px 14px;outline:0}
  input:focus{border-color:#555}
  button{background:var(--text);color:#000;border:0;border-radius:10px;font:inherit;font-weight:600;padding:11px 18px;cursor:pointer}
  button:disabled{opacity:.5;cursor:wait}
  .card{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px;margin-top:12px}
  .v{display:inline-flex;align-items:center;gap:8px;font-weight:600;padding:5px 12px;border-radius:8px;font-size:14px}
  .v.ready{color:var(--ready);border:1px solid var(--ready)}
  .v.ready-with-risks{color:var(--risks);border:1px solid var(--risks)}
  .v.not-ready{color:var(--notready);border:1px solid var(--notready)}
  .sev{font-family:ui-monospace,monospace;font-size:11px;border-radius:5px;padding:2px 7px;border:1px solid}
  .sev.S1{color:var(--s1);border-color:var(--s1)}.sev.S2{color:var(--s2);border-color:var(--s2)}
  .sev.S3{color:var(--s3);border-color:var(--s3)}.sev.S4{color:var(--s4);border-color:var(--s4)}
  .f{display:flex;gap:10px;padding:9px 0;border-top:1px solid var(--border);font-size:14px}
  .f:first-child{border-top:0}
  a{color:#9ab}.sl{display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-top:1px solid var(--border);font-size:14px}
  .sec{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--faint);margin:30px 0 4px}
  .pill{font-size:12px;color:var(--muted);border:1px solid var(--border);border-radius:999px;padding:2px 10px}
</style></head>
<body><div class="wrap">
  <div class="brand"><span class="logo">P</span> Proov <span class="pill">local</span></div>
  <div class="muted">Enter a URL or a local file path. The scan runs here and stores results in Postgres.</div>
  <div class="row">
    <input id="target" placeholder="https://example.com  or  ../../bugzoo/p1-small/index.html" value="../../bugzoo/p1-small/index.html">
    <button id="go">Scan</button>
  </div>
  <div id="result"></div>
  <div class="sec">Recent scans</div>
  <div id="list"></div>
</div>
<script>
const $ = s => document.querySelector(s);
async function load(){
  const r = await fetch('/api/scans'); const scans = await r.json();
  $('#list').innerHTML = scans.map(s => \`<div class="sl"><span><span class="v \${s.verdict||''}">\${(s.verdict||'—')}</span> &nbsp; \${esc(s.target)}</span>
    <span><a href="/api/scans/\${s.id}/report?lang=en" target="_blank">EN</a> · <a href="/api/scans/\${s.id}/report?lang=ar" target="_blank">AR</a></span></div>\`).join('') || '<div class="muted">No scans yet.</div>';
}
function esc(s){const d=document.createElement('div');d.textContent=s;return d.innerHTML;}
$('#go').onclick = async () => {
  const target = $('#target').value.trim(); if(!target) return;
  $('#go').disabled = true; $('#result').innerHTML = '<div class="card muted">Scanning… (browser checks take a few seconds)</div>';
  try{
    const r = await fetch('/api/scans', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({target})});
    const d = await r.json();
    if(d.error){ $('#result').innerHTML = '<div class="card" style="color:var(--s1)">'+esc(d.error)+'</div>'; }
    else {
      $('#result').innerHTML = \`<div class="card"><span class="v \${d.verdict}">\${d.verdict}</span>
        <span class="muted">· \${d.findingCount} findings</span>
        <div style="margin-top:12px">\${d.findings.map(f=>\`<div class="f"><span class="sev \${f.severity}">\${f.severity}</span><div><div>\${esc(f.title)}</div><div class="muted" style="font-size:12.5px">\${esc(f.category)} · \${esc(f.fixHint)}</div></div></div>\`).join('')}</div>
        <div style="margin-top:12px"><a href="/api/scans/\${d.scanId}/report?lang=en" target="_blank">Open report (EN)</a> · <a href="/api/scans/\${d.scanId}/report?lang=ar" target="_blank">AR</a></div></div>\`;
    }
  }catch(e){ $('#result').innerHTML = '<div class="card" style="color:var(--s1)">'+esc(String(e))+'</div>'; }
  $('#go').disabled = false; load();
};
load();
</script></body></html>`;
