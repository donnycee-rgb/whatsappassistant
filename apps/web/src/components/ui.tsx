import type { ComponentType, ReactNode } from 'react';
import type { LucideProps } from 'lucide-react';

/** Centred, designed empty state: icon, title, explanation and an optional action. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: ComponentType<LucideProps>;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      <span
        aria-hidden
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-paper text-forest"
      >
        <Icon size={22} strokeWidth={1.5} />
      </span>
      <h2 className="text-[1.375rem]">{title}</h2>
      <p className="mt-2 max-w-md text-stone">{body}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Page heading block with an editorial eyebrow, title and lead paragraph. */
export function PageHeading({
  eyebrow,
  title,
  lead,
  actions,
}: {
  eyebrow?: string;
  title: string;
  lead?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 border-b border-line pb-6">
      {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <h1>{title}</h1>
          {lead ? <p className="t-lead mt-3 text-stone">{lead}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}

/** Inline notice when a section is unavailable or the user lacks permission. */
export function Notice({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'success';
  title?: string;
  children?: ReactNode;
}) {
  const toneClass =
    tone === 'danger' ? 'alert-danger' : tone === 'success' ? 'alert-success' : tone === 'warn' ? 'alert-warn' : 'alert-info';
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`alert ${toneClass}`}>
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div className="text-ink">{children}</div> : null}
    </div>
  );
}
