export function RekaIcon({ size = 40 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 108 108"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="ModeSL by Reka"
      className="shrink-0 rounded-[22%]"
    >
      <defs>
        <linearGradient id="rekaBg" x1="54" y1="0" x2="54" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#3DB5FF" />
          <stop offset="1" stopColor="#0A4FE0" />
        </linearGradient>
      </defs>
      <rect width="108" height="108" fill="url(#rekaBg)" />
      {/* Cincin kompas */}
      <circle cx="54" cy="46" r="17" stroke="#FFFFFF" strokeWidth="2.4" fill="none" />
      {/* Tanda arah */}
      <path
        d="M54 31.5V34.5M54 57.5V60.5M31.5 46H34.5M73.5 46H76.5"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {/* Jarum: separuh merah dan separuh putih */}
      <path d="M63 37L56.5 48.5L51.5 43.5Z" fill="#FF3B30" />
      <path d="M45 55L51.5 43.5L56.5 48.5Z" fill="#FFFFFF" />
      <circle cx="54" cy="46" r="1.5" fill="#0A4FE0" />
      {/* Tulisan Reka */}
      <path
        d="M38 80V68H42Q45 68 45 71Q45 74 42 74H38M42 74L45 80 M47 75H53Q53 71.5 50 71.5Q47 71.5 47 75.5Q47 79.5 50 79.5Q52 79.5 53 78 M56 67V80M62 71.5L56 76M58.5 74.5L62.5 80 M70 75.5Q70 71.5 67 71.5Q64 71.5 64 75.5Q64 79.5 67 79.5Q70 79.5 70 75.5M70 71.5V80"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
