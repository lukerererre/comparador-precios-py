delete from products
where slug in (
  'yerba-mate-selecta-1kg',
  'aire-acondicionado-tokyo-12000-btu',
  'notebook-lenovo-ideapad-15',
  'auriculares-inalambricos-samsung'
);

delete from stores
where slug in ('mercado-demo');

delete from categories
where slug in ('supermercado', 'electrodomesticos', 'informatica')
and not exists (
  select 1 from products where products.category_id = categories.id
);

delete from brands
where slug in ('selecta', 'tokyo')
and not exists (
  select 1 from products where products.brand_id = brands.id
);

insert into categories (slug, name, description, icon_name, sort_order)
values
  ('celulares', 'Celulares', 'Smartphones Android y iPhone.', 'smartphone', 1),
  ('notebooks', 'Notebooks', 'Equipos para estudio, trabajo y gaming.', 'laptop', 2),
  ('auriculares', 'Auriculares', 'Bluetooth, earbuds y audio personal.', 'headphones', 3),
  ('smartwatches', 'Smartwatches', 'Relojes inteligentes y bandas.', 'watch', 4),
  ('consolas', 'Consolas', 'PlayStation, Xbox y Nintendo.', 'gamepad', 5),
  ('tablets', 'Tablets', 'iPad y tablets Android.', 'tablet', 6),
  ('accesorios', 'Accesorios', 'Mouses, teclados, cargadores y cables.', 'cable', 7)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  icon_name = excluded.icon_name,
  sort_order = excluded.sort_order;

insert into brands (slug, name)
values
  ('samsung', 'Samsung'),
  ('apple', 'Apple'),
  ('lenovo', 'Lenovo'),
  ('asus', 'ASUS'),
  ('sony', 'Sony'),
  ('jbl', 'JBL'),
  ('xiaomi', 'Xiaomi'),
  ('logitech', 'Logitech')
on conflict (slug) do update set name = excluded.name;

insert into stores (slug, name, website_url, trust_level)
values
  ('nissei', 'Nissei', 'https://www.nissei.com', 'alta'::trust_level),
  ('cellshop', 'Cellshop', 'https://www.cellshop.com.py', 'alta'::trust_level),
  ('tupi', 'Tupi', 'https://www.tupi.com.py', 'media'::trust_level),
  ('tecnolandia', 'Tecnolandia', 'https://example.com/tecnolandia', 'sin_verificar'::trust_level)
on conflict (slug) do update set
  name = excluded.name,
  website_url = excluded.website_url,
  trust_level = excluded.trust_level,
  is_active = true;

