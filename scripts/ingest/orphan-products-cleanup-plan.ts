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
  category_id: string;
  brand_id: string;
  is_popular: boolean;
  external_ids: Record<string, unknown> | null;
  created_at: string | null;
  updated_at: string | null;
};

type DbOffer = {
  id: string;
  product_id: string;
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

type DbClick = {
  id: string;
  product_id: string | null;
  offer_id: string | null;
  created_at: string | null;
};

type ProductCleanupRow = {
  product_id: string;
  slug: string;
  name: string;
  brand_slug: string;
  brand_name: string;
  category_slug: string;
  category_name: string;
  is_popular: string;
  offer_count: number;
  click_count: number;
  has_external_ids: string;
  created_at: string;
  updated_at: string;
  classification: "safe_delete_candidate" | "needs_review";
  reason: string;
  suggested_action: string;
  issue: string;
};

type IssueRow = {
  severity: "warning" | "error";
  code: string;
  message: string;
  product_id: string;
  slug: string;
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
  rules: {
    deleteProducts: false;
    safeWhenNoOffersNoClicksNotPopularAndRelationsValid: true;
    needsReviewWhenClicksPopularOrBrokenRelations: true;
  };
  totals: {
    supabaseProducts: number;
    supabaseOffers: number;
    productsWithoutOffers: number;
    safeDeleteCandidates: number;
    needsReview: number;
    productsWithClicks: number;
    popularProductsWithoutOffers: number;
    productsWithMissingBrand: number;
    productsWithMissingCategory: number;
    issues: number;
  };
  products: ProductCleanupRow[];
  issues: IssueRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const REPORT_JSON_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-plan.json",
);
const SUMMARY_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-plan-summary.csv",
);
const PRODUCTS_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-plan-products.csv",
);
const ISSUES_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-plan-issues.csv",
);

async function main() {
  loadEnvironment();
  const supabase = getAdminClient();
  const db = await readSupabaseSnapshot(supabase);
  const report = buildReport(db);

  await writeReport(report);
  printReport(report);
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [products, offers, brands, categories, clicks] = await Promise.all([
    fetchAll<DbProduct>(
      supabase,
      "products",
      [
        "id",
        "slug",
        "name",
        "category_id",
        "brand_id",
        "is_popular",
        "external_ids",
        "created_at",
        "updated_at",
      ].join(", "),
    ),
    fetchAll<DbOffer>(supabase, "offers", "id, product_id"),
    fetchAll<DbBrand>(supabase, "brands", "id, slug, name"),
    fetchAll<DbCategory>(supabase, "categories", "id, slug, name"),
    fetchAll<DbClick>(supabase, "clicks", "id, product_id, offer_id, created_at"),
  ]);

  return { products, offers, brands, categories, clicks };
}

function buildReport(db: {
  products: DbProduct[];
  offers: DbOffer[];
  brands: DbBrand[];
  categories: DbCategory[];
  clicks: DbClick[];
}): CleanupPlanReport {
  const brandById = new Map(db.brands.map((brand) => [brand.id, brand]));
  const categoryById = new Map(
    db.categories.map((category) => [category.id, category]),
  );
  const offerCountByProductId = countValues(
    db.offers.map((offer) => offer.product_id),
  );
  const clickCountByProductId = countValues(
    db.clicks
      .map((click) => click.product_id)
      .filter((productId): productId is string => Boolean(productId)),
  );
  const productsWithoutOffers = db.products.filter(
    (product) => (offerCountByProductId.get(product.id) ?? 0) === 0,
  );
  const issues: IssueRow[] = [];
  const productRows = productsWithoutOffers
    .map((product) =>
      classifyProduct({
        product,
        brand: brandById.get(product.brand_id),
        category: categoryById.get(product.category_id),
        clickCount: clickCountByProductId.get(product.id) ?? 0,
        issues,
      }),
    )
    .sort(compareProducts);

  return {
    generatedAt: new Date().toISOString(),
    readOnly: true,
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    rules: {
      deleteProducts: false,
      safeWhenNoOffersNoClicksNotPopularAndRelationsValid: true,
      needsReviewWhenClicksPopularOrBrokenRelations: true,
    },
    totals: {
      supabaseProducts: db.products.length,
      supabaseOffers: db.offers.length,
      productsWithoutOffers: productsWithoutOffers.length,
      safeDeleteCandidates: productRows.filter(
        (row) => row.classification === "safe_delete_candidate",
      ).length,
      needsReview: productRows.filter((row) => row.classification === "needs_review")
        .length,
      productsWithClicks: productRows.filter((row) => row.click_count > 0).length,
      popularProductsWithoutOffers: productRows.filter(
        (row) => row.is_popular === "true",
      ).length,
      productsWithMissingBrand: productRows.filter((row) => !row.brand_slug).length,
      productsWithMissingCategory: productRows.filter((row) => !row.category_slug)
        .length,
      issues: issues.length,
    },
    products: productRows,
    issues,
  };
}

