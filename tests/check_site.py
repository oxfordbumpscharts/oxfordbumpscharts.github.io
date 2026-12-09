"""Check the built site for accessibility and privacy problems. Run after
`mkdocs build` (CI runs it on every pull request and push):

    python tests/check_site.py site node_modules/axe-core/axe.min.js

The site is served from the build directory as
https://oxfordbumpscharts.github.io inside headless Chromium: nothing is
uploaded, no server is started, and Plausible's event requests are answered
here, so nothing is counted.

Accessibility (WCAG 2.2 AA):
  - axe-core's WCAG 2.0, 2.1 and 2.2 level A and AA rules and its best
    practices, on every page in light and dark mode, and with search and the
    phone menu open;
  - reflow: at 320 px wide nothing scrolls sideways and no text is cut off;
  - text spacing: with wider letter, word, line and paragraph spacing, the
    same;
  - reduced motion: nothing animates when less motion is asked for;
  - the keyboard: everything that takes focus can be seen, and shows it.
The chart maker, with the keyboard alone: choose an event, years, divisions
and a club's crews (focus must stay on each control as it's used), have a
title with # refused, reset a club's colours to its current ones and undo
that, download the chart (PDF and SVG) and the settings and check them, and
load the settings back.
On a phone: a swipe on the buttons or the settings scrolls the page (one on
the chart moves the chart), the site's bar opens from the chart's menu button
and closes for the site's pages, and a setting's panel opens on the screen.
Links: opening one loads its chart, fetching only its event's results; a
change writes the address once, in place (a slider dragged, once on letting
go); Copy link copies the address; a link pasted into the open page loads, and
Back and Forward step between links; a broken link shows why, over the
starting chart; a title with quotes, brackets and accents loads; and the skip
link, search and the phone menu leave the address and history alone.
Privacy: no cookies, nothing in browser storage but the light or dark mode,
and no requests to sites other than this one and the Plausible server.

Adapted from the Tamesis Regatta site's checks.
Exits non-zero if anything fails, listing each problem with its page.
"""

import json
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

SITE, AXE = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = "https://oxfordbumpscharts.github.io"
PLAUSIBLE = "plausible-oxrse.fly.dev"
ALLOWED_HOSTS = {urlparse(ORIGIN).netloc, PLAUSIBLE}
# Material keeps the light or dark mode here (its key starts with the base path).
ALLOWED_STORAGE = {"/.__palette"}
AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]
# Not pages: the theme's assets and the search index.
SKIP = ("assets/", "search/")
# Controls that show focus on something other than themselves: the light or
# dark mode switch is a hidden input whose label is ringed, and the search box
# is ringed round its form (extra.css).
FOCUS_ELSEWHERE = {"input.md-option", "input.md-search__input"}

failures = []


def fail(where, problem):
    failures.append(f"{where}: {problem}")


def pages():
    """Every page of the built site, as a path, and a missing one for 404."""
    found = []
    for index in sorted(SITE.rglob("index.html")):
        folder = index.parent.relative_to(SITE).as_posix()
        path = "/" if folder == "." else f"/{folder}/"
        if not path.lstrip("/").startswith(SKIP):
            found.append(path)
    return found + ["/no-such-page/"]


def serve(route):
    path = urlparse(route.request.url).path
    file = SITE / path.lstrip("/")
    if path.endswith("/"):
        file = file / "index.html"
    if file.is_file():
        route.fulfill(path=str(file))
    else:
        route.fulfill(status=404, path=str(SITE / "404.html"))


def context(browser, hosts, **kwargs):
    ctx = browser.new_context(**kwargs)
    ctx.route(f"{ORIGIN}/**", serve)
    ctx.route(f"https://{PLAUSIBLE}/api/event", lambda route: route.fulfill(status=202, body="ok"))
    ctx.on("request", lambda request: hosts.add(urlparse(request.url).netloc))
    return ctx


