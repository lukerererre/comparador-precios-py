import Link from "next/link";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";

import {
  createOfferAction,
  deleteOfferAction,
  updateOfferAction,
} from "@/app/admin/actions";
import { AdminNotice } from "@/components/admin-notice";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { getProducts, getStores } from "@/lib/data";
import { firstParam, formatDate, formatPrice } from "@/lib/format";
import { isSupabaseAdminConfigured } from "@/lib/supabase/server";
import type { Offer, Product, SearchParams, Store } from "@/lib/types";

type OffersAdminPageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function OffersAdminPage({ searchParams }: OffersAdminPageProps) {
  const [products, stores, params] = await Promise.all([
    getProducts(),
    getStores(),
    searchParams,
  ]);
  const offers = products.flatMap((product) =>
    (product.offers ?? []).map((offer) => ({ ...offer, product })),
  );
  const editing = offers.find((offer) => offer.id === firstParam(params, "edit"));
  const adminReady = isSupabaseAdminConfigured();
  const query = firstParam(params, "q")?.toLowerCase().trim() ?? "";
  const filteredOffers = query
    ? offers.filter((offer) =>
        [
          offer.product?.name ?? "",
          offer.product?.brand?.name ?? "",
          offer.store?.name ?? "",
          offer.offerUrl,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : offers;

  return (
    <div className="space-y-5">
      <AdminNotice
        success={firstParam(params, "success")}
        error={firstParam(params, "error")}
      />

      <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
        <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Plus size={18} className="text-emerald-600" aria-hidden="true" />
              <h2 className="font-semibold text-stone-950">
                {editing ? "Editar oferta" : "Crear oferta"}
              </h2>
            </div>
            {editing ? (
              <Link
                href="/admin/offers"
                className="text-xs font-semibold text-stone-500 hover:text-emerald-700"
              >
                Cancelar
              </Link>
            ) : null}
          </div>
          <OfferForm
            offer={editing}
            products={products}
            stores={stores}
            disabled={!adminReady}
          />
        </section>

        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="space-y-3 border-b border-stone-200 px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-semibold text-stone-950">
                Ofertas ({filteredOffers.length})
              </h2>
              <form action="/admin/offers" className="relative w-full sm:max-w-xs">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                  aria-hidden="true"
                />
                <input
                  name="q"
                  defaultValue={query}
                  placeholder="Buscar oferta"
                  className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </form>
            </div>
          </div>
          <div className="divide-y divide-stone-200">
            {filteredOffers.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-col gap-4 p-5 xl:flex-row xl:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-stone-950">{offer.product?.name}</p>
                  <p className="mt-1 text-sm text-stone-500">
                    {offer.store?.name} / {formatDate(offer.lastCheckedAt)}
                  </p>
                </div>
                <p className="font-bold text-emerald-700">
                  {formatPrice(offer.price, offer.currency)}
                </p>
                <div className="flex gap-2">
                  <Link
                    href={`/admin/offers?edit=${offer.id}`}
                    className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-emerald-200 hover:text-emerald-700"
                    aria-label={`Editar oferta ${offer.id}`}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </Link>
                  <form action={deleteOfferAction}>
                    <input type="hidden" name="id" value={offer.id} />
                    <ConfirmSubmitButton
                      disabled={!adminReady}
                      message={`¿Eliminar la oferta de "${offer.product?.name}" en ${offer.store?.name}?`}
                      className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label={`Eliminar oferta ${offer.id}`}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </ConfirmSubmitButton>
                  </form>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function OfferForm({
  offer,
  products,
  stores,
  disabled,
}: {
  offer?: Offer;
  products: Product[];
  stores: Store[];
  disabled: boolean;
}) {
  const disabledReason = disabled
    ? "Configura la clave de servidor para guardar ofertas."
    : null;

  return (
    <form action={offer ? updateOfferAction : createOfferAction} className="space-y-4">
      {offer ? <input type="hidden" name="id" value={offer.id} /> : null}
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Producto</span>
        <select
          name="product_id"
          required
          defaultValue={offer?.productId ?? ""}
          disabled={disabled}
          className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        >
          <option value="">Elegir</option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Tienda</span>
        <select
          name="store_id"
          required
          defaultValue={offer?.storeId ?? ""}
          disabled={disabled}
          className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        >
          <option value="">Elegir</option>
          {stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
        <label className="block space-y-2 text-sm font-medium text-stone-700">
          <span>Precio</span>
          <input
            name="price"
            type="number"
            min="1"
            step="1000"
            required
            defaultValue={offer?.price}
            disabled={disabled}
            placeholder="Ej. 2890000"
            className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
          />
        </label>
        <label className="block space-y-2 text-sm font-medium text-stone-700">
          <span>Moneda</span>
          <select
            name="currency"
            defaultValue={offer?.currency ?? "PYG"}
            disabled={disabled}
            required
            className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
          >
            <option value="PYG">PYG</option>
            <option value="USD">USD</option>
          </select>
        </label>
      </div>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>URL directa de la oferta</span>
        <input
          name="offer_url"
          type="url"
          required
          defaultValue={offer?.offerUrl}
          disabled={disabled}
          placeholder="https://tienda.com.py/producto..."
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
        <span className="block text-xs font-semibold text-stone-500">
          Pegá el link directo del producto en la tienda.
        </span>
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Disponibilidad</span>
        <select
          name="availability"
          defaultValue={offer?.availability ?? "unknown"}
          disabled={disabled}
          required
          className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        >
          <option value="in_stock">Disponible</option>
          <option value="out_of_stock">Sin stock</option>
          <option value="preorder">Preventa</option>
          <option value="unknown">Consultar</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
        <input
          name="is_active"
          type="checkbox"
          defaultChecked
          disabled={disabled}
          className="size-4 rounded border-stone-300 text-emerald-600"
        />
        Activa
      </label>
      {disabledReason ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {disabledReason}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={disabled}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-stone-300"
      >
        <Plus size={16} aria-hidden="true" />
        {offer ? "Guardar cambios" : "Crear oferta"}
      </button>
    </form>
  );
}
