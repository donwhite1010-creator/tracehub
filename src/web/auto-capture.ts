type PageViewHandler = (data: { from?: string; to: string }) => void;
type LeaveHandler = () => void;
type ClickHandler = (eventName: string, props: Record<string, string>) => void;

let installed = false;

export interface AutoCaptureHandlers {
  onPageView: PageViewHandler;
  onPageLeave: LeaveHandler;
  onClick: ClickHandler;
}

export function installAutoCapture(h: AutoCaptureHandlers): () => void {
  if (typeof window === "undefined" || installed) return () => undefined;
  installed = true;

  let lastPath = location.pathname + location.search;

  const firePageView = (to: string) => {
    const from = lastPath;
    lastPath = to;
    h.onPageView({ from, to });
  };

  // Monkey-patch history API to catch SPA navigations.
  const origPush = history.pushState;
  const origReplace = history.replaceState;
  history.pushState = function (...args) {
    const ret = origPush.apply(this, args as Parameters<typeof history.pushState>);
    queueMicrotask(() => firePageView(location.pathname + location.search));
    return ret;
  };
  history.replaceState = function (...args) {
    const ret = origReplace.apply(this, args as Parameters<typeof history.replaceState>);
    queueMicrotask(() => firePageView(location.pathname + location.search));
    return ret;
  };
  const onPop = () => firePageView(location.pathname + location.search);
  window.addEventListener("popstate", onPop);

  // Initial page view
  firePageView(lastPath);

  const onVisibility = () => {
    if (document.visibilityState === "hidden") h.onPageLeave();
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", h.onPageLeave);

  const onClick = (ev: MouseEvent) => {
    const target = ev.target as Element | null;
    if (!target || typeof target.closest !== "function") return;
    const el = target.closest<HTMLElement>("[data-track]");
    if (!el) return;
    const eventName = el.dataset.track || "click";
    const props: Record<string, string> = {};
    for (const key of Object.keys(el.dataset)) {
      if (key === "track") continue;
      if (!key.startsWith("track")) continue;
      const propKey = key.slice(5).replace(/^[A-Z]/, (c) => c.toLowerCase());
      const value = el.dataset[key];
      if (value !== undefined) props[propKey] = value;
    }
    h.onClick(eventName, props);
  };
  document.addEventListener("click", onClick, true);

  return () => {
    history.pushState = origPush;
    history.replaceState = origReplace;
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", h.onPageLeave);
    document.removeEventListener("click", onClick, true);
    installed = false;
  };
}
