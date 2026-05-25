export type StoreSlug = "nissei" | "cellshop" | "tupi";

export type IngestMode = "dry-run" | "import";

export type CategorySlug =
  | "celulares"
  | "notebooks"
  | "auriculares"
  | "smartwatches"
  | "consolas"
  | "tablets"
  | "accesorios";

export type Availability =
  | "in_stock"
  | "out_of_stock"
  | "preorder"
  | "unknown";

export type Currency = "PYG" | "USD";

export type StoreConfig = {
  slug: StoreSlug;
  name: string;
  websiteUrl: string;
  trustLevel: "alta" | "media" | "sin_verificar";
};

export type IngestOptions = {
  store?: StoreSlug;
  category?: CategorySlug;
  limit: number;
  mode: IngestMode;
  confirm: boolean;
};

export type RawScrapedItem = {
  storeSlug: StoreSlug;
  sourceUrl: string;
  externalId?: string;
  name: string;
  description?: string;
  imageUrl?: string;
  price?: number;
  currency?: Currency;
  offerUrl?: string;
  availability?: Availability;
  categoryHint?: CategorySlug;
};

export type NormalizedProduct = {
  slug: string;
  name: string;
  brandName: string;
  brandSlug: string;
  categorySlug: CategorySlug;
  description: string | null;
  imageUrl: string | null;
};

export type NormalizedOffer = {
  productSlug: string;
  storeSlug: StoreSlug;
  price: number | null;
  currency: Currency;
  offerUrl: string | null;
  availability: Availability;
  sourceType: "scraped";
  externalId: string | null;
  lastCheckedAt: string;
};

export type NormalizedItem = {
  sourceUrl: string;
  originalName: string;
  normalizedName: string;
  warnings: string[];
  duplicateColorKey: string;
  product: NormalizedProduct;
  offer: NormalizedOffer;
};

export type AdapterStatus = "ok" | "pending" | "blocked" | "error";

export type CategoryVisit = {
  category: CategorySlug;
  url: string;
  productsFound: number;
  status: "ok" | "warning" | "error";
  message?: string;
};

export type AdapterResult = {
  store: StoreConfig;
  status: AdapterStatus;
  startedAt: string;
  finishedAt: string;
  rawItems: RawScrapedItem[];
  categoriesVisited: CategoryVisit[];
  errors: string[];
  warnings: string[];
};

export type StoreReport = {
  store: StoreSlug;
  status: AdapterStatus;
  productsFound: number;
  offersFound: number;
  categoriesVisited: CategoryVisit[];
  examples: NormalizedItem[];
  errors: string[];
  warnings: string[];
};

export type IngestReport = {
  mode: IngestMode;
  dryRun: boolean;
  confirm: boolean;
  limit: number;
  generatedAt: string;
  stores: StoreReport[];
  totals: {
    productsFound: number;
    offersFound: number;
    errors: number;
    warnings: number;
    possibleDuplicates: number;
    productsWithoutPrice: number;
    productsWithoutUrl: number;
  };
  possibleDuplicates: Array<{
    key: string;
    products: string[];
  }>;
  productsWithoutPrice: NormalizedItem[];
  productsWithoutUrl: NormalizedItem[];
};

export type IngestAdapter = {
  store: StoreConfig;
  scrape: (options: IngestOptions) => Promise<AdapterResult>;
};
