import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

type ManualDecision = "approve_match" | "keep_separate_variant" | "reject_match";

type LatestProductRow = {
  store: string;
  originalName: string;
  normalizedName: string;
  slug: string;
  matchExactKey: string;
  matchVariantKey: string;
  colors: string;
  ram: string;
  storage: string;
  connectivity: string;
  sim: string;
  brand: string;
  category: string;
  price: string;
  currency: string;
  offerUrl: string;
  imageUrl: string;
  warnings: string;
};

type ManualDecisionRow = {
  match_key: string;
  tienda_a: string;
  producto_a: string;
  url_a: string;
  tienda_b: string;
  producto_b: string;
  url_b: string;
  clasificacion_actual: string;
  decision_sugerida: string;
  manual_decision: ManualDecision | "";
  notas: string;
};

type AppliedDecisionRow = ManualDecisionRow & {
  effective_classification: string;
  effective_source: "manual" | "automatic";
  outcome:
    | "manual_approve_match"
    | "manual_keep_separate_variant"
    | "manual_reject_match"
    | "automatic_classification";
};

type TargetEnrichRow = {
  candidate: {
    target: string;
    store: string;
    productFound: string;
    productNormalizedName: string;
    price: number | null;
    currency: string;
    url: string | null;
  };
  enrichedProduct: string;
  brand: string;
  category: string;
  price: number | null;
  currency: string;
  imageUrl: string | null;
  attributes?: {
    normalizationNotes?: string[];
  };
  warnings: string[];
  errors: string[];
  match: {
    exactKey: string;
    variantKey: string;
  };
};

type CatalogOffer = {
  endpointKey: string;
  store: string;
  productName: string;
  originalName: string;
  normalizedName: string;
  slug: string;
  matchExactKey: string;
  matchVariantKey: string;
  brand: string;
  category: string;
  price: string;
  currency: string;
  offerUrl: string;
  imageUrl: string;
  warnings: string[];
  source: "latest_products" | "manual_decision_pair";
};

type PreviewProduct = {
  preview_product_key: string;
  proposed_name: string;
  brand: string;
  category: string;
  source: "manual_approved" | "auto_exact_key" | "separate";
  offer_count: number;
  stores: string[];
  match_exact_keys: string[];
  manual_match_keys: string[];
  warnings: string[];
};

type PreviewOffer = {
  preview_product_key: string;
  store: string;
  product_name: string;
  price: string;
  currency: string;
  offer_url: string;
  source: CatalogOffer["source"];
  association_reason: string;
  manual_match_keys: string[];
  warnings: string[];
};

type SeparatedPreviewRow = {
  record_type: "manual_pair" | "isolated_product";
  match_key: string;
  tienda_a: string;
  producto_a: string;
  url_a: string;
  tienda_b: string;
  producto_b: string;
  url_b: string;
  reason: string;
  manual_decision: string;
  effective_classification: string;
};

type Issue = {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  match_key: string;
  url: string;
};

