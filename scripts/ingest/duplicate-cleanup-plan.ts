import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";

type DbProduct = {
  id: string;
  slug: string;
  name: string;
  brand_id: string;
  category_id: string;
  created_at: string | null;
  updated_at: string | null;
};

type DbOffer = {
  id: string;
  product_id: string;
  store_id: string;
  price: string | number;
  currency: string;
  offer_url: string;
  availability: string;
  source_type: string;
  external_id: string | null;
  is_active: boolean;
  last_checked_at: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type DbStore = {
  id: string;
  slug: string;
  name: string;
};

type DbBrand = {
  id: string;
  slug: string;
  name: string;
};

type DbCategory = {
  id: string;
  slug: string;
  name: string;
};

type OfferContext = DbOffer & {
  store_slug: string;
  store_name: string;
  product_slug: string;
  product_name: string;
};

type ProductContext = DbProduct & {
  brand_slug: string;
  brand_name: string;
  category_slug: string;
  category_name: string;
  offer_count: number;
  store_slugs: string[];
};

type OfferUrlGroup = {
  duplicate_key: string;
  offer_url: string;
  count: number;
  stores: string;
  offer_ids: string;
  product_ids: string;
  product_slugs: string;
  product_names: string;
  prices: string;
  currencies: string;
  created_at_values: string;
  updated_at_values: string;
  last_checked_at_values: string;
  keep_offer_id: string;
  keep_product_id: string;
  keep_reason: string;
  future_delete_candidate_offer_ids: string;
  confidence: "high" | "review";
  recommendation: string;
};

type ProductNameGroup = {
  duplicate_key: string;
  name: string;
  count: number;
  product_ids: string;
  slugs: string;
  brands: string;
  categories: string;
  offer_counts_by_product: string;
  stores_by_product: string;
  created_at_values: string;
  updated_at_values: string;
  likely_classification:
    | "probable_real_duplicate"
    | "possible_variant_or_catalog_collision"
    | "needs_manual_review";
  reason: string;
  suggested_keep_product_id: string;
  suggested_keep_slug: string;
  future_action: string;
};

type ProductStoreGroup = {
  product_id: string;
  product_slug: string;
  product_name: string;
  store_id: string;
  store: string;
  count: number;
  offer_ids: string;
  offer_urls: string;
  prices: string;
  created_at_values: string;
  updated_at_values: string;
  last_checked_at_values: string;
  keep_offer_id: string;
  keep_reason: string;
  future_delete_candidate_offer_ids: string;
  confidence: "high" | "review";
  recommendation: string;
};

type SummaryRow = {
  metric: string;
  value: string;
};

type CleanupPlanReport = {
  generatedAt: string;
  readOnly: true;
  supabase: {
    projectHost: string;
    keyType: string;
  };
  totals: {
    supabaseProducts: number;
    supabaseOffers: number;
    duplicateOfferUrlGroups: number;
    duplicateOfferUrlRows: number;
    duplicateProductNameGroups: number;
    duplicateProductNameRows: number;
    duplicateProductStoreGroups: number;
    duplicateProductStoreRows: number;
    highConfidenceOfferUrlGroups: number;
    reviewOfferUrlGroups: number;
    probableProductDuplicateGroups: number;
    productGroupsNeedingReview: number;
    highConfidenceProductStoreGroups: number;
    reviewProductStoreGroups: number;
    futureDeleteCandidateOffers: number;
  };
  offerUrlGroups: OfferUrlGroup[];
  productNameGroups: ProductNameGroup[];
  productStoreGroups: ProductStoreGroup[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "duplicate-cleanup-plan.json");
const OFFER_URL_GROUPS_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-offer-url-groups.csv",
);
const PRODUCT_NAME_GROUPS_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-product-name-groups.csv",
);
const PRODUCT_STORE_GROUPS_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-product-store-groups.csv",
);
const SUMMARY_CSV_PATH = path.join(REPORT_DIR, "duplicate-cleanup-summary.csv");

