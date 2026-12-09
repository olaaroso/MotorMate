"use client";

import { useId, useState } from "react";
import { Check, ChevronDown, Search, Plus } from "lucide-react";

type Props = {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  loading?: boolean;
};

export default function PartReplacementPicker({ options, value, onChange, loading = false }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [custom, setCustom] = useState(false);
  const parts = Array.from(new Set(options.filter((part) => typeof part === "string" && part.trim())));
  const visible = parts.filter((part) => part.toLowerCase().includes(query.trim().toLowerCase()));
  const isCustomValue = Boolean(value) && !parts.includes(value);
  const choose = (part: string) => {
    onChange(part);
    setCustom(false);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="mt-1 space-y-2" onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        setOpen(false);
      }
    }}>
      <button
        type="button"
        aria-label="Part replaced"
        aria-expanded={open}
        aria-controls={id}
        disabled={loading}
        onClick={() => { setOpen(!open); setQuery(""); }}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-left text-sm outline-none transition hover:border-slate-400 focus:border-[#001F3F] focus:ring-2 focus:ring-[#001F3F]/10 disabled:opacity-50"
      >
        <span className={value ? "min-w-0 break-words text-slate-900" : "text-slate-400"}>
          {loading ? "Loading compatible parts…" : value || "Select a replacement part"}
        </span>
        <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && !loading && (
        <div id={id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="relative border-b border-slate-100 p-2">
            <Search size={15} className="pointer-events-none absolute left-5 top-5 text-slate-400" />
            <input
              type="search"
              aria-label="Search compatible replacement parts"
              autoComplete="off"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
              placeholder="Search compatible parts"
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#001F3F]"
            />
          </div>
          <div className="max-h-44 overflow-y-auto overscroll-contain p-1" aria-label="Compatible replacement parts">
            {visible.map((part) => (
              <button key={part} type="button" aria-pressed={value === part}
                onClick={() => choose(part)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-slate-100 ${value === part ? "bg-blue-50 font-semibold text-[#001F3F]" : "text-slate-700"}`}>
                <span>{part}</span>
                {value === part && <Check size={15} className="shrink-0" />}
              </button>
            ))}
            {visible.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">{parts.length ? "No matching compatible parts." : "No suggestions available for this vehicle."}</p>}
          </div>
          <div className="border-t border-slate-100 p-1">
            <button type="button" onClick={() => {
              if (!isCustomValue) onChange("");
              setCustom(true);
              setOpen(false);
              setQuery("");
            }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#001F3F] hover:bg-slate-100">
              <Plus size={15} /> Enter a custom part
            </button>
          </div>
        </div>
      )}
      {(custom || isCustomValue) && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <label htmlFor={`${id}-custom`} className="text-xs font-semibold text-slate-600">Custom part name</label>
          <input id={`${id}-custom`} type="text" autoComplete="off" maxLength={120}
            value={value} onChange={(event) => onChange(event.target.value)}
            placeholder="Enter the exact part replaced"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#001F3F]" />
          <p className="mt-1 text-xs text-slate-500">Custom entries are checked by the server and may not affect predictions.</p>
          <button type="button" onClick={() => { choose(""); setOpen(true); }} className="mt-2 text-xs font-semibold text-[#001F3F] hover:underline">Choose a suggested part instead</button>
        </div>
      )}
    </div>
  );
}
