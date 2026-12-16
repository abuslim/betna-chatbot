/**
 * BETNA chatbot - answers using EasyOrders store catalog only.
 * Cloudflare Worker secret required: EASYORDERS_API_KEY
 */
const API_BASE = "https://api.easy-orders.net/api/v1/external-apps";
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
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[بريد إلكتروني مخفي]")
    .replace(/(?:\+?20)?0?1[0125]\d{8}/g, "[رقم هاتف مخفي]");
}

function scoreProduct(product, words) {
  const name = normalize(product.name);
  return words.reduce(
    (score, word) => score + (name.includes(word) ? (word.length > 3 ? 3 : 1) : 0),
    0
  );
}

async function getProducts(env) {
  const all = [];
  const seen = new Set();
  const pageSize = 20;
  const maxPages = 100;

  for (let page = 1; page <= maxPages; page++) {
    const response = await fetch(
      API_BASE + "/products?page=" + page + "&limit=" + pageSize,
      { headers: { "Api-Key": env.EASYORDERS_API_KEY, "Accept": "application/json" } }
    );
    if (!response.ok) throw new Error("EasyOrders products request failed: " + response.status);
    const batch = unwrapList(await response.json(), ["products"]);
    if (!batch.length) break;

    let added = 0;
    for (const product of batch) {
      const key = String(product.id || product.slug || product.sku || "");
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      all.push(product);
      added++;
    }
    if (added === 0) break;
  }
  return all;
}

function publicProduct(p) {
  const slug = p.slug ? String(p.slug) : "";
  const rawPrice = p.sale_price != null && Number(p.sale_price) > 0
    ? p.sale_price
    : p.price;

  return {
    id: p.id ?? null,
    name: String(p.name || ""),
    price: rawPrice == null ? null : Number(rawPrice),
    image: p.thumb || "",
    url: slug ? "https://www.betna.shop/products/" + encodeURIComponent(slug) : "",
    quantity: p.quantity ?? null
  };
}

async function getCategories(env) {
  const response = await fetch(API_BASE + "/categories/", {
    headers: {
      "Api-Key": env.EASYORDERS_API_KEY,
      "Accept": "application/json"
    }
  });
  if (!response.ok) throw new Error("EasyOrders categories request failed: " + response.status);
  return unwrapList(await response.json(), ["categories"]);
}

function productSearchText(p) {
  return normalize([
    p.name, p.description, p.short_description, p.category_name,
    p.category && (p.category.name || p.category.title),
    p.brand, p.sku
  ].filter(Boolean).join(" "));
}

