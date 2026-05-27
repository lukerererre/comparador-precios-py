import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminClient,
  getSupabaseEnvironmentSummary,
  loadEnvironment,
} from "./supabase";

type ExecuteMode = "dry-run" | "execute";
type ImportStatus = "ready" | "blocked";
type UpsertAction = "create" | "update" | "upsert_planned" | "blocked";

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
  source: "latest_products" | "manual_decision_pair";
  association_reason: string;
  manual_match_keys: string[];
  warnings: string[];
};

type PreviewSeparatedRow = {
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

type PreviewDecisionRow = {
  match_key: string;
  tienda_a: string;
  producto_a: string;
  url_a: string;
  tienda_b: string;
  producto_b: string;
  url_b: string;
  clasificacion_actual: string;
  decision_sugerida: string;
  manual_decision: string;
  effective_classification: string;
  effective_source: string;
  outcome: string;
  notas: string;
};

type PreviewIssue = {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  match_key: string;
  url: string;
};

type PreviewReport = {
  generatedAt: string;
  dryRun: true;
  products: PreviewProduct[];
  offers: PreviewOffer[];
  separated: PreviewSeparatedRow[];
  appliedDecisions: PreviewDecisionRow[];
  issues: PreviewIssue[];
};

type PlannedProduct = {
  preview_product_key: string;
  slug: string;
  name: string;
  brand_slug: string;
  brand_name: string;
  category_slug: string;
  source: PreviewProduct["source"];
  offer_count: number;
  stores: string[];
  manual_match_keys: string[];
  status: ImportStatus;
  action: UpsertAction;
  issues: string[];
};

type PlannedOffer = {
  preview_product_key: string;
  product_slug: string;
  store_slug: string;
  product_name: string;
  price: number | null;
  currency: string;
  offer_url: string;
  source_type: "scraped";
  availability: "unknown";
  association_reason: string;
  manual_match_keys: string[];
  status: ImportStatus;
  action: UpsertAction;
  issues: string[];
};

type ApplyIssue = {
  severity: "warning" | "error";
  code: string;
  message: string;
  preview_product_key: string;
  offer_url: string;
};

type StoreSummary = {
  store: string;
  offersReady: number;
  offersBlocked: number;
};

type DbPlan = {
  productActions: Map<string, UpsertAction>;
  offerActions: Map<string, UpsertAction>;
};

type ApplyReport = {
  generatedAt: string;
  mode: ExecuteMode;
  dryRun: boolean;
  executed: boolean;
  inputs: {
    preview: string;
    schema: string;
  };
  schema: {
    source: "supabase/schema.sql";
    tablesVerified: string[];
    prismaSchemaFound: boolean;
  };
  totals: {
    previewProductsRead: number;
    previewOffersRead: number;
    productsReady: number;
    productsBlocked: number;
    offersReady: number;
    offersBlocked: number;
    separatedRows: number;
    manualDecisionsApplied: number;
    previewIssues: number;
    applyIssues: number;
    productsCreatedOrUpdated: number;
    offersCreatedOrUpdated: number;
  };
  storeSummary: StoreSummary[];
  products: PlannedProduct[];
  offers: PlannedOffer[];
  separated: PreviewSeparatedRow[];
  appliedDecisions: PreviewDecisionRow[];
  issues: ApplyIssue[];
};

type IdRow = {
  id: string;
  slug: string;
};

type OfferIdRow = {
  id: string;
  product_id: string;
  store_id: string;
  offer_url: string;
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const PREVIEW_PATH = path.join(REPORT_DIR, "safe-import-preview.json");
const SCHEMA_PATH = path.join(process.cwd(), "supabase", "schema.sql");
const PRISMA_SCHEMA_PATH = path.join(process.cwd(), "prisma", "schema.prisma");
const APPLY_REPORT_PATH = path.join(REPORT_DIR, "safe-import-apply-report.json");
const APPLY_PRODUCTS_PATH = path.join(REPORT_DIR, "safe-import-apply-products.csv");
const APPLY_OFFERS_PATH = path.join(REPORT_DIR, "safe-import-apply-offers.csv");
const APPLY_ISSUES_PATH = path.join(REPORT_DIR, "safe-import-apply-issues.csv");
const APPLY_SUMMARY_PATH = path.join(REPORT_DIR, "safe-import-apply-summary.csv");

const REQUIRED_SCHEMA: Record<string, string[]> = {
  stores: ["id", "slug", "name", "website_url", "trust_level", "is_active"],
  categories: ["id", "slug", "name", "description", "icon_name", "sort_order"],
  brands: ["id", "slug", "name"],
  products: [
    "id",
    "slug",
    "name",
    "description",
    "image_url",
    "category_id",
    "brand_id",
    "is_popular",
  ],
  offers: [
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
  ],
};

const STORE_INFO: Record<string, { name: string; website_url: string; trust_level: string }> = {
  cellshop: {
    name: "Cellshop",
    website_url: "https://cellshop.com.py/",
    trust_level: "alta",
  },
  tupi: {
    name: "Tupi",
    website_url: "https://www.tupi.com.py/",
    trust_level: "media",
  },
  megaelectronicos: {
    name: "Mega Electronicos",
    website_url: "https://www.megaelectronicos.com.py/",
    trust_level: "media",
  },
  nissei: {
    name: "Nissei",
    website_url: "https://nissei.com/py/",
    trust_level: "media",
  },
};

const CATEGORY_INFO: Record<string, { name: string; description: string; icon_name: string; sort_order: number }> = {
  celulares: {
    name: "Celulares",
    description: "Smartphones y telefonos moviles.",
    icon_name: "smartphone",
    sort_order: 10,
  },
  notebooks: {
    name: "Notebooks",
    description: "Notebooks, laptops y computadoras portatiles.",
    icon_name: "laptop",
    sort_order: 20,
  },
  auriculares: {
    name: "Auriculares",
    description: "Auriculares, earbuds y headsets.",
    icon_name: "headphones",
    sort_order: 30,
  },
  smartwatches: {
    name: "Smartwatches",
    description: "Relojes inteligentes y bandas.",
    icon_name: "watch",
    sort_order: 40,
  },
  consolas: {
    name: "Consolas",
    description: "Consolas, controles y videojuegos.",
    icon_name: "gamepad-2",
    sort_order: 50,
  },
  tablets: {
    name: "Tablets",
    description: "Tablets y iPads.",
    icon_name: "tablet",
    sort_order: 60,
  },
  accesorios: {
    name: "Accesorios",
    description: "Cables, cargadores, adaptadores y accesorios tech.",
    icon_name: "cable",
    sort_order: 70,
  },
};

async function main() {
  const mode = parseMode(process.argv.slice(2));
  const preview = await readPreviewReport();
  const schema = await verifyLocalSchema();
  const issues = preview.issues.map((issue): ApplyIssue => ({
    severity: issue.severity === "info" ? "warning" : issue.severity,
    code: `preview_${issue.code}`,
    message: issue.message,
    preview_product_key: issue.match_key,
    offer_url: issue.url,
  }));
  const products = planProducts(preview.products, issues);
  const offers = planOffers(preview.offers, products, issues);
  const dbPlan =
    mode === "execute"
      ? await readDbPlan({
          products: products.filter((product) => product.status === "ready"),
          offers: offers.filter((offer) => offer.status === "ready"),
        })
      : null;

  applyDbPlan(products, offers, dbPlan);

  if (mode === "execute" && issues.length > 0) {
    const report = buildReport({
      mode,
      preview,
      schema,
      products,
      offers,
      issues,
      executed: false,
      productsAffected: 0,
      offersAffected: 0,
    });
    await writeReport(report);
    printReport(report);
    throw new Error(
      `Import bloqueado: hay ${issues.length} issue(s). Revisar data/import/safe-import-apply-issues.csv.`,
    );
  }

  let productsAffected = 0;
  let offersAffected = 0;
  if (mode === "execute") {
    const result = await executeImport({ products, offers });
    productsAffected = result.productsAffected;
    offersAffected = result.offersAffected;
  }

  const report = buildReport({
    mode,
    preview,
    schema,
    products,
    offers,
    issues,
    executed: mode === "execute",
    productsAffected,
    offersAffected,
  });
  await writeReport(report);
  printReport(report);
}

function parseMode(args: string[]): ExecuteMode {
  if (args.includes("--execute")) return "execute";
  return "dry-run";
}

async function readPreviewReport(): Promise<PreviewReport> {
  try {
    const raw = await readFile(PREVIEW_PATH, "utf8");
    const parsed = JSON.parse(raw) as PreviewReport;
    if (!Array.isArray(parsed.products) || !Array.isArray(parsed.offers)) {
      throw new Error("safe-import-preview.json no tiene products/offers validos.");
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      throw new Error(
        "No existe data/import/safe-import-preview.json. Ejecuta primero: npm.cmd run ingest:safe-import-preview",
      );
    }
    throw error;
  }
}

async function verifyLocalSchema() {
  const schemaSql = await readFile(SCHEMA_PATH, "utf8");
  const schemaColumns = parseSchemaColumns(schemaSql);
  const missing: string[] = [];

  for (const [table, columns] of Object.entries(REQUIRED_SCHEMA)) {
    const actual = schemaColumns.get(table) ?? new Set<string>();
    for (const column of columns) {
      if (!actual.has(column)) missing.push(`${table}.${column}`);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `supabase/schema.sql no tiene columnas requeridas: ${missing.join(", ")}`,
    );
  }

  return {
    source: "supabase/schema.sql" as const,
    tablesVerified: Object.keys(REQUIRED_SCHEMA),
    prismaSchemaFound: await fileExists(PRISMA_SCHEMA_PATH),
  };
}

function parseSchemaColumns(schemaSql: string) {
  const tables = new Map<string, Set<string>>();
  const tablePattern =
    /create table if not exists\s+([a-z_]+)\s*\(([\s\S]*?)\n\);/gi;

  for (const match of schemaSql.matchAll(tablePattern)) {
    const table = match[1];
    const body = match[2];
    const columns = new Set<string>();
    for (const rawLine of body.split("\n")) {
      const line = rawLine.trim();
      const column = line.match(/^([a-z_]+)\s+/i)?.[1];
      if (!column) continue;
      if (
        [
          "constraint",
          "primary",
          "foreign",
          "unique",
          "check",
        ].includes(column.toLowerCase())
      ) {
        continue;
      }
      columns.add(column.toLowerCase());
    }
    tables.set(table, columns);
  }

  return tables;
}

async function fileExists(filePath: string) {
  try {
    await readFile(filePath, "utf8");
    return true;
  } catch {
    return false;
  }
}

function planProducts(
  previewProducts: PreviewProduct[],
  issues: ApplyIssue[],
): PlannedProduct[] {
  const planned = previewProducts.map((product) => {
    const productIssues: string[] = [];
    if (!product.preview_product_key) productIssues.push("missing_preview_product_key");
    if (!product.proposed_name) productIssues.push("missing_product_name");
    if (!product.brand) productIssues.push("missing_brand");
    if (!product.category) productIssues.push("missing_category");
    if (!CATEGORY_INFO[product.category]) {
      productIssues.push(`unsupported_category:${product.category || "none"}`);
    }
    if (product.stores.length > 1 && product.source !== "manual_approved") {
      productIssues.push("cross_store_product_without_manual_approve");
    }

    const slug = productSlug(product);
    for (const issue of productIssues) {
      issues.push({
        severity: "error",
        code: issue.split(":")[0],
        message: `Producto bloqueado: ${issue}`,
        preview_product_key: product.preview_product_key,
        offer_url: "",
      });
    }

    return {
      preview_product_key: product.preview_product_key,
      slug,
      name: product.proposed_name,
      brand_slug: slugify(product.brand),
      brand_name: product.brand,
      category_slug: product.category,
      source: product.source,
      offer_count: product.offer_count,
      stores: product.stores,
      manual_match_keys: product.manual_match_keys,
      status: productIssues.length > 0 ? "blocked" : "ready",
      action: productIssues.length > 0 ? "blocked" : "upsert_planned",
      issues: productIssues,
    } satisfies PlannedProduct;
  });

  const slugCounts = countValues(planned.map((product) => product.slug));
  for (const product of planned) {
    if (slugCounts.get(product.slug)! > 1) {
      product.status = "blocked";
      product.action = "blocked";
      product.issues.push("duplicate_product_slug_in_preview");
      issues.push({
        severity: "error",
        code: "duplicate_product_slug_in_preview",
        message: `Slug de producto duplicado en preview: ${product.slug}`,
        preview_product_key: product.preview_product_key,
        offer_url: "",
      });
    }
  }

  return planned;
}

function planOffers(
  previewOffers: PreviewOffer[],
  products: PlannedProduct[],
  issues: ApplyIssue[],
): PlannedOffer[] {
  const productByKey = new Map(
    products.map((product) => [product.preview_product_key, product]),
  );
  const planned = previewOffers.map((offer) => {
    const product = productByKey.get(offer.preview_product_key);
    const offerIssues: string[] = [];
    if (!product) offerIssues.push("missing_product_for_offer");
    if (product?.status === "blocked") offerIssues.push("product_blocked");
    if (!offer.store) offerIssues.push("missing_store");
    if (!STORE_INFO[offer.store]) offerIssues.push(`unsupported_store:${offer.store}`);
    if (!offer.product_name) offerIssues.push("missing_offer_product_name");
    if (!offer.offer_url) offerIssues.push("missing_offer_url");
    const price = parsePrice(offer.price);
    if (price === null) offerIssues.push("missing_or_invalid_price");
    const currency = offer.currency || "PYG";
    if (!["PYG", "USD"].includes(currency)) {
      offerIssues.push(`unsupported_currency:${currency}`);
    }

    for (const issue of offerIssues) {
      issues.push({
        severity: "error",
        code: issue.split(":")[0],
        message: `Oferta bloqueada: ${issue}`,
        preview_product_key: offer.preview_product_key,
        offer_url: offer.offer_url,
      });
    }

    return {
      preview_product_key: offer.preview_product_key,
      product_slug: product?.slug ?? "",
      store_slug: offer.store,
      product_name: offer.product_name,
      price,
      currency,
      offer_url: offer.offer_url,
      source_type: "scraped",
      availability: "unknown",
      association_reason: offer.association_reason,
      manual_match_keys: offer.manual_match_keys,
      status: offerIssues.length > 0 ? "blocked" : "ready",
      action: offerIssues.length > 0 ? "blocked" : "upsert_planned",
      issues: offerIssues,
    } satisfies PlannedOffer;
  });

  const offerKeys = planned.map(
    (offer) => `${offer.product_slug}|${offer.store_slug}|${normalizeUrl(offer.offer_url)}`,
  );
  const counts = countValues(offerKeys);
  planned.forEach((offer, index) => {
    if (offer.status === "blocked") return;
    if (counts.get(offerKeys[index])! <= 1) return;
    offer.status = "blocked";
    offer.action = "blocked";
    offer.issues.push("duplicate_offer_key_in_preview");
    issues.push({
      severity: "error",
      code: "duplicate_offer_key_in_preview",
      message: "Oferta duplicada dentro del preview para el mismo producto/tienda/URL.",
      preview_product_key: offer.preview_product_key,
      offer_url: offer.offer_url,
    });
  });

  return planned;
}

async function readDbPlan({
  products,
  offers,
}: {
  products: PlannedProduct[];
  offers: PlannedOffer[];
}): Promise<DbPlan> {
  loadEnvironment();
  const supabase = getAdminClient();
  await verifyRemoteSchema(supabase);

  const existingProductSlugs = await fetchExistingSlugs(
    supabase,
    "products",
    products.map((product) => product.slug),
  );
  const stores = await fetchExistingIdsBySlug(
    supabase,
    "stores",
    uniqueSorted(offers.map((offer) => offer.store_slug)),
  );
  const productIds = await fetchExistingIdsBySlug(
    supabase,
    "products",
    products.map((product) => product.slug),
  );
  const offerActions = new Map<string, UpsertAction>();

  for (const offer of offers) {
    const productId = productIds.get(offer.product_slug);
    const storeId = stores.get(offer.store_slug);
    if (!productId || !storeId) {
      offerActions.set(offerKey(offer), "create");
      continue;
    }
    const existing = await supabase
      .from("offers")
      .select("id, product_id, store_id, offer_url")
      .eq("product_id", productId)
      .eq("store_id", storeId)
      .eq("offer_url", offer.offer_url)
      .maybeSingle<OfferIdRow>();
    if (existing.error) throwSupabaseError("read existing offer", existing.error);
    offerActions.set(offerKey(offer), existing.data ? "update" : "create");
  }

  return {
    productActions: new Map(
      products.map((product) => [
        product.slug,
        existingProductSlugs.has(product.slug) ? "update" : "create",
      ]),
    ),
    offerActions,
  };
}

function applyDbPlan(
  products: PlannedProduct[],
  offers: PlannedOffer[],
  dbPlan: DbPlan | null,
) {
  if (!dbPlan) return;
  for (const product of products) {
    if (product.status === "blocked") continue;
    product.action = dbPlan.productActions.get(product.slug) ?? "create";
  }
  for (const offer of offers) {
    if (offer.status === "blocked") continue;
    offer.action = dbPlan.offerActions.get(offerKey(offer)) ?? "create";
  }
}

async function verifyRemoteSchema(supabase: SupabaseClient) {
  for (const [table, columns] of Object.entries(REQUIRED_SCHEMA)) {
    const result = await supabase
      .from(table)
      .select(columns.join(","), { head: true, count: "exact" })
      .limit(0);
    if (result.error) {
      throwSupabaseError(`verify remote schema ${table}`, result.error);
    }
  }
}

async function executeImport({
  products,
  offers,
}: {
  products: PlannedProduct[];
  offers: PlannedOffer[];
}) {
  loadEnvironment();
  const supabase = getAdminClient();
  await verifyRemoteSchema(supabase);

  const readyProducts = products.filter((product) => product.status === "ready");
  const readyOffers = offers.filter((offer) => offer.status === "ready");
  const stores = uniqueSorted(readyOffers.map((offer) => offer.store_slug));
  const categories = uniqueSorted(readyProducts.map((product) => product.category_slug));
  const brands = uniqueBy(
    readyProducts.map((product) => ({
      slug: product.brand_slug,
      name: product.brand_name,
    })),
    (brand) => brand.slug,
  );

  await upsertRows({
    supabase,
    table: "stores",
    rows: stores.map((slug) => ({
      slug,
      name: STORE_INFO[slug].name,
      website_url: STORE_INFO[slug].website_url,
      trust_level: STORE_INFO[slug].trust_level,
      is_active: true,
      scraping_enabled: true,
    })),
    onConflict: "slug",
    select: "id, slug",
    step: "upsert stores",
  });
  await upsertRows({
    supabase,
    table: "categories",
    rows: categories.map((slug) => ({
      slug,
      name: CATEGORY_INFO[slug].name,
      description: CATEGORY_INFO[slug].description,
      icon_name: CATEGORY_INFO[slug].icon_name,
      sort_order: CATEGORY_INFO[slug].sort_order,
    })),
    onConflict: "slug",
    select: "id, slug",
    step: "upsert categories",
  });
  await upsertRows({
    supabase,
    table: "brands",
    rows: brands,
    onConflict: "slug",
    select: "id, slug",
    step: "upsert brands",
  });

  const [categoryIds, brandIds] = await Promise.all([
    fetchExistingIdsBySlug(supabase, "categories", categories),
    fetchExistingIdsBySlug(
      supabase,
      "brands",
      brands.map((brand) => brand.slug),
    ),
  ]);

  const productRows = readyProducts.map((product) => ({
    slug: product.slug,
    name: product.name,
    description: null,
    image_url: null,
    category_id: categoryIds.get(product.category_slug),
    brand_id: brandIds.get(product.brand_slug),
    is_popular: false,
  }));

  const productsAffected = await upsertRows({
    supabase,
    table: "products",
    rows: productRows,
    onConflict: "slug",
    select: "id, slug",
    step: "upsert products",
  });

  const [productIds, storeIds] = await Promise.all([
    fetchExistingIdsBySlug(
      supabase,
      "products",
      readyProducts.map((product) => product.slug),
    ),
    fetchExistingIdsBySlug(supabase, "stores", stores),
  ]);

  const now = new Date().toISOString();
  const offerRows = readyOffers.map((offer) => ({
    product_id: productIds.get(offer.product_slug),
    store_id: storeIds.get(offer.store_slug),
    price: offer.price,
    currency: offer.currency,
    offer_url: offer.offer_url,
    availability: offer.availability,
    source_type: offer.source_type,
    external_id: stableExternalId(offer.offer_url),
    is_active: true,
    last_checked_at: now,
  }));

  const offersAffected = await upsertRows({
    supabase,
    table: "offers",
    rows: offerRows,
    onConflict: "product_id,store_id,offer_url",
    select: "id",
    step: "upsert offers",
  });

  return {
    productsAffected,
    offersAffected,
  };
}

function buildReport({
  mode,
  preview,
  schema,
  products,
  offers,
  issues,
  executed,
  productsAffected,
  offersAffected,
}: {
  mode: ExecuteMode;
  preview: PreviewReport;
  schema: ApplyReport["schema"];
  products: PlannedProduct[];
  offers: PlannedOffer[];
  issues: ApplyIssue[];
  executed: boolean;
  productsAffected: number;
  offersAffected: number;
}): ApplyReport {
  return {
    generatedAt: new Date().toISOString(),
    mode,
    dryRun: mode !== "execute",
    executed,
    inputs: {
      preview: path.relative(process.cwd(), PREVIEW_PATH),
      schema: path.relative(process.cwd(), SCHEMA_PATH),
    },
    schema,
    totals: {
      previewProductsRead: preview.products.length,
      previewOffersRead: preview.offers.length,
      productsReady: products.filter((product) => product.status === "ready").length,
      productsBlocked: products.filter((product) => product.status === "blocked").length,
      offersReady: offers.filter((offer) => offer.status === "ready").length,
      offersBlocked: offers.filter((offer) => offer.status === "blocked").length,
      separatedRows: preview.separated.length,
      manualDecisionsApplied: preview.appliedDecisions.filter(
        (decision) => decision.manual_decision,
      ).length,
      previewIssues: preview.issues.length,
      applyIssues: issues.length,
      productsCreatedOrUpdated: productsAffected,
      offersCreatedOrUpdated: offersAffected,
    },
    storeSummary: buildStoreSummary(offers),
    products,
    offers,
    separated: preview.separated,
    appliedDecisions: preview.appliedDecisions,
    issues,
  };
}

function buildStoreSummary(offers: PlannedOffer[]) {
  const byStore = groupBy(offers, (offer) => offer.store_slug || "sin_tienda");
  return Array.from(byStore.entries())
    .map(([store, rows]) => ({
      store,
      offersReady: rows.filter((offer) => offer.status === "ready").length,
      offersBlocked: rows.filter((offer) => offer.status === "blocked").length,
    }))
    .sort((left, right) => left.store.localeCompare(right.store));
}

async function writeReport(report: ApplyReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(APPLY_REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(APPLY_PRODUCTS_PATH, productsCsv(report.products)),
    writeFile(APPLY_OFFERS_PATH, offersCsv(report.offers)),
    writeFile(APPLY_ISSUES_PATH, issuesCsv(report.issues)),
    writeFile(APPLY_SUMMARY_PATH, summaryCsv(report)),
  ]);
}

function productsCsv(products: PlannedProduct[]) {
  return toCsv(
    [
      "preview_product_key",
      "slug",
      "name",
      "brand_slug",
      "brand_name",
      "category_slug",
      "source",
      "offer_count",
      "stores",
      "manual_match_keys",
      "status",
      "action",
      "issues",
    ],
    products.map((product) => [
      product.preview_product_key,
      product.slug,
      product.name,
      product.brand_slug,
      product.brand_name,
      product.category_slug,
      product.source,
      String(product.offer_count),
      product.stores.join("|"),
      product.manual_match_keys.join("|"),
      product.status,
      product.action,
      product.issues.join("|"),
    ]),
  );
}

function offersCsv(offers: PlannedOffer[]) {
  return toCsv(
    [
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
      "manual_match_keys",
      "status",
      "action",
      "issues",
    ],
    offers.map((offer) => [
      offer.preview_product_key,
      offer.product_slug,
      offer.store_slug,
      offer.product_name,
      String(offer.price ?? ""),
      offer.currency,
      offer.offer_url,
      offer.source_type,
      offer.availability,
      offer.association_reason,
      offer.manual_match_keys.join("|"),
      offer.status,
      offer.action,
      offer.issues.join("|"),
    ]),
  );
}

function issuesCsv(issues: ApplyIssue[]) {
  return toCsv(
    ["severity", "code", "message", "preview_product_key", "offer_url"],
    issues.map((issue) => [
      issue.severity,
      issue.code,
      issue.message,
      issue.preview_product_key,
      issue.offer_url,
    ]),
  );
}

function summaryCsv(report: ApplyReport) {
  return toCsv(
    ["metric", "value"],
    [
      ["mode", report.mode],
      ["executed", String(report.executed)],
      ["preview_products_read", String(report.totals.previewProductsRead)],
      ["preview_offers_read", String(report.totals.previewOffersRead)],
      ["products_ready", String(report.totals.productsReady)],
      ["products_blocked", String(report.totals.productsBlocked)],
      ["offers_ready", String(report.totals.offersReady)],
      ["offers_blocked", String(report.totals.offersBlocked)],
      ["separated_rows", String(report.totals.separatedRows)],
      ["manual_decisions_applied", String(report.totals.manualDecisionsApplied)],
      ["preview_issues", String(report.totals.previewIssues)],
      ["apply_issues", String(report.totals.applyIssues)],
      ["products_created_or_updated", String(report.totals.productsCreatedOrUpdated)],
      ["offers_created_or_updated", String(report.totals.offersCreatedOrUpdated)],
      [
        "store_summary",
        report.storeSummary
          .map(
            (store) =>
              `${store.store}:ready=${store.offersReady}:blocked=${store.offersBlocked}`,
          )
          .join("|"),
      ],
    ],
  );
}

function printReport(report: ApplyReport) {
  console.log("Safe import apply");
  console.log(`- modo: ${report.mode}`);
  console.log(`- execute real: ${report.executed}`);
  console.log(
    `- schema verificado: ${report.schema.tablesVerified.join(", ")} (Prisma: ${report.schema.prismaSchemaFound ? "si" : "no"})`,
  );
  if (report.mode === "execute") {
    const environment = getSupabaseEnvironmentSummary();
    console.log(`- Supabase: ${environment.projectHost}`);
    console.log(`- key servidor: ${environment.serviceKeyType}`);
  }
  console.log(`- productos preview leidos: ${report.totals.previewProductsRead}`);
  console.log(`- ofertas preview leidas: ${report.totals.previewOffersRead}`);
  console.log(`- productos listos: ${report.totals.productsReady}`);
  console.log(`- productos bloqueados: ${report.totals.productsBlocked}`);
  console.log(`- ofertas listas: ${report.totals.offersReady}`);
  console.log(`- ofertas bloqueadas: ${report.totals.offersBlocked}`);
  console.log(`- productos separados reportados: ${report.totals.separatedRows}`);
  console.log(`- decisiones manuales aplicadas: ${report.totals.manualDecisionsApplied}`);
  console.log(`- issues preview: ${report.totals.previewIssues}`);
  console.log(`- issues apply: ${report.totals.applyIssues}`);
  console.log(
    `- productos creados/actualizados: ${report.totals.productsCreatedOrUpdated}`,
  );
  console.log(`- ofertas creadas/actualizadas: ${report.totals.offersCreatedOrUpdated}`);
  console.log("- resumen por tienda:");
  for (const store of report.storeSummary) {
    console.log(
      `  - ${store.store}: listas ${store.offersReady}, bloqueadas ${store.offersBlocked}`,
    );
  }
  if (report.mode !== "execute") {
    console.log("- dry-run: no se escribio en Supabase.");
  }
  console.log("- JSON: data/import/safe-import-apply-report.json");
  console.log("- productos CSV: data/import/safe-import-apply-products.csv");
  console.log("- ofertas CSV: data/import/safe-import-apply-offers.csv");
  console.log("- issues CSV: data/import/safe-import-apply-issues.csv");
  console.log("- resumen CSV: data/import/safe-import-apply-summary.csv");
}

async function upsertRows({
  supabase,
  table,
  rows,
  onConflict,
  select,
  step,
}: {
  supabase: SupabaseClient;
  table: string;
  rows: Array<Record<string, unknown>>;
  onConflict: string;
  select: string;
  step: string;
}) {
  if (rows.length === 0) return 0;
  let affected = 0;
  for (const chunk of chunks(rows, 100)) {
    const result = await supabase
      .from(table)
      .upsert(chunk, { onConflict })
      .select(select);
    if (result.error) throwSupabaseError(step, result.error);
    affected += result.data?.length ?? 0;
  }
  return affected;
}

async function fetchExistingIdsBySlug(
  supabase: SupabaseClient,
  table: "stores" | "categories" | "brands" | "products",
  slugs: string[],
) {
  const ids = new Map<string, string>();
  const uniqueSlugs = uniqueSorted(slugs);
  if (uniqueSlugs.length === 0) return ids;
  for (const chunk of chunks(uniqueSlugs, 100)) {
    const result = await supabase.from(table).select("id, slug").in("slug", chunk);
    if (result.error) throwSupabaseError(`fetch ${table} ids`, result.error);
    for (const row of (result.data ?? []) as IdRow[]) ids.set(row.slug, row.id);
  }
  return ids;
}

async function fetchExistingSlugs(
  supabase: SupabaseClient,
  table: "products",
  slugs: string[],
) {
  const result = await fetchExistingIdsBySlug(supabase, table, slugs);
  return new Set(result.keys());
}

function productSlug(product: PreviewProduct) {
  const base = slugify(product.proposed_name);
  const suffix = product.preview_product_key.replace(/^(manual|auto|separate)_/, "");
  return `${base || "producto"}-${suffix.slice(0, 10)}`;
}

function offerKey(offer: PlannedOffer) {
  return `${offer.product_slug}|${offer.store_slug}|${normalizeUrl(offer.offer_url)}`;
}

function stableExternalId(value: string) {
  return `safe_import_${hash(value)}`;
}

function parsePrice(value: string) {
  const normalized = value.replace(/[^\d.,-]/g, "").replace(",", ".");
  if (!normalized) return null;
  const price = Number(normalized);
  return Number.isFinite(price) && price >= 0 ? price : null;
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

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex").slice(0, 20);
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

function countValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort();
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
