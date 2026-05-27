import Link from "next/link";

export default function ProductNotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 text-center sm:px-6 lg:px-8">
      <div className="rounded-lg border border-stone-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-bold uppercase text-emerald-700">
          Producto no encontrado
        </p>
        <h1 className="mt-2 text-2xl font-bold text-stone-950">
          No encontramos ese producto en el catalogo.
        </h1>
        <p className="mt-3 text-sm leading-6 text-stone-500">
          Puede que el enlace haya cambiado o que el producto todavía no esté cargado.
        </p>
        <Link
          href="/productos"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-emerald-700 px-5 text-sm font-semibold text-white transition hover:bg-emerald-600"
        >
          Ver catalogo
        </Link>
      </div>
    </div>
  );
}
