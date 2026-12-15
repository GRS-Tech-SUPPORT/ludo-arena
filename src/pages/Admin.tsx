import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Shield, Users, Flag, Trophy, BarChart3, ScrollText, Search, Settings2, ArrowLeft, Ban, RotateCcw, Coins, UserCog,
  PlayCircle, XCircle, Pencil, Plus, ExternalLink, Headset, type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import { rpc, ApiError } from '../lib/api';
import { db } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { useT, errorKey } from '../lib/i18n';
import { Avatar, Button, Card, EmptyState, ErrorBox, Modal, PageTitle, Spinner, toast } from '../components/ui';
import { BarChart, SERIES, SplitBar, StatTile, type BarDatum } from '../components/AdminCharts';
import { dateFmt, duration } from '../lib/format';
import { useSettings } from '../store/settings';
import { Conversation } from '../components/Conversation';
import { useSupportThread } from '../hooks/useCommunity';
import { supabase } from '../lib/supabase';

/**
 * Espace d'administration. L'affichage dépend du rôle lu côté serveur, mais CHAQUE action
 * est revérifiée par la fonction SQL appelée (has_role) : cette page n'accorde aucun droit.
 */
type TabKey = 'stats' | 'support' | 'players' | 'reports' | 'tournaments' | 'settings' | 'logs';
const TAB_KEYS: TabKey[] = ['stats', 'support', 'players', 'reports', 'tournaments', 'settings', 'logs'];

