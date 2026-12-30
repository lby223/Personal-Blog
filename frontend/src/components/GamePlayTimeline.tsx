'use client'

import { Icon } from '@iconify/react'
import type { GamePlayTimelineResponse } from '@/lib/api'

type Props = {
  timeline: GamePlayTimelineResponse | null
}

function fmtMinutes(min: number): string {
  if (!min) return '0 分钟'
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`
  return `${m} 分钟`
}

export default function GamePlayTimeline({ timeline }: Props) {
  const points = timeline?.points || []
  const max = Math.max(1, ...points.map((p) => p.minutes || 0))
  return (
    <div className="rounded-2xl border border-white/40 bg-white/60 p-5 dark:bg-gray-900/50">
      <div className="mb-4 flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
        <Icon icon="mdi:timeline-clock-outline" className="text-lg text-indigo-500" />
        游玩时间轴
      </div>
      {points.length === 0 ? (
        <div className="py-6 text-center text-sm text-gray-500">
          时间轴从快照积累开始记录：每天 06:00 采一次，有两天以上数据后这里会自动出现每日游玩量
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="flex min-w-full items-end gap-1.5" style={{ height: 148 }}>
            {points.slice().reverse().map((p) => (
              <div key={p.date} className="group relative flex h-full min-w-[10px] flex-1 flex-col justify-end">
                <div
                  className="w-full rounded-t bg-gradient-to-t from-indigo-400 to-purple-500"
                  style={{ height: `${Math.max(3, Math.round((p.minutes / max) * 100))}%` }}
                  title={`${p.date.slice(0, 10)} · ${fmtMinutes(p.minutes)}`}
                />
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-gray-900/90 px-2 py-1 text-xs text-white group-hover:block">
                  {p.date.slice(5, 10)} · {fmtMinutes(p.minutes)}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-gray-400">
            <span>{points[points.length - 1]?.date.slice(0, 10)}</span>
            <span>{points[0]?.date.slice(0, 10)}</span>
          </div>
        </div>
      )}
      {timeline?.data_hint && <p className="mt-4 text-xs text-gray-400">{timeline.data_hint}</p>}
    </div>
  )
}