async function main() {
  loadEnvironment();
  const supabase = getAdminClient();
  const db = await readSupabaseSnapshot(supabase);
  const report = buildReport(db);

  await writeReport(report);
  printReport(report);
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [products, offers, stores, brands, categories] = await Promise.all([
    fetchAll<DbProduct>(
      supabase,
      "products",
      "id, slug, name, brand_id, category_id, created_at, updated_at",
    ),
    fetchAll<DbOffer>(
      supabase,
      "offers",
      [
        "id",
        "product_id",
        "store_id",
        "price",
        "currency",
        "offer_url",
        "availability",
        "source_type",
        "external_id",
        "is_active",
        "last_checked_at",
        "created_at",
        "updated_at",
      ].join(", "),
    ),
    fetchAll<DbStore>(supabase, "stores", "id, slug, name"),
    fetchAll<DbBrand>(supabase, "brands", "id, slug, name"),
    fetchAll<DbCategory>(supabase, "categories", "id, slug, name"),
  ]);

  return { products, offers, stores, brands, categories };
}

function buildReport(db: {
  products: DbProduct[];
  offers: DbOffer[];
  stores: DbStore[];
  brands: DbBrand[];
  categories: DbCategory[];
}): CleanupPlanReport {
  const productById = new Map(db.products.map((product) => [product.id, product]));
  const storeById = new Map(db.stores.map((store) => [store.id, store]));
  const brandById = new Map(db.brands.map((brand) => [brand.id, brand]));
  const categoryById = new Map(
    db.categories.map((category) => [category.id, category]),
  );

  const offerContexts = db.offers.map((offer): OfferContext => {
    const product = productById.get(offer.product_id);
    const store = storeById.get(offer.store_id);

    return {
      ...offer,
      store_slug: store?.slug ?? "unknown_store",
      store_name: store?.name ?? "Unknown store",
      product_slug: product?.slug ?? "unknown_product",
      product_name: product?.name ?? "Unknown product",
    };
  });

  const offersByProductId = groupBy(db.offers, (offer) => offer.product_id);
  const offerContextsByProductId = groupBy(
    offerContexts,
    (offer) => offer.product_id,
  );
  const productContexts = db.products.map((product): ProductContext => {
    const brand = brandById.get(product.brand_id);
    const category = categoryById.get(product.category_id);
    const productOffers = offerContextsByProductId.get(product.id) ?? [];

    return {
      ...product,
      brand_slug: brand?.slug ?? "unknown_brand",
      brand_name: brand?.name ?? "Unknown brand",
      category_slug: category?.slug ?? "unknown_category",
      category_name: category?.name ?? "Unknown category",
      offer_count: offersByProductId.get(product.id)?.length ?? 0,
      store_slugs: uniqueSorted(productOffers.map((offer) => offer.store_slug)),
    };
  });

  const offerUrlGroups = buildOfferUrlGroups(offerContexts);
  const productNameGroups = buildProductNameGroups(productContexts);
  const productStoreGroups = buildProductStoreGroups(offerContexts);
  const futureDeleteCandidateOffers = uniqueSorted([
    ...offerUrlGroups.flatMap((group) =>
      splitList(group.future_delete_candidate_offer_ids),
    ),
    ...productStoreGroups.flatMap((group) =>
      splitList(group.future_delete_candidate_offer_ids),
    ),
  ]).length;

  return {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    totals: {
      supabaseProducts: db.products.length,
      supabaseOffers: db.offers.length,
      duplicateOfferUrlGroups: offerUrlGroups.length,
      duplicateOfferUrlRows: sum(offerUrlGroups.map((group) => group.count)),
      duplicateProductNameGroups: productNameGroups.length,
      duplicateProductNameRows: sum(productNameGroups.map((group) => group.count)),
      duplicateProductStoreGroups: productStoreGroups.length,
      duplicateProductStoreRows: sum(
        productStoreGroups.map((group) => group.count),
      ),
      highConfidenceOfferUrlGroups: offerUrlGroups.filter(
        (group) => group.confidence === "high",
      ).length,
      reviewOfferUrlGroups: offerUrlGroups.filter(
        (group) => group.confidence === "review",
      ).length,
      probableProductDuplicateGroups: productNameGroups.filter(
        (group) => group.likely_classification === "probable_real_duplicate",
      ).length,
      productGroupsNeedingReview: productNameGroups.filter(
        (group) => group.likely_classification !== "probable_real_duplicate",
      ).length,
      highConfidenceProductStoreGroups: productStoreGroups.filter(
        (group) => group.confidence === "high",
      ).length,
      reviewProductStoreGroups: productStoreGroups.filter(
        (group) => group.confidence === "review",
      ).length,
      futureDeleteCandidateOffers,
    },
    offerUrlGroups,
    productNameGroups,
    productStoreGroups,
  };
}

