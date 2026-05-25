import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  IngestMode,
  IngestReport,
  NormalizedItem,
  ProductMatchReport,
  StoreReport,
} from "./types";

const reportDir = path.join(process.cwd(), "data", "import");

export function buildReport({
  mode,
  confirm,
  limit,
  stores,
  items,
  matching,
}: {
  mode: IngestMode;
  confirm: boolean;
  limit: number;
  stores: StoreReport[];
  items: NormalizedItem[];
  matching: ProductMatchReport;
}): IngestReport {
  const duplicateMap = new Map<string, NormalizedItem[]>();

  for (const item of items) {
    const products = duplicateMap.get(item.duplicateColorKey) ?? [];
    products.push(item);
    duplicateMap.set(item.duplicateColorKey, products);
  }

  const possibleDuplicates = Array.from(duplicateMap.entries())
    .filter(([, products]) => new Set(products.map((item) => item.product.slug)).size > 1)
    .map(([key, products]) => ({
      key,
      products: Array.from(
        new Set(
          products.map((item) => `${item.offer.storeSlug}:${item.product.name}`),
        ),
      ),
    }));
  const productsWithoutPrice = items.filter((item) => item.offer.price === null);
  const productsWithoutUrl = items.filter((item) => !item.offer.offerUrl);

  return {
    mode,
    dryRun: mode !== "import",
    confirm,
    limit,
    generatedAt: new Date().toISOString(),
    stores,
    totals: {
      productsFound: items.length,
      offersFound: items.filter((item) => item.offer.price && item.offer.offerUrl)
        .length,
      productsRead: matching.productsRead,
      offersRead: matching.offersRead,
      errors: stores.reduce((total, store) => total + store.errors.length, 0),
      warnings: stores.reduce((total, store) => total + store.warnings.length, 0),
      possibleDuplicates: possibleDuplicates.length,
      exactDuplicatesWithinStore: matching.exactDuplicatesWithinStore,
      productsNewDetected: matching.productsNewDetected,
      productsMatchingExisting: matching.productsMatchingExisting,
      possibleDoubtfulMatches: matching.possibleDoubtfulMatches,
      productsWithOffersFromMultipleStores:
        matching.productsWithOffersFromMultipleStores,
      productsWithoutPrice: productsWithoutPrice.length,
      productsWithoutUrl: productsWithoutUrl.length,
    },
    matching,
    possibleDuplicates,
    productsWithoutPrice,
    productsWithoutUrl,
  };
}

export async function writeReports(report: IngestReport, items: NormalizedItem[]) {
  await mkdir(reportDir, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(reportDir, "latest-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(path.join(reportDir, "latest-products.csv"), productsCsv(items)),
    writeFile(path.join(reportDir, "latest-offers.csv"), offersCsv(items)),
  ]);

  await Promise.all(
    report.stores.map(async (storeReport) => {
      const storeItems = items.filter(
        (item) => item.offer.storeSlug === storeReport.store,
      );
      const storeDir = path.join(reportDir, storeReport.store);
      const storeOnlyReport = buildReport({
        mode: report.mode,
        confirm: report.confirm,
        limit: report.limit,
        stores: [storeReport],
        items: storeItems,
        matching: filterMatchingReport(report.matching, storeItems, storeReport),
      });

      await mkdir(storeDir, { recursive: true });
      await Promise.all([
        writeFile(
          path.join(storeDir, "latest-report.json"),
          `${JSON.stringify(storeOnlyReport, null, 2)}\n`,
        ),
        writeFile(path.join(storeDir, "latest-products.csv"), productsCsv(storeItems)),
        writeFile(path.join(storeDir, "latest-offers.csv"), offersCsv(storeItems)),
      ]);
    }),
  );
}

