# Measurements

Figures from benchmark and simulation runs, kept to trace what changes to the algorithms do. This is
not documentation: the figures depend on the settings, the data and the machine. Unless stated
otherwise they were taken in the 4-core development container, in headless Chromium with software
rendering or in Node 22, with the default settings.

## Jump network

### Link rule, on a faction region around the Sun (2110, 73,520 places)

* 1.31 (two rounds of mutual choice): the capacity links fill 79 % of all capacity (the greedy
  selection before 1.31: 83 %); 97 % of the links are those the greedy selection chose. The greedy
  rule added about 560 links beyond the capacity links (356 *nobody alone*, 201 connect).
* The connect step by its search area (1.33; 128,911 capacity links each time; at least 1,077
  links would connect what the range connects):

  | search area (ranges) | links | connect links | link radius (ranges) |
  |---|---|---|---|
  | 1.5 (1.31, 1.32) | 134,044 | 5,133 | 4 |
  | 2 | 132,588 | 3,677 | 4 |
  | 2.5 | 131,752 | 2,841 | 4 |
  | 3 (default since 1.33) | 131,234 | 2,323 | 4.5 |
  | 5 | | 1,822 | 6.5 |

  The links took 90 ms (Node, warm) at 1.5 ranges with the path search from one side and at
  3 ranges with the search from both places (1.33), 151 ms at 3 ranges from one side: 27.0 places
  visited per pair against 10.3.
* Locality (1.33, 3 ranges): parts of the region computed alone (spheres of 90–100 ly, the first
  3–15 balls) against the whole region: a few places differ up to three ranges inside the part's
  edge, none deeper (the bound is 4.5).
* A region grown ball by ball against its places computed at once: 1.31: 16 balls, 101,847 places,
  all 186,283 links the same; 1.33: 15 balls, 113,507 places, all 202,306 links the same. Before
  1.31 (17 balls, 73,520 places) 26 of 134,544 links differed, some up to 78 ly deep.
* Before 1.31 (greedy rule, margin three ranges) two view centres 0.3 `R` apart could differ in a
  link now and then, e.g. 1 of 2,063 at 50 ly.

### The map's network

* 1.33, in all and on the main thread: 20 ly (2,100 places) 12–88 ms, 4–26 ms; 100 ly (23,500)
  63–88 ms, 19–38 ms; 150 ly (58,000) 0.14–0.19 s, 44–64 ms; 200 ly (115,000) 0.24–0.6 s (once
  1.2 s), 86–142 ms. 1.32 measured alongside (margin four ranges): 7–116 ms, 48–308 ms,
  0.11–0.14 s, 0.21–0.39 s. Medians 1.32 → 1.33: 100 ly 71 → 75 ms, 150 ly 135 → 151 ms, 200 ly
  284 → 332 ms. The place limit (150,000) is reached at about 220 ly (215 ly: 136,985 places;
  1.32: about 225 ly). At 50 ly: 2,457 links with 1.32, 2,375 with 1.33.
* 1.32 (links in a worker): 20 ly (1,700 places) 6–37 ms, main thread 2–13 ms; 100 ly (21,000)
  34–62 ms, 12–36 ms; 150 ly (54,000) about 0.1 s, 30–37 ms; 200 ly (108,000) 0.19–0.5 s,
  60–75 ms: the main thread about a third of the time.
* 1.31 (margin four ranges): about half as long again as 1.30, 100 ly 0.05–0.15 s; the place
  limit reached at about 225 ly.
* The point budget cuts the selection inside the region beyond about 250 ly with the default detail
  level (the place limit comes first), beyond about 150 ly with the phone default (low).
* The level of detail with the margin, checked with the real tiles (camera at 2.2 `R`, 800 px, `R`
  from 20 to 1,000 ly, low and medium detail, two centres): the stars inside `R` are the same with
  the network on and off; always using `R + M` had cost up to 45 % of them.
* Zooming (`networkServes`): zooming in tick by tick from 160 ly to 98 ly computes nothing (it used
  to compute after each tick: 40–200 ms), and the next tick computes the smaller region once. A 6 s
  wheel zoom out and back in around 40 ly ran no computation instead of 17 of about 25 ms; a 3 s
  zoom out from 20 to 59 ly ran two; zooming from 150 ly out past the limit (235 ly) and back to
  150 ly ran none during the zoom and one after it. A 2.9 s wheel zoom from 20 to 300 ly (with the
  drawing switched off, so that frames come at a real rate) ran two computations (at 40 and 61 ly,
  40–55 ms), the zoom back in none; the app's own work per frame was 3 ms (median) and 24 ms (95th
  percentile) out, 1.3 and 10 ms back in.

