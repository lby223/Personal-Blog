import { NextRequest, NextResponse } from 'next/server'
import { getApiBaseUrl } from '@/lib/env'
import { logger } from '@/lib/logger'

/**
 * 游戏展示 API 代理（同源，避免 CORS）
 * - type=overview（默认）    -> 后端 /api/v1/games/
 * - type=list               -> /api/v1/games/list
 * - type=play-stats         -> /api/v1/games/play-stats（covers=true 默认开启，冷启约 3s）
 * - type=insights           -> /api/v1/games/insights
 * - type=play-calendar      -> /api/v1/games/play-calendar
 * - type=year-review        -> /api/v1/games/year-review
 * - type=similar            -> /api/v1/games/similar（冷启约 3s，仅客户端首屏后调用）
 */
export async function GET(request: NextRequest) {
  const API_BASE_URL = getApiBaseUrl()
  const searchParams = request.nextUrl.searchParams
  const type = searchParams.get('type') || 'overview'
  const rest = new URLSearchParams(searchParams)
  rest.delete('type')

  const path = (() => {
    switch (type) {
      case 'list':
        return '/api/v1/games/list'
      case 'play-stats': {
        if (!rest.has('covers')) rest.set('covers', 'true')
        return '/api/v1/games/play-stats'
      }
      case 'play-calendar': {
        if (!rest.has('weeks')) rest.set('weeks', '12')
        return '/api/v1/games/play-calendar'
      }
      case 'year-review': {
        if (!rest.has('year')) rest.set('year', String(new Date().getFullYear()))
        return '/api/v1/games/year-review'
      }
      case 'insights':
      case 'similar':
        return `/api/v1/games/${type}`
      case 'overview':
      default:
        return '/api/v1/games/'
    }
  })()

  const query = rest.toString()
  const url = `${API_BASE_URL}${path}${query ? `?${query}` : ''}`

  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000)
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      next: { revalidate: type === 'similar' ? 0 : 60 },
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    if (!response.ok) {
      if (response.status >= 500) logger.warn(`Games ${type} API returned ${response.status}`)
      return NextResponse.json(null, { status: response.status })
    }
    const data = await response.json()
    return NextResponse.json(data)
  } catch (error) {
    if (error instanceof Error) logger.warn(`Games ${type} API proxy failed:`, error.message)
    return NextResponse.json(null, { status: 502 })
  }
}