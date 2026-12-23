// Use UTC trading dates consistently across archives, Yahoo daily bars and manual entries.
export function normalizeBars(bars) {
  const byDate = new Map()
  for (const b of Array.isArray(bars) ? bars : []) {
    if (!b || !Number.isFinite(b.t) || !Number.isFinite(b.c) || b.c <= 0) continue
    const date = new Date(b.t * 1000)
    if (!Number.isFinite(date.getTime())) continue
    const t = Date.parse(date.toISOString().slice(0, 10) + 'T00:00:00Z') / 1000
    byDate.set(t, { t, c: b.c })
  }
  return [...byDate.values()].sort((a, b) => a.t - b.t)
}
export function windowBars(bars, asOfDate) {
  const sorted = normalizeBars(bars)
  const end = asOfDate ? new Date(asOfDate + 'T23:59:59Z') : new Date(sorted.at(-1)?.t * 1000)
  const start = new Date(end)
  start.setUTCFullYear(start.getUTCFullYear() - 5)
  start.setUTCHours(0, 0, 0, 0)
  return sorted.filter(b => b.t * 1000 >= start.getTime() && b.t * 1000 <= end.getTime())
}
export function sampleNote(bars) {
  return `实际样本：${new Date(bars[0].t * 1000).toISOString().slice(0, 10)} 至 ${new Date(bars.at(-1).t * 1000).toISOString().slice(0, 10)}（${bars.length} 个交易日；最多五年，指标仅基于此样本）`
}
