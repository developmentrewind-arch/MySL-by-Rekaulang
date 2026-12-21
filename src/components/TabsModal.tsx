import { Plus, X } from 'lucide-react';
import type { TabState } from '../types';
import { hostFromUrl } from '../lib/crypto';

interface TabsModalProps {
  tabs: TabState[];
  currentTabId: string;
  onSelect: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
  onDismiss: () => void;
}

export function TabsModal({
  tabs,
  currentTabId,
  onSelect,
  onCloseTab,
  onNewTab,
  onDismiss,
}: TabsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-white animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Tab terbuka"
    >
      <div className="flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto grid max-w-5xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {tabs.map((t) => {
            const isActive = t.id === currentTabId;
            const hostName = t.url ? hostFromUrl(t.url) : '';
            const cardTitle = t.isStart
              ? t.profileId
                ? `Halaman Awal · ${t.profileLabel || 'Profil'}`
                : 'Halaman Awal'
              : t.title || hostName || 'Tab';
            const centerLabel = t.isStart
              ? t.profileId
                ? t.profileLabel || 'Profil terpisah'
                : 'Favorit'
              : hostName || t.previewHost || 'Tab';

            return (
              <div
                key={t.id}
                className={`group flex flex-col overflow-hidden rounded-[14px] bg-[#1C1C1E] transition-colors ${
                  isActive ? 'ring-[3px] ring-[#0A84FF]' : 'ring-1 ring-[#38383A]/70'
                }`}
              >
                <div className="flex h-11 items-center gap-1 pl-3 pr-1">
                  <button
                    type="button"
                    onClick={() => onSelect(t.id)}
                    className="flex-1 min-w-0 truncate text-left text-[13px] font-semibold text-white cursor-pointer"
                  >
                    {cardTitle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseTab(t.id)}
                    aria-label="Tutup tab"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-[#2C2C2E] hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className="relative flex h-44 sm:h-48 w-full flex-col items-center justify-center bg-black px-3 text-center cursor-pointer overflow-hidden"
                >
                  <span className="max-w-full truncate text-[14px] text-[#8E8E93]">
                    {centerLabel}
                  </span>
                  {!t.isStart && t.url && (
                    <span className="mt-1.5 max-w-full truncate text-[11px] text-[#636366]">
                      {t.readerMode ? 'Tampilan pembaca' : t.proxied ? 'Lewat proxy' : t.url}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="shrink-0 flex h-14 items-center justify-between border-t border-[#38383A]/70 bg-[#1C1C1E] px-2 safe-pb">
        <button
          type="button"
          onClick={onNewTab}
          aria-label="Tab baru"
          className="flex h-full min-w-[64px] items-center justify-center text-[#0A84FF] hover:opacity-80 cursor-pointer"
        >
          <Plus className="h-6 w-6" />
        </button>
        <div className="text-[16px] font-semibold text-white tabular-nums">
          {tabs.length} Tab
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="flex h-full min-w-[64px] items-center justify-center px-4 text-[16px] font-semibold text-[#0A84FF] hover:opacity-80 cursor-pointer whitespace-nowrap shrink-0"
        >
          Selesai
        </button>
      </div>
    </div>
  );
}
