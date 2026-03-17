import { Router, type IRouter, type Request, type Response } from "express";
import https from "https";
import http from "http";
import { URL } from "url";
import zlib from "zlib";

const router: IRouter = Router();

const PROXY_PATH = "/api/proxy?url=";

// Script injected into every proxied HTML page to intercept JS-driven navigation
const INJECTED_SCRIPT = `<script>
(function() {
  var PP = '/api/proxy?url=';
  function px(url) {
    if (!url) return url;
    var s = String(url);
    if (s.startsWith('blob:') || s.startsWith('data:') || s.startsWith('javascript:') || s.startsWith('mailto:') || s.startsWith('tel:') || s.startsWith('#')) return s;
    if (s.startsWith('/api/proxy')) return s;
    try { return PP + encodeURIComponent(new URL(s, location.href).toString()); } catch(e) { return s; }
  }

  // Intercept fetch
  var _fetch = window.fetch;
  window.fetch = function(input, init) {
    try {
      var url = (typeof input === 'string') ? input : (input && input.url ? input.url : input);
      var purl = px(url);
      if (typeof input === 'string') return _fetch.call(this, purl, init);
      if (input && typeof input.url === 'string') {
        var req = new Request(purl, input);
        return _fetch.call(this, req, init);
      }
    } catch(e) {}
    return _fetch.apply(this, arguments);
  };

  // Intercept XHR
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url) {
    var args = Array.from(arguments);
    args[1] = px(url);
    return _open.apply(this, args);
  };

  // Intercept location.href set / location.assign / location.replace
  var _assign = location.assign.bind(location);
  var _replace = location.replace.bind(location);
  try {
    location.assign = function(u) { _assign(px(u)); };
    location.replace = function(u) { _replace(px(u)); };
  } catch(e) {}

  // Intercept history.pushState / replaceState
  var _push = history.pushState.bind(history);
  var _rep  = history.replaceState.bind(history);
  history.pushState = function(state, title, url) { return _push(state, title, url ? px(url) : url); };
  history.replaceState = function(state, title, url) { return _rep(state, title, url ? px(url) : url); };

  // Intercept window.open
  var _wopen = window.open;
  window.open = function(url, target, features) { return _wopen(px(url), target, features); };
})();
</script>`;

function resolveUrl(relative: string, base: string): string | null {
  try {
    const abs = new URL(relative, base).toString();
    // skip data/blob/js URIs
    if (/^(data|blob|javascript|mailto|tel):/i.test(abs)) return null;
    return abs;
  } catch {
    return null;
  }
}

function proxyify(url: string, base: string): string {
  const abs = resolveUrl(url, base);
  if (!abs) return url;
  return PROXY_PATH + encodeURIComponent(abs);
}

function rewriteAttr(html: string, base: string, attrs: string[]): string {
  for (const attr of attrs) {
    // Double-quoted
    html = html.replace(
      new RegExp(`(\\s${attr}=")([^"#][^"]*)"`, "gi"),
      (_: string, pre: string, url: string) => `${pre}${proxyify(url.trim(), base)}"`
    );
    // Single-quoted
    html = html.replace(
      new RegExp(`(\\s${attr}=')([^'#][^']*)'`, "gi"),
      (_: string, pre: string, url: string) => `${pre}${proxyify(url.trim(), base)}'`
    );
  }
  return html;
}

function rewriteSrcset(html: string, base: string): string {
  return html.replace(/(\ssrcset=")([^"]+)"/gi, (_: string, pre: string, srcset: string) => {
    const rewritten = srcset.replace(/([^\s,]+)(\s+\d+[wx])?/g, (m: string, url: string, desc: string) => {
      return proxyify(url.trim(), base) + (desc || "");
    });
    return `${pre}${rewritten}"`;
  });
}

