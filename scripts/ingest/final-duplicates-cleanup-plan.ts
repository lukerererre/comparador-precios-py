import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import { buildProductMatchIdentity } from "./normalize";
import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";
import type { CategorySlug, ProductMatchIdentity } from "./types";

type DuplicateCsvRow = {
  entity: "products" | "offers";
  duplicate_type: "name" | "offer_url" | "product_id_store_id" | string;
  key: string;
  count: string;
  examples: string;
};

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
  is_active: boolean;
  created_at: string | null;
  updated_at: string | null;
  last_checked_at: string | null;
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

type ProductContext = DbProduct & {
  brand_slug: string;
  brand_name: string;
  category_slug: string;
  category_name: string;
  offers: OfferContext[];
  identity: ProductMatchIdentity | null;
};

type OfferContext = DbOffer & {
  store_slug: string;
  store_name: string;
  product_slug: string;
  product_name: string;
};

type Classification =
  | "safe_auto_cleanup"
  | "needs_review"
  | "keep_as_variant";

type ClassifiedGroup = {
  entity: "products" | "offers";
  duplicate_type: string;
  duplicate_key: string;
  count_from_csv: number;
  current_count: number;
  classification: Classification;
  reason: string;
  suggested_action: string;
  keep_id: string;
  candidate_ids: string;
  touched_products: number;
  touched_offers: number;
  details: string;
};

type CleanupPlanReport = {
  generatedAt: string;
  readOnly: true;
  supabase: {
    projectHost: string;
    keyType: string;
  };
  inputs: {
    duplicateCsv: string;
  };
  totals: {
    groupsRead: number;
    safeAutoCleanup: number;
    needsReview: number;
    keepAsVariant: number;
    touchedProductsIfExecuted: number;
    touchedOffersIfExecuted: number;
    currentProducts: number;
    currentOffers: number;
  };
  groups: ClassifiedGroup[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const DUPLICATES_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-duplicates.csv");
const REPORT_JSON_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-plan.json",
);
const SUMMARY_CSV_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-plan-summary.csv",
);
const SAFE_CSV_PATH = path.join(REPORT_DIR, "final-duplicates-safe.csv");
const REVIEW_CSV_PATH = path.join(REPORT_DIR, "final-duplicates-review.csv");
const KEEP_CSV_PATH = path.join(REPORT_DIR, "final-duplicates-keep.csv");

async function main() {
  loadEnvironment();
  const supabase = getAdminClient();
  const [duplicates, db] = await Promise.all([
    readDuplicateCsv(),
    readSupabaseSnapshot(supabase),
  ]);
  const report = buildReport(duplicates, db);

  await writeReport(report);
  printReport(report);
}

async function readDuplicateCsv() {
  const raw = await readFile(DUPLICATES_CSV_PATH, "utf8");
  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertHeaders(index, ["entity", "duplicate_type", "key", "count", "examples"]);

  return rows.map((row): DuplicateCsvRow => ({
    entity: cell(row, index, "entity") as DuplicateCsvRow["entity"],
    duplicate_type: cell(row, index, "duplicate_type"),
    key: cell(row, index, "key"),
    count: cell(row, index, "count"),
    examples: cell(row, index, "examples"),
  }));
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
        "is_active",
        "created_at",
        "updated_at",
        "last_checked_at",
      ].join(", "),
    ),
    fetchAll<DbStore>(supabase, "stores", "id, slug, name"),
    fetchAll<DbBrand>(supabase, "brands", "id, slug, name"),
    fetchAll<DbCategory>(supabase, "categories", "id, slug, name"),
  ]);

  return { products, offers, stores, brands, categories };
}

