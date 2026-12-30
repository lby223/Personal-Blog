'use client'

import { useEffect, useId, useState } from 'react'
import type { GamePlayStatsItem } from '@/lib/api'
import { gamesMessages } from '@/lib/gamesMessages'
import { formatMinutes, formatPercent, interpolate } from '@/lib/format'
import GameCover from './GameCover'

interface Props {
  locale: string
  items: GamePlayStatsItem[]
  /** /insights 的 longest_streak.value（天），null 表示还没算出 */
  streakDays?: number | null
}

interface Row {
  appid: string
  title: string
  steamUrl: string
  cover: string | null
  coverOk: boolean
  minutes: number
  share: number
}

type Period = 'recent' | 'forever'

/** 在玩排行：周期 tab + 横缩略图 + 相对归一进度 + 时长与占比 */
export default function GameRanking({ locale, items, streakDays = null }: Props) {
  const m = gamesMessages(locale)
  const [period, setPeriod] = useState<Period>('recent')
  const tooltipId = useId()

  // 近两周没有记录但有生涯数据时，自动落到生涯 tab，避免出现空列表
  const hasRecent = items.some((item) => (item.playtime_2weeks_minutes ?? 0) > 0)
  useEffect(() => {
    if (!hasRecent) setPeriod('forever')
  }, [hasRecent])

  const rows: Row[] = (items ?? [])
    .map((item) => {
      const cover = item.cover_portrait_url || item.cover_image_url || item.cover_url || null
      return {
        appid: String(item.appid),
        title: item.title,
        steamUrl: item.steam_url || `https://store.steampowered.com/app/${item.appid}`,
        cover,
        // cover_available === false 的条目三种 CDN 都不可用，不再发 img 请求
        coverOk: item.cover_available !== false,
        minutes: (period === 'recent' ? item.playtime_2weeks_minutes : item.playtime_forever_minutes) ?? 0,
        share: period === 'recent' ? (item.share_2weeks ?? 0) : 0,
      }
    })
    .filter((row) => row.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, period === 'recent' ? 8 : 10)

  const max = rows.length > 0 ? rows[0].minutes : 1
  const total = rows.reduce((sum, row) => sum + row.minutes, 0)
  const heading = m.ranking.tabRecent

  return (
    <section
      className="rounded-2xl border p-3 sm:p-4"
      style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      aria-label={m.ranking.tabRecent}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div role="tablist" aria-label={m.ranking.tabRecent} className="inline-flex rounded-full p-0.5" style={{ backgroundColor: 'rgba(127,127,127,0.14)' }}>
          {(['recent', 'forever'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={period === key}
              onClick={() => setPeriod(key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                period === key
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-100'
                  : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
              }`}
            >
              {key === 'recent' ? m.ranking.tabRecent : m.ranking.tabAllTime}
            </button>
          ))}
        </div>
        {streakDays && streakDays > 0 ? (
          <span className="rounded-full border px-2 py-0.5 text-[11px] text-gray-600 dark:text-gray-400" style={{ borderColor: 'var(--theme-card-border)' }}>
            {m.heatmap.streak} · {interpolate(m.heatmap.streakValue, { count: streakDays })}
          </span>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-600 dark:text-gray-400">{m.ranking.empty}</p>
      ) : (
        <ol className="space-y-0.5">
          {rows.map((row, index) => {
            // 相对归一：第一名 100%，条形宽度按比例，最小 4% 保证可见
            const ratio = max > 0 ? Math.max(4, Math.round((row.minutes / max) * 100)) : 4
            const sharePct = period === 'recent' ? row.share * 100 : total > 0 ? (row.minutes / total) * 100 : 0
            return (
              <li key={row.appid}>
                <a
                  href={row.steamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center gap-3 rounded-xl px-1.5 py-1.5 transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:bg-white/5"
                  aria-describedby={index === 0 ? tooltipId : undefined}
                >
                  <span className="w-4 shrink-0 text-right text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                    {index + 1}
                  </span>
                  <span className="relative hidden h-[40px] w-[86px] shrink-0 overflow-hidden rounded md:block">
                    <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-gray-300 to-gray-400 text-sm font-semibold text-white/90 dark:from-gray-700 dark:to-gray-800">
                      {row.title.trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="absolute inset-0">
                      <GameCover src={row.cover} title={row.title} variant="header" sizes="86px" available={row.coverOk} />
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{row.title}</span>
                      <span className="shrink-0 text-xs tabular-nums text-gray-700 dark:text-gray-300">
                        {formatMinutes(row.minutes, locale)}
                        <span className="ml-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                          {formatPercent(sharePct, locale, 1)}
                        </span>
                      </span>
                    </span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                      <span
                        className="block h-full rounded-full bg-sky-500/80 dark:bg-sky-400/80"
                        style={{ width: `${ratio}%` }}
                      />
                    </span>
                  </span>
                </a>
              </li>
            )
          })}
        </ol>
      )}
      <p id={tooltipId} className="sr-only">
        {heading}
      </p>
    </section>
  )
}