# Changelog

Every round of changes that goes live raises the version by 0.01 (README, *Versions*).

## 2.10 (2026-12-11)

* The moons are where JPL's satellite ephemerides put them (JUP365 for Jupiter's, SAT441 for
  Saturn's, and so on): the moons with a known size from 1850 to 2150, the small ones from 1990 to
  2060, beyond those years going on along their orbits. Before, their mean orbital elements put
  many of them far from their true place on their orbit. Each moon's card names its ephemeris.
* A planet with large moons is drawn at its own centre, beside its system's centre of mass by its
  moons' pull, and its moons around it, as JPL gives them.
* The planets, the Moon and the moons are drawn for the clock's date in JPL's time scale: the clock
  runs on UTC, JPL's ephemerides on TDB, 69 seconds later today (more than a thousand kilometres of
  the Earth's orbit).
* Info: *Where the data come from* explains, for readers without a background in astronomy, which
  sources the map takes its stars, planets and moons, galaxies and spacecraft from, by which rules,
  why, and what it does where sources disagree; *About the map* and *Sources & licences* are buttons
  of their own.

## 2.09 (2026-12-11)

* A Gaia star that SIMBAD knows by an HD number is called and designated by it (HD 173195, not
  BD+04 3857 with a Gaia number), unless another star of the map has that number; the
  Durchmusterung number stays an alternative name.

## 2.08 (2026-12-11)

* The planets are back on the map: 2.07's planet file carried the Solar System's planet numbers
  where their orbits belong, and the map then showed no planets at all. Now the planets and the
  Moon are drawn from DE440 as 2.07 describes, and a planet file of another form no longer takes the
  planets with it (they then keep their mean orbits).

## 2.07 (2026-12-11)

* The planets and the Moon are where JPL's ephemeris DE440 puts them (1850 to 2150): JPL's current
  reference for the Solar System, from radar, spacecraft tracking and lunar laser ranging, instead of
  fixed mean orbits. Each is drawn on its orbit of the date, exactly through it, and its card says
  where its position comes from. Before 1850 and after 2150 the planets follow JPL's approximate
  orbits for 3000 BC to AD 3000, which also change with time.

## 2.06 (2026-12-11)

* A planet, moon or star the view is centred on stays exactly in the centre while the clock runs,
  also at a month or a year per second: everything a frame draws (and the view that follows) is
  for one and the same moment; before, the object was drawn a moment later than the view moved, so
  that it seemed to jump about the centre.
* Stars that SIMBAD lists without a parallax of 10 mas or more (Gaia DR4 brought them within 100 pc,
  or DR3 measured none) get their names and identifiers too, looked up by their Gaia numbers.
* A catalogue entry without a usable distance gives its names and numbers (HD, Tycho, Hipparcos) to
  the Gaia star at its position, of the same brightness, instead of being dropped.

## 2.05 (2026-12-11)

* Beyond 200 pc too, a star of DR4's source-environment pipeline counts only where DR3 confirms
  its parallax: many such solutions, of faint sources above all, put stars far from where they are
  with errors much smaller than Gaia measures at their brightness. A star DR3 measured precisely
  stays with DR3's values.

## 2.04 (2026-12-11)

* A catalogue star takes the values of a solution of DR4's source-environment pipeline (close
  pairs, which DR4 gives neither a parallax bias nor a RUWE nor a reliability flag) only where it
  agrees with DR3's parallax: such a solution put HR 7637 (Gliese 773.3) at 15 pc instead of 22,
  inside 20 pc.

## 2.03 (2026-12-11)

