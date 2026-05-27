import { mkdir, readFile, writeFile } from "node:fs/promises";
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
  created_at?: string;
};

type DbOffer = {
  id: string;
  product_id: string;
  store_id: string;
  price: string | number;
  currency: string;
  offer_url: string;
  source_type: string;
  is_active: boolean;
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

type LocalProduct = {
  preview_product_key: string;
  slug: string;
  name: string;
  brand_slug: string;
  brand_name: string;
  category_slug: string;
  source: string;
  offer_count: string;
  stores: string;
  status: string;
  action: string;
  issues: string;
};

type LocalOffer = {
  preview_product_key: string;
  product_slug: string;
  store_slug: string;
  product_name: string;
  price: string;
  currency: string;
  offer_url: string;
  source_type: string;
  availability: string;
  association_reason: string;
  status: string;
  action: string;
  issues: string;
};

type DeletedDuplicateOffer = {
  offer_url: string;
  action: string;
};

type ProductVerificationRow = {
  scope: "last_batch" | "supabase_only";
  preview_product_key: string;
  local_slug: string;
  local_name: string;
  local_status: string;
  exists_in_supabase: string;
  supabase_id: string;
  supabase_slug: string;
  supabase_name: string;
  local_brand_slug: string;
  supabase_brand_slug: string;
  local_category_slug: string;
  supabase_category_slug: string;
  current_offer_count: string;
  verification_status: string;
  issues: string;
};

type OfferVerificationRow = {
  scope: "last_batch" | "supabase_only";
  preview_product_key: string;
  local_product_slug: string;
  local_store_slug: string;
  local_offer_url: string;
  local_price: string;
  local_currency: string;
  exists_in_supabase: string;
  supabase_offer_id: string;
  supabase_product_slug: string;
  supabase_store_slug: string;
  supabase_offer_url: string;
  supabase_price: string;
  supabase_currency: string;
  supabase_source_type: string;
  supabase_is_active: string;
  verification_status: string;
  issues: string;
};

type StoreSummaryRow = {
  store_slug: string;
  supabase_offers: number;
  last_batch_offers: number;
  last_batch_offers_found: number;
  last_batch_offers_missing: number;
  last_batch_offers_missing_raw: number;
  last_batch_offers_missing_ignored_deleted_duplicates: number;
  last_batch_offers_missing_real: number;
  supabase_offers_not_in_last_batch: number;
};

type DuplicateRow = {
  entity: "products" | "offers";
  duplicate_type: "slug" | "name" | "offer_url" | "product_id_store_id" | "product_id_store_id_offer_url";
  key: string;
  count: number;
  examples: string;
};

type IssueRow = {
  severity: "warning" | "error";
  code: string;
  message: string;
  product_slug: string;
  offer_url: string;
};

type VerificationReport = {
  generatedAt: string;
  readOnly: true;
  supabase: {
    projectHost: string;
    keyType: string;
  };
  inputs: {
    localProducts: string;
    localOffers: string;
    deletedDuplicateOffers: string;
  };
  totals: {
    supabaseProducts: number;
    supabaseOffers: number;
    localProductsRead: number;
    localProductsReady: number;
    localProductsFound: number;
    localProductsMissing: number;
    supabaseProductsNotInLastBatch: number;
    localOffersRead: number;
    localOffersReady: number;
    localOffersFound: number;
    localOffersMissing: number;
    localOffersMissingRaw: number;
    localOffersMissingIgnoredDeletedDuplicates: number;
    localOffersMissingReal: number;
    supabaseOffersNotInLastBatch: number;
    productsWithoutOffers: number;
    orphanOffers: number;
    duplicateGroups: number;
    issues: number;
  };
  storeSummary: StoreSummaryRow[];
  products: ProductVerificationRow[];
  offers: OfferVerificationRow[];
  duplicates: DuplicateRow[];
  issues: IssueRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const LOCAL_PRODUCTS_PATH = path.join(REPORT_DIR, "safe-import-apply-products.csv");
const LOCAL_OFFERS_PATH = path.join(REPORT_DIR, "safe-import-apply-offers.csv");
const DELETED_DUPLICATE_OFFERS_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-deleted-offers.csv",
);
const REPORT_JSON_PATH = path.join(REPORT_DIR, "post-import-verify-report.json");
const SUMMARY_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-summary.csv");
const PRODUCTS_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-products.csv");
const OFFERS_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-offers.csv");
const STORES_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-stores.csv");
const DUPLICATES_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-duplicates.csv");
const ISSUES_CSV_PATH = path.join(REPORT_DIR, "post-import-verify-issues.csv");

async function main() {
  loadEnvironment();
  const supabase = getAdminClient();
  const [localProducts, localOffers, db] = await Promise.all([
    readLocalProducts(),
    readLocalOffers(),
    readSupabaseSnapshot(supabase),
  ]);
  const deletedDuplicateOffers = await readDeletedDuplicateOffers();
  const report = buildReport({
    localProducts,
    localOffers,
    deletedDuplicateOffers,
    db,
  });
  await writeReport(report);
  printReport(report);
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [products, offers, stores, brands, categories] = await Promise.all([
    fetchAll<DbProduct>(supabase, "products", "id, slug, name, brand_id, category_id, created_at"),
    fetchAll<DbOffer>(
      supabase,
      "offers",
      "id, product_id, store_id, price, currency, offer_url, source_type, is_active, last_checked_at",
    ),
    fetchAll<DbStore>(supabase, "stores", "id, slug, name"),
    fetchAll<DbBrand>(supabase, "brands", "id, slug, name"),
    fetchAll<DbCategory>(supabase, "categories", "id, slug, name"),
  ]);
  return { products, offers, stores, brands, categories };
}

async function readLocalProducts() {
  const raw = await readFile(LOCAL_PRODUCTS_PATH, "utf8");
  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertHeaders(index, [
    "preview_product_key",
    "slug",
    "name",
    "brand_slug",
    "brand_name",
    "category_slug",
    "source",
    "offer_count",
    "stores",
    "status",
    "action",
    "issues",
  ], LOCAL_PRODUCTS_PATH);
  return rows.map((row): LocalProduct => ({
    preview_product_key: cell(row, index, "preview_product_key"),
    slug: cell(row, index, "slug"),
    name: cell(row, index, "name"),
    brand_slug: cell(row, index, "brand_slug"),
    brand_name: cell(row, index, "brand_name"),
    category_slug: cell(row, index, "category_slug"),
    source: cell(row, index, "source"),
    offer_count: cell(row, index, "offer_count"),
    stores: cell(row, index, "stores"),
    status: cell(row, index, "status"),
    action: cell(row, index, "action"),
    issues: cell(row, index, "issues"),
  }));
}

async function readLocalOffers() {
  const raw = await readFile(LOCAL_OFFERS_PATH, "utf8");
  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertHeaders(index, [
    "preview_product_key",
    "product_slug",
    "store_slug",
    "product_name",
    "price",
    "currency",
    "offer_url",
    "source_type",
    "availability",
    "association_reason",
    "status",
    "action",
    "issues",
  ], LOCAL_OFFERS_PATH);
  return rows.map((row): LocalOffer => ({
    preview_product_key: cell(row, index, "preview_product_key"),
    product_slug: cell(row, index, "product_slug"),
    store_slug: cell(row, index, "store_slug"),
    product_name: cell(row, index, "product_name"),
    price: cell(row, index, "price"),
    currency: cell(row, index, "currency"),
    offer_url: cell(row, index, "offer_url"),
    source_type: cell(row, index, "source_type"),
    availability: cell(row, index, "availability"),
    association_reason: cell(row, index, "association_reason"),
    status: cell(row, index, "status"),
    action: cell(row, index, "action"),
    issues: cell(row, index, "issues"),
  }));
}

async function readDeletedDuplicateOffers() {
  let raw: string;
  try {
    raw = await readFile(DELETED_DUPLICATE_OFFERS_PATH, "utf8");
  } catch (error) {
    if (isMissingFileError(error)) return [];
    throw error;
  }

  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertHeaders(index, ["offer_url", "action"], DELETED_DUPLICATE_OFFERS_PATH);

  return rows
    .map((row): DeletedDuplicateOffer => ({
      offer_url: cell(row, index, "offer_url"),
      action: cell(row, index, "action"),
    }))
    .filter((offer) => offer.action === "deleted" && offer.offer_url);
}

function buildReport({
  localProducts,
  localOffers,
  deletedDuplicateOffers,
  db,
}: {
  localProducts: LocalProduct[];
  localOffers: LocalOffer[];
  deletedDuplicateOffers: DeletedDuplicateOffer[];
  db: Awaited<ReturnType<typeof readSupabaseSnapshot>>;
}): VerificationReport {
  const brandById = new Map(db.brands.map((brand) => [brand.id, brand]));
  const categoryById = new Map(db.categories.map((category) => [category.id, category]));
  const storeById = new Map(db.stores.map((store) => [store.id, store]));
  const productById = new Map(db.products.map((product) => [product.id, product]));
  const productBySlug = new Map(db.products.map((product) => [product.slug, product]));
  const offerByLocalKey = new Map(
    db.offers.map((offer) => {
      const product = productById.get(offer.product_id);
      const store = storeById.get(offer.store_id);
      return [
        offerCompositeKey(product?.slug ?? "", store?.slug ?? "", offer.offer_url),
        offer,
      ];
    }),
  );
  const localReadyProducts = localProducts.filter((product) => product.status === "ready");
  const localReadyOffers = localOffers.filter((offer) => offer.status === "ready");
  const localProductSlugSet = new Set(localReadyProducts.map((product) => product.slug));
  const localOfferKeySet = new Set(
    localReadyOffers.map((offer) =>
      offerCompositeKey(offer.product_slug, offer.store_slug, offer.offer_url),
    ),
  );
  const deletedDuplicateOfferUrlSet = new Set(
    deletedDuplicateOffers.map((offer) => normalizeUrl(offer.offer_url)),
  );
  const offerCountByProductId = countValues(db.offers.map((offer) => offer.product_id));
  const issues: IssueRow[] = [];
  const productRows = buildProductRows({
    localProducts: localReadyProducts,
    dbProducts: db.products,
    productBySlug,
    brandById,
    categoryById,
    offerCountByProductId,
    localProductSlugSet,
    issues,
  });
  const offerRows = buildOfferRows({
    localOffers: localReadyOffers,
    dbOffers: db.offers,
    offerByLocalKey,
    productById,
    storeById,
    localOfferKeySet,
    deletedDuplicateOfferUrlSet,
    issues,
  });
  addIntegrityIssues({ db, productById, storeById, issues });
  const duplicates = buildDuplicateRows({ db, productById, storeById });
  const storeSummary = buildStoreSummary({
    dbOffers: db.offers,
    localOffers: localReadyOffers,
    offerRows,
    storeById,
  });
  const productsWithoutOffers = db.products.filter(
    (product) => (offerCountByProductId.get(product.id) ?? 0) === 0,
  ).length;
  const orphanOffers = db.offers.filter(
    (offer) => !productById.has(offer.product_id) || !storeById.has(offer.store_id),
  ).length;
  const localProductsFound = productRows.filter(
    (row) => row.scope === "last_batch" && row.exists_in_supabase === "true",
  ).length;
  const localOffersFound = offerRows.filter(
    (row) => row.scope === "last_batch" && row.exists_in_supabase === "true",
  ).length;
  const localOffersMissingRaw = offerRows.filter(
    (row) => row.scope === "last_batch" && row.exists_in_supabase === "false",
  ).length;
  const localOffersMissingIgnoredDeletedDuplicates = offerRows.filter(
    (row) =>
      row.scope === "last_batch" &&
      row.verification_status === "expected_deleted_duplicate",
  ).length;
  const localOffersMissingReal =
    localOffersMissingRaw - localOffersMissingIgnoredDeletedDuplicates;
  const summary = getSupabaseEnvironmentSummary();

  return {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    supabase: {
      projectHost: summary.projectHost,
      keyType: summary.serviceKeyType,
    },
    inputs: {
      localProducts: path.relative(process.cwd(), LOCAL_PRODUCTS_PATH),
      localOffers: path.relative(process.cwd(), LOCAL_OFFERS_PATH),
      deletedDuplicateOffers: path.relative(
        process.cwd(),
        DELETED_DUPLICATE_OFFERS_PATH,
      ),
    },
    totals: {
      supabaseProducts: db.products.length,
      supabaseOffers: db.offers.length,
      localProductsRead: localProducts.length,
      localProductsReady: localReadyProducts.length,
      localProductsFound,
      localProductsMissing: localReadyProducts.length - localProductsFound,
      supabaseProductsNotInLastBatch: db.products.filter(
        (product) => !localProductSlugSet.has(product.slug),
      ).length,
      localOffersRead: localOffers.length,
      localOffersReady: localReadyOffers.length,
      localOffersFound,
      localOffersMissing: localOffersMissingReal,
      localOffersMissingRaw,
      localOffersMissingIgnoredDeletedDuplicates,
      localOffersMissingReal,
      supabaseOffersNotInLastBatch: db.offers.filter((offer) => {
        const product = productById.get(offer.product_id);
        const store = storeById.get(offer.store_id);
        return !localOfferKeySet.has(
          offerCompositeKey(product?.slug ?? "", store?.slug ?? "", offer.offer_url),
        );
      }).length,
      productsWithoutOffers,
      orphanOffers,
      duplicateGroups: duplicates.length,
      issues: issues.length,
    },
    storeSummary,
    products: productRows,
    offers: offerRows,
    duplicates,
    issues,
  };
}

function buildProductRows({
  localProducts,
  dbProducts,
  productBySlug,
  brandById,
  categoryById,
  offerCountByProductId,
  localProductSlugSet,
  issues,
}: {
  localProducts: LocalProduct[];
  dbProducts: DbProduct[];
  productBySlug: Map<string, DbProduct>;
  brandById: Map<string, DbBrand>;
  categoryById: Map<string, DbCategory>;
  offerCountByProductId: Map<string, number>;
  localProductSlugSet: Set<string>;
  issues: IssueRow[];
}) {
  const rows: ProductVerificationRow[] = [];
  for (const local of localProducts) {
    const remote = productBySlug.get(local.slug);
    const remoteBrand = remote ? brandById.get(remote.brand_id) : undefined;
    const remoteCategory = remote ? categoryById.get(remote.category_id) : undefined;
    const rowIssues: string[] = [];
    if (!remote) rowIssues.push("missing_product_in_supabase");
    if (remote && local.name && remote.name !== local.name) rowIssues.push("name_mismatch");
    if (remoteBrand && local.brand_slug && remoteBrand.slug !== local.brand_slug) {
      rowIssues.push("brand_mismatch");
    }
    if (
      remoteCategory &&
      local.category_slug &&
      remoteCategory.slug !== local.category_slug
    ) {
      rowIssues.push("category_mismatch");
    }
    pushIssues(issues, rowIssues, local.slug, "");
    rows.push({
      scope: "last_batch",
      preview_product_key: local.preview_product_key,
      local_slug: local.slug,
      local_name: local.name,
      local_status: local.status,
      exists_in_supabase: String(Boolean(remote)),
      supabase_id: remote?.id ?? "",
      supabase_slug: remote?.slug ?? "",
      supabase_name: remote?.name ?? "",
      local_brand_slug: local.brand_slug,
      supabase_brand_slug: remoteBrand?.slug ?? "",
      local_category_slug: local.category_slug,
      supabase_category_slug: remoteCategory?.slug ?? "",
      current_offer_count: String(remote ? (offerCountByProductId.get(remote.id) ?? 0) : 0),
      verification_status: rowIssues.length === 0 ? "ok" : "issue",
      issues: rowIssues.join("|"),
    });
  }

  for (const remote of dbProducts) {
    if (localProductSlugSet.has(remote.slug)) continue;
    const remoteBrand = brandById.get(remote.brand_id);
    const remoteCategory = categoryById.get(remote.category_id);
    rows.push({
      scope: "supabase_only",
      preview_product_key: "",
      local_slug: "",
      local_name: "",
      local_status: "",
      exists_in_supabase: "true",
      supabase_id: remote.id,
      supabase_slug: remote.slug,
      supabase_name: remote.name,
      local_brand_slug: "",
      supabase_brand_slug: remoteBrand?.slug ?? "",
      local_category_slug: "",
      supabase_category_slug: remoteCategory?.slug ?? "",
      current_offer_count: String(offerCountByProductId.get(remote.id) ?? 0),
      verification_status: (offerCountByProductId.get(remote.id) ?? 0) === 0 ? "no_offers" : "not_in_last_batch",
      issues: (offerCountByProductId.get(remote.id) ?? 0) === 0 ? "product_without_offers" : "",
    });
  }
  return rows.sort((left, right) => left.scope.localeCompare(right.scope) || (left.local_slug || left.supabase_slug).localeCompare(right.local_slug || right.supabase_slug));
}

function buildOfferRows({
  localOffers,
  dbOffers,
  offerByLocalKey,
  productById,
  storeById,
  localOfferKeySet,
  deletedDuplicateOfferUrlSet,
  issues,
}: {
  localOffers: LocalOffer[];
  dbOffers: DbOffer[];
  offerByLocalKey: Map<string, DbOffer>;
  productById: Map<string, DbProduct>;
  storeById: Map<string, DbStore>;
  localOfferKeySet: Set<string>;
  deletedDuplicateOfferUrlSet: Set<string>;
  issues: IssueRow[];
}) {
  const rows: OfferVerificationRow[] = [];
  for (const local of localOffers) {
    const key = offerCompositeKey(local.product_slug, local.store_slug, local.offer_url);
    const remote = offerByLocalKey.get(key);
    const rowIssues: string[] = [];
    const expectedDeletedDuplicate =
      !remote && deletedDuplicateOfferUrlSet.has(normalizeUrl(local.offer_url));
    if (!remote && !expectedDeletedDuplicate) {
      rowIssues.push("missing_offer_in_supabase");
    }
    if (remote && !samePrice(local.price, remote.price)) rowIssues.push("price_mismatch");
    if (remote && local.currency && remote.currency !== local.currency) rowIssues.push("currency_mismatch");
    pushIssues(issues, rowIssues, local.product_slug, local.offer_url);
    const verificationStatus =
      rowIssues.length > 0
        ? "issue"
        : expectedDeletedDuplicate
          ? "expected_deleted_duplicate"
          : "ok";
    rows.push({
      scope: "last_batch",
      preview_product_key: local.preview_product_key,
      local_product_slug: local.product_slug,
      local_store_slug: local.store_slug,
      local_offer_url: local.offer_url,
      local_price: local.price,
      local_currency: local.currency,
      exists_in_supabase: String(Boolean(remote)),
      supabase_offer_id: remote?.id ?? "",
      supabase_product_slug: local.product_slug,
      supabase_store_slug: local.store_slug,
      supabase_offer_url: remote?.offer_url ?? "",
      supabase_price: remote ? String(remote.price) : "",
      supabase_currency: remote?.currency ?? "",
      supabase_source_type: remote?.source_type ?? "",
      supabase_is_active: remote ? String(remote.is_active) : "",
      verification_status: verificationStatus,
      issues: expectedDeletedDuplicate
        ? "ignored_deleted_duplicate"
        : rowIssues.join("|"),
    });
  }

  for (const remote of dbOffers) {
    const product = productById.get(remote.product_id);
    const store = storeById.get(remote.store_id);
    const key = offerCompositeKey(product?.slug ?? "", store?.slug ?? "", remote.offer_url);
    if (localOfferKeySet.has(key)) continue;
    rows.push({
      scope: "supabase_only",
      preview_product_key: "",
      local_product_slug: "",
      local_store_slug: "",
      local_offer_url: "",
      local_price: "",
      local_currency: "",
      exists_in_supabase: "true",
      supabase_offer_id: remote.id,
      supabase_product_slug: product?.slug ?? "",
      supabase_store_slug: store?.slug ?? "",
      supabase_offer_url: remote.offer_url,
      supabase_price: String(remote.price),
      supabase_currency: remote.currency,
      supabase_source_type: remote.source_type,
      supabase_is_active: String(remote.is_active),
      verification_status: "not_in_last_batch",
      issues: "",
    });
  }
  return rows.sort((left, right) => left.scope.localeCompare(right.scope) || (left.local_store_slug || left.supabase_store_slug).localeCompare(right.local_store_slug || right.supabase_store_slug));
}

function addIntegrityIssues({
  db,
  productById,
  storeById,
  issues,
}: {
  db: Awaited<ReturnType<typeof readSupabaseSnapshot>>;
  productById: Map<string, DbProduct>;
  storeById: Map<string, DbStore>;
  issues: IssueRow[];
}) {
  for (const offer of db.offers) {
    if (!productById.has(offer.product_id)) {
      issues.push({
        severity: "error",
        code: "orphan_offer_missing_product",
        message: `Offer ${offer.id} referencia product_id inexistente.`,
        product_slug: "",
        offer_url: offer.offer_url,
      });
    }
    if (!storeById.has(offer.store_id)) {
      issues.push({
        severity: "error",
        code: "orphan_offer_missing_store",
        message: `Offer ${offer.id} referencia store_id inexistente.`,
        product_slug: "",
        offer_url: offer.offer_url,
      });
    }
  }
}

function buildStoreSummary({
  dbOffers,
  localOffers,
  offerRows,
  storeById,
}: {
  dbOffers: DbOffer[];
  localOffers: LocalOffer[];
  offerRows: OfferVerificationRow[];
  storeById: Map<string, DbStore>;
}) {
  const stores = new Set<string>();
  for (const offer of dbOffers) stores.add(storeById.get(offer.store_id)?.slug ?? "unknown");
  for (const offer of localOffers) stores.add(offer.store_slug || "unknown");
  return Array.from(stores)
    .sort()
    .map((store) => {
      const lastBatchMissingRaw = offerRows.filter(
        (row) =>
          row.scope === "last_batch" &&
          row.local_store_slug === store &&
          row.exists_in_supabase === "false",
      ).length;
      const ignoredDeletedDuplicates = offerRows.filter(
        (row) =>
          row.scope === "last_batch" &&
          row.local_store_slug === store &&
          row.verification_status === "expected_deleted_duplicate",
      ).length;
      const missingReal = lastBatchMissingRaw - ignoredDeletedDuplicates;

      return {
        store_slug: store,
        supabase_offers: dbOffers.filter(
          (offer) => (storeById.get(offer.store_id)?.slug ?? "unknown") === store,
        ).length,
        last_batch_offers: localOffers.filter((offer) => offer.store_slug === store).length,
        last_batch_offers_found: offerRows.filter(
          (row) => row.scope === "last_batch" && row.local_store_slug === store && row.exists_in_supabase === "true",
        ).length,
        last_batch_offers_missing: missingReal,
        last_batch_offers_missing_raw: lastBatchMissingRaw,
        last_batch_offers_missing_ignored_deleted_duplicates: ignoredDeletedDuplicates,
        last_batch_offers_missing_real: missingReal,
        supabase_offers_not_in_last_batch: offerRows.filter(
          (row) => row.scope === "supabase_only" && row.supabase_store_slug === store,
        ).length,
      };
    });
}

function buildDuplicateRows({
  db,
  productById,
  storeById,
}: {
  db: Awaited<ReturnType<typeof readSupabaseSnapshot>>;
  productById: Map<string, DbProduct>;
  storeById: Map<string, DbStore>;
}) {
  const rows: DuplicateRow[] = [];
  addDuplicateGroups(rows, "products", "slug", db.products, (product) => product.slug, (product) => `${product.slug}:${product.id}`);
  addDuplicateGroups(rows, "products", "name", db.products, (product) => normalizeKey(product.name), (product) => `${product.name}:${product.slug}`);
  addDuplicateGroups(rows, "offers", "offer_url", db.offers, (offer) => normalizeUrl(offer.offer_url), (offer) => `${storeById.get(offer.store_id)?.slug ?? "unknown"}:${offer.id}`);
  addDuplicateGroups(rows, "offers", "product_id_store_id", db.offers, (offer) => `${offer.product_id}|${offer.store_id}`, (offer) => `${productById.get(offer.product_id)?.slug ?? "unknown"}:${storeById.get(offer.store_id)?.slug ?? "unknown"}:${offer.offer_url}`);
  addDuplicateGroups(rows, "offers", "product_id_store_id_offer_url", db.offers, (offer) => `${offer.product_id}|${offer.store_id}|${normalizeUrl(offer.offer_url)}`, (offer) => `${offer.id}:${offer.offer_url}`);
  return rows;
}

function addDuplicateGroups<T>(
  rows: DuplicateRow[],
  entity: DuplicateRow["entity"],
  duplicateType: DuplicateRow["duplicate_type"],
  items: T[],
  getKey: (item: T) => string,
  example: (item: T) => string,
) {
  const groups = groupBy(items, getKey);
  for (const [key, group] of groups.entries()) {
    if (!key || group.length < 2) continue;
    rows.push({
      entity,
      duplicate_type: duplicateType,
      key,
      count: group.length,
      examples: group.slice(0, 8).map(example).join(" | "),
    });
  }
}

async function writeReport(report: VerificationReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(SUMMARY_CSV_PATH, summaryCsv(report)),
    writeFile(PRODUCTS_CSV_PATH, productsCsv(report.products)),
    writeFile(OFFERS_CSV_PATH, offersCsv(report.offers)),
    writeFile(STORES_CSV_PATH, storesCsv(report.storeSummary)),
    writeFile(DUPLICATES_CSV_PATH, duplicatesCsv(report.duplicates)),
    writeFile(ISSUES_CSV_PATH, issuesCsv(report.issues)),
  ]);
}

