import { useCallback, useEffect, useState } from 'react';
import { Shield, Users, Flag, Trophy, BarChart3, ScrollText, Search, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { rpc, ApiError } from '../lib/api';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Button, Card, EmptyState, ErrorBox, Modal, PageTitle, Spinner, toast } from '../components/ui';
import { dateFmt } from '../lib/format';
import { useSettings } from '../store/settings';

/**
 * Administration. L'affichage dépend du rôle lu côté serveur, mais CHAQUE action est revérifiée
 * par la fonction SQL appelée (has_role) : cette page n'accorde aucun droit par elle-même.
 */
export default function Admin() {
  const t = useT();
  const role = useAuth(s => s.me?.profile.role);
  const isAdmin = role === 'admin';
  const [tab, setTab] = useState<'stats' | 'players' | 'reports' | 'tournaments' | 'logs'>('stats');
  if (role !== 'admin' && role !== 'moderator') return <EmptyState icon={<Shield className="size-8" />} text={t('admin.forbidden')} />;
  type TabKey = 'stats' | 'players' | 'reports' | 'tournaments' | 'logs';
  const tabs: [TabKey, LucideIcon, string][] = [
    ['stats', BarChart3, t('admin.stats')], ['players', Users, t('admin.players')], ['reports', Flag, t('admin.reports')],
    ...(isAdmin ? [['tournaments', Trophy, t('admin.tournaments')] as [TabKey, LucideIcon, string]] : []), ['logs', ScrollText, t('admin.logs')],
  ];
  return (
    <div>
      <PageTitle>{t('nav.admin')} <span className="ml-2 rounded-full bg-gold/15 px-2 py-0.5 align-middle text-xs text-gold">{role}</span></PageTitle>
      <div className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-white/5 p-1" role="tablist">
        {tabs.map(([k, Icon, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={clsx('flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold', tab === k ? 'bg-emerald text-night' : 'text-white/70')}>
            <Icon className="size-4" />{label}
          </button>
        ))}
      </div>
      {tab === 'stats' && <StatsTab />}
      {tab === 'players' && <PlayersTab isAdmin={isAdmin} />}
      {tab === 'reports' && <ReportsTab />}
      {tab === 'tournaments' && isAdmin && <TournamentsTab />}
      {tab === 'logs' && <LogsTab />}
    </div>
  );
}

function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { setError(null); fn().then(setData).catch(e => setError((e as ApiError).code ?? 'generic')); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  return { data, error, load };
}

function StatsTab() {
  const { data, error, load } = useLoad(() => rpc<Record<string, number>>('admin_stats'));
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Object.entries(data).map(([k, v]) => (
    <Card key={k} className="text-center"><div className="text-2xl font-black tabular-nums">{v}</div><div className="text-xs text-muted">{k.replace(/_/g, ' ')}</div></Card>
  ))}</div>;
}

