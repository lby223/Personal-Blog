'use client'

import Link from 'next/link'
import type { GameShowcase } from '@/lib/api'
import { formatDate, formatMinutes, interpolate } from '@/lib/format'
import { categoryLabel, gamesMessages } from '@/lib/gamesMessages'
import GameCover from './GameCover'

interface Props {
  locale: string
  games: GameShowcase[]
  totalGames: number
}

/** 「最近入库」海报栅格（Letterboxd 风格）；数据不足时降级为单行 chips */
export default function GamePosterGrid({ locale, games, totalGames }: Props) {
  const m = gamesMessages(locale)
  const list = (games ?? []).slice(0, 12)

  return (
    <section aria-labelledby="games-added-heading" className="space-y-2">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="games-added-heading" className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-50">
            {m.grids.recentAdded}
          </h2>
          <p className="mt-0.5 text-xs text-gray-600 dark:text-gray-400">{m.grids.recentAddedNote}</p>
        </div>
        <Link
          href={`/${locale}/games/library`}
          className="shrink-0 rounded text-sm font-medium text-sky-600 hover:text-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400"
        >
          {interpolate(m.nav.viewAllGames, { count: totalGames })} →
        </Link>
      </div>

      {list.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">{m.grids.empty}</p>
      ) : list.length < 6 ? (
        <ul className="flex flex-wrap gap-2">
          {list.map((game) => (
            <li key={game.id}>
              <a
                href={game.steam_url || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs text-gray-700 hover:border-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300"
                style={{ borderColor: 'var(--theme-card-border)' }}
              >
                <span className="h-4 w-8 overflow-hidden rounded-sm">
                  <GameCover src={game.cover_image_url} title={game.title} variant="header" sizes="32px" />
                </span>
                <span className="max-w-[180px] truncate">{game.title}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
          {list.map((game) => (
            <li key={game.id}>
              <a
                href={game.steam_url || '#'}
                target="_blank"
                rel="noopener noreferrer"
                title={game.title}
                className="group block overflow-hidden rounded-xl transition-transform duration-150 ease-out hover:scale-[1.05] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
              >
                <span className="relative block">
                  <GameCover src={game.cover_portrait_url ?? game.cover_image_url} title={game.title} variant="portrait" sizes="150px" available={game.cover_available !== false} />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-1.5 pt-5">
                    <span className="line-clamp-2 block text-[11px] font-medium leading-tight text-white">{game.title}</span>
                    <span className="mt-0.5 block text-[10px] text-white/75">
                      {categoryLabel(game.category, locale)}
                      {game.created_at ? ` · ${formatDate(game.created_at, locale)}` : ''}
                    </span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && list[0].play_time > 0 ? (
        <p className="sr-only">{formatMinutes(list[0].play_time, locale)}</p>
      ) : null}
    </section>
  )
}