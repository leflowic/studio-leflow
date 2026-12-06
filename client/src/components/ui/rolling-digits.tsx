import { useRef } from "react";

// Odometer text (owner, 2026-12-06): when a live value changes (coin balance,
// a countdown), each digit that changed rolls to its new value, like a
// mechanical counter. Only real changes move: the first render is static and
// unchanged digits stay still. Direction follows the value: a growing number
// rolls up, a countdown rolls down. CSS: .odo-* in index.css.
//
// Non-digit characters (":", "h", " ", "SC"...) render as plain text. Use a
// tabular font (font-mono or tabular-nums) so the width never jumps.

// each slot keeps the direction of its own last roll: a shared class would
// restart finished animations on other digits whenever the direction flips
type Slot = { cur: string; prev: string | null; n: number; d: "up" | "down" };

const digitsValue = (s: string) => Number(s.replace(/\D/g, "") || 0);

export function RollingDigits({ value, direction, className }: {
  value: string | number;
  /** Force a direction; by default up when the number grows, down when it shrinks. */
  direction?: "up" | "down";
  className?: string;
}) {
  const text = String(value);
  const state = useRef<{ text: string; slots: Slot[] } | null>(null);

  if (!state.current) {
    state.current = { text, slots: [...text].map(c => ({ cur: c, prev: null, n: 0, d: "up" as const })) };
  } else if (state.current.text !== text) {
    const old = state.current;
    const dir = direction ?? (digitsValue(text) >= digitsValue(old.text) ? "up" : "down");
    // align from the right, so 99 -> 100 keeps the units column in place
    const offset = text.length - old.text.length;
    const slots = [...text].map((c, i) => {
      const before = old.slots[i - offset];
      if (!before) return { cur: c, prev: null, n: 0, d: dir };
      return before.cur === c ? before : { cur: c, prev: before.cur, n: before.n + 1, d: dir };
    });
    state.current = { text, slots };
  }

  const { slots } = state.current;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="odo">
        {slots.map((s, i) =>
          /\d/.test(s.cur) || (s.prev && /\d/.test(s.prev)) ? (
            <span key={i} className={`odo-slot odo-${s.d}`}>
              {s.n > 0 && s.prev !== null && <span key={`o${s.n}`} className="odo-out">{s.prev}</span>}
              <span key={`i${s.n}`} className={s.n > 0 ? "odo-in" : undefined}>{s.cur}</span>
            </span>
          ) : (
            <span key={i}>{s.cur}</span>
          ),
        )}
      </span>
    </span>
  );
}