function printReport(report: VerificationReport) {
  console.log("Post-import verification (read-only)");
  console.log(`- Supabase products: ${report.totals.supabaseProducts}`);
  console.log(`- Supabase offers: ${report.totals.supabaseOffers}`);
  console.log(`- last batch products ready: ${report.totals.localProductsReady}`);
  console.log(`- last batch products found: ${report.totals.localProductsFound}`);
  console.log(`- last batch products missing: ${report.totals.localProductsMissing}`);
  console.log(`- Supabase products not in last batch: ${report.totals.supabaseProductsNotInLastBatch}`);
  console.log(`- last batch offers ready: ${report.totals.localOffersReady}`);
  console.log(`- last batch offers found: ${report.totals.localOffersFound}`);
  console.log(`- last batch offers missing raw: ${report.totals.localOffersMissingRaw}`);
  console.log(
    `- last batch offers missing ignored deleted duplicates: ${report.totals.localOffersMissingIgnoredDeletedDuplicates}`,
  );
  console.log(`- last batch offers missing real: ${report.totals.localOffersMissingReal}`);
  console.log(`- Supabase offers not in last batch: ${report.totals.supabaseOffersNotInLastBatch}`);
  console.log(`- products without offers: ${report.totals.productsWithoutOffers}`);
  console.log(`- orphan/broken offers: ${report.totals.orphanOffers}`);
  console.log(`- duplicate groups: ${report.totals.duplicateGroups}`);
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/post-import-verify-report.json");
  console.log("- summary CSV: data/import/post-import-verify-summary.csv");
  console.log("- products CSV: data/import/post-import-verify-products.csv");
  console.log("- offers CSV: data/import/post-import-verify-offers.csv");
  console.log("- stores CSV: data/import/post-import-verify-stores.csv");
  console.log("- duplicates CSV: data/import/post-import-verify-duplicates.csv");
  console.log("- issues CSV: data/import/post-import-verify-issues.csv");
}