function storeReply(message, products, categories) {
  const q = normalize(message);
  const stopWords = new Set([
    "من","في","على","عن","هل","ايه","عايز","عاوزه","عايزه","عاوز","عاوزه",
    "ممكن","لو","سمحت","عندكم","عندك","عايزه","هو","هي","بكام","كام",
    "السعر","سعر","سعره","اسعار","اسعارها","الاسعار","المنتجات","منتجات",
    "عرض","وريني","اعرض","كل","متاح","المتاح","موجود","موجوده","المتاحه",
    "بالصور","صوره","صور","الاقسام","اقسام","قسم","رشح","رشحلي","رشحولي",
    "مناسب","مناسبه","ابعت","ابعتلي","صورته","رابطه","رابط","رابطه",
    "تفاصيل","معلومات","منتج","حاجه","الحاجه","اسمه","المتجر","مش","لي","ل","مع","عند","اي","عايز","عايزه","شهر","شهور"
  ]);
  const words = q.split(/\s+/).filter(word =>
    word.length > 1 && /[a-z\u0600-\u06FF]/i.test(word) && !stopWords.has(word)
  );

  const visible = products.filter(p => p && p.hidden !== true && p.name);
  const categoryIntent = /(^| )(الاقسام|اقسام|قسم|التصنيفات|تصنيفات)( |$)/.test(q);
  const categoryLabel = c => normalize(c && (c.name || c.title || c.category_name || c.label) || "");
  const categoryMatches = categories.filter(c => {
    const label = categoryLabel(c);
    return label && words.some(word => word.length >= 3 && (label.includes(word) || word.includes(label)));
  });
  const categoryProductMatches = (p, category) => {
    const targetName = categoryLabel(category);
    const targetIds = [category.id, category._id, category.category_id].filter(v => v != null).map(String);
    const directNames = [
      p.category_name, p.categoryName,
      p.category && (p.category.name || p.category.title || p.category.category_name),
      ...(Array.isArray(p.categories) ? p.categories.map(c => typeof c === "string" ? c : c && (c.name || c.title || c.category_name)) : [])
    ].filter(Boolean).map(normalize);
    if (targetName && directNames.some(name => name === targetName || name.includes(targetName))) return true;
    const directIds = [p.category_id, p.categoryId, p.category && (p.category.id || p.category._id),
      ...(Array.isArray(p.category_ids) ? p.category_ids : []),
      ...(Array.isArray(p.categories) ? p.categories.map(c => c && typeof c === "object" ? (c.id || c._id || c.category_id) : null) : [])
    ].filter(v => v != null).map(String);
    return targetIds.some(id => directIds.includes(id));
  };
  if (categoryIntent) {
    const names = categories.map(c => String(c.name || c.title || c.category_name || "")).filter(Boolean);
    return {
      reply: names.length
        ? "دي الأقسام الموجودة في المتجر:\\n" + names.slice(0, 30).map((name, i) => (i + 1) + "- " + name).join("\\n")
        : "مش قادر أجيب أسماء الأقسام دلوقتي. تقدر تشوفها من زر الأقسام في المتجر.",
      products: []
    };
  }

  const greeting = /(^| )(اهلا|اهلا وسهلا|السلام عليكم|صباح الخير|مساء الخير|ازيك|هاي|السلام|عليكم)( |$)/.test(q);
  if (greeting && words.length === 0) {
    return { reply: "أهلاً بحضرتك في متجر بيتنا! أقدر أساعدك في المنتجات وأسعارها وتفاصيلها المتاحة على المتجر. تحب تدور على إيه؟", products: [] };
  }

  const broadIntent = /(^| )(المنتجات|منتجات|كل المنتجات|عرض المنتجات|المتاح|المتاحه|ايه عندكم|عندكم ايه|وريني)( |$)/.test(q)
    || /المنتجات.*(المتاحه|المتاحة|عندكم)/.test(q);
  if (!words.length && !broadIntent) {
    return { reply: "أكيد أساعدك، بس محتاج أعرف بتدور على نوع منتج إيه؟ اكتب اسمه أو استخدامه، وأنا هعرض لك المنتجات المطابقة من المتجر فقط.", products: [] };
  }

  if (categoryMatches.length) {
    const categoryProducts = visible.filter(p => categoryMatches.some(c => categoryProductMatches(p, c)));
    const selected = categoryProducts.map(publicProduct);
    return {
      reply: selected.length
        ? "دي المنتجات الموجودة في قسم " + categoryMatches.map(categoryLabel).join(" و ") + " فقط، من متجر بيتنا:"
        : "لقيت القسم المطلوب، لكن مش قادر أحدد المنتجات التابعة له من بيانات المتجر الحالية. تقدر تفتح القسم من المتجر مباشرة.",
      products: selected
    };
  }

  const ranked = visible.map(product => {
    const nameText = normalize(product.name);
    const extraText = normalize([
      product.description, product.short_description, product.category_name,
      product.category && (product.category.name || product.category.title),
      product.brand
    ].filter(Boolean).join(" "));
    const nameScore = words.reduce((sum, word) => sum + (nameText.includes(word) ? (word.length >= 4 ? 3 : 2) : 0), 0);
    const extraScore = words.reduce((sum, word) => sum + (extraText.includes(word) ? (word.length >= 4 ? 1 : 0) : 0), 0);
    return { product, score: nameScore + extraScore, nameScore };
  }).filter(item => broadIntent || (item.nameScore > 0 && item.score >= 2))
    .sort((a, b) => b.score - a.score);

  const selected = (broadIntent ? ranked : ranked.slice(0, 20)).map(item => publicProduct(item.product));
  if (!selected.length) {
    const serviceQuestion = /(الشحن|توصيل|استبدال|استرجاع|اوردر|طلب|دفع|فيزا|عنوان|مواعيد|خدمه العملاء)/.test(q);
    return {
      reply: serviceQuestion
        ? "المعلومة دي مش موجودة ضمن بيانات المنتجات اللي أقدر أعتمد عليها. الأفضل تتأكد من خدمة عملاء متجر بيتنا."
        : "ملقتش منتج بالاسم أو المواصفات دي في متجر بيتنا. لو تحب، اكتب نوع تاني أو اسم أقرب للمنتج اللي بتدور عليه.",
      products: []
    };
  }

  const reply = broadIntent
    ? "دي المنتجات المتاحة في متجر بيتنا. تقدر تتصفحها بالصور والأسعار وتفتح أي منتج للطلب:"
    : "لقيت المنتجات المطابقة لطلبك في متجر بيتنا، بالصور والأسعار وروابط الطلب:";

  return { reply, products: selected };
}

