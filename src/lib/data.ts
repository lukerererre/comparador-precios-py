import { cache } from "react";

import {
  brands as mockBrands,
  categories as mockCategories,
  offers as mockOffers,
  products as mockProducts,
  stores as mockStores,
} from "@/lib/mock-data";
import { productMatchesFilters, sortProducts } from "@/lib/format";
import { logSupabaseReadError } from "@/lib/supabase/diagnostics";
import { getSupabasePublicClient } from "@/lib/supabase/server";
import type {
  Availability,
  Brand,
  Category,
  Currency,
  Offer,
  Product,
  ProductFilters,
  SourceType,
  Store,
  StoreSummary,
  TrustLevel,
} from "@/lib/types";

type SupabaseCategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon_name: string | null;
  sort_order: number | null;
};

type SupabaseBrandRow = {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
};

type SupabaseStoreRow = {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  website_url: string | null;
  trust_level: TrustLevel;
  is_active?: boolean | null;
};

type SupabaseRelation<T> = T | T[] | null | undefined;

type SupabaseOfferRow = {
  id: string;
  product_id: string;
  store_id: string;
  price: number | string;
  currency: Currency;
  offer_url: string;
  availability: Availability;
  source_type: SourceType | null;
  is_active?: boolean | null;
  last_checked_at: string | null;
  created_at: string;
  stores?: SupabaseRelation<SupabaseStoreRow>;
};

type SupabaseProductRow = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  image_url: string | null;
  category_id: string;
  brand_id: string;
  is_popular: boolean | null;
  categories?: SupabaseRelation<SupabaseCategoryRow>;
  brands?: SupabaseRelation<SupabaseBrandRow>;
  offers?: SupabaseOfferRow[] | null;
};

export const publicCategorySelect =
  "id, slug, name, description, icon_name, sort_order";

export const publicBrandSelect = "id, slug, name, logo_url";

export const publicStoreSelect =
  "id, slug, name, logo_url, website_url, trust_level, is_active";

export const publicProductSelect = `
  id,
  slug,
  name,
  description,
  image_url,
  category_id,
  brand_id,
  is_popular,
  categories(id, slug, name, description, icon_name, sort_order),
  brands(id, slug, name, logo_url),
  offers(
    id,
    product_id,
    store_id,
    price,
    currency,
    offer_url,
    availability,
    source_type,
    is_active,
    last_checked_at,
    created_at,
    stores(id, slug, name, logo_url, website_url, trust_level, is_active)
  )
`;

export const publicOfferSelect = `
  id,
  product_id,
  store_id,
  price,
  currency,
  offer_url,
  availability,
  source_type,
  last_checked_at,
  created_at,
  stores(id, slug, name, logo_url, website_url, trust_level, is_active)
`;

function firstRelation<T>(value: SupabaseRelation<T>) {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value ?? undefined;
}

function mapCategory(row: SupabaseCategoryRow): Category {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    iconName: row.icon_name,
    sortOrder: row.sort_order ?? 0,
  };
}

function mapBrand(row: SupabaseBrandRow): Brand {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    logoUrl: row.logo_url,
  };
}

function mapStore(row: SupabaseStoreRow): Store {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    logoUrl: row.logo_url,
    websiteUrl: row.website_url,
    trustLevel: row.trust_level,
    isActive: row.is_active ?? true,
  };
}

function mapOffer(row: SupabaseOfferRow): Offer {
  const store = firstRelation(row.stores);

  return {
    id: row.id,
    productId: row.product_id,
    storeId: row.store_id,
    price: Number(row.price),
    currency: row.currency,
    offerUrl: row.offer_url,
    availability: row.availability,
    sourceType: row.source_type ?? "manual",
    lastCheckedAt: row.last_checked_at,
    createdAt: row.created_at,
    store: store ? mapStore(store) : undefined,
  };
}

function mapProduct(row: SupabaseProductRow): Product {
  const category = firstRelation(row.categories);
  const brand = firstRelation(row.brands);
  const offers = (row.offers ?? [])
    .filter((offer) => offer.is_active !== false)
    .map(mapOffer)
    .filter((offer) => Number.isFinite(offer.price) && Boolean(offer.offerUrl));

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    imageUrl: row.image_url ?? "",
    categoryId: row.category_id,
    brandId: row.brand_id,
    isPopular: row.is_popular ?? false,
    category: category ? mapCategory(category) : undefined,
    brand: brand ? mapBrand(brand) : undefined,
    offers,
  };
}

function hasPublicOffer(product: Product) {
  return (product.offers?.length ?? 0) > 0;
}

export const getCategories = cache(async (): Promise<Category[]> => {
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return mockCategories;
  }

  const { data, error } = await supabase
    .from("categories")
    .select(publicCategorySelect)
    .order("sort_order", { ascending: true });

  if (error) {
    logSupabaseReadError({
      functionName: "getCategories",
      table: "categories",
      error,
      query: {
        select: publicCategorySelect,
        order: "sort_order.asc",
      },
    });
    throw new Error("No se pudieron cargar categorias desde Supabase.");
  }

  if (!data) {
    return [];
  }

  return (data as unknown as SupabaseCategoryRow[]).map(mapCategory);
});

