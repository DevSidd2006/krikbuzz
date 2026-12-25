export function KrikbuzzLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 164 56"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id="kb-ball-clip">
          <circle cx="77" cy="27" r="22" />
        </clipPath>
      </defs>

      {/* Emerald green pill matching the reference brand mark */}
      <rect width="164" height="56" rx="8" fill="#009270" />

      {/* Left wordmark: kri */}
      <text
        x="14"
        y="38"
        fill="#ffffff"
        fontFamily="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontSize="30"
        fontWeight="800"
        fontStyle="italic"
        letterSpacing="-1"
      >
        kri
      </text>

      {/* Cricket ball */}
      <circle cx="77" cy="27" r="22" fill="#ffffff" />

      {/* Two-row curved cricket ball seam along the upper-left arc */}
      <g clipPath="url(#kb-ball-clip)" stroke="#009270" strokeLinecap="round" fill="none">
        <path
          d="M 55.5 27 A 21.5 21.5 0 0 1 78 5.5"
          strokeWidth="2"
          strokeDasharray="3.1 2.7"
        />
        <path
          d="M 59.2 29.5 A 19.5 19.5 0 0 1 80.5 9.2"
          strokeWidth="1.8"
          strokeDasharray="2.9 2.7"
        />
      </g>

      {/* Ball monogram: kb — same font size, weight, and baseline as kri/uzz */}
      <text
        x="76.5"
        y="38"
        textAnchor="middle"
        fill="#009270"
        fontFamily="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontSize="30"
        fontWeight="800"
        fontStyle="italic"
        letterSpacing="-1.6"
      >
        kb
      </text>

      {/* Right wordmark: uzz */}
      <text
        x="102"
        y="38"
        fill="#ffffff"
        fontFamily="Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontSize="30"
        fontWeight="800"
        fontStyle="italic"
        letterSpacing="-1"
      >
        uzz
      </text>
    </svg>
  );
}