type PreviewReport = {
  generatedAt: string;
  dryRun: true;
  inputs: {
    latestProducts: string;
    targetEnrichReport: string;
    manualDecisions: string;
    appliedDecisions: string;
  };
  totals: {
    latestProductsRead: number;
    targetEnrichRowsRead: number;
    catalogOffers: number;
    previewProducts: number;
    previewOffers: number;
    manualDecisionsRead: number;
    manualDecisionsApplied: number;
    approveMatch: number;
    keepSeparateVariant: number;
    rejectMatch: number;
    pendingManualDecisions: number;
    productsWithMultipleStores: number;
    separatedRows: number;
    issues: number;
  };
  products: PreviewProduct[];
  offers: PreviewOffer[];
  separated: SeparatedPreviewRow[];
  appliedDecisions: AppliedDecisionRow[];
  issues: Issue[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const LATEST_PRODUCTS_PATH = path.join(REPORT_DIR, "latest-products.csv");
const TARGET_ENRICH_PATH = path.join(REPORT_DIR, "target-enrich-report.json");
const MANUAL_DECISIONS_PATH = path.join(REPORT_DIR, "manual-match-decisions.csv");
const APPLIED_DECISIONS_JSON_PATH = path.join(
  REPORT_DIR,
  "manual-decisions-applied-report.json",
);
const PREVIEW_JSON_PATH = path.join(REPORT_DIR, "safe-import-preview.json");
const PREVIEW_PRODUCTS_PATH = path.join(REPORT_DIR, "safe-import-products.csv");
const PREVIEW_OFFERS_PATH = path.join(REPORT_DIR, "safe-import-offers.csv");
const PREVIEW_SEPARATED_PATH = path.join(REPORT_DIR, "safe-import-separated.csv");
const PREVIEW_DECISIONS_PATH = path.join(REPORT_DIR, "safe-import-decisions.csv");
const PREVIEW_ISSUES_PATH = path.join(REPORT_DIR, "safe-import-issues.csv");
const PREVIEW_SUMMARY_PATH = path.join(REPORT_DIR, "safe-import-summary.csv");

async function main() {
  const issues: Issue[] = [];
  const latestProducts = await readLatestProducts(issues);
  const targetEnrichRows = await readTargetEnrichRows(issues);
  const manualDecisions = await readManualDecisions();
  const appliedDecisions = await readAppliedDecisions();
  await warnIfAppliedReportIsStale(issues);

  const catalog = buildCatalog({
    latestProducts,
    targetEnrichRows,
    appliedDecisions,
    issues,
  });
  const preview = buildPreview({
    latestProducts,
    targetEnrichRows,
    manualDecisions,
    appliedDecisions,
    catalog,
    issues,
  });

  await writePreview(preview);
  printPreview(preview);
}

async function readLatestProducts(issues: Issue[]) {
  try {
    const raw = await readFile(LATEST_PRODUCTS_PATH, "utf8");
    const [headers, ...rows] = parseCsv(raw);
    const index = indexHeaders(headers);
    const required = [
      "store",
      "original_name",
      "normalized_name",
      "slug",
      "match_exact_key",
      "match_variant_key",
      "brand",
      "category",
      "price",
      "currency",
      "offer_url",
    ];
    assertRequiredHeaders(index, required, LATEST_PRODUCTS_PATH);
    return rows
      .map((row): LatestProductRow => ({
        store: cell(row, index, "store"),
        originalName: cell(row, index, "original_name"),
        normalizedName: cell(row, index, "normalized_name"),
        slug: cell(row, index, "slug"),
        matchExactKey: cell(row, index, "match_exact_key"),
        matchVariantKey: cell(row, index, "match_variant_key"),
        colors: cell(row, index, "colors"),
        ram: cell(row, index, "ram"),
        storage: cell(row, index, "storage"),
        connectivity: cell(row, index, "connectivity"),
        sim: cell(row, index, "sim"),
        brand: cell(row, index, "brand"),
        category: cell(row, index, "category"),
        price: cell(row, index, "price"),
        currency: cell(row, index, "currency"),
        offerUrl: cell(row, index, "offer_url"),
        imageUrl: cell(row, index, "image_url"),
        warnings: cell(row, index, "warnings"),
      }))
      .filter((row) => row.store && row.offerUrl);
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      issues.push({
        severity: "warning",
        code: "missing_latest_products",
        message:
          "No existe data/import/latest-products.csv; el preview usara solo URLs presentes en decisiones manuales.",
        match_key: "",
        url: "",
      });
      return [];
    }
    throw error;
  }
}

async function readTargetEnrichRows(issues: Issue[]) {
  try {
    const raw = await readFile(TARGET_ENRICH_PATH, "utf8");
    const parsed = JSON.parse(raw) as { results?: TargetEnrichRow[] };
    return Array.isArray(parsed.results)
      ? parsed.results.filter((row) => row.candidate?.store && row.candidate?.url)
      : [];
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      issues.push({
        severity: "warning",
        code: "missing_target_enrich_report",
        message:
          "No existe data/import/target-enrich-report.json; algunas URLs de decisiones manuales pueden quedar incompletas.",
        match_key: "",
        url: "",
      });
      return [];
    }
    throw error;
  }
}

async function readManualDecisions() {
  let raw = "";
  try {
    raw = await readFile(MANUAL_DECISIONS_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/manual-match-decisions.csv. Ejecuta primero: npm.cmd run ingest:manual-decisions-export",
    );
  }

  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertRequiredHeaders(
    index,
    [
      "match_key",
      "tienda_a",
      "producto_a",
      "url_a",
      "tienda_b",
      "producto_b",
      "url_b",
      "clasificacion_actual",
      "decision_sugerida",
      "manual_decision",
      "notas",
    ],
    MANUAL_DECISIONS_PATH,
  );
  return rows.map((row, rowIndex): ManualDecisionRow => {
    const matchKey = cell(row, index, "match_key");
    if (!matchKey) {
      throw new Error(`Falta match_key en manual-match-decisions.csv fila ${rowIndex + 2}.`);
    }
    return {
      match_key: matchKey,
      tienda_a: cell(row, index, "tienda_a"),
      producto_a: cell(row, index, "producto_a"),
      url_a: cell(row, index, "url_a"),
      tienda_b: cell(row, index, "tienda_b"),
      producto_b: cell(row, index, "producto_b"),
      url_b: cell(row, index, "url_b"),
      clasificacion_actual: cell(row, index, "clasificacion_actual"),
      decision_sugerida: cell(row, index, "decision_sugerida"),
      manual_decision: parseManualDecision(
        cell(row, index, "manual_decision"),
        rowIndex + 2,
      ),
      notas: cell(row, index, "notas"),
    };
  });
}

