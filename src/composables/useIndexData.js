import { ref } from 'vue'
import { fmtDate } from '../utils/format'
import { extendedMetrics } from '../utils/extendedMetrics.js'
import { normalizeBars, windowBars, sampleNote } from '../utils/bars.js'

const WORKER_URL = import.meta.env.VITE_WORKER_URL || 'https://ndx-proxy.bugvsdebug.workers.dev'
const RANGE = '5y'
const INTERVAL = '1d'
const CACHE_KEY = 'index_bars_v2_'
const ARCHIVE_BASE = `${import.meta.env.BASE_URL}archive`
const VIX_CACHE_PREFIX = 'vix_cache_v1_'

function loadCache(symbol) {
  try { return normalizeBars(JSON.parse(localStorage.getItem(CACHE_KEY + symbol) || '[]')) } catch { return [] }
}
function saveCache(symbol, bars) {
  try { localStorage.setItem(CACHE_KEY + symbol, JSON.stringify(normalizeBars(bars))) } catch {}
}
async function fetchWithTimeout(url) {
  return fetch(url, { signal: AbortSignal.timeout(15000) })
}

function loadVixCache(symbol) {
  try { return JSON.parse(localStorage.getItem(VIX_CACHE_PREFIX + symbol) || 'null') } catch { return null }
}
function saveVixCache(symbol, data) {
  try { localStorage.setItem(VIX_CACHE_PREFIX + symbol, JSON.stringify(data)) } catch {}
}
function clearVixCache(symbol) {
  try { localStorage.removeItem(VIX_CACHE_PREFIX + symbol) } catch {}
}

function calcYtd(bars) {
  if (!bars || bars.length < 2) return null
  const last = bars[bars.length - 1]
  const lastYear = new Date(last.t * 1000).getUTCFullYear()
  const baseline = bars.findLast(b => new Date(b.t * 1000).getUTCFullYear() < lastYear)
  if (!baseline || baseline.c <= 0) return null
  return ((last.c - baseline.c) / baseline.c) * 100
}

function buildDrawdownSeries(bars) {
  let peak = -Infinity
  return bars.map(b => {
    if (b.c > peak) peak = b.c
    return { t: b.t, dd: ((b.c - peak) / peak) * 100 }
  })
}

function detectDrawdownEvents(bars, threshold = 5) {
  const events = []
  let peak = -Infinity
  let peakBar = null
  let inDrawdown = false
  let peakBeforeDrawdown = -Infinity
  let peakBeforeBar = null
  let trough = Infinity
  let troughBar = null

  for (const b of bars) {
    if (b.c >= peak) {
      if (inDrawdown && troughBar && peakBeforeBar) {
        events.push({
          peakDate: fmtDate(peakBeforeBar.t),
          peakClose: peakBeforeDrawdown,
          troughDate: fmtDate(troughBar.t),
          troughClose: trough,
          depth: ((trough - peakBeforeDrawdown) / peakBeforeDrawdown) * 100,
          recovered: true,
          recoveryDate: fmtDate(b.t),
          recoveryDays: Math.round((b.t - troughBar.t) / 86400)
        })
      }
      peak = b.c
      peakBar = b
      inDrawdown = false
      trough = Infinity
      troughBar = null
      continue
    }

    const dd = ((b.c - peak) / peak) * 100

    if (!inDrawdown) {
      if (dd <= -threshold) {
        inDrawdown = true
        peakBeforeDrawdown = peak
        peakBeforeBar = peakBar
        trough = b.c
        troughBar = b
      }
    } else {
      if (b.c < trough) {
        trough = b.c
        troughBar = b
      }
      if (b.c >= peakBeforeDrawdown) {
        events.push({
          peakDate: fmtDate(peakBeforeBar.t),
          peakClose: peakBeforeDrawdown,
          troughDate: fmtDate(troughBar.t),
          troughClose: trough,
          depth: ((trough - peakBeforeDrawdown) / peakBeforeDrawdown) * 100,
          recovered: true,
          recoveryDate: fmtDate(b.t),
          recoveryDays: Math.round((b.t - troughBar.t) / 86400)
        })
        inDrawdown = false
        trough = Infinity
        troughBar = null
        if (b.c >= peak) {
          peak = b.c
          peakBar = b
        }
      }
    }
  }

  if (inDrawdown && troughBar && peakBeforeBar) {
    events.push({
      peakDate: fmtDate(peakBeforeBar.t),
      peakClose: peakBeforeDrawdown,
      troughDate: fmtDate(troughBar.t),
      troughClose: trough,
      depth: ((trough - peakBeforeDrawdown) / peakBeforeDrawdown) * 100,
      recovered: false,
      recoveryDays: null
    })
  }

  return events
}

