import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";

type Mode = "dry-run" | "execute";

type ClassifiedGroup = {
  entity: "products" | "offers";
  duplicate_type: string;
  duplicate_key: string;
  count_from_csv: number;
  current_count: number;
  classification: "safe_auto_cleanup" | "needs_review" | "keep_as_variant";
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

type DbProduct = {
  id: string;
  slug: string;
  name: string;
};

type DbStore = {
  id: string;
  slug: string;
  name: string;
};

type OfferContext = DbOffer & {
  product_slug: string;
  product_name: string;
  store_slug: string;
};

type DeletedOfferRow = {
  group_key: string;
  duplicate_type: string;
  offer_id: string;
  product_id: string;
  product_slug: string;
  product_name: string;
  store_id: string;
  store_slug: string;
  offer_url: string;
  price: string;
  currency: string;
  canonical_offer_id: string;
  action: "would_delete" | "deleted";
  reason: string;
};

type SkippedRow = {
  group_key: string;
  duplicate_type: string;
  reason_code: string;
  message: string;
  offer_ids: string;
};

type IssueRow = {
  severity: "warning" | "error";
  code: string;
  message: string;
  group_key: string;
  offer_id: string;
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
  rules: {
    onlySafeAutoCleanup: true;
    onlyOffers: true;
    touchProducts: false;
    touchNeedsReview: false;
    touchKeepAsVariant: false;
  };
  totals: {
    currentOffersBeforeCleanup: number;
    safeGroupsRead: number;
    groupsApplied: number;
    groupsSkipped: number;
    offersPlannedForDelete: number;
    offersDeleted: number;
    expectedOffersAfterCleanup: number;
    verifiedOffersAfterExecute: number | null;
    issues: number;
  };
  deletedOffers: DeletedOfferRow[];
  skipped: SkippedRow[];
  issues: IssueRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const PLAN_JSON_PATH = path.join(REPORT_DIR, "final-duplicates-cleanup-plan.json");
const APPLY_REPORT_JSON_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-report.json",
);
const APPLY_SUMMARY_CSV_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-summary.csv",
);
const APPLY_DELETED_OFFERS_CSV_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-deleted-offers.csv",
);
const APPLY_SKIPPED_CSV_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-skipped.csv",
);
const APPLY_ISSUES_CSV_PATH = path.join(
  REPORT_DIR,
  "final-duplicates-cleanup-apply-issues.csv",
);

async function main() {
  const mode = parseMode(process.argv.slice(2));
  loadEnvironment();
  const supabase = getAdminClient();
  const plan = await readPlan();
  const db = await readSupabaseSnapshot(supabase);
  const report = buildApplyReport({ mode, plan, db });

  if (mode === "execute" && report.deletedOffers.length > 0) {
    const deleted = await deleteOffers(
      supabase,
      report.deletedOffers.map((offer) => offer.offer_id),
    );
    const after = await readSupabaseSnapshot(supabase);
    applyExecutionResult(report, deleted, after.offers.length);
  }

  await writeReport(report);
  printReport(report);
}

function parseMode(args: string[]): Mode {
  return args.includes("--execute") ? "execute" : "dry-run";
}

async function readPlan() {
  let raw: string;
  try {
    raw = await readFile(PLAN_JSON_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/final-duplicates-cleanup-plan.json. Primero ejecuta npm.cmd run ingest:final-duplicates-cleanup-plan.",
    );
  }

  const parsed = JSON.parse(raw) as CleanupPlanReport;
  if (!Array.isArray(parsed.groups)) {
    throw new Error("final-duplicates-cleanup-plan.json no tiene groups validos.");
  }

  return parsed;
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [offers, products, stores] = await Promise.all([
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
    fetchAll<DbProduct>(supabase, "products", "id, slug, name"),
    fetchAll<DbStore>(supabase, "stores", "id, slug, name"),
  ]);

  return { offers, products, stores };
}