function buildReport(
  duplicateRows: DuplicateCsvRow[],
  db: {
    products: DbProduct[];
    offers: DbOffer[];
    stores: DbStore[];
    brands: DbBrand[];
    categories: DbCategory[];
  },
): CleanupPlanReport {
  const contexts = buildContexts(db);
  const groups = duplicateRows.map((row) => classifyDuplicateRow(row, contexts));

  return {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    inputs: {
      duplicateCsv: "data/import/post-import-verify-duplicates.csv",
    },
    totals: {
      groupsRead: duplicateRows.length,
      safeAutoCleanup: groups.filter(
        (group) => group.classification === "safe_auto_cleanup",
      ).length,
      needsReview: groups.filter((group) => group.classification === "needs_review")
        .length,
      keepAsVariant: groups.filter(
        (group) => group.classification === "keep_as_variant",
      ).length,
      touchedProductsIfExecuted: sum(
        groups
          .filter((group) => group.classification === "safe_auto_cleanup")
          .map((group) => group.touched_products),
      ),
      touchedOffersIfExecuted: sum(
        groups
          .filter((group) => group.classification === "safe_auto_cleanup")
          .map((group) => group.touched_offers),
      ),
      currentProducts: db.products.length,
      currentOffers: db.offers.length,
    },
    groups,
  };
}

function buildContexts(db: {
  products: DbProduct[];
  offers: DbOffer[];
  stores: DbStore[];
  brands: DbBrand[];
  categories: DbCategory[];
}) {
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
  const offersByProductId = groupBy(
    offerContexts,
    (offer) => offer.product_id,
  );
  const productContexts = db.products.map((product): ProductContext => {
    const brand = brandById.get(product.brand_id);
    const category = categoryById.get(product.category_id);
    const offers = offersByProductId.get(product.id) ?? [];
    const categorySlug = category?.slug ?? "";
    const identity = isCategorySlug(categorySlug)
      ? buildProductMatchIdentity({
          name: productEvidenceText(product, offers),
          brandName: brand?.name ?? "",
          categorySlug,
        })
      : null;

    return {
      ...product,
      brand_slug: brand?.slug ?? "",
      brand_name: brand?.name ?? "",
      category_slug: categorySlug,
      category_name: category?.name ?? "",
      offers,
      identity,
    };
  });

  return {
    products: productContexts,
    offers: offerContexts,
    productById: new Map(productContexts.map((product) => [product.id, product])),
    offersByProductId,
  };
}

function classifyDuplicateRow(
  row: DuplicateCsvRow,
  contexts: ReturnType<typeof buildContexts>,
): ClassifiedGroup {
  if (row.entity === "offers" && row.duplicate_type === "offer_url") {
    return classifyOfferUrlGroup(row, contexts.offers);
  }

  if (row.entity === "offers" && row.duplicate_type === "product_id_store_id") {
    return classifyProductStoreGroup(row, contexts.offers);
  }

  if (row.entity === "products" && row.duplicate_type === "name") {
    return classifyProductNameGroup(row, contexts.products);
  }

  return {
    entity: row.entity,
    duplicate_type: row.duplicate_type,
    duplicate_key: row.key,
    count_from_csv: numberFromCsv(row.count),
    current_count: 0,
    classification: "needs_review",
    reason: "duplicate_type_not_supported_by_final_cleanup_plan",
    suggested_action: "manual_review",
    keep_id: "",
    candidate_ids: "",
    touched_products: 0,
    touched_offers: 0,
    details: row.examples,
  };
}

function classifyOfferUrlGroup(
  row: DuplicateCsvRow,
  offers: OfferContext[],
): ClassifiedGroup {
  const matching = offers.filter(
    (offer) => normalizeUrl(offer.offer_url) === normalizeUrl(row.key),
  );
  const sorted = sortOffersForKeep(matching);
  const keep = sorted[0];
  const details = offerDetails(sorted);

  if (matching.length < 2) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "needs_review",
      reason: "csv_group_no_longer_has_current_duplicate_offers",
      suggestedAction: "regenerate_post_import_verify_before_cleanup",
      details,
    });
  }

  const sameStore = uniqueValues(matching.map((offer) => offer.store_id)).length === 1;
  const sameProduct =
    uniqueValues(matching.map((offer) => offer.product_id)).length === 1;
  const samePrice = pricesEquivalent(matching);

  if (sameStore && sameProduct && samePrice) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "safe_auto_cleanup",
      reason: "same_offer_url_same_store_same_product_same_price",
      suggestedAction: "keep_best_offer_delete_duplicate_offer_rows",
      keepId: keep.id,
      candidateIds: sorted.slice(1).map((offer) => offer.id),
      touchedOffers: sorted.length - 1,
      details,
    });
  }

  return baseGroup(row, {
    currentCount: matching.length,
    classification: "needs_review",
    reason: [
      !sameStore ? "store_conflict" : "",
      !sameProduct ? "product_conflict" : "",
      !samePrice ? "price_conflict" : "",
    ]
      .filter(Boolean)
      .join("; "),
    suggestedAction: "manual_review_before_offer_cleanup",
    keepId: keep?.id ?? "",
    details,
  });
}

