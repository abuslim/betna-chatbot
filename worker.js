/**
 * BETNA chatbot - secure EasyOrders + Gemini proxy.
 * Secrets required in Cloudflare Worker:
 * EASYORDERS_API_KEY
 * GEMINI_API_KEY
 */
const API_BASE = "https://api.easy-orders.net/api/v1/external-apps";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_MODEL = "gemini-4-hydrogen";
const ALLOWED_ORIGINS = new Set([
  "https://abuslim.github.io",
  "https://www.betna.shop",
  "https://betna.shop"
]);

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function unwrapList(value, keys) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.data)) return value.data;
  for (const key of keys) {
    if (value && Array.isArray(value[key])) return value[key];
  }
  return [];
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim();
}

function safeText(value, limit) {
  return String(value || "")
    .slice(0, limit)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, "[بريد إلكتروني مخفي]")
    .replace(/(?:\\+?20)?0?1[0125]\\d{8}/g, "[رقم هاتف مخفي]");
}

function scoreProduct(product, words) {
  const name = normalize(product.name);
  return words.reduce((score, word) => score + (name.includes(word) ? (word.length > 3 ? 3 : 1) : 0), 0);
}

async function getProducts(env) {
  const response = await fetch(API_BASE + "/products", {
    headers: { "Api-Key": env.EASYORDERS_API_KEY, "Accept": "application/json" }
  });
  if (!response.ok) throw new Error("EasyOrders products request failed: " + response.status);
  return unwrapList(await response.json(), ["products"]);
}

function publicProduct(p) {
  const slug = p.slug ? String(p.slug) : "";
  const rawPrice = p.sale_price != null && Number(p.sale_price) > 0 ? p.sale_price : p.price;
  return {
    id: p.id ?? null,
    name: String(p.name || ""),
    price: rawPrice == null ? null : Number(rawPrice),
    image: p.thumb || "",
    url: slug ? "https://www.betna.shop/products/" + encodeURIComponent(slug) : "",
    quantity: p.quantity ?? null
  };
}

async function handleChat(request, env, headers) {
  if (!env.GEMINI_API_KEY) {
    return Response.json({ error: "Server is missing Gemini API secret" }, { status: 500, headers });
  }
  if (!env.EASYORDERS_API_KEY) {
    return Response.json({ error: "Server is missing EasyOrders API secret" }, { status: 500, headers });
  }

  let payload;
  try { payload = await request.json(); }
  catch { return Response.json({ error: "Invalid JSON body" }, { status: 400, headers }); }

  const message = safeText(payload.message, 1000).trim();
  if (!message) return Response.json({ error: "Message is required" }, { status: 400, headers });

  let allProducts;
  try { allProducts = await getProducts(env); }
  catch {
    return Response.json({ error: "تعذر تحميل بيانات المنتجات من المتجر." }, { status: 502, headers });
  }

  const words = normalize(message).split(/\s+/).filter(w => w.length > 1);
  const ranked = allProducts
    .filter(p => p && p.hidden !== true && p.name)
    .map(p => ({ p, score: scoreProduct(p, words) }))
    .sort((a, b) => b.score - a.score);
  const matches = ranked.filter(x => x.score > 0).slice(0, 12).map(x => publicProduct(x.p));
  const catalog = (matches.length ? matches : ranked.slice(0, 12).map(x => publicProduct(x.p)))
    .map(p => ({ name: p.name, price: p.price, url: p.url, available_quantity: p.quantity }));

  const history = Array.isArray(payload.history) ? payload.history.slice(-6) : [];
  const transcript = history.map(item => {
    const role = item && item.role === "assistant" ? "المساعد" : "العميل";
    return role + ": " + safeText(item && item.content, 500);
  }).join("\n");

  const prompt = [
    "أنت موظف مبيعات وخدمة عملاء لمتجر بيتنا المصري. تحدث بالعربية المصرية البسيطة وباختصار ولباقة.",
    "اعتمد فقط على بيانات المنتجات المرفقة. لا تخترع منتجات أو أسعارًا أو خصومات أو مواصفات أو مخزونًا.",
    "إذا لم تجد منتجًا مناسبًا، اسأل العميل سؤالًا توضيحيًا بدل اختراع إجابة.",
    "اذكر السعر فقط إذا كان موجودًا في بيانات المنتج. لا تؤكد التوفر اعتمادًا على كمية غير موجودة.",
    "لا تطلب أرقام بطاقات أو كلمات مرور أو بيانات دفع. لا تجمع بيانات شخصية في هذه المرحلة.",
    "لو سأل العميل عن الطلب أو الشحن أو الاستبدال ولم توجد معلومة مؤكدة في البيانات، وضّح أن خدمة العملاء تؤكد التفاصيل.",
    "لا تذكر أنك نموذج ذكاء اصطناعي. لا تضع روابط غير موجودة في البيانات.",
    "",
    "سجل المحادثة السابق:",
    transcript || "لا يوجد.",
    "",
    "المنتجات المتاحة للبحث (قد لا تكون كلها مناسبة للسؤال):",
    JSON.stringify(catalog),
    "",
    "رسالة العميل الحالية:",
    message,
    "",
    "اكتب ردًا قصيرًا ومفيدًا، وإذا احتجت اسأل سؤالًا واحدًا فقط."
  ].join("\n");

  let aiResponse;
  try {
    aiResponse = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
        "Api-Revision": "2026-05-20"
      },
      body: JSON.stringify({ model: GEMINI_MODEL, input: prompt })
    });
  } catch {
    return Response.json({ error: "تعذر الاتصال بخدمة المساعد حاليًا." }, { status: 502, headers });
  }

  const aiData = await aiResponse.json().catch(() => ({}));
  if (!aiResponse.ok) {
    return Response.json({
      error: "Gemini API error",
      detail: aiData.error?.message || "تعذر الحصول على رد من Gemini.",
      status: aiResponse.status
    }, { status: aiResponse.status, headers });
  }

  let reply = String(aiData.output_text || "").trim();
  if (!reply && Array.isArray(aiData.steps)) {
    reply = aiData.steps
      .filter(step => step && step.type === "model_output" && Array.isArray(step.content))
      .flatMap(step => step.content)
      .filter(part => part && part.type === "text")
      .map(part => part.text || "")
      .join("\n")
      .trim();
  }
  if (!reply) reply = "معلش، مقدرتش أجهز رد دلوقتي. جرّب تسألني تاني.";

  return Response.json({
    reply,
    products: matches,
    model: GEMINI_MODEL
  }, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname === "/api/chat") {
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed" }, { status: 405, headers });
      }
      return handleChat(request, env, headers);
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
