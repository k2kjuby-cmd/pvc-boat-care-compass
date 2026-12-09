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
    result:=result||jsonb_build_array(jsonb_build_object('variant_id',v.id,'product_id',v.product_id,'name',v.name,'slug',v.slug,'volume_ml',v.volume_ml,'weight_g',v.weight_g,'sku',v.sku,'quantity',(item->>'quantity')::integer,'price',(q->>'price')::numeric,'retail_price',v.price,'gross_weight_g',v.gross_weight_g,'minimum_quantity',(q->>'minimum_quantity')::numeric));
  END LOOP;
  SELECT retail_minimum_amount,retail_minimum_enabled INTO amount,enabled FROM public.site_settings WHERE id=1;
  RETURN jsonb_build_object('items',result,'total',total,'is_dealer',dealer,'weight_g',CASE WHEN missing_weight THEN NULL ELSE weight END,'shortfall',CASE WHEN NOT dealer AND enabled THEN greatest(amount-total,0) ELSE 0 END);
END
$function$;

CREATE OR REPLACE FUNCTION public.place_order(_items jsonb, _customer jsonb, _buyer_type text, _delivery text, _payment text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE quote jsonb; config public.checkout_settings; oid uuid; ono bigint; item jsonb; iid uuid; cost numeric; tax numeric; chosen_status text; BEGIN IF _buyer_type NOT IN ('person','organization') OR length(_customer->>'name') NOT BETWEEN 2 AND 200 OR coalesce(_customer->>'phone','') !~ '^[+0-9][0-9 ()-]{4,39}$' OR coalesce(_customer->>'email','') !~ '^[^ @]+@[^ @]+\.[^ @]+$' OR length(_customer->>'email')>254 OR coalesce(length(_customer->>'city'),0) NOT BETWEEN 1 AND 120 OR coalesce(length(_customer->>'address'),0) NOT BETWEEN 2 AND 500 OR coalesce(length(_customer->>'comment'),0)>3000 OR _customer->>'consent' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Проверьте контактные данные и согласие'; END IF; IF _buyer_type='organization' AND (coalesce(length(_customer->>'company'),0) NOT BETWEEN 2 AND 200 OR coalesce(_customer->>'inn','') !~ '^([0-9]{10}|[0-9]{12})$' OR (coalesce(_customer->>'kpp','')<>'' AND _customer->>'kpp' !~ '^[0-9]{9}$')) THEN RAISE EXCEPTION 'Проверьте реквизиты организации'; END IF; IF coalesce(_customer->>'messenger_type','') NOT IN ('','max','telegram','whatsapp') OR coalesce(length(_customer->>'messenger_contact'),0)>120 THEN RAISE EXCEPTION 'Проверьте мессенджер'; END IF; SELECT * INTO config FROM public.checkout_settings WHERE id=1; quote:=public.cart_quote(_items); IF (quote->>'shortfall')::numeric>0 THEN RAISE EXCEPTION 'Не достигнута минимальная сумма заказа'; END IF; IF EXISTS (SELECT 1 FROM jsonb_array_elements(quote->'items') i WHERE i->>'minimum_quantity' IS NOT NULL AND (i->>'quantity')::integer < (i->>'minimum_quantity')::integer) THEN RAISE EXCEPTION 'Минимальная партия не достигнута'; END IF; IF NOT (CASE WHEN (quote->>'is_dealer')::boolean THEN config.wholesale_delivery ELSE config.retail_delivery END ? _delivery) THEN RAISE EXCEPTION 'Способ доставки недоступен'; END IF; IF (_buyer_type='person' AND (_payment<>'yookassa' OR NOT config.yookassa_enabled OR NOT config.test_mode)) OR (_buyer_type='organization' AND (_payment<>'invoice' OR NOT config.invoice_enabled)) THEN RAISE EXCEPTION 'Способ оплаты недоступен'; END IF; chosen_status:='awaiting_delivery'; INSERT INTO public.orders(user_id,customer,buyer_type,is_dealer,delivery_method,payment_method,total,weight_g,test_mode,consent,status) VALUES(auth.uid(),_customer,_buyer_type,(quote->>'is_dealer')::boolean,_delivery,_payment,(quote->>'total')::numeric,(quote->>'weight_g')::numeric,config.test_mode,true,chosen_status) RETURNING id,number INTO oid,ono; SELECT payment_tax_percent INTO tax FROM public.site_settings WHERE id=1; FOR item IN SELECT * FROM jsonb_array_elements(quote->'items') LOOP INSERT INTO public.order_items(order_id,variant_id,name,volume_ml,weight_g,sku,quantity,unit_price,gross_weight_g) VALUES(oid,(item->>'variant_id')::uuid,item->>'name',(item->>'volume_ml')::numeric,(item->>'weight_g')::numeric,item->>'sku',(item->>'quantity')::integer,(item->>'price')::numeric,(item->>'gross_weight_g')::numeric) RETURNING id INTO iid; SELECT cost_price INTO cost FROM public.variant_wholesale WHERE variant_id=(item->>'variant_id')::uuid; INSERT INTO public.order_item_private(item_id,cost_price,tax_percent,actual_margin_percent) VALUES(iid,cost,tax,CASE WHEN cost IS NULL OR (item->>'price')::numeric<=0 THEN NULL ELSE ((item->>'price')::numeric*(1-tax/100)-cost)/(item->>'price')::numeric*100 END); END LOOP; RETURN jsonb_build_object('id',oid,'number',ono,'status',chosen_status,'total',quote->'total','test_mode',config.test_mode); END
$function$;