import { cellshopAdapter } from "./adapters/cellshop";
import { megaElectronicosAdapter } from "./adapters/megaelectronicos";
import { nisseiAdapter } from "./adapters/nissei";
import { tupiAdapter } from "./adapters/tupi";
import { buildProductMatchReport } from "./matching";
import { normalizeItemsWithDiagnostics } from "./normalize";
import { buildReport, printReport, writeReports } from "./report";
import { getAdminClient, importItems } from "./supabase";
import type {
  CategorySlug,
  IngestAdapter,
  IngestMode,
  IngestOptions,
  NormalizedItem,
  NormalizationDiagnostics,
  StoreReport,
  StoreSlug,
} from "./types";

const adapters: Record<StoreSlug, IngestAdapter> = {
  nissei: nisseiAdapter,
  cellshop: cellshopAdapter,
  tupi: tupiAdapter,
  megaelectronicos: megaElectronicosAdapter,
};

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const selectedAdapters = options.store
    ? [adapters[options.store]]
    : Object.values(adapters);

  if (options.mode === "import" && !options.confirm) {
    throw new Error(
      "Import bloqueado. Volvé a ejecutar con --confirm después de revisar el dry-run.",
    );
  }

  const storeReports: StoreReport[] = [];
  const allItems: NormalizedItem[] = [];
  const allDiagnostics: NormalizationDiagnostics = {
    productsRead: 0,
    offersRead: 0,
    exactDuplicateGroups: [],
  };

  for (const adapter of selectedAdapters) {
    const result = await adapter.scrape(options);
    const normalized = normalizeItemsWithDiagnostics(
      result.rawItems,
      options.limit,
      options.category,
    );
    allItems.push(...normalized.items);
    allDiagnostics.productsRead += normalized.diagnostics.productsRead;
    allDiagnostics.offersRead += normalized.diagnostics.offersRead;
    allDiagnostics.exactDuplicateGroups.push(
      ...normalized.diagnostics.exactDuplicateGroups,
    );
    storeReports.push({
      store: adapter.store.slug,
      status: result.status,
      productsFound: normalized.items.length,
      offersFound: normalized.items.filter(
        (item) => item.offer.price !== null && item.offer.offerUrl,
      ).length,
      productsRead: normalized.diagnostics.productsRead,
      offersRead: normalized.diagnostics.offersRead,
      exactDuplicatesWithinStore:
        normalized.diagnostics.exactDuplicateGroups.reduce(
          (total, group) => total + group.count - 1,
          0,
        ),
      categoriesVisited: result.categoriesVisited,
      examples: normalized.items.slice(0, 5),
      errors: result.errors,
      warnings: result.warnings,
    });
  }

  const limitedItems = allItems;
  const supabase = getAdminClient();
  const matching = await buildProductMatchReport({
    supabase,
    items: limitedItems,
    diagnostics: allDiagnostics,
  });
  const report = buildReport({
    mode: options.mode,
    confirm: options.confirm,
    limit: options.limit,
    stores: storeReports,
    items: limitedItems,
    matching,
  });

  await writeReports(report, limitedItems);
  printReport(report);

  if (options.mode === "import") {
    const importResult = await importItems({
      supabase,
      stores: selectedAdapters.map((adapter) => adapter.store),
      items: limitedItems,
    });

    console.log("");
    console.log("Import finalizado:");
    console.log(`- proyecto Supabase: ${importResult.environment.projectHost}`);
    console.log(`- key de escritura: ${importResult.environment.serviceKeyType}`);
    console.log(`- productos leidos: ${importResult.productsRead}`);
    console.log(`- ofertas leidas: ${importResult.offersRead}`);
    console.log(
      `- tiendas insertadas/actualizadas: ${importResult.storesUpserted}/${importResult.storesRead}`,
    );
    console.log(
      `- categorias insertadas/actualizadas: ${importResult.categoriesUpserted}/${importResult.categoriesRead}`,
    );
    console.log(
      `- marcas insertadas/actualizadas: ${importResult.brandsUpserted}/${importResult.brandsRead}`,
    );
    console.log(
      `- productos insertados/actualizados: ${importResult.productsUpserted}`,
    );
    console.log(
      `- ofertas insertadas/actualizadas: ${importResult.offersUpserted}`,
    );
    console.log(`- productos omitidos: ${importResult.skippedProducts}`);
    console.log(`- ofertas omitidas/deduplicadas: ${importResult.skippedOffers}`);
    console.log(`- errores Supabase: ${importResult.supabaseErrors}`);
    console.log("- verificacion post-import:");
    for (const store of importResult.postImport) {
      console.log(
        `  ${store.store}: ${store.totalOffers} ofertas totales (${store.scrapedOffers} scraped)`,
      );
    }
  }
}

function parseArgs(args: string[]): IngestOptions {
  const optionMap = new Map<string, string | boolean>();

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;

    const key = arg.replace(/^--/, "");
    const next = args[index + 1];

    if (!next || next.startsWith("--")) {
      optionMap.set(key, true);
      continue;
    }

    optionMap.set(key, next);
    index += 1;
  }

  const mode = parseMode(optionMap.get("mode"));
  const store = parseStore(optionMap.get("store"));
  const category = parseCategory(optionMap.get("category"));
  const limit = parseLimit(optionMap.get("limit"));

  return {
    mode,
    store,
    category,
    limit,
    confirm: optionMap.get("confirm") === true,
  };
}

function parseMode(value: string | boolean | undefined): IngestMode {
  if (value === "import") return "import";
  return "dry-run";
}

function parseStore(value: string | boolean | undefined): StoreSlug | undefined {
  if (
    value === "nissei" ||
    value === "cellshop" ||
    value === "tupi" ||
    value === "megaelectronicos"
  ) {
    return value;
  }
  if (typeof value === "string") {
    throw new Error(`Tienda no soportada: ${value}`);
  }
  return undefined;
}

function parseCategory(
  value: string | boolean | undefined,
): CategorySlug | undefined {
  if (
    value === "celulares" ||
    value === "notebooks" ||
    value === "auriculares" ||
    value === "smartwatches" ||
    value === "consolas" ||
    value === "tablets" ||
    value === "accesorios"
  ) {
    return value;
  }

  if (typeof value === "string") {
    throw new Error(`Categoria no soportada: ${value}`);
  }

  return undefined;
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 50;

  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("--limit debe ser un entero entre 1 y 500.");
  }

  return limit;
}

main().catch((error) => {
  console.error(JSON.stringify(serializeError(error), null, 2));
  process.exitCode = 1;
});

function serializeError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
    };
  }

  if (typeof error === "object" && error !== null) {
    return error;
  }

  return {
    message: String(error),
  };
}
