export function extendedMetrics(bars, series, events) {
  const last = bars.at(-1)
  let peakIndex = 0
  bars.forEach((b, i) => { if (b.c >= bars[peakIndex].c) peakIndex = i })
  const peak = bars[peakIndex]
  const underwater = last.c < peak.c
  const trough = underwater ? bars.slice(peakIndex).reduce((a, b) => b.c < a.c ? b : a) : null
  const returns = {}
  for (const months of [1, 3, 12]) {
    const target = new Date(last.t * 1000)
    const day = target.getUTCDate()
    target.setUTCDate(1)
    target.setUTCMonth(target.getUTCMonth() - months)
    const endOfMonth = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
    target.setUTCDate(Math.min(day, endOfMonth))
    const baseline = bars.findLast(b => b.t * 1000 <= target.getTime())
    returns[months] = baseline ? (last.c / baseline.c - 1) * 100 : null
  }
  const closed = events.filter(e => e.recovered)
  const median = values => {
    if (!values.length) return null
    values.sort((a, b) => a - b)
    const i = Math.floor(values.length / 2)
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
  }
  const recoveryDays = closed.map(e => e.recoveryDays).filter(d => Number.isFinite(d) && d >= 0)
  const totalDays = closed.map(e => (Date.parse(e.recoveryDate) - Date.parse(e.peakDate)) / 86400000)
    .filter(d => Number.isFinite(d) && d >= 0)
  return {
    durationDays: Math.round((last.t - peak.t) / 86400),
    drawdownPercentile: series.length >= 252 ? series.filter(b => Math.abs(b.dd) < Math.abs(series.at(-1).dd)).length / series.length * 100 : null,
    dailySampleCount: series.length,
    troughClose: trough?.c ?? null, troughTimestamp: trough?.t ?? null,
    currentMaxDrawdown: trough ? (trough.c / peak.c - 1) * 100 : null,
    reboundPct: trough ? (last.c / trough.c - 1) * 100 : null,
    daysSinceTrough: trough ? Math.round((last.t - trough.t) / 86400) : null,
    recoveryProgress: trough ? (last.c - trough.c) / (peak.c - trough.c) * 100 : null,
    returns,
    recoveredCount: closed.length,
    medianRecoveryDays: median(recoveryDays),
    medianTotalDays: median(totalDays),
    maxRecoveryDays: recoveryDays.length ? Math.max(...recoveryDays) : null,
    maxTotalDays: totalDays.length ? Math.max(...totalDays) : null,
  }
}