function buildApplyReport({
  mode,
  plan,
  db,
}: {
  mode: Mode;
  plan: CleanupPlanReport;
  db: {
    offers: DbOffer[];
    products: DbProduct[];
    stores: DbStore[];
  };
}): ApplyReport {
  const productById = new Map(db.products.map((product) => [product.id, product]));
  const storeById = new Map(db.stores.map((store) => [store.id, store]));
  const offers = db.offers.map((offer): OfferContext => {
    const product = productById.get(offer.product_id);
    const store = storeById.get(offer.store_id);
    return {
      ...offer,
      product_slug: product?.slug ?? "unknown_product",
      product_name: product?.name ?? "Unknown product",
      store_slug: store?.slug ?? "unknown_store",
    };
  });
  const safeGroups = plan.groups.filter(
    (group) =>
      group.classification === "safe_auto_cleanup" && group.entity === "offers",
  );
  const deletedOffers: DeletedOfferRow[] = [];
  const skipped: SkippedRow[] = [];
  const issues: IssueRow[] = [];

  for (const group of safeGroups) {
    const result = evaluateSafeGroup({ group, offers, mode });
    if (result.skipped) {
      skipped.push(result.skipped);
      if (result.issue) issues.push(result.issue);
      continue;
    }
    deletedOffers.push(...result.deletedOffers);
  }

  return {
    generatedAt: new Date().toISOString(),
    mode,
    writesEnabled: mode === "execute",
    sourcePlan: {
      path: "data/import/final-duplicates-cleanup-plan.json",
      generatedAt: plan.generatedAt,
    },
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    rules: {
      onlySafeAutoCleanup: true,
      onlyOffers: true,
      touchProducts: false,
      touchNeedsReview: false,
      touchKeepAsVariant: false,
    },
    totals: {
      currentOffersBeforeCleanup: db.offers.length,
      safeGroupsRead: safeGroups.length,
      groupsApplied: safeGroups.length - skipped.length,
      groupsSkipped: skipped.length,
      offersPlannedForDelete: deletedOffers.length,
      offersDeleted: 0,
      expectedOffersAfterCleanup: db.offers.length - deletedOffers.length,
      verifiedOffersAfterExecute: null,
      issues: issues.length,
    },
    deletedOffers,
    skipped,
    issues,
  };
}

function evaluateSafeGroup({
  group,
  offers,
  mode,
}: {
  group: ClassifiedGroup;
  offers: OfferContext[];
  mode: Mode;
}): {
  deletedOffers: DeletedOfferRow[];
  skipped?: never;
  issue?: never;
} | {
  deletedOffers?: never;
  skipped: SkippedRow;
  issue?: IssueRow;
} {
  const matching = findCurrentGroupOffers(group, offers);
  if (matching.length < 2) {
    return skipGroup({
      group,
      reasonCode: "no_current_duplicate",
      message: "El grupo seguro ya no tiene duplicados vigentes en Supabase.",
      offerIds: matching.map((offer) => offer.id),
    });
  }

  const validation = validateSafeOfferGroup(matching);
  if (!validation.safe) {
    return skipGroup({
      group,
      reasonCode: validation.code,
      message: validation.message,
      offerIds: matching.map((offer) => offer.id),
      issue: {
        severity: "error",
        code: validation.code,
        message: validation.message,
        group_key: group.duplicate_key,
        offer_id: "",
      },
    });
  }

  const sorted = sortOffersCanonical(matching);
  const canonical = sorted[0];
  const duplicates = sorted.slice(1);
  const action = mode === "execute" ? "deleted" : "would_delete";

  return {
    deletedOffers: duplicates.map((offer) => ({
      group_key: group.duplicate_key,
      duplicate_type: group.duplicate_type,
      offer_id: offer.id,
      product_id: offer.product_id,
      product_slug: offer.product_slug,
      product_name: offer.product_name,
      store_id: offer.store_id,
      store_slug: offer.store_slug,
      offer_url: offer.offer_url,
      price: priceKey(offer.price),
      currency: offer.currency,
      canonical_offer_id: canonical.id,
      action,
      reason:
        "safe_auto_cleanup_revalidated; same_product; same_store; same_or_near_url; same_price",
    })),
  };
}