## Factions

### The Solar Empire alone (default parameters, 50,000 colonies at most)

| version, jump costs | first steps | 2100 | 2200 | region beyond 500 ly | region full | end |
|---|---|---|---|---|---|---|
| 1.33, linear (default) | station Lalande 21185 (2039), colony Groombridge 1618 (2044), station Sirius (2048), colonies Epsilon Eridani (2051), Tau Ceti (2052) | 351 colonies, 211 stations | (done) | 2129, 5,800 colonies | 2146, 22,000 colonies | 2161: 50,000 colonies (its most), 102,295 stations |
| 1.33, exponential, k = 2 | stations Alpha Centauri (2040), Luhman 16 (2044), Sirius (2076), Ross 614 (2080), GJ 3379 (2082), Ross 47 (2083), WISE J0521+1025 (2084), colony Pi³ Orionis (2089), … | 4 colonies, 11 stations | 96 colonies, 183 stations | 2337, 9,200 colonies | 2367, 20,600 colonies | 2416: 49,048 colonies |
| 1.31, linear | as 1.33 | 320 colonies, 200 stations | (done) | 2138, 11,100 colonies | 2149, 25,100 colonies | 2162: 50,000 colonies, 97,987 stations |
| 1.31, exponential, k = 2 | stations Barnard's Star (2051), Ross 154 (2059), colony Lacaille 8760 (2079), stations Gliese 887 (2082), EZ Aquarii (2083), … | 5 colonies, 12 stations | 136 colonies, 254 stations | 2316, 7,200 colonies | 2355, 21,400 colonies | 2402: 49,470 colonies |

* With exponential costs 1.33 changed the first steps: the 7.4 ly link from Ross 154 to Lacaille
  8760 is gone (the two are joined by a detour within three jump ranges).
* Its region, 1.33: full (900,000 places) in 2146 with 22,000 colonies, reaching 634 ly from the
  Sun in 253 balls; 50,000 colonies in 2161, 1,869 of them farther than 500 ly from the Sun, the
  farthest at 618 ly. 1.31: full in 2149 with 25,100 colonies, 625 ly, 315 balls; 50,000 colonies
  in 2162, 2,109 beyond 500 ly, the farthest at 619 ly.
* Balls, 1.33: about 0.2 s a ball on average, at most about 0.5 s; the 253 balls took 51 s in all
  (1.31: 0.16 s, at most 0.4 s, 315 balls in 51 s), a little more once the region is large.
