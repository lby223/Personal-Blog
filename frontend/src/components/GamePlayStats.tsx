'use client'

import { Icon } from '@iconify/react'
import type { GamePlayStatsResponse } from '@/lib/api'

type Props = {
  stats: GamePlayStatsResponse | null
  locale: string
}

function fmtMinutes(min: number): string {
  if (!min) return '0 分钟'
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`
  return `${m} 分钟`
}

export default function GamePlayStats({ stats }: Props) {
  if (!stats) {
    return (
      <div className="rounded-2xl border border-white/40 bg-white/60 p-5 text-sm text-gray-500 dark:bg-gray-900/50 dark:text-gray-400">
        暂无 Steam 游玩数据
      </div>
    )
  }
  const recent = stats.recent_games || []
  const inGame = stats.in_game
  const max = Math.max(1, ...recent.map((g) => g.playtime_2weeks_minutes || 0))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/40 bg-white/60 p-5 dark:bg-gray-900/50">
        <div>
          <div className="text-xs uppercase tracking-wide text-gray-500">最近两周游玩</div>
          <div className="mt-1 text-3xl font-semibold text-gray-800 dark:text-gray-100">{fmtMinutes(stats.total_2weeks_minutes)}</div>
        </div>
        <div className="text-right text-xs text-gray-500">
          <div>数据日期：{stats.snapshot_on ? stats.snapshot_on.slice(0, 10) : '—'}</div>
          <div>累计时长：{fmtMinutes(stats.total_forever_minutes)}</div>
        </div>
      </div>
      {inGame && (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-300/50 bg-emerald-50/70 p-4 dark:bg-emerald-900/20">
          <Icon icon="mdi:gamepad-variant" className="text-2xl text-emerald-600" />
          <div className="text-sm">正在玩 <span className="font-semibold">{inGame.title}</span></div>
        </div>
      )}
      <div className="rounded-2xl border border-white/40 bg-white/60 p-5 dark:bg-gray-900/50">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          <Icon icon="mdi:fire" className="text-lg text-orange-500" />
          近两周游戏排行
        </div>
        {recent.length === 0 ? (
          <div className="text-sm text-gray-500">最近两周没有游玩记录</div>
        ) : (
          <ul className="space-y-2.5">
            {recent.slice(0, 12).map((g, i) => (
              <li key={g.appid} className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-xs text-gray-400">{i + 1}</span>
                {g.cover_image_url && (
                  <img src={g.cover_image_url} alt={g.title} className="h-8 w-16 shrink-0 rounded object-cover" loading="lazy" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-gray-800 dark:text-gray-100">{g.title}</div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-200/70 dark:bg-gray-700/60">
                    <div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-purple-500"
                      style={{ width: `${Math.max(4, Math.round((g.playtime_2weeks_minutes / max) * 100))}%` }} />
                  </div>
                </div>
                <span className="shrink-0 text-xs text-gray-500">{fmtMinutes(g.playtime_2weeks_minutes)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-gray-400">{stats.data_hint}</p>
    </div>
  )
}