import { APP } from '../config';
/** Logo GRS — la marque maîtresse affichée partout dans le jeu. */
export function Logo({ size = 40, withName = false }: { size?: number; withName?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src={APP.logo} alt={APP.brand} style={{ height: size }} className="w-auto drop-shadow-[0_4px_12px_rgba(59,130,246,.35)]" />
      {withName && <span className="text-sm font-black tracking-[0.18em] text-white">LUDO<span className="text-gold"> ARENA</span></span>}
    </div>
  );
}
