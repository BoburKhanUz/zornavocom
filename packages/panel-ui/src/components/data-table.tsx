'use client';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { useI18n } from '../i18n/provider';
import { useLocalStorage } from '../hooks/use-local-storage';
import { useDebounced } from '../hooks/use-media-query';
import { Checkbox } from './checkbox';
import { Button } from './button';
import { Input } from './input';
import { Select } from './select';
import { Skeleton } from './card';
import { EmptyState, ErrorState } from './states';
import { Popover, PopoverContent, PopoverTrigger } from './menu';

export interface Column<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Saralash uchun qiymat. Berilmasa ustun saralanmaydi. */
  sortValue?: (row: T) => string | number | null;
  align?: 'left' | 'right' | 'center';
  className?: string;
  /** Mobil kartada ko'rsatilmaydi. */
  hideOnMobile?: boolean;
  /** Mobil kartaning sarlavhasi. */
  primary?: boolean;
  /** Mobil kartada yorliq (header string bo'lmasa). */
  mobileLabel?: string;
  width?: string;
}

export interface FilterDef<T> {
  id: string;
  label: string;
  options: { value: string; label: string }[];
  predicate: (row: T, value: string) => boolean;
}

interface SavedFilter {
  name: string;
  search: string;
  filters: Record<string, string>;
}

export interface DataTableProps<T> {
  rows: T[] | undefined;
  columns: Column<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  filters?: FilterDef<T>[];
  pageSize?: number;
  selectable?: boolean;
  bulkActions?: (selected: T[], clear: () => void) => ReactNode;
  onRowClick?: (row: T) => void;
  rowActions?: (row: T) => ReactNode;
  empty?: ReactNode;
  /** Saqlangan filtrlar uchun kalit (localStorage). */
  storageKey?: string;
  toolbar?: ReactNode;
  initialSort?: { id: string; dir: 'asc' | 'desc' };
  label: string;
  dense?: boolean;
  activeRowId?: string | null;
}