* Memory: with one full region the page takes about 0.5 GB in all (as 1.26's 500 ly region). Two
  factions around the Sun and Arcturus, 1.33: regions full in 2143 and 2142, they stop around 2155
  with 57,000 colonies together, the page then taking about 0.9 GB (1.31: 2144 and 2146, 2156,
  57,000; 1.26: 52,000 within 500 ly, 0.9 GB).
* Earlier versions (from the changelog; default parameters of the time, the Solar Empire alone):
  1.19 (exponential costs, k = 2, a 150 ly region): the first station at Alpha Centauri in 2033,
  the first colony at Pi³ Orionis in 2067, 15 colonies by 2100, the region settled by about 2213.
  1.25 (regions growing by a quarter up to 500 ly): 50,000 colonies in 2166. 1.26: 500 ly reached
  with 9,400 colonies, 50,000 colonies in 2163. 1.27 (balls of 104 ly; 900,000 places are as many
  as 500 ly around the Sun, in about as much memory as the 500 ly region before): stars settled up
  to 674 ly from the Sun (2,622 colonies beyond 500 ly), the end in 2161 with 49,677 colonies.
  1.28–1.30: 353 colonies in 2100, the end in 2161 with 49,865 colonies.
* Ball radius with the default jump range (9 ly): 104 ly until 1.30, 122 ly in 1.31 and 1.32,
  131 ly since 1.33.
* Simulation speed (1.22): two factions with 150 ly regions are simulated from 2027 until both
  regions are settled in about 0.1 s in all (two 250 ly regions, 35,000 systems: 0.4 s); version
  1.20 took minutes for that, as every closed place made the other faction search its whole
  network again from each of its systems.

## Routes

Measured when the route planning was written (October 2026), with the link rule and margin of that
time (three jump ranges: the network width is `w + 27` ly).

`npm run bench:route` (`tools/bench-route.mjs`), Node 22 in the 4-core container, default
network settings (9 ly, links 2 / 6 / 12, prefer big stars 1, connect on). Times in ms, varying
by about ±30 % between runs.

**Synthetic corridor**, 500 ly, uniform 0.003 places per ly³ (about the density within 200 ly of
the Sun), luminosities of a rough solar-neighbourhood mix:

| w | network width | places | pairs | network | search places | fewest jumps | shortest distance |
|---|---|---|---|---|---|---|---|
| 18 | 45 | 10,861 | 46,462 | 38–57 | 1,629 | no path | no path |
| 36 | 63 | 22,099 | 96,150 | 19–25 | 6,810 | 110 jumps, 721 ly | 114 jumps, 701 ly |
| 72 | 99 | 58,682 | 259,255 | 45–50 | 29,250 | 108 jumps, 719 ly | 114 jumps, 701 ly |
| 128 | 155 | 160,011 | 713,414 | 155–190 | 103,851 | over the place limit | |

The path search takes 2–6 ms at w ≤ 36, 15–30 ms at 72 and 80–110 ms over 100,000 places.

**Real data, Sun → Betelgeuse** (497.9 ly), corridor nodes from `nodesInCapsule`, stars styled
with the default settings, network by `computeNetwork` with `to`:

| w | network width | nodes | data | stars | places | pairs | network | fewest jumps | shortest distance |
|---|---|---|---|---|---|---|---|---|---|
| 18 | 45 | 57 | 11.6 MB | 151,475 | 6,958 | 19,296 | 77 | no path (98 ly short) | no path |
| 36 | 63 | 79 | 14.5 MB | 199,685 | 14,488 | 46,533 | 35–60 | 114 jumps, 772 ly | 116 jumps, 766 ly |
| 72 | 99 | 113 | 19.2 MB | 285,202 | 38,031 | 119,468 | 52–56 | 110 jumps, 767 ly | 112 jumps, 747 ly |
| 128 | 155 | 147 | 25.0 MB | 395,251 | 102,551 | 309,063 | 180–285 | 110 jumps, 767 ly | 112 jumps, 747 ly |

Whole runs of `planRoute` from the Sun (data already decoded): Vega (25 ly) 7 jumps, 53 ly, at
w = 18; Arcturus (37 ly) 7 jumps, 48 ly, at 18; Pollux (34 ly) 10 jumps, 69 ly, at 36;
Betelgeuse at 36, network 35 ms and search 3 ms in total over both widths.

Findings:
* The search is cheap; computing the corridor network costs more (its links are computed in a
  background thread since 1.32, so the map goes on meanwhile), and loading the corridor's nodes
  (12–15 MB for Betelgeuse) costs most.
* The network is sparse (about 3.9 links per place, mean link 5.9 ly), so routes are long: about
  1.5 times the straight distance, with about 4.4 ly of progress per jump.
* Inside the first corridor (`w = 18`) the links often do not connect a long route: Sun →
  Betelgeuse needs 36 in the real data and in the synthetic cloud (another random cloud found
  one at 18). The first try is not wasted for loading, since its nodes are part of the next
  corridor.
* The loop stops at the first width with a path, as specified; a wider corridor can give a
  slightly better route (Betelgeuse: 110 instead of 114 jumps at w = 72).
* At `w = 128` the real Betelgeuse corridor stays within the limits (102,551 places), but a
  corridor with a uniform 0.003 places per ly³ would be refused (160,011 places): where the data
  is dense, the widest try is refused rather than computed.

**In the browser** (dev server on localhost, headless Chromium with software rendering in the
same container, default settings, view at the Sun already loaded; whole runs from the click to
the result):

| route | result | widths | nodes | data | places | load | network | search | total |
|---|---|---|---|---|---|---|---|---|---|
| Sun → Betelgeuse | 114 jumps, 772 ly | 18, 36 | 79 | 14.5 MB | 14,488 | 160–310 ms | 130–160 ms | 15–30 ms | 0.37–0.50 s |
| the same, shortest distance (data kept) | 116 jumps, 766 ly | 18, 36 | 79 | | | 0 | 80–140 ms | 10 ms | 0.13–0.2 s |
| Sun → Vega | 7 jumps, 53.3 ly | 18 | 40 | 11.4 MB | 1,043 | 1 ms | 55–70 ms | 3–6 ms | 0.11–0.13 s |
| Sun → Vega, range 2 | unreachable (closest: the Sun, 25 ly short) | 4 … 128 | 80 | 15.8 MB | 23,276 | 440 ms | 100 ms | 20 ms | 0.56 s |
| Sun → Betelgeuse, range 7 | unreachable (closest: the Sun) | 14 … 128 | 141 | 23.7 MB | 93,668 | 550 ms | 400 ms | 16 ms | 1.0 s |

* With the data kept, mode changes, swaps and filter changes take 50–150 ms.
* After a reload the restored Sun–Betelgeuse route is there after about 3 s: the corridor's
  tiles load after the view's. From a zoomed-out view (the whole route, radius ≈ 300 ly) it takes
  about 8 s (measured with the production build), because the view's ~600,000 stars come first.
* On a simulated phone (390 × 844, pixel ratio 2) the Sun–Betelgeuse route took 1.7–2.2 s.
* At range 7 the Sun's group has only four places (the Sun, Alpha Centauri, Barnard's Star and
  one more), none of them closer to Betelgeuse than the Sun; checked independently in Node.

