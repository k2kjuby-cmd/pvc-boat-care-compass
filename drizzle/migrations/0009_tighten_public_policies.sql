DROP POLICY "public can subscribe" ON public.subscribers;
CREATE POLICY "public can subscribe" ON public.subscribers FOR INSERT TO anon, authenticated
WITH CHECK (consent = true AND length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(topic) BETWEEN 1 AND 100);
DROP POLICY "settings are public" ON public.site_settings;
CREATE POLICY "settings are public" ON public.site_settings FOR SELECT TO anon, authenticated USING (id = 1);
DROP POLICY "public read" ON public.product_recommendations;
CREATE POLICY "public read" ON public.product_recommendations FOR SELECT TO anon, authenticated
USING (EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_id) AND EXISTS (SELECT 1 FROM public.products r WHERE r.id = recommended_id));