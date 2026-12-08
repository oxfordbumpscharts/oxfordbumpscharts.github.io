# About the data

## Where it comes from

Results on this site come from [Anu Dudhia's Oxford bumps charts](https://eodg.atm.ox.ac.uk/user/dudhia/rowing/bumps/){ target="_blank" rel="noopener" }, collected and curated by Anu, and used with permission.
Anu's site also explains where the original results come from.

Two other sources fill what Anu's data files don't have:

- The start and finishing orders published by [OURCs](https://ourcs.co.uk/racing/historical-results/){ target="_blank" rel="noopener" }, the Oxford University Rowing Clubs, give division sizes from 2019, and every crew's position each day of Summer Eights 2026.
- [Oxford Live Bumps](https://bumps.live/){ target="_blank" rel="noopener" } by Christian Vaas, whose data is published in the [oxford-rowing repository on GitHub](https://github.com/AuspeXeu/oxford-rowing){ target="_blank" rel="noopener" }, gives the crews missing from Anu's data between 2019 and 2025.

## How we use it

We copied each year's results once into our own files, one for each event and year, and correct them by hand from then on.
Each file notes what was decided for that year.
Where the sources disagree, we use Anu's results, except where they put two crews in one place.
We check every OURCs order against the results, and keep the differences as they are when OURCs's order isn't the race's result: a start order printed before late changes, or a finishing order that already includes the next year's re-inserted crews and penalties.
Where a day, or the lower divisions on a day, didn't race, we record that for the year, and every crew in those divisions is shown as not racing, except the crew at the head of the first of them, which raced as the sandwich boat.
Where racing was in half-divisions, the cut can fall in the middle of a division.
Which days and divisions raced follows the notes on Anu's year pages and Anu's table of [rainfall and Torpids](https://eodg.atm.ox.ac.uk/user/dudhia/rowing/rainfall.html){ target="_blank" rel="noopener" }, checked against which crews moved.

## The files

The data is on GitHub in two forms:

- [`curated/`](https://github.com/oxfordbumpscharts/oxfordbumpscharts.github.io/tree/main/curated){ target="_blank" rel="noopener" }: the files we edit, with a file for each event and year, its notes, and our transcriptions of OURCs's orders.
- [`docs/data/`](https://github.com/oxfordbumpscharts/oxfordbumpscharts.github.io/tree/main/docs/data){ target="_blank" rel="noopener" }: the same results as JSON, built from them, which the charts use.

In `docs/data/`, each of `eights-men.json`, `eights-women.json`, `torpids-men.json` and `torpids-women.json` lists every year in order.
A year with results gives its number of days, its division sizes from the head down, and each crew's club code, crew number, name, and position at the start and after each day (null where not known), with `flags` where a crew didn't race on a day (-1).
A year without results says whether it was `cancelled` or is `missing`, and why.
`clubs.json` gives each club's name, the names its crews have had and when, and its colours, as a highlighted crew's line shows them: the middle, edge 1, and edge 2 (the same as edge 1 unless the club needs a third colour).

The data isn't yet licensed for reuse.

## What isn't certain

- Some positions before 1891 aren't known, and are left blank.
- In some years a crew's place at the start doesn't follow its place at the end of the year before.
  Most of these are crews renumbered, so that a club's higher crew has the lower number, or crews that had to row on again; before 2004 we have nothing to check the rest against.
- In a few Torpids years (men in 1990, men and women in 1993 and 2001), only the top divisions are recorded, although more crews were entered.
- A few years have a division of unusual size in the middle of the order, as Anu's data gives them.
- Where the sources disagree on a few crews (Torpids women 2021, men 2025), we follow Anu, or bumps.live where Anu puts two crews in one place.
- Torpids men in 1904 has no division sizes.
- In Eights men 1940, no crew moved on day 4; Anu's page says one day's racing was annulled after a false start and rowed again, and it isn't clear which day the results record.

If you can correct anything here, please [open an issue on GitHub](https://github.com/oxfordbumpscharts/oxfordbumpscharts.github.io/issues){ target="_blank" rel="noopener" }.
