import { requestError } from '../utils/requestError';
import { useCallback, useEffect, useState, useRef } from 'react';
import { Pencil, Save, X, Upload, ExternalLink, Calendar, Check, Loader2, Settings, Plus, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { Service } from '../services';
import type { SiteConfig } from '../services/models/SiteConfig';
import type { SiteConfigUpdate } from '../services/models/SiteConfigUpdate';
import { revalidateSiteConfig } from '../utils/cache';
import { useToast } from '../components/useToast';
import './SiteConfig.css';

/**
 * 后台 v2 前端（/admin）与后端 API 同源于统一网关，但 API 走 /api/v1 前缀。
 * 数据库里 site_icon / profile_image 存的是 /api/v1/proxy/oss/... 形态，
 * 直接放进 <img src> 会被 SPA 的 /admin 基址吃掉，页面显示成破图。
 * 这里统一改写为浏览器可直接请求的 API 相对地址。
 */
function resolveAssetUrl(raw?: string | null): string {
  if (!raw) return ''
  const url = String(raw).trim()
  if (!url) return ''
  if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) return url
  // 已是 /api/v1 前缀：相对站点根，浏览器按当前 origin 解析即可
  if (url.startsWith('/api/')) return url
  if (url.startsWith('/')) return `/api/v1/proxy/oss${url}`
  return `/api/v1/proxy/oss/${url.replace(/^\/+/, '')}`
}


// 后端 create 接口仅 site_name 必填，其余字段可选
interface SiteConfigForm {
  site_name: string;
  site_signature: string;
  site_announcement: string;
  is_active: boolean;
}

const EMPTY_FORM: SiteConfigForm = {
  site_name: '',
  site_signature: '',
  site_announcement: '',
  is_active: true,
};

/** 素材库里的一张图：source=default 为系统内置图（可停用、不可删除） */
interface AssetItem {
  url: string;
  enabled: boolean;
  source: 'default' | 'upload';
}

/** 素材库：{category: {variant: AssetItem[]}} */
type AssetLibrary = Record<'desktop' | 'mobile' | 'background', Record<'light' | 'dark', AssetItem[]>>;

