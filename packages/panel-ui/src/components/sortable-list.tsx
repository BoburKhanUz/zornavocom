'use client';
import type { ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { cn } from '../lib/cn';

function Row({
  id,
  children,
  handleLabel,
}: {
  id: string;
  children: ReactNode;
  handleLabel: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex items-center gap-2 rounded-lg border border-line bg-bg-raised pr-2',
        isDragging && 'z-10 border-accent/50 shadow-pop',
      )}
    >
      <button
        type="button"
        className="flex h-12 w-9 shrink-0 cursor-grab touch-none items-center justify-center text-fg-subtle hover:text-fg active:cursor-grabbing"
        aria-label={handleLabel}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** Sudrab tartiblash (sichqoncha, sensor ekran va klaviatura: Space + ↑/↓). */
export function SortableList<T>({
  items,
  getId,
  onReorder,
  render,
  handleLabel = 'Drag',
}: {
  items: T[];
  getId: (t: T) => string;
  onReorder: (items: T[]) => void;
  render: (item: T, index: number) => ReactNode;
  handleLabel?: string;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map(getId);
  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    onReorder(arrayMove(items, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col gap-2">
          {items.map((it, i) => (
            <Row key={getId(it)} id={getId(it)} handleLabel={handleLabel}>
              {render(it, i)}
            </Row>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