with refs as (
  select
    (select id from categories where slug = 'celulares') as celulares_id,
    (select id from categories where slug = 'notebooks') as notebooks_id,
    (select id from categories where slug = 'auriculares') as auriculares_id,
    (select id from categories where slug = 'smartwatches') as smartwatches_id,
    (select id from categories where slug = 'consolas') as consolas_id,
    (select id from categories where slug = 'tablets') as tablets_id,
    (select id from categories where slug = 'accesorios') as accesorios_id,
    (select id from brands where slug = 'samsung') as samsung_id,
    (select id from brands where slug = 'apple') as apple_id,
    (select id from brands where slug = 'lenovo') as lenovo_id,
    (select id from brands where slug = 'asus') as asus_id,
    (select id from brands where slug = 'sony') as sony_id,
    (select id from brands where slug = 'jbl') as jbl_id,
    (select id from brands where slug = 'xiaomi') as xiaomi_id,
    (select id from brands where slug = 'logitech') as logitech_id
)
insert into products (slug, name, description, image_url, category_id, brand_id, is_popular)
select product_values.*
from refs
cross join lateral
  (values
    (
      'samsung-galaxy-a56-5g-256gb',
      'Samsung Galaxy A56 5G 256 GB',
      'Smartphone Android con pantalla AMOLED, 5G y 256 GB.',
      'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80',
      refs.celulares_id,
      refs.samsung_id,
      true
    ),
    (
      'iphone-16-128gb',
      'iPhone 16 128 GB',
      'iPhone con chip de alto rendimiento y 128 GB de almacenamiento.',
      'https://images.unsplash.com/photo-1591337676887-a217a6970a8a?auto=format&fit=crop&w=900&q=80',
      refs.celulares_id,
      refs.apple_id,
      true
    ),
    (
      'notebook-lenovo-ideapad-slim-3-15',
      'Notebook Lenovo IdeaPad Slim 3 15',
      'Notebook liviana para trabajo, estudio y uso diario.',
      'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80',
      refs.notebooks_id,
      refs.lenovo_id,
      true
    ),
    (
      'notebook-asus-tuf-gaming-a15',
      'Notebook ASUS TUF Gaming A15',
      'Notebook gaming con pantalla de alta tasa de refresco.',
      'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80',
      refs.notebooks_id,
      refs.asus_id,
      false
    ),
    (
      'auriculares-jbl-tune-520bt',
      'Auriculares JBL Tune 520BT',
      'Auriculares Bluetooth on-ear con bateria de larga duracion.',
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80',
      refs.auriculares_id,
      refs.jbl_id,
      true
    ),
    (
      'samsung-galaxy-buds-fe',
      'Samsung Galaxy Buds FE',
      'Earbuds inalambricos con estuche de carga y cancelacion de ruido.',
      'https://images.unsplash.com/photo-1606220588913-b3aacb4d2f46?auto=format&fit=crop&w=900&q=80',
      refs.auriculares_id,
      refs.samsung_id,
      false
    ),
    (
      'apple-watch-se-2da-generacion-44mm',
      'Apple Watch SE 2da generacion 44 mm',
      'Smartwatch Apple con monitoreo de actividad y notificaciones.',
      'https://images.unsplash.com/photo-1434493789847-2f02dc6ca35d?auto=format&fit=crop&w=900&q=80',
      refs.smartwatches_id,
      refs.apple_id,
      true
    ),
    (
      'playstation-5-slim',
      'PlayStation 5 Slim',
      'Consola Sony PS5 Slim con control DualSense.',
      'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?auto=format&fit=crop&w=900&q=80',
      refs.consolas_id,
      refs.sony_id,
      true
    ),
    (
      'ipad-10ma-generacion-64gb',
      'iPad 10ma generacion 64 GB',
      'Tablet Apple con pantalla Liquid Retina y USB-C.',
      'https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80',
      refs.tablets_id,
      refs.apple_id,
      false
    ),
    (
      'xiaomi-redmi-pad-se-128gb',
      'Xiaomi Redmi Pad SE 128 GB',
      'Tablet Android con pantalla amplia y 128 GB de almacenamiento.',
      'https://images.unsplash.com/photo-1561154464-82e9adf32764?auto=format&fit=crop&w=900&q=80',
      refs.tablets_id,
      refs.xiaomi_id,
      false
    ),
    (
      'mouse-logitech-mx-master-3s',
      'Mouse Logitech MX Master 3S',
      'Mouse inalambrico ergonomico para productividad.',
      'https://images.unsplash.com/photo-1527814050087-3793815479db?auto=format&fit=crop&w=900&q=80',
      refs.accesorios_id,
      refs.logitech_id,
      false
    )
  ) as product_values(slug, name, description, image_url, category_id, brand_id, is_popular)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  image_url = excluded.image_url,
  category_id = excluded.category_id,
  brand_id = excluded.brand_id,
  is_popular = excluded.is_popular;

