import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";

type Mode = "dry-run" | "execute";

type PlanOfferUrlGroup = {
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

type CleanupPlanReport = {
  generatedAt: string;
  readOnly: true;
  totals: {
    supabaseOffers: number;
    duplicateOfferUrlGroups: number;
    highConfidenceOfferUrlGroups: number;
    reviewOfferUrlGroups: number;
  };
  offerUrlGroups: PlanOfferUrlGroup[];
};

type DbProduct = {
  id: string;
  slug: string;
  name: string;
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

type OfferContext = DbOffer & {
  store_slug: string;
  store_name: string;
  product_slug: string;
  product_name: string;
};

type DeletionCandidateRow = {
  group_key: string;
  offer_url: string;
  store: string;
  product_id: string;
  product_slug: string;
  product_name: string;
  offer_id: string;
  price: string;
  currency: string;
  keep_offer_id: string;
  keep_product_id: string;
  action: "would_delete" | "deleted";
  reason: string;
};

type KeepRow = {
  group_key: string;
  offer_url: string;
  store: string;
  product_id: string;
  product_slug: string;
  product_name: string;
  offer_id: string;
  price: string;
  currency: string;
  reason: string;
};

type SkippedRow = {
  group_key: string;
  offer_url: string;
  confidence: string;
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
    onlyHighConfidenceOfferUrlGroups: true;
    deleteProducts: false;
    touchProductNameDuplicates: false;
    touchProductStoreDuplicates: false;
  };
  totals: {
    currentOffersBeforeCleanup: number;
    planOfferUrlGroups: number;
    highConfidenceGroupsInPlan: number;
    reviewGroupsIgnored: number;
    groupsEvaluated: number;
    groupsReady: number;
    groupsSkipped: number;
    offersKept: number;
    offersPlannedForDelete: number;
    offersDeleted: number;
    skippedOffersBySafety: number;
    issues: number;
    currentOrphanOffers: number;
    expectedOrphanOffersAfterCleanup: number;
    expectedFinalOffersAfterCleanup: number;
    verifiedFinalOffersAfterExecute: number | null;
    verifiedOrphanOffersAfterExecute: number | null;
  };
  keepOffers: KeepRow[];
  deleteCandidates: DeletionCandidateRow[];
  skipped: SkippedRow[];
  issues: IssueRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const PLAN_JSON_PATH = path.join(REPORT_DIR, "duplicate-cleanup-plan.json");
const APPLY_REPORT_JSON_PATH = path.join(
  REPORT_DIR,
  "duplicate-cleanup-apply-report.json",
);
const APPLY_SUMMARY_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-cleanup-apply-summary.csv",
);
const APPLY_DELETED_OFFERS_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-cleanup-apply-deleted-offers.csv",
);
const APPLY_SKIPPED_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-cleanup-apply-skipped.csv",
);
const APPLY_ISSUES_CSV_PATH = path.join(
  REPORT_DIR,
  "duplicate-cleanup-apply-issues.csv",
);

async function main() {
  const mode = parseMode(process.argv.slice(2));
  loadEnvironment();
  const supabase = getAdminClient();
  const plan = await readCleanupPlan();
  const db = await readSupabaseSnapshot(supabase);
  const prepared = buildApplyReport({ mode, plan, db });

  if (mode === "execute" && prepared.deleteCandidates.length > 0) {
    const deleted = await deleteOffers(
      supabase,
      prepared.deleteCandidates.map((candidate) => candidate.offer_id),
    );
    const after = await readSupabaseSnapshot(supabase);
    applyExecutionResult(prepared, deleted, after);
  }

  await writeReport(prepared);
  printReport(prepared);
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
      "No existe data/import/duplicate-cleanup-plan.json. Primero ejecuta npm.cmd run ingest:duplicate-cleanup-plan.",
    );
  }

  const parsed = JSON.parse(raw) as CleanupPlanReport;
  if (!Array.isArray(parsed.offerUrlGroups)) {
    throw new Error("duplicate-cleanup-plan.json no tiene offerUrlGroups validos.");
  }

  return parsed;
}

async function readSupabaseSnapshot(supabase: SupabaseClient) {
  const [products, offers, stores] = await Promise.all([
    fetchAll<DbProduct>(supabase, "products", "id, slug, name"),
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
  ]);

  return { products, offers, stores };
}

