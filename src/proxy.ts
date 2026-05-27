import { NextRequest, NextResponse } from "next/server";

function unauthorized() {
  return new NextResponse("Autenticacion requerida", {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="PreciosParaguay Admin"',
    },
  });
}

export function proxy(request: NextRequest) {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !password) {
    if (process.env.NODE_ENV === "production") {
      return unauthorized();
    }

    return NextResponse.next();
  }

  const authorization = request.headers.get("authorization");

  if (!authorization?.startsWith("Basic ")) {
    return unauthorized();
  }

  const [requestUsername, requestPassword] = atob(
    authorization.replace("Basic ", ""),
  ).split(":");

  if (requestUsername === username && requestPassword === password) {
    return NextResponse.next();
  }

  return unauthorized();
}

export const config = {
  matcher: ["/admin/:path*"],
};