* Stars whose Gaia DR3 entry has no G magnitude (or one that DR4 measures quite differently) are
  found under their DR3 numbers in DR4 too: a DR3 and a DR4 source closer together than Gaia can
  tell two sources apart are one star, whatever their magnitudes. Between 20 and 200 pc such a star
  was on the map twice (as the catalogue's star and as a DR4 star), and the catalogue's stars among
  them, nearby brown dwarfs such as 2MASS J0835−0819 too, kept DR3's values.

## 2.02 (2026-12-11)

* The 20 pc census takes Gaia DR4's values wherever DR4 measures an object more precisely than the
  census's own source, mostly Gaia EDR3 (the census dates from 2023): found by the object's Gaia
  number, else by its position (bright stars with Hipparcos values, ground-based parallaxes), and
  the components that share their system's parallax follow. Their cards name Gaia DR4.
* Binaries with an acceleration solution in DR4 are found under their DR3 numbers again: the
  archive measures their distance from their DR3 source without their motion. Within 200 pc a
  fast-moving one was on the map twice (as the catalogue's star and as a DR4 star), and the
  catalogue's stars among them kept DR3's values.
* Within 20 pc the map keeps the DR4 stars the census lacks where DR4 measures them precisely:
  stars that DR4 places inside 20 pc for the first time (binaries whose orbit solutions give their
  true distance) and companions DR4 resolves. A source without proper motion, an artefact this
  close, stays out (docs/GAIA_DR4.md).
* Notes for working on the repository: every object as correctly as it is known, each value from
  the most precise source (CLAUDE.md).

## 2.01 (2026-12-10)

* The stars within 200 pc come from Gaia DR4 too, and so do the Gaia values of the other catalogues'
  stars (AT-HYG's Tycho-2 and Hipparcos stars, the GCNS) at any distance, wherever DR4 measures them
  more precisely than DR3: their positions, parallaxes, proper motions and colours, and DR4's radial
  velocities, with which many more stars move in three dimensions. Within 200 pc the map shows every
  star that DR4 measures reliably to better than 10 %, also those DR3 lacks or measured worse; a
  star DR4 measures worse or not at all keeps its DR3 values, and within 20 pc the census keeps its
  own (docs/GAIA_DR4.md).
* A star's card names Gaia DR4 also next to the catalogue the star comes from (*AT-HYG, Gaia DR4*).
* The data build downloads the new DR4 data first; until it is complete, those stars keep their DR3
  values.

## 2.00 (2026-12-10)

* The stars beyond 200 pc come from Gaia DR4, whose parallaxes are about 1.4 times and whose proper
  motions about 2.7 times as precise: many more stars there have distances better than 1 %, and the
  map shows them. Binaries, which DR4 gives solutions of their own (an orbit or an acceleration),
  are among them, as are the stars of DR4's other pipelines, and every star is on the map once. A
  star keeps its "Gaia DR3 …" designation, and with it its names, planets and imported attributes;
  a star DR3 did not have is designated "Gaia DR4 …". A star that DR4 measures worse (beyond the
  1 % limit) or not at all stays, with its earlier values (docs/GAIA_DR4.md).
* A star's card names the Gaia release its values come from.
* The Gaia archive's download goes on when the archive, while its database is failing, says it
  cannot parse a query it has answered for other pieces; a query it really cannot parse still stops
  after a few seconds.
* A data build no longer waits half an hour for HyperLEDA when its server does not answer cloud
  servers at all (at other times it refuses them at once); the galaxies published so far stay, as
  before.
* The changelog describes the changes without measured figures that depend on the settings
  (faction histories, link counts, timings, route results); they are kept in
  `tools/MEASUREMENTS.md`.

## 1.36 (2026-12-10)

* The Gaia DR4 download goes on after an error answer that the Gaia archive gives now and then to
  a query it can run (the first run stopped there); only a query it cannot parse stops at once.

## 1.35 (2026-12-10)

* The build of the map's data downloads Gaia DR4 in the background, for the switch in version
  2.0; the map itself is unchanged. The first download takes hours and goes on over the next runs.
  With DR4 the stars beyond 200 pc also include the binaries and the stars of DR4's other
  pipelines that its main table gives no visibility periods, every star once, and no star of the
  DR3 selection is lost (docs/GAIA_DR4.md).
* Downloads from the Gaia archive ask for smaller pieces where the archive stops a query at its
  time limit, ask for three pieces at once, and stop at a deadline so that the rest of the build
  has time; a query the archive cannot parse is no longer asked again for an hour.

## 1.34 (2026-12-10)

* New slider in the jump network's settings, *Look for detours within* (shown while *Connect
  everything in range* is on): how far around two stars in range the network looks for a detour
  before it links them, from 1 to 6 jump ranges in steps of half a range, 3 by default. The farther
  it looks, the fewer such links; beyond 2.5 jump ranges the map also takes in more stars around the
  view, and a faction's region grows in larger balls. Changing it computes the network, routes and
  factions again.
* The documentation describes how things work, without measured figures (faction histories, link
  counts, timings), which depend on the settings; they are kept for development in
  `tools/MEASUREMENTS.md`.

## 1.33 (2026-12-10)

* *Connect everything in range* looks for a detour within three jump ranges of a pair (before 1.5)
  before it adds the pair as a link, so it adds fewer links where a detour exists anyway. Its search
  goes out from both stars at once and so takes no longer than before, with the same answer as a
  search from one side.
* A star's links now depend on the stars within 4.5 jump ranges of it (before four): the margin
  computed around the visible sphere and around a route grows by half a jump range, and a
  faction's balls by a jump range (so there are fewer of them, each taking a little longer).
* With exponential jump costs a faction's first steps can change where such a link is gone.

## 1.32 (2026-12-05)

* The links of the map's jump network and of a route's corridor are computed in a background
  thread, as a faction's were already: the map goes on meanwhile and shows the last network until
  the new one is there. The main thread now needs much less time for it.

## 1.31 (2026-12-05)

* The jump network's links depend only on the stars and the link settings, never on the part of
  space computed or the order in which it was: a star's links depend only on the stars within four
  jump ranges of it (docs/JUMP_NETWORK.md, "Which links"). The map, routes and the factions'
  regions have the same links wherever they overlap, and a faction's region grown ball by ball
  has exactly the network computed for it at once (before, a few links differed, some of them deep
  inside the region).
  * The capacity links are chosen in two rounds of mutual choice (each star picks the partners it
    likes best, by the same weighted distance as before; a pair that both pick becomes a link)
    instead of greedily over the whole region. Most links are the ones chosen before.
  * *Connect everything in range* adds short links between neighbours that are not yet connected
    near each other (more than the fewest that would join the groups, which it added before);
    without it, a star without a first-round link gets one to its nearest neighbour.
  * The margin computed around the visible sphere and around a route grows from three to four jump
    ranges, and a faction's balls by two jump ranges (so there are fewer of them). The map's network
    takes longer to compute.

## 1.30 (2026-12-05)

* HyperLEDA's answers for the NED-D galaxies (their positions, PGC numbers, sizes and types) are
  published with the galaxies, and a data build takes them from the site when its cache lacks
  them. NED-D never changes, so once HyperLEDA has answered again (it has refused requests from
  cloud servers since 4 December), no later build needs it; until then the galaxies published
  on 16 November stay.

## 1.29 (2026-12-04)

* A system one faction holds is now closed to the others also when its colony or station gets
  another of the system's stars only with a later ball of its region (a star of a node that could
  not be loaded at first): another faction that had that star in a place of its own could settle
  it too.
* After a ball of a faction's region failed, the faction settles by the targets the ball's stars
  left: a single star that a close companion from that ball made a pair is no place to settle with
  *only single stars*; the faction could read the targets from before the ball.

## 1.28 (2026-12-04)

* A faction's region takes its stars where they were in 2016, the catalogue's epoch, not where the
  clock had moved them when the region grew: the same parameters now always give the same region
  and history, however the clock was run. The jumps drawn between a faction's systems move with
  their stars, so they meet them at any date (they stayed where the stars stood when the region
  grew there).
* A system one faction holds is closed to the others by any of its stars, also when another
  faction's region has it by another star or gets some of its stars only as it grows; two factions
  could hold the same system before.
* A star of a new ball joins an older place as within one ball, when it lies closer than 0.1 ly to
  one of the place's stars (a close pair, or a chain of close stars, that the edge of an older ball
  parted) or belongs to a multiple system one of whose stars the place has (also when that star
  is not the place's own): it no longer becomes a place of its own less than a tenth of a light
  year away, nor splits a system in two places. The place then takes its class and capacity from
  all its stars, by the jump network's rule (also by an attribute).
* A place a hair less deep inside the region than its margin no longer stays at the edge for good
  (its region grew there again and again with balls that added nothing), and a ball that cannot be
  added no longer stops the simulation of all factions: that region grows no more, and its faction
  settles what is left within it.
* A star's card shows a faction's new name at once.
* The data build asks the Gaia archive again, in halves, for a piece of a table that comes back
  short (the archive cut some off on 4 December, which stopped the build of 1.27).
* When a source of the galaxies is down or refuses, the galaxies published so far stay and the
  rest of a new version goes online; before, the whole version stayed offline. HyperLEDA, which
  places the NED-D galaxies, has refused requests from cloud servers since 4 December (which
  stopped the first build of 1.28), so the galaxies of 16 November stay for now.

## 1.27 (2026-12-03)

* A faction's region is no longer a sphere of at most 500 ly around its home: it grows ball by
  ball wherever the faction's search reaches its edge, with no limit in distance, so it follows the
  faction's arms. Only the links around a new ball are computed (the rest of the network stays as
  it is), and the simulation goes on where it was instead of searching again from all its systems.
  A region holds at most 900,000 places; once it has them, its faction ends when nothing is left
  within its reach there.
