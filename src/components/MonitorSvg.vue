<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { fmtNum, fmtPct } from '../utils/format'
import { downloadSvg, downloadPng } from '../utils/download'

const props = defineProps({
  title: { type: String, default: '指数回撤与修复监控' },
  symbolLabel: { type: String, default: '' },
  metrics: { type: Object, required: true },
  volatility: { type: Object, default: () => ({}) },
  recentCloses: { type: Array, default: () => [] },
  sourceNote: { type: String, default: '' },
  maxDrawdownText: { type: String, default: '' },
  theme: { type: String, default: 'dark' },
  vix: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  events: { type: Array, default: () => [] }
})

const cardDetails = computed(() => {
  const m = props.metrics
  const pct = v => v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
  const day = v => v == null ? '—' : `${v} 自然日`
  const date = t => t == null ? '—' : new Date(t * 1000).toISOString().slice(0, 10)
  const dev = n => m[`ma${n}`] > 0 ? (m.latestClose / m[`ma${n}`] - 1) * 100 : null
  return [
    [['本轮最深回撤', pct(m.currentMaxDrawdown)], ['5年内最深回撤', pct(-m.maxDrawdown5y)],
     ['历史日分位', m.drawdownPercentile == null ? '样本不足' : `${m.drawdownPercentile.toFixed(1)}%`], ['分位样本', `${m.dailySampleCount ?? 0} 个交易日`]],
    [['谷底反弹', pct(m.reboundPct)], ['本轮谷底日期', date(m.troughTimestamp)],
     ['本轮谷底价格', m.troughClose == null ? '无未修复回撤' : fmtNum(m.troughClose)], ['谷底至峰值修复进度', pct(m.recoveryProgress)]],
    [['谷底至今', day(m.daysSinceTrough)], ['峰值恢复中位数', day(m.medianTotalDays)],
     ['谷底恢复中位数', day(m.medianRecoveryDays)], ['已修复 / 全部≥5%事件', `${m.recoveredCount ?? 0} / ${m.eventCount ?? 0}`],
     ['谷底恢复最长', day(m.maxRecoveryDays)], ['峰值恢复最长', day(m.maxTotalDays)]],
    [['近1月 / 3月收益', `${pct(m.returns?.[1])} / ${pct(m.returns?.[3])}`], ['近1年 / YTD收益', `${pct(m.returns?.[12])} / ${pct(m.ytd)}`],
     ['距50日 / 200日均线', `${pct(dev(50))} / ${pct(dev(200))}`], [props.vix ? `${props.vix.label} · ${props.vix.date}` : 'VIX / VXN', props.vix ? `${props.vix.value.toFixed(2)} · 日变动 ${pct(props.vix.changePct)}` : '不可用或不适用']]
  ]
})
const CARD_HEIGHT = 280
const CARD_GAP = 26
const CARD_STEP = CARD_HEIGHT + CARD_GAP
const CARD_TOP = 180
const CARD_EXTRA = 38 // 卡片三新增一行补充指标
const FOOTER_TOP = CARD_TOP + 4 * CARD_STEP + CARD_EXTRA
const svgHeight = computed(() => FOOTER_TOP + 176)
const svgRef = ref(null)
const previewOpen = ref(false)
const previewContainer = ref(null)

const palette = computed(() => props.theme === 'light'
  ? {
      bgFrom: '#eef2ff', bgTo: '#c7d2fe',
      card: '#ffffff', cardOpacity: 0.72,
      border: '#6366f1', text: '#312e81', textDim: '#4338ca',
      dimOpacity: 0.7, grid: '#6366f1', accent: '#06b6d4'
    }
  : {
      bgFrom: '#0a1628', bgTo: '#1a3a6b',
      card: '#1a3a6b', cardOpacity: 0.55,
      border: '#FFD700', text: '#FFD700', textDim: '#FFD700',
      dimOpacity: 0.7, grid: '#FFD700', accent: '#FFD700'
    })

