export default function PublicLoading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <div className="h-4 w-32 rounded bg-stone-100" />
        <div className="mt-4 h-10 w-96 max-w-full rounded bg-stone-100" />
        <div className="mt-3 h-4 w-full max-w-2xl rounded bg-stone-100" />
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div
            key={index}
            className="h-72 rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
          >
            <div className="aspect-[4/3] rounded bg-stone-100" />
            <div className="mt-4 h-3 w-20 rounded bg-stone-100" />
            <div className="mt-3 h-5 w-full rounded bg-stone-100" />
            <div className="mt-2 h-5 w-4/5 rounded bg-stone-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
