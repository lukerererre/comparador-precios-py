"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { slugify } from "@/lib/format";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type { Availability, Currency, TrustLevel } from "@/lib/types";

type AdminSection = "stores" | "products" | "offers";

function requireSupabaseAdmin() {
  const supabase = getSupabaseAdminClient();

  if (!supabase) {
    throw new Error("Configura la clave de servidor para guardar cambios.");
  }

  return supabase;
}

function textValue(formData: FormData, key: string) {
  const value = formData.get(key);

  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function requiredTextValue(formData: FormData, key: string, label: string) {
  const value = textValue(formData, key);

  if (!value) {
    throw new Error(`${label} es obligatorio.`);
  }

  return value;
}

function nullableTextValue(formData: FormData, key: string) {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function booleanValue(formData: FormData, key: string) {
  return formData.get(key) === "on";
}

function priceValue(formData: FormData) {
  const value = Number(textValue(formData, "price"));

  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("El precio debe ser mayor a cero.");
  }

  return value;
}

function revalidateAdmin() {
  revalidatePath("/");
  revalidatePath("/buscar");
  revalidatePath("/admin");
  revalidatePath("/admin/stores");
  revalidatePath("/admin/products");
  revalidatePath("/admin/offers");
}

function friendlyError(error: unknown) {
  const message = error instanceof Error ? error.message : "";

  if (message.includes("clave de servidor")) {
    return message;
  }

  if (message.includes("obligatorio") || message.includes("mayor a cero")) {
    return message;
  }

  if (message.toLowerCase().includes("duplicate")) {
    return "Ya existe un registro con ese slug o link.";
  }

  return "No se pudo guardar el cambio. Revisá los datos e intentá de nuevo.";
}

function actionUrl(section: AdminSection, type: "success" | "error", message: string) {
  return `/admin/${section}?${type}=${encodeURIComponent(message)}`;
}

export async function createStoreAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const name = requiredTextValue(formData, "name", "El nombre");
    const slug = textValue(formData, "slug") || slugify(name);

    if (!slug) {
      throw new Error("El slug es obligatorio.");
    }

    const { error } = await supabase.from("stores").insert({
      name,
      slug,
      logo_url: nullableTextValue(formData, "logo_url"),
      website_url: nullableTextValue(formData, "website_url"),
      trust_level: textValue(formData, "trust_level") as TrustLevel,
      is_active: booleanValue(formData, "is_active"),
    });

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("stores", "error", friendlyError(error)));
  }

  redirect(actionUrl("stores", "success", "Tienda creada correctamente."));
}

export async function updateStoreAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");
    const name = requiredTextValue(formData, "name", "El nombre");
    const slug = textValue(formData, "slug") || slugify(name);

    if (!slug) {
      throw new Error("El slug es obligatorio.");
    }

    const { error } = await supabase
      .from("stores")
      .update({
        name,
        slug,
        logo_url: nullableTextValue(formData, "logo_url"),
        website_url: nullableTextValue(formData, "website_url"),
        trust_level: textValue(formData, "trust_level") as TrustLevel,
        is_active: booleanValue(formData, "is_active"),
      })
      .eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("stores", "error", friendlyError(error)));
  }

  redirect(actionUrl("stores", "success", "Tienda actualizada correctamente."));
}

export async function deleteStoreAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");
    const { error } = await supabase.from("stores").delete().eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("stores", "error", friendlyError(error)));
  }

  redirect(actionUrl("stores", "success", "Tienda eliminada correctamente."));
}

export async function createProductAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const name = requiredTextValue(formData, "name", "El nombre");
    const slug = textValue(formData, "slug") || slugify(name);

    if (!slug) {
      throw new Error("El slug es obligatorio.");
    }

    const { error } = await supabase.from("products").insert({
      name,
      slug,
      description: nullableTextValue(formData, "description"),
      image_url: requiredTextValue(formData, "image_url", "La imagen"),
      category_id: requiredTextValue(formData, "category_id", "La categoría"),
      brand_id: requiredTextValue(formData, "brand_id", "La marca"),
      is_popular: booleanValue(formData, "is_popular"),
    });

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("products", "error", friendlyError(error)));
  }

  redirect(actionUrl("products", "success", "Producto creado correctamente."));
}

export async function updateProductAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");
    const name = requiredTextValue(formData, "name", "El nombre");
    const slug = textValue(formData, "slug") || slugify(name);

    if (!slug) {
      throw new Error("El slug es obligatorio.");
    }

    const { error } = await supabase
      .from("products")
      .update({
        name,
        slug,
        description: nullableTextValue(formData, "description"),
        image_url: requiredTextValue(formData, "image_url", "La imagen"),
        category_id: requiredTextValue(formData, "category_id", "La categoría"),
        brand_id: requiredTextValue(formData, "brand_id", "La marca"),
        is_popular: booleanValue(formData, "is_popular"),
      })
      .eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("products", "error", friendlyError(error)));
  }

  redirect(actionUrl("products", "success", "Producto actualizado correctamente."));
}

export async function deleteProductAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");
    const { error } = await supabase.from("products").delete().eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("products", "error", friendlyError(error)));
  }

  redirect(actionUrl("products", "success", "Producto eliminado correctamente."));
}

export async function createOfferAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();

    const { error } = await supabase.from("offers").insert({
      product_id: requiredTextValue(formData, "product_id", "El producto"),
      store_id: requiredTextValue(formData, "store_id", "La tienda"),
      price: priceValue(formData),
      currency: textValue(formData, "currency") as Currency,
      offer_url: requiredTextValue(formData, "offer_url", "El link de la tienda"),
      availability: textValue(formData, "availability") as Availability,
      source_type: "manual",
      is_active: booleanValue(formData, "is_active"),
      last_checked_at: new Date().toISOString(),
    });

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("offers", "error", friendlyError(error)));
  }

  redirect(actionUrl("offers", "success", "Oferta creada correctamente."));
}

export async function updateOfferAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");

    const { error } = await supabase
      .from("offers")
      .update({
        product_id: requiredTextValue(formData, "product_id", "El producto"),
        store_id: requiredTextValue(formData, "store_id", "La tienda"),
        price: priceValue(formData),
        currency: textValue(formData, "currency") as Currency,
        offer_url: requiredTextValue(formData, "offer_url", "El link de la tienda"),
        availability: textValue(formData, "availability") as Availability,
        source_type: "manual",
        is_active: booleanValue(formData, "is_active"),
        last_checked_at: new Date().toISOString(),
      })
      .eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("offers", "error", friendlyError(error)));
  }

  redirect(actionUrl("offers", "success", "Oferta actualizada correctamente."));
}

export async function deleteOfferAction(formData: FormData) {
  try {
    const supabase = requireSupabaseAdmin();
    const id = requiredTextValue(formData, "id", "El ID");
    const { error } = await supabase.from("offers").delete().eq("id", id);

    if (error) throw error;
    revalidateAdmin();
  } catch (error) {
    redirect(actionUrl("offers", "error", friendlyError(error)));
  }

  redirect(actionUrl("offers", "success", "Oferta eliminada correctamente."));
}
