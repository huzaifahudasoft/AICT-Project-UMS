import { GraduationCap } from 'lucide-react';

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 text-white">
      <span
        className={`grid shrink-0 place-items-center rounded-xl bg-[#60e1c8] text-[#083747] ${compact ? 'size-9' : 'size-10 md:size-12 lg:size-14'}`}
      >
        <GraduationCap
          aria-hidden="true"
          strokeWidth={1.9}
          className={compact ? 'size-6' : 'size-7 md:size-8 lg:size-9'}
        />
      </span>
      <div>
        <div
          className={`font-bold tracking-tight ${compact ? 'text-xl' : 'text-lg md:text-2xl lg:text-[28px]'}`}
        >
          Campus Atlas
        </div>
        {!compact && (
          <div className="mt-1 hidden text-sm text-[#c7e0e4] md:block">
            University Management System
          </div>
        )}
      </div>
    </div>
  );
}