def axe(page, where):
    # Let colour changes finish first: Material fades a button's colours as it
    # takes focus, and axe would measure the contrast halfway through the fade.
    page.evaluate("""() => Promise.all(document.getAnimations()
      .filter(a => a.effect?.getComputedTiming().endTime !== Infinity)
      .map(a => a.finished.catch(() => {})))""")
    page.add_script_tag(path=str(AXE))
    violations = page.evaluate(
        """tags => axe.run(document, { runOnly: { type: 'tag', values: tags }, iframes: false })
             .then(r => r.violations.map(v => ({ id: v.id, help: v.help,
               targets: v.nodes.map(n => n.target.join(' ')) })))""",
        AXE_TAGS,
    )
    for v in violations:
        sample = ", ".join(v["targets"][:3]) + (f" and {len(v['targets']) - 3} more" if len(v["targets"]) > 3 else "")
        fail(where, f"axe {v['id']}: {v['help']} ({sample})")


def privacy(page, ctx, where):
    cookies = [c["name"] + "@" + c["domain"] for c in ctx.cookies()]
    if cookies:
        fail(where, f"sets cookies: {cookies}")
    keys = set(page.evaluate("Object.keys(localStorage).concat(Object.keys(sessionStorage))"))
    if keys - ALLOWED_STORAGE:
        fail(where, f"stores in the browser: {sorted(keys - ALLOWED_STORAGE)}")


SIDEWAYS = "() => document.documentElement.scrollWidth > window.innerWidth"

CLIPPED = """() => [...document.querySelectorAll('body *')].filter(e => {
  if (e.clientWidth <= 1 || !e.textContent.trim() || e.getClientRects().length === 0) return false;
  if (e.closest('.md-sidebar, .md-search, [hidden]')) return false;
  const s = getComputedStyle(e), hides = o => o === 'hidden' || o === 'clip';
  return (hides(s.overflowX) && e.scrollWidth > e.clientWidth + 1)
      || (hides(s.overflowY) && e.scrollHeight > e.clientHeight + 1);
}).map(e => e.tagName.toLowerCase() + ': ' + e.textContent.trim().slice(0, 40))"""

SPACING = """* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p { margin-bottom: 2em !important; }"""

FOCUSED = """() => {
  const e = document.activeElement;
  if (!e || e === document.body) return null;
  const s = getComputedStyle(e), r = e.getBoundingClientRect();
  return {
    id: e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0],
    name: (e.getAttribute('aria-label') || e.innerText || e.title || '').trim().replace(/\\s+/g, ' ').slice(0, 40),
    ring: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none'),
    seen: r.width > 0 && r.height > 0 && s.visibility !== 'hidden',
  };
}"""


