import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config as loadDotenv } from "dotenv";
import path from "node:path";

import { buildProductMatchIdentity, initialCategories } from "./normalize";
import type {
  CategorySlug,
  NormalizedItem,
  StoreConfig,
  StoreSlug,
} from "./types";

type ImportResult = {
  storesRead: number;
  categoriesRead: number;
  brandsRead: number;
  productsRead: number;
  offersRead: number;
  storesUpserted: number;
  categoriesUpserted: number;
  brandsUpserted: number;
  productsUpserted: number;
  offersUpserted: number;
  skippedProducts: number;
  skippedOffers: number;
  supabaseErrors: number;
  environment: SupabaseEnvironmentSummary;
  postImport: Array<{
    store: StoreSlug;
    totalOffers: number;
    scrapedOffers: number;
  }>;
};

type SupabaseEnvironmentSummary = {
  projectHost: string;
  serviceKeyType: string;
};

type IdRow = {
  id: string;
  slug: string;
};

type OfferRow = {
  id: string;
  source_type: string;
};

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  brand_id: string;
  category_id: string;
};

type BrandRow = {
  id: string;
  name: string;
};

type CategoryRow = {
  id: string;
  slug: CategorySlug;
};

export function loadEnvironment() {
  loadDotenv({
    path: path.join(process.cwd(), ".env"),
    override: false,
    quiet: true,
  });
  loadDotenv({
    path: path.join(process.cwd(), ".env.local"),
    override: true,
    quiet: true,
  });
}