function buildOfferUrlGroups(offers: OfferContext[]): OfferUrlGroup[] {
  return Array.from(
    groupBy(
      offers.filter((offer) => normalizeUrl(offer.offer_url)),
      (offer) => normalizeUrl(offer.offer_url),
    ).entries(),
  )
    .filter(([, rows]) => rows.length > 1)
    .map(([duplicateKey, rows]) => {
      const sorted = sortOffersForKeep(rows);
      const keep = sorted[0];
      const deleteCandidates = sorted.slice(1);
      const sameStore = uniqueValues(rows.map((offer) => offer.store_slug)).length === 1;
      const sameProductName =
        uniqueValues(rows.map((offer) => normalizeName(offer.product_name))).length ===
        1;
      const samePrice = uniqueValues(rows.map((offer) => priceKey(offer.price))).length === 1;
      const confidence: OfferUrlGroup["confidence"] =
        sameStore && sameProductName && samePrice ? "high" : "review";

      return {
        duplicate_key: duplicateKey,
        offer_url: keep.offer_url,
        count: rows.length,
        stores: joinUnique(rows.map((offer) => offer.store_slug)),
        offer_ids: joinValues(rows.map((offer) => offer.id)),
        product_ids: joinUnique(rows.map((offer) => offer.product_id)),
        product_slugs: joinUnique(rows.map((offer) => offer.product_slug)),
        product_names: joinUnique(rows.map((offer) => offer.product_name)),
        prices: joinUnique(rows.map((offer) => `${priceKey(offer.price)} ${offer.currency}`)),
        currencies: joinUnique(rows.map((offer) => offer.currency)),
        created_at_values: joinValues(rows.map((offer) => offer.created_at ?? "")),
        updated_at_values: joinValues(rows.map((offer) => offer.updated_at ?? "")),
        last_checked_at_values: joinValues(
          rows.map((offer) => offer.last_checked_at ?? ""),
        ),
        keep_offer_id: keep.id,
        keep_product_id: keep.product_id,
        keep_reason: keepReason(keep, rows),
        future_delete_candidate_offer_ids: joinValues(
          deleteCandidates.map((offer) => offer.id),
        ),
        confidence,
        recommendation:
          confidence === "high"
            ? "future_cleanup_candidate: same store, same product name, same price and same URL"
            : "manual_review_before_cleanup: URL is duplicated but product/store/price context differs",
      };
    })
    .sort(compareByCountThenKey);
}

function buildProductNameGroups(products: ProductContext[]): ProductNameGroup[] {
  return Array.from(
    groupBy(products, (product) => normalizeName(product.name)).entries(),
  )
    .filter(([key, rows]) => key && rows.length > 1)
    .map(([duplicateKey, rows]) => {
      const sorted = sortProductsForKeep(rows);
      const keep = sorted[0];
      const sameBrand =
        uniqueValues(rows.map((product) => product.brand_slug)).length === 1;
      const sameCategory =
        uniqueValues(rows.map((product) => product.category_slug)).length === 1;
      const sameReadableName =
        uniqueValues(rows.map((product) => normalizeName(product.name))).length === 1;
      const classification = classifyProductNameGroup({
        sameBrand,
        sameCategory,
        sameReadableName,
      });

      return {
        duplicate_key: duplicateKey,
        name: keep.name,
        count: rows.length,
        product_ids: joinValues(rows.map((product) => product.id)),
        slugs: joinValues(rows.map((product) => product.slug)),
        brands: joinUnique(rows.map((product) => product.brand_slug)),
        categories: joinUnique(rows.map((product) => product.category_slug)),
        offer_counts_by_product: joinValues(
          rows.map((product) => `${product.slug}:${product.offer_count}`),
        ),
        stores_by_product: joinValues(
          rows.map(
            (product) =>
              `${product.slug}:${product.store_slugs.length > 0 ? product.store_slugs.join("+") : "no_offers"}`,
          ),
        ),
        created_at_values: joinValues(rows.map((product) => product.created_at ?? "")),
        updated_at_values: joinValues(rows.map((product) => product.updated_at ?? "")),
        likely_classification: classification.value,
        reason: classification.reason,
        suggested_keep_product_id: keep.id,
        suggested_keep_slug: keep.slug,
        future_action:
          classification.value === "probable_real_duplicate"
            ? "review_merge_products_before_deleting_any_product"
            : "keep_separate_until_human_review_confirms_match",
      };
    })
    .sort(compareByCountThenKey);
}

