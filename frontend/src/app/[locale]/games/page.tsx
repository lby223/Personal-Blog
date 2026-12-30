import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import ArchiveHeroBanner from '@/components/ArchiveHeroBanner'
import PageLayout from '@/components/PageLayout'
import AppSidebarLeft from '@/components/AppSidebarLeft'
import { LeftSidebarFallback, RightSidebarFallback } from '@/components/layout/PageSidebarFallback'
import {
  GamesCategoryCard,
  GamesHighlightsCard,
  GamesPlatformCard,
  GamesStatusCard,
  GamesSummaryCard,
} from '@/components/sidebar/MediaStatsCards'
import GamesContent from '@/components/games/GamesContent'
import { getGamePlayCalendar, getGamePlayStats, getGamesInsights, getGamesOverview, getYearReview } from '@/lib/api'
import { gamesMessages } from '@/lib/gamesMessages'

type GamesPageProps = {
  params: Promise<{ locale: string }>
}

/**
 * 游戏展示页（Banner 以下内容区重做）
 * - 首屏数据全程 SSR：overview + play-stats(covers) + insights + play-calendar + year-review
 * - /similar（随机推荐，冷启约 3s）只在客户端首屏后异步拉取，见 GameHeroKpi
 * - 任一接口失败都降级为空值，不阻塞整页
 */
export default async function GamesPage({ params }: GamesPageProps) {
  const { locale } = await params
  const m = gamesMessages(locale)
  const year = new Date().getFullYear()

  const settled = await Promise.allSettled([
    getGamesOverview(),
    getGamePlayStats(),
    getGamesInsights(),
    getGamePlayCalendar(12),
    getYearReview(year),
  ])
  const value = <T,>(index: number): T | null => {
    const result = settled[index]
    return result.status === 'fulfilled' && result.value ? (result.value as T) : null
  }

  const gamesOverview = value<Awaited<ReturnType<typeof getGamesOverview>>>(0)
  const playStats = value<Awaited<ReturnType<typeof getGamePlayStats>>>(1)
  const insights = value<Awaited<ReturnType<typeof getGamesInsights>>>(2)
  const calendar = value<Awaited<ReturnType<typeof getGamePlayCalendar>>>(3)
  const yearReview = value<Awaited<ReturnType<typeof getYearReview>>>(4)

  return (
    <div
      className="min-h-screen bg-gradient-to-b"
      style={{
        background: 'linear-gradient(to bottom, var(--theme-bg-start), var(--theme-bg-middle), var(--theme-bg-end))',
      }}
    >
      <Navbar />
      <div className="max-md:hidden">
        <ArchiveHeroBanner />
      </div>

      <PageLayout
        forceThreeColumn
        // 首页有 Hero Banner：贴导航栏下方吸附（Navbar 约 72px + 24px 空隙），
        // 这样卡片在首屏可见，也不会让可吸附高度过小
        leftSidebarStickyTop={96}
        rightSidebarStickyTop={96}
        leftSidebar={
          <Suspense fallback={<LeftSidebarFallback />}>
            <AppSidebarLeft locale={locale} showAnnouncement={false}>
              <GamesSummaryCard overview={gamesOverview} locale={locale} />
              <GamesStatusCard overview={gamesOverview} locale={locale} />
            </AppSidebarLeft>
          </Suspense>
        }
        rightSidebar={
          <Suspense fallback={<RightSidebarFallback />}>
            <GamesCategoryCard overview={gamesOverview} locale={locale} />
            <GamesPlatformCard overview={gamesOverview} locale={locale} />
            <GamesHighlightsCard overview={gamesOverview} locale={locale} />
          </Suspense>
        }
        content={
          <Suspense
            fallback={
              <div className="space-y-4">
                <div className="h-56 rounded-2xl animate-pulse" style={{ backgroundColor: 'var(--theme-card-bg-80)' }} />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-24 rounded-2xl animate-pulse"
                      style={{ backgroundColor: 'var(--theme-card-bg-80)' }}
                    />
                  ))}
                </div>
              </div>
            }
          >
            <GamesContent
              locale={locale}
              overview={gamesOverview}
              playStats={playStats}
              insights={insights}
              calendar={calendar}
              yearReview={yearReview}
            />
            <footer className="mt-6 text-right text-[11px] leading-relaxed text-gray-500 dark:text-gray-400">
              {m.footer.dataSource}
            </footer>
          </Suspense>
        }
      />
    </div>
  )
}