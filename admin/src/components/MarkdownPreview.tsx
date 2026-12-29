import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeSlug from 'rehype-slug';
import DOMPurify from 'dompurify';
import { useMemo } from 'react';

interface MarkdownPreviewProps {
  content: string;
  emptyHint?: string;
}

/**
 * Markdown 预览渲染器。
 *
 * 与前台文章页保持一致：remark-gfm（表格/任务列表/删除线）+ remark-breaks（单换行即换行）
 * + rehype-slug（标题生成锚点 id），并针对外部链接与图片做安全处理。
 */
export default function MarkdownPreview({ content, emptyHint }: MarkdownPreviewProps) {
  // 预览文本本身不经 dangerouslySetInnerHTML，但 URL 与原始 HTML 需过滤，
  // 避免在后台页面注入脚本或 javascript: 协议。
  const safeContent = useMemo(
    () => DOMPurify.sanitize(content, { USE_PROFILES: { html: true }, ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|#|\/|\.\/|\.\.\/)|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i }),
    [content],
  );

  if (!content.trim()) {
    return (
      <div className="wc-empty" style={{ padding: '3rem 0' }}>
        {emptyHint ?? '在左侧输入内容，此处将实时展示格式化渲染效果'}
      </div>
    );
  }

  return (
    <div className="md-rendered">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeSlug]}
        components={{
          a: ({ href, children, ...props }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
              {children}
            </a>
          ),
          img: ({ src, alt, ...props }) => (
            <img src={src} alt={alt ?? ''} loading="lazy" {...props} />
          ),
        }}
      >
        {safeContent}
      </ReactMarkdown>
    </div>
  );
}