function buildProductStoreGroups(offers: OfferContext[]): ProductStoreGroup[] {
  return Array.from(
    groupBy(offers, (offer) => `${offer.product_id}|${offer.store_id}`).entries(),
  )
    .filter(([, rows]) => rows.length > 1)
    .map(([, rows]) => {
      const sorted = sortOffersForKeep(rows);
      const keep = sorted[0];
      const deleteCandidates = sorted.slice(1);
      const sameUrl =
        uniqueValues(rows.map((offer) => normalizeUrl(offer.offer_url))).length === 1;
      const samePrice =
        uniqueValues(rows.map((offer) => priceKey(offer.price))).length === 1;
      const confidence: ProductStoreGroup["confidence"] =
        sameUrl && samePrice ? "high" : "review";

      return {
        product_id: keep.product_id,
        product_slug: keep.product_slug,
        product_name: keep.product_name,
        store_id: keep.store_id,
        store: keep.store_slug,
        count: rows.length,
        offer_ids: joinValues(rows.map((offer) => offer.id)),
        offer_urls: joinValues(rows.map((offer) => offer.offer_url)),
        prices: joinUnique(rows.map((offer) => `${priceKey(offer.price)} ${offer.currency}`)),
        created_at_values: joinValues(rows.map((offer) => offer.created_at ?? "")),
        updated_at_values: joinValues(rows.map((offer) => offer.updated_at ?? "")),
        last_checked_at_values: joinValues(
          rows.map((offer) => offer.last_checked_at ?? ""),
        ),
        keep_offer_id: keep.id,
        keep_reason: keepReason(keep, rows),
        future_delete_candidate_offer_ids: joinValues(
          deleteCandidates.map((offer) => offer.id),
        ),
        confidence,
        recommendation:
          confidence === "high"
            ? "future_cleanup_candidate: same product, store, URL and price"
            : "manual_review_before_cleanup: same product/store but URL or price differs",
      };
    })
    .sort(compareByCountThenKey);
}

function classifyProductNameGroup({
  sameBrand,
  sameCategory,
  sameReadableName,
}: {
  sameBrand: boolean;
  sameCategory: boolean;
  sameReadableName: boolean;
}): {
  value: ProductNameGroup["likely_classification"];
  reason: string;
} {
  if (sameBrand && sameCategory && sameReadableName) {
    return {
      value: "probable_real_duplicate",
      reason:
        "same normalized product name, brand and category; likely duplicated product records from different import phases",
    };
  }

  if (!sameBrand || !sameCategory) {
    return {
      value: "possible_variant_or_catalog_collision",
      reason:
        "same normalized name but brand/category context differs; keep separate until reviewed",
    };
  }

  return {
    value: "needs_manual_review",
    reason:
      "same normalized name and compatible context, but product rows should be reviewed before any merge",
  };
}

function sortOffersForKeep<T extends OfferContext>(offers: T[]) {
  return [...offers].sort((left, right) => {
    const activeDelta = Number(right.is_active) - Number(left.is_active);
    if (activeDelta !== 0) return activeDelta;

    const sourceDelta =
      sourcePriority(right.source_type) - sourcePriority(left.source_type);
    if (sourceDelta !== 0) return sourceDelta;

    const timeDelta = bestOfferTime(right) - bestOfferTime(left);
    if (timeDelta !== 0) return timeDelta;

    return left.id.localeCompare(right.id);
  });
}

function sortProductsForKeep<T extends ProductContext>(products: T[]) {
  return [...products].sort((left, right) => {
    const offerDelta = right.offer_count - left.offer_count;
    if (offerDelta !== 0) return offerDelta;

    const timeDelta = bestProductTime(right) - bestProductTime(left);
    if (timeDelta !== 0) return timeDelta;

    return left.slug.localeCompare(right.slug);
  });
}

