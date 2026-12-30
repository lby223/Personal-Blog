'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'

interface Props {
  src: string
  /** 封面真实比例：Steam header 图 460×215，竖版 capsule 231×87 系 */
  width: number
  height: number
  alt: string
  sizes: string
  priority?: boolean
  className?: string
  /** 优化图与原始 URL 都失败时通知父级切占位 */
  onFailed?: () => void
  /** 是否走 /_next/image 优化；默认 false（见文件头 TODO） */
  optimize?: boolean
}

/**
 * 封面图包装（/games 海报墙、封面墙都用它）：
 * - 默认直接请求原始 URL（Steam CDN），失败时透传给父级切「渐变块 + 首字母」占位
 * - TODO：服务器（腾讯云）出网到 akamai 大量连接会 ETIMEDOUT，/_next/image 优化在线上会 500，
 *   所以这里默认不经代理；等有稳定的图片代理（或自建缓存）再打开 optimize。
 */
export default function GameImage({ src, width, height, alt, sizes, priority = false, className = '', onFailed, optimize = false }: Props) {
  const [useRaw, setUseRaw] = useState(false)
  const [failed, setFailed] = useState(false)

  // 优化图超时多半是服务端回源 Steam 卡住：4 秒没加载完就直接用原始 URL，不等浏览器自己超时
  useEffect(() => {
    if (!optimize || useRaw || failed) return
    const timer = window.setTimeout(() => setUseRaw(true), 4000)
    return () => window.clearTimeout(timer)
  }, [optimize, src, useRaw, failed])

  useEffect(() => {
    setUseRaw(false)
    setFailed(false)
  }, [src])

  if (failed) return null
  if (!optimize || useRaw) {
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        className={className}
        onError={() => {
          setFailed(true)
          onFailed?.()
        }}
      />
    )
  }
  return (
    <Image
      src={src}
      width={width}
      height={height}
      alt={alt}
      sizes={sizes}
      priority={priority}
      className={className}
      onLoad={() => undefined}
      onError={() => setUseRaw(true)}
    />
  )
}
