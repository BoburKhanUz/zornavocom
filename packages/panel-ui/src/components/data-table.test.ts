import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { commonUz } from '../i18n/common';
import { I18nProvider } from '../i18n/provider';
import { DataTable, type Column } from './data-table';

type Row = { id: string; title: string; updatedAt: string };
const cols: Column<Row>[] = [
  {
    id: 'title',
    header: 'Title',
    primary: true,
    cell: (r) => `[${r.title}]`,
    sortValue: (r) => r.title,
  },
  { id: 'updated', header: 'Updated', cell: (r) => r.updatedAt, sortValue: (r) => r.updatedAt },
];
const rows: Row[] = [
  { id: 'r1', title: 'A', updatedAt: '2026-05-01' },
  { id: 'r3', title: 'C', updatedAt: '2026-05-01' },
  { id: 'r2', title: 'B', updatedAt: '2026-05-01' },
  { id: 'r4', title: 'D', updatedAt: '2026-06-01' },
];
const order = (input: Row[]) => {
  const html = renderToStaticMarkup(
    createElement(I18nProvider, {
      initialLocale: 'uz-Latn',
      dictionaries: { 'uz-Latn': commonUz } as never,
      children: createElement(DataTable<Row>, {
        rows: input,
        columns: cols,
        getRowId: (r) => r.id,
        initialSort: { id: 'updated', dir: 'desc' },
        label: 't',
      }),
    }),
  );
  return [...new Set([...html.matchAll(/\[([A-D])\]/g)].map((m) => m[1]))].join('');
};

describe('DataTable — barqaror saralash', () => {
  it("teng qiymatlar kirish tartibiga bog'liq emas (qayta yuklashda qatorlar siljimaydi)", () => {
    expect(order(rows)).toBe('DABC');
    expect(order([...rows].reverse())).toBe('DABC');
    expect(order([rows[2]!, rows[0]!, rows[3]!, rows[1]!])).toBe('DABC');
  });
});