function summaryCsv(report: VerificationReport) {
  return toCsv(
    ["metric", "value"],
    Object.entries(report.totals).map(([key, value]) => [key, String(value)]),
  );
}

function productsCsv(rows: ProductVerificationRow[]) {
  return toCsv(
    [
      "scope",
      "preview_product_key",
      "local_slug",
      "local_name",
      "local_status",
      "exists_in_supabase",
      "supabase_id",
      "supabase_slug",
      "supabase_name",
      "local_brand_slug",
      "supabase_brand_slug",
      "local_category_slug",
      "supabase_category_slug",
      "current_offer_count",
      "verification_status",
      "issues",
    ],
    rows.map((row) => [
      row.scope,
      row.preview_product_key,
      row.local_slug,
      row.local_name,
      row.local_status,
      row.exists_in_supabase,
      row.supabase_id,
      row.supabase_slug,
      row.supabase_name,
      row.local_brand_slug,
      row.supabase_brand_slug,
      row.local_category_slug,
      row.supabase_category_slug,
      row.current_offer_count,
      row.verification_status,
      row.issues,
    ]),
  );
}

function offersCsv(rows: OfferVerificationRow[]) {
  return toCsv(
    [
      "scope",
      "preview_product_key",
      "local_product_slug",
      "local_store_slug",
      "local_offer_url",
      "local_price",
      "local_currency",
      "exists_in_supabase",
      "supabase_offer_id",
      "supabase_product_slug",
      "supabase_store_slug",
      "supabase_offer_url",
      "supabase_price",
      "supabase_currency",
      "supabase_source_type",
      "supabase_is_active",
      "verification_status",
      "issues",
    ],
    rows.map((row) => [
      row.scope,
      row.preview_product_key,
      row.local_product_slug,
      row.local_store_slug,
      row.local_offer_url,
      row.local_price,
      row.local_currency,
      row.exists_in_supabase,
      row.supabase_offer_id,
      row.supabase_product_slug,
      row.supabase_store_slug,
      row.supabase_offer_url,
      row.supabase_price,
      row.supabase_currency,
      row.supabase_source_type,
      row.supabase_is_active,
      row.verification_status,
      row.issues,
    ]),
  );
}