export function getAdminClient() {
  const environment = getSupabaseEnvironment();

  return createClient(environment.supabaseUrl, environment.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function getSupabaseEnvironmentSummary(): SupabaseEnvironmentSummary {
  const environment = getSupabaseEnvironment();
  return {
    projectHost: environment.projectHost,
    serviceKeyType: environment.serviceKeyType,
  };
}

export async function importItems({
  supabase,
  stores,
  items,
}: {
  supabase: SupabaseClient;
  stores: StoreConfig[];
  items: NormalizedItem[];
}): Promise<ImportResult> {
  const supabaseErrors = 0;
  const storeRows = uniqueBy(stores, (store) => store.slug);
  const brandRows = uniqueBy(
    items.map((item) => ({
      slug: item.product.brandSlug,
      name: item.product.brandName,
    })),
    (brand) => brand.slug,
  );

  const storesUpserted = await upsertStores(supabase, storeRows);
  const categoriesUpserted = await upsertCategories(supabase);
  const brandsUpserted = await upsertBrands(supabase, brandRows);
  const existingProductSlugByExactKey =
    await fetchExistingProductSlugByExactKey(supabase);
  const resolveProductSlug = (item: NormalizedItem) =>
    existingProductSlugByExactKey.get(item.match.exactKey) ?? item.product.slug;
  const productRows = uniqueBy(
    items.map((item) => ({
      slug: resolveProductSlug(item),
      name: item.product.name,
      description: item.product.description,
      image_url: item.product.imageUrl,
      categorySlug: item.product.categorySlug,
      brandSlug: item.product.brandSlug,
      is_popular: false,
    })),
    (product) => product.slug,
  );

  const categoryIds = await fetchIdsBySlug(
    supabase,
    "categories",
    initialCategories.map((category) => category.slug),
  );
  const brandIds = await fetchIdsBySlug(
    supabase,
    "brands",
    brandRows.map((brand) => brand.slug),
  );
  const storeIds = await fetchIdsBySlug(
    supabase,
    "stores",
    storeRows.map((store) => store.slug),
  );

  const validProducts = productRows
    .map((product) => ({
      slug: product.slug,
      name: product.name,
      description: product.description,
      image_url: product.image_url,
      category_id: categoryIds.get(product.categorySlug),
      brand_id: brandIds.get(product.brandSlug),
      is_popular: product.is_popular,
    }))
    .filter((product) => product.category_id && product.brand_id);

  const productsUpserted = await upsertRows({
    supabase,
    table: "products",
    rows: validProducts,
    onConflict: "slug",
    select: "id, slug",
    step: "upsert products",
  });

  const productIds = await fetchIdsBySlug(
    supabase,
    "products",
    validProducts.map((product) => product.slug),
  );

  const offerRows = uniqueBy(
    items
      .filter((item) => item.offer.price !== null && item.offer.offerUrl)
      .map((item) => ({
        product_id: productIds.get(resolveProductSlug(item)),
        store_id: storeIds.get(item.offer.storeSlug),
        price: item.offer.price,
        currency: item.offer.currency,
        offer_url: item.offer.offerUrl,
        availability: item.offer.availability,
        source_type: item.offer.sourceType,
        external_id: item.offer.externalId,
        is_active: true,
        last_checked_at: item.offer.lastCheckedAt,
      }))
      .filter((offer) => offer.product_id && offer.store_id),
    (offer) => `${offer.product_id}:${offer.store_id}:${offer.offer_url}`,
  );

  const offersUpserted = await upsertRows({
    supabase,
    table: "offers",
    rows: offerRows,
    onConflict: "product_id,store_id,offer_url",
    select: "id",
    step: "upsert offers",
  });

  const postImport = await Promise.all(
    storeRows.map(async (store) => ({
      store: store.slug,
      ...(await fetchStoreOfferCounts(supabase, store.slug)),
    })),
  );

  return {
    storesRead: storeRows.length,
    categoriesRead: initialCategories.length,
    brandsRead: brandRows.length,
    productsRead: items.length,
    offersRead: items.filter((item) => item.offer.price !== null && item.offer.offerUrl)
      .length,
    storesUpserted,
    categoriesUpserted,
    brandsUpserted,
    productsUpserted,
    offersUpserted,
    skippedProducts: productRows.length - validProducts.length,
    skippedOffers:
      items.filter((item) => item.offer.price !== null && item.offer.offerUrl).length -
      offerRows.length,
    supabaseErrors,
    environment: getSupabaseEnvironmentSummary(),
    postImport,
  };
}

async function upsertStores(supabase: SupabaseClient, stores: StoreConfig[]) {
  return upsertRows({
    supabase,
    table: "stores",
    rows: stores.map((store) => ({
      slug: store.slug,
      name: store.name,
      website_url: store.websiteUrl,
      trust_level: store.trustLevel,
      is_active: true,
      scraping_enabled: true,
    })),
    onConflict: "slug",
    select: "id, slug",
    step: "upsert stores",
  });
}

async function upsertCategories(supabase: SupabaseClient) {
  return upsertRows({
    supabase,
    table: "categories",
    rows: initialCategories.map((category) => ({
      slug: category.slug,
      name: category.name,
      description: category.description,
      icon_name: category.iconName,
      sort_order: category.sortOrder,
    })),
    onConflict: "slug",
    select: "id, slug",
    step: "upsert categories",
  });
}

async function upsertBrands(
  supabase: SupabaseClient,
  brands: Array<{ slug: string; name: string }>,
) {
  return upsertRows({
    supabase,
    table: "brands",
    rows: brands,
    onConflict: "slug",
    select: "id, slug",
    step: "upsert brands",
  });
}

async function upsertRows({
  supabase,
  table,
  rows,
  onConflict,
  select,
  step,
}: {
  supabase: SupabaseClient;
  table: string;
  rows: Array<Record<string, unknown>>;
  onConflict: string;
  select: string;
  step: string;
}) {
  if (rows.length === 0) return 0;

  let affectedRows = 0;

  for (const chunk of chunks(rows, 100)) {
    const result = await supabase
      .from(table)
      .upsert(chunk, { onConflict })
      .select(select);

    if (result.error) throwSupabaseError(step, result.error);

    affectedRows += result.data?.length ?? 0;
  }

  if (affectedRows !== rows.length) {
    throwSupabaseError(step, {
      message: "Supabase no devolvio todas las filas esperadas despues del upsert.",
      expectedRows: rows.length,
      affectedRows,
    });
  }

  return affectedRows;
}

async function fetchIdsBySlug(
  supabase: SupabaseClient,
  table: "categories" | "brands" | "stores" | "products",
  slugs: string[],
) {
  const uniqueSlugs = Array.from(new Set(slugs)).filter(Boolean);
  const ids = new Map<string, string>();

  if (uniqueSlugs.length === 0) return ids;

  for (const chunk of chunks(uniqueSlugs, 100)) {
    const result = await supabase
      .from(table)
      .select("id, slug")
      .in("slug", chunk);

    if (result.error) throwSupabaseError(`fetch ${table} ids`, result.error);

    for (const row of (result.data ?? []) as IdRow[]) {
      ids.set(row.slug, row.id);
    }
  }

  const missing = uniqueSlugs.filter((slug) => !ids.has(slug));
  if (missing.length > 0) {
    throwSupabaseError(`fetch ${table} ids`, {
      message: "No se pudieron leer IDs necesarios despues del upsert.",
      missing: missing.slice(0, 20),
      missingCount: missing.length,
    });
  }

  return ids;
}

async function fetchStoreOfferCounts(
  supabase: SupabaseClient,
  storeSlug: StoreSlug,
) {
  const storeResult = await supabase
    .from("stores")
    .select("id, slug")
    .eq("slug", storeSlug)
    .single();

  if (storeResult.error) {
    throwSupabaseError(`verify store ${storeSlug}`, storeResult.error);
  }

  const totalResult = await supabase
    .from("offers")
    .select("id", { count: "exact", head: true })
    .eq("store_id", storeResult.data.id);

  if (totalResult.error) {
    throwSupabaseError(`verify total offers ${storeSlug}`, totalResult.error);
  }

  const scrapedResult = await supabase
    .from("offers")
    .select("id, source_type", { count: "exact" })
    .eq("store_id", storeResult.data.id)
    .eq("source_type", "scraped");

  if (scrapedResult.error) {
    throwSupabaseError(`verify scraped offers ${storeSlug}`, scrapedResult.error);
  }

  return {
    totalOffers: totalResult.count ?? 0,
    scrapedOffers:
      scrapedResult.count ??
      ((scrapedResult.data ?? []) as OfferRow[]).filter(
        (offer) => offer.source_type === "scraped",
      ).length,
  };
}

async function fetchExistingProductSlugByExactKey(supabase: SupabaseClient) {
  const [products, brands, categories] = await Promise.all([
    fetchAll<ProductRow>(supabase, "products", "id, slug, name, brand_id, category_id"),
    fetchAll<BrandRow>(supabase, "brands", "id, name"),
    fetchAll<CategoryRow>(supabase, "categories", "id, slug"),
  ]);
  const brandById = new Map(brands.map((brand) => [brand.id, brand]));
  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );
  const slugByExactKey = new Map<string, string>();

  for (const product of products) {
    const brand = brandById.get(product.brand_id);
    const category = categoryById.get(product.category_id);
    if (!brand || !category) continue;

    const match = buildProductMatchIdentity({
      name: product.name,
      brandName: brand.name,
      categorySlug: category.slug,
    });

    if (!slugByExactKey.has(match.exactKey)) {
      slugByExactKey.set(match.exactKey, product.slug);
    }
  }

  return slugByExactKey;
}

async function fetchAll<T>(
  supabase: SupabaseClient,
  table: string,
  select: string,
) {
  const rows: T[] = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1;
    const result = await supabase.from(table).select(select).range(from, to);
    if (result.error) throwSupabaseError(`fetch ${table}`, result.error);

    rows.push(...((result.data ?? []) as T[]));
    if ((result.data ?? []).length < pageSize) break;
  }

  return rows;
}

