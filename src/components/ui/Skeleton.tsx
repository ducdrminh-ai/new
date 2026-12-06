import { cn } from '@/lib/cn';

export function SkeletonLine({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('fp-skeleton h-3 rounded-[4px]', className)} />;
}

export function SkeletonRow({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex items-center gap-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5',
        className,
      )}
    >
      <div className="fp-skeleton h-4 w-4 rounded-[4px] shrink-0" />
      <SkeletonLine className="w-2/5" />
      <SkeletonLine className="ml-auto w-20" />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div data-testid="loading-skeleton" className="mx-auto max-w-[960px] space-y-6 px-7 py-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-2">
          <SkeletonLine className="h-5 w-44" />
          <SkeletonLine className="h-3 w-56" />
        </div>
        <SkeletonLine className="h-6 w-32 rounded-[5px]" />
      </div>
      <div className="fp-skeleton h-10 w-full rounded-[6px]" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="space-y-3 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
          >
            <SkeletonLine className="h-3.5 w-32" />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div data-testid="list-skeleton" className="space-y-2">
      {Array.from({ length: rows }, (_, idx) => (
        <SkeletonRow key={idx} />
      ))}
    </div>
  );
}

export function InspectorSkeleton() {
  return (
    <div data-testid="inspector-skeleton" className="space-y-5 p-4">
      <div className="space-y-2">
        <SkeletonLine className="h-3 w-20" />
        <SkeletonLine className="h-4 w-36" />
      </div>
      <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
        <SkeletonLine className="h-3 w-24" />
        <SkeletonLine className="h-3 w-full" />
        <SkeletonLine className="h-3 w-4/5" />
        <SkeletonLine className="h-3 w-3/4" />
      </div>
    </div>
  );
}
