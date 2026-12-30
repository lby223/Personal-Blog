/**
 * 统一时长格式化（P0-8）：全站唯一实现，禁止再写第二套。
 * - 千分位、小时/分钟分档、四语单位
 * - < 60 分钟 → 分钟；>= 60 分钟 → 小时（一位小数，四语单位后缀）
 * - 0 / 负数 → 「未游玩」语义的温度值（按 locale）
 */
const LOCALE_MAP: Record<string, string> = {
  zh: 'zh-CN',
  'zh-TW': 'zh-TW',
  'zh-HK': 'zh-HK',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
}

export type GameLocale = string

export function toGameLocale(locale: string | undefined | null): string {
  if (!locale) return 'zh-CN'
  const lower = locale.toLowerCase()
  if (lower.startsWith('zh-tw') || lower.startsWith('zh-hk') || lower.includes('hant')) return 'zh-TW'
  if (lower.startsWith('zh')) return 'zh-CN'
  if (lower.startsWith('ja')) return 'ja-JP'
  if (lower.startsWith('ko')) return 'ko-KR'
  if (lower.startsWith('en')) return 'en-US'
  return LOCALE_MAP[lower] ?? 'zh-CN'
}

const UNITS: Record<string, { hour: string; minute: string; lessThanOne: string; none: string }> = {
  'zh-CN': { hour: '小时', minute: '分钟', lessThanOne: '不足 1 分钟', none: '未游玩' },
  'zh-TW': { hour: '小時', minute: '分鐘', lessThanOne: '不足 1 分鐘', none: '未遊玩' },
  'en-US': { hour: 'h', minute: 'min', lessThanOne: '<1 min', none: 'Not played' },
  'ja-JP': { hour: '時間', minute: '分', lessThanOne: '1 分未満', none: '未プレイ' },
  'ko-KR': { hour: '시간', minute: '분', lessThanOne: '1분 미만', none: '플레이 안 함' },
}

function unitTable(locale: string) {
  return UNITS[toGameLocale(locale)] ?? UNITS['zh-CN']
}

export function formatNumber(value: number, locale: string): string {
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(toGameLocale(locale), { maximumFractionDigits: 0 }).format(value)
}

/** ratio 传 0-100 的百分数 */
export function formatPercent(value: number, locale: string, digits = 0): string {
  if (!Number.isFinite(value)) return '—'
  return `${new Intl.NumberFormat(toGameLocale(locale), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)}%`
}

export interface FormatMinutesOptions {
  /** 大于等于该分钟数时改用小时展示，默认 60 */
  hourThreshold?: number
  /** 小时保留几位小数，默认 1 */
  digits?: number
  /** 是否在小时数超过 1000 时用千分位（默认 true） */
  group?: boolean
}

export function formatMinutes(minutes: number | null | undefined, locale: string, options: FormatMinutesOptions = {}): string {
  const unit = unitTable(locale)
  const total = typeof minutes === 'number' && Number.isFinite(minutes) ? Math.round(minutes) : 0
  if (total <= 0) return unit.none
  const threshold = options.hourThreshold ?? 60
  const digits = options.digits ?? 1
  if (total < threshold) {
    if (total < 1) return unit.lessThanOne
    return `${formatNumber(total, locale)} ${unit.minute}`
  }
  const hours = total / 60
  const rounded = digits > 0 ? Number(hours.toFixed(digits)) : Math.round(hours)
  const grouped =
    options.group === false
      ? String(rounded)
      : new Intl.NumberFormat(toGameLocale(locale), {
          minimumFractionDigits: digits > 0 && rounded % 1 !== 0 ? 1 : 0,
          maximumFractionDigits: digits,
        }).format(rounded)
  return `${grouped} ${unit.hour}`
}

/** 模板插值：'{count} 款' + {count: '431'} */
export function interpolate(template: string, vars: Record<string, string | number>): string {
  if (!template) return ''
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key]
    return value === undefined || value === null ? match : String(value)
  })
}

export function parseIso(input: string | null | undefined): Date | null {
  if (!input) return null
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(input) ? input : `${input}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

export function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86400000)
}

const RELATIVE: Record<string, (n: number) => string> = {
  'zh-CN': (n) => (n <= 0 ? '今天' : n === 1 ? '昨天' : `${n} 天前`),
  'en-US': (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`),
  'ja-JP': (n) => (n <= 0 ? '今日' : n === 1 ? '昨日' : `${n} 日前`),
  'ko-KR': (n) => (n <= 0 ? '오늘' : n === 1 ? '어제' : `${n}일 전`),
}

/** 相对时间：数据快照一般是整日粒度，所以按「天」表达，避免「1 天前 × 8 条」这类误导 */
export function formatRelativeTime(input: string | null | undefined, locale: string, now: Date = new Date()): string {
  const date = parseIso(input)
  if (!date) return ''
  const diffMinutes = Math.round((now.getTime() - date.getTime()) / 60000)
  const key = toGameLocale(locale)
  if (diffMinutes < 60 && diffMinutes >= 0) {
    const mins = Math.max(1, diffMinutes)
    if (key === 'zh-CN') return `${mins} 分钟前`
    if (key === 'zh-TW') return `${mins} 分鐘前`
    if (key === 'en-US') return `${mins} min ago`
    if (key === 'ja-JP') return `${mins} 分前`
    return `${mins}분 전`
  }
  const days = Math.max(0, daysBetween(date, now))
  const fmt = RELATIVE[key] ?? RELATIVE['zh-CN']
  return fmt(days)
}

const OPTIONS: Record<string, Intl.DateTimeFormatOptions> = {
  zh: { year: 'numeric', month: '2-digit', day: '2-digit' },
  en: { year: 'numeric', month: 'short', day: '2-digit' },
  ja: { year: 'numeric', month: '2-digit', day: '2-digit' },
  ko: { year: 'numeric', month: '2-digit', day: '2-digit' },
}

/** 绝对日期（P0-5）：'2026-12-29' → '2026/12/29'；withoutYear 时省略年份 */
export function formatDate(
  input: string | null | undefined,
  locale: string,
  options: { withYear?: boolean; withTime?: boolean } = {},
): string {
  if (!input) return ''
  const key = toGameLocale(locale)
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(input)
  const date = dateOnly ? new Date(`${input}T00:00:00Z`) : parseIso(input)
  if (!date || Number.isNaN(date.getTime())) return ''
  const base = OPTIONS[key.slice(0, 2)] ?? OPTIONS.zh
  const withYear = options.withYear !== undefined ? options.withYear : !dateOnly
  const fmtOptions: Intl.DateTimeFormatOptions = { ...base }
  if (!withYear) delete fmtOptions.year
  if (options.withTime) {
    fmtOptions.hour = '2-digit'
    fmtOptions.minute = '2-digit'
  }
  if (dateOnly) fmtOptions.timeZone = 'UTC'
  return new Intl.DateTimeFormat(key, fmtOptions).format(date)
}