function getSupabaseEnvironment() {
  loadEnvironment();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env.local.",
    );
  }

  let projectHost: string;
  try {
    projectHost = new URL(supabaseUrl).host;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL no es una URL valida.");
  }

  const serviceKeyType = describeServerKey(serviceRoleKey);

  return {
    supabaseUrl,
    serviceRoleKey,
    projectHost,
    serviceKeyType,
  };
}

function describeServerKey(key: string) {
  if (key.startsWith("sb_publishable_")) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY contiene una publishable key. Para importar necesitás la secret/service_role key del lado servidor.",
    );
  }

  if (key.startsWith("sb_secret_")) {
    return "supabase secret key";
  }

  const jwtPayload = decodeJwtPayload(key);
  if (!jwtPayload) return "server key no reconocida";

  if (jwtPayload.role !== "service_role") {
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY no parece service_role. Rol detectado: ${String(jwtPayload.role ?? "desconocido")}.`,
    );
  }

  return "legacy service_role jwt";
}

function decodeJwtPayload(key: string) {
  const [, payload] = key.split(".");
  if (!payload) return null;

  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(normalized, "base64").toString("utf8");
    return JSON.parse(json) as { role?: string };
  } catch {
    return null;
  }
}

function throwSupabaseError(step: string, error: unknown): never {
  throw {
    step,
    supabaseError: error,
  };
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, item);
  }

  return Array.from(map.values());
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }

  return result;
}
