import GameLibraryClient from '@/components/games/GameLibraryClient'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params
  const title =
    locale === 'en' ? 'Game library' : locale === 'ja' ? 'ゲームライブラリ' : locale === 'ko' ? '게임 라이브러리' : '游戏库'
  return {
    title: `${title} | 巫女的博客`,
    description:
      locale === 'en'
        ? 'Browse the whole Steam library with search, category filter and playtime sorting.'
        : '搜索、按品类筛选、按时长排序浏览全部 Steam 游戏库。',
  }
}

/** 分页/搜索/品类全部在客户端完成，服务端只做参数透传，避免首屏被 3s 级接口拖慢 */
export default async function LibraryPage({ params, searchParams }: PageProps) {
  const { locale } = await params
  const sp = await searchParams
  const pick = (key: string) => {
    const value = sp[key]
    return typeof value === 'string' ? value : ''
  }

  return (
    <GameLibraryClient
      locale={locale}
      initialQuery={{ q: pick('q'), sort: pick('sort'), category: pick('category'), page: pick('page') }}
    />
  )
}