Route costs (1.17): Sun → Vega 7 jumps linear, 9 polynomial (exponent 3), 11 exponential (factor 6).

Whole runs in the app (README, until 1.34): Sun → Vega: 7 jumps, 53 ly (25 ly in a straight line).
Sun → Betelgeuse: 114 jumps, 772 ly (498 ly straight), found in a corridor of 36 ly from 14.5 MB of
star data (shortest distance: 116 jumps, 766 ly). From a local server that takes about half a
second; over the internet, loading the data takes most of the time. A Sun–Betelgeuse corridor at
`w = 128` holds 25 MB.

## Filter

* 1.14: "All M dwarfs with planets within 30 ly" gave 43 stars.

## Attributes

* 200,000 values are saved in IndexedDB in about 40 ms and loaded in about 50 ms.
* A dataset of 176,000 rows and 9.3 MB (1.7 MB compressed) is read and applied in about 0.3 s on a
  desktop computer and takes about 17 MB of memory.

## Gaia DR4 (December 2026)

* The archive: anonymous queries may compute for 60 s, sync and async (the async
  `EXECUTIONDURATION` cannot be raised: 500); then 408. Its ADQL has no `CASE WHEN` (400). A piece
  of 8,156 sources of the precise query took 4 s to count and 11 s to fetch.
* A sample of 32 of 128 equal-area `source_id` pieces (a quarter of the sky, ×4, ±1σ): the
  standard selection (`gaia_source`, ϖ < 5.1 mas, ϖ/σ > 90, ≥ 10 visibility periods) 10.4 M ±
  0.9 M (DR3's query: 5.8 M rows, 3.6 M stars after the 1 % cut); binaries passing by their binary
  solution's parallax but left out by the visibility periods 1.82 M ± 0.17 M (orbit 0.95 M,
  acceleration 0.87 M; 15–20 % of each piece).
* One piece (1/128 of the sky) by `astrometry_origin`, ϖ < 5.1 mas and ϖ/σ > 90 in `gaia_source`:
  all_source_astrometry 50,545 (visibility periods 10–37), gaia_source_environment 1,328, orbits
  3,103, multiple orbits 14 (all three 0 periods), acceleration 0 (no parallax there: 4,099 in
  `nss_acceleration_astro`). Single-star visibility periods (`all_source_astrometry`) of sampled
  sources of the other pipelines: environment 13 or more (median 23), orbits 23 or more (median 29).
* `all_source_astrometry.duplicated_source`: about 1.2 % of the selection (127,000 by the sample),
  but `astrometric_duplicate_source_id` is the source's own number: `gaia_source` lists them once
  (no pair within 120 mas in the piece below).
* A fifth of that piece (1/640 of the sky), the whole combination (1.35): DR4 9,522 sources
  (8,857 from `gaia_source`, 665 with an acceleration solution), 9,450 with their DR3 number (85 by a
  neighbour that is no probable match), 39 unreliable; 42 stars of the DR3 selection kept from DR3;
  8,296 stars in the selection, against 3,473 with DR3; every star of the DR3 selection once.
  Before (DR3's query on DR4, without the binaries): 506 of 4,688 stars of DR3's query without a
  DR4 counterpart in the selection, 394 of them binaries.
* The whole download (CI, 10 December 2026, three workers): the main query's 512 pieces over two
  runs (1.35: 103 pieces in 26 min; 1.36: the other 409 in about 2.5 h, many of them halved for the
  60 s limit or a short count), the acceleration query's 256 pieces over two (1.36: 73, until the
  archive answered "Cannot parse query" to a valid piece while its database was failing; 2.0: the
  other 183 and the combination in 80 min).
* `combine_dr4` on the whole sky (2.0): 12,450,834 DR4 sources (11,579,155 from `gaia_source`,
  871,720 with an acceleration solution), 12,315,844 with their DR3 number (62,025 by a neighbour
  that is no probable match), 87,938 unreliable; 5 entries of 5 stars measured twice dropped; 51,970
  stars of the DR3 selection without a DR4 counterpart by number, 161 of them found by position,
  51,809 kept from DR3; 12,502,638 rows, 10,982,245 of them in the selection (DR3: 4.4 M).
