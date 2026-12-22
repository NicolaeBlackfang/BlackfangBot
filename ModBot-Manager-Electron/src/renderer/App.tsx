import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotAction, BootstrapDto, LogEntry, ModInfo, Settings, StatusSnapshot } from '../shared/types';

type Page = 'dashboard' | 'server' | 'bots' | 'accounts' | 'chat' | 'behaviors' | 'mods' | 'logs' | 'safety' | 'profiles';
type IconName = 'grid' | 'server' | 'bots' | 'shield' | 'chat' | 'spark' | 'mods' | 'logs' | 'play' | 'stop' | 'restart' | 'save' | 'refresh' | 'upload' | 'send' | 'copy' | 'download' | 'search' | 'check' | 'close' | 'eye' | 'eyeOff' | 'clock' | 'bolt' | 'warning' | 'info' | 'dice' | 'chevron' | 'trash' | 'link' | 'pause' | 'plug' | 'bookmark' | 'radar';
type ToastKind = 'info' | 'success' | 'warn' | 'error';

interface Toast { id: number; kind: ToastKind; text: string }

const NAV: { id: Page; label: string; icon: IconName }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
  { id: 'server', label: 'Server', icon: 'server' },
  { id: 'bots', label: 'Bots', icon: 'bots' },
  { id: 'accounts', label: 'Accounts', icon: 'shield' },
  { id: 'chat', label: 'Chat', icon: 'chat' },
  { id: 'behaviors', label: 'Behaviors', icon: 'spark' },
  { id: 'mods', label: 'Mods', icon: 'mods' },
  { id: 'safety', label: 'Safety & test', icon: 'radar' },
  { id: 'profiles', label: 'Profiles', icon: 'bookmark' },
  { id: 'logs', label: 'Logs', icon: 'logs' },
];

const ICONS: Record<IconName, React.ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  server: <><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="7" cy="17" r="1" fill="currentColor" stroke="none"/></>,
  bots: <><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V5"/><circle cx="12" cy="3.5" r="1.2"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/><path d="M9 18h6"/></>,
  shield: <><path d="M12 3l7 3v5c0 4.4-3 8.2-7 10-4-1.8-7-5.6-7-10V6z"/><path d="M9 12l2 2 4-4"/></>,
  chat: <><path d="M20 15a3 3 0 0 1-3 3H9l-5 3v-6a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z"/><path d="M8 10h8M8 13h5"/></>,
  spark: <><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z"/></>,
  mods: <><path d="M4 7l8-4 8 4-8 4z"/><path d="M4 7v10l8 4 8-4V7"/><path d="M12 11v10"/></>,
  logs: <><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></>,
  play: <><path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/></>,
  stop: <><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></>,
  restart: <><path d="M20 11a8 8 0 1 0-2.3 6.2"/><path d="M20 5v6h-6"/></>,
  save: <><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v6h8V4M8 20v-6h8v6"/></>,
  refresh: <><path d="M20 11a8 8 0 1 0-2.3 6.2"/><path d="M20 5v6h-6"/></>,
  upload: <><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 16v3h16v-3"/></>,
  send: <><path d="M21 3L3 10l7 3 3 7z"/><path d="M10 13l11-10"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  download: <><path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M4 20h16"/></>,
  search: <><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></>,
  check: <><path d="M5 12l4 4 10-10"/></>,
  close: <><path d="M6 6l12 12M18 6L6 18"/></>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></>,
  eyeOff: <><path d="M3 3l18 18"/><path d="M10.6 6.2A10.8 10.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.4 3.8M6.6 8.4C4 10 2 12 2 12s3.5 6 10 6a10 10 0 0 0 3.3-.5"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  bolt: <><path d="M13 2L5 13h6l-1 9 9-12h-6z"/></>,
  warning: <><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></>,
  dice: <><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1" fill="currentColor" stroke="none"/></>,
  chevron: <><path d="M9 6l6 6-6 6"/></>,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></>,
  link: <><path d="M9 15l6-6"/><path d="M10 6l2-2a4 4 0 0 1 6 6l-2 2M14 18l-2 2a4 4 0 0 1-6-6l2-2"/></>,
  pause: <><rect x="7" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="3.5" height="14" rx="1" fill="currentColor" stroke="none"/></>,
  plug: <><path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6z"/><path d="M12 17v4"/></>,
  bookmark: <><path d="M6 4h12v17l-6-4-6 4z"/></>,
  radar: <><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/></>,
};

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>;
}

// Pixel-monogram mark matching assets/modbot-manager.svg.
function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" shapeRendering="crispEdges" aria-hidden="true" className="brand-mark">
      <path d="M10 2H54L62 10V54L54 62H10L2 54V10Z" fill="#16191d" stroke="#3a414c" strokeWidth="2" />
      <g fill="#e7e9ec">
        <rect x="7" y="7" width="10" height="10" /><rect x="47" y="7" width="10" height="10" />
        <rect x="7" y="19" width="10" height="10" /><rect x="19" y="19" width="10" height="10" />
        <rect x="35" y="19" width="10" height="10" /><rect x="47" y="19" width="10" height="10" />
        <rect x="7" y="31" width="10" height="10" /><rect x="47" y="31" width="10" height="10" />
        <rect x="7" y="43" width="10" height="10" /><rect x="47" y="43" width="10" height="10" />
      </g>
      <rect x="27" y="31" width="10" height="10" fill="#e2a03f" />
    </svg>
  );
}

