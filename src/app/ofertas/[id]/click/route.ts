import { NextRequest, NextResponse } from "next/server";

import { getOfferById } from "@/lib/data";

type ClickRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: ClickRouteContext) {
  const { id } = await context.params;
  const offer = await getOfferById(id);

  if (!offer) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.redirect(offer.offerUrl);
}
