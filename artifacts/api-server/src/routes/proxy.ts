import { Router, type IRouter, type Request, type Response } from "express";
import https from "https";
import http from "http";
import { URL } from "url";
import zlib from "zlib";

const router: IRouter = Router();

const PROXY_PATH = "/api/proxy?url=";

// Injected into every proxied HTML page — runs BEFORE the site's own JS
// ORIGINAL_BASE is replaced server-side with the real page URL so relative
// paths in JS are resolved against the correct origin.
function buildInjectedScript(originalBase: string): string {
  return `<script>
(function() {
  var PP = '/api/proxy?url=';
  var OB = ${JSON.stringify(originalBase)};

  function px(url) {
    if (!url) return url;
    var s = String(url);
    // Already proxied or non-proxiable scheme
    if (s.includes('/api/proxy?url=')) return s;
    if (/^(blob:|data:|javascript:|mailto:|tel:|#)/.test(s)) return s;
    try {
      // Resolve relative URLs against the ORIGINAL site base, not our proxy URL
      var abs = new URL(s, OB).toString();
      return PP + encodeURIComponent(abs);
    } catch(e) { return s; }
  }

  // Override fetch
  var _fetch = window.fetch;
  window.fetch = function(input, init) {
    try {
      if (typeof input === 'string') return _fetch.call(this, px(input), init);
      if (input instanceof Request) {
        var r = new Request(px(input.url), input);
        return _fetch.call(this, r, init);
      }
    } catch(e) {}
    return _fetch.apply(this, arguments);
  };

  // Override XHR
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function() {
    var args = Array.prototype.slice.call(arguments);
    if (args[1]) args[1] = px(String(args[1]));
    return _open.apply(this, args);
  };

  // Override window.open
  var _wopen = window.open;
  window.open = function(url, target, features) {
    return _wopen.call(this, url ? px(url) : url, target, features);
  };

  // Override history navigation
  var _push = history.pushState.bind(history);
  var _rep  = history.replaceState.bind(history);
  history.pushState = function(state, title, url) {
    return _push(state, title, url ? px(String(url)) : url);
  };
  history.replaceState = function(state, title, url) {
    return _rep(state, title, url ? px(String(url)) : url);
  };

  // Override location.href setter so direct assignments (location.href = '/path')
  // get proxied instead of navigating to our server's routes
  try {
    var _hrefDesc = Object.getOwnPropertyDescriptor(Location.prototype, 'href');
    if (_hrefDesc && _hrefDesc.set) {
      var _setHref = _hrefDesc.set;
      Object.defineProperty(Location.prototype, 'href', {
        get: _hrefDesc.get,
        set: function(url) { return _setHref.call(this, px(String(url))); },
        configurable: true
      });
    }
  } catch(e) {}

  // Override location.assign and location.replace
  try {
    var _locAssign = Location.prototype.assign;
    Location.prototype.assign = function(url) { return _locAssign.call(this, px(String(url))); };
    var _locReplace = Location.prototype.replace;
    Location.prototype.replace = function(url) { return _locReplace.call(this, px(String(url))); };
  } catch(e) {}

  // Intercept all anchor clicks so dynamically-added links are also proxied
  document.addEventListener('click', function(e) {
    var el = e.target;
    while (el && el.tagName !== 'A') el = el.parentElement;
    if (!el || !el.href) return;
    var href = el.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    if (el.href.includes('/api/proxy?url=')) return;
    e.preventDefault();
    window.location.href = px(el.href);
  }, true);
})();
</script>`;
}

function resolveUrl(relative: string, base: string): string | null {
  try {
    const abs = new URL(relative, base).toString();
    if (/^(data:|blob:|javascript:|mailto:|tel:)/i.test(abs)) return null;
    return abs;
  } catch {
    return null;
  }
}

function proxyify(url: string, base: string): string {
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("#")) return url;
  const abs = resolveUrl(trimmed, base);
  if (!abs) return url;
  return PROXY_PATH + encodeURIComponent(abs);
}

function rewriteAttr(html: string, base: string, attrs: string[]): string {
  for (const attr of attrs) {
    // Double-quoted
    html = html.replace(
      new RegExp(`(\\s${attr}=")([^"]+)"`, "gi"),
      (_: string, pre: string, url: string) => {
        if (url.startsWith("#") || url.startsWith("javascript:") || url.startsWith("data:")) return _ ;
        return `${pre}${proxyify(url, base)}"`;
      }
    );
    // Single-quoted
    html = html.replace(
      new RegExp(`(\\s${attr}=')([^']+)'`, "gi"),
      (_: string, pre: string, url: string) => {
        if (url.startsWith("#") || url.startsWith("javascript:") || url.startsWith("data:")) return _;
        return `${pre}${proxyify(url, base)}'`;
      }
    );
  }
  return html;
}

