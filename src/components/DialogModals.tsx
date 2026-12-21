import { useState, useEffect } from 'react';
import type { UserScript } from '../types';

interface PromptDialogProps {
  title: string;
  hint: string;
  initial?: string;
  message?: string;
  inputType?: 'text' | 'password';
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

export function PromptDialog({
  title,
  hint,
  initial = '',
  message,
  inputType = 'text',
  onConfirm,
  onCancel,
}: PromptDialogProps) {
  const [val, setVal] = useState(initial);

  useEffect(() => {
    setVal(initial);
  }, [initial]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <form
        className="w-full max-w-sm rounded-[16px] bg-[#1C1C1E] border border-[#38383A] p-5 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(val.trim());
        }}
      >
        <h3 className="text-[17px] font-semibold text-white">{title}</h3>
        {message && (
          <p className="mt-2 text-[13px] leading-relaxed text-[#8E8E93]">{message}</p>
        )}
        <input
          autoFocus
          type={inputType}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          placeholder={hint}
          className="mt-4 h-11 w-full rounded-[10px] bg-[#2C2C2E] px-3 text-[15px] text-white placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#0A84FF]"
        />
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 rounded-[10px] px-4 text-[14.5px] font-medium text-[#8E8E93] hover:text-white cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="h-10 rounded-[10px] bg-[#0A84FF] px-5 text-[14.5px] font-semibold text-white hover:bg-[#0A84FF]/90 cursor-pointer"
          >
            OK
          </button>
        </div>
      </form>
    </div>
  );
}

interface ChoiceDialogProps {
  title: string;
  options: string[];
  checkedIndex?: number;
  message?: string;
  onPick: (index: number) => void;
  onCancel: () => void;
}

export function ChoiceDialog({
  title,
  options,
  checkedIndex = -1,
  message,
  onPick,
  onCancel,
}: ChoiceDialogProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-[16px] bg-[#1C1C1E] border border-[#38383A] overflow-hidden text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3">
          <h3 className="text-[17px] font-semibold text-white">{title}</h3>
          {message && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#8E8E93] whitespace-pre-line">
              {message}
            </p>
          )}
        </div>
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-[#38383A]/50 border-t border-[#38383A]/50">
          {options.map((opt, idx) => (
            <button
              key={`${opt}-${idx}`}
              type="button"
              onClick={() => onPick(idx)}
              className="flex min-h-[48px] w-full items-center justify-between gap-3 px-5 py-3 text-left text-[15px] hover:bg-[#2C2C2E] transition-colors cursor-pointer"
            >
              <span className="text-white">{opt}</span>
              {idx === checkedIndex && (
                <span className="text-[13px] font-semibold text-[#0A84FF]">Aktif</span>
              )}
            </button>
          ))}
        </div>
        <div className="border-t border-[#38383A]/50 p-2 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 rounded-[10px] px-4 text-[14.5px] font-medium text-[#8E8E93] hover:text-white cursor-pointer"
          >
            Batal
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  destructive,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-[16px] bg-[#1C1C1E] border border-[#38383A] p-5 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[17px] font-semibold text-white">{title}</h3>
        <p className="mt-2 text-[13.5px] leading-relaxed text-[#8E8E93] whitespace-pre-line">
          {message}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 rounded-[10px] px-4 text-[14.5px] font-medium text-[#8E8E93] hover:text-white cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`h-10 rounded-[10px] px-5 text-[14.5px] font-semibold text-white cursor-pointer ${
              destructive
                ? 'bg-[#FF453A] hover:bg-[#FF453A]/90'
                : 'bg-[#0A84FF] hover:bg-[#0A84FF]/90'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ScriptEditorDialogProps {
  initial: UserScript | null;
  onSave: (script: UserScript) => void;
  onCancel: () => void;
}

export function ScriptEditorDialog({ initial, onSave, onCancel }: ScriptEditorDialogProps) {
  const [name, setName] = useState(initial?.name || '');
  const [match, setMatch] = useState(initial?.match || '*');
  const [code, setCode] = useState(initial?.code || '');
  const [atStart, setAtStart] = useState(initial?.atStart ?? false);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      onClick={onCancel}
    >
      <form
        className="w-full max-w-md max-h-[88vh] flex flex-col rounded-[16px] bg-[#1C1C1E] border border-[#38383A] p-5 text-white shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave({
            id: initial?.id || `u_${Date.now()}`,
            name: name.trim() || 'Tanpa nama',
            match: match.trim() || '*',
            code,
            enabled: initial?.enabled ?? true,
            atStart,
            builtin: false,
          });
        }}
      >
        <h3 className="text-[17px] font-semibold text-white">
          {initial ? 'Ubah ekstensi' : 'Ekstensi baru'}
        </h3>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nama ekstensi"
          className="mt-4 h-11 w-full rounded-[10px] bg-[#2C2C2E] px-3 text-[15px] text-white placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#0A84FF]"
        />
        <input
          value={match}
          onChange={(e) => setMatch(e.target.value)}
          placeholder="Situs: example.com, *.contoh.id, atau *"
          className="mt-2.5 h-11 w-full rounded-[10px] bg-[#2C2C2E] px-3 text-[14px] text-white placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#0A84FF]"
        />
        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Kode JavaScript"
          rows={7}
          spellCheck={false}
          className="mt-2.5 w-full rounded-[10px] bg-[#2C2C2E] p-3 font-mono text-[13px] text-white placeholder-[#8E8E93] outline-none focus:ring-2 focus:ring-[#0A84FF] resize-y"
        />
        <label className="mt-3 flex items-center gap-2.5 text-[14px] text-[#E5E5EA] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={atStart}
            onChange={(e) => setAtStart(e.target.checked)}
            className="h-4 w-4 accent-[#0A84FF]"
          />
          Jalankan lebih awal (saat halaman mulai tampil)
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-10 rounded-[10px] px-4 text-[14.5px] font-medium text-[#8E8E93] hover:text-white cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="h-10 rounded-[10px] bg-[#0A84FF] px-5 text-[14.5px] font-semibold text-white hover:bg-[#0A84FF]/90 cursor-pointer"
          >
            Simpan
          </button>
        </div>
      </form>
    </div>
  );
}
