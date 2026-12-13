import { useSettings } from '../store/settings';
import { useAuth } from '../store/auth';
import { api } from '../lib/api';
import type { Lang } from '../lib/i18n';

const LANGS: { code: Lang; label: string }[] = [{ code: 'fr', label: 'FR' }, { code: 'ht', label: 'KR' }, { code: 'en', label: 'EN' }];

export function LanguageSwitch() {
  const lang = useSettings(s => s.language);
  const set = useSettings(s => s.set);
  const signedIn = useAuth(s => !!s.me);
  return (
    <div role="radiogroup" aria-label="Langue / Lang" className="flex rounded-xl bg-white/5 p-1">
      {LANGS.map(l => (
        <button key={l.code} role="radio" aria-checked={lang === l.code}
          onClick={() => { set({ language: l.code }); if (signedIn) void api.updateProfile({ p_language: l.code }).catch(() => {}); }}
          className={`min-h-9 rounded-lg px-3 text-xs font-bold ${lang === l.code ? 'bg-emerald text-night' : 'text-white/70'}`}>{l.label}</button>
      ))}
    </div>
  );
}