def check_pages(browser, paths):
    hosts = set()
    for scheme in ["light", "dark"]:
        ctx = context(browser, hosts, viewport={"width": 1400, "height": 900}, color_scheme=scheme)
        page = ctx.new_page()
        for path in paths:
            page.goto(ORIGIN + path, wait_until="networkidle")
            axe(page, f"{path} ({scheme})")
            privacy(page, ctx, path)

        page.goto(ORIGIN + "/", wait_until="networkidle")
        page.click(".md-search__input")
        page.keyboard.type("data")
        page.wait_for_timeout(1200)
        axe(page, f"/ ({scheme}, search open)")
        ctx.close()

        ctx = context(browser, hosts, viewport={"width": 390, "height": 844}, color_scheme=scheme)
        page = ctx.new_page()
        page.goto(ORIGIN + "/", wait_until="networkidle")
        page.click("label.md-header__button[for='__drawer']")
        page.wait_for_timeout(400)
        axe(page, f"/ ({scheme}, phone menu open)")
        ctx.close()

    # Reflow, at 320 px.
    ctx = context(browser, hosts, viewport={"width": 320, "height": 640})
    page = ctx.new_page()
    for path in paths:
        page.goto(ORIGIN + path, wait_until="networkidle")
        if page.evaluate(SIDEWAYS):
            fail(path, "scrolls sideways at 320 px wide (WCAG 1.4.10)")
        for clipped in page.evaluate(CLIPPED):
            fail(path, f"text cut off at 320 px wide (WCAG 1.4.10): {clipped}")
    ctx.close()

    # Reduced motion, text spacing, and the keyboard, page by page.
    ctx = context(browser, hosts, viewport={"width": 1400, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    for path in paths:
        page.goto(ORIGIN + path, wait_until="networkidle")
        animations = page.evaluate("document.getAnimations().length")
        if animations:
            fail(path, f"{animations} animation(s) running when less motion is asked for (WCAG 2.3.3)")
        page.add_style_tag(content=SPACING)
        page.wait_for_timeout(200)
        if page.evaluate(SIDEWAYS):
            fail(path, "scrolls sideways with wider text spacing (WCAG 1.4.12)")
        for clipped in page.evaluate(CLIPPED):
            fail(path, f"text cut off with wider text spacing (WCAG 1.4.12): {clipped}")

        # The keyboard: Tab through the page until focus comes round again.
        page.goto(ORIGIN + path, wait_until="networkidle")
        seen = set()
        for _ in range(80):
            page.keyboard.press("Tab")
            f = page.evaluate(FOCUSED)
            if not f:
                continue
            key = (f["id"], f["name"])
            if key in seen:
                break
            seen.add(key)
            if f["id"] in FOCUS_ELSEWHERE:
                continue
            if not f["seen"]:
                fail(path, f"keyboard focus goes to something that cannot be seen (WCAG 2.4.7): {f['id']} '{f['name']}'")
            elif not f["ring"]:
                fail(path, f"keyboard focus not shown (WCAG 2.4.7): {f['id']} '{f['name']}'")
    ctx.close()

    for host in sorted(hosts - ALLOWED_HOSTS):
        fail("site", f"loads from another site: {host}")


NAME = """() => {
  const e = document.activeElement;
  if (!e || e === document.body) return '';
  // As screen readers name it: aria-label first, then the label, then the text.
  const label = e.getAttribute('aria-label') || (e.labels && e.labels.length ? e.labels[0].innerText : e.innerText) || '';
  return label.trim().replace(/\\s+/g, ' ');
}"""


class Stuck(Exception):
    pass


def tab_to(page, name, presses=200):
    """Press Tab until the control called `name` has focus."""
    for _ in range(presses):
        page.keyboard.press("Tab")
        if page.evaluate(NAME) == name:
            return
    raise Stuck(f"Tab never reaches '{name}'")


def still_on(page, name, after):
    """Focus should stay on a control after using it (WCAG 2.4.3)."""
    if page.evaluate(NAME) != name:
        raise Stuck(f"focus lost from '{name}' after {after}")


def open_section(page, name):
    """Open a section of the settings, as a keyboard user does: Tab to its heading, and Enter if it's closed."""
    tab_to(page, name)
    if not page.evaluate("document.activeElement.closest('details').open"):
        page.keyboard.press("Enter")
    if not page.evaluate("document.activeElement.closest('details').open"):
        raise Stuck(f"Enter doesn't open '{name}'")


def settled(page):
    """Wait for the chart to be drawn and the change announced."""
    page.wait_for_function("document.querySelector('.obc-announce').textContent.startsWith('Chart updated')")


def choose(page, key, name):
    """Press `key` to change a choice, staying on `name`, and wait for the new results to load."""
    page.evaluate("document.querySelector('.obc-announce').textContent = ''")
    page.keyboard.press(key)
    still_on(page, name, "choosing it")
    settled(page)


def check_chart_maker(browser, hosts):
    """Make a chart with the keyboard alone: choose the event, years,
    divisions and a club's crews, download the chart and the settings, and
    load the settings back into a fresh page."""
    where = "/chart/ (keyboard)"
    ctx = context(browser, hosts, viewport={"width": 1400, "height": 900}, accept_downloads=True)
    page = ctx.new_page()
    page.goto(ORIGIN + "/chart/", wait_until="networkidle")
    settled(page)
    expected = {"event": "torpids-men", "years": [2010, 2019], "divisions": [1, 3]}
    try:
        # On a big screen the site's bar is always along the foot of the window, with no menu button to open it.
        bar = page.evaluate(BAR)
        if not bar["shown"] or bar["bottom"] != bar["window"] or page.is_visible(".obc-menu"):
            fail(where, f"the site's bar isn't along the foot of the window, or the menu button shows: {bar}")

        # The chart zooms with the keyboard, and 0 shows the whole page again.
        view = "document.querySelector('.obc-paper').getAttribute('transform')"
        page.focus(".obc-canvas")
        whole = page.evaluate(view)
        page.keyboard.press("+")
        zoomed = page.evaluate(view)
        page.keyboard.press("0")
        if zoomed == whole or page.evaluate(view) != whole:
            fail(where, f"+ and 0 on the chart give {zoomed} and {page.evaluate(view)}, from {whole}")

        # More about a setting opens on Enter, and Escape closes it, back on its button.
        tab_to(page, "More about event")
        page.keyboard.press("Enter")
        shown_help = page.evaluate("[...document.querySelectorAll('.obc-help:popover-open')].map(p => p.querySelector('.obc-help-title').textContent)")
        page.keyboard.press("Escape")
        still_on(page, "More about event", "closing its panel")
        if shown_help != ["Event"] or page.evaluate("document.querySelectorAll('.obc-help:popover-open').length"):
            fail(where, f"more about the event shows {shown_help}, and doesn't close on Escape")

        tab_to(page, "Summer Eights")
        choose(page, "ArrowRight", "Torpids")
        tab_to(page, "Women")
        choose(page, "ArrowRight", "Men")
        tab_to(page, "From")
        page.keyboard.type("2010")
        still_on(page, "From", "choosing a year")
        tab_to(page, "To")
        page.keyboard.type("2019")
        still_on(page, "To", "choosing a year")
        tab_to(page, "All divisions")
        page.keyboard.press("Space")
        still_on(page, "All divisions", "unticking it")
        tab_to(page, "To division")
        page.keyboard.type("III")
        still_on(page, "To division", "choosing a division")
        open_section(page, "Clubs to highlight")
        tab_to(page, "Find a club")
        page.keyboard.type("L.M.H")
        tab_to(page, "L.M.H.")
        page.keyboard.press("Space")
        still_on(page, "L.M.H.", "ticking it")
        tab_to(page, "2nd")
        page.keyboard.press("Space")
        still_on(page, "2nd", "ticking it")
        page.evaluate("document.querySelector('.obc-announce').textContent = ''")
        settled(page)

        # A title with # is refused, saying why, and the chart keeps its title.
        open_section(page, "How it looks")
        if page.evaluate("document.querySelectorAll('.obc-section[open]').length") != 1:
            fail(where, "opening a section doesn't close the one that was open")
        tab_to(page, "Title")
        page.keyboard.type("Ours #1")
        page.keyboard.press("Enter")
        still_on(page, "Title", "a title it refuses")
        refused = page.evaluate("""() => ({
          message: document.querySelector('.obc-field .obc-error').textContent,
          drawn: document.querySelector('.obc-paper svg title')?.textContent ?? '',
        })""")
        if "# or %" not in refused["message"] or "#" in refused["drawn"]:
            fail(where, f"a title with # isn't refused: {refused}")
        page.keyboard.press("Control+A")
        page.keyboard.press("Backspace")
        page.keyboard.press("Enter")

        # A club's colours changed, then changed to its current ones and back, with the keyboard.
        open_section(page, "Clubs to highlight")
        tab_to(page, "Middle")
        page.evaluate("""() => {
          const i = document.activeElement;
          i.value = '#123456';
          i.dispatchEvent(new Event('input', { bubbles: true }));
          i.dispatchEvent(new Event('change', { bubbles: true }));
        }""")
        tab_to(page, "Reset L.M.H.'s colours")
        page.keyboard.press("Enter")
        still_on(page, "Undo resetting L.M.H.'s colours", "resetting the colours")
        middle = "document.getElementById('obc-colour-lady-middle').value"
        if page.evaluate(middle) != "#002147":
            fail(where, f"resetting L.M.H.'s colours gives {page.evaluate(middle)}")
        page.keyboard.press("Enter")
        still_on(page, "Reset L.M.H.'s colours", "undoing")
        if page.evaluate(middle) != "#123456":
            fail(where, f"undoing gives {page.evaluate(middle)}")
        page.evaluate("document.querySelector('.obc-announce').textContent = ''")
        settled(page)

        tab_to(page, "Download PDF")
        with page.expect_download() as d:
            page.keyboard.press("Enter")
        pdf = Path(d.value.path()).read_bytes()
        if (not pdf.startswith(b"%PDF-1.6") or not pdf.endswith(b"%%EOF\n")
                or d.value.suggested_filename != "torpids-men-2010-to-2019.pdf"):
            fail(where, f"the PDF download is not a whole PDF of the chart: {d.value.suggested_filename}")

        tab_to(page, "Download SVG")
        with page.expect_download() as d:
            page.keyboard.press("Enter")
        chart = Path(d.value.path()).read_text()
        if not chart.lstrip().startswith("<svg") or d.value.suggested_filename != "torpids-men-2010-to-2019.svg":
            fail(where, f"the chart download is not a Torpids chart: {d.value.suggested_filename}")

        tab_to(page, "Save settings")
        with page.expect_download() as d:
            page.keyboard.press("Enter")
        saved = Path(d.value.path())
        spec = json.loads(saved.read_text())
        got = {k: spec.get(k) for k in expected}
        colours = {"lady": {"middle": "123456", "edge1": "FEF200", "edge2": "FEF200"}}
        if (got != expected or spec.get("highlight") != {"lady": [1, 2]} or spec.get("colours") != colours
                or list(spec)[-1] != "version" or len(spec) != 16):
            fail(where, f"the saved settings are not what was chosen, in full: {spec}")

        # The chart page with clubs and colours showing.
        axe(page, where)

        # Load the settings into a fresh page.
        page.goto(ORIGIN + "/chart/", wait_until="networkidle")
        settled(page)
        tab_to(page, "Load settings")
        with page.expect_file_chooser() as chooser:
            page.keyboard.press("Space")
        chooser.value.set_files(str(saved))
        page.wait_for_function("document.querySelector('.obc-status').textContent.startsWith('Settings loaded')")
        shown = page.evaluate("""() => ({
          event: document.querySelector('input[name=obc-event]:checked').value,
          gender: document.querySelector('input[name=obc-gender]:checked').value,
          clubs: [...document.querySelectorAll('.obc-clubs > li > .obc-option input:checked')].map(i => i.labels[0].textContent),
        })""")
        if shown != {"event": "torpids", "gender": "men", "clubs": ["L.M.H."]}:
            fail(where, f"loading the settings shows {shown}")
    except (Stuck, PlaywrightError) as e:
        fail(where, str(e).splitlines()[0])
    privacy(page, ctx, where)
    ctx.close()


def swipe_up(page, cdp, x, y):
    """A finger dragged 200 px up the screen from (x, y), as the browser's own
    touch events: unlike Playwright's touch, they scroll the page."""
    cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
    for step in range(1, 11):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y - 20 * step}]})
        page.wait_for_timeout(16)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_timeout(400)


