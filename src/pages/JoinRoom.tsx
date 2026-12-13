import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useT, errorKey } from '../lib/i18n';
import { Button, Card, PageTitle } from '../components/ui';

export default function JoinRoom() {
  const { code: fromLink } = useParams();
  const t = useT();
  const nav = useNavigate();
  const [code, setCode] = useState(fromLink ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function join(c = code) {
    if (!/^\d{6}$/.test(c)) { setError('room_not_found'); return; }
    setBusy(true); setError(null);
    try { const r = await api.joinRoom(c); nav(`/room/${r.room.id}`); }
    catch (e) { setError((e as ApiError).code); } finally { setBusy(false); }
  }
  useEffect(() => { if (fromLink) void join(fromLink); }, [fromLink]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto max-w-sm">
      <PageTitle>{t('room.joinTitle')}</PageTitle>
      <Card>
        <form onSubmit={e => { e.preventDefault(); void join(); }} className="space-y-3">
          <label className="block text-sm text-muted" htmlFor="code">{t('room.enterCode')}</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="h-16 w-full rounded-xl border border-white/10 bg-night-2 text-center font-mono text-3xl tracking-[0.4em] outline-none focus:border-gold" />
          {error && <p role="alert" className="text-sm text-red-400">{t(errorKey(error))}</p>}
          <Button type="submit" className="h-12 w-full" loading={busy} disabled={code.length !== 6}><KeyRound className="size-4" />{t('room.joinBtn')}</Button>
        </form>
      </Card>
    </div>
  );
}