function keepReason(keep: OfferContext, rows: OfferContext[]) {
  const reasons = [
    keep.is_active ? "active_offer" : "inactive_offer",
    `source=${keep.source_type}`,
    `best_timestamp=${bestTimestampLabel(keep)}`,
  ];
  const samePrice = uniqueValues(rows.map((offer) => priceKey(offer.price))).length === 1;
  const sameProduct =
    uniqueValues(rows.map((offer) => normalizeName(offer.product_name))).length === 1;
  if (samePrice) reasons.push("same_price_group");
  if (sameProduct) reasons.push("same_product_name_group");
  return reasons.join("; ");
}

function sourcePriority(sourceType: string) {
  if (sourceType === "scraped") return 2;
  if (sourceType === "manual") return 1;
  return 0;
}

function bestOfferTime(offer: DbOffer) {
  return Math.max(
    dateValue(offer.updated_at),
    dateValue(offer.last_checked_at),
    dateValue(offer.created_at),
  );
}

function bestProductTime(product: DbProduct) {
  return Math.max(dateValue(product.updated_at), dateValue(product.created_at));
}

function bestTimestampLabel(offer: DbOffer) {
  const candidates = [
    ["updated_at", offer.updated_at],
    ["last_checked_at", offer.last_checked_at],
    ["created_at", offer.created_at],
  ] as const;
  const [label, value] = candidates
    .filter(([, candidate]) => candidate)
    .sort((left, right) => dateValue(right[1]) - dateValue(left[1]))[0] ?? [
    "none",
    "",
  ];
  return `${label}:${value}`;
}

function dateValue(value: string | null | undefined) {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

async function writeReport(report: CleanupPlanReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(OFFER_URL_GROUPS_CSV_PATH, offerUrlGroupsCsv(report.offerUrlGroups)),
    writeFile(
      PRODUCT_NAME_GROUPS_CSV_PATH,
      productNameGroupsCsv(report.productNameGroups),
    ),
    writeFile(
      PRODUCT_STORE_GROUPS_CSV_PATH,
      productStoreGroupsCsv(report.productStoreGroups),
    ),
    writeFile(SUMMARY_CSV_PATH, summaryCsv(summaryRows(report))),
  ]);
}

function printReport(report: CleanupPlanReport) {
  console.log("Duplicate cleanup plan (read-only)");
  console.log(`- Supabase products: ${report.totals.supabaseProducts}`);
  console.log(`- Supabase offers: ${report.totals.supabaseOffers}`);
  console.log(
    `- duplicate offer_url groups: ${report.totals.duplicateOfferUrlGroups} (${report.totals.duplicateOfferUrlRows} offers)`,
  );
  console.log(
    `  - high confidence: ${report.totals.highConfidenceOfferUrlGroups}`,
  );
  console.log(`  - needs review: ${report.totals.reviewOfferUrlGroups}`);
  console.log(
    `- duplicate product name groups: ${report.totals.duplicateProductNameGroups} (${report.totals.duplicateProductNameRows} products)`,
  );
  console.log(
    `  - probable real duplicates: ${report.totals.probableProductDuplicateGroups}`,
  );
  console.log(`  - needs review: ${report.totals.productGroupsNeedingReview}`);
  console.log(
    `- duplicate product_id + store_id groups: ${report.totals.duplicateProductStoreGroups} (${report.totals.duplicateProductStoreRows} offers)`,
  );
  console.log(
    `  - high confidence: ${report.totals.highConfidenceProductStoreGroups}`,
  );
  console.log(`  - needs review: ${report.totals.reviewProductStoreGroups}`);
  console.log(
    `- future candidate offer rows to remove after review: ${report.totals.futureDeleteCandidateOffers}`,
  );
  console.log("- JSON: data/import/duplicate-cleanup-plan.json");
  console.log("- offer URL CSV: data/import/duplicate-offer-url-groups.csv");
  console.log("- product names CSV: data/import/duplicate-product-name-groups.csv");
  console.log(
    "- product/store CSV: data/import/duplicate-product-store-groups.csv",
  );
  console.log("- summary CSV: data/import/duplicate-cleanup-summary.csv");
}

function offerUrlGroupsCsv(rows: OfferUrlGroup[]) {
  const headers = [
    "duplicate_key",
    "offer_url",
    "count",
    "stores",
    "offer_ids",
    "product_ids",
    "product_slugs",
    "product_names",
    "prices",
    "currencies",
    "created_at_values",
    "updated_at_values",
    "last_checked_at_values",
    "keep_offer_id",
    "keep_product_id",
    "keep_reason",
    "future_delete_candidate_offer_ids",
    "confidence",
    "recommendation",
  ];

  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header as keyof OfferUrlGroup])),
  );
}

