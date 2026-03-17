import { useState, useEffect } from 'react';
import { proxyFetch } from '@workspace/api-client-react';

export function useBrowser() {
  const [history, setHistory] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState('');

  const executeFetch = async (targetUrl: string) => {
    setIsLoading(true);
    setError(null);
    setCurrentUrl(targetUrl);
    
    try {
      const htmlContent = await proxyFetch({ url: targetUrl });
      const blob = new Blob([htmlContent], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      
      setBlobUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err: any) {
      setError(err.message || 'Failed to securely fetch this website.');
      setBlobUrl(null);
    } finally {
      setIsLoading(false);
    }
  };

  const parseAndNavigate = (input: string) => {
    if (!input.trim()) return;
    
    let targetUrl = input.trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/.*)?$/.test(targetUrl) && !targetUrl.includes(' ')) {
        targetUrl = `https://${targetUrl}`;
      } else {
        targetUrl = `https://www.google.com/search?q=${encodeURIComponent(targetUrl)}`;
      }
    }
    
    const newHistory = history.slice(0, currentIndex + 1);
    newHistory.push(targetUrl);
    setHistory(newHistory);
    setCurrentIndex(newHistory.length - 1);
    
    executeFetch(targetUrl);
  };

  const goBack = () => {
    if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
      executeFetch(history[currentIndex - 1]);
    }
  };

  const goForward = () => {
    if (currentIndex < history.length - 1) {
      setCurrentIndex(currentIndex + 1);
      executeFetch(history[currentIndex + 1]);
    }
  };

  const reload = () => {
    if (currentIndex >= 0 && currentIndex < history.length) {
      executeFetch(history[currentIndex]);
    }
  };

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
    goBack,
    goForward,
    reload
  };
}
