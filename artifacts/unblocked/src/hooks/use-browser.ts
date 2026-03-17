import { useState, useEffect, useCallback } from 'react';

export function useBrowser() {
  const [history, setHistory] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState('');

  const executeFetch = useCallback(async (targetUrl: string) => {
    setIsLoading(true);
    setError(null);
    setCurrentUrl(targetUrl);

    try {
      const response = await fetch(`/api/proxy?url=${encodeURIComponent(targetUrl)}`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({ error: 'Unknown error' }));
        throw new Error(data.error || `HTTP ${response.status}`);
      }
      const finalUrl = response.headers.get('X-Final-Url') || targetUrl;
      setCurrentUrl(finalUrl);
      const html = await response.text();
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);

      setBlobUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to fetch this website.';
      setError(message);
      setBlobUrl(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const parseAndNavigate = useCallback((input: string) => {
    if (!input.trim()) return;

    let targetUrl = input.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/.*)?$/.test(targetUrl) && !targetUrl.includes(' ')) {
        targetUrl = `https://${targetUrl}`;
      } else {
        targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
      }
    }

    setHistory(prev => {
      const newHistory = prev.slice(0, currentIndex + 1);
      newHistory.push(targetUrl);
      setCurrentIndex(newHistory.length - 1);
      return newHistory;
    });

    executeFetch(targetUrl);
  }, [currentIndex, executeFetch]);

  // Navigate directly to an absolute URL (used by postMessage from iframe)
  const navigateDirect = useCallback((url: string) => {
    setHistory(prev => {
      const newHistory = prev.slice(0, currentIndex + 1);
      newHistory.push(url);
      setCurrentIndex(newHistory.length - 1);
      return newHistory;
    });
    executeFetch(url);
  }, [currentIndex, executeFetch]);

  const goBack = useCallback(() => {
    if (currentIndex > 0) {
      const newIndex = currentIndex - 1;
      setCurrentIndex(newIndex);
      executeFetch(history[newIndex]);
    }
  }, [currentIndex, history, executeFetch]);

  const goForward = useCallback(() => {
    if (currentIndex < history.length - 1) {
      const newIndex = currentIndex + 1;
      setCurrentIndex(newIndex);
      executeFetch(history[newIndex]);
    }
  }, [currentIndex, history, executeFetch]);

  const reload = useCallback(() => {
    if (currentIndex >= 0 && currentIndex < history.length) {
      executeFetch(history[currentIndex]);
    }
  }, [currentIndex, history, executeFetch]);

  useEffect(() => {
    return () => {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [blobUrl]);

  return {
    blobUrl,
    isLoading,
    error,
    currentUrl,
    canGoBack: currentIndex > 0,
    canGoForward: currentIndex < history.length - 1,
    parseAndNavigate,
    navigateDirect,
    goBack,
    goForward,
    reload
  };
}
