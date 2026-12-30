'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GameShowcase, GamesListResponse } from '@/lib/api'
import { formatDate, formatMinutes, interpolate } from '@/lib/format'
import { categoryLabel, gamesMessages } from '@/lib/gamesMessages'
import GameCover from '@/components/games/GameCover'

interface Props {
  locale: string
  initialQuery: Record<string, string>
}

type SortKey = 'play_time' | 'title' | 'created_at'
const PAGE_SIZE = 24

const SORT_API: Record<SortKey, 'play_time' | 'title' | 'created_at'> = {
  play_time: 'play_time',
  title: 'title',
  created_at: 'created_at',
}

export default function GameLibraryClient({ locale, initialQuery }: Props) {
  const m = gamesMessages(locale)
  const router = useRouter()

  const [search, setSearch] = useState(initialQuery.q ?? '')
  const [debounced, setDebounced] = useState(initialQuery.q ?? '')
  const [sort, setSort] = useState<SortKey>(
    initialQuery.sort === 'title' || initialQuery.sort === 'created_at' ? initialQuery.sort : 'play_time',
  )
  const [category, setCategory] = useState(initialQuery.category ?? '')
  const [page, setPage] = useState(Number(initialQuery.page) > 0 ? Number(initialQuery.page) : 1)
  const [data, setData] = useState<GamesListResponse | null>(null)
  const [allItems, setAllItems] = useState<GameShowcase[]>([])
  const [loading, setLoading] = useState(true)
  const gridRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  // 筛选条件变 -> 回第 1 页
  useEffect(() => {
    setPage(1)
  }, [debounced, sort, category])

  // 状态 -> 地址栏（可分享、可后退）
  useEffect(() => {
    const params = new URLSearchParams()
    if (debounced) params.set('q', debounced)
    if (sort !== 'play_time') params.set('sort', sort)
    if (category) params.set('category', category)
    if (page > 1) params.set('page', String(page))
    const qs = params.toString()
    router.replace(qs ? `/${locale}/games/library?${qs}` : `/${locale}/games/library`, { scroll: false })
  }, [debounced, sort, category, page, locale, router])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ type: 'list', page: String(page), size: String(PAGE_SIZE), sort_by: SORT_API[sort] })
      if (category) params.set('category', category)
      const res = await fetch(`/api/games?${params.toString()}`)
      const json = res.ok ? ((await res.json()) as GamesListResponse | null) : null
      setData(json)
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [page, sort, category])

  useEffect(() => {
    void load()
  }, [load])

  // 品类下拉的选项来源：全量一次拉取（size=600 足够覆盖当前 431 款），只做客户端聚合
  useEffect(() => {
    let alive = true
    fetch('/api/games?type=list&page=1&size=600&sort_by=play_time')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: GamesListResponse | null) => {
        if (alive && json?.items) setAllItems(json.items as GameShowcase[])
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // 品类清单：浏览全量（搜索为空时）按数据里实际存在的品类聚合，避免历史脏值（如"未归类"）串进筛选
  const categories = useMemo(() => {
    const map = new Map<string, number>()
    const source = !debounced && allItems.length > 0 ? allItems : ((data?.items ?? []) as GameShowcase[])
    for (const g of source) {
      const key = (g.category ?? '').trim()
      if (!key) continue
      map.set(key, (map.get(key) ?? 0) + 1)
    }
    return [...map.entries()].map(([key, count]) => ({ category: key, count })).sort((a, b) => b.count - a.count)
  }, [allItems, data, debounced])

  const items: GameShowcase[] = useMemo(() => {
    const list = data?.items ?? []
    if (!debounced) return list
    const needle = debounced.toLowerCase()
    return list.filter((g) => g.title.toLowerCase().includes(needle))
  }, [data, debounced])

  const total = data?.total ?? 0
  const pages = data?.pages ?? 1

  const goPage = (next: number) => {
    const clamped = Math.max(1, Math.min(pages, next))
    setPage(clamped)
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-4">
      <section
        className="rounded-2xl border p-4 sm:p-5"
        style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-50">{m.library.title}</h1>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{m.library.lede}</p>
          </div>
          <Link
            href={`/${locale}/games`}
            className="rounded text-sm font-medium text-sky-600 hover:text-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400"
          >
            ← {m.nav.backToGames}
          </Link>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="lg:col-span-2">
            <span className="sr-only">{m.library.searchPlaceholder}</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={m.library.searchPlaceholder}
              className="w-full rounded-xl border bg-white/70 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-white/5 dark:text-gray-100"
              style={{ borderColor: 'var(--theme-card-border)' }}
            />
          </label>
          <label>
            <span className="sr-only">{m.library.sortLabel}</span>
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as SortKey)}
              className="w-full rounded-xl border bg-white/70 px-3 py-2 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-white/5 dark:text-gray-100"
              style={{ borderColor: 'var(--theme-card-border)' }}
            >
              <option value="play_time">{m.library.sortPlayTime}</option>
              <option value="title">{m.library.sortTitle}</option>
              <option value="created_at">{m.library.sortRecent}</option>
            </select>
          </label>
          <label>
            <span className="sr-only">{m.library.categoryLabel}</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="w-full rounded-xl border bg-white/70 px-3 py-2 text-sm text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-white/5 dark:text-gray-100"
              style={{ borderColor: 'var(--theme-card-border)' }}
            >
              <option value="">{m.library.allCategories}</option>
              {categories.map((cat) => (
                <option key={cat.category} value={cat.category}>
                  {categoryLabel(cat.category, locale)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="mt-3 text-xs tabular-nums text-gray-500 dark:text-gray-400" aria-live="polite">
          {interpolate(m.library.resultCount, { count: total })}
          {pages > 1 ? ` · ${interpolate(m.library.page, { page, pages })}` : ''}
        </p>
      </section>

      <div ref={gridRef} className="scroll-mt-20">
        {loading ? (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
            {Array.from({ length: PAGE_SIZE }).map((_, index) => (
              <div key={index} className="aspect-[2/3] animate-pulse rounded-lg bg-black/10 dark:bg-white/10" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div
            className="rounded-2xl border p-8 text-center"
            style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
          >
            <p className="text-sm text-gray-600 dark:text-gray-400">{m.library.empty}</p>
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setCategory('')
                setSort('play_time')
              }}
              className="mt-3 rounded-full border px-3 py-1 text-xs font-medium text-gray-700 hover:border-sky-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300"
              style={{ borderColor: 'var(--theme-card-border)' }}
            >
              {m.library.clearFilters}
            </button>
          </div>
        ) : (
          <ul className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
            {items.map((game) => (
              <li key={game.id}>
                <a
                  href={game.steam_url || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group block overflow-hidden rounded-xl transition-transform duration-150 ease-out hover:scale-[1.05] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
                >
                  <span className="relative block">
                    <GameCover
                      src={game.cover_image_url}
                      title={game.title}
                      variant="portrait"
                      sizes="(max-width: 640px) 33vw, 200px"
                      available={game.cover_available !== false}
                    />
                    <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-1.5 pt-4">
                      <span className="line-clamp-2 block text-[11px] font-medium leading-tight text-white">
                        {game.title}
                      </span>
                      <span className="mt-0.5 block text-[10px] tabular-nums text-white/75">
                        {game.play_time > 0 ? formatMinutes(game.play_time, locale) : m.library.unplayed}
                      </span>
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-[11px] text-gray-600 dark:text-gray-400">
                    {categoryLabel(game.category, locale)}
                    {game.created_at ? ` · ${formatDate(game.created_at, locale)}` : ''}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label={m.library.page}>
          <button
            type="button"
            onClick={() => goPage(page - 1)}
            disabled={page <= 1}
            className="rounded-full border px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300"
            style={{ borderColor: 'var(--theme-card-border)' }}
          >
            {m.library.prev}
          </button>
          <span className="text-xs tabular-nums text-gray-600 dark:text-gray-400">
            {interpolate(m.library.page, { page, pages })}
          </span>
          <button
            type="button"
            onClick={() => goPage(page + 1)}
            disabled={page >= pages}
            className="rounded-full border px-3 py-1.5 text-xs font-medium text-gray-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-gray-300"
            style={{ borderColor: 'var(--theme-card-border)' }}
          >
            {m.library.next}
          </button>
        </nav>
      ) : null}
    </div>
  )
}