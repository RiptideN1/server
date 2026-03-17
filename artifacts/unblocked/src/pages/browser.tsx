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
  
  const {
    blobUrl,
    isLoading,
    error,
    currentUrl,
    canGoBack,
    canGoForward,
    parseAndNavigate,
    navigateDirect,
    goBack,
    goForward,
    reload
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

  // Listen for navigation messages from the proxied iframe
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data && event.data.type === 'PROXY_NAVIGATE' && event.data.url) {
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

  const handleHomeClick = () => {
    setLocation("/");
  };

  return (
    <div className="flex flex-col h-screen w-full bg-background overflow-hidden">
      {/* Browser Chrome (Top Bar) */}
      <header className="flex-none h-16 glass-panel border-b-0 flex items-center px-4 gap-3 z-20 sticky top-0">
        <div className="flex items-center gap-1.5 mr-2">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={goBack} 
            disabled={!canGoBack}
            className="text-muted-foreground hover:text-white rounded-full w-9 h-9"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={goForward} 
            disabled={!canGoForward}
            className="text-muted-foreground hover:text-white rounded-full w-9 h-9"
          >
            <ArrowRight className="w-4 h-4" />
          </Button>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={reload}
            disabled={isLoading && !error}
            className="text-muted-foreground hover:text-white rounded-full w-9 h-9"
          >
            <RotateCw className={`w-4 h-4 ${isLoading ? 'animate-spin opacity-50' : ''}`} />
          </Button>
        </div>

        <form 
          onSubmit={handleSearchSubmit} 
          className="flex-1 max-w-4xl mx-auto flex items-center"
        >
          <div className="relative w-full flex items-center">
            <div className="absolute left-3 text-muted-foreground">
              <Lock className="w-4 h-4 text-emerald-400" />
            </div>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              className="w-full h-10 bg-black/40 border border-white/10 rounded-full pl-10 pr-4 text-sm text-white focus:outline-none focus:border-primary/50 focus:bg-black/60 focus:ring-1 focus:ring-primary/50 transition-all placeholder:text-white/30"
              placeholder="Search or enter web address"
            />
          </div>
        </form>

        <div className="flex items-center ml-2">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={handleHomeClick}
            className="text-muted-foreground hover:text-white rounded-full w-9 h-9"
          >
            <Home className="w-4 h-4" />
          </Button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 relative bg-white flex flex-col">
        
        {/* Loading Overlay */}
        <AnimatePresence>
          {isLoading && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-10 bg-background/80 backdrop-blur-sm flex items-center justify-center"
            >
              <div className="flex flex-col items-center bg-card p-8 rounded-2xl border border-white/5 shadow-2xl">
                <Loader2 className="w-10 h-10 text-primary animate-spin mb-4" />
                <h3 className="text-white font-medium text-lg">Fetching Content</h3>
                <p className="text-muted-foreground text-sm mt-1">Bypassing restrictions...</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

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
                <h2 className="text-2xl font-bold text-white mb-2">Connection Failed</h2>
                <p className="text-white/70 mb-8">{error}</p>
                <div className="flex justify-center gap-4">
                  <Button variant="outline" onClick={handleHomeClick}>Return Home</Button>
                  <Button onClick={reload}>Try Again</Button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* The Iframe */}
        {!error && blobUrl && (
          <iframe 
            key={blobUrl}
            src={blobUrl} 
            className="w-full h-full border-none flex-1 bg-white" 
            title="Proxied Content"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
          />
        )}
        
        {/* Empty State / Initial */}
        {!isLoading && !error && !blobUrl && (
          <div className="absolute inset-0 bg-background flex flex-col items-center justify-center text-muted-foreground">
            <Lock className="w-12 h-12 mb-4 opacity-20" />
            <p>Enter a URL to begin browsing securely.</p>
          </div>
        )}
      </main>
    </div>
  );
}