export const getBrands = cache(async (): Promise<Brand[]> => {
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return mockBrands;
  }

  const { data, error } = await supabase
    .from("brands")
    .select(publicBrandSelect)
    .order("name", { ascending: true });

  if (error) {
    logSupabaseReadError({
      functionName: "getBrands",
      table: "brands",
      error,
      query: {
        select: publicBrandSelect,
        order: "name.asc",
      },
    });
    throw new Error("No se pudieron cargar marcas desde Supabase.");
  }

  if (!data) {
    return [];
  }

  return (data as unknown as SupabaseBrandRow[]).map(mapBrand);
});

export const getStores = cache(async (): Promise<Store[]> => {
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return mockStores;
  }

  const { data, error } = await supabase
    .from("stores")
    .select(publicStoreSelect)
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) {
    logSupabaseReadError({
      functionName: "getStores",
      table: "stores",
      error,
      query: {
        select: publicStoreSelect,
        filters: ["is_active.eq.true"],
        order: "name.asc",
      },
    });
    throw new Error("No se pudieron cargar tiendas desde Supabase.");
  }

  if (!data) {
    return [];
  }

  return (data as unknown as SupabaseStoreRow[]).map(mapStore);
});

export const getProducts = cache(async (): Promise<Product[]> => {
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return mockProducts;
  }

  const { data, error } = await supabase
    .from("products")
    .select(publicProductSelect)
    .eq("offers.is_active", true)
    .order("name", { ascending: true });

  if (error) {
    logSupabaseReadError({
      functionName: "getProducts",
      table: "products",
      error,
      query: {
        select: publicProductSelect,
        filters: ["offers.is_active.eq.true"],
        order: "name.asc",
      },
    });
    throw new Error("No se pudieron cargar productos desde Supabase.");
  }

  if (!data) {
    return [];
  }

  return (data as unknown as SupabaseProductRow[]).map(mapProduct);
});

export const getPublicProducts = cache(async () => {
  const products = await getProducts();
  return products.filter(hasPublicOffer);
});

export async function getPopularProducts() {
  const products = await getPublicProducts();
  const popularProducts = products.filter((product) => product.isPopular);
  const fallbackProducts = sortProducts(products, "offers_desc");

  return (popularProducts.length > 0 ? popularProducts : fallbackProducts).slice(0, 4);
}

export async function searchProducts(filters: ProductFilters) {
  const products = await getPublicProducts();
  return sortProducts(
    products.filter((product) => productMatchesFilters(product, filters)),
    filters.sort,
    filters,
  );
}

export const getProductBySlug = cache(async (slug: string) => {
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return mockProducts.find((product) => product.slug === slug) ?? null;
  }

  const { data, error } = await supabase
    .from("products")
    .select(publicProductSelect)
    .eq("slug", slug)
    .maybeSingle();

  if (error) {
    logSupabaseReadError({
      functionName: "getProductBySlug",
      table: "products",
      error,
      query: {
        select: publicProductSelect,
        filters: ["slug.eq.[slug]"],
        maybeSingle: true,
      },
    });
    throw new Error("No se pudo cargar el producto desde Supabase.");
  }

  return data ? mapProduct(data as unknown as SupabaseProductRow) : null;
});

export const getStoreBySlug = cache(async (slug: string) => {
  const stores = await getStores();
  return stores.find((store) => store.slug === slug) ?? null;
});

export async function getStoreSummaries(): Promise<StoreSummary[]> {
  const [stores, products] = await Promise.all([getStores(), getPublicProducts()]);

  return stores.map((store) => {
    const storeOffers = products.flatMap((product) =>
      (product.offers ?? []).filter((offer) => offer.storeId === store.id),
    );
    const productIds = new Set(storeOffers.map((offer) => offer.productId));

    return {
      ...store,
      offerCount: storeOffers.length,
      productCount: productIds.size,
    };
  });
}

export const getOffersByStoreSlug = cache(async (slug: string) => {
  const products = await getPublicProducts();

  return products.flatMap((product) =>
    (product.offers ?? [])
      .filter((offer) => offer.store?.slug === slug)
      .map((offer) => ({ ...offer, product })),
  );
});

export async function getOfferById(id: string) {
  const supabase = getSupabasePublicClient();

  if (supabase) {
    const { data, error } = await supabase
      .from("offers")
      .select(publicOfferSelect)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      logSupabaseReadError({
        functionName: "getOfferById",
        table: "offers",
        error,
        query: {
          select: publicOfferSelect,
          filters: ["id.eq.[id]"],
          maybeSingle: true,
        },
      });
    }

    if (!error && data) {
      return mapOffer(data as unknown as SupabaseOfferRow);
    }
  }

  return mockOffers.find((offer) => offer.id === id) ?? null;
}
