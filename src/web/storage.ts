import { uuid } from "./util";

const ANON_KEY = "_aid";
const OPTOUT_KEY = "_track_optout";
const QUEUE_KEY = "_track_queue";
const QUEUE_MAX = 200;

export function getAnonymousId(): string {
  try {
    let id = localStorage.getItem(ANON_KEY);
    if (!id) {
      id = uuid();
      localStorage.setItem(ANON_KEY, id);
    }
    return id;
  } catch {
    return uuid();
  }
}

export function isOptedOut(): boolean {
  try {
    return localStorage.getItem(OPTOUT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setOptOut(v: boolean): void {
  try {
    if (v) localStorage.setItem(OPTOUT_KEY, "1");
    else localStorage.removeItem(OPTOUT_KEY);
  } catch {
    /* noop */
  }
}

export function loadQueue<T>(): T[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveQueue<T>(items: T[]): void {
  try {
    const trimmed = items.length > QUEUE_MAX ? items.slice(items.length - QUEUE_MAX) : items;
    localStorage.setItem(QUEUE_KEY, JSON.stringify(trimmed));
  } catch {
    /* quota — drop silently */
  }
}

export function clearQueue(): void {
  try {
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    /* noop */
  }
}
