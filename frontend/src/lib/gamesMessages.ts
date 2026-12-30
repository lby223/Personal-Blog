/**
 * 「游戏展示」页四语文案字典。所有新组件文案必须取自这里。
 */

export type GameLocale = 'zh' | 'en' | 'ja' | 'ko'

export interface GamesMessages {
  nav: { backToGames: string; viewAllGames: string }
  page: { kicker: string; title: string; lede: string }
  hero: {
    nowPlaying: string; mostPlayed: string; forever: string; lastTwoWeeks: string
    updatedAt: string; noData: string; playingNow: string
    nowSubtitle: string; favoriteSubtitle: string; favoriteLastPlayed: string; openSteam: string
    similar: string; emptyBody: string
  }
  kpi: {
    totalTime: string; totalTimeNote: string; gamesOwned: string; gamesOwnedNote: string
    backlog: string; backlogNote: string; leaderShare: string; leaderShareNote: string
    topShareFallback: string; valueUnavailable: string
    avgSession: string; avgSessionNote: string; avgSessionPending: string; ariaLabel: string
  }
  ranking: {
    title: string; tabRecent: string; tabAllTime: string; share: string; openOnSteam: string
    empty: string; rank: string; weeksLabel: string
  }
  heatmap: {
    title: string; streak: string; streakValue: string; less: string; more: string
    noData: string; dayTooltip: string; today: string; summary: string
  }
  grids: {
    recent: string; recentNote: string; recentAdded: string; recentAddedNote: string
    viewAll: string; empty: string; backToLibrary: string
  }
  yearReview: {
    title: string; lifetimeBadge: string; note: string; topGames: string
    topDevelopers: string; topCategories: string; gamesCount: string; minutes: string
    share: string; unknownDeveloper: string; otherCategory: string
  }
  library: {
    title: string; lede: string; searchPlaceholder: string; sortLabel: string
    sortPlayTime: string; sortTitle: string; sortRecent: string; categoryLabel: string
    allCategories: string; resultCount: string; page: string; prev: string; next: string
    empty: string; clearFilters: string; loading: string; unplayed: string
  }
  footer: { dataSource: string; accumulating: string }
  common: { steam: string; loadError: string; pending: string; gamesUnit: string }
}

const zh: GamesMessages = {
  nav: { backToGames: '返回游戏总览', viewAllGames: '查看全部 {count} 款' },
  page: { kicker: '游戏库', title: '游戏', lede: 'Steam 游玩记录的长期存档：在玩什么、玩了多久、时间花在了哪里。' },
  hero: {
    nowPlaying: '此刻在玩', mostPlayed: '生涯最爱', forever: 'Steam 累计 {time}',
    lastTwoWeeks: '近两周 {time}', updatedAt: '数据更新于 {time}', noData: '暂无游玩数据',
    playingNow: '正在游戏中',
    nowSubtitle: '近两周时长最高的一款',
    favoriteSubtitle: '近两周暂无游玩记录，这里展示生涯累计时长最高的一款',
    favoriteLastPlayed: '上一次玩是在 {date}',
    openSteam: '在 Steam 打开', similar: '随便逛逛 · 随机推荐',
    emptyBody: 'Steam 同步还没跑过，等第一份快照生成后这里会显示正在玩的游戏。',
  },
  kpi: {
    totalTime: '总时长', totalTimeNote: '共 {games} 款，平均每款 {avg}',
    gamesOwned: '游戏数', gamesOwnedNote: '近两周有游玩记录的 {count} 款',
    backlog: '吃灰库', backlogNote: '入库后一分钟都没玩过',
    leaderShare: '领跑者占比', leaderShareNote: '{game} 占全部时长的份额',
    topShareFallback: '生涯最长的一款占全部时长', valueUnavailable: '累积中',
    avgSession: '近期时长', avgSessionNote: '按每日快照增量估算',
    avgSessionPending: '需要至少 2 天快照', ariaLabel: '游玩数据概览',
  },
  ranking: {
    title: '在玩排行', tabRecent: '近两周', tabAllTime: '生涯', share: '占比 {value}',
    openOnSteam: '在 Steam 打开', empty: '暂无游玩记录，同步一次 Steam 后就会出现在这里。',
    rank: '第 {rank} 名', weeksLabel: '近两周',
  },
  heatmap: {
    title: '最近十二周', streak: '连续游玩', streakValue: '{count} 天', less: '少', more: '多',
    noData: '还没有可用的每日快照', dayTooltip: '{date}：{time}',
    today: '今天', summary: '这十二周里共游玩 {minutes}，有记录的日子 {days} 天。',
  },
  grids: {
    recent: '最近在玩', recentNote: '按最近游玩排序', recentAdded: '最近入库', recentAddedNote: '按加入日期排序',
    viewAll: '查看全部', empty: '暂无数据', backToLibrary: '去游戏库',
  },
  yearReview: {
    title: '生涯回顾', lifetimeBadge: '生涯口径',
    note: '以下均为 Steam 累计（生涯）数据，不是本年数据。',
    topGames: '生涯时长总榜', topDevelopers: '最爱开发商', topCategories: '品类分布',
    gamesCount: '{count} 款', minutes: '{time}', share: '{value}', unknownDeveloper: '未知',
    otherCategory: '未归类',
  },
  library: {
    title: '游戏库', lede: '搜索、按品类筛选、按时长排序浏览全部游戏。',
    searchPlaceholder: '搜索游戏名…', sortLabel: '排序', sortPlayTime: '按游玩时长',
    sortTitle: '按名称', sortRecent: '按入库时间', categoryLabel: '品类', allCategories: '全部品类',
    resultCount: '共 {count} 款', page: '第 {page} / {pages} 页', prev: '上一页', next: '下一页',
    empty: '没有符合条件的游戏。', clearFilters: '清空筛选', loading: '加载中…', unplayed: '未游玩',
  },
  footer: { dataSource: '数据来源：Steam 每日快照', accumulating: '数据积累中' },
  common: { steam: 'Steam', loadError: '数据暂时不可用，请稍后再试。', pending: '数据积累中', gamesUnit: '款' },
}

