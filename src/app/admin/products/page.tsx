import Link from "next/link";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";

import {
  createProductAction,
  deleteProductAction,
  updateProductAction,
} from "@/app/admin/actions";
import { AdminNotice } from "@/components/admin-notice";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SlugFields } from "@/components/slug-fields";
import { getBrands, getCategories, getProducts } from "@/lib/data";
import { firstParam } from "@/lib/format";
import { isSupabaseAdminConfigured } from "@/lib/supabase/server";
import type { Brand, Category, Product, SearchParams } from "@/lib/types";

type ProductsAdminPageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function ProductsAdminPage({
  searchParams,
}: ProductsAdminPageProps) {
  const [products, categories, brands, params] = await Promise.all([
    getProducts(),
    getCategories(),
    getBrands(),
    searchParams,
  ]);
  const editing = products.find((product) => product.id === firstParam(params, "edit"));
  const adminReady = isSupabaseAdminConfigured();
  const query = firstParam(params, "q")?.toLowerCase().trim() ?? "";
  const filteredProducts = query
    ? products.filter((product) =>
        [
          product.name,
          product.slug,
          product.brand?.name ?? "",
          product.category?.name ?? "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : products;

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
                {editing ? "Editar producto" : "Crear producto"}
              </h2>
            </div>
            {editing ? (
              <Link
                href="/admin/products"
                className="text-xs font-semibold text-stone-500 hover:text-emerald-700"
              >
                Cancelar
              </Link>
            ) : null}
          </div>
          <ProductForm
            product={editing}
            categories={categories}
            brands={brands}
            disabled={!adminReady}
          />
        </section>

        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="space-y-3 border-b border-stone-200 px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-semibold text-stone-950">
                Productos ({filteredProducts.length})
              </h2>
              <form action="/admin/products" className="relative w-full sm:max-w-xs">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                  aria-hidden="true"
                />
                <input
                  name="q"
                  defaultValue={query}
                  placeholder="Buscar producto"
                  className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </form>
            </div>
          </div>
          <div className="divide-y divide-stone-200">
            {filteredProducts.map((product) => (
              <div
                key={product.id}
                className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-stone-950">{product.name}</p>
                  <p className="mt-1 text-sm text-stone-500">
                    {product.brand?.name} / {product.category?.name}
                  </p>
                </div>
                <span
                  className={`w-fit rounded-md px-2 py-1 text-xs font-semibold ${
                    product.isPopular
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-stone-100 text-stone-600"
                  }`}
                >
                  {product.isPopular ? "Popular" : "Normal"}
                </span>
                <div className="flex gap-2">
                  <Link
                    href={`/admin/products?edit=${product.id}`}
                    className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-emerald-200 hover:text-emerald-700"
                    aria-label={`Editar ${product.name}`}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </Link>
                  <form action={deleteProductAction}>
                    <input type="hidden" name="id" value={product.id} />
                    <ConfirmSubmitButton
                      disabled={!adminReady}
                      message={`¿Eliminar el producto "${product.name}"? También se eliminarán sus ofertas.`}
                      className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label={`Eliminar ${product.name}`}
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

function ProductForm({
  product,
  categories,
  brands,
  disabled,
}: {
  product?: Product;
  categories: Category[];
  brands: Brand[];
  disabled: boolean;
}) {
  const disabledReason = disabled
    ? "Configura la clave de servidor para guardar productos."
    : null;

  return (
    <form action={product ? updateProductAction : createProductAction} className="space-y-4">
      {product ? <input type="hidden" name="id" value={product.id} /> : null}
      <SlugFields
        defaultName={product?.name}
        defaultSlug={product?.slug}
        disabled={disabled}
      />
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Imagen URL</span>
        <input
          name="image_url"
          type="url"
          required
          defaultValue={product?.imageUrl}
          disabled={disabled}
          placeholder="https://..."
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Descripción</span>
        <textarea
          name="description"
          defaultValue={product?.description ?? ""}
          disabled={disabled}
          rows={3}
          className="w-full rounded-md border border-stone-200 px-3 py-2 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-2 text-sm font-medium text-stone-700">
          <span>Categoría</span>
          <select
            name="category_id"
            required
            defaultValue={product?.categoryId ?? ""}
            disabled={disabled}
            className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
          >
            <option value="">Elegir</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-2 text-sm font-medium text-stone-700">
          <span>Marca</span>
          <select
            name="brand_id"
            required
            defaultValue={product?.brandId ?? ""}
            disabled={disabled}
            className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
          >
            <option value="">Elegir</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
        <input
          name="is_popular"
          type="checkbox"
          defaultChecked={product?.isPopular ?? false}
          disabled={disabled}
          className="size-4 rounded border-stone-300 text-emerald-600"
        />
        Popular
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
        {product ? "Guardar cambios" : "Crear producto"}
      </button>
    </form>
  );
}