function findCurrentGroupOffers(group: ClassifiedGroup, offers: OfferContext[]) {
  if (group.duplicate_type === "product_id_store_id") {
    const [productId, storeId] = group.duplicate_key.split("|");
    return offers.filter(
      (offer) => offer.product_id === productId && offer.store_id === storeId,
    );
  }

  if (group.duplicate_type === "offer_url") {
    return offers.filter(
      (offer) => normalizeUrl(offer.offer_url) === normalizeUrl(group.duplicate_key),
    );
  }

  return [];
}

function validateSafeOfferGroup(offers: OfferContext[]) {
  const sameStore = uniqueValues(offers.map((offer) => offer.store_id)).length === 1;
  const sameProduct =
    uniqueValues(offers.map((offer) => offer.product_id)).length === 1;
  const samePrice =
    uniqueValues(offers.map((offer) => `${priceKey(offer.price)}:${offer.currency}`))
      .length === 1;
  const sameOrNearUrl = urlsSameOrAlmostSame(offers.map((offer) => offer.offer_url));

  if (!sameStore) {
    return {
      safe: false,
      code: "store_validation_failed",
      message: "Las ofertas del grupo ya no pertenecen a la misma tienda.",
    };
  }

  if (!sameProduct) {
    return {
      safe: false,
      code: "product_validation_failed",
      message: "Las ofertas del grupo ya no pertenecen al mismo producto.",
    };
  }

  if (!sameOrNearUrl) {
    return {
      safe: false,
      code: "url_validation_failed",
      message: "Las URLs ya no son iguales o casi iguales.",
    };
  }

  if (!samePrice) {
    return {
      safe: false,
      code: "price_validation_failed",
      message: "Las ofertas del grupo ya no tienen el mismo precio/moneda.",
    };
  }

  return {
    safe: true,
    code: "ok",
    message: "Grupo seguro revalidado.",
  };
}

function skipGroup({
  group,
  reasonCode,
  message,
  offerIds,
  issue,
}: {
  group: ClassifiedGroup;
  reasonCode: string;
  message: string;
  offerIds: string[];
  issue?: IssueRow;
}) {
  return {
    skipped: {
      group_key: group.duplicate_key,
      duplicate_type: group.duplicate_type,
      reason_code: reasonCode,
      message,
      offer_ids: offerIds.join(" | "),
    },
    issue,
  };
}

function sortOffersCanonical(offers: OfferContext[]) {
  return [...offers].sort((left, right) => {
    const updatedDelta = dateValue(right.updated_at) - dateValue(left.updated_at);
    if (updatedDelta !== 0) return updatedDelta;

    const createdDelta = dateValue(right.created_at) - dateValue(left.created_at);
    if (createdDelta !== 0) return createdDelta;

    return left.id.localeCompare(right.id);
  });
}

