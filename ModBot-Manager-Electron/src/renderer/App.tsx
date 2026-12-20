import React, { useEffect, useMemo, useState } from 'react';
import type { BootstrapDto, LogEntry, ModInfo, Settings, StatusSnapshot } from '../shared/types';

type Page = 'dashboard' | 'server' | 'bots' | 'accounts' | 'chat' | 'behaviors' | 'mods' | 'logs';

const PAGES: { id: Page; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'server', label: 'Server' },
  { id: 'bots', label: 'Bots' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'chat', label: 'Chat' },
  { id: 'behaviors', label: 'Behaviors' },
  { id: 'mods', label: 'Mods' },
  { id: 'logs', label: 'Logs' },
];

function PageHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return <div className="page-head"><h2>{title}</h2>{right}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function App() {
  const [boot, setBoot] = useState<BootstrapDto | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<StatusSnapshot | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [mods, setMods] = useState<ModInfo[]>([]);
  const [page, setPage] = useState<Page>('dashboard');
  const [registerPw, setRegisterPw] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [chat, setChat] = useState('');
  const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const notify = (kind: 'info' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const b = await window.modbot.getBootstrap();
      if (!alive) return;
      setBoot(b); setSettings(b.settings); setStatus(b.status); setMods(b.mods);
    })();
    const offStatus = window.modbot.onStatus((s) => setStatus(s));
    const offLog = window.modbot.onLog((l) => setLogs((prev) => {
      const next = [...prev, l];
      return next.length > 4000 ? next.slice(next.length - 4000) : next;
    }));
    const offMods = window.modbot.onMods((m) => setMods(m));
    return () => { alive = false; offStatus(); offLog(); offMods(); };
  }, []);

  const safeSet = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => s ? { ...s, [key]: value } : s);
  };

  const save = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const v = await window.modbot.saveConfig(settings);
      notify(v.valid ? 'info' : 'error', v.valid ? 'Settings saved.' : `Settings saved with issues: ${[...v.errors, ...v.startup_errors].join(' ')}`);
    } catch (e: any) { notify('error', e?.message || String(e)); }
    setBusy(false);
  };

  const start = async () => {
    if (!settings) return;
    setBusy(true);
    const res = await window.modbot.startRun({ settings, register_password: registerPw, login_password: loginPw });
    if (!res.ok) notify('error', res.error || 'Failed to start.');
    else notify('info', 'Starting ModBot…');
    setBusy(false);
  };

  const stop = async () => { await window.modbot.stopAll(); notify('info', 'Stop requested.'); };
  const restart = async () => { await window.modbot.restart(); notify('info', 'Restart requested.'); };

  const sendChat = async () => {
    const res = await window.modbot.sendChat(chat);
    notify(res.ok ? 'info' : 'error', res.ok ? 'Chat sent to all bots.' : (res.error || 'Failed to send chat.'));
    if (res.ok) setChat('');
  };

  const generateNames = async () => {
    if (!settings) return;
    const names = await window.modbot.generateNames(settings.random_name_length, settings.bot_count, [...settings.names, ...settings.common_names]);
    setSettings({ ...settings, names });
    notify('info', `Generated ${names.length} names.`);
  };

  const scanMods = async () => { setBusy(true); await window.modbot.scanMods(); setBusy(false); notify('info', 'Mod scan finished.'); };
  const uploadMods = async () => {
    const paths = await window.modbot.pickModFiles();
    if (!paths.length) return;
    setBusy(true);
    const r = await window.modbot.uploadMods(paths);
    setBusy(false);
    notify('info', `Processed ${r.count} file(s).`);
  };

  const validationErrors = useMemo(() => {
    if (!status) return [];
    return [...status.startup_errors];
  }, [status]);

  return (
    <div className="app">
      <header className="topbar">
        <div><h1>ModBot Manager</h1><p className="muted tiny">{status?.message || 'Starting…'}</p></div>
        <div className="top-actions">
          <span className="mono tiny muted">{boot?.config_path}</span>
          <button onClick={save} disabled={!settings || busy}>Save settings</button>
        </div>
      </header>

      {toast && <div className={`toast ${toast.kind}`}>{toast.text}</div>}

      <div className="shell">
        <nav className="sidebar">
          {PAGES.map((p) => <button key={p.id} className={page === p.id ? 'active' : ''} onClick={() => setPage(p.id)}>{p.label}</button>)}
          {validationErrors.length > 0 && <p className="warning tiny">Startup issues: {validationErrors.length}</p>}
          {status?.behavior && !status.behavior.ready && <p className="warning tiny">{status.behavior.reason}</p>}
        </nav>

        <main className="pages">
          {page === 'dashboard' && settings && status && (
            <section className="page">
              <PageHeader title="Dashboard" right={<StatusPill status={status} />} />
              <div className="dashboard-grid">
                <div className="card">
                  <h3>Run controls</h3>
                  <div className="button-row"><button className="primary" onClick={start} disabled={busy || status.run_active || validationErrors.length > 0 || !status.behavior.ready}>Start</button><button onClick={stop} disabled={!status.run_active}>Stop All</button><button onClick={restart} disabled={!status.run_active}>Restart</button></div>
                  <p className="hint">{validationErrors.length ? validationErrors[0] : (status.behavior.ready ? 'Ready to run.' : status.behavior.reason)}</p>
                </div>
                <div className="card">
                  <h3>Live monitor</h3>
                  <table><thead><tr><th>Bot</th><th>State</th><th>Progress</th><th>Event</th><th>Error</th></tr></thead><tbody>
                    {status.rows.map((r) => <tr key={r.name}><td>{r.name}</td><td><span className={`badge ${r.state}`}>{r.state}</span></td><td>{Math.round(r.progress * 100)}%</td><td>{r.last_event}</td><td className="error-text">{r.error}</td></tr>)}
                  </tbody></table>
                </div>
              </div>
            </section>
          )}

          {page === 'server' && settings && (
            <section className="page">
              <PageHeader title="Server" />
              <div className="card narrow">
                <Field label="Server host"><input value={settings.host} onChange={(e) => safeSet('host', e.target.value)} placeholder="example.com or [::1]:25565" /></Field>
                <Field label="Port (blank = 25565)"><input type="number" value={settings.port ?? ''} onChange={(e) => safeSet('port', e.target.value === '' ? null : Number(e.target.value))} /></Field>
                <Field label="Minecraft version"><input value={settings.version} onChange={(e) => safeSet('version', e.target.value)} /></Field>
                <Field label="Server type"><select value={settings.server_type} onChange={(e) => safeSet('server_type', e.target.value as Settings['server_type'])}><option value="fabric">Fabric</option><option value="forge">Forge</option><option value="neoforge">NeoForge</option><option value="vanilla">Vanilla</option></select></Field>
                <Field label="ModBot folder"><input value={settings.modbot_dir} onChange={(e) => safeSet('modbot_dir', e.target.value)} /></Field>
              </div>
            </section>
          )}

          {page === 'bots' && settings && (
            <section className="page">
              <PageHeader title="Bots" />
              <div className="card">
                <div className="grid2">
                  <Field label="Bots"><input type="number" min={1} value={settings.bot_count} onChange={(e) => { const c = Number(e.target.value); setSettings({ ...settings, bot_count: c, max_bots: Math.max(settings.max_bots, c) }); }} /></Field>
                  <Field label="Max bots"><input type="number" min={1} value={settings.max_bots} onChange={(e) => safeSet('max_bots', Number(e.target.value))} /></Field>
                  <Field label="Run seconds"><input type="number" min={1} value={settings.run_seconds} onChange={(e) => safeSet('run_seconds', Number(e.target.value))} /></Field>
                  <Field label="Stagger (ms)"><input type="number" min={0} step={100} value={settings.stagger_ms} onChange={(e) => safeSet('stagger_ms', Number(e.target.value))} /></Field>
                </div>
                <button onClick={() => {
                  const count = Math.max(1, Math.floor(settings.bot_count));
                  const next = [...settings.names];
                  while (next.length < count) next.push(`Bot${next.length + 1}`);
                  setSettings({ ...settings, names: next.slice(0, count) });
                }}>Resize name list</button>
                <button onClick={generateNames}>Generate random names</button>
                <p className="muted tiny">{status?.name_preview}</p>
                <h3>Names</h3>
                <div className="names-grid">
                  {settings.names.map((n, i) => <input key={i} value={n} onChange={(e) => { const next = [...settings.names]; next[i] = e.target.value; setSettings({ ...settings, names: next }); }} />)}
                </div>
              </div>
            </section>
          )}

          {page === 'accounts' && settings && (
            <section className="page">
              <PageHeader title="Accounts" />
              <div className="card narrow">
                <label className="check"><input type="checkbox" checked={settings.auth_enabled} onChange={(e) => safeSet('auth_enabled', e.target.checked)} /><span>Require login/register</span></label>
                {settings.auth_enabled && <div className="grid2">
                  <Field label="Register password"><input type="password" value={registerPw} onChange={(e) => setRegisterPw(e.target.value)} /></Field>
                  <Field label="Login password"><input type="password" value={loginPw} onChange={(e) => setLoginPw(e.target.value)} /></Field>
                </div>}
                <p className="muted tiny">Passwords are held in memory only and never saved to config.</p>
              </div>
            </section>
          )}

          {page === 'chat' && (
            <section className="page">
              <PageHeader title="Chat" />
              <div className="card narrow">
                <Field label="Message to all bots"><textarea value={chat} maxLength={256} onChange={(e) => setChat(e.target.value)} rows={5} /></Field>
                <p className="muted tiny">{[...chat].length}/256 chars</p>
                <button className="primary" onClick={sendChat} disabled={!status?.run_active || chat.length === 0}>Send</button>
              </div>
            </section>
          )}

          {page === 'behaviors' && settings && (
            <section className="page">
              <PageHeader title="Behaviors" />
              <div className="card narrow">
                <p className="muted tiny">{status?.behavior.reason}</p>
                <label className="check"><input type="checkbox" disabled={!status?.behavior.ready} checked={settings.jump_enabled} onChange={(e) => safeSet('jump_enabled', e.target.checked)} /><span>Jump</span></label>
                <Field label="Jump interval (s)"><input type="number" min={1} value={settings.jump_interval_s} onChange={(e) => safeSet('jump_interval_s', Number(e.target.value))} /></Field>
                <label className="check"><input type="checkbox" disabled={!status?.behavior.ready} checked={settings.roam_enabled} onChange={(e) => safeSet('roam_enabled', e.target.checked)} /><span>Roam</span></label>
                <Field label="Roam radius"><input type="number" min={0} max={100} value={settings.roam_radius} onChange={(e) => safeSet('roam_radius', Number(e.target.value))} /></Field>
                <label className="check"><input type="checkbox" disabled={!status?.behavior.ready} checked={settings.greet_enabled} onChange={(e) => safeSet('greet_enabled', e.target.checked)} /><span>Greet</span></label>
                <Field label="Greeting"><input value={settings.greeting} onChange={(e) => safeSet('greeting', e.target.value)} /></Field>
              </div>
            </section>
          )}

          {page === 'mods' && (
            <section className="page">
              <PageHeader title="Mods" right={<div className="button-row"><button onClick={scanMods} disabled={busy}>Scan mods</button><button onClick={uploadMods} disabled={busy}>Upload jars</button></div>} />
              <div className="card">
                {mods.length === 0 ? <p className="muted">No mod report yet. Run a scan.</p> : <table><thead><tr><th>File</th><th>Loader</th><th>ID</th><th>Version</th></tr></thead><tbody>{mods.map((m, i) => <tr key={i}><td>{m.file}</td><td>{m.loader}</td><td>{m.id}</td><td>{m.version}</td></tr>)}</tbody></table>}
              </div>
            </section>
          )}

          {page === 'logs' && (
            <section className="page">
              <PageHeader title="Logs" right={<button onClick={() => setLogs([])}>Clear</button>} />
              <div className="card logs-card">
                {logs.length === 0 ? <p className="muted">No logs yet.</p> : logs.map((l) => <div key={l.id} className={`log-line ${l.level}`}><span className="log-time">{l.time}</span><span className="log-bot">[{l.bot}]</span><span>{l.text}</span></div>)}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: StatusSnapshot }) {
  return <div className={`status-pill ${status.state}`}><span className="dot" /><span>{status.status} • {status.elapsed} elapsed</span></div>;
}

export default App;
