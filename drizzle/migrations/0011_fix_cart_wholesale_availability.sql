CREATE OR REPLACE FUNCTION public.cart_quote(_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE item jsonb; v record; q jsonb; dealer boolean; result jsonb := '[]'::jsonb; total numeric := 0; weight numeric := 0; missing_weight boolean := false; amount numeric; enabled boolean;
BEGIN
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) < 1 OR jsonb_array_length(_items) > 100 THEN RAISE EXCEPTION 'Корзина пуста или слишком велика'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_items) e GROUP BY e->>'variant_id' HAVING count(*) > 1) THEN RAISE EXCEPTION 'Повтор фактовки'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.dealer_accounts d JOIN public.wholesale_leads l ON l.id=d.lead_id WHERE d.user_id=auth.uid() AND d.approved AND l.status='approved') INTO dealer;
  FOR item IN SELECT * FROM jsonb_array_elements(_items) LOOP
    IF (item->>'quantity')::integer NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Некорректное количество'; END IF;
    SELECT pv.*,p.name,p.slug,p.status,p.available_for_wholesale INTO v FROM public.product_variants pv JOIN public.products p ON p.id=pv.product_id WHERE pv.id=(item->>'variant_id')::uuid;
    IF NOT FOUND OR v.status<>'published' OR NOT v.sold_on_site OR v.price IS NULL THEN RAISE EXCEPTION 'Фасовка недоступна для заказа'; END IF;
    IF v.stock IS NOT NULL AND v.stock < (item->>'quantity')::integer THEN RAISE EXCEPTION 'Недостаточный остаток'; END IF;
    IF dealer AND v.available_for_wholesale THEN q:=public.dealer_quote(v.id,(item->>'quantity')::integer); ELSE q:=jsonb_build_object('price',v.price); END IF;
    IF q IS NULL THEN RAISE EXCEPTION 'Цена не задана'; END IF;
    total:=total+(q->>'price')::numeric*(item->>'quantity')::integer;
    IF v.gross_weight_g IS NULL THEN missing_weight:=true; ELSE weight:=weight+v.gross_weight_g*(item->>'quantity')::integer; END IF;
    result:=result||jsonb_build_array(jsonb_build_object('variant_id',v.id,'product_id',v.product_id,'name',v.name,'slug',v.slug,'volume_ml',v.volume_ml,'weight_g',v.weight_g,'sku',v.sku,'quantity',(item->>'quantity')::integer,'price',(q->>'price')::numeric,'retail_price',v.price,'gross_weight_g',v.gross_weight_g));
  END LOOP;
  SELECT retail_minimum_amount,retail_minimum_enabled INTO amount,enabled FROM public.site_settings WHERE id=1;
  RETURN jsonb_build_object('items',result,'total',total,'is_dealer',dealer,'weight_g',CASE WHEN missing_weight THEN NULL ELSE weight END,'shortfall',CASE WHEN NOT dealer AND enabled THEN greatest(amount-total,0) ELSE 0 END);
END
$function$;