function PlayersTab({ isAdmin }: { isAdmin: boolean }) {
  const t = useT();
  const lang = useSettings(s => s.language);
  const [q, setQ] = useState('');
  const { data, error, load } = useLoad(() => rpc<any[]>('admin_list_players', { p_query: q, p_limit: 100, p_offset: 0 }), [q]);
  const [target, setTarget] = useState<any | null>(null);
  const [action, setAction] = useState<'suspend' | 'reactivate' | 'points' | 'role'>('suspend');
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(3);
  const [amount, setAmount] = useState(100);
  const [role, setRole] = useState('player');
  const submit = async () => {
    try {
      if (action === 'suspend') await rpc('mod_suspend', { p_player: target.id, p_days: days || null, p_reason: reason });
      if (action === 'reactivate') await rpc('admin_reactivate', { p_player: target.id, p_reason: reason });
      if (action === 'points') await rpc('admin_adjust_points', { p_player: target.id, p_amount: amount, p_reason: reason });
      if (action === 'role') await rpc('admin_set_role', { p_player: target.id, p_role: role, p_reason: reason });
      toast('OK', 'success'); setTarget(null); setReason(''); load();
    } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); }
  };
  return (
    <div className="space-y-3">
      <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={e => setQ(e.target.value)} className="min-h-11 w-full rounded-xl border border-white/10 bg-night-2 pl-10 text-sm" aria-label="Rechercher" /></div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !data ? <Spinner /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-muted"><tr><th className="p-2">Pseudo</th>{isAdmin && <th>E-mail</th>}<th>Rôle</th><th>Statut</th><th>Parties</th><th>Points</th><th>Inscrit</th><th /></tr></thead>
            <tbody>{data.map(p => (
              <tr key={p.id} className="border-t border-white/5">
                <td className="p-2 font-medium">{p.username}</td>{isAdmin && <td className="text-xs text-muted">{p.email}</td>}
                <td>{p.role}</td><td className={p.status === 'suspended' ? 'text-red-400' : ''}>{p.status}{p.suspended_until ? ` → ${dateFmt(p.suspended_until, lang)}` : ''}</td>
                <td>{p.games_played}</td><td>{p.balance}</td><td className="text-xs">{dateFmt(p.created_at, lang)}</td>
                <td className="p-1"><Button variant="ghost" className="min-h-9 px-2 text-xs" onClick={() => { setTarget(p); setAction(p.status === 'suspended' ? 'reactivate' : 'suspend'); }}>…</Button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <Modal open={!!target} onClose={() => setTarget(null)} title={target?.username ?? ''}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['suspend', ...(isAdmin ? ['reactivate', 'points', 'role'] : [])] as const).map(a => (
              <button key={a} onClick={() => setAction(a as typeof action)} className={clsx('min-h-10 rounded-xl border text-sm', action === a ? 'border-gold bg-gold/10' : 'border-white/10')}>
                {a === 'suspend' ? t('admin.suspend') : a === 'reactivate' ? t('admin.reactivate') : a === 'points' ? t('admin.points') : 'Rôle'}</button>
            ))}
          </div>
          {action === 'suspend' && <label className="block text-sm">{t('admin.days')} {isAdmin ? '(0 = illimité)' : '(1–7)'}<input type="number" min={0} max={isAdmin ? 3650 : 7} value={days} onChange={e => setDays(Number(e.target.value))} className="min-h-11 w-full rounded-xl bg-night-2 px-3" /></label>}
          {action === 'points' && <label className="block text-sm">± points<input type="number" value={amount} onChange={e => setAmount(Number(e.target.value))} className="min-h-11 w-full rounded-xl bg-night-2 px-3" /></label>}
          {action === 'role' && <select value={role} onChange={e => setRole(e.target.value)} className="min-h-11 w-full rounded-xl bg-night-2 px-3 text-sm"><option>player</option><option>moderator</option><option>admin</option></select>}
          <label className="block text-sm">{t('admin.reason')}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} className="w-full rounded-xl bg-night-2 p-3" /></label>
          <Button className="w-full" disabled={!reason.trim()} onClick={submit}>{t('common.confirm')}</Button>
        </div>
      </Modal>
    </div>
  );
}

function ReportsTab() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const [status, setStatus] = useState('open');
  const { data, error, load } = useLoad(() => rpc<any[]>('mod_list_reports', { p_status: status }), [status]);
  const handle = async (id: string, s: string) => {
    const resolution = prompt(t('admin.reason')) ?? '';
    try { await rpc('mod_handle_report', { p_report: id, p_status: s, p_resolution: resolution }); load(); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); }
  };
  return (
    <div className="space-y-3">
      <div className="flex gap-1">{['open', 'reviewing', 'resolved', 'dismissed'].map(s => (
        <button key={s} onClick={() => setStatus(s)} className={clsx('min-h-9 rounded-lg px-3 text-xs', status === s ? 'bg-emerald text-night' : 'bg-white/5')}>{s}</button>
      ))}</div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !data ? <Spinner /> : data.length === 0 ? <EmptyState text="—" /> : data.map(r => (
        <Card key={r.id} className="text-sm">
          <div className="flex flex-wrap justify-between gap-2"><b>{r.reported.username}</b><span className="text-xs text-muted">{dateFmt(r.created_at, lang)} · par {r.reporter.username}</span></div>
          <p className="mt-1"><span className="rounded bg-red-500/15 px-1.5 text-xs text-red-300">{r.reason}</span> {r.details}</p>
          {r.message_excerpt && <blockquote className="mt-2 border-l-2 border-white/20 pl-2 text-muted">« {r.message_excerpt} »</blockquote>}
          {status === 'open' && <div className="mt-3 flex gap-2">
            <Button className="min-h-9 text-xs" onClick={() => handle(r.id, 'resolved')}>Résolu</Button>
            <Button variant="ghost" className="min-h-9 text-xs" onClick={() => handle(r.id, 'dismissed')}>Rejeter</Button></div>}
        </Card>
      ))}
    </div>
  );
}