function calcVolatility(bars) {
  if (!bars || bars.length < 2) {
    return { ma20Dev: 0, ma60Dev: 0, ma200Dev: 0, vol20: 0 }
  }
  const closes = bars.map(b => b.c)
  const last = closes[closes.length - 1]
  const ma = (n) => {
    if (closes.length < n) return null
    const slice = closes.slice(-n)
    return slice.reduce((a, b) => a + b, 0) / n
  }
  const dev = (m) => (m && m > 0 ? ((last - m) / m) * 100 : 0)
  const ma20 = ma(20), ma60 = ma(60), ma200 = ma(200)

  let vol20 = 0
  if (closes.length >= 21) {
    const rets = []
    for (let i = closes.length - 20; i < closes.length; i++) {
      rets.push(Math.log(closes[i] / closes[i - 1]))
    }
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1)
    vol20 = Math.sqrt(variance) * Math.sqrt(252) * 100
  }
  return { ma20Dev: dev(ma20), ma60Dev: dev(ma60), ma200Dev: dev(ma200), vol20 }
}

// 回撤分位数：历史已修复回撤中，比当前更深的比例（越大越深）
function calcDrawdownPercentile(currentDrawdown, events) {
  const closed = (events || []).filter(e => e.recovered)
  if (closed.length === 0) return null
  const depths = closed.map(e => Math.abs(e.depth)).sort((a, b) => a - b)
  const cur = Math.abs(currentDrawdown)
  const lighter = depths.filter(d => d < cur).length
  return (lighter / depths.length) * 100
}

// 恢复进度：从谷底反弹的幅度占“谷底到峰值”的比例
function calcRecoveryProgress(bars) {
  if (!bars || bars.length < 2) return null
  let peakIdx = -1, peak = -Infinity
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].c > peak) { peak = bars[i].c; peakIdx = i }
  }
  let trough = Infinity, troughIdx = -1
  for (let i = peakIdx + 1; i < bars.length; i++) {
    if (bars[i].c < trough) { trough = bars[i].c; troughIdx = i }
  }
  if (troughIdx === -1) return null
  const last = bars[bars.length - 1].c
  const denom = peak - trough
  if (denom <= 0) return null
  return ((last - trough) / denom) * 100
}

// 50/200 均线状态
function calcMaState(bars) {
  if (!bars || bars.length < 200) return { ma50: null, ma200: null, state: '数据不足' }
  const closes = bars.map(b => b.c)
  const ma = (n) => closes.slice(-n).reduce((a, b) => a + b, 0) / n
  const ma50 = ma(50), ma200 = ma(200)
  const last = closes[closes.length - 1]
  let state = '震荡'
  if (ma50 > ma200 && last > ma50) state = '多头排列'
  else if (ma50 < ma200 && last < ma50) state = '空头排列'
  else if (ma50 > ma200) state = '多头回调'
  else state = '空头反弹'
  return { ma50, ma200, state }
}

// 波动率指数：纳指100 用 VXN，标普500 用 VIX，其他不显示
function vixSymbolFor(symbol) {
  if (symbol === '^NDX') return { code: '%5EVXN', label: 'VXN' }
  if (symbol === '^GSPC') return { code: '%5EVIX', label: 'VIX' }
  return null
}

