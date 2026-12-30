'use client'

import { Icon } from '@iconify/react'
import type { GameYearReviewResponse } from '@/lib/api'

type Props = {
  review: GameYearReviewResponse | null
}

function fmtMinutes(min: number): string {
  if (!min) return '0 分钟'
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  if (h > 0) return m ? `${h} 小时 ${m} 分` : `${h} 小时`
  return `${Math.round(min)} 分钟`
}

const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']

export default function GameYearReview({ review }: Props) {
  if (!review) return null
  const monthly = review.monthly || []
  const maxMonthly = Math.max(1, ...monthly)
  const hasMonthly = monthly.some((m) => m > 0)
  return (
    <div className="rounded-2xl border border-white/40 bg-white/60 p-5 dark:bg-gray-900/50">
      <div className="mb-4 flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
        <Icon icon="mdi:gift-open-outline" className="text-lg text-amber-500" />
        {review.year} 年度回顾
      </div>

      <div className="mb-5 flex flex-wrap gap-3">
        <div className="rounded-xl bg-amber-500/10 px-4 py-3">
          <div className="text-xs text-gray-500">今年（按快照）游玩</div>
          <div className="text-xl font-semibold text-amber-600">{fmtMinutes(review.total_minutes)}</div>
        </div>
        <div className="rounded-xl bg-indigo-500/10 px-4 py-3">
          <div className="text-xs text-gray-500">有快照的天数</div>
          <div className="text-xl font-semibold text-indigo-600">{review.snapshot_days} 天</div>
        </div>
        <div className="rounded-xl bg-sky-500/10 px-4 py-3">
          <div className="text-xs text-gray-500">近两周在玩</div>
          <div className="text-xl font-semibold text-sky-600">{review.recent_2w?.length || 0} 款</div>
        </div>
        <div className="rounded-xl bg-emerald-500/10 px-4 py-3">
          <div className="text-xs text-gray-500">本月开始玩</div>
          <div className="text-xl font-semibold text-emerald-600">{review.new_this_month?.length || 0} 款</div>
        </div>
      </div>

      {hasMonthly && (
        <div className="mb-6">
          <div className="mb-2 text-xs font-medium text-gray-500">月度游玩时长</div>
          <div className="flex items-end gap-1.5" style={{ height: 96 }}>
            {monthly.map((m, i) => (
              <div key={i} className="flex h-full flex-1 flex-col justify-end" title={`${MONTHS[i]}月 · ${fmtMinutes(m)}`}>
                <div
                  className="w-full rounded-t bg-gradient-to-t from-amber-300 to-amber-500"
                  style={{ height: `${m > 0 ? Math.max(4, Math.round((m / maxMonthly) * 100)) : 2}%` }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-gray-400">
            <span>1月</span>
            <span>6月</span>
            <span>12月</span>
          </div>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:fire" className="text-rose-400" /> 游玩时长总榜
          </div>
          <ol className="space-y-1.5">
            {(review.top_games || []).slice(0, 6).map((g, i) => (
              <li key={`${g.appid}-${i}`} className="flex items-center gap-2 text-sm">
                <span className="w-4 text-xs text-gray-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-gray-200">{g.title}</span>
                <span className="text-xs text-gray-500">{fmtMinutes(g.play_time_minutes)}</span>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:clock-fast" className="text-indigo-400" /> 最近两周在玩
          </div>
          <ol className="space-y-1.5">
            {(review.recent_2w || []).slice(0, 6).map((g, i) => (
              <li key={`${g.appid}-${i}`} className="flex items-center gap-2 text-sm">
                <span className="w-4 text-xs text-gray-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-gray-200">{g.title}</span>
                <span className="text-xs text-gray-500">{fmtMinutes(g.playtime_2weeks_minutes)}</span>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:account-star-outline" className="text-violet-400" /> 最爱开发商
          </div>
          <ul className="space-y-1.5">
            {(review.top_developers || []).slice(0, 5).map((d, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                <span className="w-4 text-xs text-gray-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-gray-200">{d.name}</span>
                <span className="text-xs text-gray-500">
                  {d.games} 款 · {fmtMinutes(d.minutes)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:shape-outline" className="text-teal-400" /> 品类分布
          </div>
          <ul className="space-y-1.5">
            {(review.top_categories || []).slice(0, 5).map((c, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                <span className="w-4 text-xs text-gray-400">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-gray-700 dark:text-gray-200">{c.name}</span>
                <span className="text-xs text-gray-500">{fmtMinutes(c.minutes)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {(review.year_new_games || []).length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:new-box" className="text-pink-400" /> {review.year} 年新发行
          </div>
          <div className="flex flex-wrap gap-2">
            {review.year_new_games.slice(0, 6).map((g, i) => (
              <span key={`${g.appid}-${i}`} className="rounded-full bg-pink-500/10 px-3 py-1 text-xs text-gray-700 dark:text-gray-200">
                {g.title} · {fmtMinutes(g.play_time_minutes)}
              </span>
            ))}
          </div>
        </div>
      )}

      {(review.new_this_month || []).length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-gray-500">
            <Icon icon="mdi:calendar-start" className="text-emerald-400" /> 本月开始玩
          </div>
          <div className="flex flex-wrap gap-2">
            {review.new_this_month.slice(0, 6).map((g, i) => (
              <span key={`${g.appid}-${i}`} className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs text-gray-700 dark:text-gray-200">
                {g.title} · {fmtMinutes(g.play_time_minutes)}
              </span>
            ))}
          </div>
        </div>
      )}

      {review.data_hint && <div className="mt-4 text-[11px] leading-relaxed text-gray-400">{review.data_hint}</div>}
    </div>
  )
}
