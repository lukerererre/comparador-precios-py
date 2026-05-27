export default function ProductsLoading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
      <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <div className="h-4 w-28 rounded bg-stone-100" />
        <div className="mt-4 h-9 w-72 max-w-full rounded bg-stone-100" />
        <div className="mt-3 h-4 w-full max-w-xl rounded bg-stone-100" />
        <div className="mt-6 h-11 w-full rounded bg-stone-100 lg:max-w-xl" />
      </div>
      <div className="mt-5 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div
            key={index}
            className="h-80 rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
          >
            <div className="aspect-[4/3] rounded bg-stone-100" />
            <div className="mt-4 h-3 w-20 rounded bg-stone-100" />
            <div className="mt-3 h-5 w-full rounded bg-stone-100" />
            <div className="mt-2 h-5 w-4/5 rounded bg-stone-100" />
            <div className="mt-8 h-10 w-full rounded bg-stone-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
