import { describe, expect, it } from 'vitest';
import { detectDelimiter, parseDelimitedText, sortAndFilterCsvRows } from './csv';

describe('RFC-4180 CSV/TSV parser and query helpers', () => {
  it('parses quoted fields, escaped quotes, and embedded newlines cleanly', () => {
    const raw = [
      'id,title,notes,score',
      '1,"Alpha, Inc.","Line one\nLine two",92.5',
      '2,"Beta ""Lab""",Simple,105',
      '3,Gamma,"Trailing spaces ",9.2',
    ].join('\r\n');

    const parsed = parseDelimitedText(raw, 'csv');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['id', 'title', 'notes', 'score']);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toEqual(['1', 'Alpha, Inc.', 'Line one\nLine two', '92.5']);
    expect(parsed.rows[1]).toEqual(['2', 'Beta "Lab"', 'Simple', '105']);
  });

  it('detects TSV delimiter automatically or by extension', () => {
    const tsv = 'gene\texpression\tsample\nTP53\t4.2\tA1\nEGFR\t8.9\tB2\n';
    expect(detectDelimiter(tsv)).toBe('\t');
    const parsed = parseDelimitedText(tsv, 'tsv');
    expect(parsed.headers).toEqual(['gene', 'expression', 'sample']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1][0]).toBe('EGFR');
  });

  it('sorts numeric values numerically and filters globally and by column', () => {
    const rows = [
      ['10', 'resnet50', '0.88'],
      ['2', 'yolov8', '0.94'],
      ['100', 'vit-base', '0.79'],
    ];

    const sortedAsc = sortAndFilterCsvRows(rows, {
      search: '',
      filterColumn: null,
      filterValue: '',
      sortColumn: 0,
      sortDirection: 'asc',
    });
    expect(sortedAsc.map((r) => r.cells[1])).toEqual(['yolov8', 'resnet50', 'vit-base']);

    const filtered = sortAndFilterCsvRows(rows, {
      search: '',
      filterColumn: 1,
      filterValue: 'yolo',
      sortColumn: null,
      sortDirection: 'asc',
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].cells[2]).toBe('0.94');
  });
});