function rewriteSrcset(html: string, base: string): string {
  return html.replace(/(\ssrcset=")([^"]+)"/gi, (_: string, pre: string, srcset: string) => {
    const rewritten = srcset.replace(/(^|,\s*)(\S+)(\s+[^,]*)?/g, (m: string, sep: string, url: string, desc: string) => {
      return sep + proxyify(url.trim(), base) + (desc || "");
    });
    return `${pre}${rewritten}"`;
  });
}

function rewriteCssUrls(css: string, base: string): string {
  return css
    .replace(/url\((['"]?)([^'")\s]+)\1\)/gi, (_: string, q: string, url: string) => {
      if (/^(data:|#)/.test(url)) return _;
      return `url(${q}${proxyify(url, base)}${q})`;
    })
    .replace(/@import\s+['"]([^'"]+)['"]/gi, (_: string, url: string) => {
      return `@import '${proxyify(url, base)}'`;
    });
}

function rewriteHtml(html: string, finalUrl: string): string {
  let result = html;

  // Strip security headers that prevent embedding
  result = result.replace(/<meta[^>]+http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, "");
  result = result.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "");
  result = result.replace(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*>/gi, "");

  // Remove all existing <base> tags, then inject ours pointing to the ORIGINAL url
  // so document.baseURI is correct for the injected script and the browser
  result = result.replace(/<base[^>]*>/gi, "");

  // Rewrite standard HTML URL attributes
  result = rewriteAttr(result, finalUrl, [
    "href", "src", "action", "data-src", "data-href", "data-url", "poster", "formaction",
  ]);
  result = rewriteSrcset(result, finalUrl);

  // Rewrite inline styles
  result = result.replace(/(style=")([^"]*url\([^)]+\)[^"]*?)"/gi, (_: string, pre: string, style: string) => {
    return `${pre}${rewriteCssUrls(style, finalUrl)}"`;
  });

  // Rewrite <style> blocks
  result = result.replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/gi, (_: string, open: string, css: string, close: string) => {
    return open + rewriteCssUrls(css, finalUrl) + close;
  });

  // Inject ONLY the interceptor script — NO <base> tag.
  // A <base href="original-url"> would cause the browser to resolve our
  // rewritten /api/proxy?url=... paths against the original domain, breaking them.
  // JS relative-URL resolution is handled by the OB variable inside the script.
  const injected = buildInjectedScript(finalUrl);
  const headMatch = /<head([^>]*)>/i.exec(result);
  if (headMatch) {
    const insertAt = headMatch.index + headMatch[0].length;
    result = result.slice(0, insertAt) + injected + result.slice(insertAt);
  } else {
    result = `<head>${injected}</head>` + result;
  }

  return result;
}

function fetchUrl(
  targetUrl: string,
  maxRedirects = 8
): Promise<{ statusCode: number; contentType: string; body: Buffer; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    if (maxRedirects < 0) { reject(new Error("Too many redirects")); return; }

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
        "Accept-Encoding": "gzip, deflate, br",
        "Connection": "close",
      },
    };

    const req = lib.request(options, (res) => {
      const status = res.statusCode || 200;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume();
        const next = new URL(res.headers.location, targetUrl).toString();
        fetchUrl(next, maxRedirects - 1).then(resolve).catch(reject);
        return;
      }

      const enc = (res.headers["content-encoding"] || "").toLowerCase();
      const contentType = res.headers["content-type"] || "application/octet-stream";
      const chunks: Buffer[] = [];

      let stream: NodeJS.ReadableStream = res;
      if (enc === "gzip") stream = res.pipe(zlib.createGunzip());
      else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
      else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());

      stream.on("data", (c: Buffer) => chunks.push(c));
      stream.on("end", () => resolve({ statusCode: status, contentType, body: Buffer.concat(chunks), finalUrl: targetUrl }));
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

    res.setHeader("X-Final-Url", result.finalUrl);
    res.removeHeader("X-Frame-Options");
    res.removeHeader("Content-Security-Policy");
    res.setHeader("Access-Control-Allow-Origin", "*");

    if (ct.includes("text/html")) {
      const html = result.body.toString("utf-8");
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.send(rewriteHtml(html, result.finalUrl));
    } else if (ct.includes("text/css")) {
      const css = result.body.toString("utf-8");
      res.setHeader("Content-Type", "text/css; charset=utf-8");
      res.send(rewriteCssUrls(css, result.finalUrl));
    } else {
      res.setHeader("Content-Type", result.contentType);
      res.send(result.body);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Proxy error: ${msg}` });
  }
});

export default router;
