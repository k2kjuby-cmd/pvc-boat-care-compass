import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

export const getAdminArticles = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from('articles').select('*').order('updated_at', { ascending: false });
  if (error) throw new Error('Не удалось загрузить статьи');
  return data ?? [];
});
export const getAdminArticle = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase.from('articles').select('*').eq('id', data.id).maybeSingle();
    if (error) throw new Error('Не удалось загрузить статью');
    return row;
  });
export const adminArticlesQuery = queryOptions({ queryKey: ['admin-articles'], queryFn: () => getAdminArticles() });
export const adminArticleQuery = (id: string) => queryOptions({ queryKey: ['admin-article', id], queryFn: () => getAdminArticle({ data: { id } }) });