function classifyProductStoreGroup(
  row: DuplicateCsvRow,
  offers: OfferContext[],
): ClassifiedGroup {
  const [productId, storeId] = row.key.split("|");
  const matching = offers.filter(
    (offer) => offer.product_id === productId && offer.store_id === storeId,
  );
  const sorted = sortOffersForKeep(matching);
  const keep = sorted[0];
  const details = offerDetails(sorted);

  if (matching.length < 2) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "needs_review",
      reason: "csv_group_no_longer_has_current_product_store_duplicate",
      suggestedAction: "regenerate_post_import_verify_before_cleanup",
      details,
    });
  }

  const samePrice = pricesEquivalent(matching);
  const sameOrAlmostUrl = urlsSameOrAlmostSame(matching.map((offer) => offer.offer_url));

  if (samePrice && sameOrAlmostUrl) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "safe_auto_cleanup",
      reason: "same_product_same_store_same_or_near_url_same_price",
      suggestedAction: "keep_best_offer_delete_duplicate_offer_rows",
      keepId: keep.id,
      candidateIds: sorted.slice(1).map((offer) => offer.id),
      touchedOffers: sorted.length - 1,
      details,
    });
  }

  return baseGroup(row, {
    currentCount: matching.length,
    classification: "needs_review",
    reason: [
      !samePrice ? "price_conflict" : "",
      !sameOrAlmostUrl ? "different_offer_urls" : "",
    ]
      .filter(Boolean)
      .join("; "),
    suggestedAction: "manual_review_before_offer_cleanup",
    keepId: keep?.id ?? "",
    details,
  });
}

function classifyProductNameGroup(
  row: DuplicateCsvRow,
  products: ProductContext[],
): ClassifiedGroup {
  const matching = products.filter(
    (product) => normalizeKey(product.name) === normalizeKey(row.key),
  );
  const sorted = sortProductsForKeep(matching);
  const keep = sorted[0];
  const details = productDetails(sorted);

  if (matching.length < 2) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "needs_review",
      reason: "csv_group_no_longer_has_current_product_name_duplicate",
      suggestedAction: "regenerate_post_import_verify_before_cleanup",
      details,
    });
  }

  const missingIdentity = matching.some((product) => !product.identity);
  const sameBrand =
    uniqueValues(matching.map((product) => product.brand_slug)).length === 1;
  const sameCategory =
    uniqueValues(matching.map((product) => product.category_slug)).length === 1;
  const sameExactIdentity =
    !missingIdentity &&
    uniqueValues(
      matching.map((product) => product.identity?.exactKey ?? ""),
    ).length === 1;
  const sameVariantIdentity =
    !missingIdentity &&
    uniqueValues(
      matching.map((product) => product.identity?.variantKey ?? ""),
    ).length === 1;
  const variantDifferences = productVariantDifferences(matching);
  const offerConflict = hasProductOfferConflict(matching);
  const productsWithOffers = matching.filter((product) => product.offers.length > 0);

  if (
    sameBrand &&
    sameCategory &&
    sameExactIdentity &&
    !offerConflict &&
    productsWithOffers.length <= 1
  ) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "safe_auto_cleanup",
      reason:
        "same_name_brand_category_exact_identity_and_only_one_product_has_offers",
      suggestedAction: "keep_product_with_offers_or_newest_delete_empty_duplicates",
      keepId: keep.id,
      candidateIds: sorted.slice(1).map((product) => product.id),
      touchedProducts: sorted.length - 1,
      details,
    });
  }

  if (sameBrand && sameCategory && sameVariantIdentity && variantDifferences.length > 0) {
    return baseGroup(row, {
      currentCount: matching.length,
      classification: "keep_as_variant",
      reason: `variant_signals_detected:${variantDifferences.join("+")}`,
      suggestedAction: "keep_products_separate_as_variants",
      keepId: keep?.id ?? "",
      details,
    });
  }

  const reasonParts = [
    !sameBrand ? "brand_conflict" : "",
    !sameCategory ? "category_conflict" : "",
    missingIdentity ? "missing_identity" : "",
    !sameExactIdentity ? "identity_not_exact" : "",
    offerConflict ? "offer_conflict" : "",
    productsWithOffers.length > 1 ? "multiple_products_have_offers" : "",
  ].filter(Boolean);

  return baseGroup(row, {
    currentCount: matching.length,
    classification: "needs_review",
    reason: reasonParts.join("; ") || "insufficient_evidence_for_safe_cleanup",
    suggestedAction: "manual_review_before_product_cleanup",
    keepId: keep?.id ?? "",
    details,
  });
}

