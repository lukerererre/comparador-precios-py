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
  slug: "megaelectronicos",
  name: "Mega Electrónicos",
  websiteUrl: "https://www.megaelectronicos.com.py/",
  trustLevel: "media",
} as const;

type MegaPage = {
  url: string;
  categoryHint: CategorySlug;
};

const pages: MegaPage[] = [
  {
    url: "https://www.megaelectronicos.com.py/producto/categoria/celular/110101",
    categoryHint: "celulares",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/categoria/notebook/20401",
    categoryHint: "notebooks",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/categoria/eletronicos/106",
    categoryHint: "auriculares",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/buscar/?search=smartwatch",
    categoryHint: "smartwatches",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/buscar/?search=playstation",
    categoryHint: "consolas",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/buscar/?search=tablet",
    categoryHint: "tablets",
  },
  {
    url: "https://www.megaelectronicos.com.py/producto/buscar/?search=cargador",
    categoryHint: "accesorios",
  },
];

export const megaElectronicosAdapter: IngestAdapter = {
  store,
  async scrape(options: IngestOptions): Promise<AdapterResult> {
    const startedAt = new Date().toISOString();
    const rawItems: RawScrapedItem[] = [];
    const errors: string[] = [];
    const warnings: string[] = [];
    const categoriesVisited: CategoryVisit[] = [];
    const selectedPages = options.category
      ? pages.filter((page) => page.categoryHint === options.category)
      : pages;
    const maxPagesPerSeed = options.category
      ? Math.min(5, Math.max(1, Math.ceil(options.limit / 36) + 1))
      : options.limit >= 100
        ? 2
        : 1;
    const targetRawItems = options.category ? options.limit * 3 : options.limit * 2;

    for (const page of selectedPages) {
      let pageUrls = [page.url];

      for (let pageIndex = 0; pageIndex < pageUrls.length; pageIndex += 1) {
        if (pageIndex > 0 && rawItems.length >= targetRawItems) break;

        const pageUrl = pageUrls[pageIndex];

        try {
          const html = await fetchHtml(pageUrl);
          const $ = cheerio.load(html);
          const parsedItems = parseMegaPage($, pageUrl, page.categoryHint);
          rawItems.push(...parsedItems);
          categoriesVisited.push({
            category: page.categoryHint,
            url: pageUrl,
            productsFound: parsedItems.length,
            status: parsedItems.length > 0 ? "ok" : "warning",
            message:
              parsedItems.length > 0
                ? undefined
                : "No se detectaron productos en el HTML público de esta página.",
          });

          if (pageIndex === 0 && maxPagesPerSeed > 1) {
            pageUrls = [
              page.url,
              ...discoverPaginationUrls($, page.url, maxPagesPerSeed - 1),
            ];
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(message);
          categoriesVisited.push({
            category: page.categoryHint,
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
      warnings.push(
        "No se detectaron productos tecnológicos en HTML público de Mega Electrónicos.",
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

function parseMegaPage(
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  categoryHint: CategorySlug,
) {
  const items: RawScrapedItem[] = [];
  const cards = $(".slider-product-card, .producto").toArray();

  for (const card of cards) {
    const element = $(card);
    const link = element
      .find('a[href*="/producto/"]')
      .filter((_, anchor) => /\/producto\/\d+\//.test($(anchor).attr("href") ?? ""))
      .first();
    const offerUrl = absoluteUrl(store.websiteUrl, link.attr("href"));
    const name = element.find("h4").first().text().replace(/\s+/g, " ").trim();
    const imageUrl =
      absoluteUrl(
        store.websiteUrl,
        element.find("img.slider-product-image").first().attr("src"),
      ) ??
      absoluteUrl(
        store.websiteUrl,
        element
          .find("img")
          .filter((_, image) => !/promotional-image/.test($(image).attr("class") ?? ""))
          .first()
          .attr("src"),
      );
    const priceText =
      element.find(".principal-py").first().text() ??
      element.find(".price-container").first().text();
    const price = parsePrice(priceText);
    const text = element.text();
    const externalId = offerUrl?.match(/\/producto\/(\d+)/)?.[1];
    const availability = /fuera de stock/i.test(text)
      ? "out_of_stock"
      : /en stock/i.test(text)
        ? "in_stock"
        : "unknown";

    if (!name || !offerUrl) continue;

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
  }

  return items;
}

function discoverPaginationUrls(
  $: cheerio.CheerioAPI,
  currentUrl: string,
  limit: number,
) {
  const seen = new Set([currentUrl]);
  const urls = $('a[href*="page="]')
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
    return Number(new URL(url).searchParams.get("page") ?? "1");
  } catch {
    return 1;
  }
}
