import { useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { Search, Globe, Play, BookOpen, MessageSquare, Trophy, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const SHORTCUTS = [
  { name: "Google", url: "https://google.com", icon: Globe, color: "text-blue-400" },
  { name: "YouTube", url: "https://youtube.com", icon: Play, color: "text-red-500" },
  { name: "Wikipedia", url: "https://wikipedia.org", icon: BookOpen, color: "text-zinc-300" },
  { name: "Reddit", url: "https://reddit.com", icon: MessageSquare, color: "text-orange-500" },
  { name: "ESPN", url: "https://espn.com", icon: Trophy, color: "text-red-600" },
];

export default function Home() {
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState("");

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setLocation(`/browse?q=${encodeURIComponent(query.trim())}`);
    }
  };

  const handleShortcut = (url: string) => {
    setLocation(`/browse?q=${encodeURIComponent(url)}`);
  };

  return (
    <div className="min-h-screen flex flex-col relative overflow-hidden bg-background">
      {/* Dynamic Background */}
      <div className="absolute inset-0 z-0">
        <img 
          src={`${import.meta.env.BASE_URL}images/dark-abstract-bg.png`}
          alt="Abstract background"
          className="w-full h-full object-cover opacity-30 mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
      </div>

      <main className="flex-1 flex flex-col items-center justify-center z-10 px-4 sm:px-6 lg:px-8 w-full max-w-5xl mx-auto -mt-16">
        
        {/* Logo and Hero */}
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="text-center mb-12 flex flex-col items-center"
        >
          <div className="inline-flex items-center justify-center p-4 rounded-2xl bg-white/5 border border-white/10 mb-6 shadow-[0_0_40px_rgba(59,130,246,0.15)]">
            <ShieldCheck className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-5xl md:text-7xl font-bold font-display tracking-tight text-white mb-4">
            Nexus <span className="text-gradient">Proxy</span>
          </h1>
          <p className="text-muted-foreground text-lg md:text-xl max-w-lg mx-auto">
            Browse the web freely. Bypass filters securely and instantly.
          </p>
        </motion.div>

        {/* Search Bar Container */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.2, ease: "easeOut" }}
          className="w-full max-w-2xl mb-16"
        >
          <form onSubmit={handleSearch} className="relative group">
            <div className="absolute -inset-1 bg-gradient-to-r from-primary to-accent rounded-2xl blur opacity-25 group-hover:opacity-40 transition duration-500"></div>
            <div className="relative flex items-center w-full h-16 bg-card/80 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden focus-within:border-primary/50 transition-colors">
              <div className="pl-6 text-muted-foreground">
                <Search className="w-5 h-5" />
              </div>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search the web or enter a URL..."
                className="flex-1 bg-transparent border-none text-white text-lg px-4 focus:outline-none focus:ring-0 placeholder:text-white/30"
                autoFocus
              />
              <Button type="submit" size="lg" className="mr-2 rounded-xl">
                Browse
              </Button>
            </div>
          </form>
        </motion.div>

        {/* Shortcuts */}
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.4 }}
          className="w-full max-w-3xl"
        >
          <div className="flex items-center justify-center gap-2 mb-6">
            <div className="h-px bg-white/10 flex-1 max-w-[100px]" />
            <span className="text-xs uppercase tracking-widest text-muted-foreground font-semibold">Quick Access</span>
            <div className="h-px bg-white/10 flex-1 max-w-[100px]" />
          </div>
          
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {SHORTCUTS.map((shortcut, i) => {
              const Icon = shortcut.icon;
              return (
                <motion.button
                  key={shortcut.name}
                  whileHover={{ y: -5, scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleShortcut(shortcut.url)}
                  className="flex flex-col items-center justify-center p-6 rounded-2xl glass-card group outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <div className={`p-3 rounded-xl bg-white/5 mb-3 group-hover:bg-white/10 transition-colors ${shortcut.color}`}>
                    <Icon className="w-6 h-6" />
                  </div>
                  <span className="text-sm font-medium text-white/80 group-hover:text-white transition-colors">
                    {shortcut.name}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </motion.div>
      </main>
    </div>
  );
}
