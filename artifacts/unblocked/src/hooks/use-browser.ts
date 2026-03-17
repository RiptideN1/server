import { useState, useCallback, useRef } from 'react';

const PROXY_BASE = '/api/proxy?url=';

function toProxyUrl(input: string): string {
  let target = input.trim();
  if (!target) return '';
  if (!/^https?:\/\//i.test(target)) {
    if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/.*)?$/.test(target) && !target.includes(' ')) {
      target = `https://${target}`;
    } else {
      target = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
    }
  }
  return PROXY_BASE + encodeURIComponent(target);
}

function extractUrlFromProxy(proxyHref: string): string {
  try {
    const u = new URL(proxyHref, window.location.origin);
    const rawUrl = u.searchParams.get('url');
    return rawUrl || proxyHref;
  } catch {
    return proxyHref;
  }
}

export function useBrowser() {
  const [history, setHistory] = useState<string[]>([]);   // stores actual target URLs
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [iframeSrc, setIframeSrc] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState('');
  const historyRef = useRef<string[]>([]);
  const indexRef = useRef(-1);

  const pushAndLoad = useCallback((targetUrl: string) => {
    const newHistory = historyRef.current.slice(0, indexRef.current + 1);
    newHistory.push(targetUrl);
    historyRef.current = newHistory;
    indexRef.current = newHistory.length - 1;
    setHistory([...newHistory]);
    setCurrentIndex(newHistory.length - 1);
    setError(null);
    setIsLoading(true);
    setCurrentUrl(targetUrl);
    setIframeSrc(PROXY_BASE + encodeURIComponent(targetUrl));
  }, []);

  const parseAndNavigate = useCallback((input: string) => {
    let target = input.trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) {
      if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/.*)?$/.test(target) && !target.includes(' ')) {
        target = `https://${target}`;
      } else {
        target = `https://www.google.com/search?q=${encodeURIComponent(target)}`;
      }
    }
    pushAndLoad(target);
  }, [pushAndLoad]);

  const navigateDirect = useCallback((url: string) => {
    pushAndLoad(url);
  }, [pushAndLoad]);

  const goBack = useCallback(() => {
    if (indexRef.current > 0) {
      const newIndex = indexRef.current - 1;
      indexRef.current = newIndex;
      setCurrentIndex(newIndex);
      const url = historyRef.current[newIndex];
      setCurrentUrl(url);
      setError(null);
      setIsLoading(true);
      setIframeSrc(PROXY_BASE + encodeURIComponent(url));
    }
  }, []);

  const goForward = useCallback(() => {
    if (indexRef.current < historyRef.current.length - 1) {
      const newIndex = indexRef.current + 1;
      indexRef.current = newIndex;
      setCurrentIndex(newIndex);
      const url = historyRef.current[newIndex];
      setCurrentUrl(url);
      setError(null);
      setIsLoading(true);
      setIframeSrc(PROXY_BASE + encodeURIComponent(url));
    }
  }, []);

  const reload = useCallback(() => {
    if (indexRef.current >= 0) {
      const url = historyRef.current[indexRef.current];
      setError(null);
      setIsLoading(true);
      // Force reload by appending a cache buster then removing it
      setIframeSrc('');
      setTimeout(() => setIframeSrc(PROXY_BASE + encodeURIComponent(url)), 10);
    }
  }, []);

  const onIframeLoad = useCallback((iframeEl: HTMLIFrameElement) => {
    setIsLoading(false);
    try {
      const href = iframeEl.contentWindow?.location.href || '';
      if (href && href !== 'about:blank') {
        const actual = extractUrlFromProxy(href);
        if (actual && actual !== currentUrl) {
          setCurrentUrl(actual);
          // Update history if navigated within the iframe
          if (!historyRef.current.includes(actual)) {
            const newHistory = historyRef.current.slice(0, indexRef.current + 1);
            newHistory.push(actual);
            historyRef.current = newHistory;
            indexRef.current = newHistory.length - 1;
            setHistory([...newHistory]);
            setCurrentIndex(newHistory.length - 1);
          }
        }
      }
    } catch {
      // cross-origin safety - ignore
    }
  }, [currentUrl]);

  const onIframeError = useCallback(() => {
    setIsLoading(false);
    setError('Failed to load the page. The site may be blocking proxy access.');
  }, []);

  return {
    iframeSrc,
    isLoading,
    error,
    currentUrl,
    canGoBack: currentIndex > 0,
    canGoForward: currentIndex < history.length - 1,
    parseAndNavigate,
    navigateDirect,
    goBack,
    goForward,
    reload,
    onIframeLoad,
    onIframeError,
  };
}