async function readAppliedDecisions() {
  let raw = "";
  try {
    raw = await readFile(APPLIED_DECISIONS_JSON_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/manual-decisions-applied-report.json. Ejecuta primero: npm.cmd run ingest:manual-decisions-apply",
    );
  }
  const parsed = JSON.parse(raw) as { rows?: AppliedDecisionRow[] };
  if (!Array.isArray(parsed.rows)) {
    throw new Error(
      "data/import/manual-decisions-applied-report.json no tiene filas validas. Ejecuta de nuevo: npm.cmd run ingest:manual-decisions-apply",
    );
  }
  return parsed.rows.map((row, index) => ({
    ...row,
    manual_decision: parseManualDecision(row.manual_decision ?? "", index + 1),
  }));
}

async function warnIfAppliedReportIsStale(issues: Issue[]) {
  try {
    const [manualStats, appliedStats] = await Promise.all([
      stat(MANUAL_DECISIONS_PATH),
      stat(APPLIED_DECISIONS_JSON_PATH),
    ]);
    if (manualStats.mtimeMs > appliedStats.mtimeMs) {
      issues.push({
        severity: "warning",
        code: "manual_decisions_newer_than_applied_report",
        message:
          "manual-match-decisions.csv es mas nuevo que manual-decisions-applied-report.json. Corre ingest:manual-decisions-apply para refrescar decisiones aplicadas.",
        match_key: "",
        url: "",
      });
    }
  } catch {
    return;
  }
}

function buildCatalog({
  latestProducts,
  targetEnrichRows,
  appliedDecisions,
  issues,
}: {
  latestProducts: LatestProductRow[];
  targetEnrichRows: TargetEnrichRow[];
  appliedDecisions: AppliedDecisionRow[];
  issues: Issue[];
}) {
  const offersByEndpoint = new Map<string, CatalogOffer>();
  const targetByEndpoint = new Map(
    targetEnrichRows
      .filter((row) => row.candidate.url)
      .map((row) => [
        endpointKey(row.candidate.store, row.candidate.url ?? ""),
        row,
      ]),
  );

  for (const row of latestProducts) {
    const offer = offerFromLatestProduct(row);
    const existing = offersByEndpoint.get(offer.endpointKey);
    if (existing) {
      issues.push({
        severity: "warning",
        code: "duplicate_latest_product_url",
        message: `URL duplicada en latest-products.csv; se conserva la primera oferta (${existing.productName}).`,
        match_key: "",
        url: offer.offerUrl,
      });
      continue;
    }
    offersByEndpoint.set(offer.endpointKey, offer);
  }

  for (const decision of appliedDecisions) {
    addManualEndpoint(offersByEndpoint, {
      store: decision.tienda_a,
      productName: decision.producto_a,
      url: decision.url_a,
      matchKey: decision.match_key,
      targetByEndpoint,
      issues,
    });
    addManualEndpoint(offersByEndpoint, {
      store: decision.tienda_b,
      productName: decision.producto_b,
      url: decision.url_b,
      matchKey: decision.match_key,
      targetByEndpoint,
      issues,
    });
  }

  return Array.from(offersByEndpoint.values());
}

function offerFromLatestProduct(row: LatestProductRow): CatalogOffer {
  return {
    endpointKey: endpointKey(row.store, row.offerUrl),
    store: row.store,
    productName: row.normalizedName || row.originalName,
    originalName: row.originalName,
    normalizedName: row.normalizedName,
    slug: row.slug,
    matchExactKey: row.matchExactKey,
    matchVariantKey: row.matchVariantKey,
    brand: row.brand,
    category: row.category,
    price: row.price,
    currency: row.currency,
    offerUrl: row.offerUrl,
    imageUrl: row.imageUrl,
    warnings: splitList(row.warnings),
    source: "latest_products",
  };
}

function offerFromTargetEnrich(row: TargetEnrichRow): CatalogOffer {
  const url = row.candidate.url ?? "";
  const price = row.price ?? row.candidate.price;
  return {
    endpointKey: endpointKey(row.candidate.store, url),
    store: row.candidate.store,
    productName:
      row.enrichedProduct ||
      row.candidate.productNormalizedName ||
      row.candidate.productFound,
    originalName: row.candidate.productFound,
    normalizedName: row.enrichedProduct || row.candidate.productNormalizedName,
    slug: "",
    matchExactKey: row.match.exactKey,
    matchVariantKey: row.match.variantKey,
    brand: row.brand,
    category: row.category,
    price: price === null ? "" : String(price),
    currency: row.currency || row.candidate.currency || "PYG",
    offerUrl: url,
    imageUrl: row.imageUrl ?? "",
    warnings: uniqueSorted([
      "filled_from_target_enrich_report",
      ...(row.warnings ?? []),
      ...(row.errors ?? []).map((error) => `target_enrich_error:${error}`),
      ...(row.attributes?.normalizationNotes ?? []),
    ]),
    source: "manual_decision_pair",
  };
}

