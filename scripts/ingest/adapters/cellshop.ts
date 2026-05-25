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
  slug: "cellshop",
  name: "Cellshop",
  websiteUrl: "https://cellshop.com.py/",
  trustLevel: "alta",
} as const;

type CellshopSeed = {
  url: string;
  categoryHint: CategorySlug;
};

const seeds: CellshopSeed[] = [
  {
    url: "https://cellshop.com.py/todos-los-departamentos/tecnologia/celulares-telefon-a",
    categoryHint: "celulares",
  },
  {
    url: "https://cellshop.com.py/todos-los-departamentos/tecnologia/informatica?cat=526",
    categoryHint: "notebooks",
  },
  {
    url: "https://cellshop.com.py/catalogsearch/result/?q=notebook",
    categoryHint: "notebooks",
  },
  {
    url: "https://cellshop.com.py/catalogsearch/result/?q=auricular",
    categoryHint: "auriculares",
  },
  {
    url: "https://cellshop.com.py/catalogsearch/result/?q=smartwatch",
    categoryHint: "smartwatches",
  },
  {
    url: "https://cellshop.com.py/consola",
    categoryHint: "consolas",
  },
  {
    url: "https://cellshop.com.py/catalogsearch/result/?q=ps5",
    categoryHint: "consolas",
  },
  {
    url: "https://cellshop.com.py/todos-los-departamentos/tecnologia/tablets",
    categoryHint: "tablets",
  },
  {
    url: "https://cellshop.com.py/todos-los-departamentos/tecnologia/accesorios-de-tecnologia",
    categoryHint: "accesorios",
  },
  {
    url: "https://cellshop.com.py/todos-los-departamentos/tecnologia/informatica?cat=508",
    categoryHint: "accesorios",
  },
];

export const cellshopAdapter: IngestAdapter = {
  store,
  async scrape(options: IngestOptions): Promise<AdapterResult> {
    const startedAt = new Date().toISOString();
    const rawItems: RawScrapedItem[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const categoriesVisited: CategoryVisit[] = [];
    const selectedSeeds = options.category
      ? seeds.filter((seed) => seed.categoryHint === options.category)
      : seeds;
    const maxPagesPerSeed = options.category
      ? Math.min(5, Math.max(1, Math.ceil(options.limit / 24) + 1))
      : options.limit >= 100
        ? 2
        : 1;
    const targetRawItems = options.category ? options.limit * 3 : options.limit * 2;

    for (const seed of selectedSeeds) {
      let pageUrls: string[] = [seed.url];

      for (let pageIndex = 0; pageIndex < pageUrls.length; pageIndex += 1) {
        if (pageIndex > 0 && rawItems.length >= targetRawItems) break;

        const pageUrl = pageUrls[pageIndex];

        try {
          const html = await fetchHtml(pageUrl);
          const $ = cheerio.load(html);
          const parsedItems = parseCellshopPage($, pageUrl, seed.categoryHint);
          rawItems.push(...parsedItems);
          categoriesVisited.push({
            category: seed.categoryHint,
            url: pageUrl,
            productsFound: parsedItems.length,
            status: parsedItems.length > 0 ? "ok" : "warning",
            message:
              parsedItems.length > 0
                ? undefined
                : "No se detectaron cards de producto en esta pagina.",
          });

          if (pageIndex === 0 && maxPagesPerSeed > 1) {
            pageUrls = [
              seed.url,
              ...discoverPaginationUrls($, seed.url, maxPagesPerSeed - 1),
            ];
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(message);
          categoriesVisited.push({
            category: seed.categoryHint,
            url: pageUrl,
            productsFound: 0,
            status: "error",
            message,
          });
        }

        await delay(850);
      }
    }

    if (rawItems.length === 0 && errors.length === 0) {
      warnings.push("No se detectaron productos en HTML publico de Cellshop.");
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

function parseCellshopPage(
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  categoryHint: CategorySlug,
) {
  const items: RawScrapedItem[] = [];
  const cards = $("ol.product-items > li.product-item").toArray();

  for (const card of cards) {
    const element = $(card);
    const link = element.find("a.product-item-link").first();
    const name = link.text().replace(/\s+/g, " ").trim();
    const offerUrl = absoluteUrl(store.websiteUrl, link.attr("href"));
    const imageUrl = absoluteUrl(
      store.websiteUrl,
      element.find("img.product-image-photo").first().attr("src"),
    );
    const priceText =
      element.find("[data-price-amount]").first().attr("data-price-amount") ??
      element.find(".price").first().text();
    const price = parsePrice(priceText);
    const externalId =
      element.find("form[data-product-sku]").first().attr("data-product-sku") ??
      offerUrl?.match(/\/(\d+)-/)?.[1];

    if (!name) continue;

    items.push({
      storeSlug: store.slug,
      sourceUrl,
      externalId,
      name,
      imageUrl,
      price: price ?? undefined,
      currency: detectCurrency(priceText),
      offerUrl,
      availability: price ? "in_stock" : "unknown",
      categoryHint,
    });
  }

  return items;
}

function discoverPaginationUrls(
  $: cheerio.CheerioAPI,
  currentUrl: string,
  limit: number,
) {
  const seen = new Set([currentUrl]);
  const urls = $(".pages a[href]")
    .toArray()
    .map((link) => absoluteUrl(currentUrl, $(link).attr("href")))
    .filter((url): url is string => Boolean(url))
    .filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    })
    .sort((left, right) => pageNumber(left) - pageNumber(right));

  return urls.slice(0, limit);
}

function pageNumber(url: string) {
  try {
    return Number(new URL(url).searchParams.get("p") ?? "1");
  } catch {
    return 1;
  }
}
