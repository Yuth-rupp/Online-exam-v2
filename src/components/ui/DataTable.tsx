import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';

export interface ColumnDef<T> {
  id: string;
  header: string;
  accessor: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  align?: 'left' | 'right';
}

interface DataTableProps<T extends { id: string }> {
  rows: T[];
  columns: ColumnDef<T>[];
  searchPlaceholder?: string;
  searchPredicate?: (row: T, query: string) => boolean;
  filterSlot?: React.ReactNode;
  pageSize?: number;
  selectable?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  ariaLabel?: string;
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  searchPlaceholder = 'Filter rows...',
  searchPredicate,
  filterSlot,
  pageSize = 8,
  selectable = false,
  emptyTitle = 'No matching records',
  emptyDescription = 'Try adjusting your filter or search query.',
  ariaLabel = 'Data table',
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchPredicate) return rows;
    return rows.filter((row) => searchPredicate(row, q));
  }, [rows, query, searchPredicate]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    const col = columns.find((c) => c.id === sortCol);
    if (!col?.sortValue) return filtered;
    return [...filtered].sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortCol, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (colId: string) => {
    if (sortCol === colId) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colId);
      setSortDir('asc');
    }
  };

  const toggleAllVisible = () => {
    if (pageRows.every((r) => selectedIds.has(r.id))) {
      const next = new Set(selectedIds);
      pageRows.forEach((r) => next.delete(r.id));
      setSelectedIds(next);
    } else {
      const next = new Set(selectedIds);
      pageRows.forEach((r) => next.add(r.id));
      setSelectedIds(next);
    }
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  return (
    <div className="soft-card overflow-hidden">
      {(searchPredicate || filterSlot || (selectable && selectedIds.size > 0)) && (
        <div className="px-4 py-3.5 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)]">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[200px]">
            {searchPredicate && (
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  aria-label={searchPlaceholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full pl-9 pr-3 py-2 min-h-[44px] sm:min-h-[38px] text-base sm:text-xs rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--brand)] focus:outline-none transition-colors"
                />
              </div>
            )}
            {filterSlot}
          </div>
          {selectable && selectedIds.size > 0 && (
            <p className="text-xs font-bold text-[var(--brand)] tabular-nums font-mono" aria-live="polite">
              {selectedIds.size} selected
            </p>
          )}
        </div>
      )}

      {pageRows.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-bold font-display text-[var(--ink)]">{emptyTitle}</p>
          <p className="text-xs text-[var(--muted)] mt-1">{emptyDescription}</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto max-h-[540px]">
            <table className="w-full text-left border-collapse" aria-label={ariaLabel}>
              <thead className="sticky top-0 z-10 bg-[var(--surface-2)] border-b border-[var(--border)] text-[11px] font-bold text-[var(--muted)] uppercase tracking-wider">
                <tr>
                  {selectable && (
                    <th className="py-3 px-4 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all visible rows"
                        checked={pageRows.length > 0 && pageRows.every((r) => selectedIds.has(r.id))}
                        onChange={toggleAllVisible}
                        className="accent-[#6C3BFF] w-4 h-4 rounded"
                      />
                    </th>
                  )}
                  {columns.map((col) => (
                    <th
                      key={col.id}
                      className={`py-3 px-4 whitespace-nowrap ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                    >
                      {col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.id)}
                          className={`inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer transition-colors ${
                            col.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          {col.header}
                          {sortCol === col.id ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-[var(--brand)]" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[var(--brand)]" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-50" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {pageRows.map((row) => (
                  <tr
                    key={row.id}
                    className={`h-[52px] hover:bg-[var(--surface-2)]/65 transition-colors duration-150 ${
                      selectedIds.has(row.id) ? 'bg-[var(--brand-soft)]' : ''
                    }`}
                  >
                    {selectable && (
                      <td className="py-3.5 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Select row ${row.id}`}
                          checked={selectedIds.has(row.id)}
                          onChange={() => toggleOne(row.id)}
                          className="accent-[#6C3BFF] w-4 h-4 rounded"
                        />
                      </td>
                    )}
                    {columns.map((col) => (
                      <td
                        key={col.id}
                        className={`py-3.5 px-4 text-[var(--ink)] ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                      >
                        {col.accessor(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[var(--border)]">
            {pageRows.map((row) => (
              <div key={row.id} className="p-4 space-y-2.5 text-xs bg-[var(--surface)]">
                {columns.map((col) => (
                  <div key={col.id} className="flex items-start justify-between gap-3">
                    <span className="text-[11px] font-bold text-[var(--muted)] uppercase tracking-wide shrink-0">
                      {col.header}
                    </span>
                    <div className="text-right text-[var(--ink)] min-w-0">{col.accessor(row)}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between text-xs text-[var(--muted)]">
              <span className="tabular-nums font-mono">
                Page {safePage} of {totalPages} · {sorted.length} records
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
