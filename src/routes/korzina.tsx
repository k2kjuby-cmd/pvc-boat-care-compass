import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Trash2, Plus, Minus } from 'lucide-react';
import { useCart } from '@/components/catalog/CartProvider';
import { PageShell } from '@/components/site/PageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { quoteCart } from '@/lib/orders.functions';
import { minBatchViolations } from '@/lib/order-rules';
import { formatPrice, productQuery } from '@/lib/catalog';
import { seo } from '@/lib/site';
import { useDealerAccess } from '@/components/catalog/DealerPrice';

export const Route = createFileRoute('/korzina')({
  head: () => seo('Корзина', 'Выбранные товары НеСдует и оформление заказа.', '/korzina'),
  component: CartPage,
});

function CartPage() {
  const cart = useCart();
  const fetchQuote = useServerFn(quoteCart);
  const q = useQuery({ queryKey: ['cart-quote', cart.items], queryFn: () => fetchQuote({ data: cart.items }), enabled: cart.items.length > 0, retry: false });
  const anti = q.data?.items.some(i => i.slug === 'antiprokol');
  const recommendations = useQuery({ ...productQuery('antiprokol'), enabled: !!anti });
  const dealerAccess = useDealerAccess();
  const isDealer = dealerAccess.data === true;
  const recs = dealerAccess.isLoading ? [] : (recommendations.data?.recommended ?? []).filter(p => p.status === 'published' && (!isDealer || p.available_for_wholesale));
  const minIssues = q.data ? minBatchViolations(q.data.items) : [];

  return (
    <PageShell title="Корзина" crumbs={[{ label: 'Корзина' }]}>
      {cart.items.length === 0 ? (
        <div className="py-12">
          <p className="text-muted-foreground">Корзина пуста.</p>
          <Button asChild className="mt-6"><Link to="/katalog">В каталог</Link></Button>
        </div>
      ) : (
        <>
          <div className="grid gap-10 lg:grid-cols-[1fr_320px]">
            <div className="divide-y divide-border">
              {(q.data?.items ?? cart.items.map(i => ({ ...i, name: 'Фасовка', slug: '', volume_ml: null, price: null, minimum_quantity: null }))).map(i => (
                <div key={i.variant_id} className="flex flex-wrap items-center justify-between gap-4 py-5">
                  <div className="min-w-0 flex-1">
                    {i.slug ? <Link to="/katalog/$slug" params={{ slug: i.slug }} className="font-display">{i.name}</Link> : <span>{i.name}</span>}
                    {i.volume_ml && <p className="text-sm text-muted-foreground">{i.volume_ml} мл</p>}
                    {i.price != null && <p className="mt-2">{formatPrice(i.price)} / шт.</p>}
                    {i.minimum_quantity != null && <p className="text-xs text-muted-foreground">Минимальная партия: {i.minimum_quantity} шт.</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="icon" variant="outline" aria-label={`Уменьшить ${i.name}`} onClick={() => cart.update(i.variant_id, i.quantity - 1)}><Minus /></Button>
                    <Input aria-label={`Количество ${i.name}`} className="w-20 text-center" type="number" min="1" value={i.quantity} onChange={e => cart.update(i.variant_id, Math.max(1, Number(e.target.value) || 1))} />
                    <Button size="icon" variant="outline" aria-label={`Увеличить ${i.name}`} onClick={() => cart.update(i.variant_id, i.quantity + 1)}><Plus /></Button>
                    <Button size="icon" variant="ghost" aria-label={`Удалить ${i.name}`} onClick={() => cart.update(i.variant_id, 0)}><Trash2 /></Button>
                  </div>
                </div>
              ))}
            </div>
            <aside className="border-t border-border pt-5">
              <h2 className="text-xl">Итого</h2>
              {q.data && (
                <>
                  <p className="mt-4 font-display text-3xl">{formatPrice(q.data.total)}</p>
                  {q.data.shortfall > 0 && (
                    <>
                      <p className="mt-3 text-sm text-primary">До минимального заказа не хватает {formatPrice(q.data.shortfall)}</p>
                      <Button asChild variant="outline" className="mt-3 w-full"><Link to="/katalog">Продолжить покупки</Link></Button>
                    </>
                  )}
                  {minIssues.length > 0 && (
                    <div className="mt-3 space-y-1">
                      {minIssues.map(i => <p key={i.variant_id} className="text-sm text-primary">Минимальная партия {i.name}{i.volume_ml ? `, ${i.volume_ml} мл` : ''}: {i.minimum_quantity} шт.</p>)}
                    </div>
                  )}
                  {q.data.weight_g != null && <p className="mt-3 text-sm text-muted-foreground">Вес: {q.data.weight_g} г</p>}
                  <Button asChild className="mt-6 w-full" disabled={q.data.shortfall > 0 || minIssues.length > 0 || q.isFetching}>
                    <Link to="/oformlenie" onClick={e => { if (q.data?.shortfall || minIssues.length > 0) e.preventDefault(); }}>Оформить заказ</Link>
                  </Button>
                </>
              )}
              {q.isError && <p className="mt-4 text-destructive">{q.error.message}</p>}
            </aside>
          </div>
          {anti && recs.length > 0 && (
            <section className="mt-12">
              <h2 className="text-2xl uppercase">Добавьте к заказу</h2>
              <div className="mt-5 divide-y divide-border">
                {recs.map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-4 py-4">
                    <span className="font-display">{p.name}</span>
                    <Button asChild variant="outline"><Link to="/katalog/$slug" params={{ slug: p.slug }}>Выбрать фасовку</Link></Button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </PageShell>
  );
}
