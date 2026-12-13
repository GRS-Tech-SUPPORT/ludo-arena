import { useState } from 'react';
import { clsx } from 'clsx';

/** Couleurs validées (fond sombre #111827) : duel = émeraude, classique = ambre. */
export const SERIES = { duel: '#10B981', classic: '#D97706', single: '#10B981' } as const;

export function StatTile({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: 'warn' | 'ok' }) {
  return (
    <div className="card p-3 sm:p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className={clsx('mt-1 text-2xl font-black tabular-nums', tone === 'warn' && 'text-amber-400', tone === 'ok' && 'text-emerald')}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted">{hint}</div>}
    </div>
  );
}

export interface BarDatum { label: string; full: string; values: { key: string; name: string; value: number; color: string }[] }

/**
 * Histogramme en colonnes (empilées si plusieurs séries).
 * Marques fines, extrémités arrondies, 2 px d'écart entre segments, survol avec infobulle,
 * légende lorsque plusieurs séries, table de données accessible.
 */
export function BarChart({ data, title, height = 160 }: { data: BarDatum[]; title: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = data.map(d => d.values.reduce((a, v) => a + v.value, 0));
  const max = Math.max(1, ...totals);
  const series = data[0]?.values ?? [];
  const ticks = [max, Math.round(max / 2), 0];
  const h = hover !== null ? data[hover] : null;
  return (
    <figure className="card p-4">
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-bold">{title}</span>
        {series.length > 1 && (
          <span className="flex gap-3 text-xs text-muted">
            {series.map(s => <span key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>)}
          </span>
        )}
      </figcaption>
      <div className="relative flex gap-2">
        <div className="flex flex-col justify-between text-right text-[10px] tabular-nums text-muted" style={{ height }} aria-hidden>
          {ticks.map((t, i) => <span key={i}>{t}</span>)}
        </div>
        <div className="relative flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
          {ticks.map((_, i) => <div key={i} className="absolute inset-x-0 border-t border-white/5" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }} />)}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {data.map((d, i) => (
              <button key={d.full} type="button" aria-label={`${d.full} : ${d.values.map(v => `${v.name} ${v.value}`).join(', ')}`}
                onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => setHover(i)}
                className={clsx('flex h-full min-w-0 flex-1 flex-col-reverse items-stretch justify-start gap-[2px] rounded-t outline-none', hover === i && 'bg-white/5')}>
                {d.values.map((v, k) => v.value > 0 && (
                  <span key={v.key} className={clsx('block w-full', k === d.values.length - 1 || d.values.slice(k + 1).every(x => x.value === 0) ? 'rounded-t-[4px]' : '')}
                    style={{ height: `calc(${(v.value / max) * 100}% - 2px)`, background: v.color, minHeight: 3 }} />
                ))}
              </button>
            ))}
          </div>
          {h && (
            <div role="status" className="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg bg-night-3 px-2.5 py-1.5 text-xs shadow-xl ring-1 ring-white/10"
              style={{ left: `clamp(0px, calc(${((hover! + 0.5) / data.length) * 100}% - 60px), calc(100% - 120px))` }}>
              <div className="font-semibold">{h.full}</div>
              {h.values.map(v => <div key={v.key} className="flex items-center gap-1.5 tabular-nums"><span className="size-2 rounded-sm" style={{ background: v.color }} />{v.name} : {v.value}</div>)}
            </div>
          )}
        </div>
      </div>
      <div className="ml-6 mt-1.5 flex justify-between text-[10px] text-muted" aria-hidden>
        <span>{data[0]?.label}</span><span>{data[Math.floor(data.length / 2)]?.label}</span><span>{data[data.length - 1]?.label}</span>
      </div>
      <details className="mt-2 text-xs text-muted">
        <summary className="cursor-pointer">Voir les données</summary>
        <table className="mt-2 w-full text-left tabular-nums">
          <thead><tr><th className="py-1">Jour</th>{series.map(s => <th key={s.key}>{s.name}</th>)}</tr></thead>
          <tbody>{data.map(d => <tr key={d.full} className="border-t border-white/5"><td className="py-1">{d.full}</td>{d.values.map(v => <td key={v.key}>{v.value}</td>)}</tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}

/** Répartition sur deux catégories : une barre horizontale segmentée, chaque segment étiqueté. */
export function SplitBar({ items, title }: { items: { name: string; value: number; color: string }[]; title: string }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  return (
    <div className="card p-4">
      <div className="mb-3 text-sm font-bold">{title}</div>
      {total === 0 ? <p className="text-xs text-muted">Aucune partie sur la période.</p> : (
        <>
          <div className="flex h-4 gap-[2px] overflow-hidden rounded" role="img" aria-label={items.map(i => `${i.name} ${i.value}`).join(', ')}>
            {items.filter(i => i.value > 0).map(i => <div key={i.name} style={{ width: `${(i.value / total) * 100}%`, background: i.color }} />)}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {items.map(i => (
              <div key={i.name} className="flex items-center gap-2">
                <span className="size-2.5 rounded-sm" style={{ background: i.color }} />
                <span className="text-muted">{i.name}</span>
                <span className="ml-auto font-bold tabular-nums">{i.value} <span className="text-xs font-normal text-muted">({Math.round((i.value / total) * 100)} %)</span></span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
