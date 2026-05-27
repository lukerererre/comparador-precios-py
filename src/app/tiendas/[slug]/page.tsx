import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ExternalLink } from "lucide-react";

import { StoreLogo } from "@/components/store-logo";
import { TrustBadge } from "@/components/trust-badge";
import { getOffersByStoreSlug, getStoreBySlug } from "@/lib/data";
import { formatPrice, sortOffers } from "@/lib/format";

type StorePageProps = {
  params: Promise<{ slug: string }>;
};

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { slug } = await params;
  const store = await getStoreBySlug(slug);

  if (!store) {
    return {
      title: "Tienda no encontrada | PreciosParaguay",
      description: "No encontramos esa tienda en PreciosParaguay.",
    };
  }

  return {
    title: `${store.name} | PreciosParaguay`,
    description: `Compará productos y precios disponibles de ${store.name} en PreciosParaguay.`,
  };
}

export default async function StorePage({ params }: StorePageProps) {
  const { slug } = await params;
  const [store, offers] = await Promise.all([
    getStoreBySlug(slug),
    getOffersByStoreSlug(slug),
  ]);

  if (!store) {
    notFound();
  }

  const sortedOffers = sortOffers(offers, "price_asc");

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/buscar"
        className="inline-flex items-center gap-2 text-sm font-bold text-stone-600 hover:text-emerald-700"
      >
        <ChevronLeft size={17} aria-hidden="true" />
        Volver a resultados
      </Link>

      <section className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <StoreLogo store={store} size="lg" />
            <div>
              <h1 className="text-3xl font-black tracking-normal text-stone-950">
                {store.name}
              </h1>
              <div className="mt-2">
                <TrustBadge level={store.trustLevel} />
              </div>
            </div>
          </div>
          {store.websiteUrl ? (
            <Link
              href={store.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-stone-950 px-4 text-sm font-black text-white transition hover:bg-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            >
              Sitio de la tienda
              <ExternalLink size={16} aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-2xl font-black tracking-normal text-stone-950">
            Productos y precios
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            {offers.length} {offers.length === 1 ? "oferta disponible" : "ofertas disponibles"} para esta tienda.
          </p>
        </div>

        {sortedOffers.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="hidden grid-cols-[minmax(260px,1.5fr)_minmax(140px,0.75fr)_150px] gap-4 border-b border-stone-200 bg-stone-50 px-4 py-3 text-xs font-black uppercase text-stone-500 lg:grid">
            <span>Producto</span>
            <span>Precio</span>
            <span className="text-right">Acción</span>
          </div>
          <div className="divide-y divide-stone-200">
            {sortedOffers.map((offer) => (
              <div
                key={offer.id}
                className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(260px,1.5fr)_minmax(140px,0.75fr)_150px] lg:items-center"
              >
                <div>
                  {offer.product ? (
                    <Link
                      href={`/productos/${offer.product.slug}`}
                      className="font-black text-stone-950 hover:text-emerald-700"
                    >
                      {offer.product.name}
                    </Link>
                  ) : (
                    <span className="font-black text-stone-950">Producto</span>
                  )}
                  <p className="mt-1 text-sm text-stone-500">
                    {offer.product?.brand?.name} / {offer.product?.category?.name}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold text-stone-500 lg:hidden">Precio</p>
                  <p className="text-lg font-black text-stone-950">
                    {formatPrice(offer.price, offer.currency)}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-stone-500">
                    {offer.currency}
                  </p>
                </div>
                <div className="lg:text-right">
                  <a
                    href={offer.offerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Abre el link directo del producto en la tienda"
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-stone-200 px-4 text-sm font-black text-stone-700 transition hover:border-emerald-300 hover:text-emerald-700 lg:w-auto"
                  >
                    Ver en tienda
                    <ExternalLink size={15} aria-hidden="true" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
        ) : (
          <div className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center">
            <h3 className="text-lg font-bold text-stone-950">
              Esta tienda no tiene ofertas activas.
            </h3>
            <p className="mt-2 text-sm leading-6 text-stone-500">
              Cuando existan precios vigentes para esta tienda, van a aparecer aca.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
