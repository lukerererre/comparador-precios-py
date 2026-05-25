# PreciosParaguay

Comparador de precios de tecnología para Paraguay construido con Next.js, TypeScript, Tailwind CSS y Supabase. La primera versión usa carga manual desde `/admin`; no incluye scraping automático, usuarios, historial ni alertas.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- Supabase
- Vercel

## Ejecutar localmente

```bash
npm install
npm run dev
```

La app funciona con datos demo tecnológicos si no hay variables de Supabase.

## Variables de entorno

Copiar `.env.example` a `.env.local` y completar:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
ADMIN_USERNAME=
ADMIN_PASSWORD=
```

`ADMIN_USERNAME` y `ADMIN_PASSWORD` activan autenticación HTTP Basic para `/admin`. `SUPABASE_SERVICE_ROLE_KEY` habilita escrituras desde el panel admin.

## Supabase

1. Crear un proyecto en Supabase.
2. Ejecutar `supabase/schema.sql` en el SQL editor.
3. Ejecutar `supabase/seed.sql` para datos iniciales.
4. Cargar las variables de entorno en `.env.local` y también en Vercel.

Tablas incluidas:

- `stores`
- `products`
- `categories`
- `brands`
- `offers`
- `clicks`

La estructura ya deja campos para futuro scraping (`source_type`, `external_id`, `scraping_enabled`, `scraping_config`), historial de precios y alertas sin cambiar la navegación principal.
