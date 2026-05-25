import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config as loadDotenv } from "dotenv";

import { initialCategories } from "./normalize";
import type { NormalizedItem, StoreConfig } from "./types";

export function loadEnvironment() {
  loadDotenv({ path: ".env.local", override: false });
  loadDotenv({ path: ".env", override: false });
}

export function getAdminClient() {
  loadEnvironment();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno.",
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
    },
  });
}

export async function importItems({
  supabase,
  stores,
  items,
}: {
  supabase: SupabaseClient;
  stores: StoreConfig[];
  items: NormalizedItem[];
}) {
  await upsertStores(supabase, stores);
  await upsertCategories(supabase);
  await upsertBrands(supabase, items);

  const categoryIds = await fetchIds(supabase, "categories", "slug");
  const brandIds = await fetchIds(supabase, "brands", "slug");
  const storeIds = await fetchIds(supabase, "stores", "slug");

  const products = items.map((item) => ({
    slug: item.product.slug,
    name: item.product.name,
    description: item.product.description,
    image_url: item.product.imageUrl,
    category_id: categoryIds.get(item.product.categorySlug),
    brand_id: brandIds.get(item.product.brandSlug),
    is_popular: false,
  }));

  const validProducts = products.filter(
    (product) => product.category_id && product.brand_id,
  );

  const productError = await supabase.from("products").upsert(validProducts, {
    onConflict: "slug",
  });
  if (productError.error) throw productError.error;

  const productIds = await fetchIds(supabase, "products", "slug");
  const offers = items
    .filter((item) => item.offer.price !== null && item.offer.offerUrl)
    .map((item) => ({
      product_id: productIds.get(item.product.slug),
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
    .filter((offer) => offer.product_id && offer.store_id);

  const offerResult = await supabase.from("offers").upsert(offers, {
    onConflict: "product_id,store_id,offer_url",
  });
  if (offerResult.error) throw offerResult.error;

  return {
    stores: stores.length,
    products: validProducts.length,
    offers: offers.length,
  };
}

async function upsertStores(supabase: SupabaseClient, stores: StoreConfig[]) {
  const result = await supabase.from("stores").upsert(
    stores.map((store) => ({
      slug: store.slug,
      name: store.name,
      website_url: store.websiteUrl,
      trust_level: store.trustLevel,
      is_active: true,
      scraping_enabled: true,
    })),
    { onConflict: "slug" },
  );

  if (result.error) throw result.error;
}

async function upsertCategories(supabase: SupabaseClient) {
  const result = await supabase.from("categories").upsert(
    initialCategories.map((category) => ({
      slug: category.slug,
      name: category.name,
      description: category.description,
      icon_name: category.iconName,
      sort_order: category.sortOrder,
    })),
    { onConflict: "slug" },
  );

  if (result.error) throw result.error;
}

async function upsertBrands(supabase: SupabaseClient, items: NormalizedItem[]) {
  const brandMap = new Map<string, string>();

  for (const item of items) {
    brandMap.set(item.product.brandSlug, item.product.brandName);
  }

  const result = await supabase.from("brands").upsert(
    Array.from(brandMap.entries()).map(([slug, name]) => ({ slug, name })),
    { onConflict: "slug" },
  );

  if (result.error) throw result.error;
}

async function fetchIds(
  supabase: SupabaseClient,
  table: "categories" | "brands" | "stores" | "products",
  key: "slug",
) {
  const result = await supabase.from(table).select(`id, ${key}`);
  if (result.error) throw result.error;

  return new Map(
    (result.data ?? []).map((row) => [
      String(row[key as keyof typeof row]),
      String(row.id),
    ]),
  );
}
