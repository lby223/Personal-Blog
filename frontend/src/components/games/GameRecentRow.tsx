'use client'

import Link from 'next/link'
import type { GamePlayStatsResponse, GameShowcase } from '@/lib/api'
import { formatMinutes } from '@/lib/format'
import { gamesMessages } from '@/lib/gamesMessages'
import GameCover from './GameCover'

interface Props {
  playStats: GamePlayStatsResponse | null
  /** SSR 预取的最近入库列表，作为「最近在玩」数据的补充 */
  recentGames: GameShowcase[]
  locale: string
}

interface Card {
  key: string
  title: string
  href: string
  cover: string | null
  coverOk: boolean
  meta: string
}

/**
 * 「最近在玩」海报栅格：
 * - 优先 play-stats?covers=true 的近两周榜（带真实增量与竖封面）
 * - 不足 4 条时退化到 SSR 的 recent_games；再不足则降级成单行 chips
 * - cover_available=false / 无封面 → GameCover 渐变占位，不发图片请求
 */
export default function GameRecentRow({ playStats, recentGames, locale }: Props) {
  const m = gamesMessages(locale)

  const fromStats: Card[] = (playStats?.recent_games ?? [])
    .filter((item) => (item.playtime_2weeks_minutes ?? 0) > 0)
    .slice(0, 12)
    .map((item) => ({
      key: `ps-${item.appid}`,
      title: item.title,
      href: item.steam_url || `https://store.steampowered.com/app/${item.appid}`,
      cover: item.cover_portrait_url || item.cover_image_url || item.cover_url || null,
      coverOk: item.cover_available !== false,
      meta: `${formatMinutes(item.playtime_forever_minutes ?? 0, locale)} · ${formatMinutes(
        item.playtime_2weeks_minutes ?? 0,
        locale,
      )}`,
    }))

  const fromOverview: Card[] = (recentGames ?? [])
    .slice(0, 12)
    .map((game) => ({
      key: `ov-${game.id}`,
      title: game.title,
      href: game.steam_url || '#',
      cover: game.cover_portrait_url ?? game.cover_image_url ?? null,
      coverOk: game.cover_available !== false,
      meta: game.play_time > 0 ? formatMinutes(game.play_time, locale) : m.library.unplayed,
    }))

  const cards = fromStats.length >= 4 ? fromStats : fromStats.length > 0 ? fromStats : fromOverview
  const useChips = cards.length < 6

  if (cards.length === 0) {
    return (
      <section
        className="rounded-2xl border p-5"
        style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      >
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-50">{m.grids.recent}</h2>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{m.common.pending}</p>
      </section>
    )
  }

  return (
    <section aria-labelledby="games-recent-heading" className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="games-recent-heading" className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-50">
            {m.grids.recent}
          </h2>
          <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">{m.grids.recentNote}</p>
        </div>
        <Link
          href={`/${locale}/games/library`}
          className="shrink-0 rounded text-sm font-medium text-sky-600 hover:text-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400"
        >
          {m.grids.viewAll} →
        </Link>
      </div>

      {useChips ? (
        <ul className="flex flex-wrap gap-2">
          {cards.map((card) => (
            <li key={card.key}>
              <a
                href={card.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs text-gray-700 transition-colors hover:border-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300"
                style={{ borderColor: 'var(--theme-card-border)' }}
              >
                <span className="h-4 w-8 overflow-hidden rounded-sm">
                  <GameCover src={card.cover} title={card.title} variant="header" sizes="32px" available={card.coverOk} />
                </span>
                <span className="max-w-[180px] truncate">{card.title}</span>
                <span className="tabular-nums text-gray-500 dark:text-gray-400">{card.meta}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
          {cards.map((card) => (
            <li key={card.key}>
              <a
                href={card.href}
                target="_blank"
                rel="noopener noreferrer"
                title={card.title}
                className="group block overflow-hidden rounded-xl transition-transform duration-150 ease-out hover:scale-[1.05] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
              >
                <span className="relative block">
                  <GameCover src={card.cover} title={card.title} variant="portrait" sizes="150px" available={card.coverOk} />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-1.5 pt-5">
                    <span className="line-clamp-2 block text-[11px] font-medium leading-tight text-white">{card.title}</span>
                    <span className="mt-0.5 block text-[10px] tabular-nums text-white/75">{card.meta}</span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}