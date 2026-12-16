/**
 * BETNA chatbot - secure EasyOrders read-only proxy
 * Deploy as a Cloudflare Worker.
 * Set EASYORDERS_API_KEY as a secret in Worker settings.
 * Never put the key in frontend code or commit it to GitHub.
 */
const API_BASE = "https://api.easy-orders.net/api/v1/external-apps";

function corsHeaders(origin) {
  const allowed = (globalThis.ALLOWED_ORIGIN || "").trim();
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
  if (allowed && origin === allowed) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    if (!env.EASYORDERS_API_KEY) {
      return Response.json({ error: "Server is missing EasyOrders API secret" }, { status: 500, headers });
    }

    let endpoint;
    if (url.pathname === "/api/products") endpoint = "/products";
    else if (url.pathname === "/api/categories") endpoint = "/categories/";
    else return Response.json({ error: "Not found" }, { status: 404, headers });

    const upstream = await fetch(API_BASE + endpoint + url.search, {
      method: "GET",
      headers: { "Api-Key": env.EASYORDERS_API_KEY, "Accept": "application/json" }
    });

    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        ...headers,
        "Content-Type": upstream.headers.get("Content-Type") || "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      }
    });
  }
};
