import type { ReactNode } from "react";

interface TeamFlagProps {
  code: string;
  countryCode?: string | null;
}

function renderFlagContent(key: string): ReactNode | null {
  switch (key) {
    case "IND":
      return (
        <>
          <rect width="20" height="4.67" fill="#FF9933" />
          <rect y="4.67" width="20" height="4.67" fill="#FFFFFF" />
          <rect y="9.33" width="20" height="4.67" fill="#138808" />
          <circle cx="10" cy="7" r="1.7" fill="none" stroke="#000080" strokeWidth="0.7" />
        </>
      );
    case "AUS":
      return (
        <>
          <rect width="20" height="14" fill="#012169" />
          <path d="M0 0L9 6M9 0L0 6" stroke="#FFFFFF" strokeWidth="1.2" />
          <path d="M4.5 0V6M0 3H9" stroke="#FFFFFF" strokeWidth="1.8" />
          <path d="M4.5 0V6M0 3H9" stroke="#E4002B" strokeWidth="1" />
          <circle cx="4.5" cy="10.2" r="1.2" fill="#FFFFFF" />
          <circle cx="14.5" cy="3.5" r="0.8" fill="#FFFFFF" />
          <circle cx="16.5" cy="6.5" r="0.8" fill="#FFFFFF" />
          <circle cx="13" cy="7.5" r="0.8" fill="#FFFFFF" />
          <circle cx="15" cy="10.5" r="0.9" fill="#FFFFFF" />
        </>
      );
    case "ENG":
      return (
        <>
          <rect width="20" height="14" fill="#FFFFFF" />
          <path d="M10 0V14M0 7H20" stroke="#CE1124" strokeWidth="2.8" />
        </>
      );
    case "PAK":
      return (
        <>
          <rect width="20" height="14" fill="#01411C" />
          <rect width="5" height="14" fill="#FFFFFF" />
          <circle cx="13" cy="7" r="3.4" fill="#FFFFFF" />
          <circle cx="14" cy="6.3" r="2.7" fill="#01411C" />
          <circle cx="14.8" cy="5.5" r="0.9" fill="#FFFFFF" />
        </>
      );
    case "NZ":
      return (
        <>
          <rect width="20" height="14" fill="#00247D" />
          <path d="M0 0L9 6M9 0L0 6" stroke="#FFFFFF" strokeWidth="1.2" />
          <path d="M4.5 0V6M0 3H9" stroke="#FFFFFF" strokeWidth="1.8" />
          <path d="M4.5 0V6M0 3H9" stroke="#CC142B" strokeWidth="1" />
          <circle cx="15" cy="3.2" r="0.9" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.4" />
          <circle cx="17" cy="6.5" r="0.9" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.4" />
          <circle cx="13" cy="7" r="0.9" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.4" />
          <circle cx="15" cy="10.8" r="0.9" fill="#CC142B" stroke="#FFFFFF" strokeWidth="0.4" />
        </>
      );
    case "SA":
      return (
        <>
          <rect width="20" height="7" fill="#E03C31" />
          <rect y="7" width="20" height="7" fill="#001489" />
          <path d="M0 0L9 7L0 14" fill="#000000" />
          <path d="M0 0L9.5 7H20M0 14L9.5 7" fill="none" stroke="#FFFFFF" strokeWidth="3.2" />
          <path d="M0 0L9.5 7H20M0 14L9.5 7" fill="none" stroke="#007749" strokeWidth="2.1" />
          <path d="M0 2.2L6.2 7L0 11.8" fill="none" stroke="#FFB81C" strokeWidth="1" />
        </>
      );
    case "SL":
      return (
        <>
          <rect width="20" height="14" fill="#FFBE29" />
          <rect x="1.5" y="1.5" width="3" height="11" fill="#00534E" />
          <rect x="4.5" y="1.5" width="3" height="11" fill="#EB7400" />
          <rect x="8.5" y="1.5" width="10" height="11" fill="#8D153A" />
          <circle cx="13.5" cy="7" r="2.2" fill="#FFBE29" />
        </>
      );
    case "BAN":
      return (
        <>
          <rect width="20" height="14" fill="#006A4E" />
          <circle cx="9" cy="7" r="3.8" fill="#F42A41" />
        </>
      );
    case "WI":
      return (
        <>
          <rect width="20" height="14" fill="#7B0041" />
          <circle cx="10" cy="7" r="3.2" fill="#FDB913" />
          <path d="M10 4.5V9.5M8 7H12" stroke="#7B0041" strokeWidth="1" />
        </>
      );
    case "AFG":
      return (
        <>
          <rect width="6.67" height="14" fill="#000000" />
          <rect x="6.67" width="6.67" height="14" fill="#D32011" />
          <rect x="13.33" width="6.67" height="14" fill="#007A36" />
          <circle cx="10" cy="7" r="2" fill="none" stroke="#FFFFFF" strokeWidth="0.9" />
        </>
      );
    case "IRE":
      return (
        <>
          <rect width="6.67" height="14" fill="#169B62" />
          <rect x="6.67" width="6.67" height="14" fill="#FFFFFF" />
          <rect x="13.33" width="6.67" height="14" fill="#FF883E" />
        </>
      );
    case "ZIM":
      return (
        <>
          <rect width="20" height="2" fill="#006400" />
          <rect y="2" width="20" height="2" fill="#FFD200" />
          <rect y="4" width="20" height="2" fill="#D40000" />
          <rect y="6" width="20" height="2" fill="#000000" />
          <rect y="8" width="20" height="2" fill="#D40000" />
          <rect y="10" width="20" height="2" fill="#FFD200" />
          <rect y="12" width="20" height="2" fill="#006400" />
          <polygon points="0,0 8.5,7 0,14" fill="#FFFFFF" stroke="#000000" strokeWidth="0.6" />
          <circle cx="3" cy="7" r="1.4" fill="#D40000" />
        </>
      );
    default:
      return null;
  }
}

export function TeamFlag({ code, countryCode }: TeamFlagProps) {
  const key = (countryCode || code).trim().toUpperCase();
  const content = renderFlagContent(key);
  if (!content) return null;

  return (
    <svg
      className="team-flag"
      viewBox="0 0 20 14"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={`flag-clip-${key}`}>
          <rect width="20" height="14" rx="2" />
        </clipPath>
      </defs>
      <g clipPath={`url(#flag-clip-${key})`}>{content}</g>
    </svg>
  );
}
