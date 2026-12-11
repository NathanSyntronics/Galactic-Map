# Notes for working on this repository

* **Accuracy first:** every object on the map (moons, planets, stars, galaxies, spacecraft) is shown
  as correctly as it is known. Where a more exact source exists for anything (a newer data release,
  a more precise measurement, a better catalogue), find it and use it; take each value from the
  most precise source, and say on the object's card where it comes from.
* **Versions:** every round of changes that goes live raises the version by 0.01 (1.00 -> 1.01 ->
  1.02 ...): `npm version minor --no-git-tag-version` (package.json 1.1.0 is shown as 1.01, see
  `src/version.ts`), plus an entry in `CHANGELOG.md`. One step per round of changes, not per commit.
* **Deployment:** a push to the default branch rebuilds the data and the site and deploys it to
  GitHub Pages (`.github/workflows/pages.yml`, about half an hour with a warm catalogue cache).
  Commits that change nothing on the site (docs only) may carry `[skip ci]`.
* **Checks before a push:** `npm run typecheck`, `npm test`, `npm run build`, and
  `cd pipeline && python -m pytest -q` when the pipeline changed.
* **Figures:** the documentation for people (README, `docs/`, `CHANGELOG.md`) describes behaviour
  and rules, not measured figures that depend on the settings, the data or the machine (faction
  histories, link counts, timings, memory, route results, filter results). Such figures go into
  `tools/MEASUREMENTS.md`, with the version, to trace what changes to the algorithms do. The size
  of a catalogue, or of what a version adds to the data (a catalogue's galaxies, say), may be named.
