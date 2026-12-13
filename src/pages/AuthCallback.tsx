import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../store/auth';
import { Spinner, Button } from '../components/ui';
import { Logo } from '../components/Logo';
import { useT } from '../lib/i18n';

/** Retour OAuth Google (flux PKCE) : échange du code, création idempotente du profil, accès au lobby. */
export default function AuthCallback() {
  const t = useT();
  const nav = useNavigate();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let done = false;
    const finish = async () => {
      if (done) return; done = true;
      await useAuth.getState().refresh();
      nav('/lobby', { replace: true });
    };
    const params = new URLSearchParams(window.location.search);
    if (params.get('error')) { setFailed(true); return; }
    const code = params.get('code');
    (async () => {
      if (!supabase) { setFailed(true); return; }
      const { data } = await supabase.auth.getSession();
      if (data.session) return finish();
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (!error) return finish();
      }
      const { data: again } = await supabase.auth.getSession();
      if (again.session) return finish();
      setFailed(true);
    })();
  }, [nav]);
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="flex flex-col items-center gap-4">
        <Logo size={80} />
        {failed ? (<><p role="alert">{t('auth.failed')}</p><Button onClick={() => nav('/', { replace: true })}>{t('common.retry')}</Button></>) : <Spinner label={t('auth.connecting')} />}
      </div>
    </div>
  );
}