function baseGroup(
  row: DuplicateCsvRow,
  values: {
    currentCount: number;
    classification: Classification;
    reason: string;
    suggestedAction: string;
    keepId?: string;
    candidateIds?: string[];
    touchedProducts?: number;
    touchedOffers?: number;
    details: string;
  },
): ClassifiedGroup {
  return {
    entity: row.entity,
    duplicate_type: row.duplicate_type,
    duplicate_key: row.key,
    count_from_csv: numberFromCsv(row.count),
    current_count: values.currentCount,
    classification: values.classification,
    reason: values.reason,
    suggested_action: values.suggestedAction,
    keep_id: values.keepId ?? "",
    candidate_ids: (values.candidateIds ?? []).join(" | "),
    touched_products: values.touchedProducts ?? 0,
    touched_offers: values.touchedOffers ?? 0,
    details: values.details,
  };
}

function productEvidenceText(product: DbProduct, offers: OfferContext[]) {
  return [
    product.name,
    product.slug,
    ...offers.flatMap((offer) => [offer.offer_url, offer.product_name]),
  ].join(" ");
}

function productVariantDifferences(products: ProductContext[]) {
  const keys = [
    ["model", (identity: ProductMatchIdentity) => identity.modelKey],
    ["color", (identity: ProductMatchIdentity) => identity.colors.join("+")],
    ["storage", (identity: ProductMatchIdentity) => identity.storage.join("+")],
    ["ram", (identity: ProductMatchIdentity) => identity.ram.join("+")],
    ["connectivity", (identity: ProductMatchIdentity) => identity.connectivity.join("+")],
    ["sim", (identity: ProductMatchIdentity) => identity.sim.join("+")],
    ["accessory", (identity: ProductMatchIdentity) => identity.accessorySpecs.join("+")],
  ] as const;
  const identities = products
    .map((product) => product.identity)
    .filter((identity): identity is ProductMatchIdentity => Boolean(identity));

  return keys
    .filter(([, getValue]) => {
      const values = uniqueValues(identities.map((identity) => getValue(identity)));
      return values.length > 1;
    })
    .map(([key]) => key);
}

function hasProductOfferConflict(products: ProductContext[]) {
  const offers = products.flatMap((product) => product.offers);
  const byStore = groupBy(offers, (offer) => offer.store_id);

  for (const rows of byStore.values()) {
    if (rows.length <= 1) continue;
    const sameUrl = urlsSameOrAlmostSame(rows.map((offer) => offer.offer_url));
    const samePrice = pricesEquivalent(rows);
    if (!sameUrl || !samePrice) return true;
  }

  return false;
}

