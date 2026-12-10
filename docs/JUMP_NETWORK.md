# Jump network

Stage 3 of the Galactic Map: stars that have neighbours within a jump range (9 ly by default)
are connected with some of them. Bigger stars get more connections than small ones, e.g. Sirius
about 11, the Sun about 6, a brown dwarf 2. Everything is adjustable in the settings.

This document is the specification the implementation follows.

## Places

* The network connects **places**: a multiple system (all stars with the same system id in the
  node data, `NodeData.systems`) or a single star. Stars of one system are never linked to each
  other.
* Only stars that are currently **shown** take part: what the display filters (brown dwarfs, white
  dwarfs, maximum distance uncertainty) and the data layers ("stars without a value: hide") leave
  visible, i.e. stars whose symbol size in the starfield is > 0. Hiding stars therefore changes the
  network, which is what one sees.
* A place is represented by its **most luminous shown member** (by `starLogL`): links start and end
  at that star, its luminosity sets the place's capacity.
* Places closer than **0.1 ly** (about 6,300 AU, `MERGE_DISTANCE`), measured between their
  representatives, are merged into one place before linking (transitively), again represented by
  the most luminous member. This covers binaries without a system id in the data (CD-40 407 /
  CD-40 407 B, 0.004 ly; G 202-59 A / B) and duplicates; with the real data about 170 such
  places within 130 ly of the Sun. The shortest possible link is therefore 0.1 ly.

## Capacity: how many links a place wants

* **By luminosity** (default), piecewise linear in log10 L/L☉ of the representative star:
  * log L ≤ −4.5 (brown dwarfs): `jumpFaint` links (default 2);
  * log L = 0 (the Sun): `jumpSun` links (default 6);
  * log L ≥ 1.5 (about 30 L☉) and brighter: `jumpBright` links (default 12; Sirius, 18.5 L☉ in
    the data, gets 11);
  * linear in between, rounded to the nearest integer.
* **By a numeric attribute** (a user attribute or a built-in one such as known planets; same
  attribute machinery as the data layers): `k = round(jumpFaint + t · (jumpBright − jumpFaint))`
  where `t` (0…1) is the value's position on the attribute's scale (`scalePosition` with
  `numericScale`: the same range and log settings as for colours). The scale's *reverse* setting
  is ignored, so a higher value always gives more links and the sliders "lowest value" and
  "highest value" mean what they say (the built-in temperature and absolute magnitude scales
  are reversed for the colours). A place whose
  representative has no value takes the value of another member that has one; without any value it
  gets `jumpFaint`. Whole-system attributes are read with `valueGetter`, so they apply to every
  member.

## Which links

Candidates are all pairs of places at most `jumpRange` apart (default 9 ly). The rule is **local**:
every link of a place depends only on the places within `LINK_RADIUS` = 4.5 jump ranges of it (40.5
ly by default), never on the part of space that was computed or on the order in which it was. The
map, routes and the factions' regions compute the network for different parts of space; wherever
these overlap deeply enough they show the same links, those of the whole sky. (Before 1.31 the
capacity links were chosen greedily over the whole computed region, so a link could depend on stars
far away through a chain of choices: a part of space and a larger one differed in a few links, some
of them deep inside.)

1. **Preferences.** Each place orders its candidates by the cost `d · (kSun² / (k_a · k_b))^h`,
   where `d` is the distance, `k_a`, `k_b` are the capacities, `kSun` is `jumpSun` (at least 1)
   and `h` is the hub preference (`jumpHub`, default 1; 0 = pure distance); ties by distance, then
   by a stable order of the places (their coordinates, then their keys).
2. **Capacity links: two rounds of mutual choice.** Each place chooses as many of the candidates it
   likes best as its capacity; a pair that both choose becomes a link. Then each place with capacity
   left chooses again, as many as it has left, among the candidates that have capacity left and are
   not linked to it yet; again a pair that both choose becomes a link. No place gets more than its
   capacity, and big places are popular when `h > 0`, so they become hubs. Around the Sun (a
   faction region of 73,520 places) the capacity links fill 79 % of all capacity (the greedy
   selection before 1.31 filled 83 %), and 97 % of the links are those the greedy selection chose.