function addManualEndpoint(
  offersByEndpoint: Map<string, CatalogOffer>,
  input: {
    store: string;
    productName: string;
    url: string;
    matchKey: string;
    targetByEndpoint: Map<string, TargetEnrichRow>;
    issues: Issue[];
  },
) {
  if (!input.store || !input.url) {
    input.issues.push({
      severity: "warning",
      code: "manual_decision_missing_endpoint",
      message: "Una decision manual no tiene tienda o URL completa.",
      match_key: input.matchKey,
      url: input.url,
    });
    return;
  }
  const key = endpointKey(input.store, input.url);
  if (offersByEndpoint.has(key)) return;
  const targetRow = input.targetByEndpoint.get(key);
  if (targetRow) {
    offersByEndpoint.set(key, offerFromTargetEnrich(targetRow));
    return;
  }
  const inferred = inferPublicProductFacts(input.productName);
  offersByEndpoint.set(key, {
    endpointKey: key,
    store: input.store,
    productName: input.productName,
    originalName: input.productName,
    normalizedName: input.productName,
    slug: "",
    matchExactKey: "",
    matchVariantKey: "",
    brand: inferred.brand,
    category: inferred.category,
    price: "",
    currency: "",
    offerUrl: input.url,
    imageUrl: "",
    warnings: uniqueSorted([
      "missing_latest_product_row_for_manual_url",
      "missing_target_enrich_row_for_manual_url",
      ...(inferred.brand ? ["brand_inferred_from_name"] : []),
      ...(inferred.category ? ["category_inferred_from_name"] : []),
    ]),
    source: "manual_decision_pair",
  });
}

function buildPreview({
  latestProducts,
  targetEnrichRows,
  manualDecisions,
  appliedDecisions,
  catalog,
  issues,
}: {
  latestProducts: LatestProductRow[];
  targetEnrichRows: TargetEnrichRow[];
  manualDecisions: ManualDecisionRow[];
  appliedDecisions: AppliedDecisionRow[];
  catalog: CatalogOffer[];
  issues: Issue[];
}): PreviewReport {
  const union = new UnionFind(catalog.map((offer) => offer.endpointKey));
  const appliedByKey = new Map(appliedDecisions.map((row) => [row.match_key, row]));
  const separationPairs = new Set(
    appliedDecisions
      .filter(
        (row) =>
          row.manual_decision === "keep_separate_variant" ||
          row.manual_decision === "reject_match",
      )
      .map((row) => pairKey(endpointKey(row.tienda_a, row.url_a), endpointKey(row.tienda_b, row.url_b))),
  );

  unionAutomaticExactMatches({
    catalog,
    union,
    separationPairs,
    issues,
  });
  unionManualApprovals({
    appliedDecisions,
    union,
    separationPairs,
    issues,
  });

  const manualMatchKeysByEndpoint = manualKeysByEndpoint(appliedDecisions);
  const productGroups = groupOffers(catalog, union);
  const products = productGroups.map((group) =>
    previewProductForGroup(group, appliedDecisions, manualMatchKeysByEndpoint),
  );
  const productKeyByEndpoint = productKeyMap(productGroups, products);
  const offers = catalog
    .map((offer) =>
      previewOfferForCatalogOffer({
        offer,
        productKey: productKeyByEndpoint.get(offer.endpointKey) ?? "",
        product: products.find(
          (item) => item.preview_product_key === productKeyByEndpoint.get(offer.endpointKey),
        ),
        manualMatchKeys: manualMatchKeysByEndpoint.get(offer.endpointKey) ?? [],
      }),
    )
    .sort(comparePreviewOffers);
  const separated = separatedRows({
    catalog,
    products,
    appliedDecisions,
    productKeyByEndpoint,
  });

  const manualApplied = appliedDecisions.filter((row) => row.manual_decision);
  const counts = countManualDecisions(manualDecisions);
  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    inputs: {
      latestProducts: path.relative(process.cwd(), LATEST_PRODUCTS_PATH),
      targetEnrichReport: path.relative(process.cwd(), TARGET_ENRICH_PATH),
      manualDecisions: path.relative(process.cwd(), MANUAL_DECISIONS_PATH),
      appliedDecisions: path.relative(process.cwd(), APPLIED_DECISIONS_JSON_PATH),
    },
    totals: {
      latestProductsRead: latestProducts.length,
      targetEnrichRowsRead: targetEnrichRows.length,
      catalogOffers: catalog.length,
      previewProducts: products.length,
      previewOffers: offers.length,
      manualDecisionsRead: manualDecisions.length,
      manualDecisionsApplied: manualApplied.length,
      approveMatch: counts.approve_match,
      keepSeparateVariant: counts.keep_separate_variant,
      rejectMatch: counts.reject_match,
      pendingManualDecisions: counts.pending,
      productsWithMultipleStores: products.filter((product) => product.stores.length > 1)
        .length,
      separatedRows: separated.length,
      issues: issues.length,
    },
    products: products.sort(comparePreviewProducts),
    offers,
    separated,
    appliedDecisions: appliedByKey.size > 0 ? Array.from(appliedByKey.values()) : [],
    issues,
  };
}

