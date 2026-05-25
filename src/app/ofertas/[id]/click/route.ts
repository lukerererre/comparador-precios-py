import { NextRequest, NextResponse } from "next/server";

import { getOfferById } from "@/lib/data";
import { getSupabasePublicClient } from "@/lib/supabase/server";

type ClickRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: ClickRouteContext) {
  const { id } = await context.params;
  const offer = await getOfferById(id);

  if (!offer) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  const supabase = getSupabasePublicClient();

  if (supabase) {
    await supabase.from("clicks").insert({
      offer_id: offer.id,
      product_id: offer.productId,
      store_id: offer.storeId,
      referer: request.headers.get("referer"),
      user_agent: request.headers.get("user-agent"),
    });
  }

  return NextResponse.redirect(offer.offerUrl);
}
