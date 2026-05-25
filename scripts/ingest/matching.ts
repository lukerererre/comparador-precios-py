import type { SupabaseClient } from "@supabase/supabase-js";

import { buildProductMatchIdentity } from "./normalize";
import type {
  CategorySlug,
  NormalizationDiagnostics,
  NormalizedItem,
  ProductMatchReport,
} from "./types";

type ProductRow = {
  id: string;
  slug: string;
  name: string;
  brand_id: string;
  category_id: string;
};

type BrandRow = {
  id: string;
  slug: string;
  name: string;
};

type CategoryRow = {
  id: string;
  slug: CategorySlug;
  name: string;
};

type OfferRow = {
  id: string;
  product_id: string;
  store_id: string;
};

type StoreRow = {
  id: string;
  slug: string;
};

type ExistingProduct = {
  id: string;
  slug: string;
  name: string;
  exactKey: string;
  variantKey: string;
  colors: string[];
};

export async function buildProductMatchReport({
  supabase,
  items,
  diagnostics,
}: {
  supabase: SupabaseClient;
  items: NormalizedItem[];
  diagnostics: NormalizationDiagnostics;
}): Promise<ProductMatchReport> {
  const existing = await fetchExistingProducts(supabase);
  const existingExactMap = groupBy(existing.products, (product) => product.exactKey);
  const existingVariantMap = groupBy(
    existing.products,
    (product) => product.variantKey,
  );
  const incomingProducts = uniqueBy(items, (item) => item.match.exactKey);
  const matchedProducts: ProductMatchReport["matchedProducts"] = [];
  const doubtfulMatches: ProductMatchReport["doubtfulMatches"] = [];

  for (const item of incomingProducts) {
    const exactMatches = existingExactMap.get(item.match.exactKey) ?? [];

    if (exactMatches.length > 0) {
      matchedProducts.push({
        incomingName: item.product.name,
        incomingSlug: item.product.slug,
        existingName: exactMatches[0].name,
        existingSlug: exactMatches[0].slug,
        matchKey: item.match.exactKey,
      });
      continue;
    }

    const variantMatches = existingVariantMap.get(item.match.variantKey) ?? [];
    for (const existingProduct of variantMatches.slice(0, 5)) {
      doubtfulMatches.push({
        incomingName: item.product.name,
        incomingSlug: item.product.slug,
        existingName: existingProduct.name,
        existingSlug: existingProduct.slug,
        reason: matchDoubtReason(item.match.colors, existingProduct.colors),
        incomingColors: item.match.colors,
        existingColors: existingProduct.colors,
      });
    }
  }

  const storesByExactKey = new Map<string, Set<string>>();
  for (const offer of existing.offers) {
    const exactKey = existing.productExactKeyById.get(offer.product_id);
    const storeSlug = existing.storeSlugById.get(offer.store_id);
    if (!exactKey || !storeSlug) continue;
    addStore(storesByExactKey, exactKey, storeSlug);
  }

  for (const item of items) {
    addStore(storesByExactKey, item.match.exactKey, item.offer.storeSlug);
  }

  return {
    productsRead: diagnostics.productsRead,
    offersRead: diagnostics.offersRead,
    productsNewDetected: incomingProducts.filter(
      (item) => !existingExactMap.has(item.match.exactKey),
    ).length,
    productsMatchingExisting: matchedProducts.length,
    possibleDoubtfulMatches: uniqueBy(
      doubtfulMatches,
      (match) => `${match.incomingSlug}:${match.existingSlug}`,
    ).length,
    exactDuplicatesWithinStore: diagnostics.exactDuplicateGroups.reduce(
      (total, group) => total + group.count - 1,
      0,
    ),
    productsWithOffersFromMultipleStores: Array.from(storesByExactKey.values()).filter(
      (stores) => stores.size > 1,
    ).length,
    exactDuplicateGroups: diagnostics.exactDuplicateGroups,
    matchedProducts: matchedProducts.slice(0, 50),
    doubtfulMatches: uniqueBy(
      doubtfulMatches,
      (match) => `${match.incomingSlug}:${match.existingSlug}`,
    ).slice(0, 50),
  };
}

async function fetchExistingProducts(supabase: SupabaseClient) {
  const [products, brands, categories, offers, stores] = await Promise.all([
    fetchAll<ProductRow>(supabase, "products", "id, slug, name, brand_id, category_id"),
    fetchAll<BrandRow>(supabase, "brands", "id, slug, name"),
    fetchAll<CategoryRow>(supabase, "categories", "id, slug, name"),
    fetchAll<OfferRow>(supabase, "offers", "id, product_id, store_id"),
    fetchAll<StoreRow>(supabase, "stores", "id, slug"),
  ]);
  const brandById = new Map(brands.map((brand) => [brand.id, brand]));
  const categoryById = new Map(
    categories.map((category) => [category.id, category]),
  );
  const storeSlugById = new Map(stores.map((store) => [store.id, store.slug]));
  const existingProducts: ExistingProduct[] = products
    .map((product) => {
      const brand = brandById.get(product.brand_id);
      const category = categoryById.get(product.category_id);
      if (!brand || !category) return null;

      const match = buildProductMatchIdentity({
        name: product.name,
        brandName: brand.name,
        categorySlug: category.slug,
      });

      return {
        id: product.id,
        slug: product.slug,
        name: product.name,
        exactKey: match.exactKey,
        variantKey: match.variantKey,
        colors: match.colors,
      };
    })
    .filter((product): product is ExistingProduct => product !== null);

  return {
    products: existingProducts,
    productExactKeyById: new Map(
      existingProducts.map((product) => [product.id, product.exactKey]),
    ),
    offers,
    storeSlugById,
  };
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
    if (result.error) throw { step: `dry-run fetch ${table}`, supabaseError: result.error };

    rows.push(...((result.data ?? []) as T[]));
    if ((result.data ?? []).length < pageSize) break;
  }

  return rows;
}

function matchDoubtReason(
  incomingColors: string[],
  existingColors: string[],
): ProductMatchReport["doubtfulMatches"][number]["reason"] {
  if (incomingColors.length === 0 || existingColors.length === 0) {
    return "missing_color";
  }

  const overlap = incomingColors.some((color) => existingColors.includes(color));
  return overlap ? "variant_conflict" : "color_conflict";
}

function addStore(
  storesByExactKey: Map<string, Set<string>>,
  exactKey: string,
  storeSlug: string,
) {
  const stores = storesByExactKey.get(exactKey) ?? new Set<string>();
  stores.add(storeSlug);
  storesByExactKey.set(exactKey, stores);
}

function groupBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T[]>();

  for (const item of items) {
    const key = getKey(item);
    const group = map.get(key) ?? [];
    group.push(item);
    map.set(key, group);
  }

  return map;
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, item);
  }

  return Array.from(map.values());
}
