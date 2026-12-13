import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useT } from '../lib/i18n';
export default function NotFound() {
  const t = useT();
  return (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div className="flex flex-col items-center gap-4"><Logo size={70} /><p className="text-5xl font-black">404</p>
        <Link to="/" className="rounded-xl bg-emerald px-4 py-2.5 font-semibold text-night">{t('result.lobby')}</Link></div>
    </div>
  );
}
