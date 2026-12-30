'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type {
  GameCalendarLike,
  GameInsightsResponse,
  GamePlayStatsItem,
  GamePlayStatsResponse,
  GameShowcase,
  GamesOverviewResponse,
  GameYearReviewLike,
} from '@/lib/api'
import { formatMinutes, formatNumber, formatRelativeTime, interpolate } from '@/lib/format'
import { gamesMessages } from '@/lib/gamesMessages'
import GameHeroKpi from '@/components/games/GameHeroKpi'
import GameRanking from '@/components/games/GameRanking'
import GameHeatmap from '@/components/games/GameHeatmap'
import GameRecentRow from '@/components/games/GameRecentRow'
import GamePosterGrid from '@/components/games/GamePosterGrid'
import GameYearReview from '@/components/games/GameYearReview'

interface Props {
  locale: string
  overview: GamesOverviewResponse | null
  playStats: GamePlayStatsResponse | null
  insights: GameInsightsResponse | null
  calendar: GameCalendarLike | null
  yearReview: GameYearReviewLike | null
}

/** 内容区唯一排版入口：Banner 之后的所有模块（h1 已在 Banner 中，这里最高用 h2） */
export default function GamesContent({ locale, overview, playStats, insights, calendar, yearReview }: Props) {
  const m = gamesMessages(locale)
  const totalGames = overview?.stats?.total_games ?? 0
  const recentGames: GameShowcase[] = overview?.recent_games ?? []

  // play-stats / insights 冷启慢：服务端没拿到时由客户端补一次
  const [stats, setStats] = useState<GamePlayStatsResponse | null>(playStats)
  const [insight, setInsight] = useState<GameInsightsResponse | null>(insights)
  useEffect(() => {
    if (playStats && insights) return
    let alive = true
    const timer = window.setTimeout(() => {
      Promise.all([
        playStats ? Promise.resolve(playStats) : fetch('/api/games?type=play-stats&covers=true').then((r) => (r.ok ? r.json() : null)),
        insights ? Promise.resolve(insights) : fetch('/api/games?type=insights').then((r) => (r.ok ? r.json() : null)),
      ])
        .then(([statsJson, insightsJson]) => {
          if (!alive) return
          if (statsJson) setStats(statsJson as GamePlayStatsResponse)
          if (insightsJson) setInsight(insightsJson as GameInsightsResponse)
        })
        .catch(() => undefined)
    }, 300)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [insights, playStats])

  const recentItems: GamePlayStatsItem[] = stats?.recent_games ?? []
  const streakDays = insight?.longest_streak?.value ?? null
  const updatedText = stats?.last_snapshot_at ? formatRelativeTime(stats.last_snapshot_at, locale) : ''
  const summaryLine =
    totalGames > 0
      ? `${formatNumber(totalGames, locale)} ${m.common.gamesUnit} · ${formatMinutes(
          overview?.stats?.total_play_time ?? 0,
          locale,
        )}${updatedText ? ` · ${interpolate(m.hero.updatedAt, { time: updatedText })}` : ''}`
      : ''

  return (
    <div className="space-y-5">
      <GameHeroKpi stats={overview?.stats ?? null} insights={insight} locale={locale} />

      <section aria-labelledby="games-ranking-heading" className="space-y-2">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 id="games-ranking-heading" className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-50">
              {m.ranking.title}
            </h2>
            <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">{summaryLine}</p>
          </div>
          <Link
            href={`/${locale}/games/library`}
            className="shrink-0 rounded text-sm font-medium text-sky-600 hover:text-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400"
          >
            {interpolate(m.nav.viewAllGames, { count: formatNumber(totalGames, locale) })} →
          </Link>
        </div>
        <GameRanking locale={locale} items={recentItems} streakDays={streakDays} />
      </section>

      {/* 周热度 + 最近在玩：移动端并排太挤，桌面两列；不足数据时整卡不渲染 */}
      <GameHeatmap locale={locale} calendar={calendar} insights={insight} />

      <GameRecentRow locale={locale} playStats={stats} recentGames={recentGames} />

      <GamePosterGrid locale={locale} games={recentGames} totalGames={totalGames} />
      <GameYearReview locale={locale} review={yearReview} />
    </div>
  )
}