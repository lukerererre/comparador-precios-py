import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 text-center sm:px-6 lg:px-8">
      <div className="rounded-lg border border-stone-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-bold uppercase text-emerald-700">
          Pagina no encontrada
        </p>
        <h1 className="mt-2 text-2xl font-bold text-stone-950">
          No encontramos la ruta que buscabas.
        </h1>
        <p className="mt-3 text-sm leading-6 text-stone-500">
          Podés volver al inicio o seguir explorando productos disponibles.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center rounded-md bg-emerald-700 px-5 text-sm font-semibold text-white transition hover:bg-emerald-600"
          >
            Ir al inicio
          </Link>
          <Link
            href="/productos"
            className="inline-flex h-11 items-center justify-center rounded-md border border-stone-200 px-5 text-sm font-semibold text-stone-700 transition hover:border-emerald-300 hover:text-emerald-700"
          >
            Ver productos
          </Link>
        </div>
      </div>
    </div>
  );
}
