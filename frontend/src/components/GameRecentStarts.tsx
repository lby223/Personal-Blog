'use client'

import { Icon } from '@iconify/react'
import type { RecentStartsResponse } from '@/lib/api'

type Props = {
  data: RecentStartsResponse | null
}

function fmtHours(min: number): string {
  if (!min) return '未游玩'
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`
  return `${m} 分钟`
}

function daysAgo(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(d.getTime())) return 0
  const diff = Date.now() - d.getTime()
  return Math.max(0, Math.floor(diff / 86400000))
}

export default function GameRecentStarts({ data }: Props) {
  const items = data?.items || []
  return (
    <div className="rounded-2xl border border-white/40 bg-white/60 p-5 dark:bg-gray-900/50">
      <div className="mb-1 flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
        <Icon icon="mdi:rocket-launch-outline" className="text-lg text-emerald-500" />
        最近开始玩的游戏
      </div>
      <p className="mb-4 text-xs text-gray-400">
        Steam 不公开首次游玩日期，这里按本站开始监测的时间排序，只收录开始监测之后才开始玩的游戏
      </p>
      {items.length === 0 ? (
        <div className="py-6 text-center text-sm text-gray-500">
          还没有新开始的游戏记录，等下一次快照采集后这里会出现
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((g) => (
            <li
              key={g.appid}
              className="flex items-center gap-3 rounded-xl border border-white/40 bg-white/50 p-2.5 dark:border-gray-700/40 dark:bg-gray-800/40"
            >
              {g.cover_image_url ? (
                <img
                  src={g.cover_image_url}
                  alt={g.title}
                  className="h-12 w-24 shrink-0 rounded-md object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="flex h-12 w-24 shrink-0 items-center justify-center rounded-md bg-gray-200/70 dark:bg-gray-700/50">
                  <Icon icon="mdi:gamepad-variant-outline" className="text-lg text-gray-400" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-gray-800 dark:text-gray-100">{g.title}</div>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                  <span>{daysAgo(g.first_seen_on) === 0 ? '今天开始' : `${daysAgo(g.first_seen_on)} 天前开始`}</span>
                  <span className="text-gray-300 dark:text-gray-600">·</span>
                  <span>{fmtHours(g.playtime_forever_minutes)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data?.data_hint && <p className="mt-4 text-xs text-gray-400">{data.data_hint}</p>}
    </div>
  )
}
