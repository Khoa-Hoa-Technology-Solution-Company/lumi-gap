import { useRef } from "react";

/**
 * A ref that always holds the value from the latest render. An effect that must call the newest version of a
 * callback (or read the newest value) without re-running whenever its identity changes reads `ref.current`
 * instead of listing the callback as a dependency. Only read it in effects and event handlers, not during render.
 */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