3. **Connected** (`jumpConnect`, default on). Pairs are ordered by length, then by their places in
   the stable order. A pair is a *relative-neighbourhood pair* if no place has a pair before it to
   each of its places; such pairs are short (every place's nearest neighbour is one). Every
   relative-neighbourhood pair that is no link yet is added unless its places are connected near
   it: by a path within 3 jump ranges of its midpoint (`CONNECT_AREA`) through first-round capacity
   links and candidate pairs before it, searched from both places at once. The network then
   connects every place that the jump range connects at all (by induction over the pairs in their
   order: a pair that is no relative-neighbourhood pair has two pairs before it that join its
   places), and every place with a candidate has a link. It adds more links than the fewest that
   would do, as it cannot see whether two places are connected far away; each one is short. Around
   the Sun (131,234 links) it adds 2,323 where 1,077 would do; with a search area of 1.5 ranges
   (before 1.33) 5,133, with 2 ranges 3,677, with 2.5 ranges 2,841.
   **Nobody alone** (without connecting): a place without a first-round capacity link gets a link to
   its nearest candidate (by distance, then the stable order), even if that partner is full.

Links carry their kind (capacity, nobody alone, connection) so that tests and the display can tell
them apart.

Why 4.5 ranges: a place's preferences depend on its candidates (one range); a first-round link on
both places' preferences (two); a place's capacity left after the first round on its first-round
links (two); a second-round choice on the capacity left of its candidates (three); a second-round
link on both places' choices (four). The relative-neighbourhood test looks within the pair (one);
the path search stays within 3 ranges of the midpoint (3.5 from either place) and uses the
first-round links between the places there, which depend on the places within one range of them:
4.5. Nobody alone: a place's first-round links (two), seen from its nearest candidate three. So
`LINK_RADIUS = max(4, CONNECT_AREA + 1.5)`: a search area of 2.5 ranges or less keeps four.
tests/js/jumps.test.ts checks it against a plain implementation of these rules and that every place
at least `LINK_RADIUS` ranges inside a part of space has the links of the whole; around the Sun (a
faction region of 73,520 places, parts of it computed alone) no place differs that lies more than
three ranges inside.

## Computation region

* The network is computed from the loaded, shown stars within `R + M` of the view centre, where `R`
  is the visible radius and `M = 4.5 · jumpRange` the margin (`LINK_RADIUS`, see above): every place
  in the visible sphere then has exactly the links of the whole sky, whatever the view centre.
  (With the greedy selection before 1.31 the margin was three ranges, and two centres 0.3 `R` apart
  could differ in a link now and then, e.g. 1 of 2,063 at 50 ly.)
* Drawn are all links of the region. Their opacity fades towards the edge of the visible sphere
  like the stars (smoothstep from `0.85 R` to `R`, per fragment, around the current view centre),
  so a link to a star outside the sphere ends at its edge and links outside it are not seen. The
  view can therefore move by up to `M − jumpRange` (3.5 ranges) between computations without
  links missing at the leading edge of the sphere.
* While the network is on, the level-of-detail selection uses the radius `R + M` instead of `R`
  (same point budget), so that the stars just outside the visible sphere are loaded too; they stay
  invisible because the star shader fades them out at `R`. This wider selection is used only when
  it is complete (every node that touches the region fits the budget, `selectWithMargin`);
  otherwise the selection is exactly the one for `R` alone, so the network never costs stars inside
  the visible sphere. (A complete wider selection holds every node that touches the sphere, which is
  what `R` alone selects then too.) Checked with the real tiles (camera at 2.2 `R`, 800 px, `R`
  from 20 to 1,000 ly, low and medium detail, two centres): the stars inside `R` are the same with
  the network on and off; always using `R + M` had cost up to 45 % of them.
* If the region holds more than 150,000 places or 1.5 million candidate pairs, the network is not
  computed and the settings show a hint to reduce the radius. The stars are grouped into places on
  the main thread (that needs their data), the links are computed in a worker
  (`computeNetworkAsync`, `src/network/links-async.ts`; without workers on the main thread); the
  map shows the last network meanwhile, and a result that a newer computation (or switching the
  network off) has overtaken is dropped. Measured in a browser (4-core container, software
  rendering, default settings, 1.33), in all and on the main thread: 20 ly (2,100 places)
  12–88 ms, 4–26 ms; 100 ly (23,500) 63–88 ms, 19–38 ms; 150 ly (58,000) 0.14–0.19 s, 44–64 ms;
  200 ly (115,000) 0.24–0.6 s (once 1.2 s), 86–142 ms. 1.32 measured alongside (a margin of four
  ranges) took 7–116 ms, 48–308 ms, 0.11–0.14 s and 0.21–0.39 s: the wider margin costs some
  5–20 % (medians), the links per place take as long. With the default detail level the limit is
  reached at about 220 ly.
  After such a result the level-of-detail selection goes back to `R` alone (the region's extra
  stars are of no use) until the network is switched on again, the jump range or the shown stars
  change, the radius drops below 90 % of the one that failed (not on every step of a zoom: each try
  loads the whole region and computes in vain), or the view centre has moved by more than `R`;
  then it tries again.
* If the point budget cuts the level-of-detail selection inside the region (not every node that
  touches the region is selected), the network is not computed either, because its links would
  change with the camera position; the settings ask to reduce the radius or raise the detail
  level. With the default detail level this happens beyond about 250 ly (the place limit comes
  first), with the phone default (low) beyond about 150 ly.
* Recomputed (throttled, at most every 250 ms and spaced by 4× the last computation's time on the
  main thread, never while one is still in the worker) when the view centre has moved by more than
  5 % of `R`, when nodes are loaded or evicted, when a setting that affects the network changes,
  and when attributes change (capacity by attribute, hidden stars). A computation that took more
  than 50 ms on the main thread waits until the view has rested for 300 ms (or the centre has moved
  by `min(0.3 R, M − jumpRange)`, where the drawn links stop covering the sphere), so that moving
  the view stays smooth.
* **Zooming.** The radius follows the zoom by default (radius = camera distance / 2.2, updated in
  steps of 1 %). While the radius changes (and for 300 ms after) and the drawn links still cover
  the visible sphere (`offset + R ≤ R₀ + M − jumpRange`, `R₀` the radius of the last
  computation), no computation runs at all, however fast: zooming in never needs one, zooming
  out only once the sphere grows beyond the drawn links (and then a slow one still waits for the
  view to rest). After the zoom, too, a radius change (or a level of detail that only drops nodes)
  computes nothing while the network is complete and its region holds the one the view needs
  (`offset + R + M ≤ R₀ + M`) without being more than 1.5 times as large (`networkServes` in
  `src/network/places.ts`); so zooming in tick by tick from 160 ly to 98 ly computes nothing (it
  used to compute after each tick: 40–200 ms), and the next tick computes the smaller region once. Measured in a browser (software rendering): a 6 s wheel zoom out and back in
  around 40 ly ran no computation instead of 17 of about 25 ms; a 3 s zoom out from 20 to 59 ly ran
  two; zooming from 150 ly out past the limit (235 ly) and back to 150 ly ran none during the zoom
  and one after it. A 2.9 s wheel zoom from 20 to 300 ly (with the drawing switched off, so that
  frames come at a real rate) ran two computations (at 40 and 61 ly, 40–55 ms), the zoom back in
  none; the app's own work per frame was 3 ms (median) and 24 ms (95th percentile) out, 1.3 and
  10 ms back in.

## Display

* Thin lines (`THREE.LineSegments`, vertex colours with alpha), positioned relative to an origin
  near the view centre so that float32 precision is not lost far from the Sun.
* Colour (`jumpColor`): `stars` – each end takes the current colour of its star (temperature or
  data layer, so faction colours show), `uniform` – a calm teal (apart from the blue grid and
  height lines), `length` – short to long links on a palette. Opacity: `jumpOpacity`, lowered
  automatically when many stars are in view (factor `√(1500 / stars in view)`, at least 0.2), like
  the faint stars, so that dense regions stay readable.
* The links of the selected star's place are highlighted (accent colour, full opacity); the other
  links are dimmed to 45 % meanwhile, but only while the selected place lies within `R` of the view
  centre (outside, its links are faded out and nothing would explain the dimming).
* The info card lists the selected star's links: partner name (or designation) and distance,
  sorted by distance. Clicking one selects that star and centres the view on it; the keyboard
  focus moves to the new card's title, so one can walk the network with Tab and Enter.
* The status line in the settings counts the places inside the visible sphere and their links,
  with singular forms ("1 star or system in view, 7 links").
* The legend shows a line sample "Jump link ≤ 9 ly" while the network is on.
* Keyboard: **J** toggles the network.
* While a route is shown (`ROUTES.md`) and the visible radius is larger than `3 · range`, the
  network is neither drawn nor computed, and its margin is not loaded; the legend and the status
  line in the settings say so. The info card then lists the links of a star near the route from
  the route's corridor network (the links of places within the search width of the segment are
  those of the full network); for other stars it says that the network is not computed this far
  out, with a button that zooms in to the star (and, with the network switched off, one that
  switches it on). Zoomed in again, it is computed for the current view.

## Settings

| key | default | control |
|---|---|---|
| `jumps` | `true` | checkbox "Jump network" |
| `jumpRange` | `9` | slider 2–25 ly |
| `jumpFaint`, `jumpSun`, `jumpBright` | `2`, `6`, `12` | sliders 0–20 ("faint stars", "Sun-like stars", "bright stars (from about 30 L☉)"; by attribute: "lowest value", "highest value") |
| `jumpBy` | `''` (luminosity) | select: luminosity or a numeric attribute |
| `jumpHub` | `1` | slider 0–2 "prefer big stars" |
| `jumpConnect` | `true` | checkbox "connect everything in range" |
| `jumpColor` | `'length'` | select |
| `jumpOpacity` | `0.6` | slider |

Settings are stored as differences from the defaults (see `src/settings.ts`), English and German
texts in `src/i18n.ts`.
