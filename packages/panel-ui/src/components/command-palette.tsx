'use client';
import { Command } from 'cmdk';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useRouter } from 'next/navigation';
import type { ComponentType } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useI18n } from '../i18n/provider';

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  href?: string;
  action?: () => void;
  icon?: ComponentType<{ className?: string }>;
  keywords?: string;
}

/** Global tezkor qidiruv (Ctrl/Cmd+K): bo'limlar va amallar. */
export function CommandPalette({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  items: CommandItem[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm animate-fade-in" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-24px)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-line-strong bg-bg-raised shadow-pop animate-zoom-in">
          <DialogPrimitive.Title className="sr-only">
            {t('common.commandHint')}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {t('common.commandPlaceholder')}
          </DialogPrimitive.Description>
          <Command
            label={t('common.commandHint')}
            className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-subtle"
          >
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-fg-subtle" aria-hidden />
              <Command.Input
                autoFocus
                placeholder={t('common.commandPlaceholder')}
                className="h-14 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-subtle"
              />
            </div>
            <Command.List className="max-h-[60vh] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-8 text-center text-sm text-fg-muted">
                {t('common.commandEmpty')}
              </Command.Empty>
              {groups.map((g) => (
                <Command.Group key={g || 'main'} heading={g || undefined}>
                  {items
                    .filter((i) => i.group === g)
                    .map((i) => {
                      const Icon = i.icon;
                      return (
                        <Command.Item
                          key={i.id}
                          value={`${i.label} ${i.keywords ?? ''} ${i.group}`}
                          onSelect={() => {
                            onOpenChange(false);
                            if (i.href) router.push(i.href);
                            i.action?.();
                          }}
                          className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm text-fg-muted data-[selected=true]:bg-white/[0.08] data-[selected=true]:text-fg"
                        >
                          {Icon && (
                            <Icon className="size-4 text-fg-subtle group-data-[selected=true]:text-accent" />
                          )}
                          <span className="flex-1 truncate">{i.label}</span>
                          <CornerDownLeft
                            className="size-3.5 opacity-0 group-data-[selected=true]:opacity-60"
                            aria-hidden
                          />
                        </Command.Item>
                      );
                    })}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
