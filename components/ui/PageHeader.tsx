import type { ReactNode } from 'react';

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
};

export function PageHeader({ eyebrow, title, subtitle, actions }: PageHeaderProps) {
  return (
    <div className="page-heading mb-5 flex min-w-0 flex-col gap-3 sm:mb-6 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand-600">{eyebrow}</p>
        ) : null}
        <h1 className="mt-1.5 font-sans text-xl font-semibold tracking-tight text-stone-900 sm:text-2xl">{title}</h1>
        {subtitle ? <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-stone-600">{subtitle}</p> : null}
      </div>
      {actions ? <div className="page-heading-actions flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto md:shrink-0 md:justify-end">{actions}</div> : null}
    </div>
  );
}