BAR = """() => {
  const bar = document.getElementById('obc-bar'), r = bar.getBoundingClientRect();
  return { open: bar.matches(':popover-open'), shown: getComputedStyle(bar).display !== 'none',
           bottom: Math.round(r.bottom), window: innerHeight };
}"""


def check_phone(browser, hosts):
    """The chart maker on a phone: a swipe on the buttons or the settings
    scrolls the page (one on the chart moves the chart); the site's bar is out
    of sight until the chart's menu button opens it over the foot of the
    screen, and its own menu button (the site's pages) closes it; and a
    setting's "i" opens its panel on the screen."""
    where = "/chart/ (phone)"
    ctx = context(browser, hosts, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)
    try:
        page.goto(ORIGIN + "/chart/", wait_until="networkidle")
        settled(page)
        starts = {
            "the chart": ".obc-canvas",
            "the buttons": ".obc-sidebar-foot",
            "a section's heading": "details.obc-section > summary",
            "a setting": "details.obc-section[open] .obc-section-body legend",
        }
        for name, selector in starts.items():
            page.evaluate("scrollTo(0, 0)")
            page.wait_for_timeout(100)
            box = page.locator(selector).first.bounding_box()
            swipe_up(page, cdp, box["x"] + box["width"] / 2, min(box["y"] + 10, 780))
            scrolled = page.evaluate("scrollY") > 0
            if scrolled != (name != "the chart"):
                fail(where, f"a swipe up from {name} {'scrolls' if scrolled else 'does not scroll'} the page")
        page.evaluate("scrollTo(0, 0)")

        if page.evaluate(BAR)["shown"]:
            fail(where, "the site's bar is in sight before it's opened")
        page.click(".obc-menu button")
        bar = page.evaluate(BAR)
        if not bar["open"] or not bar["shown"] or bar["bottom"] != bar["window"]:
            fail(where, f"the menu button doesn't open the bar at the foot of the screen: {bar}")
        axe(page, f"{where}, the bar open")
        page.keyboard.press("Escape")
        if page.evaluate(BAR)["open"]:
            fail(where, "Escape doesn't close the bar")
        page.click(".obc-menu button")
        page.click("label.md-header__button[for='__drawer']")
        page.wait_for_timeout(400)
        if page.evaluate(BAR)["open"] or not page.evaluate("document.getElementById('__drawer').checked"):
            fail(where, "the bar's menu button doesn't close the bar and open the site's pages")
        page.keyboard.press("Escape")
        page.evaluate("document.getElementById('__drawer').checked = false")

        page.locator(".obc-info").first.click()
        panel = page.evaluate("""() => {
          const r = document.querySelector('.obc-help:popover-open').getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: innerWidth, height: innerHeight };
        }""")
        if panel["left"] < 0 or panel["right"] > panel["width"] or panel["top"] < 0 or panel["bottom"] > panel["height"]:
            fail(where, f"a setting's panel opens off the screen: {panel}")
    except (Stuck, PlaywrightError) as e:
        fail(where, str(e).splitlines()[0])
    privacy(page, ctx, where)
    ctx.close()


