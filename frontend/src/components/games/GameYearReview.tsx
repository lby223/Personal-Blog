'use client'

import Link from 'next/link'
import { formatMinutes, formatPercent } from '@/lib/format'
import { categoryLabel, gamesMessages } from '@/lib/gamesMessages'
import GameCover from './GameCover'
import type { GameYearReviewLike } from '@/lib/api'

interface Props {
  locale: string
  review: GameYearReviewLike | null
}

interface Agg {
  key: string
  name_en?: string | null
  name_zh?: string | null
  games?: number
  minutes?: number
  share?: number
}

interface TopGame {
  appid?: number | string
  title?: string
  cover_image_url?: string | null
  steam_url?: string | null
  play_time_minutes?: number
  category?: string | null
  category_name_en?: string | null
  category_name_zh?: string | null
}

function isUnknown(name: string | null | undefined): boolean {
  const text = (name ?? '').trim().toLowerCase()
  return !text || text === '未知' || text === 'unknown' || text === 'not found' || text === 'n/a'
}

function aggName(item: Agg, locale: string): string {
  const loc = gamesMessages(locale)
  if (isUnknown(item.name_zh) && isUnknown(item.name_en)) return loc.yearReview.unknownDeveloper
  if (locale === 'zh') return item.name_zh || item.name_en || loc.yearReview.unknownDeveloper
  return item.name_en || item.name_zh || loc.yearReview.unknownDeveloper
}

/**
 * 生涯回顾（P0-2 / 设计目标 7）：
 * - ready !== true 时整块 return null，不留空卡、不占位
 * - 只展示 all_time_* 字段，并明确标注「生涯口径」，绝不出现「今年 X 小时」
 */
export default function GameYearReview({ locale, review }: Props) {
  const m = gamesMessages(locale)
  const ready = (review as { ready?: boolean } | null)?.ready
  if (!review || ready !== true) return null

  const topGames = ((review.all_time_top_games as TopGame[] | undefined) ?? []).slice(0, 6)
  const developers = ((review.all_time_top_developers as Agg[] | undefined) ?? [])
    .filter((item) => !isUnknown(item.name_zh) || !isUnknown(item.name_en))
    .slice(0, 6)
  const categories = ((review.all_time_top_categories as Agg[] | undefined) ?? []).slice(0, 6)
  const lifetimeMinutes = (review.all_time_minutes as number | undefined) ?? 0

  if (topGames.length === 0 && developers.length === 0 && categories.length === 0) return null

  return (
    <section
      className="rounded-2xl border p-3 sm:p-4"
      style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      aria-labelledby="games-year-review-heading"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="games-year-review-heading" className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-50">
          {m.yearReview.title}
        </h2>
        <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
          {m.yearReview.lifetimeBadge}
        </span>
        {lifetimeMinutes > 0 ? (
          <span className="text-xs tabular-nums text-gray-600 dark:text-gray-400">
            {formatMinutes(lifetimeMinutes, locale)}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-gray-600 dark:text-gray-400">{m.yearReview.note}</p>

      <div className="mt-3 grid gap-4 lg:grid-cols-3">
        {topGames.length > 0 ? (
          <div className="lg:col-span-2">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">
              {m.yearReview.topGames}
            </h3>
            <ol className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))' }}>
              {topGames.map((game, index) => (
                <li key={`${game.appid ?? game.title}-${index}`}>
                  <a
                    href={game.steam_url || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={game.title}
                    className="group block overflow-hidden rounded-lg transition-transform duration-150 ease-out hover:scale-[1.05] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                  >
                    <span className="relative block">
                      <GameCover src={game.cover_image_url} title={game.title} variant="portrait" sizes="110px" />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-1 pt-4">
                        <span className="line-clamp-2 block text-[10px] font-medium leading-tight text-white">
                          {game.title}
                        </span>
                        <span className="mt-0.5 block text-[10px] tabular-nums text-white/75">
                          {formatMinutes(game.play_time_minutes ?? 0, locale)}
                        </span>
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <div className="space-y-3">
          {developers.length > 0 ? (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">
                {m.yearReview.topDevelopers}
              </h3>
              <ul className="space-y-1">
                {developers.map((item) => (
                  <li key={item.key} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="truncate text-gray-800 dark:text-gray-200">{aggName(item, locale)}</span>
                    <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                      {formatMinutes(item.minutes ?? 0, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {categories.length > 0 ? (
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-400">
                {m.yearReview.topCategories}
              </h3>
              <ul className="space-y-1">
                {categories.map((item) => (
                  <li key={item.key} className="text-xs">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-gray-800 dark:text-gray-200">
                        {categoryLabel(item.key, locale, { name_zh: item.name_zh, name_en: item.name_en })}
                      </span>
                      <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                        {formatPercent((item.share ?? 0) * 100, locale, 1)}
                      </span>
                    </span>
                    <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                      <span
                        className="block h-full rounded-full bg-indigo-500/70 dark:bg-indigo-400/70"
                        style={{ width: `${Math.max(3, Math.round((item.share ?? 0) * 100))}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <p className="mt-3 text-right text-[11px] text-gray-500 dark:text-gray-400">
        <Link href={`/${locale}/games/library`} className="rounded hover:text-sky-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:text-sky-400">
          {m.grids.viewAll} →
        </Link>
      </p>
    </section>
  )
}