function unionAutomaticExactMatches({
  catalog,
  union,
  separationPairs,
  issues,
}: {
  catalog: CatalogOffer[];
  union: UnionFind;
  separationPairs: Set<string>;
  issues: Issue[];
}) {
  const byExactKey = groupBy(
    catalog.filter((offer) => offer.matchExactKey),
    (offer) => offer.matchExactKey,
  );

  for (const [exactKey, group] of byExactKey.entries()) {
    if (group.length < 2) continue;
    if (hasSeparationInside(group.map((offer) => offer.endpointKey), separationPairs)) {
      issues.push({
        severity: "warning",
        code: "auto_exact_group_skipped_due_manual_separation",
        message: `Se omite union automatica por match_exact_key porque existe decision manual de separar (${exactKey}).`,
        match_key: "",
        url: "",
      });
      continue;
    }
    for (const offer of group.slice(1)) union.union(group[0].endpointKey, offer.endpointKey);
  }
}

function unionManualApprovals({
  appliedDecisions,
  union,
  separationPairs,
  issues,
}: {
  appliedDecisions: AppliedDecisionRow[];
  union: UnionFind;
  separationPairs: Set<string>;
  issues: Issue[];
}) {
  for (const decision of appliedDecisions) {
    if (decision.manual_decision !== "approve_match") continue;
    const left = endpointKey(decision.tienda_a, decision.url_a);
    const right = endpointKey(decision.tienda_b, decision.url_b);
    const conflict = union.wouldConflictWithSeparation(left, right, separationPairs);
    if (conflict) {
      issues.push({
        severity: "error",
        code: "manual_approve_conflicts_with_manual_separation",
        message: `approve_match ${decision.match_key} entra en conflicto con una decision de separar (${conflict}). No se une en preview.`,
        match_key: decision.match_key,
        url: `${decision.url_a} | ${decision.url_b}`,
      });
      continue;
    }
    union.union(left, right);
  }
}

function groupOffers(catalog: CatalogOffer[], union: UnionFind) {
  return Array.from(groupBy(catalog, (offer) => union.find(offer.endpointKey)).values());
}

function previewProductForGroup(
  group: CatalogOffer[],
  appliedDecisions: AppliedDecisionRow[],
  manualMatchKeysByEndpoint: Map<string, string[]>,
): PreviewProduct {
  const manualMatchKeys = uniqueSorted(
    group.flatMap((offer) => manualMatchKeysByEndpoint.get(offer.endpointKey) ?? []),
  );
  const hasManualApprove = appliedDecisions.some((decision) => {
    if (decision.manual_decision !== "approve_match") return false;
    const left = endpointKey(decision.tienda_a, decision.url_a);
    const right = endpointKey(decision.tienda_b, decision.url_b);
    return group.some((offer) => offer.endpointKey === left) && group.some((offer) => offer.endpointKey === right);
  });
  const source = hasManualApprove
    ? "manual_approved"
    : group.length > 1
      ? "auto_exact_key"
      : "separate";
  const matchExactKeys = uniqueSorted(group.map((offer) => offer.matchExactKey).filter(Boolean));

  return {
    preview_product_key: previewProductKey(source, group),
    proposed_name: chooseProductName(group),
    brand: firstNonEmpty(group.map((offer) => offer.brand)),
    category: firstNonEmpty(group.map((offer) => offer.category)),
    source,
    offer_count: group.length,
    stores: uniqueSorted(group.map((offer) => offer.store)),
    match_exact_keys: matchExactKeys,
    manual_match_keys: manualMatchKeys,
    warnings: uniqueSorted(group.flatMap((offer) => offer.warnings)),
  };
}

function productKeyMap(groups: CatalogOffer[][], products: PreviewProduct[]) {
  const map = new Map<string, string>();
  groups.forEach((group, index) => {
    const product = products[index];
    for (const offer of group) map.set(offer.endpointKey, product.preview_product_key);
  });
  return map;
}

