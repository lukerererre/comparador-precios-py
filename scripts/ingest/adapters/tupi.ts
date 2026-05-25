import * as cheerio from "cheerio";

import { absoluteUrl, delay, fetchHtml } from "../http";
import { detectCurrency, parsePrice } from "../normalize";
import type {
  AdapterResult,
  CategorySlug,
  CategoryVisit,
  IngestAdapter,
  IngestOptions,
  RawScrapedItem,
} from "../types";

const store = {
  slug: "tupi",
  name: "Tupi",
  websiteUrl: "https://www.tupi.com.py/",
  trustLevel: "media",
} as const;

type TupiLine = {
  id: number;
  label: string;
  categoryHint: CategorySlug;
};

const lines: TupiLine[] = [
  { id: 151, label: "Celulares", categoryHint: "celulares" },
  { id: 257, label: "Notebooks", categoryHint: "notebooks" },
  { id: 271, label: "Auriculares", categoryHint: "auriculares" },
  { id: 381, label: "Reloj Inteligente", categoryHint: "smartwatches" },
  { id: 382, label: "Play Station", categoryHint: "consolas" },
  { id: 385, label: "Nintendo Switch", categoryHint: "consolas" },
  { id: 684, label: "Consolas Portatiles", categoryHint: "consolas" },
  { id: 152, label: "Tablets", categoryHint: "tablets" },
  { id: 154, label: "Cargadores", categoryHint: "accesorios" },
  { id: 157, label: "Cable USB", categoryHint: "accesorios" },
  { id: 159, label: "Accesorios Varios", categoryHint: "accesorios" },
  { id: 260, label: "Mouse", categoryHint: "accesorios" },
  { id: 262, label: "Teclados", categoryHint: "accesorios" },
];

export const tupiAdapter: IngestAdapter = {
  store,
  async scrape(options: IngestOptions): Promise<AdapterResult> {
    const startedAt = new Date().toISOString();
    const rawItems: RawScrapedItem[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const categoriesVisited: CategoryVisit[] = [];
    const selectedLines = options.category
      ? lines.filter((line) => line.categoryHint === options.category)
      : lines;
    const maxPagesPerLine = options.category
      ? Math.min(6, Math.max(1, Math.ceil(options.limit / 15) + 1))
      : options.limit >= 100
        ? 2
        : 1;
    const targetRawItems = options.category ? options.limit * 3 : options.limit * 2;
    let consecutiveFailures = 0;

    for (const line of selectedLines) {
      if (consecutiveFailures >= 3) {
        const message =
          "Omitido por fallas consecutivas del sitio. No se insiste agresivamente.";
        warnings.push(`Tupi ${line.label}: ${message}`);
        categoriesVisited.push({
          category: line.categoryHint,
          url: tupiPaginationUrl(line.id, 1),
          productsFound: 0,
          status: "warning",
          message,
        });
        continue;
      }

      for (let page = 1; page <= maxPagesPerLine; page += 1) {
        if (page > 1 && rawItems.length >= targetRawItems) break;

        const pageUrl = tupiPaginationUrl(line.id, page);

        try {
          const html = await fetchHtml(pageUrl);
          const parsedItems = parseTupiPage(html, pageUrl, line.categoryHint);
          rawItems.push(...parsedItems);
          categoriesVisited.push({
            category: line.categoryHint,
            url: pageUrl,
            productsFound: parsedItems.length,
            status: parsedItems.length > 0 ? "ok" : "warning",
            message:
              parsedItems.length > 0
                ? undefined
                : `No se detectaron productos en ${line.label}.`,
          });

          if (parsedItems.length === 0) {
            warnings.push(
              `Tupi ${line.label}: no se detectaron productos en pagina ${page}.`,
            );
            break;
          }

          consecutiveFailures = 0;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          consecutiveFailures += 1;
          errors.push(message);
          categoriesVisited.push({
            category: line.categoryHint,
            url: pageUrl,
            productsFound: 0,
            status: "error",
            message,
          });
          warnings.push(`Tupi ${line.label}: no se pudo leer pagina ${page}.`);
          break;
        }

        await delay(850);
      }
    }

    if (rawItems.length === 0 && errors.length === 0) {
      warnings.push(
        "No se detectaron productos tecnologicos en endpoints publicos de Tupi.",
      );
    }

    return {
      store,
      status: errors.length > 0 && rawItems.length === 0 ? "error" : "ok",
      startedAt,
      finishedAt: new Date().toISOString(),
      rawItems,
      categoriesVisited,
      errors,
      warnings,
    };
  },
};

function tupiPaginationUrl(lineId: number, page: number) {
  return `https://www.tupi.com.py/buscar_paginacion.php?id=${lineId}&linea=${lineId}&page=${page}&tamano=15`;
}

function parseTupiPage(
  html: string,
  sourceUrl: string,
  categoryHint: CategorySlug,
) {
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $(".product_unit").each((_, card) => {
    const element = $(card);
    const link = element
      .find('.loop-product-categories a[href*="/producto/"]')
      .first();
    const name = link.text().replace(/\s+/g, " ").trim();
    const offerUrl = absoluteUrl(store.websiteUrl, link.attr("href"));
    const image = element.find(".thumbnail img").first();
    const imageUrl = absoluteUrl(
      store.websiteUrl,
      image.attr("src") ?? image.attr("data-echo"),
    );
    const priceText = element.find(".price-add-to-cart").first().text();
    const price = parsePrice(priceText);
    const externalId =
      element.attr("data-articulo") ??
      element.find(".product_code").first().text().match(/\d+/)?.[0] ??
      offerUrl?.match(/\/producto\/([^/]+)/)?.[1];
    const text = element.text();
    const availability = /en stock/i.test(text) ? "in_stock" : "unknown";

    if (!name) return;

    items.push({
      storeSlug: store.slug,
      sourceUrl,
      externalId,
      name,
      imageUrl,
      price: price ?? undefined,
      currency: detectCurrency(priceText),
      offerUrl,
      availability,
      categoryHint,
    });
  });

  return items;
}
