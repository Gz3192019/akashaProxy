export function fmtBytes(n: number, digits = 1): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const val = n / Math.pow(1024, i);
  const d = i === 0 ? 0 : val >= 100 ? 0 : digits;
  return `${val.toFixed(d)} ${units[i]}`;
}

export function fmtSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 KB/s';
  const kb = bps / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB/s`;
  return `${(kb / 1024).toFixed(kb / 1024 >= 100 ? 0 : 2)} MB/s`;
}

export function fmtSpeedShort(bps: number): { val: string; unit: string } {
  const s = fmtSpeed(bps);
  const idx = s.indexOf(' ');
  return { val: s.slice(0, idx), unit: s.slice(idx + 1) };
}

export function delayClass(d: number | null | undefined): 'fast' | 'ok' | 'slow' | 'bad' {
  if (d === null || d === undefined || d <= 0) return 'bad';
  if (d < 120) return 'fast';
  if (d < 260) return 'ok';
  return 'slow';
}

export function delayText(d: number | null | undefined): string {
  if (d === null || d === undefined || d <= 0) return '未测';
  return `${d} ms`;
}

export function fmtExpire(exp: number): string {
  if (!exp) return '长期有效';
  const ts = exp > 1e12 ? exp : exp * 1000;
  const d = new Date(ts);
  const left = Math.ceil((ts - Date.now()) / 86400000);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (left < 0) return `已过期 · ${date}`;
  return `${date} 到期`;
}
