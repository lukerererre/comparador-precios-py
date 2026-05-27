import type { MetadataRoute } from "next";

import { getPublicProducts, getStores } from "@/lib/data";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${siteUrl}/buscar`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/productos`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/tiendas`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.7,
    },
  ];

  try {
    const [products, stores] = await Promise.all([getPublicProducts(), getStores()]);
    const productRoutes: MetadataRoute.Sitemap = products.map((product) => ({
      url: `${siteUrl}/productos/${product.slug}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.6,
    }));
    const storeRoutes: MetadataRoute.Sitemap = stores.map((store) => ({
      url: `${siteUrl}/tiendas/${store.slug}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.5,
    }));

    return [...staticRoutes, ...productRoutes, ...storeRoutes];
  } catch {
    return staticRoutes;
  }
}
