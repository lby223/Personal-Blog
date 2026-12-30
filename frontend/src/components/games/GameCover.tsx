'use client'

import { useState } from 'react'
import GameImage from './GameImage'

interface Props {
  src?: string | null
  /** 用于生成占位首字母 */
  title?: string | null
  /** header 460×215 横图 / capsule 231×87 小胶囊 / portrait 600×900 竖封面 / hero 大背景 */
  variant?: 'header' | 'capsule' | 'hero' | 'portrait'
  sizes?: string
  className?: string
  priority?: boolean
  /** 后端 cover_available=false：三种 CDN 都不可用，直接走占位，不发图片请求 */
  available?: boolean
}

const ASPECT: Record<NonNullable<Props['variant']>, string> = {
  header: 'aspect-[460/215]',
  capsule: 'aspect-[231/87]',
  portrait: 'aspect-[2/3]',
  hero: 'aspect-[16/7]',
}

const GRADIENTS = [
  'from-sky-500/70 via-indigo-500/60 to-slate-900/80',
  'from-emerald-500/70 via-teal-600/60 to-slate-900/80',
  'from-amber-500/70 via-orange-600/60 to-slate-900/80',
  'from-fuchsia-500/70 via-purple-600/60 to-slate-900/80',
  'from-rose-500/70 via-pink-600/60 to-slate-900/80',
  'from-cyan-500/70 via-blue-600/60 to-slate-900/80',
]

function hash(input: string): number {
  let value = 0
  for (let i = 0; i < input.length; i += 1) value = (value * 31 + input.charCodeAt(i)) >>> 0
  return value
}

function initial(title?: string | null): string {
  const text = (title ?? '').trim()
  if (!text) return '?'
  const first = Array.from(text)[0] ?? '?'
  return /[a-z]/i.test(first) ? first.toUpperCase() : first
}

/**
 * 统一封面组件（P0-4）：
 * - 固定宽高比 + loading="lazy" + alt=""（标题另有文本承载，避免读屏重复）
 * - 无 src / 加载失败 / cover_available=false → 渐变块 + 首字母，不再发起新的图片请求
 */
export default function GameCover({ src, title, variant = 'header', sizes, className = '', priority = false, available }: Props) {
  const [failed, setFailed] = useState(false)
  const showPlaceholder = !src || failed || available === false
  const gradient = GRADIENTS[hash(title ?? src ?? '') % GRADIENTS.length]

  // hero 用于大背景：铺满父容器并裁切
  const wrapperClass =
    variant === 'hero'
      ? `absolute inset-0 w-full h-full ${className}`
      : `relative block ${ASPECT[variant]} w-full overflow-hidden bg-black/20 ${className}`

  if (showPlaceholder) {
    return (
      <span
        className={`flex ${variant === 'hero' ? 'h-full w-full' : ASPECT[variant]} items-center justify-center overflow-hidden bg-gradient-to-br ${gradient} ${variant === 'hero' ? 'absolute inset-0' : ''} ${className}`}
        // alt="" 内容图例外：占位块本身承载标题首字母，给读屏一个可读名字
        role="img"
        aria-label={title ?? undefined}
      >
        <span className="select-none font-semibold text-white/90" style={{ fontSize: variant === 'portrait' ? '2rem' : '1.15rem' }}>
          {initial(title)}
        </span>
      </span>
    )
  }

  return (
    <span className={wrapperClass}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <GameImage
        src={src as string}
        width={variant === 'portrait' ? 600 : 460}
        height={variant === 'portrait' ? 900 : 215}
        alt=""
        sizes={sizes ?? '100vw'}
        priority={priority}
        // hero 走 objectPosition 20% 露脸，其余居中
        className={variant === 'hero' ? 'absolute inset-0 h-full w-full object-cover [object-position:center_20%]' : 'absolute inset-0 h-full w-full object-cover'}
        onFailed={() => setFailed(true)}
      />
    </span>
  )
}