export function printReport(report: IngestReport) {
  console.log(`Modo: ${report.mode}${report.dryRun ? " (sin escritura)" : ""}`);
  console.log(`Limite: ${report.limit}`);

  for (const store of report.stores) {
    console.log("");
    console.log(`Tienda: ${store.store} [${store.status}]`);
    console.log(`- productos encontrados: ${store.productsFound}`);
    console.log(`- ofertas encontradas: ${store.offersFound}`);
    console.log(`- productos leidos: ${store.productsRead}`);
    console.log(`- ofertas leidas: ${store.offersRead}`);
    console.log(
      `- duplicados exactos en tienda: ${store.exactDuplicatesWithinStore}`,
    );
    console.log(
      `- categorias recorridas: ${formatVisitedCategories(
        store.categoriesVisited,
      )}`,
    );
    console.log(`- errores: ${store.errors.length}`);
    console.log(`- advertencias: ${store.warnings.length}`);

    for (const warning of store.warnings) console.log(`  warning: ${warning}`);
    for (const error of store.errors) console.log(`  error: ${error}`);

    if (store.examples.length > 0) {
      console.log("- ejemplos normalizados:");
      for (const item of store.examples.slice(0, 5)) {
        console.log(
          `  ${item.originalName} -> ${item.normalizedName} | ${item.product.categorySlug} | ${item.product.brandName} | ${item.offer.price ?? "sin precio"} ${item.offer.currency}`,
        );
      }
    }
  }

  console.log("");
  console.log("Totales:");
  console.log(`- productos: ${report.totals.productsFound}`);
  console.log(`- ofertas validas: ${report.totals.offersFound}`);
  console.log(`- productos leidos: ${report.totals.productsRead}`);
  console.log(`- ofertas leidas: ${report.totals.offersRead}`);
  console.log(`- productos nuevos detectados: ${report.totals.productsNewDetected}`);
  console.log(
    `- productos que matchearian existentes: ${report.totals.productsMatchingExisting}`,
  );
  console.log(
    `- posibles matches dudosos: ${report.totals.possibleDoubtfulMatches}`,
  );
  console.log(
    `- duplicados exactos dentro de la misma tienda: ${report.totals.exactDuplicatesWithinStore}`,
  );
  console.log(
    `- productos con ofertas de mas de una tienda: ${report.totals.productsWithOffersFromMultipleStores}`,
  );
  console.log(`- posibles variantes por color: ${report.totals.possibleDuplicates}`);
  console.log(`- productos sin precio: ${report.totals.productsWithoutPrice}`);
  console.log(`- productos sin URL: ${report.totals.productsWithoutUrl}`);
  console.log("- reportes: data/import/latest-report.json");
  console.log("- productos CSV: data/import/latest-products.csv");
  console.log("- ofertas CSV: data/import/latest-offers.csv");

  for (const store of report.stores) {
    console.log(
      `- reporte ${store.store}: data/import/${store.store}/latest-report.json`,
    );
  }
}

function productsCsv(items: NormalizedItem[]) {
  return toCsv(
    [
      "store",
      "original_name",
      "normalized_name",
      "slug",
      "match_exact_key",
      "match_variant_key",
      "colors",
      "ram",
      "storage",
      "connectivity",
      "sim",
      "brand",
      "category",
      "price",
      "currency",
      "offer_url",
      "image_url",
      "warnings",
    ],
    items.map((item) => [
      item.offer.storeSlug,
      item.originalName,
      item.normalizedName,
      item.product.slug,
      item.match.exactKey,
      item.match.variantKey,
      item.match.colors.join("|"),
      item.match.ram.join("|"),
      item.match.storage.join("|"),
      item.match.connectivity.join("|"),
      item.match.sim.join("|"),
      item.product.brandName,
      item.product.categorySlug,
      String(item.offer.price ?? ""),
      item.offer.currency,
      item.offer.offerUrl ?? "",
      item.product.imageUrl ?? "",
      item.warnings.join("|"),
    ]),
  );
}

function offersCsv(items: NormalizedItem[]) {
  return toCsv(
    [
      "product_slug",
      "store",
      "price",
      "currency",
      "offer_url",
      "availability",
      "source_type",
      "last_checked_at",
    ],
    items.map((item) => [
      item.product.slug,
      item.offer.storeSlug,
      String(item.offer.price ?? ""),
      item.offer.currency,
      item.offer.offerUrl ?? "",
      item.offer.availability,
      item.offer.sourceType,
      item.offer.lastCheckedAt,
    ]),
  );
}

function toCsv(headers: string[], rows: string[][]) {
  return `${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n")}\n`;
}

function escapeCsv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function formatVisitedCategories(categories: StoreReport["categoriesVisited"]) {
  if (categories.length === 0) return "ninguna";

  const grouped = new Map<string, number>();
  for (const visit of categories) {
    grouped.set(visit.category, (grouped.get(visit.category) ?? 0) + 1);
  }

  return Array.from(grouped.entries())
    .map(([category, count]) => `${category} (${count})`)
    .join(", ");
}

function filterMatchingReport(
  matching: ProductMatchReport,
  storeItems: NormalizedItem[],
  storeReport: StoreReport,
): ProductMatchReport {
  const slugs = new Set(storeItems.map((item) => item.product.slug));
  const duplicateGroups = matching.exactDuplicateGroups.filter((group) =>
    storeItems.some(
      (item) =>
        item.offer.storeSlug === group.store &&
        item.product.name === group.productName,
    ),
  );

  return {
    ...matching,
    productsRead: storeReport.productsRead,
    offersRead: storeReport.offersRead,
    exactDuplicatesWithinStore: storeReport.exactDuplicatesWithinStore,
    exactDuplicateGroups: duplicateGroups,
    matchedProducts: matching.matchedProducts.filter((match) =>
      slugs.has(match.incomingSlug),
    ),
    doubtfulMatches: matching.doubtfulMatches.filter((match) =>
      slugs.has(match.incomingSlug),
    ),
  };
}