function previewOfferForCatalogOffer({
  offer,
  productKey,
  product,
  manualMatchKeys,
}: {
  offer: CatalogOffer;
  productKey: string;
  product: PreviewProduct | undefined;
  manualMatchKeys: string[];
}): PreviewOffer {
  const associationReason =
    product?.source === "manual_approved"
      ? "manual_approve_match"
      : product?.source === "auto_exact_key"
        ? "auto_match_exact_key"
        : "kept_separate";
  return {
    preview_product_key: productKey,
    store: offer.store,
    product_name: offer.productName,
    price: offer.price,
    currency: offer.currency,
    offer_url: offer.offerUrl,
    source: offer.source,
    association_reason: associationReason,
    manual_match_keys: manualMatchKeys,
    warnings: offer.warnings,
  };
}

function separatedRows({
  catalog,
  products,
  appliedDecisions,
  productKeyByEndpoint,
}: {
  catalog: CatalogOffer[];
  products: PreviewProduct[];
  appliedDecisions: AppliedDecisionRow[];
  productKeyByEndpoint: Map<string, string>;
}) {
  const rows: SeparatedPreviewRow[] = [];
  for (const decision of appliedDecisions) {
    if (decision.manual_decision === "approve_match") continue;
    rows.push({
      record_type: "manual_pair",
      match_key: decision.match_key,
      tienda_a: decision.tienda_a,
      producto_a: decision.producto_a,
      url_a: decision.url_a,
      tienda_b: decision.tienda_b,
      producto_b: decision.producto_b,
      url_b: decision.url_b,
      reason: decision.manual_decision
        ? decision.manual_decision
        : decision.effective_classification || decision.clasificacion_actual,
      manual_decision: decision.manual_decision,
      effective_classification: decision.effective_classification,
    });
  }

  const productByKey = new Map(products.map((product) => [product.preview_product_key, product]));
  for (const offer of catalog) {
    const productKey = productKeyByEndpoint.get(offer.endpointKey) ?? "";
    const product = productByKey.get(productKey);
    if (!product || product.offer_count > 1) continue;
    rows.push({
      record_type: "isolated_product",
      match_key: productKey,
      tienda_a: offer.store,
      producto_a: offer.productName,
      url_a: offer.offerUrl,
      tienda_b: "",
      producto_b: "",
      url_b: "",
      reason: "no_manual_approve_match",
      manual_decision: "",
      effective_classification: "kept_separate",
    });
  }
  return rows.sort((left, right) => left.match_key.localeCompare(right.match_key));
}

async function writePreview(report: PreviewReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(PREVIEW_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(PREVIEW_PRODUCTS_PATH, productsCsv(report.products)),
    writeFile(PREVIEW_OFFERS_PATH, offersCsv(report.offers)),
    writeFile(PREVIEW_SEPARATED_PATH, separatedCsv(report.separated)),
    writeFile(PREVIEW_DECISIONS_PATH, decisionsCsv(report.appliedDecisions)),
    writeFile(PREVIEW_ISSUES_PATH, issuesCsv(report.issues)),
    writeFile(PREVIEW_SUMMARY_PATH, summaryCsv(report)),
  ]);
}

function productsCsv(products: PreviewProduct[]) {
  return toCsv(
    [
      "preview_product_key",
      "proposed_name",
      "brand",
      "category",
      "source",
      "offer_count",
      "stores",
      "match_exact_keys",
      "manual_match_keys",
      "warnings",
    ],
    products.map((product) => [
      product.preview_product_key,
      product.proposed_name,
      product.brand,
      product.category,
      product.source,
      String(product.offer_count),
      product.stores.join("|"),
      product.match_exact_keys.join("|"),
      product.manual_match_keys.join("|"),
      product.warnings.join("|"),
    ]),
  );
}

function offersCsv(offers: PreviewOffer[]) {
  return toCsv(
    [
      "preview_product_key",
      "store",
      "product_name",
      "price",
      "currency",
      "offer_url",
      "source",
      "association_reason",
      "manual_match_keys",
      "warnings",
    ],
    offers.map((offer) => [
      offer.preview_product_key,
      offer.store,
      offer.product_name,
      offer.price,
      offer.currency,
      offer.offer_url,
      offer.source,
      offer.association_reason,
      offer.manual_match_keys.join("|"),
      offer.warnings.join("|"),
    ]),
  );
}

function separatedCsv(rows: SeparatedPreviewRow[]) {
  return toCsv(
    [
      "record_type",
      "match_key",
      "tienda_a",
      "producto_a",
      "url_a",
      "tienda_b",
      "producto_b",
      "url_b",
      "reason",
      "manual_decision",
      "effective_classification",
    ],
    rows.map((row) => [
      row.record_type,
      row.match_key,
      row.tienda_a,
      row.producto_a,
      row.url_a,
      row.tienda_b,
      row.producto_b,
      row.url_b,
      row.reason,
      row.manual_decision,
      row.effective_classification,
    ]),
  );
}