export function DataTable<T>({
  rows,
  columns,
  getRowId,
  loading,
  error,
  onRetry,
  searchText,
  searchPlaceholder,
  filters = [],
  pageSize: initialPageSize = 10,
  selectable,
  bulkActions,
  onRowClick,
  rowActions,
  empty,
  storageKey,
  toolbar,
  initialSort,
  label,
  dense,
  activeRowId,
}: DataTableProps<T>) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 200);
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(initialSort ?? null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useLocalStorage<SavedFilter[]>(
    `zn.filters.${storageKey ?? 'none'}`,
    [],
  );
  const [saveName, setSaveName] = useState('');
  const rowRefs = useRef<(HTMLElement | null)[]>([]);

  const processed = useMemo(() => {
    let list = rows ?? [];
    if (q && searchText) {
      const needle = q.toLocaleLowerCase();
      list = list.filter((r) => searchText(r).toLocaleLowerCase().includes(needle));
    }
    for (const f of filters) {
      const v = filterValues[f.id];
      if (v && v !== '__all') list = list.filter((r) => f.predicate(r, v));
    }
    if (sort) {
      const col = columns.find((c) => c.id === sort.id);
      if (col?.sortValue) {
        const sv = col.sortValue;
        // Teng qiymatlar qator id'si bo'yicha — natija kirish tartibiga bog'liq emas (qayta yuklashda qatorlar siljimaydi).
        const tie = (a: T, b: T) => {
          const x = getRowId(a);
          const y = getRowId(b);
          return x < y ? -1 : x > y ? 1 : 0;
        };
        list = [...list].sort((a, b) => {
          const av = sv(a);
          const bv = sv(b);
          if (av === bv) return tie(a, b);
          if (av === null) return 1;
          if (bv === null) return -1;
          const r =
            typeof av === 'number' && typeof bv === 'number'
              ? av - bv
              : String(av).localeCompare(String(bv));
          return sort.dir === 'asc' ? r : -r;
        });
      }
    }
    return list;
  }, [rows, q, searchText, filters, filterValues, sort, columns, getRowId]);

  useEffect(() => setPage(0), [q, filterValues, pageSize]);
  const pageCount = Math.max(1, Math.ceil(processed.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = processed.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const selectedRows = (rows ?? []).filter((r) => selected.has(getRowId(r)));
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(getRowId(r)));
  const someOnPage = pageRows.some((r) => selected.has(getRowId(r)));
  const hasActiveFilters = !!search || Object.values(filterValues).some((v) => v && v !== '__all');

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const togglePage = () =>
    setSelected((s) => {
      const n = new Set(s);
      if (allOnPage) pageRows.forEach((r) => n.delete(getRowId(r)));
      else pageRows.forEach((r) => n.add(getRowId(r)));
      return n;
    });
  const clear = () => setSelected(new Set());

  const onRowKey = (e: KeyboardEvent<HTMLElement>, i: number, row: T) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowDown' || e.key === 'j') {
      e.preventDefault();
      rowRefs.current[Math.min(i + 1, pageRows.length - 1)]?.focus();
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      rowRefs.current[Math.max(i - 1, 0)]?.focus();
    } else if (e.key === 'Enter' && onRowClick) {
      e.preventDefault();
      onRowClick(row);
    } else if ((e.key === ' ' || e.key === 'x') && selectable) {
      e.preventDefault();
      toggle(getRowId(row));
    }
  };

  const sortToggle = (id: string) =>
    setSort((s) =>
      s?.id !== id ? { id, dir: 'desc' } : s.dir === 'desc' ? { id, dir: 'asc' } : null,
    );

  const colCount = columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0);
  const primaryCol = columns.find((c) => c.primary) ?? columns[0];

  return (
    <div className="flex flex-col gap-3">
      {/* Asboblar paneli */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        {searchText && (
          <div className="relative lg:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={searchPlaceholder ?? t('common.searchPlaceholder')}
              aria-label={t('common.search')}
              className="pl-9"
              type="search"
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {filters.map((f) => (
            <div key={f.id} className="w-[calc(50%-4px)] sm:w-44">
              <Select
                aria-label={f.label}
                value={filterValues[f.id] ?? '__all'}
                onValueChange={(v) => setFilterValues((s) => ({ ...s, [f.id]: v }))}
                options={[
                  { value: '__all', label: `${f.label}: ${t('common.all')}` },
                  ...f.options,
                ]}
              />
            </div>
          ))}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setFilterValues({});
              }}
            >
              <X /> {t('common.clearFilters')}
            </Button>
          )}
          {storageKey && (filters.length > 0 || searchText) && (
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={t('common.savedFilters')}>
                  <Bookmark /> <span className="hidden sm:inline">{t('common.savedFilters')}</span>
                  {saved.length > 0 && (
                    <span className="rounded-full bg-white/10 px-1.5 text-[11px]">
                      {saved.length}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start">
                <p className="mb-2 text-xs font-medium text-fg-subtle">
                  {t('common.savedFilters')}
                </p>
                {saved.length === 0 && (
                  <p className="mb-2 text-sm text-fg-muted">{t('common.noSavedFilters')}</p>
                )}
                <ul className="mb-3 flex flex-col gap-0.5">
                  {saved.map((s) => (
                    <li key={s.name} className="flex items-center gap-1">
                      <button
                        type="button"
                        className="min-h-9 flex-1 truncate rounded-md px-2 text-left text-sm text-fg hover:bg-white/10"
                        onClick={() => {
                          setSearch(s.search);
                          setFilterValues(s.filters);
                        }}
                      >
                        {s.name}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${t('common.delete')}: ${s.name}`}
                        onClick={() => setSaved((all) => all.filter((x) => x.name !== s.name))}
                      >
                        <Trash2 />
                      </Button>
                    </li>
                  ))}
                </ul>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!saveName.trim()) return;
                    setSaved((all) => [
                      ...all.filter((x) => x.name !== saveName.trim()),
                      { name: saveName.trim(), search, filters: filterValues },
                    ]);
                    setSaveName('');
                  }}
                >
                  <Input
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder={t('common.filterName')}
                    aria-label={t('common.filterName')}
                    className="h-9"
                  />
                  <Button
                    size="sm"
                    type="submit"
                    disabled={!saveName.trim() || !hasActiveFilters}
                    className="h-9"
                  >
                    {t('common.save')}
                  </Button>
                </form>
              </PopoverContent>
            </Popover>
          )}
        </div>
        {toolbar && <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{toolbar}</div>}
      </div>

      {/* Ommaviy amallar */}
      {selectable && selected.size > 0 && (
        <div
          className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-bg-overlay px-3 py-2 shadow-pop"
          role="region"
          aria-label={t('common.actions')}
        >
          <span className="text-sm font-medium text-fg">
            {t('common.selected', { count: selected.size })}
          </span>
          <Button variant="ghost" size="sm" onClick={clear}>
            {t('common.clearSelection')}
          </Button>
          <div className="ml-auto flex flex-wrap gap-2">{bulkActions?.(selectedRows, clear)}</div>
        </div>
      )}

      {/* Desktop jadval */}
      <div className="hidden overflow-hidden rounded-xl border border-line bg-bg-raised md:block">
        <div className="max-h-[min(70vh,760px)] overflow-auto">
          <table
            className="w-full border-separate border-spacing-0 text-sm"
            aria-label={label}
            aria-busy={loading || undefined}
          >
            <thead>
              <tr>
                {selectable && (
                  <th
                    scope="col"
                    className="sticky top-0 z-10 w-10 border-b border-line bg-bg-raised/95 px-4 py-3 backdrop-blur"
                  >
                    <Checkbox
                      checked={allOnPage ? true : someOnPage ? 'indeterminate' : false}
                      onCheckedChange={togglePage}
                      aria-label={t('common.selectAll')}
                    />
                  </th>
                )}
                {columns.map((c) => {
                  const active = sort?.id === c.id;
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      style={c.width ? { width: c.width } : undefined}
                      aria-sort={
                        active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined
                      }
                      className={cn(
                        'sticky top-0 z-10 whitespace-nowrap border-b border-line bg-bg-raised/95 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-fg-subtle backdrop-blur',
                        c.align === 'right'
                          ? 'text-right'
                          : c.align === 'center'
                            ? 'text-center'
                            : 'text-left',
                      )}
                    >
                      {c.sortValue ? (
                        <button
                          type="button"
                          onClick={() => sortToggle(c.id)}
                          className={cn(
                            '-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase hover:text-fg',
                            active && 'text-fg',
                            c.align === 'right' && 'flex-row-reverse',
                          )}
                          aria-label={
                            typeof c.header === 'string'
                              ? t('common.sortBy', { column: c.header })
                              : undefined
                          }
                        >
                          {c.header}
                          {active ? (
                            sort!.dir === 'asc' ? (
                              <ArrowUp className="size-3.5" />
                            ) : (
                              <ArrowDown className="size-3.5" />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-40" />
                          )}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
                {rowActions && (
                  <th
                    scope="col"
                    className="sticky top-0 z-10 w-12 border-b border-line bg-bg-raised/95 px-4 py-3 backdrop-blur"
                  >
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading &&
                Array.from({ length: Math.min(pageSize, 8) }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: colCount }).map((__, j) => (
                      <td key={j} className="border-b border-line px-4 py-3.5">
                        <Skeleton
                          className={cn('h-4', j === (selectable ? 1 : 0) ? 'w-40' : 'w-16')}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              {!loading &&
                !error &&
                pageRows.map((row, i) => {
                  const id = getRowId(row);
                  const isSel = selected.has(id);
                  return (
                    <tr
                      key={id}
                      ref={(el) => {
                        rowRefs.current[i] = el;
                      }}
                      tabIndex={0}
                      onKeyDown={(e) => onRowKey(e, i, row)}
                      onClick={(e) => {
                        if (
                          (e.target as HTMLElement).closest(
                            'button,a,input,[role="checkbox"],[role="switch"],[role="menuitem"]',
                          )
                        )
                          return;
                        onRowClick?.(row);
                      }}
                      aria-selected={selectable ? isSel : undefined}
                      className={cn(
                        'group outline-none transition-colors focus-visible:bg-white/[0.06] focus-visible:shadow-[inset_2px_0_0_#facc15]',
                        onRowClick && 'cursor-pointer',
                        isSel
                          ? 'bg-accent/[0.06]'
                          : activeRowId === id
                            ? 'bg-white/[0.06]'
                            : 'hover:bg-white/[0.03]',
                      )}
                    >
                      {selectable && (
                        <td className="border-b border-line px-4 py-2.5">
                          <Checkbox
                            checked={isSel}
                            onCheckedChange={() => toggle(id)}
                            aria-label={t('common.selectRow')}
                          />
                        </td>
                      )}
                      {columns.map((c) => (
                        <td
                          key={c.id}
                          className={cn(
                            'border-b border-line px-4 text-fg-muted',
                            dense ? 'py-2' : 'py-3',
                            c.align === 'right'
                              ? 'text-right tabular'
                              : c.align === 'center'
                                ? 'text-center'
                                : 'text-left',
                            c.className,
                          )}
                        >
                          {c.cell(row)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="border-b border-line px-2 py-1.5 text-right">
                          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                            {rowActions(row)}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {!loading && !!error && <ErrorState onRetry={onRetry} />}
          {!loading &&
            !error &&
            processed.length === 0 &&
            (hasActiveFilters ? (
              <EmptyState
                icon={<Search />}
                title={t('common.noResults')}
                description={t('common.noResultsHint')}
              />
            ) : (
              (empty ?? <EmptyState title={t('common.noResults')} />)
            ))}
        </div>
      </div>

      {/* Mobil kartalar */}
      <div className="flex flex-col gap-2 md:hidden" aria-label={label} role="list">
        {loading &&
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-line bg-bg-raised p-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="mt-3 h-3 w-24" />
            </div>
          ))}
        {!loading && !!error && <ErrorState onRetry={onRetry} />}
        {!loading &&
          !error &&
          processed.length === 0 &&
          (hasActiveFilters ? (
            <EmptyState
              icon={<Search />}
              title={t('common.noResults')}
              description={t('common.noResultsHint')}
            />
          ) : (
            (empty ?? <EmptyState title={t('common.noResults')} />)
          ))}
        {!loading &&
          !error &&
          pageRows.map((row) => {
            const id = getRowId(row);
            const isSel = selected.has(id);
            return (
              <div
                key={id}
                role="listitem"
                className={cn(
                  'rounded-xl border bg-bg-raised p-4',
                  isSel ? 'border-accent/40' : 'border-line',
                )}
                onClick={(e) => {
                  if (
                    (e.target as HTMLElement).closest(
                      'button,a,input,[role="checkbox"],[role="switch"],[role="menuitem"]',
                    )
                  )
                    return;
                  onRowClick?.(row);
                }}
              >
                <div className="flex flex-wrap items-start gap-3">
                  {selectable && (
                    <Checkbox
                      className="mt-0.5"
                      checked={isSel}
                      onCheckedChange={() => toggle(id)}
                      aria-label={t('common.selectRow')}
                    />
                  )}
                  <div className="min-w-0 flex-1 basis-44">{primaryCol.cell(row)}</div>
                  {rowActions && (
                    <div className="-mr-2 -mt-2 ml-auto flex flex-wrap items-center justify-end">
                      {rowActions(row)}
                    </div>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
                  {columns
                    .filter((c) => c !== primaryCol && !c.hideOnMobile)
                    .map((c) => (
                      <div key={c.id} className="min-w-0">
                        <dt className="text-[11px] uppercase tracking-wide text-fg-subtle">
                          {c.mobileLabel ?? (typeof c.header === 'string' ? c.header : '')}
                        </dt>
                        <dd className="mt-0.5 truncate text-sm text-fg-muted">{c.cell(row)}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            );
          })}
      </div>

      {/* Sahifalash */}
      {!loading && !error && processed.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-fg-muted">
          <span className="tabular">
            {t('common.range', {
              from: safePage * pageSize + 1,
              to: Math.min(processed.length, (safePage + 1) * pageSize),
              total: processed.length,
            })}
          </span>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline">{t('common.rowsPerPage')}</span>
            <div className="w-20">
              <Select
                size="sm"
                aria-label={t('common.rowsPerPage')}
                value={String(pageSize)}
                onValueChange={(v) => setPageSize(Number(v))}
                options={[10, 25, 50, 100].map((n) => ({ value: String(n), label: String(n) }))}
              />
            </div>
            <Button
              variant="secondary"
              size="icon-sm"
              onClick={() => setPage(safePage - 1)}
              disabled={safePage === 0}
              aria-label={t('common.prevPage')}
            >
              <ChevronLeft />
            </Button>
            <span className="tabular min-w-12 text-center">
              {safePage + 1} / {pageCount}
            </span>
            <Button
              variant="secondary"
              size="icon-sm"
              onClick={() => setPage(safePage + 1)}
              disabled={safePage >= pageCount - 1}
              aria-label={t('common.nextPage')}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