with refs as (
  select
    (select id from products where slug = 'samsung-galaxy-a56-5g-256gb') as galaxy_id,
    (select id from products where slug = 'iphone-16-128gb') as iphone_id,
    (select id from products where slug = 'notebook-lenovo-ideapad-slim-3-15') as lenovo_id,
    (select id from products where slug = 'notebook-asus-tuf-gaming-a15') as asus_id,
    (select id from products where slug = 'auriculares-jbl-tune-520bt') as jbl_id,
    (select id from products where slug = 'samsung-galaxy-buds-fe') as buds_id,
    (select id from products where slug = 'apple-watch-se-2da-generacion-44mm') as watch_id,
    (select id from products where slug = 'playstation-5-slim') as ps5_id,
    (select id from products where slug = 'ipad-10ma-generacion-64gb') as ipad_id,
    (select id from products where slug = 'xiaomi-redmi-pad-se-128gb') as redmi_id,
    (select id from products where slug = 'mouse-logitech-mx-master-3s') as mouse_id,
    (select id from stores where slug = 'nissei') as nissei_id,
    (select id from stores where slug = 'tupi') as tupi_id,
    (select id from stores where slug = 'cellshop') as cellshop_id,
    (select id from stores where slug = 'tecnolandia') as tecnolandia_id
)
insert into offers (product_id, store_id, price, currency, offer_url, availability, source_type, last_checked_at)
select
  offer_values.product_id,
  offer_values.store_id,
  offer_values.price,
  offer_values.currency,
  offer_values.offer_url,
  offer_values.availability::offer_availability,
  offer_values.source_type::offer_source_type,
  offer_values.last_checked_at
from refs
cross join lateral
  (values
    (refs.galaxy_id, refs.nissei_id, 2890000, 'PYG', 'https://www.nissei.com', 'in_stock', 'manual', now()),
    (refs.galaxy_id, refs.tupi_id, 2995000, 'PYG', 'https://www.tupi.com.py', 'in_stock', 'manual', now()),
    (refs.iphone_id, refs.cellshop_id, 6490000, 'PYG', 'https://www.cellshop.com.py', 'in_stock', 'manual', now()),
    (refs.iphone_id, refs.nissei_id, 6720000, 'PYG', 'https://www.nissei.com', 'unknown', 'manual', now()),
    (refs.lenovo_id, refs.tupi_id, 3680000, 'PYG', 'https://www.tupi.com.py', 'in_stock', 'manual', now()),
    (refs.lenovo_id, refs.nissei_id, 3890000, 'PYG', 'https://www.nissei.com', 'in_stock', 'manual', now()),
    (refs.asus_id, refs.cellshop_id, 7890000, 'PYG', 'https://www.cellshop.com.py', 'in_stock', 'manual', now()),
    (refs.jbl_id, refs.cellshop_id, 345000, 'PYG', 'https://www.cellshop.com.py', 'in_stock', 'manual', now()),
    (refs.jbl_id, refs.tecnolandia_id, 329000, 'PYG', 'https://example.com/tecnolandia/jbl-tune-520bt', 'unknown', 'manual', now()),
    (refs.buds_id, refs.nissei_id, 590000, 'PYG', 'https://www.nissei.com', 'in_stock', 'manual', now()),
    (refs.watch_id, refs.cellshop_id, 2290000, 'PYG', 'https://www.cellshop.com.py', 'in_stock', 'manual', now()),
    (refs.ps5_id, refs.nissei_id, 4890000, 'PYG', 'https://www.nissei.com', 'in_stock', 'manual', now()),
    (refs.ipad_id, refs.cellshop_id, 3190000, 'PYG', 'https://www.cellshop.com.py', 'in_stock', 'manual', now()),
    (refs.redmi_id, refs.tupi_id, 1590000, 'PYG', 'https://www.tupi.com.py', 'in_stock', 'manual', now()),
    (refs.mouse_id, refs.tecnolandia_id, 690000, 'PYG', 'https://example.com/tecnolandia/mx-master-3s', 'unknown', 'manual', now())
  ) as offer_values(product_id, store_id, price, currency, offer_url, availability, source_type, last_checked_at)
on conflict (product_id, store_id, offer_url) do update set
  price = excluded.price,
  currency = excluded.currency,
  availability = excluded.availability,
  source_type = excluded.source_type,
  last_checked_at = excluded.last_checked_at,
  is_active = true;
