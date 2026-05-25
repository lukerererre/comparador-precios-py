const DEFAULT_USER_AGENT =
  "PreciosParaguayBot/0.1 dry-run (+https://preciosparaguay.local)";

const REQUEST_TIMEOUT_MS = 10_000;

export async function fetchHtml(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;

  try {
    response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "es-PY,es;q=0.9",
        "user-agent": DEFAULT_USER_AGENT,
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Timeout al leer ${url}`);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} al leer ${url}`);
  }

  return response.text();
}

export async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function absoluteUrl(baseUrl: string, url: string | undefined) {
  if (!url) return undefined;
  try {
    return new URL(url.trim(), baseUrl).toString();
  } catch {
    return undefined;
  }
}
