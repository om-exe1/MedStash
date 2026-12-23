import React, { useState, useMemo, useRef, useEffect, useId } from "react";
import { useNavigate } from "react-router-dom";
import { Search as SearchIcon, X, Pill, ArrowRight } from "lucide-react";
import { useApp } from "../context/AppContext";
import { RxBadge } from "./ui/Badge";

interface SearchBoxProps {
  large?: boolean;
  defaultValue?: string;
  placeholder?: string;
  onSearchSubmit?: (query: string) => void;
  onQueryChange?: (query: string) => void;
  hideInternalDropdown?: boolean;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  large = false,
  defaultValue = "",
  placeholder = "Search medicine (e.g. Dolo 650), salt, or symptom...",
  onSearchSubmit,
  onQueryChange,
  hideInternalDropdown = false,
}) => {
  const [query, setQuery] = useState(defaultValue);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const navigate = useNavigate();
  const { medicines } = useApp();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const listboxId = useId();

  useEffect(() => {
    setQuery(defaultValue);
  }, [defaultValue]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isQueryEmpty = !query.trim();

  const allMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return medicines.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.generic.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.uses.some((u) => u.toLowerCase().includes(q))
    );
  }, [query, medicines]);

  const popularSuggestions = useMemo(() => {
    return medicines.filter((m) => m.popular).slice(0, 8);
  }, [medicines]);

  const displayList = isQueryEmpty ? popularSuggestions : allMatches.slice(0, 10);

  const executeSearch = (targetQuery?: string) => {
    const finalQuery = (targetQuery !== undefined ? targetQuery : query).trim();
    setIsOpen(false);
    setSelectedIndex(-1);
    if (onSearchSubmit) {
      onSearchSubmit(finalQuery);
    } else {
      navigate(`/search?q=${encodeURIComponent(finalQuery)}`);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isOpen && selectedIndex >= 0 && selectedIndex < displayList.length) {
      const selectedMed = displayList[selectedIndex];
      setIsOpen(false);
      navigate(`/medicine/${selectedMed.id}`);
    } else {
      executeSearch();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsOpen(true);
      setSelectedIndex((prev) => (prev < displayList.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIsOpen(true);
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : displayList.length - 1));
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setSelectedIndex(-1);
    }
  };

  return (
    <div ref={wrapperRef} className="relative w-full max-w-2xl">
      <search>
        <form
          onSubmit={handleSubmit}
          className={`flex items-center bg-white border border-slate-300/90 rounded-2xl shadow-contact-sm transition-all focus-within:border-brand-600 focus-within:ring-4 focus-within:ring-brand-100/80 ${
            large ? "p-1.5 sm:p-2" : "p-1"
          }`}
        >
          <label htmlFor={inputId} className="visually-hidden">
            Search medicines, generic salts, or symptoms
          </label>
          <SearchIcon
            className="text-[#64748B] ml-3 shrink-0"
            size={large ? 20 : 18}
            aria-hidden="true"
          />

          <input
            id={inputId}
            name="q"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              onQueryChange?.(e.target.value);
              setSelectedIndex(-1);
              if (!hideInternalDropdown) setIsOpen(true);
            }}
            onFocus={() => {
              if (!hideInternalDropdown) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listboxId}
            aria-activedescendant={
              isOpen && selectedIndex >= 0 ? `${listboxId}-opt-${selectedIndex}` : undefined
            }
            className="w-full px-3 py-2.5 text-base sm:text-sm text-[#0F172A] bg-transparent placeholder:text-[#64748B] focus:outline-none"
          />

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedIndex(-1);
                setIsOpen(false);
              }}
              className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-xl mr-1 transition-colors"
              aria-label="Clear search query"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}

          <button
            type="submit"
            className={`btn-primary shrink-0 ${
              large ? "px-5 py-2.5 text-sm" : "btn-sm px-4"
            }`}
          >
            Search
          </button>
        </form>
      </search>

      {/* Auto-suggest dropdown */}
      {!hideInternalDropdown && isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Medicine search suggestions"
          className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-elevated z-50 overflow-hidden divide-y divide-slate-100"
        >
          <div className="px-4 py-2.5 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
            <span>
              {isQueryEmpty
                ? "Frequent Medications"
                : `Catalog Matches (${allMatches.length})`}
            </span>
            <span className="text-[11px] text-[#64748B] lowercase font-medium">
              {isQueryEmpty ? `${medicines.length} listed` : "arrow keys to navigate"}
            </span>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {displayList.length > 0 ? (
              displayList.map((m, idx) => (
                <button
                  key={m.id}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={selectedIndex === idx}
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    navigate(`/medicine/${m.id}`);
                  }}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors group ${
                    selectedIndex === idx
                      ? "bg-clinical-50 text-navy-900"
                      : "hover:bg-surface-canvas"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center shrink-0">
                      <Pill size={16} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-navy-900 group-hover:text-clinical-700 truncate">
                          {m.name}
                        </span>
                        <RxBadge prescriptionRequired={m.prescriptionRequired} />
                      </div>
                      <div className="text-xs text-slate-500 truncate mt-0.5">
                        {m.generic} · {m.strength}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-bold text-navy-900 tabular-nums block">
                      from ₹{m.basePrice}
                    </span>
                    <span className="text-[10px] text-slate-500">{m.category}</span>
                  </div>
                </button>
              ))
            ) : (
              <div className="p-5 text-center text-xs text-slate-500 space-y-1">
                <p className="font-semibold text-navy-900">
                  No direct match for &ldquo;{query}&rdquo;
                </p>
                <p>Press Search to filter the full medication &amp; symptom index.</p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => executeSearch()}
            className="w-full px-4 py-2.5 bg-surface-canvas hover:bg-clinical-50 text-clinical-700 text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 border-t border-slate-200"
          >
            <span>
              {isQueryEmpty
                ? `Browse all ${medicines.length} medicines in Catalog`
                : `View all ${allMatches.length} results for "${query}"`}
            </span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
