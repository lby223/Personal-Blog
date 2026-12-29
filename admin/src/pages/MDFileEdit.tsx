import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Sparkles, Loader2 } from 'lucide-react';
import { MdService } from '../services';
import type { MDFileCreate, MDFileUpdate, MDFileWithContent } from '../services';
import { aiApi } from '../services/aiApi';
import { parseFrontmatter, serializeFrontmatter, type FrontmatterMeta } from '../utils/frontmatter';
import { requestError } from '../utils/requestError';
import MarkdownPreview from '../components/MarkdownPreview';
import { applyInsert, type InsertKind } from '../utils/markdownInsert';
import './MDFileEdit.css';

/** 正文标题大纲项：line 为正文行号（0 起），level 为 # 层级（1~4） */
interface HeadingItem {
  line: number;
  level: number;
  text: string;
}

/** 从 Markdown 正文解析标题大纲；跳过代码围栏内的 # 注释行 */
function parseHeadings(content: string): HeadingItem[] {
  const items: HeadingItem[] = [];
  let inFence = false;
  content.split('\n').forEach((text, i) => {
    if (/^\s*```/.test(text)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const m = text.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (m) items.push({ line: i, level: m[1].length, text: m[2] });
  });
  return items;
}

/** 工具栏按钮分组。kind 交给 applyInsert 决定插入文本与选区。 */
const MD_TOOLBAR: Array<{
  title: string;
  items: Array<{ kind: InsertKind; label: string; hint: string }>;
}> = [
  {
    title: '基础',
    items: [
      { kind: 'bold', label: 'B', hint: '加粗 Ctrl+B' },
      { kind: 'italic', label: 'I', hint: '斜体 Ctrl+I' },
      { kind: 'strike', label: 'S', hint: '删除线' },
      { kind: 'code', label: '`', hint: '行内代码' },
    ],
  },
  {
    title: '标题',
    items: [
      { kind: 'h1', label: 'H1', hint: '一级标题' },
      { kind: 'h2', label: 'H2', hint: '二级标题' },
      { kind: 'h3', label: 'H3', hint: '三级标题' },
    ],
  },
  {
    title: '块级',
    items: [
      { kind: 'ul', label: '· 列表', hint: '无序列表' },
      { kind: 'ol', label: '1. 列表', hint: '有序列表' },
      { kind: 'quote', label: '”', hint: '引用' },
      { kind: 'codeblock', label: '{ }', hint: '代码块' },
      { kind: 'hr', label: '—', hint: '分隔线' },
    ],
  },
  {
    title: '插入',
    items: [
      { kind: 'link', label: '链接', hint: '插入链接 Ctrl+K' },
      { kind: 'image', label: '图片', hint: '插入图片' },
      { kind: 'table', label: '表格', hint: '插入表格' },
    ],
  },
];

export default function MDFileEdit() {
  const { id } = useParams<{ id: string }>();
  return <ArticleEditor key={id ?? 'new'} id={id} />;
}

function ArticleEditor({ id }: { id?: string }) {
  const isEdit = !!id;
  const pending = useRef(false);
  const original = useRef<{ content: string; meta: FrontmatterMeta } | undefined>(undefined);
  const [ready, setReady] = useState(!isEdit);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    content: '',
    filename: '',
    tags: '',
    published: '',
    category: '',
    subcategory: '',
    pinned: false,
    encrypted: false,
    is_public: false,
  });
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [aiTagging, setAiTagging] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');

  // 标题大纲：解析正文标题，支持点击跳转与滚动跟随高亮
  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeHeadingLine, setActiveHeadingLine] = useState<number | null>(null);
  const outlineClickAtRef = useRef(0);
  const headings = useMemo(() => parseHeadings(formData.content), [formData.content]);

  const getEditorLineHeight = () => {
    const el = contentTextareaRef.current;
    return el ? parseFloat(getComputedStyle(el).lineHeight) || 24 : 24;
  };

  const jumpToHeading = (heading: HeadingItem) => {
    const el = contentTextareaRef.current;
    if (!el) return;
    const lines = formData.content.split('\n');
    let position = 0;
    for (let i = 0; i < heading.line; i++) position += lines[i].length + 1;
    el.focus();
    el.setSelectionRange(position, position);
    // 目标行滚动到编辑区中部，保留上下文
    el.scrollTop = Math.max(0, heading.line * getEditorLineHeight() - el.clientHeight / 2);
    // 点击后短暂锁定高亮，避免程序滚动触发的跟随逻辑立即改高亮到上一节
    outlineClickAtRef.current = Date.now();
    setActiveHeadingLine(heading.line);
  };

  /** 工具栏/快捷键插入：写回受控值后恢复选区，保持撤销栈自然。 */
  const insertMarkdown = (kind: InsertKind) => {
    const el = contentTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const applied = applyInsert(kind, formData.content, start, end);
    if (applied.value === formData.content) return;
    setFormData((prev) => ({ ...prev, content: applied.value }));
    // 受控组件在渲染后才会应用新选区，放到下一帧
    requestAnimationFrame(() => {
      const node = contentTextareaRef.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(applied.selectionStart, applied.selectionEnd);
    });
  };

  /** 编辑器快捷键：Ctrl/Cmd+B 粗体、+I 斜体、+K 链接、+S 保存不走这里。 */
  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const shortcut: Record<string, InsertKind> = { b: 'bold', i: 'italic', k: 'link' };
    const kind = shortcut[key];
    if (!kind) return;
    event.preventDefault();
    insertMarkdown(kind);
  };

  const handleEditorScroll = () => {
    if (Date.now() - outlineClickAtRef.current < 600) return;
    const el = contentTextareaRef.current;
    if (!el) return;
    const firstVisibleLine = Math.floor(el.scrollTop / getEditorLineHeight());
    let current: number | null = null;
    for (const heading of headings) {
      if (heading.line <= firstVisibleLine + 1) current = heading.line;
      else break;
    }
    setActiveHeadingLine(current);
  };

  useEffect(() => {
    if (!id) return;
    let active = true;
    const load = async () => {
      try {
        const file: MDFileWithContent = await MdService.getMdFileContentApiV1MdFilesFileIdContentGet(Number(id));
        if (!active) return;
        if (file.id !== Number(id) || typeof file.content !== 'string') throw new Error('返回的文章内容不完整');
        const { meta, body, hasPinned, hasEncrypted } = parseFrontmatter(file.content);
        const initial = {
          ...meta,
          title: meta.title || file.title || '',
          description: meta.description || file.description || '',
          tags: meta.tags.length ? meta.tags : (file.tags || '').split(/[,，]/).map(t => t.trim()).filter(Boolean),
          published: (meta.published || file.published || '').slice(0, 10),
          category: (meta.category || file.category || '').trim(),
          subcategory: (meta.subcategory || file.subcategory || '').trim(),
          pinned: hasPinned ? meta.pinned : !!file.pinned,
          encrypted: hasEncrypted ? meta.encrypted : !!file.encrypted,
        };
        original.current = { content: file.content, meta: initial };
        setFormData({ ...initial, tags: initial.tags.join(', '), content: body,
          filename: file.original_filename || '', is_public: !!file.is_public });
        setReady(true);
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : '加载文件失败');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [id, attempt]);

  const handleGenerateMeta = async () => {
    if (aiTagging) return;
    const hasExisting =
      formData.title.trim() ||
      formData.description.trim() ||
      formData.category.trim() ||
      formData.subcategory.trim() ||
      formData.tags.trim();
    // AI 生成基于正文，结果应完整覆盖元数据字段；已有内容时需用户确认，避免误覆盖手填值
    if (hasExisting && !confirm('将根据正文重新生成标题、描述、分类、二级目录、标签并覆盖现有内容，确定？')) {
      return;
    }
    setAiTagging(true);
    setError('');
    try {
      const meta = await aiApi.generateMeta(formData.title, formData.content);
      setFormData((prev) => ({
        ...prev,
        title: meta.title || prev.title,
        description: meta.description || prev.description,
        category: meta.category || prev.category,
        subcategory: meta.subcategory || prev.subcategory,
        tags: meta.tags || prev.tags,
        filename: prev.filename.trim() || !meta.filename ? prev.filename : `${meta.filename}.md`,
      }));
    } catch (err: unknown) {
      console.error('AI 生成元数据失败:', err);
      setError('AI 生成失败,请稍后重试');
    } finally {
      setAiTagging(false);
    }
  };

  const buildMeta = (): FrontmatterMeta => ({
    title: formData.title,
    published: formData.published.trim(),
    description: formData.description,
    tags: formData.tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
    category: formData.category.trim(),
    subcategory: formData.subcategory.trim(),
    pinned: formData.pinned,
    encrypted: formData.encrypted,
  });

  // 表单提交与 Ctrl+S 快捷键都会触发：只依赖 preventDefault，兼容两类事件
  const handleSubmit = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!ready || loading || pending.current || (isEdit && !original.current)) return;
    if (!formData.title.trim() || formData.title.length > 200) {
      setError('请输入 1 至 200 个字符的标题');
      return;
    }
    pending.current = true;
    setError('');
    setSaving(true);

    try {
      const content = serializeFrontmatter(buildMeta(), formData.content, original.current);

      if (isEdit && id) {
        const updateData: MDFileUpdate = {
          title: formData.title || null,
          description: formData.description || null,
          content,
          tags: formData.tags || null,
          published: formData.published || null,
          category: formData.category.trim() || null,
          subcategory: formData.subcategory.trim() || null,
          pinned: formData.pinned,
          encrypted: formData.encrypted,
          is_public: formData.is_public,
        };
        await MdService.updateMdFileApiV1MdFilesFileIdPut(Number(id), updateData);
      } else {
        const createData: MDFileCreate = {
          title: formData.title,
          description: formData.description || null,
          content,
          filename: formData.filename || `${formData.title}.md`,
          tags: formData.tags || null,
          published: formData.published || null,
          category: formData.category.trim() || null,
          subcategory: formData.subcategory.trim() || null,
          pinned: formData.pinned,
          encrypted: formData.encrypted,
          is_public: formData.is_public,
        };
        await MdService.createMdFileApiV1MdFilesPost(createData);
      }
      navigate('/md-files');
    } catch (error) {
      console.error('保存失败:', error);
      setError(requestError(error).message || '保存失败');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const saveFromKeyboard = useEffectEvent((event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      void handleSubmit(event);
    }
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => saveFromKeyboard(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const wordCount = formData.content.trim().length;
  const readTimeMin = Math.max(1, Math.ceil(wordCount / 350));

  return (
    <div className="wc-page md-file-edit-page">
      <div className="wc-page-header sticky-edit-header">
        <div className="wc-page-heading">
          <span className="wc-accent-bar" />
          <button
            type="button"
            className="wc-btn wc-btn-ghost"
            onClick={() => navigate(-1)}
          >
            <ChevronLeft size={18} /> 返回
          </button>
          <div>
            <h1 className="wc-page-title">{isEdit ? '编辑文章' : '新建文章'}</h1>
          </div>
        </div>

        <div className="wc-page-actions md-header-right">
          <div className="md-stats-pills">
            <span className="md-stat-pill" title="文章字数">
              {wordCount} 字
            </span>
            <span className="md-stat-pill" title="预计阅读时长">
              约 {readTimeMin} 分钟
            </span>
            <span className="md-shortcut-pill">Ctrl+S 保存</span>
          </div>

          <div className="wc-tabs view-mode-tabs">
            <button
              type="button"
              className={`wc-tab ${viewMode === 'edit' ? 'wc-tab-active' : ''}`}
              onClick={() => setViewMode('edit')}
            >
              纯编辑
            </button>
            <button
              type="button"
              className={`wc-tab ${viewMode === 'split' ? 'wc-tab-active' : ''}`}
              onClick={() => setViewMode('split')}
            >
              分屏预览
            </button>
            <button
              type="button"
              className={`wc-tab ${viewMode === 'preview' ? 'wc-tab-active' : ''}`}
              onClick={() => setViewMode('preview')}
            >
              全屏预览
            </button>
          </div>

          <button
            type="button"
            className="wc-btn wc-btn-primary"
            onClick={handleSubmit}
            disabled={!ready || loading || saving}
          >
            {saving ? '保存中...' : '保存文章'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="wc-loading" style={{ minHeight: '12rem' }}><Loader2 size={18} className="wc-spinner" /> 加载中...</div>
      ) : !ready ? (
        <div role="alert" className="wc-alert wc-alert-error">
          {error}
          <button type="button" className="wc-btn wc-btn-secondary" onClick={() => {
            setError(''); setLoading(true); setAttempt(value => value + 1);
          }}>重新加载</button>
        </div>
      ) : (
        <section className="wc-card edit-card-wrap">
          <div className="md-file-edit-body">
            <form onSubmit={handleSubmit} className="wc-form">
              {error && <div className="wc-alert wc-alert-error">{error}</div>}

              <>
                <div className="wc-form-grid">
                    {/* 编辑模式无文件名字段，标题独占整行避免右侧留白失衡 */}
                    <div className={`wc-field ${isEdit ? 'wc-field-span' : ''}`}>
                      <label className="wc-label" htmlFor="title">标题<span className="wc-required">*</span></label>
                      <input
                        id="title"
                        className="wc-input"
                        type="text"
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        required
                        placeholder="请输入文章标题"
                      />
                    </div>

                    {!isEdit && (
                      <div className="wc-field">
                        <label className="wc-label" htmlFor="filename">文件名<span className="wc-required">*</span></label>
                        <input
                          id="filename"
                          className="wc-input"
                          type="text"
                          value={formData.filename}
                          onChange={(e) => setFormData({ ...formData, filename: e.target.value })}
                          required
                          placeholder="例如: my-article.md"
                        />
                      </div>
                    )}

                    <div className="wc-field wc-field-span">
                      <label className="wc-label" htmlFor="description">描述</label>
                      <textarea
                        id="description"
                        className="wc-textarea"
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                        rows={2}
                        placeholder="请输入文章简短描述"
                      />
                    </div>

                    <div className="wc-field">
                      <label className="wc-label" htmlFor="category">分类</label>
                      <input
                        id="category"
                        className="wc-input"
                        type="text"
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        placeholder="例如: 技术"
                      />
                    </div>

                    <div className="wc-field">
                      <label className="wc-label" htmlFor="subcategory">二级目录</label>
                      <input
                        id="subcategory"
                        className="wc-input"
                        type="text"
                        value={formData.subcategory}
                        onChange={(e) => setFormData({ ...formData, subcategory: e.target.value })}
                        placeholder="例如: 前端（需先填分类）"
                      />
                    </div>

                    <div className="wc-field wc-field-span">
                      <label className="wc-label" htmlFor="tags">标签</label>
                      <div className="wc-input-group">
                        <input
                          id="tags"
                          className="wc-input"
                          type="text"
                          value={formData.tags}
                          onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                          placeholder="多个标签用逗号分隔"
                        />
                        <button
                          type="button"
                          className="wc-btn wc-btn-secondary"
                          onClick={handleGenerateMeta}
                          disabled={aiTagging || !formData.content.trim()}
                        >
                          <Sparkles size={15} />
                          {aiTagging ? '生成中...' : 'AI 生成'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="wc-check-row">
                    <label className="wc-check">
                      <input
                        type="checkbox"
                        checked={formData.is_public}
                        onChange={(e) => setFormData({ ...formData, is_public: e.target.checked })}
                      />
                      公开发布
                    </label>
                    <label className="wc-check">
                      <input
                        type="checkbox"
                        checked={formData.pinned}
                        onChange={(e) => setFormData({ ...formData, pinned: e.target.checked })}
                      />
                      首页置顶
                    </label>
                    <label className="wc-check">
                      <input
                        type="checkbox"
                        checked={formData.encrypted}
                        onChange={(e) => setFormData({ ...formData, encrypted: e.target.checked })}
                      />
                      加密存储
                    </label>
                  </div>

                  <div className="wc-field">
                    <label className="wc-label">正文内容与实时渲染</label>
                    <div className={`md-split-workspace mode-${viewMode}`}>
                      {(viewMode === 'split' || viewMode === 'edit') && (
                        <div className="md-split-pane md-editor-pane">
                          <div className="md-toolbar" role="toolbar" aria-label="Markdown 格式">
                            {MD_TOOLBAR.map((group) => (
                              <div className="md-toolbar-group" key={group.title}>
                                {group.items.map((item) => (
                                  <button
                                    key={item.kind}
                                    type="button"
                                    className="md-toolbar-btn"
                                    title={item.hint}
                                    aria-label={item.hint}
                                    onClick={() => insertMarkdown(item.kind)}
                                  >
                                    {item.label}
                                  </button>
                                ))}
                              </div>
                            ))}
                          </div>
                          <textarea
                            id="content"
                            ref={contentTextareaRef}
                            className="wc-textarea md-split-textarea"
                            value={formData.content}
                            onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                            onScroll={handleEditorScroll}
                            onKeyDown={handleEditorKeyDown}
                            required
                            placeholder="在此输入 Markdown 正文内容..."
                          />
                          {headings.length > 0 && (
                            <nav className="md-outline-rail" aria-label="文章目录">
                              <p className="md-outline-title">目录</p>
                              <ul className="md-outline-list">
                                {headings.map((heading) => (
                                  <li key={heading.line}>
                                    <button
                                      type="button"
                                      className={`md-outline-item level-${heading.level}${activeHeadingLine === heading.line ? ' active' : ''}`}
                                      onClick={() => jumpToHeading(heading)}
                                      title={heading.text}
                                    >
                                      {heading.text}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </nav>
                          )}
                        </div>
                      )}

                      {(viewMode === 'split' || viewMode === 'preview') && (
                        <div className="md-split-pane md-preview-pane">
                          <div className="preview-header">
                            <span className="preview-title-badge">实时渲染预览</span>
                            <span className="preview-words">{wordCount} 字</span>
                          </div>
                          <div className="preview-body">
                            <MarkdownPreview content={formData.content} />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              </form>
          </div>
        </section>
      )}
    </div>
  );
}
