const ALLOWED_ORIGINS = [
  "https://axmiao.github.io",   // 替换为你的 GitHub Pages 域名
  "http://localhost:5173",       // 本地 Vite 开发
];

const ALLOWED_TARGETS = [
  "query1.finance.yahoo.com",
  "query2.finance.yahoo.com",
];

function originAllowed(origin) {
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(origin);
}

function targetAllowed(targetUrl) {
  try {
    const target = new URL(targetUrl);
    return target.protocol === "https:" &&
      !target.username && !target.password && !target.port &&
      ALLOWED_TARGETS.includes(target.hostname) &&
      /^\/v8\/finance\/chart\/[^/]+$/.test(target.pathname);
  } catch {
    return false;
  }
}

const LIST = {
  indices: [
    { symbol: "^NDX", name: "纳斯达克100" },
    { symbol: "^GSPC", name: "标普500" }
  ],
  stocks: [
    { symbol: "AAPL", name: "苹果" },
    { symbol: "MSFT", name: "微软" },
    { symbol: "NVDA", name: "英伟达" },
    { symbol: "AMZN", name: "亚马逊" },
    { symbol: "GOOGL", name: "谷歌A" },
    { symbol: "META", name: "Meta" },
    { symbol: "TSLA", name: "特斯拉" }
  ]
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    const corsHeaders = { "Vary": "Origin" };
    if (origin && originAllowed(origin)) {
      corsHeaders["Access-Control-Allow-Origin"] = origin;
    }
    const respond = (body, options = {}) => new Response(body, {
      ...options,
      headers: { ...corsHeaders, ...options.headers },
    });
    if (!originAllowed(origin)) {
      return respond("Origin not allowed", { status: 403 });
    }
    if (request.method !== "GET" && request.method !== "OPTIONS") {
      return respond("Method not allowed", { status: 405, headers: { "Allow": "GET, OPTIONS" } });
    }

    if (request.method === "OPTIONS") {
      return respond(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    if (url.pathname === "/list") {
      return respond(JSON.stringify(LIST), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
        },
      });
    }

    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) {
      return respond("Missing ?url= parameter", { status: 400 });
    }
    if (!targetAllowed(targetUrl)) {
      return respond("Target not allowed", { status: 403 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const upstream = await fetch(targetUrl, {
        signal: controller.signal,
        redirect: "error",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; IndexMonitor/1.0)",
          "Accept": "application/json",
        },
      });
      const body = await upstream.text();
      return respond(body, {
        status: upstream.status,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": upstream.ok ? "public, max-age=300" : "no-store",
          ...(upstream.headers.get("Retry-After")
            ? { "Retry-After": upstream.headers.get("Retry-After") }
            : {}),
        },
      });
    } catch (e) {
      return respond(JSON.stringify({ error: e.message }), {
        status: controller.signal.aborted ? 504 : 502,
        headers: {
          "Content-Type": "application/json",
        },
      });
    } finally {
      clearTimeout(timeout);
    }
  },
};