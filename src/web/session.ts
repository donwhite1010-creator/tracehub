import { SESSION_IDLE_MS } from "../shared/schema";
import { uuid, nowMs } from "./util";

interface SessionState {
  id: string;
  seq: number;
  lastTouched: number;
}

let state: SessionState | null = null;

export function touchSession(): { id: string; seq: number } {
  const now = nowMs();
  if (!state || now - state.lastTouched > SESSION_IDLE_MS) {
    state = { id: uuid(), seq: 0, lastTouched: now };
  }
  state.seq += 1;
  state.lastTouched = now;
  return { id: state.id, seq: state.seq };
}

export function resetSession(): void {
  state = null;
}
