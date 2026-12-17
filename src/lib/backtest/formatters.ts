export function formatUtcDateTime(ts?: number | string | null, includeSeconds = false): string {
  if (ts === undefined || ts === null || ts === '') return '—';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const iso = d.toISOString();
  const timeSlice = includeSeconds ? iso.slice(11, 19) : iso.slice(11, 16);
  return `${iso.slice(0, 10)} ${timeSlice} UTC`;
}

export function formatUtcAxisTick(ts?: number | null): string {
  if (ts === undefined || ts === null || !Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const iso = d.toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)}`;
}

export function formatLocalDateTime(ts?: number | null): string {
  if (ts === undefined || ts === null || !Number.isFinite(ts) || ts <= 0) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