const en: GamesMessages = {
  nav: { backToGames: 'Back to overview', viewAllGames: 'Browse all {count} games' },
  page: { kicker: 'Library', title: 'Games', lede: 'A long-term archive of Steam play sessions: what is being played, for how long, and where the time goes.' },
  hero: {
    nowPlaying: 'Now playing', mostPlayed: 'All-time favourite', forever: 'Steam total {time}',
    lastTwoWeeks: '{time} in the last 2 weeks', updatedAt: 'Data updated {time}', noData: 'No play data yet',
    playingNow: 'In game right now',
    nowSubtitle: 'Most played in the last two weeks',
    favoriteSubtitle: 'Nothing logged in the last two weeks, so here is your all-time most played (career total)',
    favoriteLastPlayed: 'Last played on {date}',
    openSteam: 'Open in Steam', similar: 'Random picks',
    emptyBody: 'No Steam snapshot yet. The first sync will fill this in.',
  },
  kpi: {
    totalTime: 'Total time', totalTimeNote: 'Across {games} games, {avg} each on average',
    gamesOwned: 'Games', gamesOwnedNote: '{count} played in the last two weeks',
    backlog: 'Backlog', backlogNote: 'Owned but never played',
    leaderShare: 'Biggest share', leaderShareNote: 'Share of total time held by {game}',
    topShareFallback: 'Share of total time held by the top game', valueUnavailable: 'Collecting',
    avgSession: 'Recent time', avgSessionNote: 'Estimated from daily snapshot deltas',
    avgSessionPending: 'Needs at least 2 days of snapshots', ariaLabel: 'Play stats overview',
  },
  ranking: {
    title: 'Playtime ranking', tabRecent: 'Last 2 weeks', tabAllTime: 'All time', share: '{value} of total',
    openOnSteam: 'Open in Steam', empty: 'No sessions recorded yet — sync Steam to populate this.',
    rank: 'Rank {rank}', weeksLabel: 'Last 2 weeks',
  },
  heatmap: {
    title: 'Last 12 weeks', streak: 'Current streak', streakValue: '{count} days', less: 'Less', more: 'More',
    noData: 'No daily snapshots available yet', dayTooltip: '{date}: {time}',
    today: 'Today', summary: 'Over the past 12 weeks you played {minutes} on {days} recorded days.',
  },
  grids: {
    recent: 'Recently played', recentNote: 'Sorted by last played', recentAdded: 'Recently added',
    recentAddedNote: 'Sorted by date added', viewAll: 'View all', empty: 'No data yet',
    backToLibrary: 'Open the library',
  },
  yearReview: {
    title: 'Lifetime recap', lifetimeBadge: 'All-time scope',
    note: 'Everything below is Steam lifetime data, not this year.',
    topGames: 'Most played, all time', topDevelopers: 'Favourite developers', topCategories: 'Categories',
    gamesCount: '{count} games', minutes: '{time}', share: '{value}', unknownDeveloper: 'Unknown',
    otherCategory: 'Other',
  },
  library: {
    title: 'Game library', lede: 'Search, filter by category and sort every game by playtime.',
    searchPlaceholder: 'Search titles…', sortLabel: 'Sort', sortPlayTime: 'By playtime',
    sortTitle: 'By title', sortRecent: 'By date added', categoryLabel: 'Category', allCategories: 'All categories',
    resultCount: '{count} games', page: 'Page {page} / {pages}', prev: 'Previous', next: 'Next',
    empty: 'No games match these filters.', clearFilters: 'Clear filters', loading: 'Loading…', unplayed: 'Unplayed',
  },
  footer: { dataSource: 'Source: daily Steam snapshots', accumulating: 'Collecting data' },
  common: { steam: 'Steam', loadError: 'Data is unavailable right now, please try again later.', pending: 'Collecting data', gamesUnit: 'games' },
}

