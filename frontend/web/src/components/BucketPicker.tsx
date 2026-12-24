import type { PredictionBucket } from "../lib/types";

const BUCKETS: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

interface BucketPickerProps {
  label: string;
  value: PredictionBucket;
  onChange: (bucket: PredictionBucket) => void;
  distribution?: Record<PredictionBucket, number>;
  disabled?: boolean;
}

export function BucketPicker({ label, value, onChange, distribution, disabled }: BucketPickerProps) {
  return (
    <div className="bucket-row" role="radiogroup" aria-label={label}>
      {BUCKETS.map((bucket) => {
        const selected = value === bucket;
        const pct = distribution ? distribution[bucket] : null;
        return (
          <button
            key={bucket}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            className={`bucket-opt${selected ? " selected" : ""}`}
            onClick={() => onChange(bucket)}
          >
            <span className="bucket-range">{bucket === "11+" ? "11+" : bucket.replace("-", "–")}</span>
            <span className="bucket-sub">{pct !== null ? `${pct}%` : "Runs"}</span>
          </button>
        );
      })}
    </div>
  );
}