const drawdownColor = computed(() => {
  const dd = Number(props.metrics.drawdown)
  const light = props.theme === 'light'
  if (dd >= -5) return light ? '#059669' : '#4ade80'
  if (dd >= -10) return light ? '#ca8a04' : '#FFD700'
  if (dd >= -20) return light ? '#ea580c' : '#fb923c'
  return light ? '#dc2626' : '#f87171'
})

const maxDd = computed(() => {
  const v = Number(props.metrics.maxDrawdown5y)
  return v > 0 ? v : 40
})

const ddBarWidth = computed(() => {
  const cur = Math.abs(Number(props.metrics.drawdown))
  return Math.min(cur / maxDd.value, 1) * 260
})

const ddTicks = computed(() => {
  const max = maxDd.value
  return [0.25, 0.5, 0.75, 1].map(r => Math.round(max * r))
})

const drawdownText = computed(() => Number(props.metrics.drawdown).toFixed(2) + '%')
const recoveryText = computed(() => Number(props.metrics.recovery).toFixed(2) + '%')
const durationText = computed(() => props.metrics.durationDays + ' 天')
const latestText = computed(() => fmtNum(props.metrics.latestClose))
const dailyText = computed(() => '日涨跌 ' + fmtPct(props.metrics.dailyChangePct))
const ytdText = computed(() => {
  if (props.metrics.ytd == null) return '数据不足'
  const v = Number(props.metrics.ytd)
  return (v >= 0 ? '+' : '') + v.toFixed(2) + '%'
})
const highText = computed(
  () => '样本期最高收盘价 ' + fmtNum(props.metrics.highPoint) + '（' + props.metrics.highDate + '）'
)

const vixText = computed(() => {
  const v = props.vix
  if (!v) return ''
  const sign = v.changePct >= 0 ? '+' : ''
  const label = v.label || 'VIX'
  return `${label}：${v.value.toFixed(2)}（${sign}${v.changePct.toFixed(2)}%）`
})

const sparkline = computed(() => {
  const data = props.recentCloses || []
  if (data.length < 2) return null
  const w = 180, h = 60
  const xs = data.map((_, i) => (i / (data.length - 1)) * w)
  const cs = data.map(d => d.c)
  const min = Math.min(...cs), max = Math.max(...cs)
  const ys = cs.map(c => h - ((c - min) / (max - min || 1)) * h)
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')

  const maxIdx = cs.indexOf(max)
  const minIdx = cs.indexOf(min)
  const lastX = xs[xs.length - 1], lastY = ys[ys.length - 1]

  return {
    d, lastX, lastY, w, h,
    maxPoint: { x: xs[maxIdx], y: ys[maxIdx], value: max },
    minPoint: { x: xs[minIdx], y: ys[minIdx], value: min }
  }
})
const percentileText = computed(() => {
  const v = props.metrics.drawdownPercentile
  const total = props.metrics.dailySampleCount ?? 0
  if (v == null) return '当前回撤历史日分位：样本不足（至少252个交易日）'
  return `当前回撤历史日分位：${v.toFixed(1)}%（${total} 个交易日，严格小于当前深度的比例）`
})

const recoveryProgressText = computed(() => {
  const v = props.metrics.recoveryProgress
  if (v == null) return '恢复进度：--'
  return `恢复进度：${v.toFixed(0)}%（从谷底反弹）`
})

const maStateText = computed(() => {
  const s = props.metrics.maState || '数据不足'
  return `趋势：${s}`
})

const recoveryRatio = computed(() => {
  const h = Number(props.metrics.highPoint)
  const c = Number(props.metrics.latestClose)
  if (!h || !c) return 0.5
  return Math.min(c / h, 1)
})

// 本次回撤的修复进度：谷底 → 当前 → 峰值
const recoveryScale = computed(() => {
  const h = Number(props.metrics.highPoint)
  const c = Number(props.metrics.latestClose)
  const trough = props.metrics.troughClose
  if (!(h > 0) || !(c > 0) || trough == null || h <= trough) return null
  const progress = Math.min(Math.max((c - trough) / (h - trough), 0), 1)
  return { peak: h, trough, current: c, progress, gapPct: ((h - c) / c) * 100 }
})