* While a region grows, the panel says how far from home it then reaches; a region with its most
  places says so (*its region has its largest size*).
* A faction's new name or colour only draws it again. Its other parameters (and the jump costs)
  start its region anew, as the region follows the history: the same parameters always give the
  same history.

## 1.26 (2026-11-16)

* A faction's region grows again as soon as its search for the next route reaches the edge, not
  only once the region is filled: the faction grows with its far-reaching arms, as in a network
  without an edge (up to 500 ly).

## 1.25 (2026-11-16)

* A faction no longer has a fixed region: it starts in 100 ly around its home, and once nothing is
  left within reach there, its region grows by a quarter (up to 500 ly) and it goes on. It stops
  at its *most colonies* (a new parameter, 50,000 by default, in place of the region) or when
  nothing is left within reach in 500 ly.
* While a region grows, the faction's simulation waits; the panel says so.

## 1.24 (2026-11-16)

* Large factions no longer dim the other stars at any zoom: the stars shown only because a faction
  (or the filter) has them no longer count as stars in view, which made the faint stars of the
  whole view fainter (by up to half), nor for the exposure.
* Number fields (a faction's first year, region; the filter's radius) are shown without thousands
  separators: "2.026" was read back as 2.026 when the field was changed. A year typed as "2.030"
  is 2030.

