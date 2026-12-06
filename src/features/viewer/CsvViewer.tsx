import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ExternalLink, Search, Table } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/appContextStore';
import { parseDelimitedText, sortAndFilterCsvRows } from '@/lib/csv';
import { extractErrorMessage, readTextFile } from '@/lib/tauri';
import type { ViewerTab } from '@/types/viewer';

export function CsvViewer({ tab }: { tab: ViewerTab }) {
  const { openFileDefault } = useApp();

  const [rawText, setRawText] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [search, setSearch] = useState<string>('');
  const [filterColumn, setFilterColumn] = useState<number | null>(null);
  const [filterValue, setFilterValue] = useState<string>('');
  const [sortColumn, setSortColumn] = useState<number | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const scrollParentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const payload = await readTextFile(tab.file.id);
        if (active) {
          setRawText(payload.content);
        }
      } catch (err) {
        if (active) {
          setErrorMsg(extractErrorMessage(err));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [tab.file.id]);

  const parsed = useMemo(
    () => parseDelimitedText(rawText, tab.file.extension),
    [rawText, tab.file.extension],
  );

  const visibleRows = useMemo(
    () =>
      sortAndFilterCsvRows(parsed.rows, {
        search,
        filterColumn,
        filterValue,
        sortColumn,
        sortDirection,
      }),
    [filterColumn, filterValue, parsed.rows, search, sortColumn, sortDirection],
  );

  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: visibleRows.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => 34,
    overscan: 12,
    initialRect: { width: 840, height: 560 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement;
      if (!el) return;
      const emit = () => {
        cb({
          width: el.clientWidth || 840,
          height: el.clientHeight || 560,
        });
      };
      emit();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(emit);
      ro.observe(el);
      return () => ro.disconnect();
    },
  });

  const toggleSort = (colIdx: number) => {
    if (sortColumn === colIdx) {
      if (sortDirection === 'asc') {
        setSortDirection('desc');
      } else {
        setSortColumn(null);
        setSortDirection('asc');
      }
    } else {
      setSortColumn(colIdx);
      setSortDirection('asc');
    }
  };

  const colCount = Math.max(1, parsed.headers.length);
  const gridTemplate = `56px repeat(${colCount}, minmax(130px, 1fr))`;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Badge tone="neutral">{tab.file.extension.toUpperCase() || 'CSV'}</Badge>
          <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
            {tab.file.name}
          </span>
          <Badge tone="neutral" className="tabular-nums">
            {visibleRows.length} / {parsed.rows.length} rows · {parsed.headers.length} cols
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 h-7">
            <Search className="h-3 w-3 text-[var(--text-muted)]" />
            <input
              type="search"
              aria-label="Search CSV rows"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search table…"
              className="w-36 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter column"
            value={filterColumn === null ? '' : String(filterColumn)}
            onChange={(e) => {
              const val = e.target.value;
              setFilterColumn(val === '' ? null : Number(val));
            }}
            className="h-7 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)]"
          >
            <option value="">All columns</option>
            {parsed.headers.map((header, idx) => (
              <option key={idx} value={String(idx)}>
                {header}
              </option>
            ))}
          </select>

          {filterColumn !== null ? (
            <input
              type="text"
              aria-label="Column filter value"
              value={filterValue}
              onChange={(e) => setFilterValue(e.target.value)}
              placeholder="Contains…"
              className="h-7 w-28 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          ) : null}

          <Button variant="ghost" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Externally</span>
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-[12px] text-[var(--status-err)]"
        >
          <span>{errorMsg}</span>
          <Button variant="secondary" size="sm" onClick={() => void openFileDefault(tab.file.id)}>
            Open Externally
          </Button>
        </div>
      ) : loading ? (
        <div className="flex flex-1 items-center justify-center text-[12px] text-[var(--text-muted)]">
          Parsing table…
        </div>
      ) : parsed.headers.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-[12px] text-[var(--text-muted)]">
          <Table className="h-6 w-6" />
          <span>This delimited file is empty.</span>
        </div>
      ) : (
        <div ref={scrollParentRef} className="flex-1 overflow-auto">
          <div className="min-w-max">
            {/* Sticky column headers */}
            <div
              style={{ gridTemplateColumns: gridTemplate }}
              className="sticky top-0 z-10 grid border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              <div className="border-r border-[var(--border-subtle)] px-2.5 py-2 text-right text-[var(--text-muted)] tabular-nums">
                #
              </div>
              {parsed.headers.map((header, idx) => {
                const isSorted = sortColumn === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleSort(idx)}
                    className="flex items-center justify-between gap-1.5 border-r border-[var(--border-subtle)] px-3 py-2 text-left hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <span className="truncate">{header}</span>
                    {isSorted ? (
                      sortDirection === 'asc' ? (
                        <ArrowUp className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      ) : (
                        <ArrowDown className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                      )
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Virtualized rows */}
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const row = visibleRows[vRow.index];
                return (
                  <div
                    key={row.rowIndex}
                    role="row"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                      gridTemplateColumns: gridTemplate,
                    }}
                    className="grid items-center border-b border-[var(--border-subtle)] text-[12px] hover:bg-[var(--bg-hover)]"
                  >
                    <div className="border-r border-[var(--border-subtle)] px-2.5 py-1.5 text-right text-[11px] text-[var(--text-muted)] tabular-nums">
                      {row.rowIndex}
                    </div>
                    {parsed.headers.map((_, colIdx) => (
                      <div
                        key={colIdx}
                        title={row.cells[colIdx] ?? ''}
                        className="truncate border-r border-[var(--border-subtle)] px-3 py-1.5 font-mono-code text-[11.5px] text-[var(--text-primary)]"
                      >
                        {row.cells[colIdx] ?? ''}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
