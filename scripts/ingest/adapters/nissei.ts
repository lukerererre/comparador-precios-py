import { fetchHtml } from "../http";
import type { AdapterResult, IngestAdapter } from "../types";

const store = {
  slug: "nissei",
  name: "Nissei",
  websiteUrl: "https://nissei.com/",
  trustLevel: "alta",
} as const;

export const nisseiAdapter: IngestAdapter = {
  store,
  async scrape(): Promise<AdapterResult> {
    const startedAt = new Date().toISOString();
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
      await fetchHtml(store.websiteUrl);
      warnings.push(
        "Nissei respondió, pero el adapter queda pendiente hasta definir selectores estables de catálogo.",
      );
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      warnings.push(
        "Adapter pendiente: el sitio devolvió bloqueo/403 a fetch público. No se intenta evadir Cloudflare ni usar login.",
      );
    }

    return {
      store,
      status: errors.length > 0 ? "blocked" : "pending",
      startedAt,
      finishedAt: new Date().toISOString(),
      rawItems: [],
      categoriesVisited: [],
      errors,
      warnings,
    };
  },
};
