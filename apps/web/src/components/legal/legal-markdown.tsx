import Link from 'next/link';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Huquqiy hujjat Markdown'ini XAVFSIZ render qilish: natija — React elementlari (innerHTML yo'q).
 * - Xom HTML butunlay tashlab yuboriladi (`skipHtml`; rehype-raw ishlatilmaydi) — `<script>`, `<img onerror>` matnda
 *   bo'lsa ham DOM'ga tushmaydi.
 * - Faqat oq ro'yxatdagi elementlar; qolganlari (rasm va h.k.) ochiladi (`unwrapDisallowed`) — faqat matni qoladi.
 * - Havolalar: ichki `/...` (Next Link), `https:`/`mailto:`/`tel:`; boshqa protokollar (javascript:, data:) — oddiy matn.
 * - Sahifada bitta `<h1>` (sarlavha) bo'lishi uchun Markdown sarlavhalari bir pog'ona pastga suriladi.
 */
const ALLOWED = [
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'del',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'hr',
  'br',
];

const SAFE_EXTERNAL = /^(https:\/\/|mailto:|tel:)/i;

export function safeHref(
  href: string | undefined,
): { kind: 'internal' | 'external' | 'anchor'; href: string } | null {
  if (!href) return null;
  const h = href.trim();
  if (h.startsWith('#')) return { kind: 'anchor', href: h };
  if (h.startsWith('/') && !h.startsWith('//')) return { kind: 'internal', href: h };
  if (SAFE_EXTERNAL.test(h)) return { kind: 'external', href: h };
  return null;
}

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number'
    ? String(n)
    : Array.isArray(n)
      ? n.map(textOf).join('')
      : n && typeof n === 'object' && 'props' in n
        ? textOf((n as { props: { children?: ReactNode } }).props.children)
        : '';

/** Sarlavha uchun barqaror anchor (lotin/kirill harflari, raqamlar). */
export const headingId = (children: ReactNode) =>
  textOf(children)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || undefined;

type HProps = ComponentPropsWithoutRef<'h2'> & { node?: unknown };
const heading = (Tag: 'h2' | 'h3' | 'h4' | 'h5' | 'h6', cls: string) => {
  const H = ({ children, node: _node, ...rest }: HProps) => (
    <Tag id={headingId(children)} className={cls} {...rest}>
      {children}
    </Tag>
  );
  H.displayName = `LegalHeading(${Tag})`;
  return H;
};

const components: Components = {
  h1: heading('h2', 'mt-10 scroll-mt-24 text-2xl font-bold tracking-tight text-fg first:mt-0'),
  h2: heading('h3', 'mt-8 scroll-mt-24 text-xl font-bold tracking-tight text-fg'),
  h3: heading('h4', 'mt-6 scroll-mt-24 text-lg font-semibold text-fg'),
  h4: heading('h5', 'mt-5 font-semibold text-fg'),
  h5: heading('h6', 'mt-4 font-semibold text-fg'),
  h6: heading('h6', 'mt-4 font-semibold text-fg'),
  p: ({ node: _n, ...p }) => <p className="mt-4 leading-relaxed text-fg-2" {...p} />,
  ul: ({ node: _n, ...p }) => (
    <ul className="mt-4 list-disc space-y-1.5 pl-6 text-fg-2 marker:text-fg-3" {...p} />
  ),
  ol: ({ node: _n, ...p }) => (
    <ol className="mt-4 list-decimal space-y-1.5 pl-6 text-fg-2 marker:text-fg-3" {...p} />
  ),
  li: ({ node: _n, ...p }) => <li className="leading-relaxed" {...p} />,
  strong: ({ node: _n, ...p }) => <strong className="font-semibold text-fg" {...p} />,
  blockquote: ({ node: _n, ...p }) => (
    <blockquote
      className="legal-note mt-5 rounded-xl border-l-4 border-accent bg-surface px-4 py-1 text-sm text-fg-2 [&>p]:mt-2 [&>p:last-child]:mb-2"
      {...p}
    />
  ),
  code: ({ node: _n, ...p }) => (
    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[0.85em] text-fg" {...p} />
  ),
  pre: ({ node: _n, ...p }) => (
    <pre className="mt-4 overflow-x-auto rounded-xl bg-surface p-4 text-sm" {...p} />
  ),
  hr: () => <hr className="my-8 border-line" />,
  table: ({ node: _n, ...p }) => (
    <div className="mt-5 overflow-x-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-left text-sm" {...p} />
    </div>
  ),
  // Bo'sh sarlavha qatori (`| | |` — rekvizitlar jadvali) ko'rsatilmaydi.
  thead: ({ node: _n, children, ...p }) =>
    textOf(children).trim() ? <thead {...p}>{children}</thead> : null,
  th: ({ node: _n, ...p }) => (
    <th className="border-b border-line bg-surface px-3 py-2 font-semibold text-fg" {...p} />
  ),
  td: ({ node: _n, ...p }) => (
    <td
      className="border-b border-line px-3 py-2 align-top text-fg-2 [tr:last-child>&]:border-b-0"
      {...p}
    />
  ),
  a: ({ href, children }) => {
    const safe = safeHref(href);
    const cls = 'font-medium text-accent underline underline-offset-2 hover:text-accent-hover';
    if (!safe) return <span>{children}</span>;
    if (safe.kind === 'internal')
      return (
        <Link href={safe.href} className={cls}>
          {children}
        </Link>
      );
    if (safe.kind === 'anchor')
      return (
        <a href={safe.href} className={cls}>
          {children}
        </a>
      );
    return (
      <a href={safe.href} className={cls} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    );
  },
};

export function LegalMarkdown({ source }: { source: string }) {
  return (
    <div className="legal-body">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        allowedElements={ALLOWED}
        unwrapDisallowed
        components={components}
      >
        {source}
      </Markdown>
    </div>
  );
}
