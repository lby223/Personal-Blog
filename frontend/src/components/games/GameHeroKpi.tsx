'use client'

import { useEffect, useMemo, useState } from 'react'
import type { GamePlayStatsItem, GamePlayStatsResponse, GameInsightsResponse, GameShowcase, GamesStats } from '@/lib/api'
import { gamesMessages } from '@/lib/gamesMessages'
import { formatMinutes, formatNumber, formatPercent, formatRelativeTime, interpolate } from '@/lib/format'
import GameCover from './GameCover'

interface SimilarItem {
  appid?: string | number
  title: string
  cover_image_url?: string | null
  cover_portrait_url?: string | null
  steam_url?: string | null
  cover_available?: boolean | null
}

interface KpiItem {
  key: string
  label: string
  value: string
  note: string
  /** 覆盖率：长数字用更小字号 */
  valueClass?: string
}

interface Props {
  stats: GamesStats | null
  locale: string
  /** SSR 已经取到的 /insights：KPI 里的吃灰库、领跑者占比、单次时长都来自它 */
  insights?: GameInsightsResponse | null
}

/** 首屏 Hero（此刻在玩 / 生涯最爱）+ 人格化 KPI + 页脚异步「随机逛一款」 */
export default function GameHeroKpi({ stats, locale, insights: insightsProp = null }: Props) {
  const m = gamesMessages(locale)
  const [now, setNow] = useState<Date | null>(null)
  const [playStats, setPlayStats] = useState<GamePlayStatsResponse | null>(null)
  const [fetchedInsights, setFetchedInsights] = useState<GameInsightsResponse | null>(null)
  // 近两周为空时的「生涯最爱」：退到全库时长第一（不阻塞首屏）
  const [topItems, setTopItems] = useState<GameShowcase[]>([])
  // SSR 优先，客户端补拉兜底
  const insights = insightsProp ?? fetchedInsights
  const [similar, setSimilar] = useState<SimilarItem[]>([])

  // 客户端取时间，避免服务端/浏览器时区差导致水合不一致
  useEffect(() => {
    setNow(new Date())
  }, [])

  // play-stats 与 similar 冷启各约 3 秒：首屏渲染后再异步补数据，绝不阻塞 SSR
  useEffect(() => {
    let alive = true
    const timer = window.setTimeout(() => {
      Promise.all([
        fetch('/api/games?type=play-stats&covers=true').then((res) => (res.ok ? res.json() : null)),
        insightsProp ? Promise.resolve(null) : fetch('/api/games?type=insights').then((res) => (res.ok ? res.json() : null)),
        fetch('/api/games?type=similar&count=6&covers=true').then((res) => (res.ok ? res.json() : null)),
        fetch('/api/games?type=list&page=1&size=4&sort_by=play_time').then((res) => (res.ok ? res.json() : null)),
      ])
        .then(([statsJson, insightsJson, similarJson, listJson]) => {
          if (listJson) {
            const raw = listJson as { items?: GameShowcase[] } | GameShowcase[]
            setTopItems((Array.isArray(raw) ? raw : (raw.items ?? [])).slice(0, 4))
          }
          if (!alive) return
          if (statsJson) setPlayStats(statsJson as GamePlayStatsResponse)
          if (insightsJson) setFetchedInsights(insightsJson as GameInsightsResponse)
          const list: SimilarItem[] = Array.isArray(similarJson)
            ? (similarJson as SimilarItem[])
            : ((similarJson as { items?: SimilarItem[] } | null)?.items ?? [])
          setSimilar(list.filter((item) => item?.cover_available !== false).slice(0, 6))
        })
        .catch(() => undefined)
    }, 300)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [insightsProp])

  const recentItems: GamePlayStatsItem[] = playStats?.recent_games ?? []
  const inGame = playStats?.in_game ?? null
  const twoWeekTop = useMemo(() => {
    const sorted = [...recentItems].sort((a, b) => (b.playtime_2weeks_minutes ?? 0) - (a.playtime_2weeks_minutes ?? 0))
    const top = sorted[0]
    return top && (top.playtime_2weeks_minutes ?? 0) > 0 ? top : null
  }, [recentItems])
  const recentPlayedCount = recentItems.filter((item) => (item.playtime_2weeks_minutes ?? 0) > 0).length
  // 生涯最爱：全库时长第一，且必须是最近玩过的一款（避免推荐一款多年没碰的游戏）
  const lifetimeFavorite: GamePlayStatsItem | null = useMemo(() => {
    if (inGame || twoWeekTop) return null
    const top = topItems.find((item) => item.last_played_on) ?? topItems[0]
    if (!top) return null
    return {
      appid: String(top.appid ?? top.steam_appid ?? top.id),
      title: top.title,
      cover_image_url: top.cover_image_url ?? null,
      cover_portrait_url: top.cover_portrait_url ?? null,
      cover_hero_url: top.cover_hero_url ?? null,
      cover_available: top.cover_available ?? null,
      steam_url: top.steam_url ?? (top.steam_appid ? `https://store.steampowered.com/app/${top.steam_appid}` : null),
      playtime_2weeks_minutes: top.playtime_2weeks_minutes ?? 0,
      playtime_forever_minutes: top.play_time_minutes ?? 0,
      last_played_on: top.last_played_on ?? null,
    }
  }, [inGame, topItems, twoWeekTop])
  // 用户两张竖封面 + Steam header 图（浏览器直连 Steam CDN，不经过图片优化代理）
  const heroPortrait = useMemo<GamePlayStatsItem | null>(() => {
    if (twoWeekTop) {
      return {
        ...twoWeekTop,
        cover_image_url: twoWeekTop.cover_header_url || twoWeekTop.cover_hero_url || twoWeekTop.cover_portrait_url || twoWeekTop.cover_image_url,
      }
    }
    if (lifetimeFavorite) {
      const top = topItems.find((item) => String(item.appid ?? item.steam_appid) === lifetimeFavorite.appid)
      return { ...lifetimeFavorite, cover_image_url: top?.cover_image_url ?? lifetimeFavorite.cover_image_url }
    }
    return null
  }, [lifetimeFavorite, topItems, twoWeekTop])
  const headline: GamePlayStatsItem | null = inGame ?? twoWeekTop ?? lifetimeFavorite
  const isFavoriteMode = !inGame && !twoWeekTop

  // 「生涯最爱」模式下补一句事实：这款上一次玩是哪天（后端 last_played_on / insights.note）
  const favoriteLastPlayed =
    isFavoriteMode && headline?.last_played_on
      ? interpolate(m.hero.favoriteLastPlayed, { date: headline.last_played_on.slice(0, 10) })
      : ''

  const totalMinutes = stats?.total_play_time ?? 0
  const totalGames = stats?.total_games ?? 0
  const backlog = insights?.backlog?.value ?? null
  const topShare = insights?.top_share?.value ?? null
  const avgSession = insights?.avg_session?.value ?? null

  const kpis: KpiItem[] = useMemo(() => {
    const list: KpiItem[] = [
      {
        key: 'total_time',
        label: m.kpi.totalTime,
        // 7 位数字（12,166 小时）在 5 列 KPI 里会被 truncate 成「12,166...」，压缩字号并允许换行
        valueClass: 'text-lg sm:text-xl',
        value: totalMinutes > 0 ? formatMinutes(totalMinutes, locale) : '—',
        note: interpolate(m.kpi.totalTimeNote, {
          games: formatNumber(totalGames, locale),
          avg: totalGames > 0 && totalMinutes > 0 ? formatMinutes(Math.round(totalMinutes / totalGames), locale) : '—',
        }),
      },
      {
        key: 'total_games',
        label: m.kpi.gamesOwned,
        value: formatNumber(totalGames, locale),
        note: interpolate(m.kpi.gamesOwnedNote, { count: formatNumber(recentPlayedCount, locale) }),
      },
      {
        key: 'backlog',
        label: m.kpi.backlog,
        value: typeof backlog === 'number' ? formatNumber(backlog, locale) : '—',
        note: typeof backlog === 'number' ? m.kpi.backlogNote : m.kpi.valueUnavailable,
      },
      {
        key: 'top_share',
        label: m.kpi.leaderShare,
        // 后端 top_share 是 0-1 小数，展示时 ×100
        value: typeof topShare === 'number' ? formatPercent(topShare * 100, locale, 0) : '—',
        note:
          typeof topShare === 'number'
            ? interpolate(m.kpi.leaderShareNote, { game: insights?.top_share?.top_game?.title ?? '—' })
            : m.kpi.topShareFallback,
      },
      {
        key: 'avg_session',
        label: m.kpi.avgSession,
        // P0：value=null（快照不足）写「数据积累中」，绝不显示数字
        value: typeof avgSession === 'number' ? formatMinutes(avgSession, locale) : `累积中`,
        note: typeof avgSession === 'number' ? m.kpi.avgSessionNote : m.kpi.avgSessionPending,
      },
    ]
    return list
  }, [avgSession, backlog, locale, m, recentPlayedCount, topShare, totalGames, totalMinutes, insights])

  const updatedText =
    playStats?.last_snapshot_at && now
      ? interpolate(m.hero.updatedAt, { time: formatRelativeTime(playStats.last_snapshot_at, locale, now) })
      : ''

  if (!headline) {
    return (
      <section className="space-y-3">
        <div
          className="rounded-2xl border p-6"
          style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
        >
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-50">{m.hero.noData}</h2>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{m.hero.emptyBody}</p>
        </div>
        <KpiGrid kpis={kpis} ariaLabel={m.kpi.ariaLabel} />
        <SimilarStrip items={similar} title={m.hero.similar} />
      </section>
    )
  }

  return (
    <section className="space-y-3" aria-labelledby="games-hero-heading">
      <div
        className="relative overflow-hidden rounded-2xl border"
        style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      >
        <div className="absolute inset-0">
          <GameCover
            src={headline.cover_hero_url || headline.cover_image_url}
            title={headline.title}
            variant="hero"
            sizes="(max-width: 1024px) 100vw, 760px"
            available={headline.cover_available ?? undefined}
            priority
          />
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/92 via-slate-950/72 to-slate-950/25" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-transparent to-slate-950/20" />
          {/* 局部遮罩：Hero 图常见大面积浅色，全局渐变不够时这里兜底保证正文对比度 */}
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/55 to-transparent sm:via-slate-950/30" aria-hidden="true" />
        </div>

        <div className="relative flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-6">
          <div className="w-[84px] shrink-0 sm:w-[104px]">
            <GameCover
              src={heroPortrait?.cover_image_url || headline.cover_image_url}
              title={headline.title}
              variant="portrait"
              sizes="104px"
              available={headline.cover_available ?? undefined}
              priority
            />
          </div>
          <div className="min-w-0 flex-1 text-white">
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-sky-300">
              {inGame ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" /> : null}
              {inGame ? m.hero.playingNow : isFavoriteMode ? m.hero.mostPlayed : m.hero.nowPlaying}
            </p>
            <h2 id="games-hero-heading" className="mt-1 text-xl font-bold leading-tight sm:text-2xl">
              {headline.title}
            </h2>
            <p className="mt-1 text-sm text-white/85">
              {isFavoriteMode ? m.hero.favoriteSubtitle : m.hero.nowSubtitle}
            </p>
            {favoriteLastPlayed ? <p className="mt-0.5 text-xs text-white/70">{favoriteLastPlayed}</p> : null}
            <p className="mt-3 text-sm tabular-nums text-white/90">
              {interpolate(m.hero.forever, { time: formatMinutes(headline.playtime_forever_minutes ?? 0, locale) })}
              {' · '}
              {interpolate(m.hero.lastTwoWeeks, { time: formatMinutes(headline.playtime_2weeks_minutes ?? 0, locale) })}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {headline.steam_url ? (
                <a
                  href={headline.steam_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-900 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                >
                  {m.hero.openSteam} ↗
                </a>
              ) : null}
            </div>
          </div>
        </div>

        {updatedText ? (
          <p className="relative px-4 pb-3 text-right text-[11px] tabular-nums text-white/70 sm:px-6">{updatedText}</p>
        ) : null}
      </div>

      <KpiGrid kpis={kpis} ariaLabel={m.kpi.ariaLabel} />
      <SimilarStrip items={similar} title={m.hero.similar} />
    </section>
  )
}

function KpiGrid({ kpis, ariaLabel }: { kpis: KpiItem[]; ariaLabel: string }) {
  return (
    <dl
      className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-2xl border p-3 sm:grid-cols-3 lg:grid-cols-5"
      style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      aria-label={ariaLabel}
    >
      {kpis.map((kpi) => (
        <div key={kpi.key} className="min-w-0 px-1 py-1">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-gray-600 dark:text-gray-400">
            {kpi.label}
          </dt>
          <dd
            className={`mt-0.5 break-words font-bold tabular-nums tracking-tight text-gray-900 dark:text-gray-50 ${kpi.valueClass ?? 'truncate text-xl'}`}
          >
            {kpi.value}
          </dd>
          <dd className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-gray-600 dark:text-gray-400">{kpi.note}</dd>
        </div>
      ))}
    </dl>
  )
}

function SimilarStrip({ items, title }: { items: SimilarItem[]; title: string }) {
  if (items.length === 0) return null
  return (
    <div
      className="rounded-2xl border p-3"
      style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
    >
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">{title}</h3>
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {items.map((item) => (
          <li key={String(item.appid ?? item.title)} className="shrink-0">
            <a
              href={item.steam_url || `https://store.steampowered.com/app/${item.appid}`}
              target="_blank"
              rel="noopener noreferrer"
              title={item.title}
              className="block w-[92px] overflow-hidden rounded-lg transition duration-150 ease-out hover:scale-[1.04] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
            >
              <span className="relative block">
                <GameCover
                  src={item.cover_portrait_url || item.cover_image_url}
                  title={item.title}
                  variant="capsule"
                  sizes="92px"
                  available={item.cover_available ?? undefined}
                />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-1 pt-3">
                  <span className="line-clamp-2 block text-[10px] font-medium leading-tight text-white">{item.title}</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}