function pricesEquivalent(offers: OfferContext[]) {
  const prices = uniqueValues(
    offers.map((offer) => `${priceKey(offer.price)}:${offer.currency}`),
  );
  return prices.length <= 1;
}

function urlsSameOrAlmostSame(urls: string[]) {
  const normalized = uniqueValues(urls.map(normalizeUrl));
  if (normalized.length <= 1) return true;

  const fingerprints = uniqueValues(urls.map(urlFingerprint));
  if (fingerprints.length <= 1) return true;

  const [first, ...rest] = urls.map(urlSlugTokens);
  return rest.every((tokens) => jaccard(first, tokens) >= 0.82);
}

function urlFingerprint(value: string) {
  return normalizeUrl(value)
    .replace(/https?:\/\//g, "")
    .replace(/\?.*$/g, "")
    .replace(/\/\d{4,}\//g, "/")
    .replace(/\b\d{4,}\b/g, "")
    .replace(/\b\d+-\d+\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function urlSlugTokens(value: string) {
  return new Set(
    normalizeUrl(value)
      .split(/[/?#]/)
      .at(-1)
      ?.split(/[^a-z0-9]+/)
      .filter((token) => token.length > 2 && !/^\d+$/.test(token)) ?? [],
  );
}

function jaccard(left: Set<string>, right: Set<string>) {
  if (left.size === 0 && right.size === 0) return 1;
  const intersection = Array.from(left).filter((item) => right.has(item)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
}

function sortOffersForKeep(offers: OfferContext[]) {
  return [...offers].sort((left, right) => {
    const activeDelta = Number(right.is_active) - Number(left.is_active);
    if (activeDelta !== 0) return activeDelta;
    const timeDelta = bestOfferTime(right) - bestOfferTime(left);
    if (timeDelta !== 0) return timeDelta;
    return left.id.localeCompare(right.id);
  });
}

function sortProductsForKeep(products: ProductContext[]) {
  return [...products].sort((left, right) => {
    const offerDelta = right.offers.length - left.offers.length;
    if (offerDelta !== 0) return offerDelta;
    const timeDelta = bestProductTime(right) - bestProductTime(left);
    if (timeDelta !== 0) return timeDelta;
    return left.slug.localeCompare(right.slug);
  });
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

function productDetails(products: ProductContext[]) {
  return JSON.stringify(
    products.map((product) => ({
      id: product.id,
      slug: product.slug,
      name: product.name,
      brand: product.brand_slug,
      category: product.category_slug,
      offers: product.offers.map((offer) => ({
        id: offer.id,
        store: offer.store_slug,
        price: priceKey(offer.price),
        currency: offer.currency,
        url: offer.offer_url,
      })),
      identity: product.identity
        ? {
            modelKey: product.identity.modelKey,
            color: product.identity.colors,
            storage: product.identity.storage,
            ram: product.identity.ram,
            connectivity: product.identity.connectivity,
            sim: product.identity.sim,
            accessorySpecs: product.identity.accessorySpecs,
          }
        : null,
    })),
  );
}

function offerDetails(offers: OfferContext[]) {
  return JSON.stringify(
    offers.map((offer) => ({
      id: offer.id,
      product_id: offer.product_id,
      product_slug: offer.product_slug,
      product_name: offer.product_name,
      store: offer.store_slug,
      price: priceKey(offer.price),
      currency: offer.currency,
      offer_url: offer.offer_url,
      updated_at: offer.updated_at,
      last_checked_at: offer.last_checked_at,
    })),
  );
}

async function writeReport(report: CleanupPlanReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(SUMMARY_CSV_PATH, summaryCsv(report)),
    writeFile(
      SAFE_CSV_PATH,
      groupsCsv(
        report.groups.filter(
          (group) => group.classification === "safe_auto_cleanup",
        ),
      ),
    ),
    writeFile(
      REVIEW_CSV_PATH,
      groupsCsv(
        report.groups.filter((group) => group.classification === "needs_review"),
      ),
    ),
    writeFile(
      KEEP_CSV_PATH,
      groupsCsv(
        report.groups.filter((group) => group.classification === "keep_as_variant"),
      ),
    ),
  ]);
}

function printReport(report: CleanupPlanReport) {
  console.log("Final duplicates cleanup plan (read-only)");
  console.log(`- grupos leidos: ${report.totals.groupsRead}`);
  console.log(`- safe_auto_cleanup: ${report.totals.safeAutoCleanup}`);
  console.log(`- needs_review: ${report.totals.needsReview}`);
  console.log(`- keep_as_variant: ${report.totals.keepAsVariant}`);
  console.log(
    `- productos que se tocarian si se ejecutara: ${report.totals.touchedProductsIfExecuted}`,
  );
  console.log(
    `- ofertas que se tocarian si se ejecutara: ${report.totals.touchedOffersIfExecuted}`,
  );
  console.log("- JSON: data/import/final-duplicates-cleanup-plan.json");
  console.log(
    "- summary CSV: data/import/final-duplicates-cleanup-plan-summary.csv",
  );
  console.log("- safe CSV: data/import/final-duplicates-safe.csv");
  console.log("- review CSV: data/import/final-duplicates-review.csv");
  console.log("- keep CSV: data/import/final-duplicates-keep.csv");
}

function summaryCsv(report: CleanupPlanReport) {
  const rows = [
    ["groups_read", report.totals.groupsRead],
    ["safe_auto_cleanup", report.totals.safeAutoCleanup],
    ["needs_review", report.totals.needsReview],
    ["keep_as_variant", report.totals.keepAsVariant],
    ["touched_products_if_executed", report.totals.touchedProductsIfExecuted],
    ["touched_offers_if_executed", report.totals.touchedOffersIfExecuted],
    ["current_products", report.totals.currentProducts],
    ["current_offers", report.totals.currentOffers],
  ];

  return toCsv(["metric", "value"], rows);
}

function groupsCsv(groups: ClassifiedGroup[]) {
  const headers = [
    "entity",
    "duplicate_type",
    "duplicate_key",
    "count_from_csv",
    "current_count",
    "classification",
    "reason",
    "suggested_action",
    "keep_id",
    "candidate_ids",
    "touched_products",
    "touched_offers",
    "details",
  ];

  return toCsv(
    headers,
    groups.map((group) =>
      headers.map((header) => group[header as keyof ClassifiedGroup]),
    ),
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

function parseCsv(value: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cellValue = "";
  let quoted = false;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    const next = value[index + 1];

    if (quoted && char === '"' && next === '"') {
      cellValue += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      quoted = !quoted;
      continue;
    }

    if (!quoted && char === ",") {
      row.push(cellValue);
      cellValue = "";
      continue;
    }

    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cellValue);
      if (row.some((item) => item.length > 0)) rows.push(row);
      row = [];
      cellValue = "";
      continue;
    }

    cellValue += char;
  }

  row.push(cellValue);
  if (row.some((item) => item.length > 0)) rows.push(row);
  return rows;
}

function indexHeaders(headers: string[]) {
  return new Map(headers.map((header, index) => [header, index]));
}

function assertHeaders(index: Map<string, number>, required: string[]) {
  const missing = required.filter((header) => !index.has(header));
  if (missing.length > 0) {
    throw new Error(`Faltan columnas requeridas: ${missing.join(", ")}`);
  }
}

function cell(row: string[], index: Map<string, number>, header: string) {
  const position = index.get(header);
  return position === undefined ? "" : (row[position] ?? "");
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

function normalizeUrl(value: string) {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function numberFromCsv(value: string) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
}

function priceKey(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "missing";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return numeric.toFixed(2);
}

function dateValue(value: string | null | undefined) {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function isCategorySlug(value: string): value is CategorySlug {
  return [
    "celulares",
    "notebooks",
    "auriculares",
    "smartwatches",
    "consolas",
    "tablets",
    "accesorios",
  ].includes(value);
}

main().catch((error) => {
  console.error("Error generando final-duplicates-cleanup-plan:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
