import type { ReaderArticle } from '../types';
import { hostFromUrl } from '../lib/crypto';

interface ReaderViewProps {
  article: ReaderArticle;
  textZoom: number;
  highContrast: boolean;
  looseText: boolean;
  onExit: () => void;
}

export function ReaderView({
  article,
  textZoom,
  highContrast,
  looseText,
  onExit,
}: ReaderViewProps) {
  const fontScale = Math.max(50, Math.min(300, textZoom)) / 100;

  return (
    <div
      className="h-full w-full overflow-y-auto bg-[#111111] text-[#DDDDDD]"
      style={highContrast ? { filter: 'contrast(1.3)' } : undefined}
    >
      <div className="mx-auto max-w-[42em] px-5 py-7">
        <div className="mb-5 flex items-center justify-between gap-4 border-b border-[#38383A]/70 pb-3">
          <span className="text-[13px] text-[#8E8E93] truncate">
            Tampilan pembaca · {hostFromUrl(article.url)}
          </span>
          <button
            type="button"
            onClick={onExit}
            className="shrink-0 text-[13.5px] font-semibold text-[#0A84FF] hover:opacity-80 cursor-pointer whitespace-nowrap"
          >
            Halaman asli
          </button>
        </div>
        <h1
          className="font-sans font-bold leading-tight text-white mb-6"
          style={{ fontSize: `${Math.max(1.25, 1.65 * fontScale)}rem` }}
        >
          {article.title}
        </h1>
        <div
          className="font-serif space-y-4"
          style={{
            fontSize: `${1.15 * fontScale}rem`,
            lineHeight: looseText ? 1.85 : 1.7,
            letterSpacing: looseText ? '0.03em' : undefined,
            wordSpacing: looseText ? '0.1em' : undefined,
          }}
        >
          {article.blocks.map((block, idx) => {
            if (block.type === 'h2') {
              return (
                <h2 key={idx} className="pt-4 font-sans text-[1.25em] font-semibold text-white">
                  {block.text}
                </h2>
              );
            }
            if (block.type === 'h3') {
              return (
                <h3 key={idx} className="pt-3 font-sans text-[1.1em] font-semibold text-[#F2F2F7]">
                  {block.text}
                </h3>
              );
            }
            if (block.type === 'li') {
              return (
                <p key={idx} className="pl-5 text-[#DDDDDD]">
                  • {block.text}
                </p>
              );
            }
            if (block.type === 'img') {
              return (
                <figure key={idx} className="my-5">
                  <img
                    src={block.src}
                    alt={block.alt}
                    referrerPolicy="no-referrer"
                    className="max-w-full rounded-[10px] mx-auto"
                    loading="lazy"
                  />
                </figure>
              );
            }
            return (
              <p key={idx} className="text-[#E0E0E0]">
                {block.text}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}
