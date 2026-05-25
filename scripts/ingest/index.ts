import { cellshopAdapter } from "./adapters/cellshop";
import { nisseiAdapter } from "./adapters/nissei";
import { tupiAdapter } from "./adapters/tupi";
import { normalizeItems } from "./normalize";
import { buildReport, printReport, writeReports } from "./report";
import { getAdminClient, importItems } from "./supabase";
import type {
  CategorySlug,
  IngestAdapter,
  IngestMode,
  IngestOptions,
  NormalizedItem,
  StoreReport,
  StoreSlug,
} from "./types";

const adapters: Record<StoreSlug, IngestAdapter> = {
  nissei: nisseiAdapter,
  cellshop: cellshopAdapter,
  tupi: tupiAdapter,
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

  for (const adapter of selectedAdapters) {
    const result = await adapter.scrape(options);
    const normalized = normalizeItems(result.rawItems, options.limit, options.category);
    allItems.push(...normalized);
    storeReports.push({
      store: adapter.store.slug,
      status: result.status,
      productsFound: normalized.length,
      offersFound: normalized.filter(
        (item) => item.offer.price !== null && item.offer.offerUrl,
      ).length,
      categoriesVisited: result.categoriesVisited,
      examples: normalized.slice(0, 5),
      errors: result.errors,
      warnings: result.warnings,
    });
  }

  const limitedItems = allItems;
  const report = buildReport({
    mode: options.mode,
    confirm: options.confirm,
    limit: options.limit,
    stores: storeReports,
    items: limitedItems,
  });

  await writeReports(report, limitedItems);
  printReport(report);

  if (options.mode === "import") {
    const supabase = getAdminClient();
    const importResult = await importItems({
      supabase,
      stores: selectedAdapters.map((adapter) => adapter.store),
      items: limitedItems,
    });

    console.log("");
    console.log("Import finalizado:");
    console.log(`- tiendas upsert: ${importResult.stores}`);
    console.log(`- productos upsert: ${importResult.products}`);
    console.log(`- ofertas upsert: ${importResult.offers}`);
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
  if (value === "nissei" || value === "cellshop" || value === "tupi") return value;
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
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