const durationScale = computed(() => {
  const days = (props.events || []).filter(e => e.recovered && e.recoveryDate)
    .map(e => (Date.parse(e.recoveryDate) - Date.parse(e.peakDate)) / 86400000)
    .filter(d => Number.isFinite(d) && d >= 0).sort((a, b) => a - b)
  if (!days.length) return null
  const mid = Math.floor(days.length / 2)
  const median = days.length % 2 ? days[mid] : (days[mid - 1] + days[mid]) / 2
  const cur = Number(props.metrics.durationDays)
  if (!Number.isFinite(cur) || cur < 0) return null
  // 历史已修复事件的最长时长为固定 100%，不随本次时长变化。
  const max = days[days.length - 1]
  if (max <= 0) return null
  const currentPct = cur / max * 100
  return {
    median, cur, max, currentPct,
    currentWidth: Math.min(currentPct, 100) / 100 * 260,
    medianWidth: median / max * 260,
  }
})

defineExpose({ svgRef })

function onDownloadSvg() {
  downloadSvg(svgRef.value, 'index_monitor.svg')
}
function onDownloadPng() {
  downloadPng(svgRef.value, 'index_monitor.png')
}

function openPreview() {
  previewOpen.value = true
  document.body.style.overflow = 'hidden'
  nextTick(() => {
    if (previewContainer.value && svgRef.value) {
      previewContainer.value.innerHTML = ''
      const clone = svgRef.value.cloneNode(true)
      clone.setAttribute('class', 'block w-full h-auto')
      previewContainer.value.appendChild(clone)
    }
  })
}
function closePreview() {
  previewOpen.value = false
  document.body.style.overflow = ''
  if (previewContainer.value) previewContainer.value.innerHTML = ''
}
function onKeydown(e) {
  if (e.key === 'Escape' && previewOpen.value) closePreview()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  document.body.style.overflow = ''
})
</script>