function productNameGroupsCsv(rows: ProductNameGroup[]) {
  const headers = [
    "duplicate_key",
    "name",
    "count",
    "product_ids",
    "slugs",
    "brands",
    "categories",
    "offer_counts_by_product",
    "stores_by_product",
    "created_at_values",
    "updated_at_values",
    "likely_classification",
    "reason",
    "suggested_keep_product_id",
    "suggested_keep_slug",
    "future_action",
  ];

  return toCsv(
    headers,
    rows.map((row) =>
      headers.map((header) => row[header as keyof ProductNameGroup]),
    ),
  );
}

function productStoreGroupsCsv(rows: ProductStoreGroup[]) {
  const headers = [
    "product_id",
    "product_slug",
    "product_name",
    "store_id",
    "store",
    "count",
    "offer_ids",
    "offer_urls",
    "prices",
    "created_at_values",
    "updated_at_values",
    "last_checked_at_values",
    "keep_offer_id",
    "keep_reason",
    "future_delete_candidate_offer_ids",
    "confidence",
    "recommendation",
  ];

  return toCsv(
    headers,
    rows.map((row) =>
      headers.map((header) => row[header as keyof ProductStoreGroup]),
    ),
  );
}

function summaryRows(report: CleanupPlanReport): SummaryRow[] {
  return [
    ["supabase_products", report.totals.supabaseProducts],
    ["supabase_offers", report.totals.supabaseOffers],
    ["duplicate_offer_url_groups", report.totals.duplicateOfferUrlGroups],
    ["duplicate_offer_url_rows", report.totals.duplicateOfferUrlRows],
    ["high_confidence_offer_url_groups", report.totals.highConfidenceOfferUrlGroups],
    ["review_offer_url_groups", report.totals.reviewOfferUrlGroups],
    ["duplicate_product_name_groups", report.totals.duplicateProductNameGroups],
    ["duplicate_product_name_rows", report.totals.duplicateProductNameRows],
    [
      "probable_product_duplicate_groups",
      report.totals.probableProductDuplicateGroups,
    ],
    ["product_groups_needing_review", report.totals.productGroupsNeedingReview],
    [
      "duplicate_product_store_groups",
      report.totals.duplicateProductStoreGroups,
    ],
    ["duplicate_product_store_rows", report.totals.duplicateProductStoreRows],
    [
      "high_confidence_product_store_groups",
      report.totals.highConfidenceProductStoreGroups,
    ],
    ["review_product_store_groups", report.totals.reviewProductStoreGroups],
    ["future_delete_candidate_offers", report.totals.futureDeleteCandidateOffers],
  ].map(([metric, value]) => ({
    metric: String(metric),
    value: String(value),
  }));
}

function summaryCsv(rows: SummaryRow[]) {
  return toCsv(
    ["metric", "value"],
    rows.map((row) => [row.metric, row.value]),
  );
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

    if (result.error) {
      throw {
        step: `fetch ${table}`,
        supabaseError: result.error,
      };
    }

    rows.push(...((result.data ?? []) as T[]));
    if ((result.data ?? []).length < pageSize) break;
  }

  return rows;
}

function toCsv(headers: string[], rows: unknown[][]) {
  return [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ].join("\n") + "\n";
}

function escapeCsvCell(value: unknown) {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function groupBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T[]>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key)?.push(item);
  }

  return map;
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function uniqueSorted(values: string[]) {
  return uniqueValues(values).sort((left, right) => left.localeCompare(right));
}

function joinUnique(values: string[]) {
  return uniqueSorted(values).join(" | ");
}

function joinValues(values: string[]) {
  return values.filter(Boolean).join(" | ");
}

function splitList(value: string) {
  return value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeUrl(value: string) {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function priceKey(value: string | number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return numeric.toFixed(2);
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function compareByCountThenKey<T extends { count: number; duplicate_key?: string }>(
  left: T,
  right: T,
) {
  const countDelta = right.count - left.count;
  if (countDelta !== 0) return countDelta;
  return (left.duplicate_key ?? "").localeCompare(right.duplicate_key ?? "");
}

main().catch((error) => {
  console.error("Error generando duplicate-cleanup-plan:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