LINK_TORPIDS = "event:torpids-men,years:!(2010,2019),highlight:(lady:!(1)),colours:(lady:(middle:'002147',edge1:FEF200)),version:1"
LINK_EIGHTS = "event:eights-men,years:!(2000,2009),version:1"
SHOWN = """() => ({
  event: document.querySelector('input[name=obc-event]:checked')?.value,
  gender: document.querySelector('input[name=obc-gender]:checked')?.value,
  title: document.querySelector('.obc-paper svg title')?.textContent ?? '',
  error: document.querySelector('.obc-actions > .obc-error')?.textContent ?? '',
})"""


def showing(page, event, gender):
    """Wait for the chart maker to show an event."""
    page.wait_for_function(
        """([e, g]) => document.querySelector('input[name=obc-event]:checked')?.value === e
             && document.querySelector('input[name=obc-gender]:checked')?.value === g
             && document.querySelector('.obc-paper svg')""",
        arg=[event, gender],
    )


def check_links(browser, hosts):
    """Settings in the page's address: opening a link, the address following
    changes (once each, without adding to history), broken links, pasted
    links, Back and Forward, Copy link, and the page's own anchors, search and
    phone menu leaving the address alone."""
    where = "/chart/ (links)"
    ctx = context(browser, hosts, viewport={"width": 1400, "height": 900},
                  permissions=["clipboard-read", "clipboard-write"])
    # Count the app's writes to the address.
    ctx.add_init_script("""(() => {
      const replace = history.replaceState.bind(history);
      window.__replaced = 0;
      history.replaceState = (...args) => { window.__replaced++; return replace(...args); };
    })()""")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e).splitlines()[0]))
    fetched = []
    page.on("request", lambda r: fetched.append(urlparse(r.url).path) if "/data/" in r.url else None)
    try:
        # Opening a link loads its chart, fetching only that event's results.
        page.goto(f"{ORIGIN}/chart/#{LINK_TORPIDS}", wait_until="networkidle")
        showing(page, "torpids", "men")
        results = sorted(p for p in fetched if not p.endswith("clubs.json"))
        if results != ["/data/torpids-men.json"]:
            fail(where, f"opening a link fetches {results}, not only its event's results")
        if page.evaluate("location.hash") != f"#{LINK_TORPIDS}":
            fail(where, f"opening a link leaves the address as {page.evaluate('location.hash')}")

        # The skip link moves focus to the content, and leaves the address and history alone.
        before = page.evaluate("[location.href, history.length]")
        page.keyboard.press("Tab")
        page.keyboard.press("Enter")
        after = page.evaluate("[location.href, history.length, document.activeElement.id]")
        if after[:2] != before or after[2] != "make-a-chart":
            fail(where, f"the skip link: address and history {before} -> {after[:2]}, focus on '{after[2]}'")

        # Changing a setting writes the address once, in place.
        replaced = page.evaluate("window.__replaced")
        open_section(page, "How it looks")
        tab_to(page, "Show vertical gridlines")
        page.keyboard.press("Space")
        page.wait_for_function("location.hash.includes('verticalGridlines:!t')")
        if page.evaluate("window.__replaced") - replaced != 1 or page.evaluate("history.length") != before[1]:
            fail(where, "changing a setting doesn't write the address exactly once, in place")

        # A slider dragged redraws as it moves, but writes the address once, on letting go.
        replaced = page.evaluate("window.__replaced")
        page.evaluate("""() => {
          const s = document.getElementById('obc-textScale');
          for (const v of ['1.05', '1.1', '1.15', '1.2', '1.25']) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }
          s.dispatchEvent(new Event('change', { bubbles: true }));
        }""")
        page.wait_for_function("location.hash.includes('textScale:1.25')")
        if page.evaluate("window.__replaced") - replaced != 1:
            fail(where, f"dragging a slider writes the address {page.evaluate('window.__replaced') - replaced} times")

        # Copy link, with the keyboard: the link to the chart as it is.
        tab_to(page, "Copy link")
        page.keyboard.press("Enter")
        page.wait_for_function("document.querySelector('.obc-status').textContent === 'Link copied.'")
        copied = page.evaluate("navigator.clipboard.readText()")
        if copied != page.evaluate("location.href"):
            fail(where, f"Copy link copies {copied}, not the chart's address")

        # A link pasted into the address bar of the open page loads it; Back and Forward step between them.
        page.evaluate(f"location.hash = {json.dumps(LINK_EIGHTS)}")
        showing(page, "eights", "men")
        page.evaluate("history.back()")
        showing(page, "torpids", "men")
        page.evaluate("history.forward()")
        showing(page, "eights", "men")
        if page.evaluate("location.hash") != f"#{LINK_EIGHTS}":
            fail(where, f"Back and Forward end at {page.evaluate('location.hash')}")
        page.goto(ORIGIN + "/", wait_until="networkidle")

        # A broken link: why, over the starting chart, with the address as it was typed.
        broken = "event:eights-men,years:!(2000,2009),highlight:(lady:!(1"
        page.goto(f"{ORIGIN}/chart/#{broken}", wait_until="networkidle")
        showing(page, "eights", "women")
        shown = page.evaluate(SHOWN)
        if "can't be used" not in shown["error"] or page.evaluate("location.hash") != f"#{broken}":
            fail(where, f"a broken link shows {shown}, address {page.evaluate('location.hash')}")

        # A link with an awkward title (quotes, brackets, &, an apostrophe and accents) loads as it says,
        # opened in a fresh page: from another page, as going from one chart link to another only
        # changes the part after the "#", so the page isn't loaded again. Wait for the title itself:
        # the starting chart is women's Eights too.
        awkward = "event:eights-women,years:!(2017,2026),title:'It!'s%20(ours):%201st%20&%202nd%20%22%C3%9Cn%C3%AF%22',version:1"
        expected = "It's (ours): 1st & 2nd \"Ünï\""
        page.goto(ORIGIN + "/", wait_until="networkidle")
        page.goto(f"{ORIGIN}/chart/#{awkward}", wait_until="networkidle")
        drawn = "document.querySelector('.obc-paper svg title')?.textContent"
        try:
            page.wait_for_function(f"t => {drawn} === t", arg=expected, timeout=10000)
        except PlaywrightError:
            fail(where, f"a link with an awkward title shows '{page.evaluate(drawn)}'")
        axe(page, where)

        # The phone menu (in the site's bar, opened by the chart's menu button) leaves the address alone.
        phone = context(browser, hosts, viewport={"width": 390, "height": 844})
        small = phone.new_page()
        small.goto(f"{ORIGIN}/chart/#{LINK_EIGHTS}", wait_until="networkidle")
        showing(small, "eights", "men")
        start = small.evaluate("location.href")
        small.click(".obc-menu button")
        small.click("label.md-header__button[for='__drawer']")
        small.wait_for_timeout(400)
        if small.evaluate("location.href") != start:
            fail(where, f"opening the phone menu changes the address to {small.evaluate('location.href')}")
        phone.close()
    except (Stuck, PlaywrightError) as e:
        fail(where, str(e).splitlines()[0])
    for e in errors:
        fail(where, f"error in the page: {e}")
    privacy(page, ctx, where)
    ctx.close()


paths = pages()
print(f"Checking {len(paths)} pages: {', '.join(paths)}")
with sync_playwright() as p:
    browser = p.chromium.launch()
    check_pages(browser, paths)
    hosts = set()
    check_chart_maker(browser, hosts)
    check_phone(browser, hosts)
    check_links(browser, hosts)
    for host in sorted(hosts - ALLOWED_HOSTS):
        fail("/chart/ (keyboard)", f"loads from another site: {host}")
    browser.close()

if failures:
    print(f"\n{len(failures)} problem(s):")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("No problems found.")