<template>
  <div class="flex flex-col items-center gap-3 w-full">
    <div class="flex gap-3 flex-wrap justify-center">
      <button class="px-6 py-2.5 border border-gold rounded-lg bg-navy-card text-gold font-bold text-sm hover:bg-gold hover:text-navy-bg transition-colors" @click="onDownloadSvg">下载 SVG</button>
      <button class="px-6 py-2.5 border border-gold rounded-lg bg-navy-card text-gold font-bold text-sm hover:bg-gold hover:text-navy-bg transition-colors" @click="onDownloadPng">下载 PNG</button>
      <button class="px-6 py-2.5 border border-gold rounded-lg bg-navy-card text-gold font-bold text-sm hover:bg-gold hover:text-navy-bg transition-colors" @click="openPreview">预览图片</button>
    </div>

    <div class="relative w-full max-w-[800px] rounded-xl overflow-hidden shadow-2xl">
      <div v-if="loading" class="absolute inset-0 z-10 flex items-center justify-center bg-black/40 backdrop-blur-sm">
        <div class="flex items-center gap-2 text-gold text-sm">
          <span class="inline-block w-4 h-4 border-2 border-gold border-t-transparent rounded-full animate-spin"></span>
          加载中…
        </div>
      </div>

      <svg ref="svgRef" xmlns="http://www.w3.org/2000/svg" width="800" :height="svgHeight" :viewBox="`0 0 800 ${svgHeight}`" class="block w-full h-auto">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" :stop-color="palette.bgFrom" />
            <stop offset="100%" :stop-color="palette.bgTo" />
          </linearGradient>
          <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
            <feDropShadow dx="0" dy="4" stdDeviation="8" flood-color="#000000" flood-opacity="0.35" />
          </filter>
        </defs>
        <rect width="800" :height="svgHeight" fill="url(#bg)" />

        <text x="400" y="78" text-anchor="middle" font-size="52" font-weight="bold" :fill="palette.text"
              font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ title }}</text>
        <text x="400" y="122" text-anchor="middle" font-size="22" :fill="palette.textDim" :opacity="palette.dimOpacity"
              font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
          {{ symbolLabel }} ｜ 数据截止：{{ metrics.latestDate }}
        </text>
        <line x1="120" y1="150" x2="680" y2="150" :stroke="palette.grid" stroke-width="1" opacity="0.35" />

        <!-- 卡片 1：左文右图 -->
        <g filter="url(#shadow)">
          <rect x="70" y="180" width="660" :height="CARD_HEIGHT" rx="18" :fill="palette.card" :fill-opacity="palette.cardOpacity" :stroke="palette.border" stroke-width="1.5" />

          <!-- 左侧文字 -->
          <text x="260" y="248" text-anchor="middle" font-size="24" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">当前回撤比例</text>
          <text x="260" y="303" text-anchor="middle" font-size="46" font-weight="bold" :fill="drawdownColor" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ drawdownText }}</text>
          <text x="260" y="340" text-anchor="middle" font-size="16" :fill="palette.textDim" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
            满量程 = 样本期最大回撤 {{ maxDd.toFixed(1) }}%
          </text>

          <!-- 右侧进度条 -->
          <g transform="translate(420, 290)">
            <rect x="0" y="-12" width="260" height="24" rx="6" :fill="palette.grid" opacity="0.15" />
            <rect x="0" y="-12" :width="ddBarWidth" height="24" rx="6" :fill="drawdownColor" />
            <text x="130" y="1" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold" :fill="palette.text" :stroke="palette.card" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill">当前回撤 {{ drawdownText }}</text>
            <g v-for="t in ddTicks" :key="t">
              <line :x1="(t / maxDd) * 260" y1="18" :x2="(t / maxDd) * 260" y2="22" :stroke="palette.grid" stroke-width="1" opacity="0.4" />
              <text :x="(t / maxDd) * 260" y="28" text-anchor="middle" font-size="16" :fill="palette.textDim" >{{ t }}%</text>
            </g>
            <text x="0" y="-28" font-size="16" :fill="palette.textDim" >回撤深度</text>
          </g>
        </g>

        <!-- 卡片 2：左文右图 -->
        <g filter="url(#shadow)" :transform="`translate(0, ${CARD_STEP - 216})`">
          <rect x="70" y="396" width="660" :height="CARD_HEIGHT" rx="18" :fill="palette.card" :fill-opacity="palette.cardOpacity" :stroke="palette.border" stroke-width="1.5" />

          <!-- 左侧文字 -->
          <text x="260" y="464" text-anchor="middle" font-size="24" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">回到样本期高点所需涨幅</text>
          <text x="260" y="524" text-anchor="middle" font-size="46" font-weight="bold" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ recoveryText }}</text>
          <text v-if="recoveryScale" x="260" y="560" text-anchor="middle" font-size="16" :fill="palette.textDim" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
            本次回撤：谷底 {{ fmtNum(recoveryScale.trough) }} → 峰值 {{ fmtNum(recoveryScale.peak) }}
          </text>

          <!-- 右侧：本次回撤修复进度（谷底 → 当前 → 峰值） -->
          <g v-if="recoveryScale" transform="translate(430, 497)">
            <!-- 加高进度条，将百分比固定在条内中央，避免低进度时文字溢出 -->
            <rect x="0" y="-12" width="260" height="24" rx="6" :fill="palette.grid" opacity="0.15" />
            <rect x="0" y="-12" :width="recoveryScale.progress * 260" height="24" rx="6" :fill="palette.accent" />

            <!-- 标签 -->
            <text x="0" y="-28" text-anchor="start" font-size="16" :fill="palette.textDim" >谷底</text>
            <text x="260" y="-28" text-anchor="end" font-size="16" :fill="palette.textDim" >峰值</text>

            <!-- 百分比不随进度位置移动，0% 与 100% 均完整显示 -->
            <text x="130" y="1" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold" :fill="palette.text" :stroke="palette.card" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill">
              已修复 {{ (recoveryScale.progress * 100).toFixed(0) }}%
            </text>
            <text x="130" y="46" text-anchor="middle" font-size="16" :fill="palette.textDim" >
              距峰值还需 {{ recoveryText }}
            </text>
          </g>
        </g>

        <!-- 卡片 3：左文右图 -->
        <g filter="url(#shadow)" :transform="`translate(0, ${2 * (CARD_STEP - 216)})`">
          <rect x="70" y="612" width="660" :height="CARD_HEIGHT + CARD_EXTRA" rx="18" :fill="palette.card" :fill-opacity="palette.cardOpacity" :stroke="palette.border" stroke-width="1.5" />

          <!-- 左侧文字 -->
          <text x="260" y="680" text-anchor="middle" font-size="24" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">本次回撤持续时间</text>
          <text x="260" y="740" text-anchor="middle" font-size="46" font-weight="bold" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ durationText }}</text>
          <text
            v-if="durationScale"
            x="260"
            y="780"
            text-anchor="middle"
            font-size="16"
            :fill="palette.textDim"
            font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif"
          >
            从最近一次高点起算 · 自然日
          </text>

          <!-- 右侧：共用零起点的时长对比，标签不随条长移动 -->
          <g transform="translate(430, 648)" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
            <template v-if="durationScale">
              <text x="0" y="0" font-size="17" :fill="palette.text">本次已持续</text>
              <text x="260" y="0" text-anchor="end" font-size="18" font-weight="bold" :fill="palette.text">{{ durationScale.cur }} 天</text>
              <rect x="0" y="16" width="260" height="24" rx="6" :fill="palette.grid" opacity="0.15" />
              <rect x="0" y="16" :width="durationScale.currentWidth" height="24" rx="6" :fill="drawdownColor">
                <title>本次回撤已持续 {{ durationScale.cur }} 个自然日，从最近一次高点起算</title>
              </rect>
              <text x="130" y="29" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold" :fill="palette.text" :stroke="palette.card" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill">{{ durationScale.currentPct.toFixed(1) }}%{{ durationScale.currentPct > 100 ? '（已超出）' : '' }}</text>

              <text x="0" y="68" font-size="17" :fill="palette.text">历史恢复中位数</text>
              <text x="260" y="68" text-anchor="end" font-size="18" font-weight="bold" :fill="palette.text">{{ durationScale.median }} 天</text>
              <rect x="0" y="84" width="260" height="24" rx="6" :fill="palette.grid" opacity="0.15" />
              <rect x="0" y="84" :width="durationScale.medianWidth" height="24" rx="6" :fill="palette.accent">
                <title>历史已修复的≥5%回撤，从峰值至恢复的时长中位数：{{ durationScale.median }} 个自然日</title>
              </rect>
              <text x="130" y="97" dominant-baseline="middle" text-anchor="middle" font-size="16" font-weight="bold" :fill="palette.text" :stroke="palette.card" stroke-width="3" stroke-linejoin="round" paint-order="stroke fill">{{ (durationScale.median / durationScale.max * 100).toFixed(1) }}%</text>

              <text x="0" y="140" font-size="17" :fill="palette.text">近5年最长（100%）</text>
              <text x="260" y="140" text-anchor="end" font-size="18" font-weight="bold" :fill="palette.text">{{ durationScale.max }} 天</text>
            </template>
            <template v-else>
              <text x="130" y="36" text-anchor="middle" font-size="17" :fill="palette.textDim">暂无可比较的历史恢复样本</text>
              <text x="130" y="66" text-anchor="middle" font-size="14" :fill="palette.textDim">仅统计已修复的 ≥5% 回撤</text>
            </template>
          </g>
        </g>

        <!-- 卡片 4：左文右图 -->
        <g filter="url(#shadow)" :transform="`translate(0, ${3 * (CARD_STEP - 216) + CARD_EXTRA})`">
          <rect x="70" y="828" width="660" :height="CARD_HEIGHT" rx="18" :fill="palette.card" :fill-opacity="palette.cardOpacity" :stroke="palette.border" stroke-width="1.5" />

          <!-- 左侧文字 -->
          <text x="260" y="896" text-anchor="middle" font-size="24" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">最新收盘价</text>
          <text x="260" y="950" text-anchor="middle" font-size="42" font-weight="bold" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ latestText }}</text>
          <text x="260" y="990" text-anchor="middle" font-size="16" :fill="palette.textDim" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ dailyText }}</text>

          <!-- 右侧迷你走势图：带最高/最低收盘价标识 -->
          <g v-if="sparkline" transform="translate(460, 897)">
            <path :d="sparkline.d" fill="none" :stroke="palette.accent" stroke-width="1.8" />

            <!-- 最高点 -->
            <circle :cx="sparkline.maxPoint.x" :cy="sparkline.maxPoint.y" r="3" :fill="palette.accent" />
            <text
              :x="sparkline.maxPoint.x"
              :y="sparkline.maxPoint.y - 7"
              text-anchor="middle"
              font-size="16"
              :fill="palette.text"
            >
              {{ fmtNum(sparkline.maxPoint.value) }}
            </text>

            <!-- 最低点 -->
            <circle :cx="sparkline.minPoint.x" :cy="sparkline.minPoint.y" r="3" :fill="drawdownColor" />
            <text
              :x="sparkline.minPoint.x"
              :y="sparkline.minPoint.y + 18"
              text-anchor="middle"
              font-size="16"
              :fill="drawdownColor"
            >
              {{ fmtNum(sparkline.minPoint.value) }}
            </text>

            <!-- 最新点 -->
            <circle :cx="sparkline.lastX" :cy="sparkline.lastY" r="3" :fill="palette.accent" />

            <text x="0" y="80" font-size="16" :fill="palette.textDim" >近60日</text>
          </g>
        </g>

        <g v-for="(rows, cardIndex) in cardDetails" :key="cardIndex"
           :transform="`translate(0, ${CARD_TOP + cardIndex * CARD_STEP + (cardIndex > 2 ? CARD_EXTRA : 0)})`"
           font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
          <line x1="94" x2="706" y1="192" y2="192" :stroke="palette.grid" opacity="0.2" />
          <g v-for="(row, i) in rows" :key="row[0]" :transform="`translate(${94 + (i % 2) * 320}, ${224 + Math.floor(i / 2) * 38})`">
            <text x="0" y="0" font-size="14" :fill="palette.textDim">{{ row[0] }}</text>
            <text x="292" y="0" text-anchor="end" font-size="15" font-weight="bold" :fill="palette.text">{{ row[1] }}</text>
          </g>
        </g>
        <g :transform="`translate(0, ${FOOTER_TOP - 1038})`">
        <!-- 辅助指标条 -->
        <rect x="70" y="1038" width="660" height="82" rx="14" :fill="palette.card" fill-opacity="0.35" :stroke="palette.border" stroke-width="1" stroke-opacity="0.5" />
        <text x="400" y="1068" text-anchor="middle" font-size="17" :fill="palette.text" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ highText }}</text>
        <text x="400" y="1100" text-anchor="middle" font-size="14" :fill="palette.textDim" font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">{{ sourceNote }}</text>
       
        </g>
        <g font-family="Microsoft YaHei, Noto Sans CJK SC, Source Han Sans SC, sans-serif">
          <text x="400" :y="svgHeight - 54" text-anchor="middle" font-size="13" :fill="palette.textDim">口径：样本最高收盘价；时间按自然日；—表示数据不足或不适用</text>
          <text x="400" :y="svgHeight - 32" text-anchor="middle" font-size="13" :fill="palette.textDim">区间收益取目标日期当天或之前的交易日；恢复统计仅含已修复事件</text>
          <text x="400" :y="svgHeight - 10" text-anchor="middle" font-size="13" :fill="palette.textDim">统计受样本截断影响，不用于预测恢复日期；VIX/VXN与历史波动率不同</text>
        </g>
      </svg>
    </div>

    <Teleport to="body">
      <div v-if="previewOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4" @click.self="closePreview">
        <div class="relative w-full max-w-[min(92vw,720px)] max-h-[92vh] overflow-auto rounded-xl">
          <button class="absolute top-2 right-2 z-10 w-10 h-10 rounded-full bg-black/60 text-gold text-xl leading-none flex items-center justify-center hover:bg-gold hover:text-navy-bg transition-colors" @click="closePreview" aria-label="关闭预览">×</button>
          <div ref="previewContainer" class="w-full"></div>
        </div>
      </div>
    </Teleport>
  </div>
</template>