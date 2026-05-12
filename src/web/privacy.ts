import { PII_FIELD_BLACKLIST, MAX_PROPS_KEYS, MAX_PROP_VALUE_LEN } from "../shared/schema";
import type { EventProps } from "../shared/schema";

const BLACKLIST = new Set<string>(PII_FIELD_BLACKLIST as readonly string[]);

export function sanitizeProps(
  props: EventProps | undefined,
  opts: { debug?: boolean } = {},
): EventProps | undefined {
  if (!props) return props;
  const out: EventProps = {};
  let count = 0;
  for (const key of Object.keys(props)) {
    if (count >= MAX_PROPS_KEYS) {
      if (opts.debug) console.warn(`[track] dropping props beyond ${MAX_PROPS_KEYS} keys`);
      break;
    }
    const lowered = key.toLowerCase();
    if (BLACKLIST.has(lowered)) {
      if (opts.debug) console.warn(`[track] dropping PII field: ${key}`);
      continue;
    }
    let value = props[key];
    if (typeof value === "string" && value.length > MAX_PROP_VALUE_LEN) {
      value = value.slice(0, MAX_PROP_VALUE_LEN);
    }
    out[key] = value;
    count++;
  }
  return out;
}

export function respectsDNT(): boolean {
  if (typeof navigator === "undefined") return false;
  const dnt =
    navigator.doNotTrack ||
    (navigator as unknown as { msDoNotTrack?: string }).msDoNotTrack ||
    (window as unknown as { doNotTrack?: string }).doNotTrack;
  return dnt === "1" || dnt === "yes";
}

export function urlHasNotrack(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get("notrack") === "1";
  } catch {
    return false;
  }
}
