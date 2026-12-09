"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { ToolRating } from "@/components/ToolReviews";
import { auth, db } from "@/lib/firebase";
import {
  Search,
  MapPin,
  ChevronDown,
  Wrench,
  Drill,
  CarFront,
  BatteryCharging,
  Gauge,
  ArrowRight,
  Package,
  Plus,
  CalendarDays,
  Loader2,
  Check,
  X,
  LocateFixed,
  Sparkles,
  AlertTriangle,
} from "lucide-react";

interface ToolItem {
  id?: string;
  item_name: string;
  category: string;
  price: number;
  distance: number | string;
  rating: number;
  reviews: number;
  seller_name: string;
  owner?: string;
  location?: string;
  zip_code?: string;
  description?: string;
  specifications?: string;
  photo_urls?: string[];
}

const CATEGORIES = [
  { name: "Hand Tools", icon: Wrench },
  { name: "Power Tools", icon: Drill },
  { name: "Lifting", icon: CarFront },
  { name: "Diagnostics", icon: Gauge },
  { name: "Electrical", icon: BatteryCharging },
];

const QUICK_SEARCH_TERMS = [
  "Impact Wrench",
  "Floor Jack",
  "OBD-II Scanner",
  "Brake Bleeder",
  "Torque Wrench",
];

const SORT_OPTIONS = [
  { id: "featured", label: "Featured", field: "featured", order: "desc" },
  { id: "dist_asc", label: "Distance: Nearest First", field: "distance", order: "asc" },
  { id: "dist_desc", label: "Distance: Furthest First", field: "distance", order: "desc" },
  { id: "price_asc", label: "Price: Low to High", field: "price", order: "asc" },
  { id: "price_desc", label: "Price: High to Low", field: "price", order: "desc" },
];

const DEFAULT_TOOLS: ToolItem[] = [
  {
    id: "1",
    item_name: "3-Ton Floor Jack",
    category: "Lifting",
    price: 18,
    distance: 1.2,
    location: "Farmingdale, NY",
    zip_code: "11735",
    rating: 0,
    reviews: 0,
    seller_name: "Mike R.",
    photo_urls: [
      "https://res.cloudinary.com/omki7dtk/image/upload/v1792680358/wzfgnjzcktsvhhj0x4xa.avif",
    ],
  },
  {
    id: "2",
    item_name: "Cordless Impact Wrench",
    category: "Power Tools",
    price: 14,
    distance: 2.4,
    location: "Farmingdale, NY",
    zip_code: "11735",
    rating: 0,
    reviews: 0,
    seller_name: "Alex T.",
    photo_urls: [
      "https://res.cloudinary.com/omki7dtk/image/upload/v1792680264/xv2b67cpdkdoppvvfzlu.jpg",
    ],
  },
  {
    id: "3",
    item_name: "OBD-II Diagnostic Scanner",
    category: "Diagnostics",
    price: 12,
    distance: 3.1,
    location: "Farmingdale, NY",
    zip_code: "11735",
    rating: 0,
    reviews: 0,
    seller_name: "Chris M.",
    photo_urls: [
      "https://res.cloudinary.com/omki7dtk/image/upload/v1792680100/j2edqyuaypssvgfjtmqe.jpg",
    ],
  },
  {
    id: "4",
    item_name: "Mechanic Tool Set",
    category: "Hand Tools",
    price: 16,
    distance: 3.8,
    location: "Farmingdale, NY",
    zip_code: "11735",
    rating: 0,
    reviews: 0,
    seller_name: "Daniel S.",
  },
];

