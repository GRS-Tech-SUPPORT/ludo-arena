export const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);
export function duration(s: number | null | undefined): string {
  if (!s || s < 0) return '—';
  const m = Math.floor(s / 60), r = s % 60;
  return m ? `${m} min ${r.toString().padStart(2, '0')} s` : `${r} s`;
}
export function dateFmt(iso: string | null | undefined, lang: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
}
export function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}
export const uuid = () => crypto.randomUUID();
