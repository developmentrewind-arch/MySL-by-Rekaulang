import type { ReactNode } from 'react';
import { X } from 'lucide-react';

interface SheetModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  headerSlot?: ReactNode;
}

export function SheetModal({ title, onClose, children, headerSlot }: SheetModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Panel'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[86vh] flex flex-col rounded-t-[20px] sm:rounded-[18px] bg-[#1C1C1E] text-white border-t sm:border border-[#38383A] shadow-2xl animate-sheet-in overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex flex-col px-5 pt-2.5 pb-2 border-b border-[#38383A]/70">
          <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-[#48484A] sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            {headerSlot ? (
              <div className="flex-1 min-w-0">{headerSlot}</div>
            ) : (
              <h2 className="text-[19px] font-semibold tracking-tight text-white truncate">
                {title}
              </h2>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-[#8E8E93] hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pt-2 pb-8">{children}</div>
      </div>
    </div>
  );
}

export function SheetSection({ title }: { title: string }) {
  return (
    <div className="pt-5 pb-1.5 text-[13px] font-semibold text-[#8E8E93]">
      {title}
    </div>
  );
}

export function SheetNote({ children }: { children: ReactNode }) {
  return <p className="py-1.5 text-[13px] leading-relaxed text-[#8E8E93]">{children}</p>;
}

interface SheetItemProps {
  title: string;
  value?: string;
  sub?: string;
  destructive?: boolean;
  onClick: () => void;
  rightAction?: ReactNode;
}

export function SheetItem({
  title,
  value,
  sub,
  destructive,
  onClick,
  rightAction,
}: SheetItemProps) {
  return (
    <div className="flex items-center gap-2 border-b border-[#38383A]/45 last:border-b-0">
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-[52px] flex-1 min-w-0 items-center justify-between gap-3 py-2 text-left hover:opacity-80 active:opacity-60 transition-opacity cursor-pointer"
      >
        <div className="min-w-0 flex-1">
          <div
            className={`text-[15.5px] leading-snug truncate ${
              destructive ? 'text-[#FF453A]' : 'text-white'
            }`}
          >
            {title}
          </div>
          {sub && (
            <div className="mt-0.5 text-[12.5px] leading-snug text-[#8E8E93] line-clamp-2">
              {sub}
            </div>
          )}
        </div>
        {value && (
          <span className="shrink-0 max-w-[44%] truncate text-[14px] text-[#8E8E93] tabular-nums">
            {value}
          </span>
        )}
      </button>
      {rightAction && <div className="shrink-0">{rightAction}</div>}
    </div>
  );
}

interface SheetToggleProps {
  title: string;
  sub?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  onEdit?: () => void;
}

export function SheetToggle({ title, sub, checked, onChange, onEdit }: SheetToggleProps) {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 py-2 border-b border-[#38383A]/45 last:border-b-0">
      <button
        type="button"
        onClick={() => (onEdit ? onEdit() : onChange(!checked))}
        className="min-w-0 flex-1 text-left cursor-pointer"
      >
        <div className="text-[15.5px] leading-snug text-white">{title}</div>
        {sub && (
          <div className="mt-0.5 text-[12.5px] leading-snug text-[#8E8E93]">{sub}</div>
        )}
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
          checked ? 'bg-[#0A84FF]' : 'bg-[#39393D]'
        }`}
      >
        <span
          className={`inline-block h-[27px] w-[27px] rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </div>
  );
}
