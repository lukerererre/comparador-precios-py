import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";

type Mode = "dry-run" | "execute";

type PlanProduct = {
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

type CleanupPlanReport = {
  generatedAt: string;
  readOnly: true;
  totals: {
    supabaseProducts: number;
    supabaseOffers: number;
    productsWithoutOffers: number;
    safeDeleteCandidates: number;
    needsReview: number;
    issues: number;
  };
  products: PlanProduct[];
};

type DbProduct = {
  id: string;
  slug: string;
  name: string;
  is_popular: boolean;
  created_at: string | null;
  updated_at: string | null;
};

type DbOffer = {
  id: string;
  product_id: string;
};

type DependencyRow = {
  id: string;
  product_id: string | null;
};

type DependencyCheck = {
  table: string;
  available: boolean;
  checked: boolean;
  rows: DependencyRow[];
  skippedReason: string;
};

type DeletedProductRow = {
  product_id: string;
  slug: string;
  name: string;
  action: "would_delete" | "deleted";
  reason: string;
  current_offer_count: number;
  dependency_count: number;
  created_at: string;
  updated_at: string;
};

type SkippedRow = {
  product_id: string;
  slug: string;
  name: string;
  classification: string;
  reason_code: string;
  message: string;
  current_offer_count: number;
  dependency_count: number;
};

type IssueRow = {
  severity: "warning" | "error";
  code: string;
  message: string;
  product_id: string;
  slug: string;
};

type ApplyReport = {
  generatedAt: string;
  mode: Mode;
  writesEnabled: boolean;
  sourcePlan: {
    path: string;
    generatedAt: string;
  };
  supabase: {
    projectHost: string;
    keyType: string;
  };
  dependencyChecks: Array<{
    table: string;
    available: boolean;
    checked: boolean;
    skippedReason: string;
    rowsRead: number;
  }>;
  rules: {
    onlySafeDeleteCandidates: true;
    recheckProductsExist: true;
    requireZeroOffers: true;
    requireZeroClicksOrDependencies: true;
    deleteOffers: false;
    touchSchema: false;
  };
  totals: {
    currentProductsBeforeCleanup: number;
    currentOffersBeforeCleanup: number;
    planProductsRead: number;
    planSafeDeleteCandidates: number;
    productsEvaluated: number;
    productsSafe: number;
    productsBlocked: number;
    productsPlannedForDelete: number;
    productsDeleted: number;
    productsExpectedAfterCleanup: number;
    verifiedProductsAfterExecute: number | null;
    issues: number;
  };
  deletedProducts: DeletedProductRow[];
  skipped: SkippedRow[];
  issues: IssueRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const PLAN_JSON_PATH = path.join(REPORT_DIR, "orphan-products-cleanup-plan.json");
const APPLY_REPORT_JSON_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-apply-report.json",
);
const APPLY_SUMMARY_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-apply-summary.csv",
);
const APPLY_DELETED_PRODUCTS_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-apply-deleted-products.csv",
);
const APPLY_SKIPPED_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-apply-skipped.csv",
);
const APPLY_ISSUES_CSV_PATH = path.join(
  REPORT_DIR,
  "orphan-products-cleanup-apply-issues.csv",
);
const OPTIONAL_PRODUCT_DEPENDENCY_TABLES = [
  "clicks",
  "click_events",
  "offer_clicks",
  "product_clicks",
];

async function main() {
  const mode = parseMode(process.argv.slice(2));
  loadEnvironment();
  const supabase = getAdminClient();
  const plan = await readCleanupPlan();
  const db = await readSupabaseSnapshot(supabase);
  const dependencyChecks = await readDependencyChecks(supabase);
  const report = buildApplyReport({ mode, plan, db, dependencyChecks });

  if (mode === "execute" && report.deletedProducts.length > 0) {
    const deleted = await deleteProducts(
      supabase,
      report.deletedProducts.map((product) => product.product_id),
    );
    const after = await readSupabaseSnapshot(supabase);
    applyExecutionResult(report, deleted, after.products.length);
  }

  await writeReport(report);
  printReport(report);
}

function parseMode(args: string[]): Mode {
  if (args.includes("--execute")) return "execute";
  return "dry-run";
}