function storesCsv(rows: StoreSummaryRow[]) {
  return toCsv(
    [
      "store_slug",
      "supabase_offers",
      "last_batch_offers",
      "last_batch_offers_found",
      "last_batch_offers_missing",
      "last_batch_offers_missing_raw",
      "last_batch_offers_missing_ignored_deleted_duplicates",
      "last_batch_offers_missing_real",
      "supabase_offers_not_in_last_batch",
    ],
    rows.map((row) => [
      row.store_slug,
      String(row.supabase_offers),
      String(row.last_batch_offers),
      String(row.last_batch_offers_found),
      String(row.last_batch_offers_missing),
      String(row.last_batch_offers_missing_raw),
      String(row.last_batch_offers_missing_ignored_deleted_duplicates),
      String(row.last_batch_offers_missing_real),
      String(row.supabase_offers_not_in_last_batch),
    ]),
  );
}

function duplicatesCsv(rows: DuplicateRow[]) {
  return toCsv(
    ["entity", "duplicate_type", "key", "count", "examples"],
    rows.map((row) => [
      row.entity,
      row.duplicate_type,
      row.key,
      String(row.count),
      row.examples,
    ]),
  );
}

function issuesCsv(rows: IssueRow[]) {
  return toCsv(
    ["severity", "code", "message", "product_slug", "offer_url"],
    rows.map((row) => [
      row.severity,
      row.code,
      row.message,
      row.product_slug,
      row.offer_url,
    ]),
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
    const result = await supabase
      .from(table)
      .select(select)
      .range(from, from + pageSize - 1);
    if (result.error) throwSupabaseError(`read ${table}`, result.error);
    rows.push(...((result.data ?? []) as T[]));
    if ((result.data ?? []).length < pageSize) break;
  }
  return rows;
}

