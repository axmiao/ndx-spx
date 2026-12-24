import test from 'node:test'
import assert from 'node:assert/strict'
import { extendedMetrics } from '../src/utils/extendedMetrics.js'
const bar = (date, c) => ({ t: Date.parse(date + 'T00:00:00Z') / 1000, c })
test('latest repeated peak starts the current episode', () => {
  const bars = [bar('2026-01-01', 100), bar('2026-01-02', 80), bar('2026-01-03', 100), bar('2026-01-04', 90), bar('2026-01-05', 95)]
  const m = extendedMetrics(bars, bars.map(b => ({ dd: b.c - 100 })), [])
  assert.equal(m.durationDays, 2)
  assert.equal(m.troughClose, 90)
  assert.equal(m.recoveryProgress, 50)
  assert.ok(Math.abs(m.currentMaxDrawdown + 10) < 1e-10)
})
test('new peak has no open trough and missing periods are unavailable', () => {
  const bars = [bar('2026-01-01', 100), bar('2026-01-02', 110)]
  const m = extendedMetrics(bars, [{ dd: 0 }, { dd: 0 }], [])
  assert.equal(m.troughClose, null)
  assert.equal(m.returns[12], null)
  assert.equal(m.drawdownPercentile, null)
})
test('longest recovery durations exclude open and invalid events', () => {
  const bars = [bar('2026-01-01', 100), bar('2026-01-02', 90)]
  const events = [
    { recovered: true, peakDate: '2025-01-01', recoveryDate: '2025-01-31', recoveryDays: 10 },
    { recovered: true, peakDate: '2025-02-01', recoveryDate: '2025-02-21', recoveryDays: 15 },
    { recovered: false, peakDate: '2024-01-01', recoveryDate: '2026-01-01', recoveryDays: 999 },
    { recovered: true, peakDate: 'invalid', recoveryDate: null, recoveryDays: null },
  ]
  const m = extendedMetrics(bars, [{ dd: 0 }, { dd: -10 }], events)
  assert.equal(m.maxRecoveryDays, 15)
  assert.equal(m.maxTotalDays, 30)
  assert.equal(m.medianRecoveryDays, 12.5)
  assert.equal(m.medianTotalDays, 25)
  const empty = extendedMetrics(bars, [{ dd: 0 }, { dd: -10 }], [])
  assert.equal(empty.maxRecoveryDays, null)
  assert.equal(empty.maxTotalDays, null)
})

test('calendar return uses previous available date and clamps month end', () => {
  const bars = [bar('2026-02-27', 100), bar('2026-03-01', 120), bar('2026-03-31', 110)]
  const m = extendedMetrics(bars, bars.map(() => ({ dd: 0 })), [])
  assert.ok(Math.abs(m.returns[1] - 10) < 1e-10)
})
