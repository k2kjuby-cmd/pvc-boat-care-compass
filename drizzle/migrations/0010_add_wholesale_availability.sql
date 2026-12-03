ALTER TABLE public.products
  ADD COLUMN available_for_wholesale boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.dealer_quote(_variant_id uuid, _quantity integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  account public.dealer_accounts;
  w public.variant_wholesale;
  retail numeric;
  tax numeric;
  lvl public.wholesale_levels;
  chosen_name text;
  discount numeric := 0;
  capped numeric;
  result_price numeric;
  floor_price numeric;
  next_qty integer;
  next_disc numeric;
  need integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Требуется вход';
  END IF;
  SELECT * INTO account FROM public.dealer_accounts
  WHERE user_id = auth.uid() AND approved
    AND EXISTS (SELECT 1 FROM public.wholesale_leads WHERE id = lead_id AND status = 'approved');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Оптовые цены доступны одобренным дилерам';
  END IF;
  IF _quantity < 1 OR _quantity > 1000000 THEN
    RAISE EXCEPTION 'Некорректное количество';
  END IF;
  SELECT v.price INTO retail
  FROM public.product_variants v
  JOIN public.products p ON p.id = v.product_id
  WHERE v.id = _variant_id AND p.status = 'published' AND p.available_for_wholesale;
  IF retail IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO w FROM public.variant_wholesale WHERE variant_id = _variant_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT payment_tax_percent INTO tax FROM public.site_settings WHERE id = 1;
  FOR lvl IN SELECT * FROM public.wholesale_levels ORDER BY sort LOOP
    IF ((NOT lvl.manual_only AND (lvl.quantity_multiplier IS NULL OR _quantity >= w.minimum_quantity * lvl.quantity_multiplier)) OR lvl.id = account.manual_level_id)
      AND lvl.discount_percent >= discount THEN
      discount := lvl.discount_percent;
      chosen_name := lvl.name;
    END IF;
  END LOOP;
  IF account.individual_discount_percent IS NOT NULL AND account.individual_discount_percent > discount THEN
    discount := account.individual_discount_percent;
    chosen_name := 'Индивидуальная скидка';
  END IF;
  capped := least(discount, coalesce(w.max_discount_percent, 100));
  FOR lvl IN SELECT * FROM public.wholesale_levels
    WHERE NOT manual_only AND quantity_multiplier IS NOT NULL
      AND discount_percent > capped
      AND least(discount_percent, coalesce(w.max_discount_percent, 100)) > capped
    ORDER BY discount_percent LOOP
    need := ceil(w.minimum_quantity * lvl.quantity_multiplier)::integer;
    IF need > _quantity THEN
      next_qty := need;
      next_disc := least(lvl.discount_percent, coalesce(w.max_discount_percent, 100));
      EXIT;
    END IF;
  END LOOP;
  result_price := round(retail * (1 - capped / 100));
  IF w.cost_price IS NOT NULL THEN
    IF 1 - w.minimum_margin_percent / 100 - coalesce(tax, 6) / 100 <= 0 THEN
      RAISE EXCEPTION 'Некорректные настройки маржи';
    END IF;
    floor_price := ceil(w.cost_price / (1 - w.minimum_margin_percent / 100 - coalesce(tax, 6) / 100));
    result_price := greatest(result_price, floor_price);
  END IF;
  RETURN jsonb_build_object(
    'variant_id', _variant_id,
    'retail_price', retail,
    'price', result_price,
    'quantity', _quantity,
    'minimum_quantity', w.minimum_quantity,
    'level', chosen_name,
    'next_quantity', next_qty,
    'next_discount', next_disc
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.cart_quote(_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  item jsonb;
  v record;
  q jsonb;
  dealer boolean;
  result jsonb := '[]'::jsonb;
  total numeric := 0;
  weight numeric := 0;
  missing_weight boolean := false;
  amount numeric;
  enabled boolean;
BEGIN
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) < 1 OR jsonb_array_length(_items) > 100 THEN
    RAISE EXCEPTION 'Корзина пуста или слишком велика';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_items) e
    GROUP BY e->>'variant_id' HAVING count(*) > pairing
  ) THEN
    RAISE EXCEPTION 'Повтор фасовки';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.dealer_accounts d
    JOIN public.wholesale_leads l ON l.id = d.lead_id
    WHERE d.user_id = auth.uid() AND d.approved AND l.status = 'approved'
  ) INTO dealer;
  FOR item IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF (item->>'quantity')::integer NOT BETWEEN 1 AND 1000000 THEN
      RAISE EXCEPTION 'Некорректное количество';
    END IF;
    SELECT pv.*, p.name, p.slug, p.status, p.available_for_wholesale INTO v
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = (item->>'variant_id')::uuid;
    IF NOT FOUND OR v.status <> 'published' OR NOT v.sold_on_site OR v.price IS NULL THEN
      RAISE EXCEPTION 'Фасовка недоступна для заказа';
    END IF;
    IF v.stock IS NOT NULL AND v.stock < (item->>'quantity')::integer THEN
      RAISE EXCEPTION 'Недостаточный остаток';
    END IF;
    IF dealer AND v.available_for_wholesale THEN
      q := public.dealer_quote(v.id, (item->>'quantity')::integer);
    ELSE
      q := jsonb_build_object('price', v.price);
    END IF;
    IF q IS NULL THEN
      RAISE EXCEPTION 'Цена не задана';
    END IF;
    total := total + (q->>'price')::numeric * (item->>'quantity')::integer;
    IF v.gross_weight_g IS NULL THEN
      missing_weight := true;
    ELSE
      weight := weight + v.gross_weight_g * (item->>'quantity')::integer;
    END IF;
    result := result || jsonb_build_array(jsonb_build_object(
      'variant_id', v.id,
      'product_id', v.product_id,
      'name', v.name,
      'slug', v.slug,
      'volume_ml', v.volume_ml,
      'weight_g', v.weight_g,
      'sku', v.sku,
      'quantity', (item->>'quantity')::integer,
      'price', (q->>'price')::numeric,
      'retail_price', v.price,
      'gross_weight_g', v.gross_weight_g
    ));
  END LOOP;
  SELECT retail_minimum_amount, retail_minimum_enabled INTO amount, enabled
  FROM public.site_settings WHERE id = 1;
  RETURN jsonb_build_object(
    'items', result,
    'total', total,
    'is_dealer', dealer,
    'weight_g', CASE WHEN missing_weight THEN NULL ELSE weight END,
    'shortfall', CASE WHEN NOT dealer AND enabled THEN greatest(amount - total, 0) ELSE 0 END
  );
END
$function$;