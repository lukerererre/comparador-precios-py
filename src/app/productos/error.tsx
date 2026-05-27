"use client";

type ProductsErrorProps = {
  error: Error;
  reset: () => void;
};

export default function ProductsError({ error, reset }: ProductsErrorProps) {
  const hasMessage = Boolean(error.message);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-14 text-center sm:px-6 lg:px-8">
      <div className="rounded-lg border border-red-100 bg-white p-8 shadow-sm">
        <p className="text-sm font-bold uppercase text-red-600">
          No pudimos cargar el catalogo
        </p>
        <h1 className="mt-2 text-2xl font-bold text-stone-950">
          Hubo un problema leyendo productos desde Supabase.
        </h1>
        <p className="mt-3 text-sm leading-6 text-stone-500">
          {hasMessage
            ? "Revisá la conexion y probá de nuevo."
            : "Probá actualizar la pagina en unos segundos."}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-emerald-700 px-5 text-sm font-semibold text-white transition hover:bg-emerald-600"
        >
          Reintentar
        </button>
      </div>
    </div>
  );
}