export default function Admin() {
  const t = useT();
  const role = useAuth(s => s.me?.profile.role);
  const isAdmin = role === 'admin';
  const [tab, setTab] = useState<TabKey>(() => {
    const h = window.location.hash.slice(1) as TabKey;
    return TAB_KEYS.includes(h) ? h : 'stats';
  });
  useEffect(() => { window.history.replaceState(window.history.state, '', `#${tab}`); }, [tab]);
  if (role !== 'admin' && role !== 'moderator') return <EmptyState icon={<Shield className="size-8" />} text={t('admin.forbidden')} />;
  const tabs: [TabKey, LucideIcon, string][] = [
    ['stats', BarChart3, t('admin.stats')], ['support', Headset, t('community.support')], ['players', Users, t('admin.players')], ['reports', Flag, t('admin.reports')],
    ...(isAdmin ? ([['tournaments', Trophy, t('admin.tournaments')], ['settings', Settings2, t('nav.settings')]] as [TabKey, LucideIcon, string][]) : []),
    ['logs', ScrollText, t('admin.logs')],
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
      {tab === 'stats' && <DashboardTab />}
      {tab === 'support' && <SupportTab />}
      {tab === 'players' && <PlayersTab />}
      {tab === 'reports' && <ReportsTab />}
      {tab === 'tournaments' && isAdmin && <TournamentsTab />}
      {tab === 'settings' && isAdmin && <SettingsTab />}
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

const err = (t: ReturnType<typeof useT>, e: unknown) => toast(t(errorKey((e as ApiError).code)), 'error');

// =====================================================================
// Tableau de bord
// =====================================================================
interface Dashboard {
  days: number;
  totals: Record<string, number>;
  daily: { day: string; signups: number; duel: number; classic: number; players: number }[];
  modes: { duel: number; classic: number };
  top: { id: string; username: string; avatar_url: string | null; rating: number; wins: number; games_played: number }[];
}

function DashboardTab() {
  const t = useT();
  const [days, setDays] = useState(30);
  const { data, error, load } = useLoad(() => rpc<Dashboard>('admin_dashboard', { p_days: days }), [days]);
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  const k = data.totals;
  const lbl = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const games: BarDatum[] = data.daily.map(d => ({ label: lbl(d.day), full: lbl(d.day), values: [
    { key: 'duel', name: t('mode.duel'), value: d.duel, color: SERIES.duel },
    { key: 'classic', name: t('mode.classic'), value: d.classic, color: SERIES.classic },
  ] }));
  const signups: BarDatum[] = data.daily.map(d => ({ label: lbl(d.day), full: lbl(d.day), values: [{ key: 's', name: 'Inscriptions', value: d.signups, color: SERIES.single }] }));
  const players: BarDatum[] = data.daily.map(d => ({ label: lbl(d.day), full: lbl(d.day), values: [{ key: 'p', name: 'Joueurs actifs', value: d.players, color: SERIES.single }] }));
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">Période : {data.days} derniers jours</p>
        <div className="flex gap-1 rounded-xl bg-white/5 p-1">
          {[7, 30, 90].map(n => <button key={n} onClick={() => setDays(n)} aria-pressed={days === n}
            className={clsx('min-h-9 rounded-lg px-3 text-xs font-bold', days === n ? 'bg-emerald text-night' : 'text-white/70')}>{n} j</button>)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Joueurs inscrits" value={k.players} hint={`+${k.new_today} aujourd'hui`} />
        <StatTile label="En ligne" value={k.online_now} hint={`${k.active_7d} actifs sur 7 j`} tone="ok" />
        <StatTile label="Parties terminées" value={k.games_total} hint={`${k.games_today} aujourd'hui · ${k.games_active} en cours`} />
        <StatTile label="Durée moyenne" value={duration(k.avg_duration_s)} hint={`Abandons ${k.abandon_rate} %`} />
        <StatTile label="Signalements" value={k.open_reports} hint={`${k.suspended} compte(s) suspendu(s)`} tone={k.open_reports > 0 ? 'warn' : undefined} />
        <StatTile label="Points en circulation" value={k.points_in_circulation.toLocaleString('fr-FR')} hint="Sans valeur monétaire" />
      </div>
      <BarChart title="Parties lancées par jour" data={games} />
      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart title="Inscriptions par jour" data={signups} height={120} />
        <BarChart title="Joueurs ayant joué en ligne par jour" data={players} height={120} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <SplitBar title="Répartition des modes" items={[
          { name: t('mode.duel'), value: data.modes.duel, color: SERIES.duel },
          { name: t('mode.classic'), value: data.modes.classic, color: SERIES.classic },
        ]} />
        <Card>
          <div className="mb-3 text-sm font-bold">Meilleurs joueurs (score)</div>
          {data.top.length === 0 ? <p className="text-xs text-muted">Aucune partie officielle pour l'instant.</p> : (
            <ol className="space-y-2">
              {data.top.map((p, i) => (
                <li key={p.id}>
                  <Link to={`/admin/player/${p.id}`} className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-white/5">
                    <span className="w-5 text-center font-black text-muted">{i + 1}</span>
                    <Avatar url={p.avatar_url} name={p.username} size={28} />
                    <span className="flex-1 truncate text-sm">{p.username}</span>
                    <span className="text-xs text-muted tabular-nums">{p.wins}/{p.games_played}</span>
                    <span className="w-12 text-right font-bold tabular-nums text-gold">{p.rating}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatTile label="Tournois en cours" value={k.tournaments_running} />
        <StatTile label="Tournois ouverts" value={k.tournaments_open} />
        <StatTile label="Entraînements (7 j)" value={k.training_7d} hint="Hors statistiques officielles" />
      </div>
    </div>
  );
}

// =====================================================================
// Joueurs
// =====================================================================
function PlayersTab() {
  const lang = useSettings(s => s.language);
  const isAdmin = useAuth(s => s.me?.profile.role === 'admin');
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const id = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(id); }, [q]);
  const { data, error, load } = useLoad(() => rpc<any[]>('admin_list_players', { p_query: query, p_limit: 100, p_offset: 0 }), [query]);
  return (
    <div className="space-y-3">
      <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Pseudo ou nom" aria-label="Rechercher un joueur"
          className="min-h-11 w-full rounded-xl border border-white/10 bg-night-2 pl-10 text-sm" /></div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !data ? <Spinner /> : data.length === 0 ? <EmptyState text="Aucun joueur trouvé." /> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs text-muted"><tr><th className="p-2">Joueur</th>{isAdmin && <th>E-mail</th>}<th>Rôle</th><th>Statut</th><th>Parties</th><th>Score</th><th>Points</th><th>Inscrit</th></tr></thead>
            <tbody>{data.map(p => (
              <tr key={p.id} onClick={() => nav(`/admin/player/${p.id}`)} className="cursor-pointer border-t border-white/5 hover:bg-white/5">
                <td className="p-2"><Link to={`/admin/player/${p.id}`} className="font-medium hover:underline">{p.username}</Link></td>
                {isAdmin && <td className="text-xs text-muted">{p.email}</td>}
                <td>{p.role}</td>
                <td className={p.status === 'suspended' ? 'text-red-400' : ''}>{p.status}</td>
                <td className="tabular-nums">{p.games_played}</td><td className="tabular-nums">{p.rating}</td><td className="tabular-nums">{p.balance}</td>
                <td className="text-xs">{dateFmt(p.created_at, lang)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

interface PlayerDetail {
  profile: { id: string; username: string; display_name: string; avatar_url: string | null; role: string; status: string; suspended_until: string | null; created_at: string; last_seen_at: string | null; language: string };
  email: string | null;
  stats: Record<string, number>;
  balance: number;
  transactions: { id: number; amount: number; balance_after: number; reason: string; note: string | null; created_at: string }[];
  games: { game_id: string; mode: string; ended_at: string; duration_seconds: number; placement: number; abandoned: boolean; rating_delta: number; points_gained: number; opponents: string | null }[];
  reports_received: { id: string; reason: string; details: string | null; message_excerpt: string | null; status: string; created_at: string; reporter: string }[];
  reports_made: number;
  sanctions: { id: number; action: string; reason: string | null; created_at: string; actor: string | null }[];
  friends: number;
  training_games: number;
}

/** Fiche complète d'un joueur, avec les sanctions que le rôle autorise. */
export function AdminPlayer() {
  const { id } = useParams();
  const t = useT();
  const lang = useSettings(s => s.language);
  const me = useAuth(s => s.me);
  const isAdmin = me?.profile.role === 'admin';
  const isStaff = isAdmin || me?.profile.role === 'moderator';
  const { data, error, load } = useLoad(() => (isStaff ? rpc<PlayerDetail>('admin_player_detail', { p_player: id }) : Promise.reject(new ApiError('forbidden'))), [id, isStaff]);
  const [action, setAction] = useState<'suspend' | 'reactivate' | 'points' | 'role' | null>(null);
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(3);
  const [amount, setAmount] = useState(100);
  const [role, setRole] = useState('player');
  const [busy, setBusy] = useState(false);
  if (!isStaff) return <EmptyState icon={<Shield className="size-8" />} text={t('admin.forbidden')} />;
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  const p = data.profile, s = data.stats;
  const self = p.id === me?.profile.id;
  const submit = async () => {
    setBusy(true);
    try {
      if (action === 'suspend') await rpc('mod_suspend', { p_player: p.id, p_days: days || null, p_reason: reason });
      if (action === 'reactivate') await rpc('admin_reactivate', { p_player: p.id, p_reason: reason });
      if (action === 'points') await rpc('admin_adjust_points', { p_player: p.id, p_amount: amount, p_reason: reason });
      if (action === 'role') await rpc('admin_set_role', { p_player: p.id, p_role: role, p_reason: reason });
      toast('Action enregistrée dans le journal', 'success'); setAction(null); setReason(''); load();
    } catch (e) { err(t, e); } finally { setBusy(false); }
  };
  const actionTitle = action === 'suspend' ? t('admin.suspend') : action === 'reactivate' ? t('admin.reactivate') : action === 'points' ? t('admin.points') : 'Rôle';
  return (
    <div className="space-y-4">
      <Link to="/admin#players" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-white"><ArrowLeft className="size-4" />{t('admin.players')}</Link>
      <Card className="flex flex-wrap items-center gap-4">
        <Avatar url={p.avatar_url} name={p.username} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-extrabold">{p.display_name} <span className="text-sm font-normal text-muted">@{p.username}</span></h1>
          <p className="text-xs text-muted">{data.email ?? 'E-mail réservé aux administrateurs'} · ID {p.id.slice(0, 8)}</p>
          <p className="mt-1 flex flex-wrap gap-1.5 text-xs">
            <span className="rounded-full bg-white/10 px-2 py-0.5">{p.role}</span>
            <span className={clsx('rounded-full px-2 py-0.5', p.status === 'suspended' ? 'bg-red-500/20 text-red-300' : 'bg-emerald/15 text-emerald')}>
              {p.status}{p.suspended_until ? ` jusqu'au ${dateFmt(p.suspended_until, lang)}` : ''}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5">Inscrit {dateFmt(p.created_at, lang)}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5">Vu {dateFmt(p.last_seen_at, lang)}</span>
          </p>
        </div>
        {!self && (
          <div className="flex flex-wrap gap-2">
            {p.status !== 'suspended' && <Button variant="danger" className="min-h-10" onClick={() => setAction('suspend')}><Ban className="size-4" />{t('admin.suspend')}</Button>}
            {isAdmin && p.status === 'suspended' && <Button className="min-h-10" onClick={() => setAction('reactivate')}><RotateCcw className="size-4" />{t('admin.reactivate')}</Button>}
            {isAdmin && <Button variant="ghost" className="min-h-10" onClick={() => setAction('points')}><Coins className="size-4" />Points</Button>}
            {isAdmin && <Button variant="ghost" className="min-h-10" onClick={() => { setRole(p.role); setAction('role'); }}><UserCog className="size-4" />Rôle</Button>}
          </div>
        )}
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <StatTile label="Parties" value={s.games_played} /><StatTile label="Victoires" value={s.wins} /><StatTile label="Défaites" value={s.losses} />
        <StatTile label="Abandons" value={s.abandons} tone={s.abandons > 3 ? 'warn' : undefined} /><StatTile label="Score" value={s.rating} />
        <StatTile label="Niveau" value={s.level} hint={`${s.xp} XP`} /><StatTile label="Points" value={data.balance} />
        <StatTile label="Signalé" value={data.reports_received.length} hint={`a signalé ${data.reports_made}`} tone={data.reports_received.length ? 'warn' : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`Parties récentes (${data.games.length})`}>
          {data.games.length === 0 ? <Empty /> : data.games.map(g => (
            <Row key={g.game_id} left={<><b className={g.placement === 1 ? 'text-emerald' : ''}>{g.placement === 1 ? 'Victoire' : `${g.placement}e`}</b>{g.abandoned && <span className="text-red-400"> · abandon</span>} · {g.mode} · vs {g.opponents ?? '—'}</>}
              right={<>{g.rating_delta >= 0 ? '+' : ''}{g.rating_delta} · {duration(g.duration_seconds)}</>} sub={dateFmt(g.ended_at, lang)} />
          ))}
        </Section>
        <Section title="Mouvements de points">
          {data.transactions.length === 0 ? <Empty /> : data.transactions.map(x => (
            <Row key={x.id} left={<>{x.reason}{x.note ? ` · ${x.note}` : ''}</>} sub={dateFmt(x.created_at, lang)}
              right={<span className={x.amount > 0 ? 'text-emerald' : 'text-red-400'}>{x.amount > 0 ? '+' : ''}{x.amount} → {x.balance_after}</span>} />
          ))}
        </Section>
        <Section title={`Signalements reçus (${data.reports_received.length})`}>
          {data.reports_received.length === 0 ? <Empty /> : data.reports_received.map(r => (
            <Row key={r.id} left={<><span className="rounded bg-red-500/15 px-1.5 text-red-300">{r.reason}</span> par {r.reporter}{r.message_excerpt ? <> · « {r.message_excerpt} »</> : null}</>}
              right={r.status} sub={dateFmt(r.created_at, lang)} />
          ))}
        </Section>
        <Section title="Sanctions et décisions">
          {data.sanctions.length === 0 ? <Empty /> : data.sanctions.map(l => (
            <Row key={l.id} left={<><b>{l.action}</b> · {l.reason}</>} right={l.actor ?? '—'} sub={dateFmt(l.created_at, lang)} />
          ))}
        </Section>
      </div>
      <p className="text-xs text-muted">{data.friends} ami(s) · {data.training_games} entraînement(s) · langue {p.language}</p>

      <Modal open={!!action} onClose={() => setAction(null)} title={`${p.username} — ${actionTitle}`}>
        <div className="space-y-3">
          {action === 'suspend' && (
            <label className="block text-sm">{t('admin.days')} {isAdmin ? '(0 = sans limite)' : '(1 à 7)'}
              <input type="number" min={isAdmin ? 0 : 1} max={isAdmin ? 3650 : 7} value={days} onChange={e => setDays(Number(e.target.value))} className="min-h-11 w-full rounded-xl bg-night-2 px-3" /></label>
          )}
          {action === 'points' && (
            <label className="block text-sm">Ajouter (+) ou retirer (−) des points
              <input type="number" value={amount} onChange={e => setAmount(Number(e.target.value))} className="min-h-11 w-full rounded-xl bg-night-2 px-3" />
              <span className="text-xs text-muted">Solde actuel : {data.balance} → {data.balance + amount}</span></label>
          )}
          {action === 'role' && (
            <select value={role} onChange={e => setRole(e.target.value)} aria-label="Rôle" className="min-h-11 w-full rounded-xl bg-night-2 px-3 text-sm">
              <option value="player">Joueur</option><option value="moderator">Modérateur</option><option value="admin">Administrateur</option>
            </select>
          )}
          <label className="block text-sm">{t('admin.reason')}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} className="w-full rounded-xl bg-night-2 p-3" /></label>
          <p className="text-xs text-muted">Cette décision sera enregistrée dans le journal avec votre nom et la date.</p>
          <Button className="w-full" loading={busy} disabled={!reason.trim() || (action === 'points' && amount === 0)} onClick={submit}>{t('common.confirm')}</Button>
        </div>
      </Modal>
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card><h2 className="mb-2 text-sm font-bold">{title}</h2><ul className="max-h-80 space-y-1.5 overflow-y-auto pr-1">{children}</ul></Card>
);
const Row = ({ left, right, sub }: { left: ReactNode; right?: ReactNode; sub?: string }) => (
  <li className="rounded-lg bg-white/5 px-3 py-2 text-xs">
    <div className="flex items-start justify-between gap-3"><span className="min-w-0">{left}</span><span className="shrink-0 text-right tabular-nums">{right}</span></div>
    {sub && <div className="mt-0.5 text-[11px] text-muted">{sub}</div>}
  </li>
);
const Empty = () => <li className="py-4 text-center text-xs text-muted">Rien pour l'instant.</li>;

// =====================================================================
// Signalements
// =====================================================================
function ReportsTab() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const [status, setStatus] = useState('open');
  const [target, setTarget] = useState<{ id: string; status: string } | null>(null);
  const [resolution, setResolution] = useState('');
  const { data, error, load } = useLoad(() => rpc<any[]>('mod_list_reports', { p_status: status }), [status]);
  const labels: Record<string, string> = { open: 'Ouverts', reviewing: 'En examen', resolved: 'Résolus', dismissed: 'Rejetés' };
  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto">{Object.keys(labels).map(s => (
        <button key={s} onClick={() => setStatus(s)} className={clsx('min-h-9 shrink-0 rounded-lg px-3 text-xs', status === s ? 'bg-emerald text-night' : 'bg-white/5')}>{labels[s]}</button>
      ))}</div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !data ? <Spinner /> : data.length === 0 ? <EmptyState text="Aucun signalement." /> : data.map(r => (
        <Card key={r.id} className="text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <Link to={`/admin/player/${r.reported.id}`} className="font-bold hover:underline">{r.reported.username}</Link>
            <span className="text-xs text-muted">{dateFmt(r.created_at, lang)} · par {r.reporter.username}</span>
          </div>
          <p className="mt-1"><span className="rounded bg-red-500/15 px-1.5 text-xs text-red-300">{t(`report.${r.reason}` as never)}</span> {r.details}</p>
          {r.message_excerpt && <blockquote className="mt-2 border-l-2 border-white/20 pl-2 text-muted">« {r.message_excerpt} »</blockquote>}
          {(status === 'open' || status === 'reviewing') && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/admin/player/${r.reported.id}`} className="inline-flex min-h-9 items-center rounded-xl bg-white/5 px-3 text-xs">Voir la fiche</Link>
              {status === 'open' && <Button variant="ghost" className="min-h-9 text-xs" onClick={() => setTarget({ id: r.id, status: 'reviewing' })}>En examen</Button>}
              <Button className="min-h-9 text-xs" onClick={() => setTarget({ id: r.id, status: 'resolved' })}>Résolu</Button>
              <Button variant="ghost" className="min-h-9 text-xs" onClick={() => setTarget({ id: r.id, status: 'dismissed' })}>Rejeter</Button>
            </div>
          )}
        </Card>
      ))}
      <Modal open={!!target} onClose={() => setTarget(null)} title={`Signalement : ${target ? labels[target.status] : ''}`}>
        <label className="block text-sm">Décision / commentaire<textarea value={resolution} onChange={e => setResolution(e.target.value)} rows={3} className="w-full rounded-xl bg-night-2 p-3" /></label>
        <Button className="mt-3 w-full" disabled={!resolution.trim()} onClick={async () => {
          try { await rpc('mod_handle_report', { p_report: target!.id, p_status: target!.status, p_resolution: resolution }); setTarget(null); setResolution(''); load(); } catch (e) { err(t, e); }
        }}>{t('common.confirm')}</Button>
      </Modal>
    </div>
  );
}

// =====================================================================
// Tournois
// =====================================================================
interface AdminTournament {
  id: string; name: string; mode: 'duel' | 'classic'; capacity: number; status: string; starts_at: string; registration_closes_at: string;
  prize_points: number[]; min_level: number; current_round: number; participants: number; matches_playing: number; matches_ready: number; description: string | null;
}
const STATUS_LABEL: Record<string, [string, string]> = {
  running: ['En cours', 'bg-emerald/15 text-emerald'], registration: ['Inscriptions', 'bg-gold/15 text-gold'],
  draft: ['Brouillon', 'bg-white/10'], finished: ['Terminé', 'bg-white/10 text-muted'], cancelled: ['Annulé', 'bg-red-500/15 text-red-300'],
};
const toLocalInput = (iso: string) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function TournamentsTab() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const { data, error, load } = useLoad(() => rpc<AdminTournament[]>('admin_list_tournaments'));
  const [editing, setEditing] = useState<AdminTournament | 'new' | null>(null);
  const [cancel, setCancel] = useState<AdminTournament | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const startNow = async (x: AdminTournament) => {
    setBusyId(x.id);
    try {
      const r = await rpc<string>('admin_start_tournament_now', { p_id: x.id });
      toast(r === 'started' ? 'Tournoi lancé : les premières parties démarrent dans quelques secondes' : 'Pas assez de joueurs : tournoi annulé', r === 'started' ? 'success' : 'info');
      load();
    } catch (e) { err(t, e); } finally { setBusyId(null); }
  };
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button onClick={() => setEditing('new')}><Plus className="size-4" />{t('admin.create')}</Button></div>
      {error ? <ErrorBox code={error} onRetry={load} /> : !data ? <Spinner /> : data.length === 0 ? <EmptyState icon={<Trophy className="size-8" />} text={t('tour.none')} /> : data.map(x => {
        const [label, cls] = STATUS_LABEL[x.status] ?? [x.status, 'bg-white/10'];
        return (
          <Card key={x.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate font-bold">{x.name}</h3>
                <p className="text-xs text-muted">{t(x.mode === 'duel' ? 'mode.duel' : 'mode.classic')} · début {dateFmt(x.starts_at, lang)} · niveau {x.min_level}+</p>
              </div>
              <span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', cls)}>{label}</span>
            </div>
            <div className="mt-3">
              <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs text-muted"><span>{x.participants}/{x.capacity} inscrits</span>
                {x.status === 'running' && <span>Tour {x.current_round} · {x.matches_playing} partie(s) en cours · {x.matches_ready} prête(s)</span>}</div>
              <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald" style={{ width: `${Math.min(100, (x.participants / x.capacity) * 100)}%` }} /></div>
            </div>
            <p className="mt-2 text-xs text-muted">Récompenses : {x.prize_points.map((p, i) => `${i + 1}${i === 0 ? 'er' : 'e'} ${p}`).join(' · ')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link to={`/tournaments/${x.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-white/5 px-3 text-xs"><ExternalLink className="size-3.5" />Tableau</Link>
              {(x.status === 'registration' || x.status === 'draft') && <Button variant="ghost" className="min-h-9 text-xs" onClick={() => setEditing(x)}><Pencil className="size-3.5" />Modifier</Button>}
              {x.status === 'registration' && <Button className="min-h-9 text-xs" loading={busyId === x.id} onClick={() => startNow(x)}><PlayCircle className="size-3.5" />Lancer maintenant</Button>}
              {(x.status === 'registration' || x.status === 'running' || x.status === 'draft') && <Button variant="danger" className="min-h-9 text-xs" onClick={() => setCancel(x)}><XCircle className="size-3.5" />Annuler</Button>}
            </div>
          </Card>
        );
      })}
      {editing && <TournamentForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      <Modal open={!!cancel} onClose={() => setCancel(null)} title={`Annuler « ${cancel?.name ?? ''} »`}>
        <p className="mb-3 text-sm text-muted">Aucune récompense ne sera versée. Les participants seront prévenus avec votre motif. Les parties déjà commencées se terminent normalement.</p>
        <label className="block text-sm">{t('admin.reason')}<textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} className="w-full rounded-xl bg-night-2 p-3" /></label>
        <Button variant="danger" className="mt-3 w-full" disabled={!reason.trim()} onClick={async () => {
          try { await rpc('admin_cancel_tournament', { p_id: cancel!.id, p_reason: reason }); toast('Tournoi annulé', 'success'); setCancel(null); setReason(''); load(); } catch (e) { err(t, e); }
        }}>{t('common.confirm')}</Button>
      </Modal>
    </div>
  );
}

function TournamentForm({ initial, onClose, onSaved }: { initial: AdminTournament | null; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const inDays = (n: number) => toLocalInput(new Date(Date.now() + n * 86400000).toISOString());
  const [f, setF] = useState({
    name: initial?.name ?? '', mode: (initial?.mode ?? 'duel') as 'duel' | 'classic', capacity: initial?.capacity ?? 8,
    starts: initial ? toLocalInput(initial.starts_at) : inDays(1), closes: initial ? toLocalInput(initial.registration_closes_at) : inDays(1),
    prizes: (initial?.prize_points ?? [500, 250, 100]).join(','), minLevel: initial?.min_level ?? 1, description: initial?.description ?? '',
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (new Date(f.closes) > new Date(f.starts)) { toast('La clôture des inscriptions doit précéder le début', 'error'); return; }
    setBusy(true);
    try {
      if (initial) {
        await rpc('admin_update_tournament', { p_id: initial.id, p_patch: { name: f.name, description: f.description, starts_at: new Date(f.starts).toISOString(), registration_closes_at: new Date(f.closes).toISOString(), min_level: f.minLevel } });
      } else {
        await rpc('admin_create_tournament', {
          p_name: f.name, p_mode: f.mode, p_capacity: f.capacity, p_starts_at: new Date(f.starts).toISOString(),
          p_registration_closes_at: new Date(f.closes).toISOString(), p_prize_points: f.prizes.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n) && n >= 0),
          p_min_level: f.minLevel, p_description: f.description || null, p_min_participants: 2,
        });
      }
      toast(initial ? 'Tournoi modifié' : 'Tournoi créé', 'success'); onSaved();
    } catch (e) { err(t, e); } finally { setBusy(false); }
  };
  const c = 'min-h-11 w-full rounded-xl border border-white/10 bg-night-2 px-3 text-sm';
  return (
    <Modal open onClose={onClose} title={initial ? `Modifier « ${initial.name} »` : t('admin.create')}>
      <div className="grid gap-3">
        <label className="text-sm">Nom<input className={c} value={f.name} maxLength={80} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        {!initial && (
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">Mode<select className={c} value={f.mode} onChange={e => setF({ ...f, mode: e.target.value as 'duel' | 'classic', capacity: e.target.value === 'duel' ? 8 : 16 })}>
              <option value="duel">{t('mode.duel')}</option><option value="classic">{t('mode.classic')}</option></select></label>
            <label className="text-sm">Places<select className={c} value={f.capacity} onChange={e => setF({ ...f, capacity: Number(e.target.value) })}>
              {(f.mode === 'duel' ? [2, 4, 8, 16, 32, 64] : [4, 16, 64]).map(n => <option key={n} value={n}>{n}</option>)}</select></label>
          </div>
        )}
        <label className="text-sm">Clôture des inscriptions<input type="datetime-local" className={c} value={f.closes} onChange={e => setF({ ...f, closes: e.target.value })} /></label>
        <label className="text-sm">{t('tour.start')}<input type="datetime-local" className={c} value={f.starts} onChange={e => setF({ ...f, starts: e.target.value })} /></label>
        {!initial && <label className="text-sm">{t('tour.rewards')} (1er, 2e, 3e…)<input className={c} value={f.prizes} onChange={e => setF({ ...f, prizes: e.target.value })} /></label>}
        <label className="text-sm">Niveau minimum<input type="number" min={1} className={c} value={f.minLevel} onChange={e => setF({ ...f, minLevel: Number(e.target.value) })} /></label>
        <label className="text-sm">Description<textarea className={c} rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
        <Button loading={busy} disabled={f.name.trim().length < 3 || !f.starts} onClick={save}>{t('common.save')}</Button>
      </div>
    </Modal>
  );
}

// =====================================================================
// Réglages du jeu
// =====================================================================
const TIER_LABELS = ['Débutant', 'Amateur', 'Intermédiaire', 'Expert', 'Maître', 'Légende'];
const TIER_KEYS = ['beginner', 'amateur', 'intermediate', 'expert', 'master', 'legend'];
const TIMEZONES = ['America/Port-au-Prince', 'America/New_York', 'America/Montreal', 'Europe/Paris', 'UTC'];

function SettingsTab() {
  const t = useT();
  const { data, error, load } = useLoad(async () => {
    const { data, error } = await db().from('app_settings').select('key, value');
    if (error) throw new ApiError('network');
    return Object.fromEntries((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value])) as Record<string, any>;
  });
  const [daily, setDaily] = useState(25);
  const [signup, setSignup] = useState(500);
  const [tz, setTz] = useState('America/Port-au-Prince');
  const [video, setVideo] = useState('');
  const [channel, setChannel] = useState('');
  const [tiers, setTiers] = useState<number[]>([0, 500, 1500, 4000, 9000, 20000]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    setDaily(Number(data.daily_bonus_points ?? 25)); setSignup(Number(data.signup_bonus_points ?? 500));
    setTz(String(data.leaderboard_timezone ?? 'America/Port-au-Prince'));
    setVideo(data.promo_links?.video_url ?? ''); setChannel(data.promo_links?.channel_url ?? '');
    if (Array.isArray(data.level_tiers)) setTiers(data.level_tiers.map((x: { min_xp: number }) => x.min_xp));
  }, [data]);
  const save = async (key: string, value: unknown) => {
    setBusy(key);
    try { await rpc('admin_set_setting', { p_key: key, p_value: value }); toast(t('settings.saved'), 'success'); load(); }
    catch (e) { err(t, e); } finally { setBusy(null); }
  };
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  const c = 'min-h-11 w-full rounded-xl border border-white/10 bg-night-2 px-3 text-sm';
  const tiersOk = tiers[0] === 0 && tiers.every((v, i) => i === 0 || v > tiers[i - 1]);
  const urlOk = (u: string) => u === '' || /^https:\/\//.test(u);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="space-y-3">
        <h2 className="font-bold">Points virtuels</h2>
        <p className="text-xs text-muted">Points de jeu sans valeur monétaire. Les changements s'appliquent aux prochains bonus et aux prochaines inscriptions.</p>
        <label className="block text-sm">Bonus quotidien<input type="number" min={0} max={100000} className={c} value={daily} onChange={e => setDaily(Number(e.target.value))} /></label>
        <Button className="w-full" loading={busy === 'daily_bonus_points'} onClick={() => save('daily_bonus_points', daily)}>{t('common.save')}</Button>
        <label className="block text-sm">Bonus d'inscription<input type="number" min={0} max={100000} className={c} value={signup} onChange={e => setSignup(Number(e.target.value))} /></label>
        <Button className="w-full" loading={busy === 'signup_bonus_points'} onClick={() => save('signup_bonus_points', signup)}>{t('common.save')}</Button>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Présentation YouTube</h2>
        <p className="text-xs text-muted">Liens affichés sur la page d'accueil publique. Laissez vide pour les masquer.</p>
        <label className="block text-sm">Lien de la vidéo<input type="url" className={clsx(c, !urlOk(video) && 'border-red-500')} value={video} placeholder="https://www.youtube.com/watch?v=…" onChange={e => setVideo(e.target.value.trim())} /></label>
        <label className="block text-sm">Lien de la chaîne<input type="url" className={clsx(c, !urlOk(channel) && 'border-red-500')} value={channel} placeholder="https://www.youtube.com/@…" onChange={e => setChannel(e.target.value.trim())} /></label>
        <Button className="w-full" disabled={!urlOk(video) || !urlOk(channel)} loading={busy === 'promo_links'}
          onClick={() => save('promo_links', { video_url: video || null, channel_url: channel || null })}>{t('common.save')}</Button>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Paliers de niveau (XP minimum)</h2>
        <div className="grid grid-cols-2 gap-2">
          {TIER_LABELS.map((l, i) => (
            <label key={l} className="text-sm">{l}<input type="number" min={0} disabled={i === 0} className={c} value={tiers[i]}
              onChange={e => setTiers(tiers.map((v, j) => (j === i ? Number(e.target.value) : v)))} /></label>
          ))}
        </div>
        {!tiersOk && <p className="text-xs text-red-400">Chaque palier doit être supérieur au précédent.</p>}
        <Button className="w-full" disabled={!tiersOk} loading={busy === 'level_tiers'}
          onClick={() => save('level_tiers', TIER_KEYS.map((key, i) => ({ key, min_xp: tiers[i] })))}>{t('common.save')}</Button>
      </Card>
      <Card className="space-y-3">
        <h2 className="font-bold">Fuseau des classements</h2>
        <p className="text-xs text-muted">Détermine le début des classements de la semaine et du mois, et le jour du bonus quotidien.</p>
        <select className={c} value={tz} onChange={e => setTz(e.target.value)} aria-label="Fuseau horaire">
          {[...new Set([tz, ...TIMEZONES])].map(z => <option key={z} value={z}>{z}</option>)}
        </select>
        <Button className="w-full" loading={busy === 'leaderboard_timezone'} onClick={() => save('leaderboard_timezone', tz)}>{t('common.save')}</Button>
      </Card>
    </div>
  );
}

// =====================================================================
// Journal
// =====================================================================
// ---------------------------------------------------------------------------
// Support : messages des joueurs à l'administration
// ---------------------------------------------------------------------------
interface InboxRow { player_id: string; username: string; avatar_url: string | null; last_at: string; last_body: string; last_from_staff: boolean; unread: number }

function SupportTab() {
  const t = useT();
  const lang = useSettings(s => s.language);
  const [rows, setRows] = useState<InboxRow[] | null>(null);
  const [open, setOpen] = useState<InboxRow | null>(null);
  const load = useCallback(() => { void rpc<InboxRow[]>('admin_support_inbox').then(setRows).catch(() => setRows([])); }, []);
  useEffect(() => {
    load();
    if (!supabase) return;
    const ch = supabase.channel('admin-support').on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, load).subscribe();
    return () => { void supabase!.removeChannel(ch); };
  }, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="grid gap-3 lg:grid-cols-[18rem_1fr]">
      <Card className={clsx('p-2', open && 'hidden lg:block')}>
        {rows.length === 0 ? <EmptyState icon={<Headset className="size-8" />} text={t('community.inboxEmpty')} /> : (
          <ul className="space-y-1">
            {rows.map(r => (
              <li key={r.player_id}>
                <button onClick={() => setOpen(r)} className={clsx('flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-white/5', open?.player_id === r.player_id && 'bg-white/10')}>
                  <Avatar url={r.avatar_url} name={r.username} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-semibold">{r.username}</span>
                      <span className="shrink-0 text-[10px] text-muted">{dateFmt(r.last_at, lang)}</span></span>
                    <span className={clsx('block truncate text-xs', r.unread ? 'font-semibold text-white' : 'text-muted')}>{r.last_from_staff ? '↩ ' : ''}{r.last_body}</span>
                  </span>
                  {r.unread > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-emerald px-1 text-[10px] font-bold text-night">{r.unread}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {open ? <SupportThread row={open} onBack={() => { setOpen(null); load(); }} /> : (
        <Card className="hidden place-items-center text-sm text-muted lg:grid">{t('community.pickThread')}</Card>
      )}
    </div>
  );
}

function SupportThread({ row, onBack }: { row: InboxRow; onBack: () => void }) {
  const t = useT();
  const myId = useAuth(s => s.me?.profile.id ?? null);
  const { messages, profiles, send } = useSupportThread(row.player_id, 'staff');
  return (
    <Card className="flex h-[calc(100dvh-16rem)] min-h-[24rem] flex-col p-3">
      <div className="mb-1 flex items-center gap-2 border-b border-white/10 pb-2">
        <button onClick={onBack} className="rounded-lg p-2 hover:bg-white/5 lg:hidden" aria-label={t('common.back')}><ArrowLeft className="size-4" /></button>
        <Avatar url={row.avatar_url} name={row.username} size={30} />
        <span className="flex-1 truncate font-semibold">{row.username}</span>
        <Link to={`/admin/player/${row.player_id}`} className="rounded-lg bg-white/5 px-2.5 py-1.5 text-xs">{t('community.openProfile')}</Link>
      </div>
      <div className="min-h-0 flex-1">
        <Conversation messages={messages} profiles={profiles} myId={myId} onSend={send} maxLength={1000}
          placeholder={t('community.replyPlaceholder')} empty={t('community.supportEmpty')} staffLabel={t('community.staff')} />
      </div>
    </Card>
  );
}

function LogsTab() {
  const lang = useSettings(s => s.language);
  const { data, error, load } = useLoad(() => rpc<any[]>('admin_audit', { p_limit: 200 }));
  if (error) return <ErrorBox code={error} onRetry={load} />;
  if (!data) return <Spinner />;
  if (data.length === 0) return <EmptyState text="Aucune action enregistrée." />;
  return (
    <div className="card overflow-x-auto p-0"><table className="w-full min-w-[560px] text-left text-xs">
      <thead className="text-muted"><tr><th className="p-2">Date</th><th>Action</th><th>Auteur</th><th>Compte</th><th>Motif</th></tr></thead>
      <tbody>{data.map(l => <tr key={l.id} className="border-t border-white/5"><td className="p-2">{dateFmt(l.created_at, lang)}</td><td>{l.action}</td>
        <td className="font-mono">{l.actor_id?.slice(0, 8)}</td>
        <td>{l.target_id ? <Link to={`/admin/player/${l.target_id}`} className="font-mono hover:underline">{l.target_id.slice(0, 8)}</Link> : '—'}</td><td>{l.reason}</td></tr>)}</tbody>
    </table></div>
  );
}