async function deleteOffers(supabase: SupabaseClient, offerIds: string[]) {
  let deleted = 0;

  for (const chunk of chunks(offerIds, 100)) {
    const result = await supabase.from("offers").delete().in("id", chunk).select("id");
    if (result.error) {
      throw {
        step: "delete final duplicate offers",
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
  verifiedOffersAfterExecute: number,
) {
  report.totals.offersDeleted = deleted;
  report.totals.verifiedOffersAfterExecute = verifiedOffersAfterExecute;

  if (deleted !== report.totals.offersPlannedForDelete) {
    report.issues.push({
      severity: "error",
      code: "deleted_count_mismatch",
      message: `Supabase devolvio ${deleted} borradas, pero el plan esperaba ${report.totals.offersPlannedForDelete}.`,
      group_key: "",
      offer_id: "",
    });
  }

  if (verifiedOffersAfterExecute !== report.totals.expectedOffersAfterCleanup) {
    report.issues.push({
      severity: "error",
      code: "final_offer_count_mismatch",
      message: `Supabase quedo con ${verifiedOffersAfterExecute} ofertas, pero se esperaban ${report.totals.expectedOffersAfterCleanup}.`,
      group_key: "",
      offer_id: "",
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
      APPLY_DELETED_OFFERS_CSV_PATH,
      deletedOffersCsv(report.deletedOffers),
    ),
    writeFile(APPLY_SKIPPED_CSV_PATH, skippedCsv(report.skipped)),
    writeFile(APPLY_ISSUES_CSV_PATH, issuesCsv(report.issues)),
  ]);
}

function printReport(report: ApplyReport) {
  console.log("Final duplicates cleanup apply");
  console.log(`- modo: ${report.mode}`);
  console.log(`- grupos seguros leidos: ${report.totals.safeGroupsRead}`);
  console.log(`- grupos aplicados: ${report.totals.groupsApplied}`);
  console.log(`- grupos saltados: ${report.totals.groupsSkipped}`);
  console.log(
    `- ofertas que se borrarian: ${report.totals.offersPlannedForDelete}`,
  );
  console.log(`- ofertas borradas: ${report.totals.offersDeleted}`);
  console.log(
    `- ofertas actuales antes: ${report.totals.currentOffersBeforeCleanup}`,
  );
  console.log(
    `- ofertas esperadas despues: ${report.totals.expectedOffersAfterCleanup}`,
  );
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/final-duplicates-cleanup-apply-report.json");
  console.log(
    "- summary CSV: data/import/final-duplicates-cleanup-apply-summary.csv",
  );
  console.log(
    "- deleted offers CSV: data/import/final-duplicates-cleanup-apply-deleted-offers.csv",
  );
  console.log("- skipped CSV: data/import/final-duplicates-cleanup-apply-skipped.csv");
  console.log("- issues CSV: data/import/final-duplicates-cleanup-apply-issues.csv");
}

function summaryCsv(report: ApplyReport) {
  const rows = [
    ["mode", report.mode],
    ["safe_groups_read", report.totals.safeGroupsRead],
    ["groups_applied", report.totals.groupsApplied],
    ["groups_skipped", report.totals.groupsSkipped],
    ["offers_planned_for_delete", report.totals.offersPlannedForDelete],
    ["offers_deleted", report.totals.offersDeleted],
    ["current_offers_before_cleanup", report.totals.currentOffersBeforeCleanup],
    ["expected_offers_after_cleanup", report.totals.expectedOffersAfterCleanup],
    [
      "verified_offers_after_execute",
      report.totals.verifiedOffersAfterExecute ?? "",
    ],
    ["issues", report.totals.issues],
  ];

  return toCsv(["metric", "value"], rows);
}

function deletedOffersCsv(rows: DeletedOfferRow[]) {
  const headers = [
    "group_key",
    "duplicate_type",
    "offer_id",
    "product_id",
    "product_slug",
    "product_name",
    "store_id",
    "store_slug",
    "offer_url",
    "price",
    "currency",
    "canonical_offer_id",
    "action",
    "reason",
  ];

  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header as keyof DeletedOfferRow])),
  );
}

function skippedCsv(rows: SkippedRow[]) {
  const headers = [
    "group_key",
    "duplicate_type",
    "reason_code",
    "message",
    "offer_ids",
  ];

  return toCsv(
    headers,
    rows.map((row) => headers.map((header) => row[header as keyof SkippedRow])),
  );
}

function issuesCsv(rows: IssueRow[]) {
  const headers = ["severity", "code", "message", "group_key", "offer_id"];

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

function normalizeUrl(value: string) {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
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
  console.error("Error generando final-duplicates-cleanup-apply:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