export default function SiteConfig() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [loading, setLoading] = useState(true);
  // noConfig=后端无激活配置（404），可创建初始配置；loadFailed=其他加载错误
  const [noConfig, setNoConfig] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [createForm, setCreateForm] = useState<SiteConfigForm>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [uploadingProfile, setUploadingProfile] = useState(false);
  const [formData, setFormData] = useState<SiteConfigUpdate>({
    site_name: '',
    site_signature: '',
    site_announcement: '',
    site_icon: '',
    profile_image: '',
    is_active: true,
  });
  const iconUploadRef = useRef<HTMLInputElement>(null);
  const profileUploadRef = useRef<HTMLInputElement>(null);
  // 主题素材（Banner 图 / 背景图）上传状态：key = `${category}-${variant}`
  const [uploadingAsset, setUploadingAsset] = useState<string | null>(null);
  // 素材库：{category: {variant: AssetItem[]}}，含系统默认图与启用状态
  const [assetLibrary, setAssetLibrary] = useState<AssetLibrary | null>(null);
  const assetUploadRef = useRef<HTMLInputElement>(null);
  const assetTargetRef = useRef<{ category: 'desktop' | 'mobile' | 'background'; variant: 'light' | 'dark' }>({
    category: 'desktop',
    variant: 'light',
  });

  const toast = useToast();

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setLoading(true);
    setNoConfig(false);
    setLoadFailed(false);
    try {
      const response = await Service.readActiveSiteConfigApiV1SiteConfigActiveGet();
      setConfig(response);
      // 初始化表单数据
      setFormData({
        site_name: response.site_name || '',
        site_signature: response.site_signature || '',
        site_announcement: response.site_announcement || '',
        site_icon: response.site_icon || '',
        profile_image: response.profile_image || '',
        is_active: response.is_active ?? true,
      });
      loadAssetLibrary(response.id);
    } catch (error) {
      console.error('加载配置失败:', error);
      if (requestError(error).status === 404) {
        setNoConfig(true);
      } else {
        setLoadFailed(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCreateInputChange = (field: keyof SiteConfigForm, value: string | boolean) => {
    setCreateForm(prev => ({ ...prev, [field]: value }));
  };

  const handleCreate = async () => {
    if (!createForm.site_name.trim()) {
      toast.error('请填写网站名称');
      return;
    }

    setCreating(true);
    try {
      await Service.createSiteConfigApiV1SiteConfigPost({
        site_name: createForm.site_name.trim(),
        site_signature: createForm.site_signature || null,
        site_announcement: createForm.site_announcement || null,
        is_active: createForm.is_active,
      });
      toast.success('初始配置创建成功');
      setCreateForm(EMPTY_FORM);
      // 新配置生效后同样通知前台清缓存（与保存路径一致）
      revalidateSiteConfig().catch(err => {
        console.error('清除缓存失败（不影响主要功能）:', err);
      });
      await loadConfig();
    } catch (error) {
      console.error('创建配置失败:', error);
      const detail = requestError(error).detail;
      toast.error(typeof detail === 'string' ? detail : '创建配置失败');
    } finally {
      setCreating(false);
    }
  };

  const handleEdit = () => {
    setEditing(true);
  };

  const handleCancel = () => {
    if (config) {
      setFormData({
        site_name: config.site_name || '',
        site_signature: config.site_signature || '',
        site_announcement: config.site_announcement || '',
        site_icon: config.site_icon || '',
        profile_image: config.profile_image || '',
        is_active: config.is_active ?? true,
      });
    }
    setEditing(false);
  };

  const handleSave = async () => {
    if (!config?.id) {
      alert('配置ID不存在');
      return;
    }

    setSaving(true);
    // 乐观更新：先更新 UI，让用户立即看到变化
    const optimisticConfig: SiteConfig = {
      ...config,
      ...formData,
      updated_at: new Date().toISOString(),
    };
    setConfig(optimisticConfig);
    setEditing(false);

    try {
      const updatedConfig = await Service.updateSiteConfigApiV1SiteConfigConfigIdPut(
        config.id,
        formData
      );
      // 用服务器返回的真实数据更新（包含正确的 updated_at）
      setConfig(updatedConfig);

      // 清除缓存（后台进行，不阻塞 UI）
      revalidateSiteConfig().catch(err => {
        console.error('清除缓存失败（不影响主要功能）:', err);
      });

      // 使用 requestAnimationFrame 确保 UI 更新后再显示提示
      requestAnimationFrame(() => {
        setTimeout(() => {
          alert('配置更新成功！');
        }, 100);
      });
    } catch (error) {
      console.error('更新配置失败:', error);
      // 如果失败，恢复原始数据和编辑状态
      setConfig(config);
      setEditing(true);
      requestAnimationFrame(() => {
        setTimeout(() => {
          alert('更新配置失败，请查看控制台');
        }, 100);
      });
    } finally {
      setSaving(false);
    }
  };

  const handleInputChange = (field: keyof SiteConfigUpdate, value: string | boolean) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleIconUpload = async () => {
    if (!iconUploadRef.current?.files?.[0]) {
      alert('请选择要上传的图标');
      return;
    }

    if (!config?.id) {
      alert('配置ID不存在');
      return;
    }

    setUploadingIcon(true);
    try {
      const file = iconUploadRef.current.files[0];
      const formData = {
        file: file,
      };

      const response = await Service.uploadSiteIconApiV1SiteConfigConfigIdUploadIconPost(
        config.id,
        formData
      );
      if (iconUploadRef.current) {
        iconUploadRef.current.value = '';
      }

      // 尝试从响应中获取 URL，如果没有则重新加载配置
      let iconUrl: string | null = null;
      if (response && typeof response === 'object') {
        // 检查响应中是否有 URL 字段
        const data: Record<string, unknown> = { ...response };
        iconUrl = ['url', 'site_icon', 'icon_url'].map(key => data[key])
          .find((url): url is string => typeof url === 'string' && url.length > 0) ?? null;
      }

      if (iconUrl) {
        // 如果响应中有 URL，立即更新（乐观更新）
        const optimisticConfig: SiteConfig = {
          ...config,
          site_icon: iconUrl,
          updated_at: new Date().toISOString(),
        };
        setConfig(optimisticConfig);
        if (editing) {
          setFormData(prev => ({
            ...prev,
            site_icon: iconUrl || prev.site_icon,
          }));
        }
      }

      // 清除缓存
      revalidateSiteConfig().catch(err => {
        console.error('清除缓存失败（不影响主要功能）:', err);
      });

      // 重新加载配置以确保数据同步（后台进行，不阻塞 UI）
      Service.readActiveSiteConfigApiV1SiteConfigActiveGet().then(updatedConfig => {
        setConfig(updatedConfig);
        if (editing) {
          setFormData(prev => ({
            ...prev,
            site_icon: updatedConfig.site_icon || prev.site_icon,
          }));
        }
      }).catch(err => {
        console.error('重新加载配置失败:', err);
      });

      // 延迟显示提示，让 UI 先更新
      requestAnimationFrame(() => {
        setTimeout(() => {
          alert('图标上传成功！');
        }, 100);
      });
    } catch (error) {
      console.error('上传图标失败:', error);
      alert('上传图标失败，请查看控制台');
    } finally {
      setUploadingIcon(false);
    }
  };

  /** 打开文件选择器，指定要上传的素材槽位 */
  const pickAsset = (category: 'desktop' | 'mobile' | 'background', variant: 'light' | 'dark') => {
    assetTargetRef.current = { category, variant };
    assetUploadRef.current?.click();
  };

  /** 读取素材库（含系统默认图与每张图的启用状态） */
  const loadAssetLibrary = useCallback(async (configId: number) => {
    try {
      const res = await Service.getAssetLibraryApiV1SiteConfigConfigIdAssetLibraryGet(configId);
      const library = (res as { library?: AssetLibrary }).library;
      if (library) setAssetLibrary(library);
    } catch {
      // 素材库读取失败不阻断页面，下方仍可上传
    }
  }, []);

  /** 启用 / 停用一张素材。系统默认图同样可停用，停用不删除。 */
  const handleAssetToggle = useCallback(
    async (
      category: 'desktop' | 'mobile' | 'background',
      variant: 'light' | 'dark',
      url: string,
      enabled: boolean,
    ) => {
      if (!config) return;
      const key = `toggle-${category}-${variant}-${url}`;
      setUploadingAsset(key);
      try {
        const res = await Service.toggleAssetApiV1SiteConfigConfigIdAssetLibraryTogglePut(config.id, {
          category,
          variant,
          url,
          enabled,
        });
        const library = (res as { library?: AssetLibrary }).library;
        if (library) setAssetLibrary(library);
        toast.success(enabled ? '已启用' : '已停用');
        revalidateSiteConfig().catch(() => {});
      } catch (err) {
        toast.error(requestError(err).message || '操作失败');
      } finally {
        setUploadingAsset(null);
      }
    },
    [config, toast],
  );

  /** 上传主题素材到后端，成功后刷新配置 */
  const handleAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !config) return;

    const { category, variant } = assetTargetRef.current;
    const targetKey = `${category}-${variant}`;

    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      e.target.value = '';
      return;
    }

    setUploadingAsset(targetKey);
    try {
      const response = await Service.uploadThemeAssetApiV1SiteConfigConfigIdUploadThemeAssetPost(
        config.id,
        category,
        { file },
        variant,
      );
      e.target.value = '';

      void response;
      await loadAssetLibrary(config.id);
      toast.success('素材上传成功');
      revalidateSiteConfig().catch(() => {});
    } catch (err) {
      e.target.value = '';
      toast.error(requestError(err).message || '素材上传失败');
    } finally {
      setUploadingAsset(null);
    }
  };

  /** 删除某槽位的一张图（url 精确匹配）；刷新配置与前台缓存 */
  const handleAssetDelete = useCallback(
    async (category: 'desktop' | 'mobile' | 'background', variant: 'light' | 'dark', url: string) => {
      if (!config) return;
      const key = `${category}-${variant}`;
      if (!window.confirm('确定删除这张 Banner 图吗？删除后前台会立即恢复成默认图。')) return;
      setUploadingAsset(`del-${key}`);
      try {
        const response = await Service.deleteThemeAssetApiV1SiteConfigConfigIdThemeAssetDelete(
          config.id,
          category,
          variant,
          url,
        );
        void response;
        await loadAssetLibrary(config.id);
        toast.success('已删除');
        revalidateSiteConfig().catch(() => {});
      } catch (err) {
        toast.error(requestError(err).message || '删除失败');
      } finally {
        setUploadingAsset(null);
      }
    },
    [config, toast],
  );

  /** 左右移动调整轮播顺序（第一张就是前台首屏显示的那张） */
  const handleAssetMove = useCallback(
    async (
      category: 'desktop' | 'mobile' | 'background',
      variant: 'light' | 'dark',
      from: number,
      to: number,
    ) => {
      if (!config) return;
      // 排序只在上传图之间进行：系统默认图固定排在最前，不参与交换
      const current: AssetItem[] = assetLibrary?.[category]?.[variant] ?? [];
      const defaults = current.filter(i => i.source !== 'upload');
      const uploads = current.filter(i => i.source === 'upload');
      if (to < 0 || to >= uploads.length) return;
      const nextUploads = [...uploads];
      const [moved] = nextUploads.splice(from, 1);
      nextUploads.splice(to, 0, moved);
      const next = [...defaults, ...nextUploads].map(i => i.url);

      setUploadingAsset(`order-${category}-${variant}`);
      try {
        const response = await Service.reorderThemeAssetApiV1SiteConfigConfigIdThemeAssetOrderPut(
          config.id,
          { category, variant, urls: next },
        );
        void response;
        await loadAssetLibrary(config.id);
        revalidateSiteConfig().catch(() => {});
      } catch (err) {
        toast.error(requestError(err).message || '调整顺序失败');
      } finally {
        setUploadingAsset(null);
      }
    },
    [config, assetLibrary, toast],
  );

  const handleProfileUpload = async () => {
    if (!profileUploadRef.current?.files?.[0]) {
      alert('请选择要上传的个人资料图片');
      return;
    }

    if (!config?.id) {
      alert('配置ID不存在');
      return;
    }

    setUploadingProfile(true);
    try {
      const file = profileUploadRef.current.files[0];
      const formData = {
        file: file,
      };

      const response = await Service.uploadProfileImageApiV1SiteConfigConfigIdUploadProfilePost(
        config.id,
        formData
      );
      if (profileUploadRef.current) {
        profileUploadRef.current.value = '';
      }

      // 尝试从响应中获取 URL，如果没有则重新加载配置
      let profileUrl: string | null = null;
      if (response && typeof response === 'object') {
        // 检查响应中是否有 URL 字段
        const data: Record<string, unknown> = { ...response };
        profileUrl = ['url', 'profile_image', 'profile_url'].map(key => data[key])
          .find((url): url is string => typeof url === 'string' && url.length > 0) ?? null;
      }

      if (profileUrl) {
        // 如果响应中有 URL，立即更新（乐观更新）
        const optimisticConfig: SiteConfig = {
          ...config,
          profile_image: profileUrl,
          updated_at: new Date().toISOString(),
        };
        setConfig(optimisticConfig);
        if (editing) {
          setFormData(prev => ({
            ...prev,
            profile_image: profileUrl || prev.profile_image,
          }));
        }
      }

      // 清除缓存
      revalidateSiteConfig().catch(err => {
        console.error('清除缓存失败（不影响主要功能）:', err);
      });

      // 重新加载配置以确保数据同步（后台进行，不阻塞 UI）
      Service.readActiveSiteConfigApiV1SiteConfigActiveGet().then(updatedConfig => {
        setConfig(updatedConfig);
        if (editing) {
          setFormData(prev => ({
            ...prev,
            profile_image: updatedConfig.profile_image || prev.profile_image,
          }));
        }
      }).catch(err => {
        console.error('重新加载配置失败:', err);
      });

      // 延迟显示提示，让 UI 先更新
      requestAnimationFrame(() => {
        setTimeout(() => {
          alert('个人资料图片上传成功！');
        }, 100);
      });
    } catch (error) {
      console.error('上传个人资料图片失败:', error);
      alert('上传个人资料图片失败，请查看控制台');
    } finally {
      setUploadingProfile(false);
    }
  };

  return (
    <div className="wc-page site-config-page">
      <div className="wc-page-header">
        <div className="wc-page-heading">
          <span className="wc-accent-bar" />
          <div>
            <h1 className="wc-page-title">网站配置</h1>
            <p className="wc-page-subtitle">管理网站名称、图标与公告</p>
          </div>
        </div>
        {!editing ? (
          <div className="wc-page-actions">
            <button type="button" onClick={handleEdit} className="wc-btn wc-btn-primary">
              <Pencil size={16} /> 编辑配置
            </button>
          </div>
        ) : (
          <div className="wc-page-actions">
            <button type="button" onClick={handleCancel} className="wc-btn wc-btn-secondary" disabled={saving}>取消</button>
            <button type="button" onClick={handleSave} className="wc-btn wc-btn-primary" disabled={saving}>
              {saving ? '保存中...' : <><Save size={16} /> 保存</>}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="wc-loading site-config-loading"><Loader2 size={18} className="wc-spinner" /> 加载中...</div>
      ) : noConfig ? (
        <section className="wc-card">
          <div className="wc-card-header">
            <div>
              <h2 className="wc-card-title">创建初始配置</h2>
              <p className="wc-card-subtitle">当前还没有激活的站点配置，填写基本信息创建一条</p>
            </div>
          </div>
          <form
            className="wc-form wc-card-body"
            onSubmit={(e) => { e.preventDefault(); handleCreate(); }}
          >
            <div className="wc-field">
              <label className="wc-label">网站名称 *</label>
              <input
                type="text"
                value={createForm.site_name}
                onChange={(e) => handleCreateInputChange('site_name', e.target.value)}
                className="wc-input"
                placeholder="请输入网站名称"
                disabled={creating}
              />
            </div>
            <div className="wc-field">
              <label className="wc-label">网站签名</label>
              <input
                type="text"
                value={createForm.site_signature}
                onChange={(e) => handleCreateInputChange('site_signature', e.target.value)}
                className="wc-input"
                placeholder="请输入网站签名"
                disabled={creating}
              />
            </div>
            <div className="wc-field">
              <label className="wc-label">网站公告</label>
              <textarea
                value={createForm.site_announcement}
                onChange={(e) => handleCreateInputChange('site_announcement', e.target.value)}
                className="wc-textarea"
                placeholder="请输入网站公告"
                rows={4}
                disabled={creating}
              />
            </div>
            <div className="wc-field">
              <label className="wc-label">启用状态</label>
              <label className="wc-check">
                <input
                  type="checkbox"
                  checked={createForm.is_active}
                  onChange={(e) => handleCreateInputChange('is_active', e.target.checked)}
                  disabled={creating}
                />
                <span>{createForm.is_active ? '已启用' : '已禁用'}</span>
              </label>
            </div>
            <div className="wc-field">
              <button type="submit" className="wc-btn wc-btn-primary" disabled={creating || !createForm.site_name.trim()}>
                {creating ? '创建中...' : <><Plus size={16} /> 创建配置</>}
              </button>
            </div>
          </form>
        </section>
      ) : loadFailed ? (
        <div className="wc-empty">
          <span className="wc-empty-icon"><Settings size={28} /></span>
          <p>配置加载失败</p>
          <button type="button" className="wc-btn wc-btn-secondary" onClick={loadConfig}>重试</button>
        </div>
      ) : !config ? (
        <div className="wc-empty">
          <span className="wc-empty-icon"><Settings size={28} /></span>
          <p>暂无网站配置</p>
        </div>
      ) : (
        <>
        <section className="wc-card">
        <div className="wc-card-header">
          <div>
            <h2 className="wc-card-title">基本信息</h2>
            <p className="wc-card-subtitle">网站名称、签名与公告</p>
          </div>
        </div>
        <form className="wc-form wc-card-body">
          <div className="wc-field">
            <label className="wc-label">网站名称</label>
            {editing ? (
              <input type="text" value={formData.site_name || ''} onChange={(e) => handleInputChange('site_name', e.target.value)} className="wc-input" placeholder="请输入网站名称" />
            ) : (
              <p className="sc-value">{config.site_name || '未设置'}</p>
            )}
          </div>

          <div className="wc-field">
            <label className="wc-label">网站签名</label>
            {editing ? (
              <input type="text" value={formData.site_signature || ''} onChange={(e) => handleInputChange('site_signature', e.target.value)} className="wc-input" placeholder="请输入网站签名" />
            ) : (
              <p className="sc-value">{config.site_signature || '未设置'}</p>
            )}
          </div>

          <div className="wc-field">
            <label className="wc-label">网站公告</label>
            {editing ? (
              <textarea value={formData.site_announcement || ''} onChange={(e) => handleInputChange('site_announcement', e.target.value)} className="wc-textarea" placeholder="请输入网站公告" rows={4} />
            ) : (
              <p className="sc-value sc-pre">{config.site_announcement || '未设置'}</p>
            )}
          </div>

          <div className="wc-field">
            <label className="wc-label">启用状态</label>
            {editing ? (
              <label className="wc-check">
                <input
                  type="checkbox"
                  checked={formData.is_active ?? true}
                  onChange={(e) => handleInputChange('is_active', e.target.checked)}
                />
                <span>{formData.is_active ? '已启用' : '已禁用'}</span>
              </label>
            ) : (
              <p className="sc-value">
                {config.is_active ? <><Check size={16} /> 已启用</> : <><X size={16} /> 已禁用</>}
              </p>
            )}
          </div>
        </form>
      </section>

      <section className="wc-card">
        <div className="wc-card-header">
          <div>
            <h2 className="wc-card-title">图片设置</h2>
            <p className="wc-card-subtitle">网站图标与个人资料图片</p>
          </div>
        </div>
        <div className="wc-form wc-card-body">
          <div className="wc-field">
            <label className="wc-label">网站图标</label>
            <div className="sc-image-section">
              {(config.site_icon || formData.site_icon) && (
                <img src={resolveAssetUrl(formData.site_icon || config.site_icon || '')} alt="网站图标" className="sc-image-preview" />
              )}
              <div className="sc-image-controls">
                {editing ? (
                  <>
                    <div className="wc-input-group">
                      <input type="text" value={formData.site_icon || ''} onChange={(e) => handleInputChange('site_icon', e.target.value)} className="wc-input" placeholder="图标URL或上传文件" />
                      <button type="button" onClick={() => iconUploadRef.current?.click()} disabled={uploadingIcon} className="wc-btn wc-btn-secondary">
                        {uploadingIcon ? '上传中...' : <><Upload size={16} /> 上传图标</>}
                      </button>
                    </div>
                    <input ref={iconUploadRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleIconUpload} />
                  </>
                ) : (
                  <>
                    <input ref={iconUploadRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleIconUpload} />
                    <button type="button" onClick={() => iconUploadRef.current?.click()} disabled={uploadingIcon} className="wc-btn wc-btn-secondary">
                      {uploadingIcon ? '上传中...' : <><Upload size={16} /> 上传图标</>}
                    </button>
                    {config.site_icon && (
                      <a href={resolveAssetUrl(config.site_icon)} target="_blank" rel="noopener noreferrer" className="wc-btn wc-btn-ghost"><ExternalLink size={14} /> 查看图标</a>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="wc-field">
            <label className="wc-label">个人资料图片</label>
            <div className="sc-image-section">
              {(config.profile_image || formData.profile_image) && (
                <img src={resolveAssetUrl(formData.profile_image || config.profile_image || '')} alt="个人资料" className="sc-image-preview sc-image-large" />
              )}
              <div className="sc-image-controls">
                {editing ? (
                  <>
                    <div className="wc-input-group">
                      <input type="text" value={formData.profile_image || ''} onChange={(e) => handleInputChange('profile_image', e.target.value)} className="wc-input" placeholder="头像URL或上传文件" />
                      <button type="button" onClick={() => profileUploadRef.current?.click()} disabled={uploadingProfile} className="wc-btn wc-btn-secondary">
                        {uploadingProfile ? '上传中...' : <><Upload size={16} /> 上传头像</>}
                      </button>
                    </div>
                    <input ref={profileUploadRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleProfileUpload} />
                  </>
                ) : (
                  <>
                    <input ref={profileUploadRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleProfileUpload} />
                    <button type="button" onClick={() => profileUploadRef.current?.click()} disabled={uploadingProfile} className="wc-btn wc-btn-secondary">
                      {uploadingProfile ? '上传中...' : <><Upload size={16} /> 上传头像</>}
                    </button>
                    {config.profile_image && (
                      <a href={resolveAssetUrl(config.profile_image)} target="_blank" rel="noopener noreferrer" className="wc-btn wc-btn-ghost"><ExternalLink size={14} /> 查看图片</a>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="wc-field">
            <label className="wc-label">主题素材（首页 Banner / 背景）</label>
            <p className="wc-hint" style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--wc-text-secondary, #888)' }}>
              上传后会覆盖前台首页对应的 Banner 图；不上传时前台沿用内置默认图。建议宽高比：桌面 16:9，移动端 9:16。
            </p>
            <input
              ref={assetUploadRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleAssetUpload}
            />
            <div className="sc-asset-grid">
              {([
                { category: 'desktop', variant: 'light', label: '桌面 · 亮色' },
                { category: 'desktop', variant: 'dark', label: '桌面 · 暗色' },
                { category: 'mobile', variant: 'light', label: '移动 · 亮色' },
                { category: 'mobile', variant: 'dark', label: '移动 · 暗色' },
              ] as const).map(({ category, variant, label }) => {
                const key = `${category}-${variant}`;
                const busy = uploadingAsset === key;
                const items = assetLibrary?.[category]?.[variant] ?? [];
                const enabledItems = items.filter(i => i.enabled);
                const uploadItems = items.filter(i => i.source === 'upload');
                return (
                  <div key={key} className="sc-asset-card">
                    <div className="sc-asset-head">
                      <span className="sc-asset-title">{label}</span>
                      <span className="sc-asset-status">
                        {items.length > 0 ? `已启用 ${enabledItems.length} / 共 ${items.length}` : '加载中...'}
                      </span>
                    </div>

                    {items.length > 0 && (
                      <div className="sc-asset-thumbs">
                        {items.map((item, index) => {
                          const isUpload = item.source === 'upload';
                          const uploadIndex = uploadItems.findIndex(i => i.url === item.url);
                          const toggling = uploadingAsset === `toggle-${category}-${variant}-${item.url}`;
                          return (
                            <div
                              key={`${item.url}-${index}`}
                              className={`sc-asset-thumb${item.enabled ? '' : ' sc-asset-thumb--off'}`}
                            >
                              <img src={resolveAssetUrl(item.url)} alt={`${label} ${index + 1}`} loading="lazy" />
                              <button
                                type="button"
                                className="sc-asset-switch"
                                title={item.enabled ? '点击停用（不删除）' : '点击启用'}
                                aria-label={item.enabled ? '停用这张' : '启用这张'}
                                disabled={toggling}
                                onClick={() => handleAssetToggle(category, variant, item.url, !item.enabled)}
                              >
                                {toggling ? <Loader2 size={13} className="sc-spin" /> : item.enabled ? <Check size={13} /> : null}
                              </button>
                              {item.source === 'default' && <span className="sc-asset-badge">默认</span>}
                              {isUpload && item.enabled && enabledItems[0]?.url === item.url && (
                                <span className="sc-asset-badge sc-asset-badge--first">首屏</span>
                              )}
                              {isUpload && (
                                <div className="sc-asset-thumb-actions">
                                  <button
                                    type="button"
                                    title="前移"
                                    aria-label="前移"
                                    disabled={uploadIndex <= 0 || busy}
                                    onClick={() => handleAssetMove(category, variant, uploadIndex, uploadIndex - 1)}
                                  >
                                    <ChevronLeft size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    title="后移"
                                    aria-label="后移"
                                    disabled={uploadIndex >= uploadItems.length - 1 || busy}
                                    onClick={() => handleAssetMove(category, variant, uploadIndex, uploadIndex + 1)}
                                  >
                                    <ChevronRight size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    title="删除这张"
                                    aria-label="删除这张"
                                    className="sc-asset-del"
                                    disabled={uploadingAsset === `del-${key}`}
                                    onClick={() => handleAssetDelete(category, variant, item.url)}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      className="wc-btn wc-btn-secondary sc-asset-upload"
                      disabled={busy}
                      onClick={() => pickAsset(category, variant)}
                    >
                      {busy ? '上传中...' : <><Plus size={16} /> 上传到本库</>}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="wc-card">
        <div className="wc-card-header">
          <div>
            <h2 className="wc-card-title">其他信息</h2>
            <p className="wc-card-subtitle">系统记录的时间信息</p>
          </div>
        </div>
        <div className="wc-card-body">
          <div className="sc-meta-row">
            <span className="sc-meta-label"><Calendar size={14} /> 创建时间</span>
            <span className="sc-meta-value">{new Date(config.created_at).toLocaleString()}</span>
          </div>
          <div className="sc-meta-row">
            <span className="sc-meta-label"><Calendar size={14} /> 更新时间</span>
            <span className="sc-meta-value">{new Date(config.updated_at).toLocaleString()}</span>
          </div>
        </div>
      </section>
        </>
      )}
    </div>
  );
}
