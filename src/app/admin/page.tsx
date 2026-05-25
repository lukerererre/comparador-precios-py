import Link from "next/link";
import { Boxes, Store, Tag } from "lucide-react";

import { getProducts, getStores } from "@/lib/data";

export default async function AdminPage() {
  const [products, stores] = await Promise.all([getProducts(), getStores()]);
  const offers = products.flatMap((product) => product.offers ?? []);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Link
          href="/admin/stores"
          className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <Store className="text-emerald-600" size={22} aria-hidden="true" />
            <p className="text-sm font-semibold text-stone-500">Tiendas</p>
          </div>
          <p className="mt-4 text-3xl font-bold text-stone-950">{stores.length}</p>
        </Link>
        <Link
          href="/admin/products"
          className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <Boxes className="text-red-500" size={22} aria-hidden="true" />
            <p className="text-sm font-semibold text-stone-500">Productos</p>
          </div>
          <p className="mt-4 text-3xl font-bold text-stone-950">{products.length}</p>
        </Link>
        <Link
          href="/admin/offers"
          className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
        >
          <div className="flex items-center gap-3">
            <Tag className="text-amber-500" size={22} aria-hidden="true" />
            <p className="text-sm font-semibold text-stone-500">Ofertas</p>
          </div>
          <p className="mt-4 text-3xl font-bold text-stone-950">{offers.length}</p>
        </Link>
      </div>

      <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold text-stone-950">Flujo recomendado</h2>
        <div className="mt-4 grid gap-3 text-sm text-stone-600 md:grid-cols-3">
          <p className="rounded-md bg-stone-50 p-3">
            1. Cargá o revisá las tiendas y su nivel de confianza.
          </p>
          <p className="rounded-md bg-stone-50 p-3">
            2. Cargá productos con marca, categoría e imagen.
          </p>
          <p className="rounded-md bg-stone-50 p-3">
            3. Asociá cada oferta con precio y URL directa de la oferta.
          </p>
        </div>
      </section>
    </div>
  );
}
