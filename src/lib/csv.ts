export interface ParsedCsvData {
  headers: string[];
  rows: string[][];
  delimiter: ',' | '\t';
}

export interface CsvQueryOptions {
  search: string;
  filterColumn: number | null;
  filterValue: string;
  sortColumn: number | null;
  sortDirection: 'asc' | 'desc';
}

export interface CsvFilteredRow {
  rowIndex: number;
  cells: string[];
}

export function detectDelimiter(text: string, hintExtension?: string): ',' | '\t' {
  if (hintExtension?.toLowerCase() === 'tsv') {
    return '\t';
  }
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  let tabs = 0;
  let commas = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\t') tabs++;
      else if (ch === ',') commas++;
    }
  }
  return tabs > commas ? '\t' : ',';
}

/**
 * RFC-4180 compliant CSV/TSV parser supporting quoted fields, escaped quotes (""),
 * and embedded newlines inside quoted values.
 */
export function parseDelimitedText(raw: string, hintExtension?: string): ParsedCsvData {
  const normalized = raw.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(normalized, hintExtension);

  if (normalized.trim().length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const records: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      i += 1;
      continue;
    }

    if (ch === '\r') {
      if (normalized[i + 1] === '\n') {
        i += 2;
      } else {
        i += 1;
      }
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
      continue;
    }

    if (ch === '\n') {
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
      i += 1;
      continue;
    }

    cell += ch;
    i += 1;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    records.push(row);
  }

  // Drop trailing blank EOF row if generated
  while (
    records.length > 1 &&
    records[records.length - 1].length === 1 &&
    records[records.length - 1][0] === ''
  ) {
    records.pop();
  }

  if (records.length === 0) {
    return { headers: [], rows: [], delimiter };
  }

  const maxCols = records.reduce((acc, r) => Math.max(acc, r.length), 0);
  const pad = (r: string[]) =>
    r.length === maxCols ? r : [...r, ...Array<string>(maxCols - r.length).fill('')];

  const headers = pad(records[0]).map((h, idx) => (h.trim() ? h : `Column ${idx + 1}`));
  const rows = records.slice(1).map(pad);

  return { headers, rows, delimiter };
}

export function sortAndFilterCsvRows(
  rows: string[][],
  options: CsvQueryOptions,
): CsvFilteredRow[] {
  const searchLower = options.search.trim().toLowerCase();
  const filterLower = options.filterValue.trim().toLowerCase();

  let matched: CsvFilteredRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i];

    if (options.filterColumn !== null && filterLower) {
      const colVal = (cells[options.filterColumn] ?? '').toLowerCase();
      if (!colVal.includes(filterLower)) {
        continue;
      }
    }

    if (searchLower) {
      const hit = cells.some((val) => val.toLowerCase().includes(searchLower));
      if (!hit) {
        continue;
      }
    }

    matched.push({ rowIndex: i + 1, cells });
  }

  if (options.sortColumn !== null) {
    const col = options.sortColumn;
    const factor = options.sortDirection === 'asc' ? 1 : -1;
    matched = [...matched].sort((a, b) => {
      const av = (a.cells[col] ?? '').trim();
      const bv = (b.cells[col] ?? '').trim();
      const aNum = Number(av);
      const bNum = Number(bv);
      if (av !== '' && bv !== '' && Number.isFinite(aNum) && Number.isFinite(bNum)) {
        if (aNum < bNum) return -1 * factor;
        if (aNum > bNum) return 1 * factor;
        return 0;
      }
      return av.localeCompare(bv, undefined, { sensitivity: 'base', numeric: true }) * factor;
    });
  }

  return matched;
}