export default function ToolDropPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

  const [tools, setTools] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [backendWarning, setBackendWarning] = useState("");

  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [authReady, setAuthReady] = useState(false);

  const [activeSortId, setActiveSortId] = useState("featured");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [locationInput, setLocationInput] = useState("");
  const [appliedLocation, setAppliedLocation] = useState("");
  const [savedUserLocation, setSavedUserLocation] = useState("Farmingdale, NY");

  const [searchFocused, setSearchFocused] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  const searchBoxRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentSort =
      SORT_OPTIONS.find((opt) => opt.id === activeSortId) || SORT_OPTIONS[0];

  // Track signed-in user UID and saved location once Firebase Auth initializes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUserId(user?.uid || "");
      setAuthReady(true);

      if (!user) return;
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (snap.exists()) {
          const data = snap.data();
          const city = String(data.city || "").trim();
          const state = String(data.state || "").trim().toUpperCase();
          const zip = String(data.zipCode || "").trim();
          if (city && state) {
            setSavedUserLocation(`${city}, ${state}`);
          } else if (zip) {
            setSavedUserLocation(zip);
          }
        }
      } catch {
        // Keep default fallback location
      }
    });
    return () => unsubscribe();
  }, []);

  // Debounce live search and location inputs so results update as the user types
  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedSearch(searchInput);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedLocation(locationInput);
    }, 300);
    return () => clearTimeout(timer);
  }, [locationInput]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
          searchBoxRef.current &&
          !searchBoxRef.current.contains(event.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filterLocally = useCallback(
      (source: ToolItem[]) => {
        let local = [...source];
        if (selectedCategory) {
          local = local.filter(
              (t) => t.category.toLowerCase() === selectedCategory.toLowerCase()
          );
        }
        if (appliedSearch.trim()) {
          const q = appliedSearch.trim().toLowerCase();
          local = local.filter(
              (t) =>
                  t.item_name.toLowerCase().includes(q) ||
                  t.category.toLowerCase().includes(q) ||
                  (t.description || "").toLowerCase().includes(q) ||
                  (t.specifications || "").toLowerCase().includes(q)
          );
        }
        if (appliedLocation.trim()) {
          const locTokens = appliedLocation
              .split(",")
              .map((p) => p.trim().toLowerCase())
              .filter(Boolean);
          local = local.filter((t) => {
            const haystack = `${t.location || ""} ${t.zip_code || ""}`.toLowerCase();
            return locTokens.some((tok) => haystack.includes(tok));
          });
        }
        if (currentSort.field !== "featured") {
          local.sort((a, b) => {
            const valA = Number(
                currentSort.field === "price" ? a.price : a.distance
            );
            const valB = Number(
                currentSort.field === "price" ? b.price : b.distance
            );
            return currentSort.order === "asc" ? valA - valB : valB - valA;
          });
        }
        return local;
      },
      [selectedCategory, appliedSearch, appliedLocation, currentSort]
  );

  const fetchTools = useCallback(async () => {
    if (!authReady) return;
    setLoading(true);
    setBackendWarning("");
    try {
      const params = new URLSearchParams({
        sort_by: currentSort.field,
        order: currentSort.order,
      });

      if (selectedCategory) {
        params.append("category", selectedCategory);
      }
      if (appliedSearch.trim()) {
        params.append("search", appliedSearch.trim());
      }
      if (appliedLocation.trim()) {
        params.append("location", appliedLocation.trim());
      }
      if (currentUserId) {
        params.append("exclude_owner_id", currentUserId);
      }

      const res = await fetch(`${apiUrl}/api/diy/listings?${params.toString()}`, {
        cache: "no-store",
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setBackendWarning(
            errData.detail ||
            `Backend returned status ${res.status}. Showing offline sample listings.`
        );
        setTools(filterLocally(DEFAULT_TOOLS));
        return;
      }

      const data = await res.json();
      if (Array.isArray(data.results)) {
        setTools(data.results);
      }
    } catch {
      setBackendWarning(
          "Could not reach the backend server. Showing offline sample listings."
      );
      setTools(filterLocally(DEFAULT_TOOLS));
    } finally {
      setLoading(false);
    }
  }, [
    authReady,
    apiUrl,
    currentSort,
    selectedCategory,
    appliedSearch,
    appliedLocation,
    currentUserId,
    filterLocally,
  ]);

  useEffect(() => {
    fetchTools();
  }, [fetchTools]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput);
    setAppliedLocation(locationInput);
    setSearchFocused(false);
  };

  const handleQuickTerm = (term: string) => {
    setSearchInput(term);
    setAppliedSearch(term);
    setSearchFocused(false);
  };

  const handleUseMyLocation = () => {
    setLocationInput(savedUserLocation);
    setAppliedLocation(savedUserLocation);
  };

  const clearAllFilters = () => {
    setSearchInput("");
    setAppliedSearch("");
    setLocationInput("");
    setAppliedLocation("");
    setSelectedCategory(null);
  };

  const toggleCategory = (catName: string) => {
    setSelectedCategory((prev) => (prev === catName ? null : catName));
  };

  const hasActiveFilters = Boolean(
      appliedSearch.trim() || appliedLocation.trim() || selectedCategory
  );

  const liveSuggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return tools.slice(0, 4);
    return tools
        .filter(
            (t) =>
                t.item_name.toLowerCase().includes(q) ||
                t.category.toLowerCase().includes(q)
        )
        .slice(0, 5);
  }, [tools, searchInput]);

  const getCategoryIcon = (category: string) => {
    switch (category?.toLowerCase()) {
      case "power tools":
        return Drill;
      case "lifting":
        return CarFront;
      case "diagnostics":
        return Gauge;
      case "electrical":
        return BatteryCharging;
      default:
        return Wrench;
    }
  };

  return (
      <div className="mx-auto max-w-7xl p-8">
        {/* HEADER */}
        <section className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="mb-1 text-sm font-semibold uppercase tracking-wider text-blue-600">
              MotorMate ToolDrop
            </p>

            <h1 className="text-3xl font-bold text-[#001F3F]">
              Rent the tools you need.
            </h1>

            <p className="mt-2 max-w-2xl text-gray-500">
              Find automotive tools available from people nearby without buying
              equipment you may only use once.
            </p>
          </div>

          <Link
              href="/toolListing"
              className="flex items-center justify-center gap-2 rounded-lg bg-[#001F3F] px-5 py-3 font-semibold text-white transition hover:bg-[#003366]"
          >
            <Plus size={18} />
            List Your Tool
          </Link>
        </section>

        {/* INTERACTIVE SEARCH AREA */}
        <section className="relative z-40 mt-8 rounded-2xl bg-[#001F3F] p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-white">
                What tool are you looking for?
              </h2>

              <p className="mt-1 text-sm text-blue-100">
                Search by tool name, spec, category, or neighborhood.
              </p>
            </div>

            {hasActiveFilters && (
                <button
                    type="button"
                    onClick={clearAllFilters}
                    className="text-xs font-semibold text-blue-200 underline-offset-4 hover:text-white hover:underline"
                >
                  Reset all filters
                </button>
            )}
          </div>

          <form
              onSubmit={handleSearchSubmit}
              className="grid gap-3 lg:grid-cols-[1fr_290px_auto]"
          >
            {/* KEYWORD INPUT + TYPEAHEAD DROPDOWN */}
            <div ref={searchBoxRef} className="relative">
              <div
                  className={`flex items-center rounded-xl bg-white px-4 transition ring-2 ${
                      searchFocused ? "ring-blue-400" : "ring-transparent"
                  }`}
              >
                <Search size={20} className="mr-3 shrink-0 text-gray-400" />
                <input
                    ref={searchInputRef}
                    type="text"
                    placeholder="Search jack, impact wrench, scanner..."
                    value={searchInput}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setSearchFocused(true);
                    }}
                    className="w-full bg-transparent py-4 text-sm text-gray-700 outline-none"
                />
                {searchInput && (
                    <button
                        type="button"
                        onClick={() => {
                          setSearchInput("");
                          setAppliedSearch("");
                          searchInputRef.current?.focus();
                        }}
                        aria-label="Clear tool search"
                        className="ml-2 rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                    >
                      <X size={16} />
                    </button>
                )}
              </div>

              {/* LIVE AUTOCOMPLETE POPOVER */}
              {searchFocused && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                    <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {searchInput.trim()
                            ? `Matching Tools (${liveSuggestions.length})`
                            : "Popular Equipment"}
                      </p>
                    </div>

                    {liveSuggestions.length > 0 ? (
                        <div className="divide-y divide-slate-100">
                          {liveSuggestions.map((item) => {
                            const SuggestionIcon = getCategoryIcon(item.category);
                            return (
                                <div
                                    key={item.id || item.item_name}
                                    className="flex items-center justify-between gap-3 px-4 py-2.5 transition hover:bg-blue-50/50"
                                >
                                  <button
                                      type="button"
                                      onClick={() => handleQuickTerm(item.item_name)}
                                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                                  >
                                    {item.photo_urls?.[0] ? (
                                        <img
                                            src={item.photo_urls[0]}
                                            alt={item.item_name}
                                            className="h-9 w-9 shrink-0 rounded-lg object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#001F3F]">
                                          <SuggestionIcon size={17} />
                                        </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="truncate text-sm font-semibold text-slate-900">
                                        {item.item_name}
                                      </p>
                                      <p className="truncate text-xs text-slate-500">
                                        {item.category}
                                        {item.location ? ` · ${item.location}` : ""}
                                      </p>
                                    </div>
                                  </button>

                                  <div className="flex shrink-0 items-center gap-3">
                            <span className="text-xs font-bold text-[#001F3F]">
                              ${item.price}/day
                            </span>
                                    {item.id && (
                                        <Link
                                            href={`/tooldrop/${item.id}`}
                                            onClick={() => setSearchFocused(false)}
                                            className="rounded-lg bg-[#001F3F] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#003366]"
                                        >
                                          View
                                        </Link>
                                    )}
                                  </div>
                                </div>
                            );
                          })}
                        </div>
                    ) : (
                        <p className="px-4 py-4 text-xs text-slate-500">
                          No instant matches for &ldquo;{searchInput}&rdquo;. Press
                          Enter to search all listings.
                        </p>
                    )}
                  </div>
              )}
            </div>

            {/* LOCATION INPUT + NEAR ME BUTTON */}
            <div className="flex items-center rounded-xl bg-white px-4">
              <MapPin size={19} className="mr-2.5 shrink-0 text-gray-400" />
              <input
                  type="text"
                  placeholder="City, State or ZIP..."
                  value={locationInput}
                  onChange={(e) => setLocationInput(e.target.value)}
                  className="w-full min-w-0 bg-transparent py-4 text-sm text-gray-700 outline-none"
              />
              {locationInput ? (
                  <button
                      type="button"
                      onClick={() => {
                        setLocationInput("");
                        setAppliedLocation("");
                      }}
                      aria-label="Clear location filter"
                      className="ml-1.5 rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
                  >
                    <X size={15} />
                  </button>
              ) : (
                  <button
                      type="button"
                      onClick={handleUseMyLocation}
                      title={`Filter by ${savedUserLocation}`}
                      className="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#001F3F] transition hover:bg-blue-100"
                  >
                    <LocateFixed size={13} />
                    Near Me
                  </button>
              )}
            </div>

            <button
                type="submit"
                className="flex items-center justify-center gap-2 rounded-xl bg-white px-6 py-4 font-semibold text-[#001F3F] transition hover:bg-gray-100"
            >
              Search
              <ArrowRight size={17} />
            </button>
          </form>

          {/* QUICK SEARCH CHIPS */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-200">
            <Sparkles size={13} /> Popular:
          </span>
            {QUICK_SEARCH_TERMS.map((term) => {
              const active =
                  appliedSearch.trim().toLowerCase() === term.toLowerCase();
              return (
                  <button
                      key={term}
                      type="button"
                      onClick={() =>
                          active ? handleQuickTerm("") : handleQuickTerm(term)
                      }
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                          active
                              ? "bg-white text-[#001F3F] shadow-xs"
                              : "bg-white/10 text-white hover:bg-white/20"
                      }`}
                  >
                    {term}
                  </button>
              );
            })}
          </div>
        </section>

        {backendWarning && (
            <div className="mt-6 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <AlertTriangle size={17} className="shrink-0" />
              <span>{backendWarning}</span>
            </div>
        )}

        {/* BROWSE CATEGORIES */}
        <section className="mt-10">
          <div className="mb-5 flex items-end justify-between">
            <div>
              <h2 className="text-xl font-bold text-[#001F3F]">
                Browse Categories
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Quickly find the type of equipment you need.
              </p>
            </div>

            <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className={`hidden items-center gap-2 text-sm font-semibold transition md:flex ${
                    selectedCategory === null
                        ? "cursor-default text-gray-400"
                        : "cursor-pointer text-[#001F3F] hover:underline"
                }`}
            >
              View All
              <ArrowRight size={15} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {CATEGORIES.map((category) => {
              const Icon = category.icon;
              const isSelected = selectedCategory === category.name;

              return (
                  <button
                      key={category.name}
                      type="button"
                      onClick={() => toggleCategory(category.name)}
                      className={`group rounded-xl border p-5 text-left transition hover:-translate-y-1 hover:shadow-md ${
                          isSelected
                              ? "border-[#001F3F] bg-blue-50/50 shadow-sm ring-1 ring-[#001F3F]"
                              : "border-gray-200 bg-white hover:border-blue-200"
                      }`}
                  >
                    <div
                        className={`flex h-11 w-11 items-center justify-center rounded-xl transition ${
                            isSelected
                                ? "bg-[#001F3F] text-white"
                                : "bg-blue-50 text-[#001F3F] group-hover:bg-[#001F3F] group-hover:text-white"
                        }`}
                    >
                      <Icon size={21} />
                    </div>

                    <p className="mt-4 font-semibold text-gray-900">
                      {category.name}
                    </p>

                    <p className="mt-1 text-xs text-blue-600">
                      {isSelected ? "" : ""}
                    </p>
                  </button>
              );
            })}
          </div>
        </section>

        {/* TOOLS DIRECTORY & SORT CONTROLS */}
        <section className="mt-10">
          <div className="relative z-30 mb-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-[#001F3F]">
                Tools Near You
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {loading
                    ? "Searching available tools..."
                    : `${tools.length} ${tools.length === 1 ? "tool" : "tools"} available`}
              </p>
            </div>

            {/* SORT BUTTON & POPOVER */}
            <div className="relative">
              <button
                  type="button"
                  onClick={() => setShowFilters((prev) => !prev)}
                  className="flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 focus:outline-none"
              >
              <span>
                Sort by:{" "}
                <span className="font-semibold text-gray-900">
                  {currentSort.label}
                </span>
              </span>
                <ChevronDown
                    size={14}
                    className={`text-gray-400 transition-transform duration-200 ${
                        showFilters ? "rotate-180" : ""
                    }`}
                />
              </button>

              {showFilters && (
                  <>
                    <div
                        className="fixed inset-0 z-40"
                        onClick={() => setShowFilters(false)}
                    />
                    <div className="absolute right-0 top-full z-50 mt-2 w-[min(270px,calc(100vw_-_3rem))] overflow-hidden rounded-xl border border-gray-200 bg-white py-1.5 shadow-2xl">
                      {SORT_OPTIONS.map((opt) => {
                        const isSelected = activeSortId === opt.id;
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setActiveSortId(opt.id);
                                  setShowFilters(false);
                                }}
                                className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition ${
                                    isSelected
                                        ? "border-l-4 border-[#001F3F] bg-blue-50/70 font-semibold text-[#001F3F]"
                                        : "border-l-4 border-transparent text-gray-700 hover:bg-gray-50"
                                }`}
                            >
                              <span className="whitespace-nowrap">{opt.label}</span>
                              {isSelected && (
                                  <Check
                                      size={16}
                                      className="ml-3 shrink-0 text-[#001F3F]"
                                  />
                              )}
                            </button>
                        );
                      })}

                      {hasActiveFilters && (
                          <div className="mt-2 border-t border-gray-100 p-2">
                            <button
                                type="button"
                                onClick={() => {
                                  clearAllFilters();
                                  setShowFilters(false);
                                }}
                                className="w-full rounded-md py-1 text-center text-xs font-semibold text-red-600 hover:bg-red-50"
                            >
                              Reset All Filters
                            </button>
                          </div>
                      )}
                    </div>
                  </>
              )}
            </div>
          </div>

          {/* ACTIVE FILTER PILLS */}
          {hasActiveFilters && (
              <div className="mb-5 flex flex-wrap items-center gap-2">
                {appliedSearch.trim() && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#001F3F]">
                Search: &ldquo;{appliedSearch.trim()}&rdquo;
                      <button
                          type="button"
                          onClick={() => {
                            setSearchInput("");
                            setAppliedSearch("");
                          }}
                          aria-label="Remove search filter"
                          className="rounded-full p-0.5 hover:bg-blue-100"
                      >
                  <X size={13} />
                </button>
              </span>
                )}

                {appliedLocation.trim() && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#001F3F]">
                Location: {appliedLocation.trim()}
                      <button
                          type="button"
                          onClick={() => {
                            setLocationInput("");
                            setAppliedLocation("");
                          }}
                          aria-label="Remove location filter"
                          className="rounded-full p-0.5 hover:bg-blue-100"
                      >
                  <X size={13} />
                </button>
              </span>
                )}

                {selectedCategory && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#001F3F]">
                Category: {selectedCategory}
                      <button
                          type="button"
                          onClick={() => setSelectedCategory(null)}
                          aria-label="Remove category filter"
                          className="rounded-full p-0.5 hover:bg-blue-100"
                      >
                  <X size={13} />
                </button>
              </span>
                )}

                <button
                    type="button"
                    onClick={clearAllFilters}
                    className="ml-1 text-xs font-semibold text-red-600 hover:underline"
                >
                  Clear all
                </button>
              </div>
          )}

          {/* TOOL CARDS GRID */}
          {loading ? (
              <div className="flex h-56 w-full items-center justify-center rounded-2xl border bg-white">
                <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
              </div>
          ) : tools.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-12 text-center">
                <Package size={36} className="mx-auto text-gray-300" />
                <h3 className="mt-3 text-base font-semibold text-gray-800">
                  No equipment found
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  Try adjusting your search keywords, location, or category filter.
                </p>
                {hasActiveFilters && (
                    <button
                        type="button"
                        onClick={clearAllFilters}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#001F3F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#003366]"
                    >
                      Reset Filters
                    </button>
                )}
              </div>
          ) : (
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
                {tools.map((tool) => {
                  const Icon = getCategoryIcon(tool.category);
                  const mainPhoto = tool.photo_urls?.[0];

                  return (
                      <div
                          key={tool.id || tool.item_name}
                          className="overflow-hidden rounded-2xl border bg-white transition hover:-translate-y-1 hover:shadow-lg"
                      >
                        <div className="relative h-44 overflow-hidden bg-gradient-to-br from-gray-50 to-gray-100">
                          {mainPhoto ? (
                              <img
                                  src={mainPhoto}
                                  alt={tool.item_name}
                                  className="h-full w-full object-cover"
                              />
                          ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <Icon size={55} className="text-gray-300" />
                              </div>
                          )}

                          <span className="absolute left-3 top-3 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#001F3F] shadow-sm">
                      {tool.category}
                    </span>
                        </div>

                        <div className="p-5">
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="line-clamp-1 font-bold text-gray-900">
                              {tool.item_name}
                            </h3>

                            <div className="whitespace-nowrap text-right">
                        <span className="text-lg font-bold text-[#001F3F]">
                          ${tool.price}
                        </span>

                              <span className="text-xs text-gray-400">/day</span>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center gap-1 text-sm">
                            <ToolRating
                                rating={tool.rating || 0}
                                count={tool.reviews || 0}
                            />
                          </div>

                          <div className="mt-4 space-y-2 border-t pt-4 text-sm text-gray-500">
                            <div className="flex items-center gap-2">
                              <MapPin size={15} className="shrink-0" />
                              <span className="truncate">
                          {tool.location ||
                              (typeof tool.distance === "number"
                                  ? `${tool.distance} miles away`
                                  : tool.distance)}
                        </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <Package size={15} className="shrink-0" />
                              <span className="truncate">
                          Listed by {tool.seller_name || tool.owner}
                        </span>
                            </div>
                          </div>

                          {tool.id && (
                              <Link
                                  href={`/tooldrop/${tool.id}`}
                                  className="mt-5 block w-full rounded-lg bg-[#001F3F] py-2.5 text-center text-sm font-semibold text-white transition hover:bg-[#003366]"
                              >
                                View Tool
                              </Link>
                          )}
                        </div>
                      </div>
                  );
                })}
              </div>
          )}
        </section>

        {/* TOOL OWNER CTA */}
        <section className="mt-10 overflow-hidden rounded-2xl border bg-white">
          <div className="grid lg:grid-cols-2">
            <div className="p-8 md:p-10">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-[#001F3F]">
                <Package size={23} />
              </div>

              <h2 className="mt-5 text-2xl font-bold text-[#001F3F]">
                Have tools sitting in your garage?
              </h2>

              <p className="mt-3 max-w-lg leading-7 text-gray-500">
                Turn unused automotive equipment into extra income. Create a
                ToolDrop listing, choose your rental rate, and manage requests
                directly through MotorMate.
              </p>

              {showHowItWorks && (
                  <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-slate-700">
                    <p className="font-semibold text-[#001F3F]">
                      How ToolDrop Lending Works
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      1. List your tool with a daily rate and refundable security deposit.
                      2. Approve rental requests once borrower payment holds are authorized.
                      3. Confirm pickup and drop-off with condition photos in Tool Inventory.
                    </p>
                  </div>
              )}

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                    href="/toolListing"
                    className="flex items-center gap-2 rounded-lg bg-[#001F3F] px-5 py-3 font-semibold text-white hover:bg-[#003366]"
                >
                  <Plus size={17} />
                  List a Tool
                </Link>

                <button
                    type="button"
                    onClick={() => setShowHowItWorks((prev) => !prev)}
                    className="rounded-lg border px-5 py-3 font-semibold text-[#001F3F] hover:bg-gray-50"
                >
                  {showHowItWorks ? "Hide Details" : "Learn More"}
                </button>
              </div>
            </div>

            <div className="flex min-h-72 items-center justify-center bg-[#F4F7FB] p-8">
              <div className="grid w-full max-w-sm grid-cols-2 gap-4">
                <div className="rounded-xl bg-white p-5 shadow-sm">
                  <Package size={24} className="text-[#001F3F]" />
                  <p className="mt-4 text-2xl font-bold text-[#001F3F]">List</p>
                  <p className="text-sm text-gray-500">Add your equipment</p>
                </div>

                <div className="rounded-xl bg-white p-5 shadow-sm">
                  <CalendarDays size={24} className="text-[#001F3F]" />
                  <p className="mt-4 text-2xl font-bold text-[#001F3F]">Rent</p>
                  <p className="text-sm text-gray-500">Choose availability</p>
                </div>

                <div className="col-span-2 rounded-xl bg-[#001F3F] p-5 text-white shadow-sm">
                  <p className="text-sm text-blue-100">
                    Tool ownership made useful
                  </p>

                  <p className="mt-1 text-xl font-bold">
                    Earn from tools you already own.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
  );
}