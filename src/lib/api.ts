export function formatCurrencyBRL(value: number): string {
  const hasSubCent = Math.abs(value * 100 - Math.round(value * 100)) > 1e-6;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: hasSubCent ? 3 : 2,
    maximumFractionDigits: hasSubCent ? 4 : 2,
  }).format(value);
}

export function formatPercentSigned(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2).replace('.', ',')}%`;
}

export function formatMonthShort(ym: string): string {
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${names[idx]}/${y.slice(2)}` : ym;
}

export async function sha256HexBrowser(content: string): Promise<string> {
  try {
    const data = new TextEncoder().encode(content);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      hash = (hash * 31 + content.charCodeAt(i)) >>> 0;
    }
    return hash.toString(16).padStart(16, '0');
  }
}

export function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}