async function readCleanupPlan() {
  let raw: string;
  try {
    raw = await readFile(PLAN_JSON_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/orphan-products-cleanup-plan.json. Primero ejecuta npm.cmd run ingest:orphan-products-cleanup-plan.",
    );
  }

  const parsed = JSON.parse(raw) as CleanupPlanReport;
  if (!Array.isArray(parsed.products)) {
    throw new Error(
      "orphan-products-cleanup-plan.json no tiene products validos.",
    );
  }

  return parsed;
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [products, offers] = await Promise.all([
    fetchAll<DbProduct>(
      supabase,
      "products",
      "id, slug, name, is_popular, created_at, updated_at",
    ),
    fetchAll<DbOffer>(supabase, "offers", "id, product_id"),
  ]);

  return { products, offers };
}

async function readDependencyChecks(supabase: SupabaseClient) {
  const checks: DependencyCheck[] = [];

  for (const table of OPTIONAL_PRODUCT_DEPENDENCY_TABLES) {
    checks.push(await readOptionalDependencyTable(supabase, table));
  }

  return checks;
}

async function readOptionalDependencyTable(
  supabase: SupabaseClient,
  table: string,
): Promise<DependencyCheck> {
  const rows: DependencyRow[] = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1;
    const result = await supabase
      .from(table)
      .select("id, product_id")
      .not("product_id", "is", null)
      .range(from, to);

    if (result.error) {
      if (isMissingOptionalDependency(result.error)) {
        return {
          table,
          available: false,
          checked: false,
          rows: [],
          skippedReason: String(result.error.message ?? result.error.code),
        };
      }

      return {
        table,
        available: true,
        checked: false,
        rows: [],
        skippedReason: `unexpected_error:${String(result.error.message ?? result.error.code)}`,
      };
    }

    rows.push(...((result.data ?? []) as DependencyRow[]));
    if ((result.data ?? []).length < pageSize) break;
  }

  return {
    table,
    available: true,
    checked: true,
    rows,
    skippedReason: "",
  };
}

