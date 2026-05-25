/* eslint-disable @next/next/no-img-element */
import type { Store } from "@/lib/types";

type StoreLogoProps = {
  store: Store;
  size?: "sm" | "md" | "lg";
};

const sizes = {
  sm: "size-9 text-sm",
  md: "size-12 text-base",
  lg: "size-20 text-2xl",
};

export function StoreLogo({ store, size = "md" }: StoreLogoProps) {
  if (store.logoUrl) {
    return (
      <img
        src={store.logoUrl}
        alt={`Logo de ${store.name}`}
        className={`${sizes[size]} rounded-md border border-stone-200 object-contain`}
      />
    );
  }

  const initials = store.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <span
      className={`${sizes[size]} flex items-center justify-center rounded-md bg-stone-950 font-semibold text-white`}
      aria-label={`Logo de ${store.name}`}
    >
      {initials}
    </span>
  );
}
