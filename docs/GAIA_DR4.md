# Gaia DR4

Gaia Data Release 4 (2 December 2026) is based on 66 months of data, where DR3 used 34: its
parallaxes are about 1.4 times, its proper motions about 2.7 times as precise. The map takes from
it the stars beyond 200 pc with parallaxes better than 1 %, the stars within 200 pc with parallaxes
better than 10 %, and the values of the stars of the other catalogues wherever it measures them more
precisely than DR3. This document describes which stars those are, how the pipeline downloads them
and how the build switches over.

**State:** since version 2.0 the stars beyond 200 pc come from DR4, since version 2.01 also the
stars within 200 pc and the Gaia values of the catalogue stars (before, all from DR3).

## Which stars

* **The selection** is DR3's: a parallax below 5.1 mas and above 90 times its error at the archive
  (`PRECISE_WHERE_DR4`), then better than 1 % after the zero point and the RUWE inflation of the
  error (`bulk.PRECISE`), as for every Gaia star of the map.
* **Visibility periods.** DR3's query also asks for at least 10 visibility periods. DR4's
  `gaia_source` gives the solutions of its other pipelines (the source environment, crowded fields,
  the non-single-star models) no visibility periods at all (0), although their observations have
  plenty. The condition therefore holds for the standard solutions only (`astrometry_origin` is
  `all_source_astrometry`); otherwise all those stars, many binaries among them, would be missing.
* **The source-environment solutions** (DR4's pipeline for close pairs, without a parallax bias, a
  RUWE or a reliability flag) count only where DR3 confirms them: their DR3 counterpart's parallax
  (from the DR3 selection, else asked for by number) agrees within 3σ, the errors inflated by the
  RUWE (`check_no_bias`). Many of them, faint sources above all, are far off with formal errors far
  below what Gaia measures at their brightness; one without a DR3 counterpart is left out.
* **Binaries with an acceleration solution.** `gaia_source` has no parallax for them; their
  astrometry comes from `nss_acceleration_astro` (the second query, `precise_acc`), their photometry
  from `gaia_source`. The orbit solutions' astrometry is in `gaia_source` itself.
* **Each star once:**
  1. *DR3 numbers.* A DR4 star keeps the number of its DR3 counterpart, so that it keeps its
     designation, its SIMBAD names, its planets and imported attributes. The counterpart is the
     nearest probable match of `dr3_neighbourhood` (closer than 60 mas, −0.25 ≤ ΔG ≤ 0.35); a DR3
     source that has split into two DR4 sources goes to the nearer one. A star without a probable
     match takes the DR3 number of a neighbour within 250 mas of about the same brightness
     (|ΔG| ≤ 0.5), or within 60 mas whatever the magnitudes, that no other DR4 star has
     (`resolve_dr3`): Gaia cannot tell two sources that close apart, and DR3 gives some sources no
     G magnitude (the archive makes none of their counterparts a probable match) or one that DR4
     measures quite differently.
  2. *Stars measured twice.* Of entries closer than 120 mas with about the same brightness and
     parallax (within 10 %), or closer than 60 mas with about the same parallax, only the better
     measured one stays (`drop_duplicates`). DR4's
     `gaia_source` lists the sources it found twice only once already (`all_source_astrometry`
     marks them as *duplicated*, with their own number as the duplicate's); this is a safety net.
  3. *No star of DR3 is lost.* A star of the DR3 selection (passing the same selection with its DR3
     values) whose number no DR4 star of the selection has is the same star as a DR4 star without
     a DR3 number within 250 mas of it (its position moved to J2017.5), of about the same brightness
     and parallax (within 60 mas: of about the same parallax), which then takes its number;
     otherwise it is kept with its DR3 values
     (`add_dr3_coverage`). So a star that DR4 measures worse, or not at all, stays on the map.
  4. *The core catalogue.* Stars the core catalogue already has (by their DR3 number) are skipped,
     and Gaia rows next to a core star without Gaia astrometry join the core to be merged with it,
     as with DR3.
* **Designations.** A star with a DR3 number is designated "Gaia DR3 …", any other one
  "Gaia DR4 …". The star card names the release its values come from: the node data mark the stars
  with DR4 values (bit 7 of the designation byte, `docs/DATA_FORMAT.md`).
* **Epoch and zero point.** DR4's positions are at J2017.5 (`ref_epoch`); `derive.positions`
  moves them to J2016.0, the epoch of the tiles. The parallax zero point is DR4's own
  `tentative_parallax_bias` (where missing, the median of the others); the stars kept from DR3
  keep DR3's zero point (Lindegren et al. 2021).
* **Within 200 pc** see the next section.

## Within 200 pc and the catalogue stars

* **The catalogue stars** — AT-HYG's Tycho-2 and Hipparcos stars with their Gaia DR3 links, the
  GCNS within 100 pc and the stars AT-HYG names by a Gaia DR3 number, at any distance — take DR4's
  values where DR4 measures the parallax more precisely: its error, inflated by the RUWE as every
  Gaia error, is smaller than DR3's (`overlay_dr4`). DR4's values are then the star's position
  (J2017.5), parallax (with DR4's bias), proper motion, photometry, RUWE and radial velocity;
  DR4's unreliable astrometry is never taken. A solution of DR4's source-environment pipeline
  (close pairs; DR4 gives them neither a parallax bias nor a RUWE nor a reliability flag) is taken
  only where it agrees with DR3's own parallax within 3σ (`NO_BIAS_SIGMA`): such solutions can be far
  off (HR 7637: 67.17 ± 0.03 mas against Hipparcos's 45.04 ± 0.99, its companion's negative). A star's DR4 counterpart is the nearest probable
  match of its DR3 number in `dr3_neighbourhood`; a DR4 source that is the probable match of
  several DR3 sources goes to the nearest (`core_dr4`). A DR3 number without a probable match
  takes its nearest DR4 neighbour within 250 mas of about the same brightness (or within 60 mas)
  that no other number has, the distance measured at J2016.0 with the DR4 source's proper motion.
* **Binaries with an acceleration solution.** DR4's `gaia_source` has no astrometry for them (the
  solution is in `nss_acceleration_astro`), and `dr3_neighbourhood` measures their distance from
  their DR3 neighbours without their proper motion, off by its motion over 1.5 years: none of them
  is a probable match there, and one that moves faster than about 170 mas a year is not even near
  its DR3 source. The pipeline measures these distances anew: for the catalogue stars with DR3's
  positions (`core_dr4`), within 200 pc by asking for the neighbours' DR3 positions (`remeasure`;
  also for the sources that have no DR3 neighbour of the rules above, for the 60 mas rule, which
  the table's rows could not apply before 2.03). (Before 2.02 such a binary within 200 pc had no
  DR3 number, nor, before 2.03, a source whose DR3 counterpart has no G magnitude: it was on the
  map twice, as the catalogue's star and as a DR4 star, and inside 20 pc it was left out as a star
  the census does not confirm.)
