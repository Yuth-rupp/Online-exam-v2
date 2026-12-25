import { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Table2 } from 'lucide-react';
import { downloadRawCsv, parseCsv } from '../lib/csv';

interface CsvPreviewTableProps {
  csvData: string;
  filename?: string;
}

export function CsvPreviewTable({ csvData, filename = 'dataset.csv' }: CsvPreviewTableProps) {
  const { headers, rows } = useMemo(() => parseCsv(csvData), [csvData]);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const sortedRows = useMemo(() => {
    if (sortCol === null) return rows;
    return [...rows].sort((a, b) => {
      const av = a[sortCol] ?? '';
      const bv = b[sortCol] ?? '';
      const an = Number(av);
      const bn = Number(bv);
      const cmp = !Number.isNaN(an) && !Number.isNaN(bn) ? an - bn : av.localeCompare(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sortCol, sortDir]);

  const toggleSort = (colIdx: number) => {
    if (sortCol === colIdx) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(colIdx);
      setSortDir('asc');
    }
  };

  if (headers.length === 0) return null;

  return (
    <div className="rounded-2xl border border-[var(--border)] overflow-hidden bg-[var(--surface)]">
      <div className="px-4 py-2.5 flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-2)]/60">
        <div className="flex items-center gap-2 text-xs text-[var(--ink)] font-medium min-w-0">
          <Table2 className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" aria-hidden="true" />
          <span className="font-mono truncate">{filename}</span>
          <span aria-hidden="true" className="text-[var(--muted)]">·</span>
          <span className="text-[var(--muted)] tabular-nums whitespace-nowrap">{rows.length} rows</span>
        </div>
        <button
          type="button"
          onClick={() => downloadRawCsv(filename, csvData)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[var(--brand)] hover:bg-[var(--brand-soft)] rounded-lg cursor-pointer whitespace-nowrap shrink-0 transition-colors"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Download CSV
        </button>
      </div>
      <div className="overflow-x-auto max-h-64">
        <table className="w-full text-xs">
          <thead className="bg-[var(--surface-2)] text-[var(--muted)] sticky top-0">
            <tr>
              {headers.map((header, idx) => (
                <th key={header + idx} className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort(idx)}
                    className="inline-flex items-center gap-1 hover:text-[var(--ink)] cursor-pointer font-mono"
                  >
                    {header}
                    <ArrowUpDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
            {sortedRows.slice(0, 20).map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-[var(--surface-2)]/40 transition-colors">
                {headers.map((_h, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3 py-2 font-mono tabular-nums text-[var(--ink)] whitespace-nowrap"
                  >
                    {row[cIdx] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
