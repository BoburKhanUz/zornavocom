/** Ichma-ich obyektni `a.b` kalitli tekis ro'yxatga aylantiradi (`kind` ko'rsatilmaydi). */
export function flattenPayload(o: Record<string, unknown>, prefix = ''): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(o)) {
    if (!prefix && k === 'kind') continue;
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v))
      out.push(...flattenPayload(v as Record<string, unknown>, key));
    else if (v !== undefined && v !== null && v !== '')
      out.push([key, Array.isArray(v) ? v.join(', ') : String(v)]);
  }
  return out;
}