async function fetchVix(symbol, asOfDate) {
  const cfg = vixSymbolFor(symbol)
  if (!cfg) return null

  // 1) 归档优先
  try {
    const resp = await fetchWithTimeout(`${ARCHIVE_BASE}/${cfg.label}.json`)
    if (resp.ok) {
      const json = await resp.json()
      if (Array.isArray(json) && json.length >= 2) {
        const eligible = json.filter(b => !asOfDate || b.date <= asOfDate).sort((a, b) => a.date.localeCompare(b.date))
        if (eligible.length < 2) return null
        const last = eligible[eligible.length - 1]
        const prev = eligible[eligible.length - 2]
        if (last.close > 0 && prev.close > 0) {
          return {
            label: cfg.label,
            value: last.close,
            changePct: ((last.close - prev.close) / prev.close) * 100,
            date: last.date,
            updatedAt: Date.now()
          }
        }
      }
    }
  } catch {}

  if (asOfDate) return null
  // 2) Worker 实时
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${cfg.code}?range=1mo&interval=1d`
  const proxyUrl = `${WORKER_URL}?url=${encodeURIComponent(target)}`
  const resp = await fetchWithTimeout(proxyUrl)
  if (!resp.ok) throw new Error('波动率指数 HTTP ' + resp.status)
  const json = await resp.json()
  const result = json?.chart?.result?.[0]
  if (!result) throw new Error('波动率指数结构异常')

  const closes = result.indicators?.quote?.[0]?.close || []
  const valid = []
  for (let i = 0; i < closes.length; i++) {
    const c = closes[i]
    if (c != null && isFinite(c) && c > 0) valid.push({ t: result.timestamp[i], c })
  }
  if (valid.length < 2) throw new Error('波动率指数数据不足')

  const last = valid[valid.length - 1]
  const prev = valid[valid.length - 2]
  return {
    label: cfg.label,
    value: last.c,
    changePct: ((last.c - prev.c) / prev.c) * 100,
    date: fmtDate(last.t),
    updatedAt: Date.now()
  }
}

export function useIndexData() {
  const metrics = ref({
    highPoint: 0, highDate: '', latestClose: 0, latestDate: '',
    dailyChangePct: 0, drawdown: 0, recovery: 0, durationDays: 0, ytd: 0,
    drawdownPercentile: null, recoveryProgress: null, maState: '数据不足',
    ma50: null, ma200: null,
    eventCount: 0,
    maxDrawdown5y:0,
  })
  const series = ref([])
  const events = ref([])
  const volatility = ref({ ma20Dev: 0, ma60Dev: 0, ma200Dev: 0, vol20: 0 })
  const compareData = ref([])
  const status = ref('')
  const statusError = ref(false)
  const debug = ref('')
  const sourceNote = ref('')
  const isHistorical = ref(false)
  const recentCloses = ref([])
  const vix = ref(null)

  async function fetchBars(symbol, asOfDate) {
    const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${RANGE}&interval=${INTERVAL}`
    const proxyUrl = `${WORKER_URL}?url=${encodeURIComponent(target)}`
    const resp = await fetchWithTimeout(proxyUrl)
    if (!resp.ok) throw new Error('Worker 返回 HTTP ' + resp.status)
    const json = await resp.json()
    const result = json?.chart?.result?.[0]
    if (!result) throw new Error('Yahoo 返回结构异常')

    const meta = result.meta || {}
    const timestamps = result.timestamp || []
    const adj = result.indicators?.adjclose?.[0]?.adjclose
    const closes = adj && adj.length === timestamps.length
      ? adj : result.indicators?.quote?.[0]?.close || []

    let bars = []
    for (let i = 0; i < timestamps.length; i++) {
      const c = closes[i]
      if (c == null || !isFinite(c) || c <= 0) continue
      bars.push({ t: timestamps[i], c })
    }
    if (bars.length < 2) throw new Error('有效数据不足')

    if (asOfDate) {
      const endTs = Math.floor(new Date(asOfDate + 'T23:59:59Z').getTime() / 1000)
      bars = bars.filter(b => b.t <= endTs)
      if (bars.length < 2) throw new Error('所选日期之前有效数据不足')
    }
    return { bars, meta, rawCount: timestamps.length }
  }

  async function fetchFromArchive(symbol) {
    const code = symbol.replace('^', '')
    const resp = await fetchWithTimeout(`${ARCHIVE_BASE}/${code}.json`)
    if (!resp.ok) throw new Error('归档不存在')
    const json = await resp.json()
    if (!Array.isArray(json) || json.length < 2) throw new Error('归档数据不足')
    return json.map(b => ({
      t: Math.floor(new Date(b.date + 'T00:00:00Z').getTime() / 1000),
      c: b.close
    }))
  }

  function computeAll(bars, meta, asOfDate) {
    let highPoint = -Infinity, highBar = null
    for (const b of bars) if (b.c > highPoint) { highPoint = b.c; highBar = b }

    const highDate = fmtDate(highBar.t)
    const latestClose = bars[bars.length - 1].c
    const latestDate = fmtDate(bars[bars.length - 1].t)

    const prevClose = bars.length >= 2 ? bars[bars.length - 2].c : latestClose
    const drawdown = ((latestClose - highPoint) / highPoint) * 100
    const recovery = ((highPoint - latestClose) / latestClose) * 100
    const dailyChangePct = ((latestClose - prevClose) / prevClose) * 100
    const highTs = highBar ? highBar.t : bars[bars.length - 1].t
    const latestTs = bars[bars.length - 1].t
    const durationDays = Math.max(0, Math.round((latestTs - highTs) / 86400))
    const ytd = calcYtd(bars)
    const recent = bars.slice(-60).map(b => ({ t: b.t, c: b.c }))

    const eventsForPercentile = detectDrawdownEvents(bars, 5)
    const lastEvent = eventsForPercentile[eventsForPercentile.length - 1]
    const currentDepth = lastEvent && !lastEvent.recovered
      ? Math.abs(lastEvent.depth)
      : Math.abs(drawdown)
    const drawdownPercentile = calcDrawdownPercentile(currentDepth, eventsForPercentile)
    const recoveryProgress = calcRecoveryProgress(bars)
    const maState = calcMaState(bars)

    const drawdownSeries = buildDrawdownSeries(bars)
    const maxDrawdown5y = Math.abs(Math.min(...drawdownSeries.map(b => b.dd)))
    const extra = extendedMetrics(bars, drawdownSeries, eventsForPercentile)


    return {
      metrics: {
        highPoint, highDate, latestClose, latestDate,
        dailyChangePct, drawdown, recovery, durationDays, ytd,
        drawdownPercentile,
        recoveryProgress,
        maState: maState.state,
        ma50: maState.ma50,
        ma200: maState.ma200,
        eventCount: eventsForPercentile.length,
        maxDrawdown5y,
        ...extra,
      },
      series: drawdownSeries,
      events: eventsForPercentile,
      volatility: calcVolatility(bars),
      recentCloses: recent
    }
  }

  function applyResult(result) {
    metrics.value = result.metrics
    series.value = result.series
    events.value = result.events
    volatility.value = result.volatility
    recentCloses.value = result.recentCloses
  }

  let requestId = 0
  let activeSymbol = '^NDX'
  let activeBars = []
  async function refresh(symbol, asOfDate = null, compareSymbols = [], preserve = false) {
    const id = ++requestId
    activeBars = symbol === activeSymbol ? activeBars : []
    activeSymbol = symbol
    compareSymbols = [...compareSymbols]
    if (!preserve) {
      metrics.value = null
      series.value = []
      events.value = []
      recentCloses.value = []
      compareData.value = []
      vix.value = null
      sourceNote.value = ''
    }
    statusError.value = false
    isHistorical.value = !!asOfDate
    status.value = asOfDate
      ? `正在获取截至 ${asOfDate} 的历史数据…`
      : '正在获取数据…'
    debug.value = ''

    // VIX/VXN 并行获取，不阻塞主流程
    const vixPromise = (async () => {
      try {
        const fresh = await fetchVix(symbol, asOfDate)
        if (id !== requestId) return
        if (fresh) {
          vix.value = fresh
          if (!asOfDate) saveVixCache(symbol, fresh)
        } else {
          vix.value = null
          if (!asOfDate) clearVixCache(symbol)
        }
      } catch {
        if (id !== requestId) return
        const cached = asOfDate ? null : loadVixCache(symbol)
        vix.value = cached || null
      }
    })()

    // 归档优先，历史快照在同一序列上截取
    {
      try {
        const archiveBars = windowBars(await fetchFromArchive(symbol), asOfDate)
        if (archiveBars.length < 2) throw new Error('归档有效数据不足')
        if (id !== requestId) return
        const result = computeAll(archiveBars, null, asOfDate)
        activeBars = archiveBars
        if (!asOfDate) saveCache(symbol, archiveBars)
        applyResult(result)
        sourceNote.value = '数据来源：每日归档（GitHub Actions 自动快照）'
        const stale = !asOfDate && Date.now() - archiveBars.at(-1).t * 1000 > 4 * 86400000
        status.value = `${stale ? '⚠️ 归档可能已过期' : '✅ 已读取归档'}，数据截止 ${result.metrics.latestDate}`
        statusError.value = stale
        debug.value = sampleNote(archiveBars)
        await loadCompare(compareSymbols, asOfDate, id)
        await vixPromise
        return
      } catch (e) {
        console.warn('归档读取失败，回退 Worker：', e.message)
      }
    }

    // Worker 实时（历史模式或归档失败）
    try {
      const { bars: fetched, meta, rawCount } = await fetchBars(symbol, asOfDate)
      if (id !== requestId) return
      const bars = windowBars(fetched, asOfDate)
      if (bars.length < 2) throw new Error('有效数据不足')
      activeBars = bars
      if (!asOfDate) saveCache(symbol, bars)
      const result = computeAll(bars, meta, asOfDate)
      applyResult(result)
      sourceNote.value = asOfDate
        ? `数据来源：Yahoo Finance（截至 ${asOfDate} 的历史快照）`
        : '数据来源：Yahoo Finance（近5年日线，经 Worker 代理）'
      status.value = `✅ ${asOfDate ? '历史快照' : '自动更新'}成功，数据截止 ${result.metrics.latestDate}`
      debug.value = sampleNote(bars)
      await loadCompare(compareSymbols, asOfDate, id)
      await vixPromise
    } catch (e) {
      if (id !== requestId) return
      console.warn('获取失败：', e.message)
      const bars = loadCache(symbol)
      if (bars.length >= 2) {
        const filtered = windowBars(bars, asOfDate)
        if (filtered.length >= 2) {
          activeBars = filtered
          const result = computeAll(filtered, null, asOfDate)
          applyResult(result)
          debug.value = sampleNote(filtered)
          sourceNote.value = '数据来源：本地缓存'
          statusError.value = true
          status.value = `⚠️ 获取失败（${e.message}），已用本地缓存。`
          await vixPromise
          return
        }
      }
      statusError.value = true
      status.value = `⚠️ 获取失败（${e.message}），无可用缓存。`
      await vixPromise
    }
  }

  const compareLoading = ref(false)
  const compareError = ref('')
  let compareRequestId = 0
  async function loadCompare(compareSymbols, asOfDate, id) {
    const compareId = ++compareRequestId
    compareError.value = ''
    compareData.value = compareData.value.filter(c => compareSymbols.includes(c.symbol))
    compareLoading.value = compareSymbols.length > 0
    if (!compareSymbols || compareSymbols.length === 0) {
      compareData.value = []
      return
    }
    const results = await Promise.all(
      compareSymbols.map(async (s) => {
        try {
          let cb
          try { cb = await fetchFromArchive(s) }
          catch { cb = (await fetchBars(s, asOfDate)).bars }
          cb = windowBars(cb, asOfDate)
          if (cb.length < 2) throw new Error('对比数据不足')
          return { symbol: s, label: s, series: buildDrawdownSeries(cb) }
        } catch {
          return null
        }
      })
    )
    if (id === requestId && compareId === compareRequestId) {
      compareData.value = results.filter(Boolean)
      compareLoading.value = false
      const failed = compareSymbols.filter(s => !results.some(r => r?.symbol === s))
      compareError.value = failed.length ? `无法获取对比数据：${failed.join('、')}，请重试。` : ''
    }
  }

  function applyManual({ date, close }, symbol) {
    ++requestId
    if (symbol !== activeSymbol) activeBars = []
    activeSymbol = symbol
    if (!date || !isFinite(close) || close <= 0) { alert('请输入有效日期和收盘价'); return }
    const t = Date.parse(date + 'T00:00:00Z') / 1000
    if (!Number.isFinite(t)) { alert('请输入有效日期'); return }
    const bars = normalizeBars([...loadCache(activeSymbol), ...activeBars]).filter(b => b.t !== t)
    bars.push({ t, c: Number(close) })
    const mapped = windowBars(bars)
    if (mapped.length < 2) {
      saveCache(symbol, mapped)
      activeBars = mapped
      metrics.value = null
      series.value = []; events.value = []; compareData.value = []; vix.value = null
      statusError.value = false
      isHistorical.value = false
      status.value = '已保存，至少需要两个交易日才能计算指标'
      return
    }
    saveCache(activeSymbol, mapped)
    activeBars = mapped
    compareData.value = []
    vix.value = null
    const result = computeAll(mapped, null, null)
    applyResult(result)
    debug.value = sampleNote(mapped)
    sourceNote.value = '数据来源：手动录入'
    statusError.value = false
    isHistorical.value = false
    status.value = `已录入 ${date} 收盘 ${close}`
  }

  return {
    metrics, series, events, volatility, recentCloses, compareData, vix,
    status, statusError, debug, sourceNote, isHistorical,
    refresh, applyManual, compareLoading, compareError,
    refreshCompare: (symbols, date) => loadCompare([...symbols], date, requestId),
    invalidate: () => { ++requestId; ++compareRequestId; compareLoading.value = false }
  }
}