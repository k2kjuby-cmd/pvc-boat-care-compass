import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Save, Heading2, Heading3, ImagePlus, Eye, Pencil, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArticleBody } from '@/components/site/ArticleBody';
import { VideoPlayer } from '@/components/site/VideoPlayer';
import { adminArticleQuery } from '@/lib/blog-admin.functions';
import { catalogQuery } from '@/lib/catalog';
import { RUBRICS } from '@/lib/blog';
import { parseVideo } from '@/lib/video';
import { seo } from '@/lib/site';

export const Route = createFileRoute('/_authenticated/admin/stati/$id')({
  head: () => seo('Редактирование статьи', 'Редактор материалов для мастерских НеСдует.', '/admin/stati'),
  loader: async ({ params, context }) => {
    const [a] = await Promise.all([context.queryClient.ensureQueryData(adminArticleQuery(params.id)), context.queryClient.ensureQueryData(catalogQuery)]);
    if (!a) throw notFound(); return a;
  },
  errorComponent: () => <p role="alert">Не удалось загрузить редактор.</p>,
  notFoundComponent: () => <p>Статья не найдена.</p>,
  component: ArticleEditor,
});
type Row = Database['public']['Tables']['articles']['Row'];
function ArticleEditor() {
  const { id } = Route.useParams(); const { data } = useSuspenseQuery(adminArticleQuery(id)); const { data: products } = useSuspenseQuery(catalogQuery);
  const [a, setA] = useState<Row | null>(data); const [preview, setPreview] = useState(false); const [busy, setBusy] = useState(false);
  const [caption, setCaption] = useState(''); const [illustrative, setIllustrative] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null); const qc = useQueryClient();
  useEffect(() => { setA(data); }, [data]);
  if (!a) return null;
  const article = a;
  function set<K extends keyof Row>(key: K, value: Row[K]) { setA(prev => prev ? { ...prev, [key]: value } : prev); }
  function insert(text: string) {
    const el = bodyRef.current; const start = el?.selectionStart ?? article.body.length; const end = el?.selectionEnd ?? start;
    set('body', article.body.slice(0, start) + '\n\n' + text + '\n\n' + article.body.slice(end));
  }
  async function upload(file: File | undefined, cover: boolean) {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) { toast.error('Выберите изображение до 10 МБ'); return; }
    setBusy(true);
    try {
      const path = `articles/${id}/${crypto.randomUUID()}.${file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'jpg'}`;
      const { error } = await supabase.storage.from('product-images').upload(path, file);
      if (error) throw error;
      const { data: url, error: signError } = await supabase.storage.from('product-images').createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
      if (signError || !url) throw signError;
      if (cover) set('cover_url', url.signedUrl);
      else insert(`![${caption.replace(/[\[\]|]/g, '')}${illustrative ? '|иллюстрация' : ''}](${url.signedUrl})`);
    } catch { toast.error('Не удалось загрузить фото'); } finally { setBusy(false); }
  }
  async function save() {
    if (!article.title.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) { toast.error('Укажите заголовок и адрес латиницей, цифрами и дефисами'); return; }
    if (article.video_url && !parseVideo(article.video_url)) { toast.error('Укажите ссылку VK Видео, Rutube или YouTube'); return; }
    if (article.cover_url && !article.cover_url.startsWith('https://')) { toast.error('Адрес обложки должен начинаться с https://'); return; }
    setBusy(true);
    const { id: _id, created_at: _created, ...values } = article;
    const { error } = await supabase.from('articles').update({ ...values, video_url: article.video_url?.trim() || null, updated_at: new Date().toISOString() }).eq('id', id);
    setBusy(false);
    if (error) { toast.error('Не удалось сохранить: проверьте уникальность адреса'); return; }
    toast.success('Статья сохранена');
    await Promise.all([qc.invalidateQueries({ queryKey: ['admin-article', id] }), qc.invalidateQueries({ queryKey: ['admin-articles'] }), qc.invalidateQueries({ queryKey: ['articles'] }), qc.invalidateQueries({ queryKey: ['article'] })]);
  }
  const video = parseVideo(article.video_url, article.video_vertical);
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><Button asChild variant="ghost"><Link to="/admin/stati"><ArrowLeft className="h-4 w-4" />Статьи</Link></Button><div className="flex gap-2"><Button variant="outline" onClick={() => setPreview(!preview)}>{preview ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{preview ? 'Редактор' : 'Предпросмотр'}</Button><Button onClick={save} disabled={busy}><Save className="h-4 w-4" />Сохранить</Button></div></div>
    <h1 className="text-2xl uppercase">Редактирование статьи</h1>
    {preview ? <div className="space-y-6"><h2 className="text-3xl">{article.title}</h2>{article.excerpt && <p className="text-muted-foreground">{article.excerpt}</p>}{article.cover_url && <figure><img src={article.cover_url} alt={article.title} className="max-h-96 w-full object-contain" />{article.cover_illustrative && <figcaption className="text-sm text-muted-foreground">иллюстративное изображение</figcaption>}</figure>}<ArticleBody body={article.body} />{video && <div className="max-w-3xl"><VideoPlayer video={video} title={article.title} /></div>}</div> : <>
      <div className="grid gap-4 md:grid-cols-2"><div className="space-y-2"><Label htmlFor="article-title">Заголовок / H1</Label><Input id="article-title" value={article.title} onChange={e => set('title', e.target.value)} /></div><div className="space-y-2"><Label htmlFor="article-slug">Адрес статьи</Label><Input id="article-slug" value={article.slug} onChange={e => set('slug', e.target.value)} /></div>
        <div className="space-y-2"><Label>Рубрика</Label><Select value={article.rubric} onValueChange={v => set('rubric', v)}><SelectTrigger aria-label="Рубрика"><SelectValue /></SelectTrigger><SelectContent>{RUBRICS.map(r => <SelectItem key={r.slug} value={r.slug}>{r.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2"><Label>Статус</Label><Select value={article.status} onValueChange={v => set('status', v)}><SelectTrigger aria-label="Статус"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">Черновик</SelectItem><SelectItem value="published">Опубликована</SelectItem></SelectContent></Select></div>
        <div className="space-y-2"><Label htmlFor="article-date">Дата публикации</Label><Input id="article-date" type="date" value={article.published_at} onChange={e => set('published_at', e.target.value)} required /></div>
      </div>
      <div className="space-y-2"><Label htmlFor="article-excerpt">Краткое описание</Label><Textarea id="article-excerpt" value={article.excerpt ?? ''} onChange={e => set('excerpt', e.target.value)} /></div>
      <div className="space-y-3"><Label htmlFor="article-cover">Обложка</Label><Input id="article-cover" value={article.cover_url ?? ''} onChange={e => set('cover_url', e.target.value)} placeholder="https://…" /><Input aria-label="Загрузить обложку" type="file" accept="image/*" disabled={busy} onChange={e => upload(e.target.files?.[0], true)} /><label className="flex items-center gap-2 text-sm"><Checkbox checked={article.cover_illustrative} onCheckedChange={v => set('cover_illustrative', v === true)} />Иллюстративное изображение</label></div>
      <div className="space-y-3"><Label htmlFor="article-body">Текст статьи</Label><div className="flex flex-wrap gap-2"><Button variant="outline" size="icon" title="Заголовок раздела" aria-label="Добавить заголовок раздела" onClick={() => insert('## Заголовок раздела')}><Heading2 className="h-4 w-4" /></Button><Button variant="outline" size="icon" title="Подзаголовок" aria-label="Добавить подзаголовок" onClick={() => insert('### Подзаголовок')}><Heading3 className="h-4 w-4" /></Button></div><Textarea ref={bodyRef} id="article-body" rows={18} value={article.body} onChange={e => set('body', e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2"><Input aria-label="Подпись к фото" placeholder="Подпись к фото" value={caption} onChange={e => setCaption(e.target.value)} /><label className="flex items-center gap-2 text-sm"><Checkbox checked={illustrative} onCheckedChange={v => setIllustrative(v === true)} />Иллюстративное фото</label><Label className="flex items-center gap-2"><ImagePlus className="h-4 w-4" />Фото в текст</Label><Input aria-label="Добавить фото в текст" type="file" accept="image/*" disabled={busy} onChange={e => upload(e.target.files?.[0], false)} /></div><p className="text-xs text-muted-foreground">Фото «до/после» — только реальные, без ИИ-картинок.</p>
      </div>
      <div className="space-y-2"><Label htmlFor="article-video">Ссылка на видео</Label><Input id="article-video" value={article.video_url ?? ''} onChange={e => set('video_url', e.target.value)} placeholder="VK Видео, Rutube или YouTube" /><label className="flex items-center gap-2 text-sm"><Checkbox checked={article.video_vertical} onCheckedChange={v => set('video_vertical', v === true)} />Вертикальный ролик</label></div>
      <fieldset className="space-y-3"><legend className="mb-3 font-display">Связанные товары</legend><div className="grid gap-3 sm:grid-cols-2">{products.map(p => <label key={p.id} className="flex items-start gap-2 text-sm"><Checkbox checked={article.related_product_ids.includes(p.id)} onCheckedChange={v => set('related_product_ids', v === true ? [...article.related_product_ids, p.id] : article.related_product_ids.filter(x => x !== p.id))} />{p.name}</label>)}</div></fieldset>
      <div className="grid gap-4 md:grid-cols-2"><div className="space-y-2"><Label htmlFor="article-seo-title">Title (необязательно)</Label><Input id="article-seo-title" value={article.seo_title ?? ''} onChange={e => set('seo_title', e.target.value)} /></div><div className="space-y-2"><Label htmlFor="article-seo-description">Description (необязательно)</Label><Textarea id="article-seo-description" value={article.seo_description ?? ''} onChange={e => set('seo_description', e.target.value)} /></div></div>
    </>}
  </div>;
}