* The build with DR4 (2.0): 13,554,654 stars (1.36: 7,877,846; within 200 pc 2,024,189 against
  2,024,212), 101,877 named; the build itself 235 s, as long as with DR3.
* Live (2.0): the star data 528 MB in 128 packs, 10,517 nodes (1.36: 77 packs, 5,702 nodes; about
  320 MB). Far Gaia stars (beyond 700 ly) in the 12 deepest nodes read: 1,233 of 1,234 with DR4
  values; cards checked: a DR4 star with its DR3 number and one without say "Gaia DR4", a star kept
  from DR3 says "Gaia DR3". The map around the Sun at 50 ly: 2,375 links, as with 1.36.
* The catalogue stars' DR4 values (2.01, CI, 10–11 December 2026, three workers): 2,835,077 DR3
  numbers in 1,418 queries of 2,000 in 9,400 s (about 20 s a query, three at once); 2,802,651 with
  a DR4 counterpart, 2,690,415 of them with a more precise parallax (these take DR4's values). AT-HYG's
  parallaxes then: 2,519,210 Gaia, 3,934 Hipparcos (2,142 of them preferred over a high-RUWE Gaia
  solution; 2.00: 2,510,728, 8,483 and 6,030); new GCNS rows with DR4 values: 260,459 of 279,972.
* The query within 200 pc (2.01): its 256 pieces in about 70 min, its acceleration part (64 pieces)
  51 by the deadline in 43 min, the rest in the next run.
* The build 2.01 with the catalogue stars on DR4 but the field still on DR3: 13,573,672 stars
  (2.00: 13,554,654), within 100 pc 303,532 (305,781), within 200 pc 2,024,345 (2,024,189),
  73,415 systems (72,538); the build itself 298 s.
* The field within 200 pc from DR4 (2.01, the run after, its last 13 acceleration pieces in 33 min):
  2,177,277 DR4 sources, 2,131,583 with their DR3 number (35,635 by a neighbour that is no probable
  match); 104,118 stars of the DR3 field without a DR4 counterpart by number, 659 of them found by
  position, 103,459 kept from DR3; 2,280,736 candidates, 2,166,570 better than 10 %, 495,018 in the
  catalogue already, 1,671,552 added (2.00: 1,503,950). Within 20 pc 139 rows the census does not
  confirm left out (108 with precise parallaxes; 2.00: 34 and 1).
* The build 2.01 with all three parts on DR4: 13,738,517 stars, within 100 pc 315,142 (2.00:
  305,781), within 200 pc 2,191,074 (2,024,189), 102,426 named; wide-binary links 82,828 (64,725),
  89,213 systems (72,538); the build itself 473 s. Live: 537 MB of star data in 130 packs, 10,719
  nodes; field stars (330–650 ly) in the 40 deepest nodes nearby: 575 of 598 with DR4 values; cards
  checked: a field star with DR4 values and one only DR4 has say "Gaia DR4", one kept from DR3
  "Gaia DR3", R Cancri "AT-HYG, Gaia DR4", Antares (Hipparcos values) "AT-HYG"; around the Sun at
  50 ly 2,376 links (2.00: 2,375).
* `combine_dr4` at full scale with synthetic rows (10.6 M + 0.9 M DR4 rows, 5.8 M DR3 rows, random
  positions; the tables written as Parquet, then read and combined in a new process): reading them
  4.4 GB at most, combining 66 s and 10.6 GB at most (1.36); with each table let go as soon as the
  next one is made (2.0) 59 s and 7.8 GB at most in all, the same rows.
* The 108 stars inside 20 pc that 2.01 left out (DR4 within about 21 pc downloaded on its own, the
  census merge run on it alone, SIMBAD and DR3 for each; 11 December 2026): almost all were
  binaries with an acceleration solution without their DR3 number (DR4's `gaia_source` has no
  proper motion for them, so the archive measured their distance from their DR3 source without it:
  25488745411919360 507 mas, BD+16 2708 A 455 mas, all `probable_match` false), i.e. second entries
  of census stars. Of the DR4 rows within 21 pc, 146 acceleration solutions: 24 with a DR3
  neighbour before, 131 after measuring anew. The rest: two stars DR4 puts inside 20 pc for the
  first time with orbit solutions (LP 932-81: DR4 58.39 ± 0.02 mas, DR3 49.66 ± 0.74 with RUWE 28;
  HD 173195: DR4 50.27 ± 0.02 mas, DR3 without parallax), pairs DR4 resolves (UPM J0151+4652:
  census 66.1 ± 3.8 mas from the ground, DR4 two stars 0.27″ apart at 52.96 ± 0.41 and
  52.99 ± 0.64; G 165-61, G 100-50, BD−17 588 BC, HD 115953, Gaia EDR3 6025146733201615616) and one
  artefact (DR4 3451223174027091968: G 20.4, 160.9 ± 2.3 mas, RUWE 3.3, proper motion 0.95 mas/yr).
* Acceleration solutions in DR4 with a parallax above 4.9 mas measured better than 11 %: 74,814;
  faster than 167 mas/yr (whose archive distance exceeds 250 mas): 3,314, within 100 pc 2,393 of
  10,875. A query for the DR3 neighbours of 2,000 DR4 sources with DR3's positions: 11 s.
* 2.02 (CI, 11 December 2026): the catalogue stars 2,802,653 with a probable DR4 match and 27,498
  more by a neighbour measured anew; 2,830,151 of 2,835,080 with a DR4 counterpart (2.01:
  2,802,651), 2,713,799 of them more precise (2.01: 2,690,415). Within 200 pc 30,220 acceleration
  solutions without a probable match measured anew, 30,197 with a DR3 neighbour (before 28,147);
  2,133,633 of 2,177,277 DR4 sources with their DR3 number (2.01: 2,131,583); 103,459 DR3 field
  stars kept from DR3, none found by position (2.01: 659); field: 496,395 in the catalogue already,
  1,670,175 added (2.01: 1,671,552). The census: DR4 values for 2,343 objects by their Gaia number,
  26 by position, 760 adopted parallaxes; 2,599 of 3,581 leaves matched, 973 added. Inside 20 pc
  53 rows left out (24 precise; 2.01: 139 and 108, 2.00: 34 and 1) and 6 DR4 stars kept: GJ 773.3
  (HD 189340, F9V binary), Kelu-1 (L2+L3.5; DR4's source-environment solution 53.31 ± 0.18 mas
  against DR3's 49.05 ± 0.72, ground-based 53.6 ± 2.0), LP 932-81, HD 173195 and the companions of
  UPM J0151+4652 and Gaia EDR3 6025146733201615616. The build: 13,737,431 stars, within 20 pc
  3,567, within 100 pc 313,814 (2.01: 315,142), within 200 pc 2,189,789 (2,191,074), 89,261
  systems, 355 s; the download step 3 min.
* Stars on the live map twice (`dups202.py`: pairs closer than 2″ whose distances agree within
  10 %, within 326 ly): 2.01: 314,667 stars, 14,028 pairs, 6,202 with a "Gaia DR4" star, 406 of
  them with the DR3 number equal to the DR4 one; 2.02: 313,337, 12,684, 4,845 and 275. Of the 2.02
  pairs of a DR3 and a DR4 star (2,936; the archive's distances): 2,356 farther apart than 250 mas
  (companions DR4 resolves), 277 at 60–250 mas of about the same brightness, 80 at 60–250 mas of
  different brightness, 217 closer than 60 mas (203 whose DR3 source has no G magnitude, 14 whose
  magnitudes differ by more than 0.5: one source twice); of the 1,825 DR4 stars next to stars with
  a HIP, HD or TYC designation, 1,514 without a DR3 source within 250 mas and 197 the same source
  as a DR3 one (closer than 60 mas). Within 21 pc the 60 mas rule gives 11 more DR4 sources their
  DR3 numbers (2MASS J0835−0819, WISE J2141−5118, CD−36 6589 B among them).
* 2.03 (CI, 11 December 2026): within 200 pc 72,240 DR4 sources without a probable DR3 match
  measured anew, 33,312 with a DR3 neighbour (2.02: 30,197); 2,136,723 of 2,177,277 with their DR3
  number (2.02: 2,133,633); 102,602 DR3 field stars kept from DR3 (2.02: 103,459); field: 496,745
  in the catalogue already, 1,668,968 added. The catalogue stars: 29,903 more by a neighbour
  measured anew (2.02: 27,498), 2,832,556 with a DR4 counterpart, 2,715,244 more precise. Inside
  20 pc 51 rows left out (20 precise), the same 6 DR4 stars kept; the build 13,736,301 stars,
  within 100 pc 313,511, within 200 pc 2,188,601, 89,357 systems, 333 s.
* The live map after 2.03: Groombridge 34 A and B once each (the rows left out with their numbers
  were second entries); LP 932-81 at 55.81 ly, HD 173195 at 64.82 ly, Kelu-1 at 61.12 ly, UPM
  J0151+4652 and its companion at 61.6 ly, all with DR4 values; HR 7637 (Gliese 773.3) at
  48.51 ly from a DR4 source-environment solution of 67.17 ± 0.03 mas (DR3: no parallax; Hipparcos
  45.04 ± 0.99; DR2 46.93 ± 0.93; the companion's environment solution −0.18 ± 0.03 mas).
* DR4 solutions by origin among the neighbours of 4,000 DR3 sources closer than 100 pc: 4,039
  standard (51 of them without RUWE and parallax bias), 494 source environment (none with a RUWE or
  a parallax bias), 142 two-body orbits, 90 acceleration, 35 multiple orbits (the NSS ones without
  RUWE, with a bias). Beyond 200 pc (three source_id ranges, parallax < 5 mas, ϖ/σ > 90): 5,252
  two-body orbits, 2,115 source-environment solutions, 1,883 of them with a DR3 parallax: median
  |Δϖ|/σ 0.48, 90 % below 27, 325 above 3σ and 244 above 10σ (mostly G 19–21 with formal errors of
  0.02–0.04 mas).
* 2.04 (CI, 11 December 2026): the catalogue stars 2,704,114 with DR4's values (2.03: 2,715,244),
  53,131 of them source-environment solutions that agree with DR3; 11,130 such solutions refused.
  Inside 20 pc 51 rows left out (20 precise), 5 DR4 stars kept (no longer HR 7637); the build
  13,735,934 stars, within 100 pc 313,715, within 200 pc 2,188,786, 89,381 systems, 343 s. Its
  Pages deployment timed out while syncing the files (the site stayed at 2.03; 2.05 carries it).
* 2.05 (CI, 11 December 2026): beyond 200 pc 343,535 solutions without a parallax bias, 215,937
  confirmed by DR3's parallax, 127,598 left out (119,572 of them without a DR3 parallax); their
  DR3 numbers outside DR3's selection, 233,269, asked for in 117 queries (about 10 min, three at
  once); 52,947 stars kept from DR3 (2.00: 51,809); 12,376,183 rows, 10,948,256 in the selection
  (2.00: 10,982,245). The build 13,703,839 stars (2.04: 13,735,934), within 100 pc 313,715, within
  200 pc 2,188,798; 1834 s, because the build's catalogue table took the numbers asked for along
  (fetch_ids returned its whole cache: 3,034,559 DR3 sources, their DR4 values asked for in the
  build; fixed afterwards, no change to the map). Live: HR 7637 at 72.41 ly from Hipparcos; cards
  of Barnard's Star "20-pc-Zensus, Gaia GCNS, AT-HYG, Gaia DR4", UPM J0151+4652 "20-pc-Zensus,
  Gaia DR4", LP 932-81 "Gaia GCNS, Gaia DR4", HR 7637 "AT-HYG".
* Stars on the live map twice after 2.05 (`dups202.py`, within 326 ly): 313,237 stars, 12,308
  pairs, 4,358 with a "Gaia DR4" star (2.02: 4,845; 2.01: 6,202), 92 of them with the DR3 number
  equal to the DR4 one (2.02: 275; 2.01: 406): 53 where the DR3 source has another DR4 source as
  its probable match (the one with its number a second source 60 mas to 2″ away), 39 where it has
  none and the source with its number is 60–250 mas (36) or more (3) away.

## Solar System (December 2026)

* 2.07, DE440 series (`galmap.ephemeris`, local build from NAIF's de440s.bsp, 11 December 2026):
  Mercury 3,424 intervals of 32 days, degree 14, largest error 7.2 km; Venus 1,712 × 64 d, degree
  8, 5.3 km; Earth–Moon barycentre 1,712 × 64 d, degree 7, 4.5 km; Mars 856 × 128 d, degree 9,
  8.2 km; Jupiter 428 × 256 d, degree 10, 9.4 km; Saturn 428 × 256 d, degree 9, 7.2 km; Uranus
  214 × 512 d, degree 19, 9.4 km; Neptune 214 × 512 d, degree 17, 9.6 km; the Moon (geocentric)
  6,848 × 16 d, degree 12, 0.86 km. `planets_ephem.bin` 2,532,048 bytes, built in 3.1 s.
* The app's series (src/data/ephemeris.ts) against the pipeline's evaluation of the same file at
  24 dates and bodies (1850–2150): at most 1.7e-6 km apart; against DE440 itself at most 4.8 km.
* Standish's secular elements (table 2a/2b, as the app computes them) against DE440, in the
  heliocentric distance and the angle seen from the Sun, at 1850-01-01 / 1900 / 2000 / 2050 /
  2150-01-01: Mercury 1–2 thousand km (3–7″); Venus 7–10 thousand km (13–19″); Earth–Moon
  barycentre 1–11 thousand km (2–12″); Mars 58–87 thousand km (56–85″); Jupiter 0.27–1.8 million
  km (64–486″); Saturn 1.0–8.0 million km (45–1153″); Uranus 4.4–9.2 million km (179–615″);
  Neptune 1.9–3.0 million km (47–130″). Within JPL's stated errors for 3000 BC to AD 3000: the
  planets jump by this much where the map changes from DE440 to the elements (1850, 2150). The
  earlier map's fixed J2000 elements (table 1) were off similarly.
* Browser checks of 2.07 (vite dev server with the local planets.json and series, the rest from
  the live site, 11 December 2026): Mars, the Earth and the Moon drawn 0.000 km from the series'
  positions; the card "Position: JPL-Ephemeride DE440"; centred and followed at a month per second
  0.00 px off the centre (Mars, Earth, Moon); the Moon at most 0.45 px off its drawn orbit over 120
  frames at a month per second (view 1e-7 ly), the Earth 0.03 px (3e-6 ly); the Moon's osculating
  orbit drawn 353,319–406,124 km from the Earth (e 0.072 on that date).
* The moons' JPL mean elements against JPL Horizons (for the moons' ephemerides to come): the
  positions along the orbits off by up to 180° (Io and Europa a decade from 2000, Saturn's and
  Uranus' moons already at 2000). One precessing ellipse fitted to Horizons over 1950–2050 leaves
  median residuals of Io 0.33°, Europa 0.84°, Titan 0.03°, Iapetus 0.16°, Phobos 1.5°, Triton
  2.4°, Miranda 3.1°, Hyperion 8°, Mimas 30°.
* 2.07/2.08 live (11 December 2026): 2.07 published the Solar System's planet indices under
  `solarSystem` (a shadowed parameter in planets.write), and the app showed no planets ("planets
  unavailable"); 2.08 fixed it: cards of Mars and the Moon "Position: JPL-Ephemeride DE440".
* 2.10, the moons from JPL's satellite ephemerides (local fit of Horizons' positions, 11 December
  2026, 4 processes, 344 s): 454 moons (Puck once), 19,749 pieces, `moons_ephem.bin` 1,006 kB. The
  40 moons with a known radius 5,659 pieces: Io, Europa, Callisto, Titan, Triton, Dione, Rhea,
  Amalthea, Thebe and Galatea one piece over 300 years, Pan one over its 100 (largest error 0.07 % of a for Io, 0.25 % Europa,
  0.11 % Titan, 0.17 % Triton); Helene 971 pieces, Naiad 855, Larissa 561, Hyperion 538 (at 2 %, its
  largest error 1.98 %), Prometheus 478, Phoebe 467, Himalia 451 (at 1 %), Pandora 367, Mimas 49,
  Titania 14 and Oberon 13 (largest errors 0.37 and 0.38 %: they pull each other about every 12
  days), Ganymede 13. Largest errors above 0.4 %: Hyperion 1.98 %, Pandora 1.92 %, Himalia 1.00 %,
  Prometheus 0.58 %, Epimetheus 0.50 %. The 414 small moons 14,090 pieces (median 29, at most 109,
  Polydeuces), largest errors at most 3.0 % (median 2.9 %). The ephemerides (Horizons' "source"):
  SAT482 128 moons, JUP347 89, SAT457 79, SAT456 42, URA184 29, SAT459 18, JUP349 14, SAT441 14,
  SAT415 10 (Saturn's small inner moons: 1950–2050), NEP098 9, JUP365 8, NEP104 7, JUP348 4, MAR099
  2, SAT480 1. Downloads: 455 Horizons requests, about 40 min with resets by Horizons, 190 MB cached.
* Before 2.10 the fit started from the table's period as the mean longitude's rate and from μ
  derived from it: the table's period is the anomalistic one for some moons (Europa 3.525 d, Io
  1.7627 d instead of 3.5512 and 1.7691), and the osculating elements of that μ swing with the moon;
  Europa then needed 726 pieces at 2.4 %, now one at 0.25 %. Uranus' moons and Triton are retrograde
  about their reference poles (inclination 179.9° and 157°): fitted about the opposite pole,
  Puck and Triton one piece each.
* 2.10 browser check (local data, the live star map): Io drawn 196 km from Horizons' position
  relative to Jupiter's centre (of 423,433 km), Titan 437 km (of 1,222,835 km); Jupiter's centre
  0.5 km from Horizons' (105 km beside the system's barycentre), Saturn's 2.2 km (301 km beside it).
  Cards "Position: JPL-Ephemeride JUP365" (Io), "SAT441" (Titan), "NEP098" (Triton), periods 1.77,
  15.9 and 5.88 days (sidereal, from the pieces: Io 1.769138, Europa 3.551181); centred and followed
  at a day per second 0.00 px off the centre. Without the clock's UTC turned into TT (69.184 s) Io
  would be about 1,200 km behind.