function rewriteCssUrls(css: string, base: string): string {
  return css.replace(/url\((['"]?)([^'")\s]+)\1\)/gi, (_: string, q: string, url: string) => {
    if (/^(data|#)/.test(url)) return _;
    return `url(${q}${proxyify(url, base)}${q})`;
  }).replace(/@import\s+['"]([^'"]+)['"]/gi, (_: string, url: string) => {
    return `@import '${proxyify(url, base)}'`;
  });
}

function rewriteHtml(html: string, baseUrl: string): string {
  let result = html;

  // Remove X-Frame-Options and CSP meta tags
  result = result.replace(/<meta[^>]+http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, "");
  result = result.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "");
  // Remove meta refresh redirects
  result = result.replace(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*>/gi, "");

  // Remove existing <base> tags and add our own
  result = result.replace(/<base[^>]*>/gi, "");

  // Rewrite href, src, action, data-src etc.
  result = rewriteAttr(result, baseUrl, ["href", "src", "action", "data-src", "data-href", "data-url", "poster"]);
  result = rewriteSrcset(result, baseUrl);

  // Rewrite inline style url()
  result = result.replace(/(style=")([^"]*url\([^)]+\)[^"]*?)"/gi, (_: string, pre: string, style: string) => {
    return `${pre}${rewriteCssUrls(style, baseUrl)}"`;
  });

  // Rewrite <style> tag contents
  result = result.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_: string, open: string, css: string, close: string) => {
    return open + rewriteCssUrls(css, baseUrl) + close;
  });

  // Inject interceptor script + base tag at very start of <head>
  const headTag = /<head([^>]*)>/i.exec(result);
  if (headTag) {
    const insertAt = headTag.index + headTag[0].length;
    result = result.slice(0, insertAt) + INJECTED_SCRIPT + result.slice(insertAt);
  } else {
    result = INJECTED_SCRIPT + result;
  }

  return result;
}

function fetchUrl(targetUrl: string, maxRedirects = 8): Promise<{
  statusCode: number;
  contentType: string;
  body: Buffer;
  finalUrl: string;
}> {
  return new Promise((resolve, reject) => {
    if (maxRedirects < 0) {
      reject(new Error("Too many redirects"));
      return;
    }
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === "https:";
    const lib = isHttps ? https : http;
    const options = {
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: "GET",
      rejectUnauthorized: false,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "gzip, deflate",
        "Connection": "close",
      },
    };

    const req = lib.request(options, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
        res.resume();
        const redirectUrl = new URL(res.headers.location, targetUrl).toString();
        fetchUrl(redirectUrl, maxRedirects - 1).then(resolve).catch(reject);
        return;
      }

      const chunks: Buffer[] = [];
      const contentEncoding = res.headers["content-encoding"] || "";
      const contentType = res.headers["content-type"] || "application/octet-stream";

      let stream: NodeJS.ReadableStream = res;
      if (contentEncoding === "gzip") {
        stream = res.pipe(zlib.createGunzip());
      } else if (contentEncoding === "deflate") {
        stream = res.pipe(zlib.createInflate());
      } else if (contentEncoding === "br") {
        stream = res.pipe(zlib.createBrotliDecompress());
      }

      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("end", () => resolve({
        statusCode: res.statusCode || 200,
        contentType,
        body: Buffer.concat(chunks),
        finalUrl: targetUrl,
      }));
      stream.on("error", reject);
    });

    req.setTimeout(20000, () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}

router.get("/proxy", async (req: Request, res: Response) => {
  const { url } = req.query;
  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "Missing 'url' query parameter" });
    return;
  }

  let targetUrl: string;
  try {
    targetUrl = new URL(url).toString();
  } catch {
    res.status(400).json({ error: "Invalid URL" });
    return;
  }

  try {
    const result = await fetchUrl(targetUrl);
    const ct = result.contentType.toLowerCase();
    const isHtml = ct.includes("text/html");
    const isCss = ct.includes("text/css");

    // Set permissive headers
    res.setHeader("X-Final-Url", result.finalUrl);
    res.removeHeader("X-Frame-Options");
    res.removeHeader("Content-Security-Policy");
    res.setHeader("Access-Control-Allow-Origin", "*");

    if (isHtml) {
      const html = result.body.toString("utf-8");
      const rewritten = rewriteHtml(html, result.finalUrl);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(rewritten);
    } else if (isCss) {
      const css = result.body.toString("utf-8");
      const rewritten = rewriteCssUrls(css, result.finalUrl);
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.send(rewritten);
    } else {
      res.setHeader("Content-Type", result.contentType);
      res.send(result.body);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Proxy error: ${message}` });
  }
});

export default router;
