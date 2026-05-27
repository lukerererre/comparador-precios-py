import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Store as StoreIcon } from "lucide-react";

import { StoreLogo } from "@/components/store-logo";
import { TrustBadge } from "@/components/trust-badge";
import { getStoreSummaries } from "@/lib/data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tiendas | PreciosParaguay",
  description:
    "Tiendas disponibles para comparar productos y precios de tecnologia en Paraguay.",
};

export default async function StoresPage() {
  const stores = await getStoreSummaries();

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase text-emerald-700">
              <StoreIcon size={15} aria-hidden="true" />
              Tiendas
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-normal text-stone-950">
              Tiendas para comparar
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">
              Revisá tiendas con ofertas cargadas y entrá a sus productos disponibles
              para comparar precios.
            </p>
          </div>
          <p className="text-sm font-semibold text-stone-500">
            {stores.length} {stores.length === 1 ? "tienda activa" : "tiendas activas"}
          </p>
        </div>
      </section>

      {stores.length > 0 ? (
        <section className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((store) => (
            <Link
              key={store.id}
              href={`/tiendas/${store.slug}`}
              className="group flex h-full flex-col rounded-lg border border-stone-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lg hover:shadow-stone-200/80"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <StoreLogo store={store} size="md" />
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-bold text-stone-950">
                      {store.name}
                    </h2>
                    <div className="mt-1">
                      <TrustBadge level={store.trustLevel} />
                    </div>
                  </div>
                </div>
                <ArrowRight
                  size={18}
                  className="shrink-0 text-stone-400 transition group-hover:text-emerald-700"
                  aria-hidden="true"
                />
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-stone-100 pt-4">
                <div>
                  <p className="text-xs font-bold uppercase text-stone-500">
                    Productos
                  </p>
                  <p className="mt-1 text-xl font-bold text-stone-950">
                    {store.productCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase text-stone-500">Ofertas</p>
                  <p className="mt-1 text-xl font-bold text-stone-950">
                    {store.offerCount}
                  </p>
                </div>
              </div>
            </Link>
          ))}
        </section>
      ) : (
        <section className="mt-5 rounded-lg border border-dashed border-stone-300 bg-white p-10 text-center">
          <h2 className="text-lg font-bold text-stone-950">
            No hay tiendas activas para mostrar.
          </h2>
          <p className="mt-2 text-sm text-stone-500">
            Cuando existan tiendas con datos públicos, van a aparecer en esta lista.
          </p>
        </section>
      )}
    </div>
  );
}
