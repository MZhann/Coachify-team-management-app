"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Search, User, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface SearchResults {
  teams: { _id: string; name: string; sport: string }[];
  players: {
    _id: string;
    name: string;
    position: string;
    jerseyNumber?: number;
    team: { _id: string; name: string };
  }[];
}

export function GlobalSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setResults(null);
    setError(false);
    setActive(0);
    const q = query.trim();
    if (!q) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("Search failed");
        setResults(await res.json());
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  const items = [
    ...(results?.teams ?? []).map((t) => ({
      key: `team-${t._id}`,
      href: `/dashboard/teams/${t._id}`,
      title: t.name,
      subtitle: "Team",
      Icon: Users,
    })),
    ...(results?.players ?? []).map((p) => ({
      key: `player-${p._id}`,
      href: `/dashboard/teams/${p.team._id}/players/${p._id}`,
      title: p.jerseyNumber != null ? `${p.name} #${p.jerseyNumber}` : p.name,
      subtitle: `${p.position} · ${p.team.name}`,
      Icon: User,
    })),
  ];

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") setOpen(false);
    if (items.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active].href);
    }
  }

  return (
    <div ref={rootRef} className="relative w-full max-w-md">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <Input
        type="search"
        placeholder="Search players or teams..."
        aria-label="Search players or teams"
        className="pl-9 bg-gray-100 border-0"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
      />
      {open && query.trim() && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-96 overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {error ? (
            <p className="px-4 py-3 text-sm text-red-600">
              Search failed. Please try again.
            </p>
          ) : !results ? (
            <div className="flex justify-center py-3">
              <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
            </div>
          ) : items.length === 0 ? (
            <p className="px-4 py-3 text-sm text-gray-500">Nothing found</p>
          ) : (
            items.map(({ key, href, title, subtitle, Icon }, i) => (
              <button
                key={key}
                type="button"
                onClick={() => go(href)}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-2 text-left",
                  i === active && "bg-blue-50"
                )}
              >
                <Icon className="h-4 w-4 shrink-0 text-gray-400" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-gray-900">
                    {title}
                  </span>
                  <span className="block truncate text-xs text-gray-500">
                    {subtitle}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