function classifyProduct({
  product,
  brand,
  category,
  clickCount,
  issues,
}: {
  product: DbProduct;
  brand: DbBrand | undefined;
  category: DbCategory | undefined;
  clickCount: number;
  issues: IssueRow[];
}): ProductCleanupRow {
  const reasons: string[] = [];
  const issueCodes: string[] = [];
  const hasExternalIds = hasJsonData(product.external_ids);

  if (clickCount > 0) {
    reasons.push(`has_clicks:${clickCount}`);
    issueCodes.push("has_clicks");
    issues.push({
      severity: "warning",
      code: "product_without_offers_has_clicks",
      message:
        "Producto sin ofertas pero con clicks registrados; requiere revision manual antes de cualquier borrado.",
      product_id: product.id,
      slug: product.slug,
    });
  }

  if (product.is_popular) {
    reasons.push("is_popular");
    issueCodes.push("is_popular");
    issues.push({
      severity: "warning",
      code: "popular_product_without_offers",
      message:
        "Producto sin ofertas marcado como popular; requiere revision manual.",
      product_id: product.id,
      slug: product.slug,
    });
  }

  if (!brand) {
    reasons.push("missing_brand_relation");
    issueCodes.push("missing_brand");
    issues.push({
      severity: "error",
      code: "missing_brand_relation",
      message: "Producto apunta a una marca que no existe en brands.",
      product_id: product.id,
      slug: product.slug,
    });
  }

  if (!category) {
    reasons.push("missing_category_relation");
    issueCodes.push("missing_category");
    issues.push({
      severity: "error",
      code: "missing_category_relation",
      message: "Producto apunta a una categoria que no existe en categories.",
      product_id: product.id,
      slug: product.slug,
    });
  }

  const needsReview = issueCodes.length > 0;
  if (!needsReview) {
    reasons.push("no_offers; no_clicks; not_popular; brand_category_valid");
  }

  return {
    product_id: product.id,
    slug: product.slug,
    name: product.name,
    brand_slug: brand?.slug ?? "",
    brand_name: brand?.name ?? "",
    category_slug: category?.slug ?? "",
    category_name: category?.name ?? "",
    is_popular: String(product.is_popular),
    offer_count: 0,
    click_count: clickCount,
    has_external_ids: String(hasExternalIds),
    created_at: product.created_at ?? "",
    updated_at: product.updated_at ?? "",
    classification: needsReview ? "needs_review" : "safe_delete_candidate",
    reason: reasons.join("; "),
    suggested_action: needsReview
      ? "manual_review_before_delete"
      : "future_delete_candidate_after_review",
    issue: issueCodes.join("; "),
  };
}

async function writeReport(report: CleanupPlanReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(SUMMARY_CSV_PATH, summaryCsv(report)),
    writeFile(PRODUCTS_CSV_PATH, productsCsv(report.products)),
    writeFile(ISSUES_CSV_PATH, issuesCsv(report.issues)),
  ]);
}

function printReport(report: CleanupPlanReport) {
  console.log("Orphan products cleanup plan (read-only)");
  console.log(`- Supabase products: ${report.totals.supabaseProducts}`);
  console.log(`- Supabase offers: ${report.totals.supabaseOffers}`);
  console.log(`- products without offers: ${report.totals.productsWithoutOffers}`);
  console.log(
    `- safe delete candidates: ${report.totals.safeDeleteCandidates}`,
  );
  console.log(`- needs review: ${report.totals.needsReview}`);
  console.log(`- products with clicks: ${report.totals.productsWithClicks}`);
  console.log(
    `- popular products without offers: ${report.totals.popularProductsWithoutOffers}`,
  );
  console.log(
    `- missing brand/category issues: ${report.totals.productsWithMissingBrand + report.totals.productsWithMissingCategory}`,
  );
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/orphan-products-cleanup-plan.json");
  console.log(
    "- summary CSV: data/import/orphan-products-cleanup-plan-summary.csv",
  );
  console.log(
    "- products CSV: data/import/orphan-products-cleanup-plan-products.csv",
  );
  console.log("- issues CSV: data/import/orphan-products-cleanup-plan-issues.csv");
}

function summaryCsv(report: CleanupPlanReport) {
  const rows: SummaryRow[] = [
    ["supabase_products", report.totals.supabaseProducts],
    ["supabase_offers", report.totals.supabaseOffers],
    ["products_without_offers", report.totals.productsWithoutOffers],
    ["safe_delete_candidates", report.totals.safeDeleteCandidates],
    ["needs_review", report.totals.needsReview],
    ["products_with_clicks", report.totals.productsWithClicks],
    ["popular_products_without_offers", report.totals.popularProductsWithoutOffers],
    ["products_with_missing_brand", report.totals.productsWithMissingBrand],
    ["products_with_missing_category", report.totals.productsWithMissingCategory],
    ["issues", report.totals.issues],
  ].map(([metric, value]) => ({
    metric: String(metric),
    value: String(value),
  }));

  return toCsv(
    ["metric", "value"],
    rows.map((row) => [row.metric, row.value]),
  );
}

function productsCsv(rows: ProductCleanupRow[]) {
  const headers = [
    "product_id",
    "slug",
    "name",
    "brand_slug",
    "brand_name",
    "category_slug",
    "category_name",
    "is_popular",
    "offer_count",
    "click_count",
    "has_external_ids",
    "created_at",
    "updated_at",
    "classification",
    "reason",
    "suggested_action",
    "issue",
  ];

  return toCsv(
    headers,
    rows.map((row) =>
      headers.map((header) => row[header as keyof ProductCleanupRow]),
    ),
  );
}

function issuesCsv(rows: IssueRow[]) {
  const headers = ["severity", "code", "message", "product_id", "slug"];

  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header as keyof IssueRow])),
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

function countValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function hasJsonData(value: Record<string, unknown> | null) {
  if (!value) return false;
  return Object.keys(value).length > 0;
}

function compareProducts(left: ProductCleanupRow, right: ProductCleanupRow) {
  const classDelta = left.classification.localeCompare(right.classification);
  if (classDelta !== 0) return classDelta;
  const categoryDelta = left.category_slug.localeCompare(right.category_slug);
  if (categoryDelta !== 0) return categoryDelta;
  return left.name.localeCompare(right.name);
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

main().catch((error) => {
  console.error("Error generando orphan-products-cleanup-plan:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