function TournamentsTab() {
  const t = useT();
  const [form, setForm] = useState({ name: '', mode: 'duel', capacity: 8, starts: '', closes: '', prizes: '500,250,100', minLevel: 1, description: '' });
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      await rpc('admin_create_tournament', {
        p_name: form.name, p_mode: form.mode, p_capacity: form.capacity, p_starts_at: new Date(form.starts).toISOString(),
        p_registration_closes_at: new Date(form.closes || form.starts).toISOString(), p_prize_points: form.prizes.split(',').map(Number).filter(n => n >= 0),
        p_min_level: form.minLevel, p_description: form.description || null, p_min_participants: 2,
      });
      toast('OK', 'success');
    } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
  };
  const f = 'min-h-11 w-full rounded-xl border border-white/10 bg-night-2 px-3 text-sm';
  return (
    <Card className="grid gap-3 sm:grid-cols-2">
      <h2 className="font-bold sm:col-span-2">{t('admin.create')}</h2>
      <label className="text-sm sm:col-span-2">Nom<input className={f} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      <label className="text-sm">Mode<select className={f} value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value, capacity: e.target.value === 'duel' ? 8 : 16 })}>
        <option value="duel">{t('mode.duel')}</option><option value="classic">{t('mode.classic')}</option></select></label>
      <label className="text-sm">Capacité<select className={f} value={form.capacity} onChange={e => setForm({ ...form, capacity: Number(e.target.value) })}>
        {(form.mode === 'duel' ? [2, 4, 8, 16, 32, 64] : [4, 16, 64]).map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="text-sm">{t('tour.start')}<input type="datetime-local" className={f} value={form.starts} onChange={e => setForm({ ...form, starts: e.target.value })} /></label>
      <label className="text-sm">Clôture des inscriptions<input type="datetime-local" className={f} value={form.closes} onChange={e => setForm({ ...form, closes: e.target.value })} /></label>
      <label className="text-sm">{t('tour.rewards')} (1er,2e,3e…)<input className={f} value={form.prizes} onChange={e => setForm({ ...form, prizes: e.target.value })} /></label>
      <label className="text-sm">Niveau minimum<input type="number" min={1} className={f} value={form.minLevel} onChange={e => setForm({ ...form, minLevel: Number(e.target.value) })} /></label>
      <label className="text-sm sm:col-span-2">Description<textarea className={f} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
      <Button className="sm:col-span-2" loading={busy} disabled={!form.name || !form.starts} onClick={create}>{t('admin.create')}</Button>
    </Card>
  );
}

function LogsTab() {
  const lang = useSettings(s => s.language);
  const { data, error, load } = useLoad(() => rpc<any[]>('admin_audit', { p_limit: 200 }));
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  return (
    <div className="card overflow-x-auto p-0"><table className="w-full min-w-[560px] text-left text-xs">
      <thead className="text-muted"><tr><th className="p-2">Date</th><th>Action</th><th>Auteur</th><th>Compte</th><th>Motif</th></tr></thead>
      <tbody>{data.map(l => <tr key={l.id} className="border-t border-white/5"><td className="p-2">{dateFmt(l.created_at, lang)}</td><td>{l.action}</td>
        <td className="font-mono">{l.actor_id?.slice(0, 8)}</td><td className="font-mono">{l.target_id?.slice(0, 8)}</td><td>{l.reason}</td></tr>)}</tbody>
    </table></div>
  );
}
