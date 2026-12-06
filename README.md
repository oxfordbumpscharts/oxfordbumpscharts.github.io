# Oxford Bumps Charts

Printable bumps charts for Oxford's Summer Eights and Torpids, at <https://oxfordbumpscharts.github.io/>.
Choose an event, a range of years and some clubs or crews, and download a chart, ready to print, with those crews highlighted in their club colours.

This is a work in progress: the site, the data pipeline and the chart tool are not built yet.

## Running it locally

The site is built with [MkDocs](https://www.mkdocs.org/) and the [Material](https://squidfunk.github.io/mkdocs-material/) theme.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/mkdocs serve                            # http://127.0.0.1:8000, rebuilds on save
.venv/bin/mkdocs build --strict                   # as CI will build it
```

## The data

All results come from [Anu Dudhia's Oxford bumps charts](https://eodg.atm.ox.ac.uk/user/dudhia/rowing/bumps/), and are used with Anu's permission.
Anu reconstructed them from the OURCs data files (from about 1995), the bumps charts printed in The Times (1900 to 1995), and W.E. Sherwood's *Oxford Rowing* (before 1900).

The repository will hold the data in three places:

| Folder | Contents |
| :- | :- |
| `raw/` | Anu's per-crew data files, exactly as downloaded |
| `curated/` | What the raw files don't record: clubs' names and colours, cancelled years, division sizes, and corrections |
| `docs/data/` | The data the chart tool loads, generated from the two folders above |

## Licences

The code and the rest of this repository are released under the MIT licence (`LICENSE`), with two exceptions:

- **The data** in `raw/`, `curated/` and `docs/data/` is not covered by the MIT licence.
  It is derived from Anu Dudhia's compilation and is not yet licensed for reuse; a licence for it will be decided later.
- **The logo** (`docs/assets/img/logo.svg`) is not covered by the MIT licence.

Third-party assets keep their own licences, beside them:

| Asset | Location | Licence |
| :- | :- | :- |
| Noto Sans and Noto Sans Mono, from [Fontsource](https://fontsource.org/) 5.3.0 | `docs/assets/fonts/` | SIL Open Font License 1.1 (`OFL.txt`) |