function parseDuration(value: string): number {
  const m = value.match(/(\d+)m\s*(\d+)s/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

export default function App() {
  const [boot, setBoot] = useState<BootstrapDto | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<StatusSnapshot | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [mods, setMods] = useState<ModInfo[]>([]);
  const [page, setPage] = useState<Page>('dashboard');
  const [registerPw, setRegisterPw] = useState('');
  const [loginPw, setLoginPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [chat, setChat] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(new Date());
  const [logQuery, setLogQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [modQuery, setModQuery] = useState('');
  const [profileName, setProfileName] = useState('');
  const [hostConsent, setHostConsent] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const toastId = useRef(1);

  const notify = useCallback((kind: ToastKind, text: string) => {
    const id = toastId.current++;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const b = await window.modbot.getBootstrap();
        if (!alive) return;
        setBoot(b); setSettings(b.settings); setStatus(b.status); setMods(b.mods);
      } catch (e: any) {
        if (alive) notify('error', e?.message || 'Could not load ModBot Manager.');
      }
    })();
    const offStatus = window.modbot.onStatus(setStatus);
    const offLog = window.modbot.onLog((entry) => setLogs((prev) => [...prev, entry].slice(-4000)));
    const offMods = window.modbot.onMods(setMods);
    const offToast = window.modbot.onToast((t) => notify(t.kind as ToastKind, t.text));
    return () => { alive = false; offStatus(); offLog(); offMods(); offToast(); };
  }, [notify]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (autoScroll && page === 'logs' && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [logs, autoScroll, page]);

  const run = useCallback(async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); }
    catch (e: any) { notify('error', `${label}: ${e?.message || String(e)}`); }
    finally { setBusy(false); }
  }, [notify]);

  const safeSet = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => (s ? { ...s, [key]: value } : s));
  };

  const save = () => run('Save', async () => {
    if (!settings) return;
    const v = await window.modbot.saveConfig(settings);
    const issues = [...v.errors, ...v.startup_errors];
    notify(issues.length ? 'warn' : 'success', issues.length ? `Saved with ${issues.length} issue(s): ${issues[0]}` : 'Settings saved securely.');
  });

  const start = (skipPreflight = false) => run('Start', async () => {
    if (!settings) return;
    const res = await window.modbot.startRun({ settings, register_password: registerPw, login_password: loginPw, skip_preflight: skipPreflight });
    if (res.ok) { notify('success', 'Fleet starting…'); setPage('dashboard'); }
    else notify('error', res.error || 'Could not start the run.');
  });

  const checkServer = () => run('Preflight', async () => {
    if (!settings) return;
    const res = await window.modbot.preflight(settings);
    notify(res.ok ? 'success' : 'warn', res.ok ? `Server reachable: ${res.host}:${res.port}` : (res.errors[0] || 'Preflight failed.'));
  });

  const selfTest = () => run('Self-test', async () => {
    const res = await window.modbot.runSelfTest();
    notify(res.ok ? 'success' : 'error', res.summary || res.error || 'Self-test finished.');
  });

  const botAction = (name: string, action: BotAction) => run(action, async () => {
    const res = await window.modbot.botAction(name, action);
    if (!res.ok) notify('error', res.error || 'Action failed.');
  });

  const saveProfile = () => run('Profile', async () => {
    if (!settings) return;
    const name = profileName.trim();
    if (!name) { notify('warn', 'Enter a profile name first.'); return; }
    await window.modbot.saveProfile(name, settings);
    setProfileName('');
    notify('success', `Profile "${name}" saved (settings only).`);
  });

  const stop = () => run('Stop', async () => {
    await window.modbot.stopAll();
    notify('info', 'Stop requested.');
  });

  const restart = () => run('Restart', async () => {
    await window.modbot.restart();
    notify('info', 'Restarting fleet…');
  });

  const sendChat = () => {
    if (!chat.trim()) return;
    void run('Chat', async () => {
      const res = await window.modbot.sendChat(chat);
      if (res.ok) { setChat(''); notify('success', 'Message sent to all bots.'); }
      else notify('error', res.error || 'Chat failed.');
    });
  };

  const generateNames = () => run('Names', async () => {
    if (!settings) return;
    const names = await window.modbot.generateNames(settings.random_name_length, settings.bot_count, [...settings.names, ...settings.common_names]);
    setSettings({ ...settings, names });
    notify('success', `Generated ${names.length} fresh names.`);
  });

  const scanMods = () => run('Scan', async () => {
    await window.modbot.scanMods();
    notify('success', 'Mod folder scanned.');
  });

  const uploadMods = () => run('Upload', async () => {
    const paths = await window.modbot.pickModFiles();
    if (!paths.length) return;
    const r = await window.modbot.uploadMods(paths);
    notify('success', `Processed ${r.count} file(s).`);
  });

  const validationErrors = useMemo(() => status ? [...status.startup_errors] : [], [status]);
  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return logs.filter((l) =>
      (levelFilter === 'all' || l.level === levelFilter) &&
      (sourceFilter === 'all' || l.source === sourceFilter) &&
      (!q || l.text.toLowerCase().includes(q) || l.bot.toLowerCase().includes(q) || l.source.includes(q))
    );
  }, [logs, levelFilter, sourceFilter, logQuery]);
  const levelCounts = useMemo(() => ({
    all: logs.length,
    info: logs.filter((l) => l.level === 'info').length,
    warn: logs.filter((l) => l.level === 'warn').length,
    error: logs.filter((l) => l.level === 'error').length,
  }), [logs]);
  const sources = useMemo(() => ['all', ...Array.from(new Set(logs.map((l) => l.source)))], [logs]);
  const filteredMods = useMemo(() => {
    const q = modQuery.trim().toLowerCase();
    return mods.filter((m) => !q || [m.file, m.id, m.name, m.loader, m.version].some((v) => v.toLowerCase().includes(q)));
  }, [mods, modQuery]);
  const elapsed = parseDuration(status?.elapsed || '');
  const remaining = parseDuration(status?.remaining || '');
  const runProgress = elapsed + remaining > 0 ? elapsed / (elapsed + remaining) : 0;
  const state = status?.state || 'idle';
  const stateLabel = state.charAt(0).toUpperCase() + state.slice(1);
  const activeBots = status?.rows.filter((r) => r.state === 'playing' || r.state === 'connected').length ?? 0;
  const currentBase = (settings?.host || '').trim().toLowerCase().replace(/:\d+$/, '');
  const authorizedHosts = status?.authorized_hosts ?? [];
  const isAuthorized = !!settings && (!currentBase || ['localhost', '127.0.0.1', '[::1]', '::1'].includes(currentBase) || authorizedHosts.some((h) => h.toLowerCase() === currentBase || h.toLowerCase() === settings.host.trim().toLowerCase()));
  const preflight = status?.preflight;
  const preflightMatches = !!preflight && !!settings && preflight.host.toLowerCase() === currentBase && (settings.port ?? 25565) === preflight.port;
  const canStart = !!status && !status.run_active && validationErrors.length === 0 && !!status.behavior.ready && isAuthorized && !busy;

  const copyLogs = async () => {
    try { await navigator.clipboard.writeText(filteredLogs.map((l) => `${l.time} [${l.source}/${l.bot}] ${l.text}`).join('\n')); notify('success', 'Logs copied.'); }
    catch { notify('error', 'Clipboard unavailable.'); }
  };
  const exportLogs = () => {
    const blob = new Blob([filteredLogs.map((l) => `${l.time} [${l.source}/${l.bot}] ${l.text}`).join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `modbot-logs-${Date.now()}.log`; a.click();
    URL.revokeObjectURL(url);
  };

  if (!boot || !settings || !status) {
    return <div className="boot-screen"><BrandMark size={48} /><h1>ModBot Manager</h1><p>Preparing workspace…</p><div className="boot-bar"><span /></div></div>;
  }

  const navGroups: { label: string; items: typeof NAV }[] = [
    { label: 'Workspace', items: NAV.slice(0, 6) },
    { label: 'System', items: NAV.slice(6) },
  ];

  return (
    <div className={`app state-${state}`}>
      <aside className="sidebar">
        <div className="brand"><BrandMark size={28} /><div className="brand-copy"><strong>ModBot</strong><span>MANAGER</span></div></div>
        <div className="nav-groups">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-label">{group.label}</div>
              <nav>
                {group.items.map((item) => (
                  <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => setPage(item.id)}>
                    <Icon name={item.icon} size={15} /><span>{item.label}</span>
                    {item.id === 'logs' && levelCounts.error > 0 && <em className="nav-badge">{levelCounts.error}</em>}
                    {item.id === 'bots' && activeBots > 0 && <em className="nav-badge soft">{activeBots}</em>}
                  </button>
                ))}
              </nav>
            </div>
          ))}
        </div>
        <div className="sidebar-footer">
          <div className={`health ${status.behavior.ready ? 'ok' : 'pending'}`}><span className="health-dot" /><div><strong>{status.behavior.ready ? 'System ready' : 'Checking ModBot'}</strong><small>{status.behavior.ready ? 'Offline tests passed' : 'Running offline tests'}</small></div></div>
          <button className="btn ghost wide" onClick={save} disabled={busy}><Icon name="save" size={14} /> Save settings</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{page === 'dashboard' ? 'Fleet overview' : NAV.find((n) => n.id === page)?.label}</h1>
            <span className="crumb">modbot / {page}</span>
          </div>
          <div className="topbar-right">
            <div className="readout host" title={settings.host}><b>Host</b><span>{settings.host || '—'}</span></div>
            <div className="readout clock"><span>{clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
            <div className={`state-chip ${state}`}><span className="pulse-dot" />{stateLabel}</div>
            <button className="icon-btn" title="Save settings" onClick={save} disabled={busy}><Icon name="save" size={15} /></button>
          </div>
        </header>

        <div className="toast-stack">
          {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}><Icon name={t.kind === 'error' ? 'warning' : t.kind === 'warn' ? 'info' : 'check'} size={15} /><span>{t.text}</span><button onClick={() => setToasts((p) => p.filter((x) => x.id !== t.id))}><Icon name="close" size={12} /></button></div>)}
        </div>

        <main className="content">
          {page === 'dashboard' && (
            <div className="page">
              <section className="card control-strip">
                <div className="control-row">
                  <button className="btn primary" onClick={() => start(false)} disabled={!canStart}><Icon name="play" size={14} /> Start fleet</button>
                  <button className="btn" onClick={checkServer} disabled={busy}><Icon name="radar" size={14} /> Check server</button>
                  {preflightMatches && !preflight?.ok && isAuthorized && <button className="btn ghost" onClick={() => start(true)} disabled={!canStart}><Icon name="bolt" size={14} /> Start anyway</button>}
                  <button className="btn" onClick={stop} disabled={!status.run_active || busy}><Icon name="stop" size={13} /> Stop</button>
                  <button className="btn" onClick={restart} disabled={!status.run_active || busy}><Icon name="restart" size={14} /> Restart</button>
                  <div className="spacer" />
                  <div className="session-inline">
                    <span><strong>{status.elapsed}</strong> elapsed</span>
                    <div className="progress-track"><span style={{ width: `${Math.round(runProgress * 100)}%` }} /></div>
                    <span><strong>{status.remaining}</strong> left</span>
                  </div>
                </div>
                {validationErrors.length > 0 && <div className="notice error"><Icon name="warning" size={14} /><span>{validationErrors[0]}</span></div>}
                {!isAuthorized && <div className="notice"><Icon name="shield" size={14} /><span>This server is not authorized. Confirm permission on the Safety &amp; test page before starting.</span></div>}
                {preflightMatches && !preflight?.ok && <div className="notice error"><Icon name="warning" size={14} /><span>Preflight blocked: {preflight?.errors.join(' ')}</span></div>}
              </section>

              <div className="metrics">
                <div className="metric"><span className="mini-label">Bots active</span><strong>{activeBots}/{status.rows.length}</strong><small>{status.run_active ? 'in play' : 'standby'}</small></div>
                <div className="metric"><span className="mini-label">Mods detected</span><strong>{status.mods_count}</strong><small>from last scan</small></div>
                <div className="metric"><span className="mini-label">Session</span><strong>{status.elapsed}</strong><small>{status.run_active ? 'running' : 'not started'}</small></div>
                <div className="metric"><span className="mini-label">Behaviors</span><strong>{status.behavior.ready ? 'Ready' : 'Busy'}</strong><small>{status.behavior.ready ? 'tests passed' : 'checking'}</small></div>
              </div>

              <div className="workspace">
                <section className="card panel">
                  <div className="panel-head"><h3>Bot fleet</h3><span className="head-meta">{status.rows.length} configured</span></div>
                  <div className="fleet-table-wrap">
                    <table>
                      <colgroup><col style={{ width: '26%' }} /><col style={{ width: '19%' }} /><col style={{ width: '31%' }} /><col style={{ width: '10%' }} /><col style={{ width: '14%' }} /></colgroup>
                      <thead><tr><th>Name</th><th>State</th><th>Last event</th><th>Progress</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
                      <tbody>
                        {status.rows.map((r) => <FleetRow key={r.name} row={r} active={status.run_active} onAction={botAction} />)}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section className="card panel">
                  <div className="panel-head"><h3>Activity</h3><button className="link-btn" onClick={() => setPage('logs')}>Open logs <Icon name="chevron" size={12} /></button></div>
                  <div className="event-list">
                    {logs.slice(-8).reverse().map((l) => <div key={l.id} className={`event-row ${l.level}`}><time>{l.time}</time><b>{l.bot}</b><span title={l.text}>{l.text}</span></div>)}
                    {logs.length === 0 && <div className="empty-state"><span>No events yet.</span></div>}
                  </div>
                  <div className="section-title">Run configuration</div>
                  <div className="meta-list">
                    <div className="meta-cell"><span className="mini-label">Host</span><strong title={settings.host}>{settings.host || '—'}</strong></div>
                    <div className="meta-cell"><span className="mini-label">Version</span><strong>{settings.version || '—'}</strong></div>
                    <div className="meta-cell"><span className="mini-label">Loader</span><strong>{settings.server_type}</strong></div>
                    <div className="meta-cell"><span className="mini-label">Bots</span><strong>{settings.bot_count} / max {settings.max_bots}</strong></div>
                    <div className="meta-cell"><span className="mini-label">Duration</span><strong>{settings.run_seconds}s</strong></div>
                    <div className="meta-cell"><span className="mini-label">Stagger</span><strong>{settings.stagger_ms} ms</strong></div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {page === 'server' && (
            <div className="page narrow-page">
              <PageBar label="Connection" title="Server" description="Where and how your bots connect." />
              <section className="card form-card">
                <div className="form-grid">
                  <TextField label="Server host" value={settings.host} onChange={(v) => safeSet('host', v)} placeholder="play.example.com or [::1]:25565" hint="Only use servers you own or have permission to test." />
                  <NumberField label="Port" value={settings.port} onChange={(v) => safeSet('port', v)} min={1} max={65535} placeholder="25565 (default)" />
                  <TextField label="Minecraft version" value={settings.version} onChange={(v) => safeSet('version', v)} placeholder="26.1.2" />
                  <div className="field"><span>Loader</span><Segmented value={settings.server_type} options={[['fabric', 'Fabric'], ['forge', 'Forge'], ['neoforge', 'NeoForge'], ['vanilla', 'Vanilla']]} onChange={(v) => safeSet('server_type', v as Settings['server_type'])} /></div>
                  <TextField label="ModBot folder" value={settings.modbot_dir} onChange={(v) => safeSet('modbot_dir', v)} mono />
                  <TextField label="Mods folder" value={settings.mods_dir} onChange={(v) => safeSet('mods_dir', v)} mono hint="Read metadata only — jars are never loaded by bots." />
                </div>
                <ValidationBanner errors={[...validationErrors, ...(status.error ? [status.error] : [])]} ready={status.behavior.ready} behaviorReason={status.behavior.reason} />
              </section>
            </div>
          )}

          {page === 'bots' && (
            <div className="page narrow-page">
              <PageBar label="Fleet" title="Bots" description="Name, size, and pace your test fleet." />
              <section className="card form-card">
                <div className="form-grid">
                  <NumberField label="Bots in run" value={settings.bot_count} onChange={(v) => setSettings({ ...settings, bot_count: v, max_bots: Math.max(settings.max_bots, v), names: resizeNames(settings.names, v, settings.random_name_length) })} min={1} max={200} />
                  <NumberField label="Max bots" value={settings.max_bots} onChange={(v) => safeSet('max_bots', v)} min={1} max={200} />
                  <NumberField label="Run duration (seconds)" value={settings.run_seconds} onChange={(v) => safeSet('run_seconds', v)} min={1} max={86400} />
                  <NumberField label="Stagger (ms)" value={settings.stagger_ms} onChange={(v) => safeSet('stagger_ms', v)} min={0} step={100} max={60000} hint="Delay between each bot joining." />
                </div>
                <div className="divider" />
                <div className="row-between"><div><span className="mini-label">Identities</span><h3>Bot names</h3></div><div className="button-row"><button className="btn" onClick={generateNames} disabled={busy}><Icon name="dice" size={14} /> Generate</button><button className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(settings.names.join('\n')); notify('success', 'Names copied.'); }}><Icon name="copy" size={13} /> Copy</button></div></div>
                <div className="name-list">
                  {settings.names.map((name, i) => <div className="name-chip" key={`${name}-${i}`}><span className="avatar">{name.slice(0, 2).toUpperCase()}</span><input value={name} onChange={(e) => { const next = [...settings.names]; next[i] = e.target.value; setSettings({ ...settings, names: next }); }} /><button title="Remove" onClick={() => { if (settings.names.length > 1) setSettings({ ...settings, names: settings.names.filter((_, idx) => idx !== i), bot_count: Math.max(1, settings.names.length - 1) }); }}><Icon name="close" size={12} /></button></div>)}
                </div>
              </section>
              <section className="card form-card">
                <div className="row-between"><div><span className="mini-label">Recovery</span><h3>Fleet health</h3></div><span className="muted small">Control individual bots from the dashboard</span></div>
                <div className="toggle-stack">
                  <ToggleCard title="Auto-reconnect" description="Retry transient disconnects with backoff; quarantine bots after repeated or fatal kicks." checked={settings.auto_reconnect} onChange={(v) => safeSet('auto_reconnect', v)} icon="restart">
                    <div className="form-grid">
                      <NumberField label="Max attempts" value={settings.max_reconnect_attempts} onChange={(v) => safeSet('max_reconnect_attempts', v)} min={0} max={10} hint="0 disables retries." />
                      <NumberField label="Base delay (ms)" value={settings.reconnect_delay_ms} onChange={(v) => safeSet('reconnect_delay_ms', v)} min={200} max={30000} step={200} hint="Backoff grows with each attempt." />
                    </div>
                  </ToggleCard>
                  <ToggleCard title="Auto-stop on failures" description="Stop the whole run if too many bots fail within 30 seconds." checked={settings.auto_stop_enabled} onChange={(v) => safeSet('auto_stop_enabled', v)} icon="warning">
                    <NumberField label="Failure threshold (%)" value={settings.auto_stop_threshold} onChange={(v) => safeSet('auto_stop_threshold', v)} min={10} max={100} step={5} hint="Percent of configured bots that must fail in 30s." />
                  </ToggleCard>
                </div>
              </section>
            </div>
          )}

          {page === 'accounts' && (
            <div className="page narrow-page">
              <PageBar label="Security" title="Accounts" description="Authentication is handled in memory, never stored." />
              <section className="card form-card">
                <ToggleCard title="Require login / register" description="Send /register and /login when the server asks." checked={settings.auth_enabled} onChange={(v) => safeSet('auth_enabled', v)} icon="shield" />
                {settings.auth_enabled && <div className="form-grid" style={{ marginTop: 14 }}>
                  <PasswordField label="Register password" value={registerPw} onChange={setRegisterPw} show={showPw} />
                  <PasswordField label="Login password" value={loginPw} onChange={setLoginPw} show={showPw} />
                </div>}
                <div className="security-note"><Icon name="check" size={16} /><div><strong>Private by design</strong><p>Passwords stay in this process, are masked in logs, and are never written to your config file.</p></div><button className="btn ghost small" onClick={() => setShowPw((v) => !v)}><Icon name={showPw ? 'eyeOff' : 'eye'} size={13} /> {showPw ? 'Hide' : 'Reveal'}</button></div>
              </section>
            </div>
          )}

          {page === 'chat' && (
            <div className="page narrow-page">
              <PageBar label="Communication" title="Chat" description="Send a message to every connected bot." />
              <section className="card form-card">
                <div className="composer">
                  <textarea value={chat} maxLength={256} onChange={(e) => setChat(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') sendChat(); }} placeholder="Type a message…  Ctrl+Enter to send" rows={4} />
                  <div className="composer-foot"><span className={`char-count ${[...chat].length > 220 ? 'hot' : ''}`}>{[...chat].length}/256</span><button className="btn primary" onClick={sendChat} disabled={!status.run_active || !chat.trim() || busy}><Icon name="send" size={14} /> Send to all</button></div>
                </div>
                <div className="quick-phrases"><span className="muted small">Quick phrases</span>{['Hello!', 'Testing connection', 'GG'].map((p) => <button key={p} className="chip-btn" onClick={() => setChat(p)}>{p}</button>)}</div>
                {!status.run_active && <div className="notice"><Icon name="info" size={14} /><span>Start a run before sending chat messages.</span></div>}
              </section>
              <section className="card panel"><div className="panel-head"><h3>Recent chat</h3><span className="head-meta">transcript</span></div><div className="chat-feed">{logs.filter((l) => /chat/i.test(l.text)).slice(-12).reverse().map((l) => <div key={l.id} className="chat-line"><span className="log-bot">[{l.bot}]</span><span>{l.text.replace(/^.*chat\s*(?:\[.*?\]\s*)?:?\s*/i, '')}</span><time>{l.time}</time></div>)}{!logs.some((l) => /chat/i.test(l.text)) && <p className="muted small">No chat traffic yet.</p>}</div></section>
            </div>
          )}

          {page === 'behaviors' && (
            <div className="page narrow-page">
              <PageBar label="Automation" title="Behaviors" description="Own-position and own-chat actions only. No combat or targeting." />
              <div className={`readiness ${status.behavior.ready ? 'ok' : 'pending'}`}><Icon name={status.behavior.ready ? 'check' : 'clock'} size={15} /><span>{status.behavior.reason}</span></div>
              <div className="behavior-grid">
                <BehaviorCard icon="bolt" title="Jump" description="Periodic jumps at your bot's own position." checked={settings.jump_enabled} disabled={!status.behavior.ready} onChange={(v) => safeSet('jump_enabled', v)}><NumberField label="Interval (seconds)" value={settings.jump_interval_s} onChange={(v) => safeSet('jump_interval_s', v)} min={1} max={3600} /></BehaviorCard>
                <BehaviorCard icon="grid" title="Roam" description="Bounded movement around spawn." checked={settings.roam_enabled} disabled={!status.behavior.ready} onChange={(v) => safeSet('roam_enabled', v)}><NumberField label="Radius (blocks)" value={settings.roam_radius} onChange={(v) => safeSet('roam_radius', v)} min={0} max={100} /></BehaviorCard>
                <BehaviorCard icon="chat" title="Greet" description="Say hello when your bot logs in." checked={settings.greet_enabled} disabled={!status.behavior.ready} onChange={(v) => safeSet('greet_enabled', v)}><TextField label="Greeting" value={settings.greeting} onChange={(v) => safeSet('greeting', v)} placeholder="Hello from ModBot!" /></BehaviorCard>
              </div>
            </div>
          )}

          {page === 'mods' && (
            <div className="page">
              <PageBar label="Handshake" title="Mods" description="Metadata is read from jars; bots never load the mods themselves." action={<div className="button-row"><button className="btn" onClick={scanMods} disabled={busy || status.scan_in_flight}><Icon name="refresh" size={14} /> Scan folder</button><button className="btn primary" onClick={uploadMods} disabled={busy || status.upload_in_flight}><Icon name="upload" size={14} /> Upload jars</button></div>} />
              <section className="card panel">
                <div className="table-toolbar"><div className="search"><Icon name="search" size={14} /><input value={modQuery} onChange={(e) => setModQuery(e.target.value)} placeholder="Search mods…" /></div><span className="muted small">{filteredMods.length} shown / {mods.length} total</span></div>
                <div className="table-scroll">
                  <table>
                    <colgroup><col style={{ width: '28%' }} /><col style={{ width: '28%' }} /><col style={{ width: '18%' }} /><col style={{ width: '12%' }} /><col style={{ width: '14%' }} /></colgroup>
                    <thead><tr><th>File</th><th>Mod</th><th>ID</th><th>Loader</th><th>Version</th></tr></thead>
                    <tbody>{filteredMods.map((m, i) => <tr key={`${m.file}-${i}`}><td className="mono" title={m.file}>{m.file}</td><td title={m.name}>{m.name || '—'}</td><td className="mono" title={m.id}>{m.id || '—'}</td><td><span className={`tag ${m.loader}`}>{m.loader || 'unknown'}</span></td><td>{m.version || '—'}</td></tr>)}</tbody>
                  </table>
                  {filteredMods.length === 0 && <div className="empty-state"><Icon name="mods" size={28} /><strong>No mod report yet</strong><span>Scan your mods folder to build handshake metadata.</span></div>}
                </div>
              </section>
            </div>
          )}

          {page === 'safety' && (
            <div className="page">
              <PageBar label="Authorization" title="Safety &amp; test" description="Confirm permission, preflight the target, and verify ModBot on loopback." />
              <div className="safety-grid">
                <section className="card panel">
                  <div className="panel-head"><h3>Authorized targets</h3><span className="head-meta">{authorizedHosts.length} saved</span></div>
                  <p className="muted small">Loopback addresses are always allowed. Remote servers must be authorized once before connecting.</p>
                  <div className="target-list">
                    {authorizedHosts.map((h) => <div key={h} className="target-row"><Icon name="shield" size={14} /><span className="mono" title={h}>{h}</span><button className="icon-btn" title="Revoke authorization" onClick={() => run('Revoke', () => window.modbot.revokeHost(h))}><Icon name="trash" size={13} /></button></div>)}
                    {authorizedHosts.length === 0 && <p className="muted small">No remote targets authorized yet.</p>}
                  </div>
                  <div className="consent-box">
                    <label className="check-line"><input type="checkbox" checked={hostConsent} onChange={(e) => setHostConsent(e.target.checked)} /><span>I own <strong>{settings.host || 'this server'}</strong> or have explicit permission to test it.</span></label>
                    <button className="btn primary small" disabled={!hostConsent || !settings.host.trim() || busy} onClick={() => run('Authorize', async () => {
                      const list = await window.modbot.authorizeHost(settings.host);
                      setHostConsent(false);
                      notify('success', `Authorized. ${list.length} target(s) saved.`);
                    })}><Icon name="check" size={13} /> Authorize server</button>
                  </div>
                </section>

                <section className="card panel">
                  <div className="panel-head"><h3>Server preflight</h3><button className="btn small" onClick={checkServer} disabled={busy}><Icon name="radar" size={13} /> Check server</button></div>
                  {!preflight && <p className="muted small">Run a read-only ping to check reachability, version, and MOTD before starting. No password is used.</p>}
                  {preflight && <div className={`preflight-result ${preflight.ok ? 'ok' : 'blocked'}`}>
                    <div className="preflight-status"><Icon name={preflight.ok ? 'check' : 'warning'} size={17} /><strong>{preflight.ok ? 'Ready to connect' : 'Blocked'}</strong><span className="mono" title={`${preflight.host}:${preflight.port}`}>{preflight.host}:{preflight.port}</span></div>
                    <div className="preflight-meta">
                      {preflight.latency_ms !== undefined && <span><b>Latency</b> {preflight.latency_ms} ms</span>}
                      {preflight.version && <span><b>Version</b> {preflight.version}</span>}
                      {preflight.protocol && <span><b>Protocol</b> {preflight.protocol}</span>}
                      {preflight.players && <span><b>Players</b> {preflight.players.online}/{preflight.players.max}</span>}
                    </div>
                    {preflight.motd && <p className="preflight-motd">{preflight.motd}</p>}
                    {preflight.errors.map((e, i) => <div key={`e${i}`} className="alert-line error"><Icon name="warning" size={13} />{e}</div>)}
                    {preflight.warnings.map((w, i) => <div key={`w${i}`} className="alert-line warn"><Icon name="info" size={13} />{w}</div>)}
                  </div>}
                </section>

                <section className="card panel wide">
                  <div className="panel-head"><h3>Local self-test</h3><button className="btn primary small" onClick={selfTest} disabled={busy || status.self_test?.running}><Icon name="bolt" size={13} /> {status.self_test?.running ? 'Running…' : 'Run self-test'}</button></div>
                  <p className="muted small">Starts a temporary offline server on 127.0.0.1 and checks login, spawn, jump/roam/greet behaviors, chat control, and clean shutdown. Never contacts a remote server or reads your password.</p>
                  {status.self_test && <div className="selftest">
                    <div className={`selftest-summary ${status.self_test.running ? 'pending' : status.self_test.ok ? 'ok' : 'blocked'}`}>
                      <Icon name={status.self_test.running ? 'clock' : status.self_test.ok ? 'check' : 'warning'} size={15} />
                      <span>{status.self_test.running ? 'Running local checks…' : status.self_test.summary || status.self_test.error || 'Finished.'}</span>
                      {status.self_test.duration_ms !== undefined && <em>{status.self_test.duration_ms} ms</em>}
                    </div>
                    <div className="step-list">{status.self_test.steps.map((s, i) => <div key={i} className={`step ${s.ok ? 'ok' : 'fail'}`}><Icon name={s.ok ? 'check' : 'close'} size={13} /><div><strong>{s.name}</strong><small>{s.detail}</small></div></div>)}</div>
                  </div>}
                </section>
              </div>
            </div>
          )}

          {page === 'profiles' && (
            <div className="page narrow-page">
              <PageBar label="Presets" title="Run profiles" description="Save and switch setups. Passwords are never included." />
              <section className="card form-card">
                <div className="row-between"><div><span className="mini-label">Save current</span><h3>New profile</h3></div></div>
                <div className="inline-form"><input value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="Profile name (e.g. Test server 20 bots)" maxLength={60} onKeyDown={(e) => { if (e.key === 'Enter') saveProfile(); }} /><button className="btn primary" onClick={saveProfile} disabled={busy || !profileName.trim()}><Icon name="save" size={14} /> Save profile</button></div>
                <p className="muted small">Stores host, version, bot count, names, recovery, and behaviors — never passwords.</p>
              </section>
              <section className="card panel">
                <div className="panel-head"><h3>Saved profiles</h3><span className="head-meta">{status.profiles.length} stored</span></div>
                <div className="profile-list">
                  {status.profiles.map((p) => <div key={p.id} className="profile-row">
                    <div className="profile-icon"><Icon name="bookmark" size={15} /></div>
                    <div className="profile-copy"><strong>{p.name}</strong><small className="mono" title={`${p.settings.host} • ${p.settings.names.length} bots • ${p.settings.version} • ${p.settings.server_type}`}>{p.settings.host} • {p.settings.names.length} bots • {p.settings.version} • {p.settings.server_type}</small><small>Updated {new Date(p.updated_at).toLocaleString()}</small></div>
                    <div className="button-row"><button className="btn small" onClick={() => run('Apply profile', async () => { const s = await window.modbot.applyProfile(p.id); setSettings(s); notify('success', `Loaded "${p.name}".`); })}><Icon name="check" size={13} /> Load</button><button className="icon-btn" title="Delete profile" onClick={() => run('Delete', () => window.modbot.deleteProfile(p.id))}><Icon name="trash" size={13} /></button></div>
                  </div>)}
                  {status.profiles.length === 0 && <div className="empty-state"><Icon name="bookmark" size={26} /><strong>No profiles yet</strong><span>Save your current settings above for one-click switching.</span></div>}
                </div>
              </section>
            </div>
          )}

          {page === 'logs' && (
            <div className="page logs-page">
              <PageBar label="Diagnostics" title="Logs" description="Live output from the manager and ModBot." action={<div className="button-row"><button className="btn ghost" onClick={copyLogs}><Icon name="copy" size={13} /> Copy</button><button className="btn ghost" onClick={exportLogs}><Icon name="download" size={13} /> Export</button><button className="btn ghost" onClick={() => setLogs([])}><Icon name="trash" size={13} /> Clear</button></div>} />
              <section className="card log-card">
                <div className="log-toolbar">
                  <div className="search"><Icon name="search" size={14} /><input value={logQuery} onChange={(e) => setLogQuery(e.target.value)} placeholder="Filter messages…" /></div>
                  <div className="level-filters">{(['all', 'info', 'warn', 'error'] as const).map((l) => <button key={l} className={levelFilter === l ? 'active' : ''} onClick={() => setLevelFilter(l)}>{l}<em>{levelCounts[l]}</em></button>)}</div>
                  <select className="source-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>{sources.map((s) => <option key={s} value={s}>{s === 'all' ? 'All sources' : s}</option>)}</select>
                  <button className={`toggle-mini ${autoScroll ? 'on' : ''}`} onClick={() => setAutoScroll((v) => !v)}><span /> Auto-scroll</button>
                </div>
                <div className="log-list" ref={logRef}>
                  {filteredLogs.slice(-800).map((l) => <div key={l.id} className={`log-row ${l.level}`}><time>{l.time}</time><span className={`log-level ${l.level}`}>{l.level}</span><span className="log-source">{l.source}</span><span className="log-bot">[{l.bot}]</span><span className="log-text">{l.text}</span></div>)}
                  {filteredLogs.length === 0 && <div className="empty-state"><Icon name="logs" size={28} /><strong>Nothing to show</strong><span>Adjust filters or start a run to generate logs.</span></div>}
                </div>
                <div className="log-footer"><span>{filteredLogs.length} of {logs.length} entries</span><span className="mono" title={boot.config_path}>{boot.config_path}</span></div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function resizeNames(names: string[], count: number, length: number): string[] {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const out = names.slice(0, count);
  const used = new Set(out.map((n) => n.toLowerCase()));
  while (out.length < count) {
    let n = '';
    for (let i = 0; i < Math.min(16, Math.max(3, length)); i += 1) n += chars[Math.floor(Math.random() * chars.length)];
    if (!used.has(n.toLowerCase())) { used.add(n.toLowerCase()); out.push(n); }
  }
  return out;
}

function PageBar({ label, title, description, action }: { label: string; title: string; description: string; action?: React.ReactNode }) {
  return <div className="page-bar"><div><span className="mini-label">{label}</span><h2>{title}</h2><p>{description}</p></div>{action}</div>;
}

function FleetRow({ row, active, onAction }: { row: StatusSnapshot['rows'][number]; active: boolean; onAction: (name: string, action: BotAction) => void }) {
  const pct = Math.round(row.progress * 100);
  const canPause = active && row.state !== 'stopped';
  const canResume = active && row.state === 'stopped';
  return <tr>
    <td className="mono" title={row.name}>{row.name}</td>
    <td><span className={`state-badge ${row.state}`}>{row.state}</span></td>
    <td title={row.error || row.last_event}>{row.error || row.last_event}</td>
    <td className="mono">{pct}%</td>
    <td><div className="row-actions">
      <button className="mini-btn" title="Pause bot" disabled={!canPause} onClick={() => onAction(row.name, 'pause')}><Icon name="pause" size={12} /></button>
      <button className="mini-btn" title="Resume bot" disabled={!canResume} onClick={() => onAction(row.name, 'resume')}><Icon name="play" size={12} /></button>
      <button className="mini-btn" title="Reconnect bot" onClick={() => onAction(row.name, 'reconnect')}><Icon name="restart" size={12} /></button>
      <button className="mini-btn" title="Disconnect bot" disabled={!canPause} onClick={() => onAction(row.name, 'disconnect')}><Icon name="plug" size={12} /></button>
    </div></td>
  </tr>;
}

function Field({ label, hint, mono, children }: { label: string; hint?: string; mono?: boolean; children: React.ReactNode }) {
  return <label className={`field ${mono ? 'mono-field' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function TextField({ label, value, onChange, placeholder, hint, mono }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; mono?: boolean }) {
  return <Field label={label} hint={hint} mono={mono}><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} /></Field>;
}

function NumberField({ label, value, onChange, min, max, step, hint, placeholder }: { label: string; value: number | null; onChange: (v: number) => void; min?: number; max?: number; step?: number; hint?: string; placeholder?: string }) {
  return <Field label={label} hint={hint}><input type="number" value={value ?? ''} min={min} max={max} step={step} placeholder={placeholder} onChange={(e) => { const n = Number(e.target.value); if (!Number.isNaN(n)) onChange(n); }} /></Field>;
}

function PasswordField({ label, value, onChange, show }: { label: string; value: string; onChange: (v: string) => void; show: boolean }) {
  return <Field label={label} hint="Memory only"><input type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" /></Field>;
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="segmented">{options.map(([key, label]) => <button key={key} className={value === key ? 'active' : ''} onClick={() => onChange(key)} type="button">{label}</button>)}</div>;
}

function ToggleCard({ title, description, checked, onChange, icon, children }: { title: string; description: string; checked: boolean; onChange: (v: boolean) => void; icon: IconName; children?: React.ReactNode }) {
  return <div className="toggle-card"><div className="toggle-head"><div className="toggle-icon"><Icon name={icon} size={18} /></div><div><strong>{title}</strong><p>{description}</p></div><button role="switch" aria-checked={checked} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button></div>{checked && children && <div className="toggle-body fade-in">{children}</div>}</div>;
}

function BehaviorCard({ icon, title, description, checked, disabled, onChange, children }: { icon: IconName; title: string; description: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return <div className={`behavior-card ${checked ? 'enabled' : ''}`}><div className="behavior-head"><div className="behavior-icon"><Icon name={icon} size={19} /></div><div><strong>{title}</strong><p>{description}</p></div><button role="switch" aria-checked={checked} disabled={disabled} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button></div>{checked && <div className="behavior-body fade-in">{children}</div>}</div>;
}

function ValidationBanner({ errors, ready, behaviorReason }: { errors: string[]; ready: boolean; behaviorReason: string }) {
  const issues = [...errors];
  if (!ready) issues.push(behaviorReason);
  if (issues.length === 0) return <div className="banner"><Icon name="check" size={15} /> Everything looks good. You can start the fleet.</div>;
  return <div className="banner warn"><Icon name="warning" size={15} /><div><strong>{issues.length} item(s) to fix before starting</strong><ul>{issues.map((e, i) => <li key={i}>{e}</li>)}</ul></div></div>;
}
