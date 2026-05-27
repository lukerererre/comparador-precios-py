export default function StoresLoading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
      <div className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
        <div className="h-4 w-24 rounded bg-stone-100" />
        <div className="mt-4 h-9 w-72 max-w-full rounded bg-stone-100" />
        <div className="mt-3 h-4 w-full max-w-xl rounded bg-stone-100" />
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div
            key={index}
            className="h-44 rounded-lg border border-stone-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center gap-3">
              <div className="size-12 rounded bg-stone-100" />
              <div className="flex-1">
                <div className="h-5 w-32 rounded bg-stone-100" />
                <div className="mt-2 h-5 w-24 rounded bg-stone-100" />
              </div>
            </div>
            <div className="mt-6 h-12 rounded bg-stone-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
