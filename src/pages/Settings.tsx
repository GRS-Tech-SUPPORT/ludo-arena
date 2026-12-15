import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Shield, Trash2 } from 'lucide-react';
import { useAuth } from '../store/auth';
import { useSettings } from '../store/settings';
import { api, ApiError } from '../lib/api';
import { useT, errorKey } from '../lib/i18n';
import { Button, Card, Modal, PageTitle, Toggle, toast } from '../components/ui';
import { LanguageSwitch } from '../components/LanguageSwitch';
import { canVibrate, play, vibrate } from '../lib/sound';

export default function SettingsPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useAuth(s => s.me)!;
  const st = useSettings();
  const [username, setUsername] = useState(me.profile.username);
  const [displayName, setDisplayName] = useState(me.profile.display_name);
  const [avatar, setAvatar] = useState(me.profile.avatar_url ?? '');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const syncPrefs = (patch: Partial<typeof st>) => {
    st.set(patch);
    const s = { ...useSettings.getState() };
    void api.updateProfile({ p_settings: { sound: s.sound, volume: s.volume, music: s.music, music_volume: s.musicVolume, vibration: s.vibration, animations: s.animations, reactions: s.reactions, notifications: s.notifications, show_online: s.showOnline } }).catch(() => {});
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.updateProfile({ p_username: username.trim(), p_display_name: displayName.trim(), p_avatar_url: avatar.trim() || undefined });
      await useAuth.getState().refresh(); toast(t('settings.saved'), 'success');
    } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
  };
  const input = 'min-h-11 w-full rounded-xl border border-white/10 bg-night-2 px-3 text-sm outline-none focus:border-emerald';
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageTitle>{t('settings.title')}</PageTitle>
      {me.profile.role !== 'player' && (
        <Link to="/admin" className="flex min-h-14 items-center gap-3 rounded-2xl bg-gold/15 px-4 font-bold text-gold ring-1 ring-gold/40">
          <Shield className="size-5" />{t('nav.admin')}
        </Link>
      )}
      <Card className="space-y-3">
        <label className="block text-sm">{t('settings.username')}<input className={input} value={username} maxLength={20} pattern="[A-Za-z0-9_\-.]{3,20}" onChange={e => setUsername(e.target.value)} /></label>
        <label className="block text-sm">{t('settings.displayName')}<input className={input} value={displayName} maxLength={40} onChange={e => setDisplayName(e.target.value)} /></label>
        <label className="block text-sm">{t('settings.avatar')}<input className={input} value={avatar} type="url" placeholder="https://" onChange={e => setAvatar(e.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} onClick={save}>{t('settings.save')}</Button>
          <Button variant="ghost" onClick={async () => { await api.updateProfile({ p_reset_avatar: true }); await useAuth.getState().refresh(); setAvatar(useAuth.getState().me?.profile.avatar_url ?? ''); }}>{t('settings.resetAvatar')}</Button>
        </div>
        <p className="text-xs text-muted">{me.email}</p>
      </Card>
      <Card className="space-y-1">
        <div className="flex min-h-11 items-center justify-between"><span className="text-sm">{t('settings.language')}</span><LanguageSwitch /></div>
        <Toggle label={t('settings.reduceMotion')} checked={!st.animations} onChange={v => syncPrefs({ animations: !v })} />
        <Toggle label={t('settings.reactions')} checked={st.reactions} onChange={v => syncPrefs({ reactions: v })} />
        <Toggle label={t('settings.notifications')} checked={st.notifications} onChange={v => syncPrefs({ notifications: v })} />
      </Card>
      <Card className="space-y-1">
        <h2 className="mb-1 font-bold">{t('settings.soundTitle')}</h2>
        <Toggle label={t('settings.muteAll')} checked={st.muted} onChange={v => st.set({ muted: v })} />
        <Toggle label={t('settings.music')} checked={st.music} onChange={v => syncPrefs({ music: v })} />
        <label className="flex min-h-11 items-center justify-between gap-4 text-sm">{t('settings.musicVolume')}
          <input type="range" min={0} max={1} step={0.05} value={st.musicVolume} disabled={!st.music || st.muted} onChange={e => st.set({ musicVolume: Number(e.target.value) })} onPointerUp={() => syncPrefs({})} className="w-40 accent-emerald disabled:opacity-40" /></label>
        <Toggle label={t('settings.sfx')} checked={st.sound} onChange={v => { syncPrefs({ sound: v }); if (v) setTimeout(() => play('pop'), 50); }} />
        <label className="flex min-h-11 items-center justify-between gap-4 text-sm">{t('settings.sfxVolume')}
          <input type="range" min={0} max={1} step={0.05} value={st.volume} disabled={!st.sound || st.muted} onChange={e => st.set({ volume: Number(e.target.value) })} onPointerUp={() => { syncPrefs({}); play('land'); }} className="w-40 accent-emerald disabled:opacity-40" /></label>
        {canVibrate && <Toggle label={t('settings.vibration')} checked={st.vibration} onChange={v => { syncPrefs({ vibration: v }); if (v) vibrate('six'); }} />}
        <p className="text-xs text-muted">{canVibrate ? '' : t('settings.vibrationNote') + ' '}{t('settings.musicCredit')}</p>
      </Card>
      <Card>
        <h2 className="mb-1 font-bold">{t('settings.privacy')}</h2>
        <Toggle label={t('settings.showOnline')} checked={st.showOnline} onChange={v => syncPrefs({ showOnline: v })} />
      </Card>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="ghost" className="flex-1" onClick={async () => { await useAuth.getState().signOut(); nav('/'); }}><LogOut className="size-4" />{t('auth.signout')}</Button>
        <Button variant="danger" className="flex-1" onClick={() => setDel(true)}><Trash2 className="size-4" />{t('settings.delete')}</Button>
      </div>
      <Modal open={del} onClose={() => setDel(false)} title={t('settings.delete')}>
        <p className="mb-3 text-sm">{t('settings.deleteConfirm')}</p>
        <input className={input} value={confirmText} onChange={e => setConfirmText(e.target.value)} aria-label="SUPPRIMER" />
        <Button variant="danger" className="mt-3 w-full" disabled={confirmText !== 'SUPPRIMER'} loading={busy} onClick={async () => {
          setBusy(true);
          try { await api.deleteAccount(); await useAuth.getState().signOut(); nav('/'); } catch (e) { toast(t(errorKey((e as ApiError).code)), 'error'); } finally { setBusy(false); }
        }}>{t('common.confirm')}</Button>
      </Modal>
    </div>
  );
}