* **The Gaia field** reaches from 0 to 200 pc: every DR4 source with a parallax above 4.9 mas and
  measured to better than about 11 % at the archive (`NEAR_WHERE_DR4`, `NEAR_ACC_WHERE`), then the
  same rule as before (five- or six-parameter solution, better than 10 % after the bias and the
  RUWE inflation): standard solutions that DR4 does not mark unreliable, with at least 10 visibility
  periods, and the binaries' orbit and acceleration solutions. Not the solutions of the source
  environment and of crowded fields: they carry no reliability flag, and this close most of them
  are spurious (faint sources towards the Galactic Centre). A star the catalogue has already (by
  its DR3 number) is not added again.
  * *100 to 200 pc:* the field as before, now with DR4's values and with the stars DR4 measures
    better than 10 % that DR3 did not.
  * *Inside 100 pc:* the GCNS stays the list of DR3's stars; the stars that DR4 measures reliably
    and the GCNS lacks join it.
  * *Inside 20 pc:* the census decides: a star it does not confirm is left out (old catalogues'
    phantoms, second entries of census objects), unless DR4 measures it as a star the census
    lacks: to better than 5 %, moving across the sky at 2 km/s at least (a source without proper
    motion this close is an artefact), and with no census object within 5″ that may be that very
    star (one that no catalogue row stands for, or one without DR4's values;
    `merge.census_newcomers`). The census was made with Gaia EDR3: DR4 puts a few stars inside
    20 pc for the first time, binaries whose orbit solutions give their true parallaxes above all,
    and resolves a few census objects into two.
  * Each star once, as beyond 200 pc (DR3 numbers, stars measured twice); a star of the DR3 field
    that no DR4 star of the selection stands for stays with its DR3 values.
* **The 20 pc census** (Kirkpatrick et al. 2024) is a compilation of the best measurements known in
  2023: most of its parallaxes and proper motions are Gaia EDR3's (as DR3's), some DR2's, DR3's
  binary solutions or Hipparcos's; those of the brown dwarfs Gaia hardly sees come from Spitzer
  and ground-based programmes (its column `PlxPMRef`). A census object takes DR4's position,
  parallax and proper motion where DR4 measures the parallax more precisely (both errors inflated
  by the RUWE; `census20._take_gaia_dr4`): an object with a Gaia number its own DR4 star's; one
  with a parallax of its own but no Gaia number (Hipparcos, ground-based or DR2 values) those of
  the DR4 star within 3″ whose parallax agrees (of several the most precise); a parallax the census
  adopted from another object of the system (marked "*") follows that object's. Then the
  components of a tight system are placed at one common distance. Its radial velocity is DR4's,
  else the census's (Gaia DR3's).
* **Radial velocities:** DR4's, where a star takes DR4's values and DR4 has one: so many more stars
  within 200 pc move in three dimensions than with DR3.
