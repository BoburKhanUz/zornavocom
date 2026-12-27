'use client';
import type { ReactNode } from 'react';
import { DataTable, type Column, type FilterDef } from '@zornavo/panel-ui';
import { rowId, type ResourceKey, type Row } from '@/lib/api';
import { useResource } from '@/lib/hooks';

/** Resurs jadvali: ma'lumotni yuklaydi, skeleton/xato/bo'sh holatlar va saqlangan filtrlar DataTable'da. */
export function ResourceTable<K extends ResourceKey>(props: {
  resource: K;
  label: string;
  columns: Column<Row<K>>[];
  filters?: FilterDef<Row<K>>[];
  searchText?: (r: Row<K>) => string;
  searchPlaceholder?: string;
  rowActions?: (r: Row<K>) => ReactNode;
  bulkActions?: (sel: Row<K>[], clear: () => void) => ReactNode;
  onRowClick?: (r: Row<K>) => void;
  toolbar?: ReactNode;
  empty?: ReactNode;
  initialSort?: { id: string; dir: 'asc' | 'desc' };
  pageSize?: number;
}) {
  const q = useResource(props.resource);
  return (
    <DataTable<Row<K>>
      label={props.label}
      rows={q.data as Row<K>[] | undefined}
      loading={q.isLoading}
      error={q.error}
      onRetry={() => q.refetch()}
      columns={props.columns}
      getRowId={(r) => rowId(props.resource, r)}
      filters={props.filters}
      searchText={props.searchText}
      searchPlaceholder={props.searchPlaceholder}
      rowActions={props.rowActions}
      bulkActions={props.bulkActions}
      selectable={!!props.bulkActions}
      onRowClick={props.onRowClick}
      toolbar={props.toolbar}
      empty={props.empty}
      initialSort={props.initialSort}
      pageSize={props.pageSize}
      storageKey={`admin-${props.resource}`}
    />
  );
}