const ja: GamesMessages = {
  nav: { backToGames: 'ゲーム一覧に戻る', viewAllGames: '全 {count} 本を見る' },
  page: { kicker: 'ライブラリ', title: 'ゲーム', lede: 'Steam のプレイ記録の長期アーカイブ。何を、どれだけ、どこに時間を使ったのか。' },
  hero: {
    nowPlaying: 'いま遊んでいる', mostPlayed: '生涯のお気に入り', forever: 'Steam 累計 {time}',
    lastTwoWeeks: '直近2週間 {time}', updatedAt: 'データ更新 {time}', noData: 'プレイデータがありません',
    playingNow: 'ゲームプレイ中',
    nowSubtitle: '直近2週間で最も遊んだゲーム',
    favoriteSubtitle: '直近2週間の記録がないため、生涯累計プレイ時間が最長のゲームを表示しています',
    favoriteLastPlayed: '最後にプレイしたのは {date}',
    openSteam: 'Steam で開く', similar: 'ランダムにおすすめ',
    emptyBody: 'Steam の同期がまだ実行されていません。最初のスナップショット後に表示されます。',
  },
  kpi: {
    totalTime: '総プレイ時間', totalTimeNote: '{games} 本、平均 {avg}',
    gamesOwned: 'ゲーム数', gamesOwnedNote: '直近2週間に {count} 本プレイ',
    backlog: '積みゲー', backlogNote: '入手したが1分も遊んでいない',
    leaderShare: 'トップの割合', leaderShareNote: '全プレイ時間に占める {game} の割合',
    topShareFallback: '全プレイ時間に占める最長タイトルの割合', valueUnavailable: '収集中',
    avgSession: '直近のプレイ', avgSessionNote: '日次スナップショットの差分から推定',
    avgSessionPending: '2日以上のスナップショットが必要です', ariaLabel: 'プレイ統計の概要',
  },
  ranking: {
    title: 'プレイ時間ランキング', tabRecent: '直近2週間', tabAllTime: '生涯', share: '{value} を占有',
    openOnSteam: 'Steam で開く', empty: 'まだ記録がありません。Steam を同期すると表示されます。',
    rank: '{rank} 位', weeksLabel: '直近2週間',
  },
  heatmap: {
    title: '直近12週間', streak: '連続プレイ', streakValue: '{count} 日', less: '少', more: '多',
    noData: '利用できる日次スナップショットがありません', dayTooltip: '{date}：{time}',
    today: '今日', summary: 'この12週間のプレイ時間は {minutes}、記録のある日は {days} 日です。',
  },
  grids: {
    recent: '最近プレイした', recentNote: '最終プレイ日順', recentAdded: '最近追加した',
    recentAddedNote: '追加日順', viewAll: 'すべて見る', empty: 'データがありません',
    backToLibrary: 'ライブラリへ',
  },
  yearReview: {
    title: '生涯の振り返り', lifetimeBadge: '生涯ベース',
    note: '以下はすべて Steam 累計（生涯）のデータであり、今年のデータではありません。',
    topGames: '生涯プレイ時間ランキング', topDevelopers: 'お気に入りの開発元', topCategories: 'ジャンル分布',
    gamesCount: '{count} 本', minutes: '{time}', share: '{value}', unknownDeveloper: '不明',
    otherCategory: '未分類',
  },
  library: {
    title: 'ゲームライブラリ', lede: '検索、ジャンル絞り込み、プレイ時間順で全ゲームを閲覧できます。',
    searchPlaceholder: 'タイトルを検索…', sortLabel: '並び替え', sortPlayTime: 'プレイ時間順',
    sortTitle: 'タイトル順', sortRecent: '追加日順', categoryLabel: 'ジャンル', allCategories: 'すべてのジャンル',
    resultCount: '全 {count} 本', page: '{page} / {pages} ページ', prev: '前へ', next: '次へ',
    empty: '条件に一致するゲームがありません。', clearFilters: '条件をクリア', loading: '読み込み中…', unplayed: '未プレイ',
  },
  footer: { dataSource: 'データ提供: Steam の日次スナップショット', accumulating: 'データ収集中' },
  common: { steam: 'Steam', loadError: '現在データを取得できません。しばらくしてからお試しください。', pending: 'データ収集中', gamesUnit: '本' },
}

