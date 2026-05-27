export type TrustLevel = "alta" | "media" | "sin_verificar";

export type Availability =
  | "in_stock"
  | "out_of_stock"
  | "preorder"
  | "unknown";

export type SourceType = "manual" | "scraped";

export type Currency = "PYG" | "USD";

export type Category = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  iconName: string | null;
  sortOrder: number;
  productCount?: number;
};

export type Brand = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
};

export type Store = {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  websiteUrl: string | null;
  trustLevel: TrustLevel;
  isActive: boolean;
};

export type StoreSummary = Store & {
  offerCount: number;
  productCount: number;
};

export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string;
  categoryId: string;
  brandId: string;
  isPopular: boolean;
  category?: Category;
  brand?: Brand;
  offers?: Offer[];
};

export type Offer = {
  id: string;
  productId: string;
  storeId: string;
  price: number;
  currency: Currency;
  offerUrl: string;
  availability: Availability;
  sourceType: SourceType;
  lastCheckedAt: string | null;
  createdAt: string;
  store?: Store;
  product?: Product;
};

export type OfferSort = "price_asc" | "price_desc" | "newest" | "trusted";

export type ProductSort =
  | "relevance"
  | "name"
  | "price_asc"
  | "price_desc"
  | "offers_desc"
  | "newest";

export type ProductFilters = {
  query?: string;
  category?: string;
  brand?: string;
  store?: string;
  min?: number;
  max?: number;
  sort?: ProductSort;
};

export type SearchParams = Record<string, string | string[] | undefined>;