function decisionsCsv(rows: AppliedDecisionRow[]) {
  return toCsv(
    [
      "match_key",
      "tienda_a",
      "producto_a",
      "url_a",
      "tienda_b",
      "producto_b",
      "url_b",
      "clasificacion_actual",
      "decision_sugerida",
      "manual_decision",
      "effective_classification",
      "effective_source",
      "outcome",
      "notas",
    ],
    rows.map((row) => [
      row.match_key,
      row.tienda_a,
      row.producto_a,
      row.url_a,
      row.tienda_b,
      row.producto_b,
      row.url_b,
      row.clasificacion_actual,
      row.decision_sugerida,
      row.manual_decision,
      row.effective_classification,
      row.effective_source,
      row.outcome,
      row.notas,
    ]),
  );
}

function issuesCsv(issues: Issue[]) {
  return toCsv(
    ["severity", "code", "message", "match_key", "url"],
    issues.map((issue) => [
      issue.severity,
      issue.code,
      issue.message,
      issue.match_key,
      issue.url,
    ]),
  );
}

function summaryCsv(report: PreviewReport) {
  return toCsv(
    ["metric", "value"],
    Object.entries(report.totals).map(([key, value]) => [key, String(value)]),
  );
}

function printPreview(report: PreviewReport) {
  console.log("Safe import preview (dry-run local)");
  console.log(`- latest-products leidos: ${report.totals.latestProductsRead}`);
  console.log(`- target-enrich rows leidas: ${report.totals.targetEnrichRowsRead}`);
  console.log(`- ofertas en catalogo preview: ${report.totals.catalogOffers}`);
  console.log(`- productos que se crearian: ${report.totals.previewProducts}`);
  console.log(`- ofertas que se asociarian: ${report.totals.previewOffers}`);
  console.log(
    `- productos con ofertas de mas de una tienda: ${report.totals.productsWithMultipleStores}`,
  );
  console.log(`- decisiones manuales leidas: ${report.totals.manualDecisionsRead}`);
  console.log(`- decisiones manuales aplicadas: ${report.totals.manualDecisionsApplied}`);
  console.log(`- approve_match: ${report.totals.approveMatch}`);
  console.log(`- keep_separate_variant: ${report.totals.keepSeparateVariant}`);
  console.log(`- reject_match: ${report.totals.rejectMatch}`);
  console.log(`- pendientes: ${report.totals.pendingManualDecisions}`);
  console.log(`- filas separadas reportadas: ${report.totals.separatedRows}`);
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/safe-import-preview.json");
  console.log("- productos CSV: data/import/safe-import-products.csv");
  console.log("- ofertas CSV: data/import/safe-import-offers.csv");
  console.log("- separados CSV: data/import/safe-import-separated.csv");
  console.log("- decisiones CSV: data/import/safe-import-decisions.csv");
  console.log("- issues CSV: data/import/safe-import-issues.csv");
  console.log("- resumen CSV: data/import/safe-import-summary.csv");
}

function countManualDecisions(rows: ManualDecisionRow[]) {
  return {
    approve_match: rows.filter((row) => row.manual_decision === "approve_match").length,
    keep_separate_variant: rows.filter(
      (row) => row.manual_decision === "keep_separate_variant",
    ).length,
    reject_match: rows.filter((row) => row.manual_decision === "reject_match").length,
    pending: rows.filter((row) => !row.manual_decision).length,
  };
}

function previewProductKey(source: PreviewProduct["source"], group: CatalogOffer[]) {
  const manualSource = group
    .map((offer) => offer.endpointKey)
    .sort()
    .join("||");
  const exactKeys = uniqueSorted(group.map((offer) => offer.matchExactKey).filter(Boolean));
  const prefix = source === "manual_approved" ? "manual" : source === "auto_exact_key" ? "auto" : "separate";
  const seed = exactKeys.join("||") || manualSource;
  return `${prefix}_${hash(seed)}`;
}

function chooseProductName(group: CatalogOffer[]) {
  return (
    group
      .map((offer) => offer.normalizedName || offer.productName)
      .filter(Boolean)
      .sort((left, right) => left.length - right.length || left.localeCompare(right))[0] ??
    "Producto sin nombre"
  );
}

function manualKeysByEndpoint(appliedDecisions: AppliedDecisionRow[]) {
  const map = new Map<string, string[]>();
  for (const decision of appliedDecisions) {
    for (const key of [
      endpointKey(decision.tienda_a, decision.url_a),
      endpointKey(decision.tienda_b, decision.url_b),
    ]) {
      const keys = map.get(key) ?? [];
      keys.push(decision.match_key);
      map.set(key, uniqueSorted(keys));
    }
  }
  return map;
}