async function handleChat(request, env, headers) {
  if (!env.EASYORDERS_API_KEY) {
    return Response.json(
      { error: "Server is missing EasyOrders API secret" },
      { status: 500, headers }
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400, headers });
  }

  const message = safeText(payload.message, 1000).trim();
  if (!message) {
    return Response.json({ error: "Message is required" }, { status: 400, headers });
  }

  let allProducts;
  try {
    allProducts = await getProducts(env);
  } catch {
    return Response.json(
      { error: "تعذر تحميل بيانات المنتجات من المتجر." },
      { status: 502, headers }
    );
  }

  let categories = [];
  try { categories = await getCategories(env); } catch { categories = []; }

  const result = storeReply(message, allProducts, categories);
  return Response.json({
    reply: result.reply,
    products: result.products,
    source: "easyorders_catalog"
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
        return Response.json(
          { error: "Method not allowed" },
          { status: 405, headers }
        );
      }
      return handleChat(request, env, headers);
    }

    if (request.method !== "GET") {
      return Response.json(
        { error: "Method not allowed" },
        { status: 405, headers }
      );
    }

    if (!env.EASYORDERS_API_KEY) {
      return Response.json(
        { error: "Server is missing EasyOrders API secret" },
        { status: 500, headers }
      );
    }

    if (url.pathname === "/api/debug-ramadan") {
      try {
        const [categories, products] = await Promise.all([getCategories(env), getProducts(env)]);
        const matches = categories.filter(c => normalize(c.name || c.title || c.category_name || "").includes("رمضان"));
        const filteredTests = [];
        for (const category of matches.slice(0, 5)) {
          const categoryId = category.id ?? category._id ?? category.category_id;
          if (categoryId == null) {
            filteredTests.push({ categoryName: category.name || category.title || "", error: "Category has no readable ID" });
            continue;
          }
          const response = await fetch(
            API_BASE + "/products?filter=category_id||eq||" + encodeURIComponent(String(categoryId)) + "&limit=10",
            { headers: { "Api-Key": env.EASYORDERS_API_KEY, "Accept": "application/json" } }
          );
          const body = await response.json();
          const list = unwrapList(body, ["products"]);
          filteredTests.push({
            categoryName: category.name || category.title || "",
            categoryId: String(categoryId),
            httpStatus: response.status,
            responseKeys: body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body) : [],
            filteredCount: list.length,
            products: list.slice(0, 8).map(p => ({
              id: p.id ?? null,
              name: p.name || "",
              category_id: p.category_id ?? null,
              categoryId: p.categoryId ?? null,
              category: p.category ?? null,
              categories: p.categories ?? null
            }))
          });
        }
        const sampleProducts = products.slice(0, 5).map(p => ({
          id: p.id ?? null,
          name: p.name || "",
          categoryKeys: Object.keys(p).filter(k => /categor|collection|group/i.test(k)),
          category_id: p.category_id ?? null,
          categoryId: p.categoryId ?? null,
          category: p.category ?? null,
          categories: p.categories ?? null
        }));
        const productCategoryStats = {
          productsWithCategoriesArray: products.filter(p => Array.isArray(p.categories)).length,
          productsWithCategoryObject: products.filter(p => p.category && typeof p.category === "object").length,
          productsWithCategoryId: products.filter(p => p.category_id != null || p.categoryId != null).length,
          productsWithAnyCategoryKey: products.filter(p => Object.keys(p).some(k => /categor/i.test(k))).length,
          categoryExamples: products.filter(p => Array.isArray(p.categories) && p.categories.length).slice(0, 8).map(p => ({
            id: p.id ?? null, name: p.name || "", categories: p.categories
          }))
        };
        const singleCategoryTests = [];
        for (const category of matches.slice(0, 5)) {
          const categoryId = category.id ?? category._id ?? category.category_id;
          if (categoryId == null) continue;
          const response = await fetch(API_BASE + "/categories/" + encodeURIComponent(String(categoryId)), {
            headers: { "Api-Key": env.EASYORDERS_API_KEY, "Accept": "application/json" }
          });
          const body = await response.json();
          const item = body && (body.data || body.category || body);
          singleCategoryTests.push({
            httpStatus: response.status,
            topLevelKeys: body && typeof body === "object" ? Object.keys(body) : [],
            categoryKeys: item && typeof item === "object" ? Object.keys(item) : [],
            category: item && typeof item === "object" ? {
              id: item.id ?? null, name: item.name || "", products: item.products ?? null,
              children: item.children ?? null, parent_id: item.parent_id ?? null
            } : item
          });
        }
        return Response.json({
          diagnostic: "temporary-ramadan-check",
          categoriesCount: categories.length,
          productsCount: products.length,
          matchingCategories: matches.slice(0, 5).map(c => ({
            id: c.id ?? null,
            _id: c._id ?? null,
            category_id: c.category_id ?? null,
            name: c.name || c.title || c.category_name || "",
            keys: Object.keys(c),
            productsType: Array.isArray(c.products) ? "array" : typeof c.products,
            productsIsNull: c.products === null,
            productsKeys: c.products && typeof c.products === "object" && !Array.isArray(c.products) ? Object.keys(c.products) : [],
            productsCount: Array.isArray(c.products) ? c.products.length : null,
            productsSample: Array.isArray(c.products) ? c.products.slice(0, 12).map(p =>
              p && typeof p === "object"
                ? { id: p.id ?? null, _id: p._id ?? null, name: p.name || "", keys: Object.keys(p) }
                : p
            ) : null,
            childrenType: Array.isArray(c.children) ? "array" : typeof c.children,
            childrenIsNull: c.children === null,
            childrenKeys: c.children && typeof c.children === "object" && !Array.isArray(c.children) ? Object.keys(c.children) : [],
            childrenSample: Array.isArray(c.children) ? c.children.slice(0, 12).map(child =>
              child && typeof child === "object"
                ? { id: child.id ?? null, _id: child._id ?? null, name: child.name || child.title || "", keys: Object.keys(child) }
                : child
            ) : c.children && typeof c.children === "object" ? c.children : null
          })),
          sampleProducts,
          productCategoryStats,
          singleCategoryTests,
          filteredTests
        }, { headers: { ...headers, "Cache-Control": "no-store" } });
      } catch (error) {
        return Response.json({ error: "Diagnostic failed", detail: String(error).slice(0, 180) }, { status: 502, headers });
      }
    }

    let endpoint;
    if (url.pathname === "/api/products") endpoint = "/products";
    else if (url.pathname === "/api/categories") endpoint = "/categories/";
    else {
      return Response.json({ error: "Not found" }, { status: 404, headers });
    }

    if (url.pathname === "/api/products") {
      try {
        const products = await getProducts(env);
        return Response.json(products, {
          headers: { ...headers, "Cache-Control": "no-store" }
        });
      } catch {
        return Response.json(
          { error: "تعذر تحميل بيانات المنتجات من المتجر." },
          { status: 502, headers }
        );
      }
    }

    const upstream = await fetch(API_BASE + endpoint + url.search, {
      method: "GET",
      headers: {
        "Api-Key": env.EASYORDERS_API_KEY,
        "Accept": "application/json"
      }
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
