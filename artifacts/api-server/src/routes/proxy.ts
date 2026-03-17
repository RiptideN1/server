import { Router, type IRouter, type Request, type Response } from "express";
import https from "https";
import http from "http";
import { URL } from "url";

const router: IRouter = Router();

const INJECTED_SCRIPT = `
<script>
(function() {
  document.addEventListener('click', function(e) {
    var el = e.target;
    while (el && el.tagName !== 'A') el = el.parentElement;
    if (!el) return;
    var href = el.getAttribute('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      var abs = new URL(href, document.baseURI).toString();
      window.top.postMessage({ type: 'PROXY_NAVIGATE', url: abs }, '*');
    } catch(err) {}
  }, true);

  document.addEventListener('submit', function(e) {
    e.preventDefault();
    var form = e.target;
    var action = form.action || document.baseURI;
    var method = (form.method || 'get').toLowerCase();
    var params = new URLSearchParams(new FormData(form)).toString();
    var url = method === 'get'
      ? action.split('?')[0] + (params ? '?' + params : '')
      : action;
    window.top.postMessage({ type: 'PROXY_NAVIGATE', url: url }, '*');
  }, true);
})();
</script>
`;

function fetchUrl(targetUrl: string): Promise<{ statusCode: number; headers: Record<string, string>; body: Buffer; finalUrl: string }> {
  return new Promise((resolve, reject) => {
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
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        Connection: "close",
      },
    };

    const req = lib.request(options, (res) => {
      // Handle redirects
      if ((res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307 || res.statusCode === 308) && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, targetUrl).toString();
        res.resume();
        fetchUrl(redirectUrl).then(resolve).catch(reject);
        return;
      }

      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        resolve({
          statusCode: res.statusCode || 200,
          headers: res.headers as Record<string, string>,
          body: Buffer.concat(chunks),
          finalUrl: targetUrl,
        });
      });
      res.on("error", reject);
    });

    req.setTimeout(15000, () => {
      req.destroy(new Error("Request timed out"));
    });
    req.on("error", reject);
    req.end();
  });
}

router.get("/proxy", async (req: Request, res: Response) => {
  const { url } = req.query;

  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "Missing or invalid 'url' query parameter" });
    return;
  }

  let targetUrl: string;
  try {
    const parsed = new URL(url);
    targetUrl = parsed.toString();
  } catch {
    res.status(400).json({ error: "Invalid URL" });
    return;
  }

  try {
    const result = await fetchUrl(targetUrl);
    const bodyText = result.body.toString("utf-8");
    const rewrittenBody = rewriteHtml(bodyText, result.finalUrl);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Final-Url", result.finalUrl);
    res.send(rewrittenBody);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: `Proxy fetch failed: ${message}` });
  }
});

function rewriteHtml(html: string, baseUrl: string): string {
  let result = html;

  // Remove existing X-Frame-Options and CSP meta tags so the content loads in our iframe
  result = result.replace(/<meta[^>]+http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, "");
  result = result.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "");

  // Inject base tag + interceptor script right after <head>
  if (/<head[^>]*>/i.test(result)) {
    result = result.replace(/<head([^>]*)>/i, `<head$1><base href="${baseUrl}">${INJECTED_SCRIPT}`);
  } else {
    result = `<head><base href="${baseUrl}">${INJECTED_SCRIPT}</head>` + result;
  }

  return result;
}

export default router;