function hasSeparationInside(endpoints: string[], separationPairs: Set<string>) {
  for (let leftIndex = 0; leftIndex < endpoints.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < endpoints.length; rightIndex += 1) {
      if (separationPairs.has(pairKey(endpoints[leftIndex], endpoints[rightIndex]))) {
        return true;
      }
    }
  }
  return false;
}

function endpointKey(store: string, url: string) {
  return `${store.trim().toLowerCase()}|${normalizeUrl(url)}`;
}

function pairKey(left: string, right: string) {
  return [left, right].sort().join("||");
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

function parseManualDecision(value: string, rowNumber: number): ManualDecision | "" {
  const clean = value.trim();
  if (!clean) return "";
  if (
    clean === "approve_match" ||
    clean === "keep_separate_variant" ||
    clean === "reject_match"
  ) {
    return clean;
  }
  throw new Error(
    `manual_decision invalida en fila ${rowNumber}: "${value}". Valores permitidos: approve_match, keep_separate_variant, reject_match o vacio.`,
  );
}

function comparePreviewProducts(left: PreviewProduct, right: PreviewProduct) {
  return (
    right.offer_count - left.offer_count ||
    right.stores.length - left.stores.length ||
    left.source.localeCompare(right.source) ||
    left.proposed_name.localeCompare(right.proposed_name)
  );
}

function comparePreviewOffers(left: PreviewOffer, right: PreviewOffer) {
  return (
    left.preview_product_key.localeCompare(right.preview_product_key) ||
    left.store.localeCompare(right.store) ||
    left.product_name.localeCompare(right.product_name)
  );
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

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort();
}

function firstNonEmpty(values: string[]) {
  return values.find((value) => value.trim()) ?? "";
}

function inferPublicProductFacts(name: string) {
  const value = stripDiacritics(name).toLowerCase();
  const brandRules: Array<[string, RegExp]> = [
    ["Apple", /\b(apple|iphone|ipad|macbook|airpods)\b/],
    ["Samsung", /\b(samsung|galaxy)\b/],
    ["Xiaomi", /\b(xiaomi|redmi|poco)\b/],
    ["JBL", /\bjbl\b/],
    ["Sony", /\b(sony|playstation|ps5|ps4)\b/],
    ["Lenovo", /\blenovo\b/],
    ["Asus", /\basus\b/],
    ["HP", /\bhp\b/],
    ["Dell", /\bdell\b/],
    ["Realme", /\brealme\b/],
    ["QCY", /\bqcy\b/],
  ];
  const categoryRules: Array<[string, RegExp]> = [
    ["celulares", /\b(iphone|galaxy|redmi|poco|realme|celular|smartphone)\b/],
    ["notebooks", /\b(notebook|laptop|macbook|ideapad|vivobook|thinkpad|omnibook|inspiron)\b/],
    ["auriculares", /\b(auricular|audifono|audifono|buds|airpods|headset|tune)\b/],
    ["smartwatches", /\b(smartwatch|watch|band|reloj)\b/],
    ["consolas", /\b(playstation|ps5|ps4|xbox|nintendo|switch|consola)\b/],
    ["tablets", /\b(ipad|tablet)\b/],
    ["accesorios", /\b(cargador|cable|adaptador|power bank|pendrive|mouse|teclado)\b/],
  ];

  return {
    brand: brandRules.find(([, pattern]) => pattern.test(value))?.[0] ?? "",
    category: categoryRules.find(([, pattern]) => pattern.test(value))?.[0] ?? "",
  };
}

function splitList(value: string) {
  return value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
}

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 20);
}

class UnionFind {
  private parent = new Map<string, string>();

  constructor(values: string[]) {
    for (const value of values) this.parent.set(value, value);
  }

  find(value: string): string {
    const parent = this.parent.get(value);
    if (!parent) {
      this.parent.set(value, value);
      return value;
    }
    if (parent === value) return value;
    const root = this.find(parent);
    this.parent.set(value, root);
    return root;
  }

  union(left: string, right: string) {
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot === rightRoot) return;
    this.parent.set(rightRoot, leftRoot);
  }

  members(rootValue: string) {
    const root = this.find(rootValue);
    return Array.from(this.parent.keys()).filter((value) => this.find(value) === root);
  }

  wouldConflictWithSeparation(
    left: string,
    right: string,
    separationPairs: Set<string>,
  ) {
    const leftMembers = this.members(left);
    const rightMembers = this.members(right);
    for (const leftMember of leftMembers) {
      for (const rightMember of rightMembers) {
        const key = pairKey(leftMember, rightMember);
        if (separationPairs.has(key)) return key;
      }
    }
    return null;
  }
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

function assertRequiredHeaders(
  index: Map<string, number>,
  headers: string[],
  filePath: string,
) {
  const missing = headers.filter((header) => !index.has(header));
  if (missing.length > 0) {
    throw new Error(`${filePath} no tiene columnas requeridas: ${missing.join(", ")}`);
  }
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
