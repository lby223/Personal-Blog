'use client'

import { useState } from 'react'
import type { GameCalendarLike } from '@/lib/api'
import type { GameInsightsResponse } from '@/lib/api'
import { formatDate, formatMinutes, interpolate } from '@/lib/format'
import { gamesMessages } from '@/lib/gamesMessages'

interface Props {
  calendar: GameCalendarLike | null
  insights?: GameInsightsResponse | null
  locale: string
}

interface DayCell {
  date: string
  minutes: number
  inFuture: boolean
}

// GitHub 贡献图风格的 5 档底色（0 档用中性灰，1-4 档逐级加深）
const LEVEL_CLASS = [
  'bg-black/10 dark:bg-white/10',
  'bg-sky-500/25 dark:bg-sky-400/25',
  'bg-sky-500/45 dark:bg-sky-400/45',
  'bg-sky-500/70 dark:bg-sky-400/70',
  'bg-sky-500 dark:bg-sky-400',
]

function level(minutes: number, max: number): number {
  if (!minutes || minutes <= 0) return 0
  const ratio = max > 0 ? minutes / max : 1
  if (ratio > 0.75) return 4
  if (ratio > 0.5) return 3
  if (ratio > 0.25) return 2
  return 1
}

/** 周热度格子：12 周 × 7 天；has_data === false 时整卡不渲染（不占位、不留空卡） */
export default function GameHeatmap({ calendar, insights, locale }: Props) {
  const m = gamesMessages(locale)
  const [active, setActive] = useState<string | null>(null)

  if (!calendar || calendar.has_data !== true) return null

  const weeks = calendar.weeks_data ?? []
  const cells: DayCell[][] = weeks.map((week) =>
    (week.days ?? []).map((day) => ({
      date: day.date,
      minutes: day.minutes ?? 0,
      inFuture: day.in_future === true,
    })),
  )
  if (cells.length === 0) return null

  const max = Math.max(1, ...cells.flat().map((cell) => cell.minutes))
  const streak = insights?.longest_streak?.value ?? null
  const activeDays = calendar.active_days ?? 0

  return (
    <section
      className="rounded-2xl border p-3 sm:p-4"
      style={{ backgroundColor: 'var(--theme-card-bg-80)', borderColor: 'var(--theme-card-border)' }}
      aria-labelledby="games-heatmap-heading"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="games-heatmap-heading" className="text-sm font-semibold text-gray-900 dark:text-gray-50">
          {m.heatmap.title}
        </h2>
        {typeof streak === 'number' && streak > 0 ? (
          <span
            className="rounded-full border px-2 py-0.5 text-[11px] tabular-nums text-gray-700 dark:text-gray-300"
            style={{ borderColor: 'var(--theme-card-border)' }}
          >
            {m.heatmap.streak} · {interpolate(m.heatmap.streakValue, { count: streak })}
          </span>
        ) : null}
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="flex w-max gap-[3px]">
          {cells.map((week, weekIndex) => (
            <div key={weekIndex} className="flex flex-col gap-[3px]">
              {week.map((cell) => {
                const label = interpolate(m.heatmap.dayTooltip, {
                  date: formatDate(cell.date, locale) || cell.date,
                  time: formatMinutes(cell.minutes, locale),
                })
                return (
                  <button
                    key={cell.date}
                    type="button"
                    aria-label={label}
                    disabled={cell.inFuture}
                    onMouseEnter={() => setActive(label)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(label)}
                    onBlur={() => setActive(null)}
                    className={`h-[11px] w-[11px] rounded-[2px] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                      LEVEL_CLASS[level(cell.minutes, max)]
                    } ${cell.inFuture ? 'opacity-25' : 'hover:scale-125'}`}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-600 dark:text-gray-400">
        <span className="tabular-nums" aria-live="polite">
          {active ??
            interpolate(m.heatmap.summary, {
              minutes: formatMinutes(calendar.total_minutes ?? 0, locale),
              days: activeDays,
            })}
        </span>
        <span className="flex items-center gap-[3px]" aria-hidden>
          {m.heatmap.less}
          {[0, 1, 2, 3, 4].map((lv) => (
            <span key={lv} className={`h-[9px] w-[9px] rounded-[2px] ${LEVEL_CLASS[lv]}`} />
          ))}
          {m.heatmap.more}
        </span>
      </div>
    </section>
  )
}