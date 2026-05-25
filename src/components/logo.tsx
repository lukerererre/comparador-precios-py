import Link from "next/link";
import { SearchCheck } from "lucide-react";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="PreciosParaguay">
      <span className="flex size-10 items-center justify-center rounded-lg bg-stone-950 text-emerald-300 shadow-sm">
        <SearchCheck size={20} aria-hidden="true" />
      </span>
      <span className="text-xl font-black tracking-normal text-stone-950">
        Precios<span className="text-emerald-700">Paraguay</span>
      </span>
    </Link>
  );
}
