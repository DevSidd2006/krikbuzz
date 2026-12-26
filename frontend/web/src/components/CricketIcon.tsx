export type CricketIconName =
  | "bat"
  | "ball"
  | "stumps"
  | "wicket"
  | "four"
  | "six"
  | "trophy"
  | "toss"
  | "over"
  | "lock"
  | "extras"
  | "pin"
  | "helmet";

interface CricketIconProps {
  name: CricketIconName;
  size?: number;
  className?: string;
  filled?: boolean;
}

const OVER_DOTS: ReadonlyArray<readonly [number, number]> = [
  [12, 5],
  [18.06, 8.5],
  [18.06, 15.5],
  [12, 19],
  [5.94, 15.5],
  [5.94, 8.5]
];

export function CricketIcon({ name, size = 16, className, filled = false }: CricketIconProps) {
  const showDetail = size >= 18;
  const classes = className ? `cricket-icon ${className}` : "cricket-icon";

  return (
    <svg
      className={classes}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === "bat" && (
        <g transform="rotate(45 12 12)">
          <line x1="12" y1="2.5" x2="12" y2="8.5" />
          <line x1="10.4" y1="2.5" x2="13.6" y2="2.5" />
          <path d="M9.6 8.5h4.8l1 1.4v10a1.6 1.6 0 0 1-1.6 1.6h-3.6A1.6 1.6 0 0 1 8.6 19.9v-10Z" />
          {showDetail && <line x1="12" y1="10.5" x2="12" y2="18.5" strokeWidth={1.3} opacity={0.65} />}
        </g>
      )}

      {name === "ball" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <g transform="rotate(-38 12 12)">
            {showDetail ? (
              <>
                <path d="M10.4 3.4c.7 5.7.7 11.5 0 17.2" strokeDasharray="2.2 2" strokeWidth={1.4} />
                <path d="M13.6 3.4c-.7 5.7-.7 11.5 0 17.2" strokeDasharray="2.2 2" strokeWidth={1.4} />
              </>
            ) : (
              <path d="M12 3.3c1.2 5.8 1.2 11.6 0 17.4" strokeDasharray="2.5 2.2" strokeWidth={1.6} />
            )}
          </g>
        </>
      )}

      {name === "stumps" && (
        <>
          <line x1="7" y1="6.5" x2="7" y2="20" />
          <line x1="12" y1="6.5" x2="12" y2="20" />
          <line x1="17" y1="6.5" x2="17" y2="20" />
          <line x1="6.2" y1="4.5" x2="10.8" y2="4.5" />
          <line x1="13.2" y1="4.5" x2="17.8" y2="4.5" />
        </>
      )}

      {name === "wicket" && (
        <>
          <line x1="6.5" y1="7" x2="6.5" y2="20" />
          <line x1="11.5" y1="7" x2="11.5" y2="20" />
          <line x1="16" y1="20" x2="20.2" y2="7.5" />
          <line x1="5.8" y1="5" x2="10.3" y2="5" />
          <line x1="13.5" y1="4.6" x2="17.8" y2="3" />
        </>
      )}

      {name === "four" && (
        <>
          <line x1="3" y1="19" x2="21" y2="19" />
          <line x1="4" y1="14.5" x2="12.5" y2="14.5" />
          <line x1="6.5" y1="11" x2="11" y2="11" strokeWidth={1.5} opacity={0.75} />
          <circle cx="17.2" cy="14.5" r="2.2" fill="currentColor" stroke="none" />
        </>
      )}

      {name === "six" && (
        <>
          <path d="M4 17C6.8 6.2 13.5 4.4 18.8 7.8" />
          <circle cx="19.6" cy="8.6" r="2.1" fill="currentColor" stroke="none" />
          <path d="M12.5 19.5c2.2-2.6 5.3-4 8.5-4.3" />
          <line x1="3" y1="19.5" x2="9.5" y2="19.5" opacity={0.7} />
        </>
      )}

      {name === "trophy" && (
        <>
          <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
          <path d="M8 6H5.5a2 2 0 0 0 0 4H8" />
          <path d="M16 6h2.5a2 2 0 0 1 0 4H16" />
          <line x1="12" y1="13" x2="12" y2="17" />
          <line x1="9.5" y1="17" x2="14.5" y2="17" />
          <line x1="8" y1="20" x2="16" y2="20" />
        </>
      )}

      {name === "toss" && (
        <>
          <circle cx="10.2" cy="13.8" r="7.2" />
          <circle cx="10.2" cy="13.8" r="4.3" strokeWidth={1.4} opacity={0.75} />
          <path d="M14.2 3.8a7.8 7.8 0 0 1 6.2 4.4" />
          <path d="M18.1 8.4l2.3-.2-.7-2.2" />
        </>
      )}

      {name === "over" &&
        OVER_DOTS.map(([cx, cy], idx) => (
          <circle key={idx} cx={cx} cy={cy} r={1.85} fill="currentColor" stroke="none" />
        ))}

      {name === "lock" && (
        <>
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </>
      )}

      {name === "extras" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8" x2="12" y2="16" />
          <line x1="8" y1="12" x2="16" y2="12" />
        </>
      )}

      {name === "pin" && (
        <path
          d="M12 3.6l2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.6Z"
          fill={filled ? "currentColor" : "none"}
        />
      )}

      {name === "helmet" && (
        <>
          <path d="M4.5 13.5a7 7 0 0 1 13.2-3.2H14a2.8 2.8 0 0 0-2.8 2.8v4.4H6.5a2 2 0 0 1-2-2v-2Z" />
          <line x1="17.7" y1="10.3" x2="20.8" y2="11.4" />
          <line x1="11.2" y1="13.8" x2="19.6" y2="13.8" strokeWidth={1.5} />
          <line x1="11.2" y1="16.8" x2="18.6" y2="16.8" strokeWidth={1.5} />
        </>
      )}
    </svg>
  );
}