function buildApplyReport({
  mode,
  plan,
  db,
  dependencyChecks,
}: {
  mode: Mode;
  plan: CleanupPlanReport;
  db: {
    products: DbProduct[];
    offers: DbOffer[];
  };
  dependencyChecks: DependencyCheck[];
}): ApplyReport {
  const productById = new Map(db.products.map((product) => [product.id, product]));
  const offerCountByProductId = countValues(
    db.offers.map((offer) => offer.product_id),
  );
  const dependencyCountByProductId = buildDependencyCounts(dependencyChecks);
  const issues: IssueRow[] = [];
  const skipped: SkippedRow[] = [];
  const safePlanProducts = uniqueBy(
    plan.products.filter(
      (product) => product.classification === "safe_delete_candidate",
    ),
    (product) => product.product_id,
  );
  const deletedProducts: DeletedProductRow[] = [];
  const unavailableDependencyErrors = dependencyChecks.filter(
    (check) => check.available && !check.checked,
  );

  for (const check of unavailableDependencyErrors) {
    issues.push({
      severity: "error",
      code: "dependency_table_not_verified",
      message: `No se pudo verificar ${check.table}; se bloquean productos por seguridad.`,
      product_id: "",
      slug: "",
    });
  }

  for (const planProduct of safePlanProducts) {
    const product = productById.get(planProduct.product_id);
    const offerCount = offerCountByProductId.get(planProduct.product_id) ?? 0;
    const dependencyCount =
      dependencyCountByProductId.get(planProduct.product_id) ?? 0;
    const block = blockingReason({
      planProduct,
      product,
      offerCount,
      dependencyCount,
      dependencyVerificationBlocked: unavailableDependencyErrors.length > 0,
    });

    if (block) {
      skipped.push({
        product_id: planProduct.product_id,
        slug: planProduct.slug,
        name: planProduct.name,
        classification: planProduct.classification,
        reason_code: block.code,
        message: block.message,
        current_offer_count: offerCount,
        dependency_count: dependencyCount,
      });
      issues.push({
        severity: block.severity,
        code: block.code,
        message: block.message,
        product_id: planProduct.product_id,
        slug: planProduct.slug,
      });
      continue;
    }

    deletedProducts.push({
      product_id: planProduct.product_id,
      slug: product?.slug ?? planProduct.slug,
      name: product?.name ?? planProduct.name,
      action: mode === "execute" ? "deleted" : "would_delete",
      reason: "safe_delete_candidate; product_exists; zero_offers; zero_clicks_or_dependencies",
      current_offer_count: offerCount,
      dependency_count: dependencyCount,
      created_at: product?.created_at ?? planProduct.created_at,
      updated_at: product?.updated_at ?? planProduct.updated_at,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    mode,
    writesEnabled: mode === "execute",
    sourcePlan: {
      path: "data/import/orphan-products-cleanup-plan.json",
      generatedAt: plan.generatedAt,
    },
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    dependencyChecks: dependencyChecks.map((check) => ({
      table: check.table,
      available: check.available,
      checked: check.checked,
      skippedReason: check.skippedReason,
      rowsRead: check.rows.length,
    })),
    rules: {
      onlySafeDeleteCandidates: true,
      recheckProductsExist: true,
      requireZeroOffers: true,
      requireZeroClicksOrDependencies: true,
      deleteOffers: false,
      touchSchema: false,
    },
    totals: {
      currentProductsBeforeCleanup: db.products.length,
      currentOffersBeforeCleanup: db.offers.length,
      planProductsRead: plan.products.length,
      planSafeDeleteCandidates: safePlanProducts.length,
      productsEvaluated: safePlanProducts.length,
      productsSafe: deletedProducts.length,
      productsBlocked: skipped.length,
      productsPlannedForDelete: deletedProducts.length,
      productsDeleted: 0,
      productsExpectedAfterCleanup: db.products.length - deletedProducts.length,
      verifiedProductsAfterExecute: null,
      issues: issues.length,
    },
    deletedProducts,
    skipped,
    issues,
  };
}

function blockingReason({
  planProduct,
  product,
  offerCount,
  dependencyCount,
  dependencyVerificationBlocked,
}: {
  planProduct: PlanProduct;
  product: DbProduct | undefined;
  offerCount: number;
  dependencyCount: number;
  dependencyVerificationBlocked: boolean;
}): { code: string; message: string; severity: IssueRow["severity"] } | null {
  if (!product) {
    return {
      code: "product_missing",
      message: "El producto del plan ya no existe en Supabase.",
      severity: "warning",
    };
  }

  if (product.is_popular) {
    return {
      code: "product_now_popular",
      message: "El producto ahora esta marcado como popular.",
      severity: "warning",
    };
  }

  if (offerCount > 0) {
    return {
      code: "product_has_offers",
      message: `El producto ahora tiene ${offerCount} oferta(s) asociada(s).`,
      severity: "error",
    };
  }

  if (dependencyCount > 0) {
    return {
      code: "product_has_dependencies",
      message: `El producto tiene ${dependencyCount} dependencia(s)/click(s) asociados.`,
      severity: "warning",
    };
  }

  if (dependencyVerificationBlocked) {
    return {
      code: "dependency_verification_failed",
      message:
        "No se pudo verificar una tabla de dependencias existente; se bloquea por seguridad.",
      severity: "error",
    };
  }

  if (planProduct.issue) {
    return {
      code: "plan_product_has_issue",
      message: `El plan original tenia issue: ${planProduct.issue}.`,
      severity: "warning",
    };
  }

  return null;
}

function buildDependencyCounts(checks: DependencyCheck[]) {
  const counts = new Map<string, number>();

  for (const check of checks) {
    if (!check.checked) continue;
    for (const row of check.rows) {
      if (!row.product_id) continue;
      counts.set(row.product_id, (counts.get(row.product_id) ?? 0) + 1);
    }
  }

  return counts;
}

async function deleteProducts(supabase: SupabaseClient, productIds: string[]) {
  let deleted = 0;

  for (const chunk of chunks(productIds, 100)) {
    const result = await supabase
      .from("products")
      .delete()
      .in("id", chunk)
      .select("id");

    if (result.error) {
      throw {
        step: "delete orphan products",
        supabaseError: result.error,
      };
    }

    deleted += result.data?.length ?? 0;
  }

  return deleted;
}

function applyExecutionResult(
  report: ApplyReport,
  deleted: number,
  productsAfter: number,
) {
  report.totals.productsDeleted = deleted;
  report.totals.verifiedProductsAfterExecute = productsAfter;

  if (deleted !== report.totals.productsPlannedForDelete) {
    report.issues.push({
      severity: "error",
      code: "deleted_count_mismatch",
      message: `Supabase devolvio ${deleted} productos borrados, pero el plan esperaba ${report.totals.productsPlannedForDelete}.`,
      product_id: "",
      slug: "",
    });
  }

  if (productsAfter !== report.totals.productsExpectedAfterCleanup) {
    report.issues.push({
      severity: "error",
      code: "final_product_count_mismatch",
      message: `Supabase quedo con ${productsAfter} productos, pero se esperaban ${report.totals.productsExpectedAfterCleanup}.`,
      product_id: "",
      slug: "",
    });
  }

  report.totals.issues = report.issues.length;
}

async function writeReport(report: ApplyReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(APPLY_REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(APPLY_SUMMARY_CSV_PATH, summaryCsv(report)),
    writeFile(
      APPLY_DELETED_PRODUCTS_CSV_PATH,
      deletedProductsCsv(report.deletedProducts),
    ),
    writeFile(APPLY_SKIPPED_CSV_PATH, skippedCsv(report.skipped)),
    writeFile(APPLY_ISSUES_CSV_PATH, issuesCsv(report.issues)),
  ]);
}

function printReport(report: ApplyReport) {
  console.log("Orphan products cleanup apply");
  console.log(`- modo: ${report.mode}`);
  console.log(`- productos evaluados: ${report.totals.productsEvaluated}`);
  console.log(`- productos seguros: ${report.totals.productsSafe}`);
  console.log(`- productos bloqueados: ${report.totals.productsBlocked}`);
  console.log(
    `- productos que se borrarian: ${report.totals.productsPlannedForDelete}`,
  );
  console.log(`- productos borrados: ${report.totals.productsDeleted}`);
  console.log(
    `- products actuales antes: ${report.totals.currentProductsBeforeCleanup}`,
  );
  console.log(
    `- products esperados despues: ${report.totals.productsExpectedAfterCleanup}`,
  );
  console.log(`- offers actuales antes: ${report.totals.currentOffersBeforeCleanup}`);
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/orphan-products-cleanup-apply-report.json");
  console.log(
    "- summary CSV: data/import/orphan-products-cleanup-apply-summary.csv",
  );
  console.log(
    "- deleted products CSV: data/import/orphan-products-cleanup-apply-deleted-products.csv",
  );
  console.log("- skipped CSV: data/import/orphan-products-cleanup-apply-skipped.csv");
  console.log("- issues CSV: data/import/orphan-products-cleanup-apply-issues.csv");
}

function summaryCsv(report: ApplyReport) {
  const rows = [
    ["mode", report.mode],
    ["current_products_before_cleanup", report.totals.currentProductsBeforeCleanup],
    ["current_offers_before_cleanup", report.totals.currentOffersBeforeCleanup],
    ["plan_products_read", report.totals.planProductsRead],
    ["plan_safe_delete_candidates", report.totals.planSafeDeleteCandidates],
    ["products_evaluated", report.totals.productsEvaluated],
    ["products_safe", report.totals.productsSafe],
    ["products_blocked", report.totals.productsBlocked],
    ["products_planned_for_delete", report.totals.productsPlannedForDelete],
    ["products_deleted", report.totals.productsDeleted],
    ["products_expected_after_cleanup", report.totals.productsExpectedAfterCleanup],
    [
      "verified_products_after_execute",
      report.totals.verifiedProductsAfterExecute ?? "",
    ],
    ["issues", report.totals.issues],
    [
      "dependency_checks",
      report.dependencyChecks
        .map(
          (check) =>
            `${check.table}:available=${check.available}:checked=${check.checked}:rows=${check.rowsRead}`,
        )
        .join(" | "),
    ],
  ];

  return toCsv(["metric", "value"], rows);
}

function deletedProductsCsv(rows: DeletedProductRow[]) {
  const headers = [
    "product_id",
    "slug",
    "name",
    "action",
    "reason",
    "current_offer_count",
    "dependency_count",
    "created_at",
    "updated_at",
  ];

  return toCsv(
    headers,
    rows.map((row) =>
      headers.map((header) => row[header as keyof DeletedProductRow]),
    ),
  );
}

function skippedCsv(rows: SkippedRow[]) {
  const headers = [
    "product_id",
    "slug",
    "name",
    "classification",
    "reason_code",
    "message",
    "current_offer_count",
    "dependency_count",
  ];

  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header as keyof SkippedRow])),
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

function isMissingOptionalDependency(error: { code?: string; message?: string }) {
  const code = String(error.code ?? "");
  const message = String(error.message ?? "").toLowerCase();
  return (
    ["42P01", "42703", "PGRST204", "PGRST205"].includes(code) ||
    message.includes("does not exist") ||
    message.includes("could not find") ||
    message.includes("column") ||
    message.includes("schema cache")
  );
}

function countValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();
  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, item);
  }
  return Array.from(map.values());
}

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }

  return result;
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
  console.error("Error generando orphan-products-cleanup-apply:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
