"use client";

import { useState } from "react";

type SlugFieldsProps = {
  defaultName?: string;
  defaultSlug?: string;
  disabled?: boolean;
};

function slugifyClient(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function SlugFields({
  defaultName = "",
  defaultSlug = "",
  disabled = false,
}: SlugFieldsProps) {
  const [name, setName] = useState(defaultName);
  const [slug, setSlug] = useState(defaultSlug || slugifyClient(defaultName));
  const [slugTouched, setSlugTouched] = useState(Boolean(defaultSlug));

  return (
    <>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Nombre</span>
        <input
          name="name"
          required
          value={name}
          disabled={disabled}
          onChange={(event) => {
            const nextName = event.target.value;
            setName(nextName);

            if (!slugTouched) {
              setSlug(slugifyClient(nextName));
            }
          }}
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Slug</span>
        <input
          name="slug"
          value={slug}
          disabled={disabled}
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(slugifyClient(event.target.value));
          }}
          placeholder="se-genera-desde-el-nombre"
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
    </>
  );
}
