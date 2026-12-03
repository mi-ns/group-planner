// The run ID is only a selector. The server also requires this browser's HttpOnly cookie.
const storageKey = "planner.demo.tab";
const handoffKey = "planner.demo.navigation";
const tabFormat = /^[a-f0-9]{32}$/;
let activeTab: string | undefined;

export function isDemoTab(value: string | null | undefined): value is string {
  return typeof value === "string" && tabFormat.test(value);
}

export function withDemoTab(path: string, tabId: string | null | undefined = activeTab): string {
  if (!path.startsWith("/demo/api/") || !isDemoTab(tabId)) return path;
  const url = new URL(path, "https://planner.invalid");
  if (url.origin !== "https://planner.invalid" || !url.pathname.startsWith("/demo/api/")) return path;
  url.searchParams.set("tab", tabId);
  return url.pathname + url.search + url.hash;
}

// A home CTA can be reached through Next's client navigation while the demo's
// previous click listener is still installed on this same document.
export function resetDemoTabForEntry() {
  activeTab = undefined;
  try {
    sessionStorage.removeItem(storageKey);
    sessionStorage.removeItem(handoffKey);
  } catch {
    // The destination shows its storage-permission message if storage is blocked.
  }
}

export function startDemoTab(): string {
  if (activeTab) return activeTab;
  const saved = sessionStorage.getItem(storageKey);
  const destination = sessionStorage.getItem(handoffKey);
  sessionStorage.removeItem(handoffKey);
  const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const resume = navigation?.type === "reload" || navigation?.type === "back_forward" ||
    destination === window.location.pathname + window.location.search;
  const tab = resume && isDemoTab(saved) ? saved :
    Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(storageKey, tab);
  activeTab = tab;

  // Only an ordinary same-tab link within the demo hands off this run. A home
  // CTA, bookmark or fresh tab starts from the source even when cookies coincide.
  window.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const to = new URL(link.href);
    if (!link.hasAttribute("data-demo-start") && /^\/demo(?:\/|$)/.test(location.pathname) &&
        to.origin === location.origin && /^\/demo(?:\/(?:calendar|activity|analysis|achievements|watch-link))?\/?$/.test(to.pathname) &&
        (to.pathname !== location.pathname || to.search !== location.search || !to.hash)) {
      sessionStorage.setItem(handoffKey, to.pathname + to.search);
    } else {
      sessionStorage.removeItem(handoffKey);
    }
  });
  window.addEventListener("pageshow", event => {
    // Browser Back can revive a document frozen before a newer visit.
    if (event.persisted && sessionStorage.getItem(storageKey) !== tab) window.location.reload();
  });
  return tab;
}