* **The star card** names Gaia DR4 for every star whose Gaia values are DR4's, also next to its
  catalogue (*AT-HYG, Gaia DR4*).

## Download

`pipeline/galmap/sources/gaia.py`, `load_precise` and `fetch_xmatch`:

* Both queries are asked for in pieces of the `source_id` range, each checked against a count of
  its sources (the anonymous service cuts large results off without saying so). A piece with too
  many sources is halved, and so is one the archive stops at its time limit: anonymous queries
  may compute for 60 s, also asynchronous ones, and the archive answers 408. A query the archive
  says it cannot parse (400) fails after three such answers instead of being asked again for an
  hour, unless the archive has answered another piece of the same query: it has given that answer
  to valid queries while its database was failing, and the piece is then asked again.
* Three pieces are asked for at once (`GALMAP_GAIA_WORKERS`). Each piece is written to the cache
  whole or not at all, so a run that is stopped leaves no piece that looks complete.
* **Deadline.** No new piece is started after `GALMAP_DOWNLOAD_DEADLINE` (Unix time; the workflow
  sets it 4.5 hours into the job): what arrived stays in the cache, the next run goes on from
  there (`DownloadIncomplete`), and the rest of the job has time.
* **Cache files.** `gaia_dr4_precise_main.parquet` and `gaia_dr4_precise_acc.parquet` hold the two
  queries' rows, one per DR4 source (`reduce_dr4`); `gaia_dr4_precise_v2.parquet` the combined table
  the build reads (`combine_dr4`; `PRECISE_VERSION` makes an older one anew from the cached rows),
  `gaia_dr3_by_id.parquet` the DR3 values asked for by number (with the numbers asked for). Within 200 pc likewise `gaia_dr4_near_rows.parquet`,
  `gaia_dr4_near_acc_rows.parquet` and `gaia_dr4_near_v3.parquet` (`load_near`; the version in
  its name, `NEAR_VERSION`, makes an older table anew from the cached rows). The pieces are kept
  in `dr4_<query>_parts` until a query is complete. The DR3 cache stays as it is.
* **The catalogue stars' values** are asked for by their DR3 numbers, 2,000 to a query (a
  cross-match of `source_id` ranges through `dr3_neighbourhood` takes the archive longer than it
  allows, a list of numbers a few seconds): `gaia_dr4_core.parquet` holds the answers and
  `gaia_dr4_core_asked.npy` the numbers asked for, so that a new number costs only its own query;
  the pieces of an unfinished download wait in `dr4_core_parts`.
* **DR3 neighbours measured anew** (the acceleration solutions' without a probable match, and those
  of the sources without a DR3 neighbour) within 200 pc are asked for by their DR4 numbers, 2,000 to
  a query, with DR3's positions (`remeasure`), when the table within 200 pc is made.
* A build with DR4 whose download is not complete yet takes DR3 for that run, for the part that is
  missing (beyond 200 pc, within 200 pc, the catalogue stars), with a warning on the run's page, so
  that the site can always be built. While a build takes DR3 (`GAIA_RELEASE` set to
  `dr3`), `python -m galmap.prefetch` downloads DR4 last, so that it is ready for the switch back.

## Switching

* The repository variable `GAIA_RELEASE` (`dr3` or `dr4`; Settings → Secrets and variables →
  Actions → Variables) chooses the release of a run; without it the run takes the default.
* `cd pipeline && python -m galmap.sources.gaia check dr4` asks the archive's `TAP_SCHEMA` whether
  every table and column the DR4 queries read is there (exit code 0: ready, 1: something is
  missing, listed; 2: the archive does not answer).
* `python -m galmap.build --gaia-release dr4` builds with DR4 locally (or
  `GALMAP_GAIA_RELEASE=dr4`).
* After the switch, check the stats in `manifest.json` (`stats`, `params.gaiaReleaseBeyond200pc`)
  and a few known stars with `python -m galmap.verify`. To go back, set `GAIA_RELEASE` to `dr3`.

Tests: `pipeline/tests/test_gaia_dr4.py`.

## Open points

* **Photometry.** DR4's G band and its zero points differ slightly from DR3's (hence the
  asymmetric ΔG window of `probable_match`). The colour–temperature relations of the map were
  made for DR3 colours. The difference is a few hundredths of a magnitude, so it is not visible
  on the map, but it is worth a check.
* **Parallax bias.** DR4 calls it "tentative". If a recipe like Lindegren's follows, it replaces
  `normalise_dr4`'s use of the column.
* **SIMBAD** will list DR4 identifiers only some time after the release. Until then a star
  without a DR3 number has no SIMBAD names.

## Later

* **DR4's own cross-matches** with Hipparcos and Tycho-2, once the archive has them: the catalogue
  stars' counterparts would no longer go through their DR3 numbers.
* **Radial velocities beyond 200 pc:** the precise query does not ask for them yet.
* **More stars at 2 %.** With DR4 a 2 % limit would bring the site close to 1 GB, the limit of
  GitHub Pages.
