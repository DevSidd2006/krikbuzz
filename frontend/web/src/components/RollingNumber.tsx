import { useEffect, useRef, useState } from "react";

interface RollingNumberProps {
  value: string | number;
  className?: string;
}

/**
 * Animates frequently changing live score numbers (runs, wickets, overs)
 * with a vertical upward slot-roll when the value changes after mount.
 */
export function RollingNumber({ value, className }: RollingNumberProps) {
  const display = String(value);
  const prevRef = useRef<string>(display);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (prevRef.current === display) return;
    setOutgoing(prevRef.current);
    setTick((t) => t + 1);
    prevRef.current = display;

    const timer = window.setTimeout(() => {
      setOutgoing(null);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [display]);

  return (
    <span className={className ? `roll-num ${className}` : "roll-num"}>
      {outgoing !== null && (
        <span key={`out-${tick}`} className="roll-num-out" aria-hidden="true">
          {outgoing}
        </span>
      )}
      <span key={`in-${tick}`} className={tick > 0 ? "roll-num-in" : "roll-num-static"}>
        {display}
      </span>
    </span>
  );
}
