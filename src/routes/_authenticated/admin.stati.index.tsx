import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { adminArticlesQuery } from '@/lib/blog-admin.functions';
import { rubricName, formatDate } from '@/lib/blog';
import { seo } from '@/lib/site';

export const Route = createFileRoute('/_authenticated/admin/stati/')({
  head: () => seo('Управление статьями', 'Статьи и видео для мастерских НеСдует.', '/admin/stati'),
  loader: ({ context }) => context.queryClient.ensureQueryData(adminArticlesQuery),
  errorComponent: () => <p role="alert">Не удалось загрузить статьи.</p>,
  notFoundComponent: () => <p>Раздел не найден.</p>,
  component: ArticlesAdmin,
});
function ArticlesAdmin() {
  const { data } = useSuspenseQuery(adminArticlesQuery); const nav = useNavigate(); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    const { data: row, error } = await supabase.from('articles').insert({ title: 'Новая статья', slug: `statya-${crypto.randomUUID()}`, status: 'draft' }).select('id').single();
    setBusy(false);
    if (error || !row) { toast.error('Не удалось создать черновик'); return; }
    await qc.invalidateQueries({ queryKey: ['admin-articles'] });
    nav({ to: '/admin/stati/$id', params: { id: row.id } });
  }
  return <div><div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl uppercase">Статьи</h1><Button onClick={create} disabled={busy}><Plus className="h-4 w-4" />Новая статья</Button></div>
    <div className="mt-6 divide-y divide-border">{data.map(a => <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-5"><div className="min-w-0"><h2 className="text-lg">{a.title}</h2><p className="mt-1 text-sm text-muted-foreground">{rubricName(a.rubric)} · {a.status === 'draft' ? 'Черновик' : 'Опубликована'} · {formatDate(a.published_at)}</p></div><Button asChild variant="outline" size="sm"><Link to="/admin/stati/$id" params={{ id: a.id }}><Pencil className="h-4 w-4" />Редактировать</Link></Button></div>)}</div>
  </div>;
}
