import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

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
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Accept-Encoding": "identity",
      },
      redirect: "follow",
    });

    clearTimeout(timeout);

    const contentType = response.headers.get("content-type") ?? "text/html";
    const bodyBuffer = await response.arrayBuffer();
    const bodyText = new TextDecoder("utf-8", { fatal: false }).decode(bodyBuffer);

    const finalUrl = response.url || targetUrl;

    const rewrittenBody = rewriteHtml(bodyText, finalUrl);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Final-Url", finalUrl);
    res.send(rewrittenBody);
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      res.status(504).json({ error: "Request timed out" });
    } else {
      const message = err instanceof Error ? err.message : "Unknown error";
      res.status(500).json({ error: `Proxy fetch failed: ${message}` });
    }
  }
});

function rewriteHtml(html: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  const origin = base.origin;

  return html
    .replace(/<head([^>]*)>/i, `<head$1><base href="${baseUrl}">`)
    .replace(/href="\/\//g, `href="https://`)
    .replace(/src="\/\//g, `src="https://`)
    .replace(/href="\//g, `href="${origin}/`)
    .replace(/src="\//g, `src="${origin}/`);
}

export default router;
