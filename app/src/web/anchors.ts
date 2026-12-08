// Links to a place on the chart page (the skip link, "Skip to content"),
// followed without changing the address, which holds the chart's settings.
//
// Following one the usual way would put "#make-a-chart" in the address, and
// add it to the browser's history; putting the settings back would then
// leave two entries the same, so the next Back would seem to do nothing.
// Instead, its target is focused and scrolled to, as the browser would.

/** Take over clicks on links to a place on this page. */
export function keepAnchorsInPage(): void {
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search || !url.hash) return;
    let id: string;
    try {
      id = decodeURIComponent(url.hash.slice(1));
    } catch {
      return;
    }
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    // Make it focusable from script only, as following the link would.
    if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }, true);
}
