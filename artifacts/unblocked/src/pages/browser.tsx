import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { 
  ArrowLeft, 
  ArrowRight, 
  RotateCw, 
  Home, 
  ShieldAlert, 
  Lock,
  Loader2
} from "lucide-react";
import { useBrowser } from "@/hooks/use-browser";
import { Button } from "@/components/ui/button";

export default function Browser() {
  const [, setLocation] = useLocation();
  const [inputValue, setInputValue] = useState("");
  const initRef = useRef(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const {
    iframeSrc,
    isLoading,
    error,
    currentUrl,
    canGoBack,
    canGoForward,
    parseAndNavigate,
    navigateDirect,
    goBack,
    goForward,
    reload,
    onIframeLoad,
    onIframeError,
  } = useBrowser();

  // Initialize from URL search param
  useEffect(() => {
    if (!initRef.current) {
      const searchParams = new URLSearchParams(window.location.search);
      const q = searchParams.get('q');
      if (q) {
        setInputValue(q);
        parseAndNavigate(q);
      }
      initRef.current = true;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Update address bar when internal navigation happens
  useEffect(() => {
    if (currentUrl) {
      setInputValue(currentUrl);
    }
  }, [currentUrl]);

  // Listen for navigation postMessages from the proxied iframe (JS-driven nav)
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type === 'PROXY_NAVIGATE' && event.data.url) {
        const url = event.data.url as string;
        setInputValue(url);
        navigateDirect(url);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [navigateDirect]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputValue.trim()) {
      parseAndNavigate(inputValue);
    }
  };

  const handleIframeLoad = () => {
    if (iframeRef.current) {
      onIframeLoad(iframeRef.current);
    }
  };

  return (
    <div className="flex flex-col h-screen w-full bg-background overflow-hidden">
      {/* Browser Chrome (Top Bar) */}
      <header className="flex-none h-14 glass-panel border-b border-white/5 flex items-center px-3 gap-2 z-20 sticky top-0">
        <div className="flex items-center gap-1">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={goBack} 
            disabled={!canGoBack}
            className="text-muted-foreground hover:text-white rounded-full w-8 h-8"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={goForward} 
            disabled={!canGoForward}
            className="text-muted-foreground hover:text-white rounded-full w-8 h-8"
          >
            <ArrowRight className="w-4 h-4" />
          </Button>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={reload}
            className="text-muted-foreground hover:text-white rounded-full w-8 h-8"
          >
            <RotateCw className={`w-4 h-4 ${isLoading ? 'animate-spin opacity-50' : ''}`} />
          </Button>
        </div>

        <form 
          onSubmit={handleSearchSubmit} 
          className="flex-1 max-w-4xl mx-auto"
        >
          <div className="relative flex items-center">
            <Lock className="absolute left-3 w-3.5 h-3.5 text-emerald-400" />
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-full h-9 bg-black/40 border border-white/10 rounded-full pl-9 pr-4 text-sm text-white focus:outline-none focus:border-primary/50 focus:bg-black/60 transition-all placeholder:text-white/30"
              placeholder="Search or enter URL..."
            />
          </div>
        </form>

        <Button 
          variant="ghost" 
          size="icon" 
          onClick={() => setLocation("/")}
          className="text-muted-foreground hover:text-white rounded-full w-8 h-8"
        >
          <Home className="w-4 h-4" />
        </Button>
      </header>

      {/* Progress bar */}
      {isLoading && (
        <div className="h-0.5 bg-transparent relative overflow-hidden">
          <motion.div
            className="absolute inset-y-0 left-0 bg-primary"
            initial={{ width: "0%" }}
            animate={{ width: "90%" }}
            transition={{ duration: 8, ease: "easeOut" }}
          />
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 relative flex flex-col overflow-hidden">

        {/* Error Overlay */}
        <AnimatePresence>
          {error && !isLoading && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="absolute inset-0 z-10 bg-background flex items-center justify-center p-6"
            >
              <div className="max-w-md w-full bg-destructive/10 border border-destructive/20 p-8 rounded-3xl text-center">
                <div className="w-16 h-16 bg-destructive/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
                  <ShieldAlert className="w-8 h-8 text-destructive" />
                </div>
                <h2 className="text-2xl font-bold text-white mb-2">Could Not Load Page</h2>
                <p className="text-white/70 mb-8">{error}</p>
                <div className="flex justify-center gap-4">
                  <Button variant="outline" onClick={() => setLocation("/")}>Return Home</Button>
                  <Button onClick={reload}>Try Again</Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Loading state when no src yet */}
        {!iframeSrc && !error && (
          <div className="absolute inset-0 bg-background flex flex-col items-center justify-center text-muted-foreground">
            <Lock className="w-12 h-12 mb-4 opacity-20" />
            <p>Enter a URL to begin browsing.</p>
          </div>
        )}

        {/* Iframe — loads proxy URL directly */}
        {iframeSrc && (
          <>
            {isLoading && (
              <div className="absolute inset-0 z-10 pointer-events-none flex items-start justify-center pt-16">
                <div className="flex items-center gap-2 bg-card/90 backdrop-blur px-4 py-2 rounded-full border border-white/10 shadow-xl">
                  <Loader2 className="w-4 h-4 text-primary animate-spin" />
                  <span className="text-white text-sm">Loading...</span>
                </div>
              </div>
            )}
            <iframe
              ref={iframeRef}
              key={iframeSrc}
              src={iframeSrc}
              className="w-full flex-1 border-none bg-white"
              title="Proxied Content"
              onLoad={handleIframeLoad}
              onError={onIframeError}
              sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
            />
          </>
        )}
      </main>
    </div>
  );
}
