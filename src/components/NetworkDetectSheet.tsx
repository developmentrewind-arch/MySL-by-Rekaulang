import React from 'react';
import { Globe, RefreshCw, ShieldCheck } from 'lucide-react';
import { Sheet, SheetNote, SheetSection } from './Sheet';

export interface NetworkDetectResult {
  proxy: { url: string; reachable: boolean };
  internet: { online: boolean; ip?: string; location?: string; isJakarta?: boolean };
  interfaces: Array<{ name: string; address: string; subnet: string }>;
  recommendedRoute: 'PROXY' | 'DIRECT';
  detectedAt: number;
}

interface NetworkDetectSheetProps {
  open: boolean;
  scanning: boolean;
  result: NetworkDetectResult | null;
  onClose: () => void;
  onRescan: () => void;
  onEditProxy: () => void;
}

export const NetworkDetectSheet: React.FC<NetworkDetectSheetProps> = ({
  open,
  scanning,
  result,
  onClose,
  onRescan,
  onEditProxy,
}) => {
  return (
    <Sheet open={open} title="Deteksi jaringan otomatis" onClose={onClose}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="text-[12px] text-[#8E8E93]">
          {scanning
            ? 'Memindai internet dan proxy…'
            : result
              ? `Pemindaian terakhir: ${new Date(result.detectedAt).toLocaleTimeString('id-ID')}`
              : 'Ketuk Pindai untuk mendeteksi jaringan dan proxy'}
        </div>
        <button
          type="button"
          onClick={onRescan}
          disabled={scanning}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A84FF]/15 px-3 py-1.5 text-[13px] font-semibold text-[#0A84FF] hover:bg-[#0A84FF]/25 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
          <span>{scanning ? 'Memindai' : 'Pindai ulang'}</span>
        </button>
      </div>

      {/* Internet & Proxy summary */}
      <SheetSection text="Status koneksi" />
      <div className="space-y-2 pb-2">
        <div className="flex items-center justify-between rounded-[14px] bg-[#2C2C2E] px-3.5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <Globe className="w-5 h-5 text-[#0A84FF] shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-white">Internet</div>
              <div className="text-[12px] text-[#8E8E93] truncate">
                {result
                  ? result.internet.online
                    ? `${result.internet.ip || 'IP aktif'}${result.internet.location ? ` · ${result.internet.location}` : ''}`
                    : 'Tidak ada akses internet publik terdeteksi'
                  : 'Menunggu hasil pemindaian'}
              </div>
            </div>
          </div>
          <span
            className={`text-[12px] font-semibold shrink-0 ml-2 ${
              result?.internet.online ? 'text-[#30D158]' : 'text-[#8E8E93]'
            }`}
          >
            {result ? (result.internet.online ? 'Online' : 'Offline') : '—'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onEditProxy();
          }}
          className="w-full flex items-center justify-between rounded-[14px] bg-[#2C2C2E] px-3.5 py-3 text-left hover:bg-[#3A3A3C] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <ShieldCheck className="w-5 h-5 text-[#FF9F0A] shrink-0" />
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-white">Proxy</div>
              <div className="text-[12px] text-[#8E8E93] truncate font-mono">
                {result?.proxy.url || 'Ketuk untuk atur alamat proxy'}
              </div>
            </div>
          </div>
          <span
            className={`text-[12px] font-semibold shrink-0 ml-2 ${
              result?.proxy.reachable ? 'text-[#30D158]' : 'text-[#FF453A]'
            }`}
          >
            {result ? (result.proxy.reachable ? 'Aktif' : 'Mati') : '—'}
          </span>
        </button>
      </div>

      {result && result.interfaces.length > 0 ? (
        <>
          <SheetSection text="Antarmuka jaringan server" />
          {result.interfaces.map((iface) => (
            <div
              key={`${iface.name}-${iface.address}`}
              className="flex items-center justify-between py-2 text-[13px] border-b border-[#38383A]/40"
            >
              <span className="text-[#8E8E93]">{iface.name}</span>
              <span className="text-white font-mono">{iface.address}</span>
            </div>
          ))}
        </>
      ) : null}

      <SheetNote text="Rute yang disarankan otomatis didasarkan pada ketersediaan proxy saat pemindaian." />
    </Sheet>
  );
};