function buildApplyReport({
  mode,
  plan,
  db,
}: {
  mode: Mode;
  plan: CleanupPlanReport;
  db: {
    products: DbProduct[];
    offers: DbOffer[];
    stores: DbStore[];
  };
}): ApplyReport {
  const productById = new Map(db.products.map((product) => [product.id, product]));
  const storeById = new Map(db.stores.map((store) => [store.id, store]));
  const offerById = new Map(db.offers.map((offer) => [offer.id, offer]));
  const currentOrphans = countOrphanOffers(db.offers, productById);
  const highConfidenceGroups = plan.offerUrlGroups.filter(
    (group) => group.confidence === "high",
  );
  const reviewGroupsIgnored = plan.offerUrlGroups.filter(
    (group) => group.confidence !== "high",
  ).length;
  const keepOffers: KeepRow[] = [];
  const deleteCandidates: DeletionCandidateRow[] = [];
  const skipped: SkippedRow[] = [];
  const issues: IssueRow[] = [];

  for (const group of highConfidenceGroups) {
    const result = evaluateGroup({
      group,
      offerById,
      productById,
      storeById,
      mode,
    });

    if (result.issue) issues.push(result.issue);
    if (result.skipped) {
      skipped.push(result.skipped);
      continue;
    }

    keepOffers.push(result.keep);
    deleteCandidates.push(...result.deleteCandidates);
  }

  const plannedDeleteIds = new Set(
    deleteCandidates.map((candidate) => candidate.offer_id),
  );
  const expectedRemainingOffers = db.offers.filter(
    (offer) => !plannedDeleteIds.has(offer.id),
  );
  const expectedOrphans = countOrphanOffers(expectedRemainingOffers, productById);
  if (expectedOrphans > 0) {
    issues.push({
      severity: "error",
      code: "expected_orphan_offers_after_cleanup",
      message:
        "La limpieza planificada dejaria ofertas huerfanas segun el snapshot actual.",
      group_key: "",
      offer_id: "",
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    mode,
    writesEnabled: mode === "execute",
    sourcePlan: {
      path: "data/import/duplicate-cleanup-plan.json",
      generatedAt: plan.generatedAt,
    },
    supabase: {
      projectHost: getSupabaseEnvironmentSummary().projectHost,
      keyType: getSupabaseEnvironmentSummary().serviceKeyType,
    },
    rules: {
      onlyHighConfidenceOfferUrlGroups: true,
      deleteProducts: false,
      touchProductNameDuplicates: false,
      touchProductStoreDuplicates: false,
    },
    totals: {
      currentOffersBeforeCleanup: db.offers.length,
      planOfferUrlGroups: plan.offerUrlGroups.length,
      highConfidenceGroupsInPlan: highConfidenceGroups.length,
      reviewGroupsIgnored,
      groupsEvaluated: highConfidenceGroups.length,
      groupsReady: keepOffers.length,
      groupsSkipped: skipped.length,
      offersKept: keepOffers.length,
      offersPlannedForDelete: deleteCandidates.length,
      offersDeleted: 0,
      skippedOffersBySafety: sum(
        skipped.map((row) => splitList(row.offer_ids).length),
      ),
      issues: issues.length,
      currentOrphanOffers: currentOrphans,
      expectedOrphanOffersAfterCleanup: expectedOrphans,
      expectedFinalOffersAfterCleanup: expectedRemainingOffers.length,
      verifiedFinalOffersAfterExecute: null,
      verifiedOrphanOffersAfterExecute: null,
    },
    keepOffers,
    deleteCandidates,
    skipped,
    issues,
  };
}

function evaluateGroup({
  group,
  offerById,
  productById,
  storeById,
  mode,
}: {
  group: PlanOfferUrlGroup;
  offerById: Map<string, DbOffer>;
  productById: Map<string, DbProduct>;
  storeById: Map<string, DbStore>;
  mode: Mode;
}): {
  keep: KeepRow;
  deleteCandidates: DeletionCandidateRow[];
  skipped?: never;
  issue?: IssueRow;
} | {
  keep?: never;
  deleteCandidates?: never;
  skipped: SkippedRow;
  issue?: IssueRow;
} {
  const plannedOfferIds = splitList(group.offer_ids);
  const currentOffers = plannedOfferIds
    .map((id) => offerById.get(id))
    .filter((offer): offer is DbOffer => Boolean(offer))
    .map((offer) => withContext(offer, productById, storeById));

  const missingOfferIds = plannedOfferIds.filter((id) => !offerById.has(id));
  if (missingOfferIds.length > 0) {
    return skipGroup({
      group,
      reasonCode: "planned_offer_missing",
      message: `Ofertas del plan ya no existen en Supabase: ${missingOfferIds.join(", ")}`,
    });
  }

  if (currentOffers.length < 2) {
    return skipGroup({
      group,
      reasonCode: "no_current_duplicate",
      message: "El grupo ya no tiene duplicados vigentes por offer_url.",
    });
  }

  const relatedProductMissing = currentOffers.find(
    (offer) => !productById.has(offer.product_id),
  );
  if (relatedProductMissing) {
    return skipGroup({
      group,
      reasonCode: "related_product_missing",
      message: "Hay una oferta cuyo product_id no existe; no se planifica borrado.",
      issue: {
        severity: "error",
        code: "related_product_missing",
        message: "La oferta candidata apunta a un producto inexistente.",
        group_key: group.duplicate_key,
        offer_id: relatedProductMissing.id,
      },
    });
  }

  const duplicateKey = normalizeUrl(group.duplicate_key);
  const sameUrlOffers = currentOffers.filter(
    (offer) => normalizeUrl(offer.offer_url) === duplicateKey,
  );
  if (sameUrlOffers.length !== currentOffers.length) {
    return skipGroup({
      group,
      reasonCode: "url_changed_since_plan",
      message: "El estado actual ya no coincide con la offer_url duplicada del plan.",
    });
  }

  const safety = validateHighConfidenceGroup(sameUrlOffers);
  if (!safety.safe) {
    return skipGroup({
      group,
      reasonCode: "not_high_confidence_now",
      message: safety.reason,
    });
  }

  const sorted = sortOffersForKeep(sameUrlOffers);
  const keep = sorted[0];
  const deleteOffers = sorted.slice(1);
  const plannedDeleteCandidateIds = new Set(
    splitList(group.future_delete_candidate_offer_ids),
  );
  const unexpectedDelete = deleteOffers.find(
    (offer) => !plannedDeleteCandidateIds.has(offer.id),
  );
  if (unexpectedDelete) {
    return skipGroup({
      group,
      reasonCode: "delete_candidate_not_marked_by_plan",
      message:
        "El mejor criterio actual cambiaria la oferta a borrar frente al plan original; requiere revision.",
    });
  }

  const action = mode === "execute" ? "deleted" : "would_delete";
  return {
    keep: {
      group_key: group.duplicate_key,
      offer_url: keep.offer_url,
      store: keep.store_slug,
      product_id: keep.product_id,
      product_slug: keep.product_slug,
      product_name: keep.product_name,
      offer_id: keep.id,
      price: priceKey(keep.price),
      currency: keep.currency,
      reason: keepReason(keep),
    },
    deleteCandidates: deleteOffers.map((offer) => ({
      group_key: group.duplicate_key,
      offer_url: offer.offer_url,
      store: offer.store_slug,
      product_id: offer.product_id,
      product_slug: offer.product_slug,
      product_name: offer.product_name,
      offer_id: offer.id,
      price: priceKey(offer.price),
      currency: offer.currency,
      keep_offer_id: keep.id,
      keep_product_id: keep.product_id,
      action,
      reason: `duplicate_offer_url_high_confidence; keep=${keep.id}; ${keepReason(keep)}`,
    })),
  };
}

function skipGroup({
  group,
  reasonCode,
  message,
  issue,
}: {
  group: PlanOfferUrlGroup;
  reasonCode: string;
  message: string;
  issue?: IssueRow;
}) {
  return {
    skipped: {
      group_key: group.duplicate_key,
      offer_url: group.offer_url,
      confidence: group.confidence,
      reason_code: reasonCode,
      message,
      offer_ids: group.offer_ids,
    },
    issue,
  };
}

function validateHighConfidenceGroup(offers: OfferContext[]) {
  const sameStore = uniqueValues(offers.map((offer) => offer.store_id)).length === 1;
  const sameName =
    uniqueValues(offers.map((offer) => normalizeName(offer.product_name))).length ===
    1;
  const samePrice =
    uniqueValues(offers.map((offer) => `${priceKey(offer.price)}:${offer.currency}`))
      .length === 1;
  const sameUrl =
    uniqueValues(offers.map((offer) => normalizeUrl(offer.offer_url))).length === 1;

  if (!sameUrl) return { safe: false, reason: "offer_url differs in current data" };
  if (!sameStore) return { safe: false, reason: "store differs in current data" };
  if (!sameName) {
    return { safe: false, reason: "product name differs in current data" };
  }
  if (!samePrice) {
    return { safe: false, reason: "price or currency differs in current data" };
  }

  return { safe: true, reason: "same URL, store, product name, price and currency" };
}

function withContext(
  offer: DbOffer,
  productById: Map<string, DbProduct>,
  storeById: Map<string, DbStore>,
): OfferContext {
  const product = productById.get(offer.product_id);
  const store = storeById.get(offer.store_id);

  return {
    ...offer,
    store_slug: store?.slug ?? "unknown_store",
    store_name: store?.name ?? "Unknown store",
    product_slug: product?.slug ?? "unknown_product",
    product_name: product?.name ?? "Unknown product",
  };
}

function sortOffersForKeep(offers: OfferContext[]) {
  return [...offers].sort((left, right) => {
    const activeDelta = Number(right.is_active) - Number(left.is_active);
    if (activeDelta !== 0) return activeDelta;

    const sourceDelta =
      sourcePriority(right.source_type) - sourcePriority(left.source_type);
    if (sourceDelta !== 0) return sourceDelta;

    const completenessDelta =
      offerCompletenessScore(right) - offerCompletenessScore(left);
    if (completenessDelta !== 0) return completenessDelta;

    const timeDelta = bestOfferTime(right) - bestOfferTime(left);
    if (timeDelta !== 0) return timeDelta;

    return left.id.localeCompare(right.id);
  });
}

function sourcePriority(sourceType: string) {
  if (sourceType === "scraped") return 2;
  if (sourceType === "manual") return 1;
  return 0;
}

function offerCompletenessScore(offer: DbOffer) {
  return [
    offer.product_id,
    offer.store_id,
    offer.price,
    offer.currency,
    offer.offer_url,
    offer.availability,
    offer.source_type,
    offer.external_id,
    offer.last_checked_at,
    offer.created_at,
    offer.updated_at,
  ].filter((value) => value !== null && value !== undefined && String(value) !== "")
    .length;
}

function keepReason(offer: OfferContext) {
  return [
    offer.is_active ? "active_offer" : "inactive_offer",
    `source=${offer.source_type}`,
    `completeness=${offerCompletenessScore(offer)}`,
    `best_timestamp=${bestTimestampLabel(offer)}`,
  ].join("; ");
}

function bestOfferTime(offer: DbOffer) {
  return Math.max(
    dateValue(offer.updated_at),
    dateValue(offer.last_checked_at),
    dateValue(offer.created_at),
  );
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

async function deleteOffers(supabase: SupabaseClient, offerIds: string[]) {
  let deleted = 0;

  for (const chunk of chunks(offerIds, 100)) {
    const result = await supabase.from("offers").delete().in("id", chunk).select("id");
    if (result.error) {
      throw {
        step: "delete duplicate offers",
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
  after: {
    products: DbProduct[];
    offers: DbOffer[];
    stores: DbStore[];
  },
) {
  const productById = new Map(after.products.map((product) => [product.id, product]));
  const orphans = countOrphanOffers(after.offers, productById);
  report.totals.offersDeleted = deleted;
  report.totals.verifiedFinalOffersAfterExecute = after.offers.length;
  report.totals.verifiedOrphanOffersAfterExecute = orphans;

  if (deleted !== report.totals.offersPlannedForDelete) {
    report.issues.push({
      severity: "error",
      code: "deleted_count_mismatch",
      message: `Supabase devolvio ${deleted} eliminadas, pero el plan esperaba ${report.totals.offersPlannedForDelete}.`,
      group_key: "",
      offer_id: "",
    });
  }

  if (orphans > 0) {
    report.issues.push({
      severity: "error",
      code: "orphan_offers_after_execute",
      message: "Despues de ejecutar quedaron ofertas huerfanas.",
      group_key: "",
      offer_id: "",
    });
  }

  report.totals.issues = report.issues.length;
}

function countOrphanOffers(offers: DbOffer[], productById: Map<string, DbProduct>) {
  return offers.filter((offer) => !productById.has(offer.product_id)).length;
}

async function writeReport(report: ApplyReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(APPLY_REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(APPLY_SUMMARY_CSV_PATH, summaryCsv(report)),
    writeFile(
      APPLY_DELETED_OFFERS_CSV_PATH,
      deletionCandidatesCsv(report.deleteCandidates),
    ),
    writeFile(APPLY_SKIPPED_CSV_PATH, skippedCsv(report.skipped)),
    writeFile(APPLY_ISSUES_CSV_PATH, issuesCsv(report.issues)),
  ]);
}

function printReport(report: ApplyReport) {
  console.log("Duplicate cleanup apply");
  console.log(`- modo: ${report.mode}`);
  console.log(`- grupos evaluados: ${report.totals.groupsEvaluated}`);
  console.log(`- grupos listos: ${report.totals.groupsReady}`);
  console.log(`- grupos omitidos por seguridad: ${report.totals.groupsSkipped}`);
  console.log(`- ofertas que se conservarian: ${report.totals.offersKept}`);
  console.log(
    `- ofertas que se borrarian: ${report.totals.offersPlannedForDelete}`,
  );
  console.log(`- ofertas borradas: ${report.totals.offersDeleted}`);
  console.log(`- issues: ${report.totals.issues}`);
  console.log(
    `- offers actuales antes de limpieza: ${report.totals.currentOffersBeforeCleanup}`,
  );
  console.log(
    `- offers esperadas despues de limpieza: ${report.totals.expectedFinalOffersAfterCleanup}`,
  );
  console.log(
    `- ofertas huerfanas esperadas: ${report.totals.expectedOrphanOffersAfterCleanup}`,
  );
  console.log("- JSON: data/import/duplicate-cleanup-apply-report.json");
  console.log("- summary CSV: data/import/duplicate-cleanup-apply-summary.csv");
  console.log(
    "- deleted offers CSV: data/import/duplicate-cleanup-apply-deleted-offers.csv",
  );
  console.log("- skipped CSV: data/import/duplicate-cleanup-apply-skipped.csv");
  console.log("- issues CSV: data/import/duplicate-cleanup-apply-issues.csv");
}

function summaryCsv(report: ApplyReport) {
  const rows = [
    ["mode", report.mode],
    ["current_offers_before_cleanup", report.totals.currentOffersBeforeCleanup],
    ["plan_offer_url_groups", report.totals.planOfferUrlGroups],
    ["high_confidence_groups_in_plan", report.totals.highConfidenceGroupsInPlan],
    ["review_groups_ignored", report.totals.reviewGroupsIgnored],
    ["groups_evaluated", report.totals.groupsEvaluated],
    ["groups_ready", report.totals.groupsReady],
    ["groups_skipped", report.totals.groupsSkipped],
    ["offers_kept", report.totals.offersKept],
    ["offers_planned_for_delete", report.totals.offersPlannedForDelete],
    ["offers_deleted", report.totals.offersDeleted],
    ["skipped_offers_by_safety", report.totals.skippedOffersBySafety],
    ["issues", report.totals.issues],
    ["current_orphan_offers", report.totals.currentOrphanOffers],
    [
      "expected_orphan_offers_after_cleanup",
      report.totals.expectedOrphanOffersAfterCleanup,
    ],
    [
      "expected_final_offers_after_cleanup",
      report.totals.expectedFinalOffersAfterCleanup,
    ],
    [
      "verified_final_offers_after_execute",
      report.totals.verifiedFinalOffersAfterExecute ?? "",
    ],
    [
      "verified_orphan_offers_after_execute",
      report.totals.verifiedOrphanOffersAfterExecute ?? "",
    ],
  ];

  return toCsv(["metric", "value"], rows);
}

function deletionCandidatesCsv(rows: DeletionCandidateRow[]) {
  const headers = [
    "group_key",
    "offer_url",
    "store",
    "product_id",
    "product_slug",
    "product_name",
    "offer_id",
    "price",
    "currency",
    "keep_offer_id",
    "keep_product_id",
    "action",
    "reason",
  ];

  return toCsv(
    headers,
    rows.map((row) =>
      headers.map((header) => row[header as keyof DeletionCandidateRow]),
    ),
  );
}

function skippedCsv(rows: SkippedRow[]) {
  const headers = [
    "group_key",
    "offer_url",
    "confidence",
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

function splitList(value: string) {
  return value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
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

function chunks<T>(items: T[], size: number) {
  const result: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }

  return result;
}

main().catch((error) => {
  console.error("Error generando duplicate-cleanup-apply:");
  console.error(JSON.stringify(error, null, 2));
  process.exitCode = 1;
});
