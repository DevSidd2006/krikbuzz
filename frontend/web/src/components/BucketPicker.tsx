import { useRef, type KeyboardEvent } from "react";
import type { PredictionBucket } from "../lib/types";

const BUCKETS: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];
const RANGE_LABELS: Record<PredictionBucket, string> = {
  "0-5": "0 to 5",
  "6-10": "6 to 10",
  "11+": "11 plus"
};

interface BucketPickerProps {
  label: string;
  value: PredictionBucket | null;
  onChange: (bucket: PredictionBucket) => void;
  distribution?: Record<PredictionBucket, number>;
  disabled?: boolean;
}

export function BucketPicker({ label, value, onChange, distribution, disabled }: BucketPickerProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (disabled) return;
    let nextIndex: number | null = null;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (index + 1) % BUCKETS.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (index - 1 + BUCKETS.length) % BUCKETS.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = BUCKETS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextBucket = BUCKETS[nextIndex];
    if (!nextBucket) return;
    onChange(nextBucket);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="bucket-row" role="radiogroup" aria-label={label}>
      {BUCKETS.map((bucket, index) => {
        const selected = value === bucket;
        const pct = distribution ? distribution[bucket] : null;
        const isTabStop = !disabled && (selected || (value === null && index === 0));
        return (
          <button
            key={bucket}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${RANGE_LABELS[bucket]} runs${pct !== null ? `, ${pct}% of picks` : ""}`}
            tabIndex={isTabStop ? 0 : -1}
            disabled={disabled}
            className={`bucket-opt${selected ? " selected" : ""}`}
            onClick={() => onChange(bucket)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span className="bucket-range" aria-hidden="true">
              {bucket === "11+" ? "11+" : bucket.replace("-", "–")}
            </span>
            <span className="bucket-sub" aria-hidden="true">
              {pct !== null ? `${pct}%` : "Runs"}
            </span>
          </button>
        );
      })}
    </div>
  );
}
