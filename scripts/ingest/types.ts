export type StoreSlug = "nissei" | "cellshop" | "tupi" | "megaelectronicos";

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

export type ProductMatchIdentity = {
  exactKey: string;
  variantKey: string;
  exactSlug: string;
  modelKey: string;
  colors: string[];
  storage: string[];
  ram: string[];
  connectivity: string[];
  sim: string[];
  accessorySpecs: string[];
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
  match: ProductMatchIdentity;
  product: NormalizedProduct;
  offer: NormalizedOffer;
};

export type ExactDuplicateGroup = {
  key: string;
  count: number;
  store: StoreSlug;
  productName: string;
  price: number | null;
  offerUrl: string | null;
};

export type NormalizationDiagnostics = {
  productsRead: number;
  offersRead: number;
  exactDuplicateGroups: ExactDuplicateGroup[];
};

export type NormalizationResult = {
  items: NormalizedItem[];
  diagnostics: NormalizationDiagnostics;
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
  productsRead: number;
  offersRead: number;
  exactDuplicatesWithinStore: number;
  categoriesVisited: CategoryVisit[];
  examples: NormalizedItem[];
  errors: string[];
  warnings: string[];
};

export type ProductMatchReport = {
  productsRead: number;
  offersRead: number;
  productsNewDetected: number;
  productsMatchingExisting: number;
  possibleDoubtfulMatches: number;
  exactDuplicatesWithinStore: number;
  productsWithOffersFromMultipleStores: number;
  exactDuplicateGroups: ExactDuplicateGroup[];
  matchedProducts: Array<{
    incomingName: string;
    incomingSlug: string;
    existingName: string;
    existingSlug: string;
    matchKey: string;
  }>;
  doubtfulMatches: Array<{
    incomingName: string;
    incomingSlug: string;
    existingName: string;
    existingSlug: string;
    reason: "color_conflict" | "missing_color" | "variant_conflict";
    incomingColors: string[];
    existingColors: string[];
  }>;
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
    productsRead: number;
    offersRead: number;
    errors: number;
    warnings: number;
    possibleDuplicates: number;
    exactDuplicatesWithinStore: number;
    productsNewDetected: number;
    productsMatchingExisting: number;
    possibleDoubtfulMatches: number;
    productsWithOffersFromMultipleStores: number;
    productsWithoutPrice: number;
    productsWithoutUrl: number;
  };
  matching: ProductMatchReport;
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