const ko: GamesMessages = {
  nav: { backToGames: '게임 개요로 돌아가기', viewAllGames: '전체 {count}개 보기' },
  page: { kicker: '라이브러리', title: '게임', lede: 'Steam 플레이 기록의 장기 아카이브: 무엇을, 얼마나, 어디에 시간을 썼는지.' },
  hero: {
    nowPlaying: '지금 플레이 중', mostPlayed: '인생 최애 게임', forever: 'Steam 누적 {time}',
    lastTwoWeeks: '최근 2주 {time}', updatedAt: '데이터 갱신 {time}', noData: '플레이 데이터가 없습니다',
    playingNow: '게임 플레이 중',
    nowSubtitle: '최근 2주간 가장 많이 플레이한 게임',
    favoriteSubtitle: '최근 2주 기록이 없어 누적 플레이 시간이 가장 긴 게임을 보여줍니다',
    favoriteLastPlayed: '마지막 플레이 {date}',
    openSteam: 'Steam에서 열기', similar: '무작위 추천',
    emptyBody: '아직 Steam 동기화가 실행되지 않았습니다. 첫 스냅샷 이후 표시됩니다.',
  },
  kpi: {
    totalTime: '총 플레이 시간', totalTimeNote: '{games}개, 평균 {avg}',
    gamesOwned: '게임 수', gamesOwnedNote: '최근 2주간 {count}개 플레이',
    backlog: '미플레이 게임', backlogNote: '보유했지만 1분도 하지 않음',
    leaderShare: '1위 비중', leaderShareNote: '전체 플레이 시간에서 {game} 비중',
    topShareFallback: '전체 시간에서 최장 게임이 차지하는 비중', valueUnavailable: '수집 중',
    avgSession: '최근 플레이', avgSessionNote: '일일 스냅샷 증가분으로 추정',
    avgSessionPending: '최소 2일치 스냅샷 필요', ariaLabel: '플레이 통계 개요',
  },
  ranking: {
    title: '플레이 시간 순위', tabRecent: '최근 2주', tabAllTime: '누적', share: '전체의 {value}',
    openOnSteam: 'Steam에서 열기', empty: '아직 기록이 없습니다. Steam을 동기화하면 표시됩니다.',
    rank: '{rank}위', weeksLabel: '최근 2주',
  },
  heatmap: {
    title: '최근 12주', streak: '연속 플레이', streakValue: '{count}일', less: '적음', more: '많음',
    noData: '사용 가능한 일일 스냅샷이 없습니다', dayTooltip: '{date}: {time}',
    today: '오늘', summary: '지난 12주 동안 {minutes} 플레이했고, 기록된 날은 {days}일입니다.',
  },
  grids: {
    recent: '최근 플레이', recentNote: '최근 플레이 순', recentAdded: '최근 추가',
    recentAddedNote: '추가일 순', viewAll: '전체 보기', empty: '데이터 없음',
    backToLibrary: '라이브러리로',
  },
  yearReview: {
    title: '누적 결산', lifetimeBadge: '누적 기준',
    note: '아래는 모두 Steam 누적(생애) 데이터이며 올해 데이터가 아닙니다.',
    topGames: '누적 플레이 순위', topDevelopers: '최애 개발사', topCategories: '장르 분포',
    gamesCount: '{count}개', minutes: '{time}', share: '{value}', unknownDeveloper: '미상',
    otherCategory: '미분류',
  },
  library: {
    title: '게임 라이브러리', lede: '검색, 장르 필터, 플레이 시간 정렬로 모든 게임을 볼 수 있습니다.',
    searchPlaceholder: '게임 제목 검색…', sortLabel: '정렬', sortPlayTime: '플레이 시간순',
    sortTitle: '제목순', sortRecent: '추가일순', categoryLabel: '장르', allCategories: '전체 장르',
    resultCount: '전체 {count}개', page: '{page} / {pages} 페이지', prev: '이전', next: '다음',
    empty: '조건에 맞는 게임이 없습니다.', clearFilters: '필터 초기화', loading: '불러오는 중…', unplayed: '미플레이',
  },
  footer: { dataSource: '데이터 출처: Steam 일일 스냅샷 · 매일 동기화', accumulating: '데이터 수집 중입니다. 스냅샷이 쌓이면 일부 통계가 채워집니다.' },
  common: { steam: 'Steam', loadError: '지금은 데이터를 불러올 수 없습니다. 잠시 후 다시 시도해 주세요.', pending: '데이터 수집 중', gamesUnit: '개' },
}