function pushIssues(
  issues: IssueRow[],
  codes: string[],
  productSlug: string,
  offerUrl: string,
) {
  for (const code of codes) {
    issues.push({
      severity: "warning",
      code,
      message: code.replace(/_/g, " "),
      product_slug: productSlug,
      offer_url: offerUrl,
    });
  }
}

function offerCompositeKey(productSlug: string, storeSlug: string, offerUrl: string) {
  return `${productSlug}|${storeSlug}|${normalizeUrl(offerUrl)}`;
}

function samePrice(left: string, right: string | number) {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (!Number.isFinite(leftNumber) || !Number.isFinite(rightNumber)) return false;
  return Math.abs(leftNumber - rightNumber) < 0.01;
}

function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/g, "").toLowerCase();
  } catch {
    return value.trim().replace(/\/+$/g, "").toLowerCase();
  }
}

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function countValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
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

function parseCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    const next = csv[index + 1];
    if (quoted && char === '"' && next === '"') {
      value += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ",") {
      row.push(value);
      value = "";
      continue;
    }
    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(value);
      if (row.some((cellValue) => cellValue.length > 0)) rows.push(row);
      row = [];
      value = "";
      continue;
    }
    value += char;
  }
  if (value || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function indexHeaders(headers: string[]) {
  return new Map(headers.map((header, position) => [header, position]));
}

function assertHeaders(index: Map<string, number>, headers: string[], filePath: string) {
  const missing = headers.filter((header) => !index.has(header));
  if (missing.length > 0) {
    throw new Error(`${filePath} no tiene columnas requeridas: ${missing.join(", ")}`);
  }
}

function isMissingFileError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

function cell(row: string[], index: Map<string, number>, key: string) {
  const position = index.get(key);
  return position === undefined ? "" : (row[position] ?? "");
}

function toCsv(headers: string[], rows: string[][]) {
  return `${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n")}\n`;
}

function escapeCsv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function throwSupabaseError(step: string, error: unknown): never {
  throw {
    step,
    supabaseError: error,
  };
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      error instanceof Error
        ? { name: error.name, message: error.message }
        : error,
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