## 1.23 (2026-11-16)

* Zoomed far out over large factions, the other stars no longer fade away: the automatic exposure
  measures the stars' own light, not the thousands of faction rims, and far away a faction's star
  (only a point there) takes its faction's colour instead of a rim. Faction and filter stars below
  the level of detail are drawn fainter.
* A faction's region can be up to 500 ly (before: 250 ly). Its network is computed while the map
  goes on, partly in a background worker, and needs much less memory than before; the simulation
  also pauses within long route searches, so the map keeps running.
* Long faction names and figures in the legend wrap instead of being cut off.

## 1.22 (2026-11-16)

* Factions no longer freeze the map at a fast clock: their simulation is much faster, it takes at
  most a few milliseconds per frame and catches up over the next frames (the panel says so
  meanwhile), and new colonies and stations are added to the drawing instead of drawing all again.
* Once a faction has settled everything within reach and all its colonies earn their maximum, its
  later years are not simulated one by one (its pool grows by the same income every year): the
  clock can run at any speed, up to two million years ahead.

## 1.21 (2026-11-16)

* The legend shows each faction's income per year ("+3,591.6 credits a year"), with the credits in
  the pool after it; colonies and stations on the line above.

## 1.20 (2026-11-16)

* New factions: *New faction* under Layers → Factions asks for a name and a home star (a named
  star, or the star selected on the map) and gives the Solar Empire's parameters and the next free
  colour; factions can be renamed and deleted. Several factions grow together, buying their jumps in
  turn, and a system one of them holds is closed to the others.
* The legend lists the factions with their colours and the year's colonies, stations and credits;
  a star's card shows under Attributes its faction, colony or station, and since when.
* Simpler parameters: a colony earns the income step in its first year and as much more each year
  (0.1 by default, at most 10 a year); the jump costs are those of the jump network for every
  faction (linear by default: exponential with k = 2 as before is set there).
* The Solar Empire is turquoise, and the factions are off until switched on (which shows the
  legend). Parameters stored by 1.19 are not read again.

## 1.19 (2026-11-16)

* Factions: the Solar Empire grows from the Sun along the jump network, for the date on the clock.
  Every colony earns credits (1 in its first year, 0.2 more each year, at most 100; the Sun from
  2027), and the pool pays for the jumps of the cheapest route to the next F, G or K single star
  (exponential costs, k = 2): a station on every system on the way, a colony at the end. With the
  clock at a year per second or faster you watch it spread. Colonies get a wide rim in the
  faction's colour, stations a thin one, and the jumps are drawn as lines. All of it can be set
  under Layers → Factions.

