# Oxford Bumps Charts

Printable bumps charts for Oxford's Summer Eights and Torpids, at <https://oxfordbumpscharts.github.io/>.
Choose an event, a range of years and some clubs or crews, and download a chart, ready to print, with those crews highlighted in their club colours.

This is a work in progress: the chart maker works, but its design and settings may still change.

## Running it locally

The site is built with [MkDocs](https://www.mkdocs.org/) and the [Material](https://squidfunk.github.io/mkdocs-material/) theme.
Its "Make a chart" page (`docs/chart.md`) is the chart maker, written in TypeScript in `app/` and bundled by esbuild into `docs/assets/app.js`, which isn't committed: build it before building or serving the site.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
npm ci --ignore-scripts
npm run build                                     # docs/assets/app.js (or: npm run watch)
.venv/bin/mkdocs serve                            # http://127.0.0.1:8000, rebuilds on save
.venv/bin/mkdocs build --strict                   # as CI builds it
```

The charts are drawn by a renderer in `app/src/`: `layout.ts` works out where everything goes, in mm on the page, and `draw.ts` turns that into shapes, with the text as outlines, using the fonts in `docs/assets/chart-fonts/`.
`svg.ts` writes the shapes as SVG and `pdf.ts` as PDF, so the two files show the same drawing.
Every chart is laid out on A3, in its orientation, and scaled to the paper, so a chart is the same on any paper, only bigger or smaller; two settings of their own make its text bigger or smaller, and its lines wider or narrower.
It runs the same in Node and the browser.

A chart's settings are one flat object, defined in `app/src/spec.ts`, and `readSpec` is the only way in: settings from a file or from the chart maker's controls are checked and put in one form before they are drawn.
Every highlighted club's colours are written in the settings in full, so a chart doesn't change when a club's colours change in `curated/clubs.yml`; the chart maker offers each club's current colours where they differ.
The settings carry a version, and a setting left out means that version's default, so from launch any change to the keys, their values or their defaults needs a new version and an upgrade step; a test keeps a frozen copy of version 1 and fails if the format changes.

The PDF is written by hand rather than with a library.
It is a standard PDF made to the rules of PDF/X-4, the print industry's standard, except for X-4's embedded CMYK profile, which is left out to keep the files small.
Greys are written as grey, so a print shop prints them with black ink alone, crisp and neutral, and club colours as sRGB.
The page is the paper size, with its trim box on the edge, and the file carries a title, dates, an ID and XMP metadata, with the chart tagged as a figure described in words.
The page around it is `app/src/web/`.

```bash
npm run typecheck
npm test                                          # Vitest, app/test/
npm run examples                                  # example charts, as mockup-*.svg and .pdf here (not committed)
```

## Automated checks

Every pull request and every push to `main` runs these, and `main` is only deployed if they pass:

- **The data:** `pipeline/build.py` rebuilds `docs/data/` from `curated/`, and fails if the data can't be used (such as two crews in one place) or doesn't match what is committed, so run it and commit the result after changing `curated/`.
  `pipeline/ourcs_check.py` then compares the OURCs orders with the data, reporting differences without failing.
- **The chart maker:** TypeScript's type-check and the Vitest tests in `app/test/`, then esbuild bundles it for the site.
- **The build:** `mkdocs build --strict`, which fails on any warning, such as a broken link.
- **Accessibility and privacy:** `tests/check_site.py` loads every page of the built site in headless Chromium and checks it against WCAG 2.2 AA with axe-core, in light and dark mode, with search and the phone menu open.
  It also checks reflow at 320 px, wider text spacing, reduced motion and visible keyboard focus, and that the site sets no cookies, stores nothing but the light or dark mode, and loads nothing from other sites apart from Plausible's script.
  Then it makes a chart with the keyboard alone, checking that focus stays on each control as it's used, downloads the chart (PDF and SVG) and the settings, and loads the settings back.
  On a phone, it checks that swiping on the settings scrolls the page, that the chart's menu button opens the site's bar, and that a setting's "i" panel opens on the screen.
- **The workflows:** zizmor audits `.github/` for security problems, on pull requests and weekly.

To run the site checks locally:

```bash
.venv/bin/pip install -r requirements-test.txt
.venv/bin/playwright install chromium             # once
npm ci --ignore-scripts                           # axe-core
.venv/bin/mkdocs build --strict
.venv/bin/python tests/check_site.py site node_modules/axe-core/axe.min.js
```

Dependabot proposes updates to the actions and to the Python and npm dependencies weekly, after a 14-day cooldown.

## The data

The results come from [Anu Dudhia's Oxford bumps charts](https://eodg.atm.ox.ac.uk/user/dudhia/rowing/bumps/), and are used with Anu's permission.
Anu reconstructed them from the OURCs data files (from about 1995), the bumps charts printed in The Times (1900 to 1995), and W.E. Sherwood's *Oxford Rowing* (before 1900).
OURCs's published start and finishing orders (2004 onwards) add division sizes from 2019, and every crew's position each day of Summer Eights 2026.
[Oxford Live Bumps](https://bumps.live/) by Christian Vaas, whose data is in [AuspeXeu/oxford-rowing](https://github.com/AuspeXeu/oxford-rowing), adds the crews missing from Anu's files from 2019 to 2025.

| Path | Contents |
| :- | :- |
| `curated/results/` | Every year's results, one file per event, gender and year: division sizes, the days or divisions that didn't race (`not_raced`), and each crew's position each day, with notes on what was corrected |
| `curated/ourcs/` | OURCs's start and finishing orders, transcribed from their PDFs and corrected, one file per event and year |
| `curated/clubs.yml` | Clubs' codes, names and colours, and the names the sources use for them |
| `curated/calendar.yml` | Years with no results, cancelled or missing, and why |
| `docs/data/` | The data the chart tool loads, built from `curated/` by `pipeline/build.py` |

The source files themselves (Anu's data files, OURCs's PDFs and bumps.live's JSON files) aren't kept; the scripts that read them expect them in `sources/`, which git ignores.
`curated/results/` was made once by `pipeline/import_anu.py` and is edited by hand from then on.
Each year, OURCs's new orders are drafted with `pipeline/ourcs_draft.py`, checked by hand, and compared with the results by `pipeline/ourcs_check.py`.

## Licences

The code and the rest of this repository are released under the MIT licence (`LICENSE`), with two exceptions:

- **The data** in `curated/` and `docs/data/` is not covered by the MIT licence.
  It is derived from Anu Dudhia's compilation, OURCs's published orders and Oxford Live Bumps, and is not yet licensed for reuse; a licence for it will be decided later.
- **The logo** (`docs/assets/img/logo.svg`) is not covered by the MIT licence.

Third-party assets keep their own licences, beside them:

| Asset | Location | Licence |
| :- | :- | :- |
| Noto Sans and Noto Sans Mono, from [Fontsource](https://fontsource.org/) 5.3.0 | `docs/assets/fonts/` | SIL Open Font License 1.1 (`OFL.txt`) |
| Noto Sans and Noto Serif, regular and bold, from the [Noto project](https://github.com/notofonts), subset to Latin, for the charts | `docs/assets/chart-fonts/` | SIL Open Font License 1.1 (`OFL.txt`) |
| The ICC's sRGB colour profile, `sRGB2014.icc`, from the [ICC](https://registry.color.org/rgb-registry/srgbprofiles), for the PDFs | `docs/assets/colour/` | The ICC's terms for its profiles (`LICENSE.txt`) |
| Two [Font Awesome Free](https://fontawesome.com) 7.1.0 icons by Fonticons, Inc. (`file-pdf` and `file-image`, regular), as Material for MkDocs ships them, for the chart maker's download buttons | `app/src/web/icons.ts` | CC BY 4.0 |
| Three [Material Design Icons](https://pictogrammers.com/library/mdi/) (`link-variant`, `tray-arrow-down`, `tray-arrow-up`), as Material for MkDocs ships them, for the chart maker's settings buttons | `app/src/web/icons.ts` | Apache License 2.0 |
| Three [Material Design Icons](https://pictogrammers.com/library/mdi/) (`plus`, `minus`, `fit-to-page-outline`), as Material for MkDocs ships them, for the chart's zoom buttons | `app/src/web/stage.ts` | Apache License 2.0 |
| A [Material Design Icon](https://pictogrammers.com/library/mdi/) (`information-outline`), as Material for MkDocs ships it, for the settings' "more about" buttons | `app/src/web/help.ts` | Apache License 2.0 |