const DICTIONARIES: Record<GameLocale, GamesMessages> = { zh, en, ja, ko }

export function gamesMessages(locale: string | undefined | null): GamesMessages {
  if (locale === 'en' || locale === 'ja' || locale === 'ko' || locale === 'zh') return DICTIONARIES[locale]
  return DICTIONARIES.zh
}

const CATEGORY_NAMES: Record<string, Record<GameLocale, string>> = {
  rpg: { zh: '角色扮演', en: 'Role-Playing', ja: 'ロールプレイング', ko: '롤플레잉' },
  strategy: { zh: '策略', en: 'Strategy', ja: 'ストラテジー', ko: '전략' },
  indie: { zh: '独立', en: 'Indie', ja: 'インディー', ko: '인디' },
  simulation: { zh: '模拟经营', en: 'Simulation', ja: 'シミュレーション', ko: '시뮬레이션' },
  adventure: { zh: '冒险', en: 'Adventure', ja: 'アドベンチャー', ko: '어드벤처' },
  action: { zh: '动作', en: 'Action', ja: 'アクション', ko: '액션' },
  fps: { zh: 'FPS', en: 'FPS', ja: 'FPS', ko: 'FPS' },
  racing: { zh: '竞速', en: 'Racing', ja: 'レーシング', ko: '레이싱' },
  sports: { zh: '体育', en: 'Sports', ja: 'スポーツ', ko: '스포츠' },
  moba: { zh: 'MOBA', en: 'MOBA', ja: 'MOBA', ko: 'MOBA' },
  puzzle: { zh: '解谜', en: 'Puzzle', ja: 'パズル', ko: '퍼즐' },
  shooter: { zh: '射击', en: 'Shooter', ja: 'シューター', ko: '슈터' },
  other: { zh: '未归类', en: 'Other', ja: '未分類', ko: '미분류' },
}

export function categoryLabel(
  key: string | null | undefined,
  locale: string | undefined | null,
  names?: { name_zh?: string | null; name_en?: string | null },
): string {
  const loc: GameLocale = locale === 'en' || locale === 'ja' || locale === 'ko' ? locale : 'zh'
  if (!key) return gamesMessages(loc).yearReview.otherCategory
  const mapped = CATEGORY_NAMES[key]
  if (mapped) return mapped[loc]
  if (loc === 'zh' && names?.name_zh) return names.name_zh
  if (loc === 'en' && names?.name_en) return names.name_en
  return names?.name_en || names?.name_zh || key
}