## 1.18 (2026-11-16)

* Route costs simpler: a jump of d light years costs d^k (polynomial) or k^(d − 1) (exponential,
  a checkbox), with one slider for k. A jump of one light year costs 1 either way; k = 1 is the
  shortest way (polynomial, the default) or the fewest jumps (exponential), so the route box no
  longer needs its choice of fewest jumps or shortest distance. For k other than 1 it shows the
  route's total cost.
* New defaults: distance uncertainty up to 5 % (named stars stay), brown dwarfs shown, jump lines
  at 50 % opacity.
* Filter: "Systems" with only single stars, only multiple systems, or both.
* The example factions are removed (the site's attribute dataset): factions are being redesigned.

## 1.17 (2026-11-16)

* "Always show named stars" (Stars, under the distance uncertainty; on by default): with the
  uncertainty set to 1 %, Betelgeuse, Rigel, Deneb and the other named stars stay on the map.
* Route costs: a new slider under the jump network sets how a jump's length counts when routes are
  compared: linear (as before), polynomial (with an exponent) or exponential (with a factor). The
  dearer long jumps are, the more short jumps a route takes. The distances shown stay the real
  ones.

## 1.16 (2026-11-16)

* Multiple systems cleaned up: a double-star catalogue pair counts as a system only if the proper
  motions allow an orbit, not only the distances (with a very uncertain distance, almost any
  distance agreed). "Aldebaran C", a background star 2.7 times as far away, is no longer a member
  of the Aldebaran system. Every member is also checked against its system's best-measured star,
  so that chains of links no longer join stars that do not belong together.
* Double stars beyond 100 pc are recognised from the catalogue too: Beta¹ and Beta² Scorpii
  (Acrab and Acrab B) form one system now.

## 1.15 (2026-11-15)

* Zooming out is smooth again: since 1.13 most stars vanished for a moment and came back, because
  the parts of the view still loading counted as incomplete for the whole view. Nodes on their way
  no longer count.
* Filter list: the buttons (CSV export, remove marks) are above the list; with an attribute among
  the criteria (distance uncertainty, say) every star shows its value; the list sorts by distance,
  name, spectral class, planets or the attribute, ascending or descending, and the CSV export
  follows the order shown and includes the attribute.

## 1.14 (2026-11-15)

* Filter: a new tab in the settings lists the stars around the Sun or the view centre that meet
  criteria (spectral classes, brown and white dwarfs, known or potentially habitable planets, names,
  multiple systems, any attribute by value or range), nearest first: all M dwarfs with planets
  within 30 ly, say. The stars found get a gold rim on the map (also where the view's
  detail would leave them out), the others can be dimmed; a tap on a row flies to the star; the
  list can be exported as CSV.
* Prepared for Gaia DR4 (due on 2 December 2026): one setting takes the stars beyond 200 pc from
  DR4 instead of DR3, with DR4's parallax bias, its epoch J2017.5 and the DR3 designations of the
  same stars (the archive's DR3 neighbourhood table), so that names, SIMBAD links, planets and
  your attributes stay with their stars. A check tells when the archive has the release. About 7
  million instead of 4.4 million stars with parallaxes better than 1 % are expected
  (docs/GAIA_DR4.md).

## 1.13 (2026-11-15)

* No more square structures in large views at low detail: only the stars bright enough to be
  loaded everywhere in view are drawn, so the density is even (the parts of the view are loaded in
  the order that brings this limit down furthest).
* Many stars in view no longer merge into one white blob: the stars' light is added up in a
  half-float buffer and compressed softly, faint stars are dimmed more in crowded views, and an
  exposure meter darkens the picture when large parts of it would be overexposed.

## 1.12 (2026-11-11)

* 3.6 million more stars: every Gaia DR3 star beyond 200 pc whose parallax is better than 1 %
  (4.4 million, the others were on the map already), half of them within 1,400 ly, nine in ten
  within 2,200 ly, the farthest at 4,100 ly. The map holds 7.9 million stars now; zoomed out to a
  few thousand light years the disk of the Milky Way around the Sun shows. These stars are named by
  their Gaia DR3 number; the star data grew from 203 to 331 MB (loaded only where you look).

## 1.11 (2026-11-10)

* Zoomed in to a moon (Naiad, say), its planet and the moons no longer vanish once the planet lies
  outside the visible sphere: a planet or moon is drawn while its surface lies within about the
  screen's height of the view centre.
* A tap on a galaxy picks that galaxy also far out with another galaxy at the view centre (the
  sizes on screen were computed with a scaled depth, so that every galaxy seemed to cover the
  screen); the galaxy under the finger wins, else the nearest. Star picking close up (a star drawn
  at its true size) had the same fault.

## 1.10 (2026-11-10)

* Galaxies from NED-D, the NASA/IPAC Extragalactic Database's list of redshift-independent
  distances: 158,881 galaxies instead of 56,521, out to 3 billion light years (102,350 more, among
  them 1,234 NGC and 429 IC galaxies and 7 Messier objects that had no distance on the map so far).
  Positions and PGC numbers come from HyperLEDA. Cosmicflows-4 stays the reference for its
  galaxies; NED-D replaces a distance only with a better method (supernovae or Cepheids for a
  Tully-Fisher distance, say). The galaxy card names NED-D among its sources.

## 1.09 (2026-11-10)

* Planets keep the size of their symbol while zooming in until their true size is larger (Jupiter
  no longer jumps to a small disc when its moons appear); the moons appear only once their orbits
  lie well outside the planet's symbol, and their orbits are fainter.
* *Monde mit unbekanntem Radius anzeigen* (settings, *Space*, off by default): the many small
  outer moons of Jupiter and Saturn only on request (41 of the 456 moons have a known radius).
* Large stars close up (Betelgeuse) no longer turn half transparent or vanish when the view centre
  moves off their middle: they stay while any part of them is in the visible sphere.
* *Zentrieren* on a planet's or moon's card centres the view on it and follows it (it used to fly
  to its star).
* A route begun with *Ziel*: every double tap chooses a new start; begun with *Start*: a new
  destination.
* The *Sprünge* tab is no longer empty: zoomed out with a route shown, the stars near the route
  list their links from the route's corridor; otherwise it says why there are none, with a button
  to zoom in (or to switch the jump network on).

## 1.08 (2026-11-10)

* Close to a planet, it stays on its orbit line: the line was a polygon whose corners lay up to
  17,000 km off the ellipse (Mars); now it runs exactly through the planet (and each moon).
* Close to a far star (Barnard's Star, say), the star is no longer drawn twice and its label no
  longer jumps: discs, labels, picking and the jump lines use the star's exact position, not one
  rounded by up to a millionth of a light year.
* With only a destination set, a double tap on a star makes it the start.
* The star card's buttons have short labels (*Zentrieren*, *Planeten*, *Start*, *Ziel*, *SIMBAD*)
  and fit in one row; the long text shows as a tooltip.

## 1.07 (2026-11-09)

* Moons: the Solar System's 456 known moons (JPL), on their orbits around their planets, down to
  19,000 km (Phobos); in the search, with a card each. The view follows the planet it is centred on.
* The star card has tabs: *Kurz* (distance, change of distance, luminosity: a small card),
  *Position* (with speed and change of distance to the Sun, km/s), *Stern*, *Attribute*, *Sprünge*;
  the last one chosen stays.
* A route is planned again when the date changes and the stars have moved.
* With a route started, a double tap on a star makes it the destination.
* The clock's speed in short ("10.000 Jahre/s"): the slider keeps its size.
* Spacecraft far out: their distance in light years, the signal time in days or years.

## 1.06 (2026-11-09)

* The stars move: from their measured velocities (proper motion, distance and, for most stars
  within 650 ly, the radial velocity), in straight lines, up to two million years into the past or
  future. The clock is on the map whenever stars are, with speeds up to 100,000 years per second;
  a tap on the date lets you type a year. The view follows the star it is centred on (planetary
  systems move with their star), and the star card's distance follows too.
* Galaxies whose catalogue names no distance method show the paper the distance comes from (the
  Large Magellanic Cloud: Pietrzynski 2019), with a link.
* The *Known planets* legend: the Sun first, short texts.
* *Luminosity* and *Absolute magnitude* without the explanations in brackets (no line break on
  phones).

## 1.05 (2026-11-09)

* Shared links carry the date the planets are drawn for (and the clock's speed).
* The Sun has a height line to the grid, like the other stars.
* *Earth* and *Sun* (View tab) are fixed views: the Sun in the centre, straight down onto the
  ecliptic, the Galactic Centre to the left; *Earth* shows the inner Solar System (2 AU).
* The Milky Way's name is yellow, like the Sun's.
* Stars with planets: instead of coloured names, an optional thin rim right around the star
  (blue, green with a potentially habitable planet); the labels stay as they are.
* Colour by *Known planets*: blue, green, the Sun yellow, no colour scale; a tap prefers the
  coloured (and rimmed) stars over the grey ones nearby.
* *Distance from the Sun* left out of the layer menus; *Luminosity (all wavelengths)* and
  *Absolute magnitude (visible light)* say how they differ.
* Close up, stars are drawn at their true size once that is larger than their symbol.
* The explanation of the habitable zone moved into the help.

## 1.04 (2026-11-07)

* Fixed: close to planets (below about a hundred million kilometres) some phone graphics chips drew
  the planets, orbits and grid in place while their labels moved on. The picture now reaches the
  graphics chip in units of the camera distance, which those chips handle.
* The clock of the planets and spacecraft: its date is shown on the map (and on the planet and
  spacecraft cards, which now follow it); real time runs one second per second from any date;
  *Now* goes back to the present date (the speed stays), and a calendar button sets any date.
* Stars with potentially habitable planets: their names in green instead of the rings, only for
  stars that are on the map anyway; optionally the names of all stars with planets in blue.
* The habitable zone stands out more: lines along its edges, its outer band brighter.
* View tab: *Earth* (2 AU around it), *Sun* (10 light years) and *Galaxy* (the Milky Way from above)
  instead of *Back to the Sun*.
* Phones: the clock and the route box move above the planet, spacecraft and galaxy cards too.

## 1.03 (2026-11-07)

* Habitable zones: around every planet host whose temperature and luminosity are known, a green
  band (Kopparapu et al. 2013); the planet card says where a planet's orbit lies relative to it and
  tags potentially habitable planets (79); a switch marks their stars on the map.
* Spacecraft: Voyager 1 and 2, Pioneer 10 and 11 and New Horizons on their real trajectories (JPL
  Horizons), with a card each, in the search and in shared links.
* The level of detail is a slider like the other settings.

## 1.02 (2026-11-07)

* The search field says what it finds: stars, planets and galaxies (shorter on narrow screens).
* The last five searches instead of three.
* Stars four times larger by default.
* Settings: a new tab *Info* with the version, the controls, *About & sources*, the language and
  the reset; the data layers and the jump network together under *Layers*; the level of detail
  under *Stars*.
* About & sources: the text as whole sentences; star colours and sizes follow temperature and
  luminosity by default, and can follow other properties.

## 1.01 (2026-11-07)

* Shared links: the address holds the view, the selected star, planet or galaxy and the route;
  the new share button at the top sends or copies it. Opening a link restores all of it, also
  after a data update.
* The settings in five tabs: View, Stars, Space, Data, Jumps.
* Planet motion: one month per second by default, a slider from real time to ten years per
  second, and the same slider on the map when zoomed into a planetary system.
* About & sources: a longer text on the map being a map (sizes, colours and the Milky Way
  abstracted, assumed orbit values marked), and the sources of the planets and galaxies.

## 1.00 (2026-11-07)

The first public version, online at https://nathansyntronics.github.io/Galactic-Map/ since
2026-11-02:

* 4,266,557 stars from Gaia DR3, Hipparcos, the 20 pc census and AT-HYG out to about 650 light
  years, 101,846 of them named; systems and close pairs separated by their orbits.
* Data layers (colour and size by attribute, CSV import and export, factions), the jump network
  and route planning with a flyby along the route.
* All 6,428 confirmed planets with known host distance on their orbits, down to a zoom of a
  hundredth of an AU (distances below 1 AU in millions of kilometres).
* The Milky Way as a model and 55,877 galaxies out to about 1.5 billion light years.
* Search for stars, planets and galaxies; English and German.
* The version, shown at the bottom of the settings panel and in *About & sources*.
