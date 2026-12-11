# Galactic Map

An interactive 3-D map of the Sun's stellar neighbourhood, built from real star catalogues.

**Live: https://nathansyntronics.github.io/Galactic-Map/** (rebuilt from the catalogues on every
push, see *Deployment*).

* **Correct positions.** Every star is placed at its measured position: sky coordinates plus
  a trigonometric parallax from Gaia (DR4, or DR3 where DR4 measures a star worse or not at all),
  Hipparcos or the 20 pc census. The positions are
  converted into a heliocentric galactic coordinate system (X towards the Galactic Centre,
  Z towards the North Galactic Pole).
* **As many stars as possible.** Millions of stars are included:
  * every known object within 20 pc (65 ly), including brown dwarfs;
  * every star with good Gaia astrometry within 100 pc (326 ly);
  * every Gaia star within 200 pc (650 ly) whose parallax is better than 10 %, the binaries among
    them included;
  * every Gaia DR4 star beyond 200 pc whose parallax is better than 1 %, the binaries among them
    included, and the few such stars of Gaia DR3 that DR4 measures worse or not at all;
  * all Tycho-2 stars, which are the brighter stars, out to several thousand light years;
  * every star with a confirmed planet whose distance is known (Kepler, TESS and microlensing hosts
    too, from the NASA Exoplanet Archive).
* **The most common names first.** Each star is labelled with its most commonly used name:
  * the title of its English Wikipedia article, if that is a name or a designation up to a
    survey number ("Epsilon Eridani", "Gliese 436", "Luyten 726-8"); the IAU name, which then
    stays the first alternative, wins only over a title that is the IAU name plus a component
    letter ("Sirius A" -> "Sirius");
  * otherwise the IAU name;
  * otherwise a Bayer or Flamsteed designation, a historical catalogue name (Wolf 359,
    Lalande 21185), a variable-star name or a Gliese number;
  * catalogue numbers only when nothing else exists (survey numbers such as LHS, LP or the
    Luyten "L" numbers; a Wikipedia title that is an HR / HIP / HD number before them).

  Wikidata labels are only ordinary name candidates, never the Wikipedia tier. German names are
  the German article title when it is not a worse kind of name than the English one ("Lacaille
  9352" for "Gliese 887") or the German form of the English name ("Ny¹ Columbae", "Barnards
  Pfeilstern"). Components of a system are named after the primary ("Sirius B") unless they have
  a name of their own (Wikipedia, IAU, SIMBAD common name); the IAU name of a primary plus a
  letter becomes the primary's display name plus the letter ("Zeta Herculis B", not "Tianji B");
  no two stars carry the same display name (a resolved pair gets "CT Ceti A" / "CT Ceti B"), and
  a sub-component keeps its own letter ("Castor Ab", not "Castor A" next to "Castor Aa").
  The system label follows the primary's name, or the title of a Wikipedia article about the
  whole system ("Epsilon Lyrae"; its members keep their own names, "Epsilon² Lyrae A", or take
  the title with their letter, "40 Eridani A").
* **Explore by mouse, touch or keyboard.** Only stars within an adjustable radius around the
  view centre are shown (20 ly by default). The radius follows the zoom, so zooming out shows a
  larger region. Move the view centre and new stars stream in.
* **Your own data on the map.** Give stars attributes of your own (a faction, an economy value,
  a colour …), edit them on the map or as a CSV file, and colour or size the stars by them or by
  catalogue data such as the number of known exoplanets or the spectral class.
* **A jump network.** Stars up to a jump range apart (9 ly by default) are linked; bright stars
  get more links than faint ones. Every rule is adjustable.
* **Route planning** through the jump network, also between distant stars, such as from the Sun
  to Betelgeuse. A route can be flown, star by star.
* **Planets and moons.** Zoom into a star down to 19,000 km: all confirmed planets with a known
  host distance (6,428 around 4,818 stars; hosts that no star catalogue has, such as the Kepler and
  TESS stars, come from the NASA Exoplanet Archive) and the eight of the Solar System (where JPL's
  ephemeris DE440 puts them), on their measured
  orbits at their positions for today (or running faster), drawn larger than they are, like the
  stars, and the Solar System's 455 known moons (where JPL's satellite ephemerides put them; no exomoon is confirmed yet; the 414 small
  ones of unknown radius only on request, settings *Space*). Close pairs such
  as Alpha Centauri A and B separate ([`docs/PLANETS.md`](docs/PLANETS.md)).
  Below 1 AU distances are written in millions of kilometres. The habitable zone of each planet
  host is drawn as a green band, and potentially habitable planets are marked.
* **Spacecraft.** Voyager 1 and 2, Pioneer 10 and 11 and New Horizons, the spacecraft leaving the
  Solar System, on their real trajectories from JPL Horizons ([`docs/PROBES.md`](docs/PROBES.md)).
* **Galaxies.** Zoom out past the Milky Way (a stylised model with bar and spiral arms) to the
  Local Group, the Local Volume and some 159,000 galaxies of Cosmicflows-4 and NED-D, out to 3
  billion light years: every galaxy whose distance is measured independently of its redshift, in its
  true orientation and, like the stars, drawn larger than it is when zoomed out (the more
  luminous, the larger), with English and German names ([`docs/GALAXIES.md`](docs/GALAXIES.md)).
  At these scales the stars fade and only the Sun keeps its label.
* **English and German**, switchable in the settings.

## Using the map

| | Mouse | Touch | Keyboard |
|---|---|---|---|
| Rotate | left drag | one finger | arrow keys |
| Move | right drag / Shift + left drag | two-finger drag | W A S D, R / F (up/down) |
| Zoom | wheel | pinch | + / − |
| Details | click a star, planet or galaxy | tap | |
| Centre on a star, planet or galaxy (with a route begun: a star becomes its missing start or destination) | double-click | double-tap | |
| The Sun's neighbourhood (10 ly) | | | H |
| Names / grid / jump network / search | | | L / G / J / / |

Hold Shift for faster keyboard movement. A pinch only zooms: the view centre stays where it is
(a centred star stays centred); two fingers moved together move the view (and may zoom as well).
Which of the two a gesture is, is decided after the fingers have moved 10 px: a pinch changes the
fingers' distance at least about as much as it moves their midpoint.

The search finds stars, planets and galaxies by name or catalogue designation (exact names first, then
names that begin with what was typed; a name followed only by a generic word such as *Galaxy*,
*-galaxie* or *Dwarf* counts as exact: "Andromeda" finds the Andromeda Galaxy before Andromeda I); while the field is empty it lists the
last five stars picked from the search (newest first, kept in the browser). One picked before the
star catalogue has loaded says *Loading…* and is carried out when it arrives, unless you type or
pick something else first; if the catalogue cannot be loaded, the list says so and the next click
into the field tries again. Any press beside the open settings panel (a click, a tap, even one that
moves a little) only closes the panel: it selects no star and does not turn the view; the mouse
wheel still zooms. A click on the backdrop of a dialog closes the dialog. Beside an open star card
a tap selects the tapped star directly. A double-tap flies to a star also where the card opens
right over it: the second tap lands on the card and is taken as the double-tap. On a phone the route box and the star card step aside while the panel is open, so that such
a tap never lands on one of their buttons; while a star card is open, the route box moves to the
top of the screen in short form (start, destination, status), so that it is not hidden under the
card. A click anywhere on the bright disc of a large star (at large star sizes) selects that star.
Labelled stars come first when picking: a click on a star's name selects that star, and in
crowded views (zoomed out, many stars under the pointer) a labelled star within 18 px (30 px by
touch) wins over the fainter stars around it; where the view is not crowded, a click right on
another star still picks that one.

The settings are kept in the browser, but only the values you changed: phones and narrow windows
start with fewer stars and labels, and those defaults are never stored, so the same browser in a
wide window gets the normal ones. Each tab writes only the settings it changed, so zooming in an
older tab keeps what you set in another.

The settings panel (☰) has five tabs (the last one open is remembered in the browser):
* **View:** the visible radius (2e-9 ly, 19,000 km, to 2 billion ly), and whether it
  follows the zoom (on by default: radius = camera distance / 2.2, the framing of the start view;
  the radius slider then moves the camera; switched off, the radius stays where it is); *Go to*:
  the Earth (the inner Solar System, 2 AU around the Sun) and the Sun (10 ly), both seen straight
  down onto the ecliptic with the Galactic Centre to the left, and the Galaxy (the Milky Way from
  above, 100,000 ly); the labels; the galactic grid and the height lines (the Sun's too).
* **Stars:** brown dwarfs and white dwarfs (both shown by default); a maximum distance uncertainty
  (5 % by default), which
  named stars ignore unless switched off (Betelgeuse's distance is uncertain by 12.5 %); star
  size (0.2× to 12×, 4× by default), brightness and colour saturation; the level of detail (how
  many stars may be loaded at once; it matters only for view radii of a few hundred light years and
  more).
* **Space:** the planets (on) and how fast the time runs: a slider from real time (one second per
  second) over an hour, a day, a week, a month (the default), a year, ten, a hundred, a thousand
  and ten thousand to 100,000 years per second;
  the spacecraft (on); the habitable zones (on); a thin rim around the stars with known planets,
  blue, green with a potentially habitable planet (off; the labels stay as they are); the galaxies
  and the Milky Way model (both on).
* **Layers:** the data layers and the jump network (below).
* **Info:** the version, the controls, *About the map*, *Sources & licences*, *Where the data come from* (for
  readers without a background in astronomy: principles, stars, planets and moons, galaxies, spacecraft:
  their sources, the rules of selection and what the map does where sources disagree; `src/ui/data-guide.ts`),
  the language and resetting the settings.

### Shared links

The address in the browser always holds the view (centre, camera, radius), the selected star,
planet, spacecraft or galaxy, the route and the planets' date, so it can be bookmarked or sent; the share button at the top
(beside the search) sends it with the device's share sheet on phones and tablets, and copies it
elsewhere. Opening such a link restores all of it:

* `c`, `o`, `r`: view centre and camera offset (galactic ly), visible radius;
* `s` and `sk`: a star by its designation and its node and index; `p`: a planet by name; `g` and
  `gi`: a galaxy by designation and index;
* `rf`/`rt` with `rfk`/`rtk` and `rfp`/`rtp`: the route's start and destination (designation,
  node and index, galactic position), `rm=d` for the shortest distance;
* `t` and `ts`: the date the planets and spacecraft are drawn for (Julian date, to a second) and
  the clock's speed (days per second, 0 real time); left out while the clock shows now. `k`: a
  spacecraft by its key.

Node and index find a star at once; when they no longer hold that star (the star data has been
rebuilt since), it is found by its designation (and a route end near its position), so links stay
valid across data updates (`src/data/link.ts`).

### Time and star motion

A clock on the map (whenever the stars, planets or spacecraft can be seen) shows the date the map
is drawn for: *Now*, a calendar button for a day and, with a tap on the date, a year to type (two
million years either way; `−50000` or `50000 v. Chr.`). The stars move from their J2016.0
positions in straight lines with their heliocentric space velocities (proper motion and distance;
the radial velocity where known, from Gaia DR4 or else the catalogue (mostly Gaia DR3), else
0); members of a system move together. The Sun stays at the origin. The GPU moves the stars every
frame (velocity × time in the shader); labels, picking, the selection marker, the stars drawn at
their true size, the jump network's ends and the planets' host stars use double precision (the
float32 positions are off by up to a millionth of a light year far out, more than a close view's
width); the float32 positions follow a few times a second, and the nodes loaded reach as far as the stars may have come (100 km/s). The view follows
the star it is centred on (or flies to). Straight lines ignore the stars' orbits around the
Galactic Centre (some 230 million years): over a few million years the paths stay close.
Examples: Alpha Centauri comes closest (about 3.1 ly) some 28,000 years from now, and Ross 248 is
the nearest star (also about 3.1 ly) some 36,000 years from now; Gliese 710 passes
the Sun at about 0.2 ly in 1.29 million years. A route keeps the positions it was planned for. A
system takes the velocity of its member with the most reliable radial velocity (Gaia's first):
the catalogue's value for Alpha Centauri A is outdated, Proxima's from Gaia.

Star colours follow the effective temperature. Symbol sizes follow the luminosity; true
stellar diameters would be invisibly small. Only close up, once a star's real disc would look at
least as large as its symbol, it is drawn at its true size (from luminosity and temperature:
R ∝ √L / T²), limb darkened, for the eight largest on screen (`src/render/star-discs.ts`):
Betelgeuse some 800 solar radii (almost 4 AU), the Sun within a few million kilometres. Such a
star stays in the visible sphere as long as any part of it does (its surface, not its centre).

### Filter: finding stars

Under *Filter* in the settings, the map lists the stars within a radius of the Sun or of the view
centre (10, 30, 100, 300 ly or any value up to 3,000) that meet the chosen criteria, nearest first:

* spectral classes O, B, A, F, G, K, M, brown dwarfs (L, T, Y) and white dwarfs (none chosen: all);
* known planets, or a potentially habitable one;
* only stars with a name, only members of multiple systems;
* an attribute: a built-in one (temperature, luminosity, absolute magnitude, distance
  uncertainty) or one of your own, by a range of numbers or a text value (a faction, say).

"All M dwarfs with planets within 30 ly" gives 43 stars, from Proxima Centauri to Teegarden's
Star and beyond. On the map the stars found get a gold rim, whatever the level of detail (a star
too faint to be drawn at the view's detail is drawn anyway); the other stars can be dimmed. A tap on
a row selects the star and flies to it. With an attribute among the criteria, every row shows the
star's value of it. The list sorts by distance, name, spectral class, number of planets or that
attribute, either way (stars without a value last). It can be exported as CSV in the order shown,
with the designation as the first column (a column added in a spreadsheet can be imported back as
an attribute) and the attribute's values as the last.

The filter loads the octree nodes that reach into its sphere, coarse to fine, up to 48 MB (the
300 ly around the Sun take 39 MB, some 630,000 stars to search). A larger sphere is searched only
for its most luminous stars, and the list says so. Stars hidden by the settings (brown or white
dwarfs, the distance uncertainty) are not listed. `src/data/filter.ts` (criteria, nodes, search,
CSV), `src/ui/filter-box.ts` (the tab).

### Data layers and your own attributes

Under *Layers* in the settings, the star colours and sizes can follow any attribute:
* **catalogue data**: known exoplanets (NASA Exoplanet Archive), spectral class, temperature,
  luminosity, absolute magnitude, distance uncertainty;
* **your own attributes**.

Coloured by known planets, the Sun is yellow, stars with a potentially habitable planet green,
those with other planets blue and the rest grey (no scale); the size follows the number of planets. Luminosity
is all the star radiates (bolometric), absolute magnitude its visible light only (V band, at
10 pc): red dwarfs, most of the stars nearby, shine mostly in the infrared and are much fainter
visually than their luminosity suggests, so the two orders differ. Numbers are drawn on a colour
scale (four palettes, adjustable range, optionally logarithmic or reversed) and can set the
symbol size; text values get one colour per value; colour attributes
(`#rrggbb`) colour each star directly. Stars without a value are drawn grey and small, hidden, or
as usual; a tap prefers the stars that are not grey (and those with a planet rim). A legend explains the colours (hidden at first: *Show legend* in the settings shows
it, its × hides it again).

**Attributes** are managed under *Attributes & CSV…*: each has a name, a type (text, number,
colour) and optionally *whole system*: a value given to one star then applies to all stars of its
multiple system (it is stored on the system's primary star). Values are edited on a star's info
card or imported from a CSV file.

**CSV files** have one row per star. The star is named in the first column, or in a column
called `designation`, `Bezeichnung` or `name`: a name ("Sirius", "Barnards Pfeilstern") or a
catalogue designation ("HIP 32349", "HD 48915", "TYC 9007-5848-1", "Gaia DR3 …"). A key column
headed `designation [exact]` holds designations exactly as the values are stored (a star's
primary designation; for whole-system attributes the system's primary): such a file is imported
without looking the keys up, so it needs no name index. Every other column is an attribute. A tag in the header sets the type and the system flag:
`Faction [text, system]`, `Economy [number]`, `Flag colour [color]` (German: `[Zahl]`, `[Farbe]`,
`[Text]`); without a tag the type follows the values. Comma, semicolon and tab separated files
and decimal commas are recognised. **Translations:** a column `Faction [de: Fraktion]` gives the
attribute's German name and, in each row, the German form of that row's value (`[en: …]` for
English); the values are stored once, in the spelling of the main column, and shown in the
interface's language (a value typed in another language on the info card is recognised too).
They can also be edited under *Attributes & CSV… → Translate*. The export writes the same format: English with `,`, German
with `;` and decimal commas, so that spreadsheet programs open it directly. Try
[`docs/example-attributes.csv`](docs/example-attributes.csv).

Every star has a primary designation (shown under its name on the info card) that is unique in
the dataset; attribute values are stored under it, so they survive rebuilds of the star data.

The attributes are stored in the browser, in IndexedDB, with the values packed in typed arrays; data
of earlier versions in localStorage is moved over on the first visit, and where IndexedDB is
unavailable localStorage is used as before. A site can ship a dataset of its own as
`public/user/attributes.csv`: visitors see it until they change something, and *Back to the site's
dataset* returns to it. Visitors with data of their own do not download it (the app only checks that
it exists). With an `[exact]` key column it is applied right away, in steps so that the map stays
smooth; otherwise applying it first loads the name index (`search.json`, 16.5 MB, and
`systems.json`). Large files are fine: the CSV reader and the value index are built for hundreds of
thousands of rows.

This repository ships no such dataset at the moment (the example factions of earlier versions
were removed in 1.18).

### Factions

A faction grows from its home star along the jump network, year by year: every colony earns
credits (0.1 in its first year and as much more each year, at most 10), and the faction's pool
pays for the jumps of the cheapest route to the next F, G or K single star (the jump network's
route costs), with a station on every system on the way and a colony at the end. The map shows it
for the date on the clock: switch the factions on under *Layers → Factions* and set the clock to a
year per second or faster to watch the **Solar Empire** spread from the Sun from 2027 on. *New
faction* adds factions with any home star; they grow together, and a system belongs to one of
them at most. A faction's region grows with it along its arms, ball by ball, with no limit in
distance (up to 900,000 stars and systems), until it has its most colonies (50,000 by default) or
nothing is left within reach. Colonies get a wide rim in the faction's colour, stations a thin one, and the jumps
are drawn as lines; the legend shows each faction's colour, colonies, stations, income per
year and pool, a star's card its faction. See [`docs/FACTIONS.md`](docs/FACTIONS.md).

### Jump network

The jump network links stars that are at most the *jump range* apart (9 ly by default). It is
specified in [`docs/JUMP_NETWORK.md`](docs/JUMP_NETWORK.md):
* **Places.** A multiple system counts as one place; its members are never linked to each other.
  Stars closer than 0.1 ly (about 6,300 AU) to each other count as one place too, which covers
  binaries the catalogues do not mark as a system. Only the stars that are shown take part, so
  hiding brown dwarfs or stars without a value changes the network. A place is represented by its
  most luminous shown star.
* **Capacity.** Each place wants a number of links. By default it follows the luminosity:
  2 for brown dwarfs (log L ≤ −4.5), 6 for Sun-like stars, 12 for stars from about 30 L☉ up
  (log L ≥ 1.5), linear in log L in between (Sirius, 18.5 L☉, gets 11). It can instead follow a
  numeric attribute (yours or catalogue data) along the range of the attribute's colour scale;
  a higher value always gives more links, even when the colour scale is reversed.
* **Which links.** All pairs within the range are candidates.
  1. Each place orders them by the distance, weighted by `(kSun² / (k₁ · k₂))^h`, where `k₁` and
     `k₂` are the two capacities and `h` is *prefer big stars*.
  2. In two rounds of mutual choice each place picks as many of those it likes best as it has
     capacity (in the second round among those with capacity left); a pair that both pick becomes
     a link. With `h > 0` big stars are popular and become hubs.
  3. *Connect everything in range* then adds short links between neighbours that are not yet
     connected near each other (*look for detours within*: three jump ranges around the pair by
     default, adjustable), so that every star the range can connect is connected (without it, a
     place without a first-round link gets one to its nearest neighbour).

  The rule is local: a star's links depend only on the stars within a few jump ranges of it, never
  on the part of space computed or the order in which the data arrived, so the map, routes and
  factions all have the same links (docs/JUMP_NETWORK.md).
* **Region.** The network is computed from the stars within the visible radius plus a margin as wide
  as the links reach around the view centre, so every link inside the visible sphere is that of the
  whole sky, wherever the view is. The stars of the margin are loaded only when all of them fit the
  detail level's point budget, so the network never thins out the stars in the visible sphere. More
  than 150,000 places or 1.5 million candidate pairs are not computed, and neither is a region whose
  stars do not all fit the detail level (the settings then ask for a smaller radius). The links are
  computed in a background thread (the map shows the last network meanwhile); a slow computation
  waits until the view rests. Zooming in computes nothing while the computed region still holds the
  one the view needs, until it is 1.5 times as large; zooming out computes once the zoom pauses.
* **Display.** Lines coloured by their length (or in the stars' colours, or one teal) end at the
  edge of the visible sphere, fading out like the stars, and get fainter when many stars are in
  view. The selected star's links are highlighted (the others dimmed while it is inside the
  visible sphere), and its info card lists them with distances; a click on one (or Enter) goes
  there and keeps the keyboard focus in the card. **J** switches the network on and off.

Settings (section *Jump network*): jump range (2–25 ly), number of links by luminosity or by an
attribute, links of faint, Sun-like and bright stars (0–20), prefer big stars (0–2), connect
everything in range, line colour and opacity.

### Route planning

A route leads from one star to another through the jump network with the current settings. It is
specified in [`docs/ROUTES.md`](docs/ROUTES.md):
* **Start and destination.** *Start* and *Ziel* (*From here*, *To here*) on a star's info card set
  them, or, with one end set, a double tap on another star;
  the route box (bottom left, above the legend; full width on phones) shows them, the status and
  the result. Start, destination and mode are kept in the browser and the route is computed again
  after a reload. If the star data was rebuilt, each end is looked for by its designation near its
  stored position (any star), else in the name index (named stars).
* **Best route.** The route with the smallest sum of jump costs. A jump of d light years costs
  d^k (polynomial) or k^(d − 1) (exponential, a checkbox), with k set under the jump network
  (1 by default: polynomial, the cost is the distance, so the shortest way). Exponential with k = 1
  costs one per jump: the fewest jumps, among those the shortest way. A larger k makes long jumps
  dearer, so routes take more, shorter jumps; the route box then shows the total cost
  ([`docs/ROUTES.md`](docs/ROUTES.md), "Jump costs"). Ties are broken by the stars' stable keys,
  so the same stars and settings always give the same route, and swapping start and destination
  gives it reversed.
* **Long routes.** The network is computed along a corridor around the straight line, from the
  shown stars within `w` plus the network's margin of it, and the path is searched among the places within `w`.
  `w` starts at twice the jump range and is doubled while there is no path, up to 128 ly. The
  corridor's star data is loaded in addition to the view's, with a progress bar. If even the
  widest corridor has no path, the box says that the destination cannot be reached with this jump
  range and names the place the route got closest to; the partial route is drawn fainter, with the
  destination marked. Tiles the loader had given up on earlier are asked for once more; tiles that
  fail during the planning are reported with *Try again*.

* **Display.** A thick magenta line with ring markers at the waypoints, drawn whole, beyond the
  visible sphere. Start and destination are always labelled; waypoints in the visible sphere get
  labels by the usual rules, with a small priority. While a route is shown and the visible radius
  is larger than three jump ranges, only the route is drawn: zoomed out, the full network would be
  a tangle. *Show whole route* centres the view on the route and both chosen stars and zooms out
  until they fit.
* **Waypoints.** The box lists them with each jump's length; a click selects the star and flies
  there, close enough to see its links.
* **Flyby.** *Fly the route* flies along the route, one star every 0.5, 1, 2.5 or 5 seconds, the
  camera behind and a little above the direction of travel; *Stop* ends it, and the next start
  continues from there. Zooming and panning work during the flight.
* **Changes.** A change of the network settings, the filters or of data layers that hide stars
  computes the route again; the data of the last corridor is kept, so this takes a fraction of a
  second.

## Data sources

| Catalogue | Used for |
|---|---|
| [20 pc census](https://exoplanetarchive.ipac.caltech.edu/docs/20pcCensus.html) (Kirkpatrick et al. 2024, ApJS 271, 55) | everything within 20 pc: positions, parallaxes, spectral types, brown dwarfs, system hierarchy, names |
| [Gaia Catalogue of Nearby Stars](https://doi.org/10.1051/0004-6361/202039498) (Gaia Collaboration, Smart et al. 2021) | stars within 100 pc |
| [Gaia DR4](https://www.cosmos.esa.int/web/gaia/dr4) (ESA, December 2026), with the release's parallax bias | astrometry, colours and radial velocities of every star it measures more precisely than DR3 (the Tycho-2 / Hipparcos and GCNS stars among them); within 200 pc all stars with parallaxes better than 10 %, beyond 200 pc those better than 1 % |
| [Gaia DR3](https://www.cosmos.esa.int/web/gaia/dr3) (Gaia Collaboration 2023), parallax zero point after Lindegren et al. 2021 | the same where DR4 measures a star worse or not at all; the designations "Gaia DR3 …" |
| [Hipparcos new reduction](https://doi.org/10.1051/0004-6361:20078357) (van Leeuwen 2007) | parallaxes of bright stars whose Gaia solution is poor |
| [AT-HYG v4.0](https://codeberg.org/astronexus/athyg) and [HYG v4.4](https://codeberg.org/astronexus/hyg) (D. Nash, CC BY-SA 4.0) | 2.5 million Tycho-2 / Hipparcos stars, classical designations, Gliese systems |
| [IAU Catalog of Star Names](https://exopla.net/star-names/modern-iau-star-names/) (WGSN) | official proper names |
| [SIMBAD](https://simbad.cds.unistra.fr/) (Wenger et al. 2000, CDS Strasbourg) | identifiers, common names, object types and spectral types within 100 pc (the objects with a SIMBAD parallax of 10 mas or more, and those of the map's other stars within 100 pc, by their Gaia numbers) |
| [Wikidata](https://www.wikidata.org/) (CC0), queried via [QLever](https://qlever.dev/) | English and German Wikipedia article titles, the reference for the most common name |
| [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) (Planetary Systems Composite Parameters, DOI 10.26133/NEA13) | number of known planets per host star; the planets' orbits, radii and masses |
| [JPL planetary and lunar ephemeris DE440](https://ssd.jpl.nasa.gov/planets/eph_export.html) (Park et al. 2021, AJ 161, 105) | the positions of the Solar System's planets and the Moon from 1850 to 2150 |
| [JPL approximate planetary elements](https://ssd.jpl.nasa.gov/planets/approx_pos.html) (E. M. Standish) | the planets' mean orbits (cards), and their positions before 1850 and after 2150 |
| [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) satellite ephemerides (JUP365, SAT441, URA111, NEP097, MAR099, ...) | the moons' positions (Io, Titan and the others with a known size from 1850 to 2150, the small moons from 1990 to 2060) |
| [JPL planetary satellite mean elements](https://ssd.jpl.nasa.gov/sats/elem/) and physical parameters | the moons' mean orbits (cards), radii and masses |
| Kopparapu et al. 2013, ApJ 765, 131 (erratum ApJ 770, 82) | the habitable zones (computed from the stars' temperature and luminosity) |
| [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) | the trajectories of Voyager 1 and 2, Pioneer 10 and 11 and New Horizons |
| [Mamajek's dwarf sequence](https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt) (Pecaut & Mamajek 2013) | colour → temperature, bolometric corrections |

Galaxies ([`docs/GALAXIES.md`](docs/GALAXIES.md)):

| Catalogue | Used for |
|---|---|
| [Cosmicflows-4](https://doi.org/10.3847/1538-4357/ac94d8) (Tully et al. 2023, ApJ 944, 94) | distances of 55,877 galaxies (TRGB, Cepheids, SN Ia, SBF, fundamental plane, Tully-Fisher, …) |
| [Updated Nearby Galaxy Catalog](https://doi.org/10.1088/0004-6256/145/4/101) (Karachentsev, Makarov & Kaisina 2013, AJ 145, 101) | galaxies within about 11 Mpc: distances, Holmberg diameters, types, luminosities |
| [Local Volume Database](https://github.com/apace7/local_volume_database) (Pace 2025, v1.1.1) | dwarf galaxies of the Local Group and the Local Volume |
| [NED-D](https://ned.ipac.caltech.edu/Library/Distances/) (NED Redshift-Independent Distances v17.1, Steer et al. 2017, AJ 153, 37) | 293,568 distances of 150,802 galaxies from the literature: 102,350 galaxies more, and better distances for some listed ones |
| [HyperLEDA](http://atlas.obs-hp.fr/hyperleda/) (Makarov et al. 2014, A&A 570, A13) | positions and PGC numbers of the NED-D galaxies (by their names) |
| [2MASS Extended Source Catalog](https://irsa.ipac.caltech.edu/Missions/2mass.html) (Jarrett et al. 2000, IRSA) | sizes, axis ratios and position angles |
| [Wikidata](https://www.wikidata.org/) (CC0) | English and German names, catalogue numbers |

The generated star data contains data derived from HYG / AT-HYG and is therefore published
under **CC BY-SA 4.0**. The rest of the code is under the MIT licence.

## How it works

```
pipeline/   Python: download catalogues → cross-match → positions → physics → systems
            → names → LOD octree (public/data/)
src/        TypeScript + three.js web app
            bench-route.mjs – benchmark of the route search (synthetic and Sun–Betelgeuse corridors)
docs/       DATA_FORMAT.md – the binary format shared by both sides
            JUMP_NETWORK.md, ROUTES.md – specifications of the jump network and route planning
```

### Merging the catalogues

The pipeline (`pipeline/galmap/merge.py`) gives the sources this precedence:
1. the 20 pc census, its values Gaia DR4's where DR4 measures a star more precisely than the
   census's source (mostly Gaia EDR3): found by the census's Gaia number, else by position, and
   passed on to the components that share the parallax;
2. Gaia: DR4 where it measures the parallax more precisely (its error inflated by the RUWE, as
   below; corrected for DR4's parallax bias), else DR3 (corrected for the zero point of Lindegren
   et al. 2021);
3. the Hipparcos new reduction, where it is more precise than a poor Gaia solution (bright,
   saturated stars; Gaia errors are inflated by the RUWE before comparing);
4. Gliese distances for the few stars without either.

It handles the following cases:
* **Matching.** Stars are matched by Gaia source_id, then by HIP number, then by position with
  proper-motion propagation (one-to-one, closest pairs first).
* **Bad cross-identifications.** A Gaia link is rejected when the Gaia G magnitude is
  inconsistent with V; the rejected source then never supplies the distance.
* **Duplicates.** A catalogue entry without Gaia astrometry that coincides with a Gaia star in
  position, parallax and brightness is merged into it, with its names and identifiers; one without
  a usable distance (Gaia DR3 measured no parallax) when it lies within 1.5″ of the Gaia star and is
  as bright, so that a star DR4 measures keeps its HD or Tycho name.
* **Phantom neighbours.** Stars that old catalogues place certainly inside 20 pc but that the
  census does not confirm are removed. These are the result of bad Hipparcos or Gliese distances.
  A Gaia DR4 star the census lacks stays when DR4 measures it to better than 5 %, it moves across
  the sky as a star that close does, and no census object within 5″ may be that very star: DR4 puts
  a few stars inside 20 pc for the first time (binaries with an orbit solution above all) and
  resolves a few census objects into two.
* **Multiple systems.** Components of a tight census system share one distance (individual
  parallaxes of close pairs are perturbed by the orbit); a faint companion with a noisy parallax
  is placed at its system's distance if that lies within its own error bars.
* **Gaia field stars.** Within 200 pc, every Gaia DR4 source with a standard solution that DR4 does
  not mark unreliable, or a binary's orbit or acceleration solution, whose corrected parallax is
  better than 10 % (errors inflated by the RUWE) is added, unless it is already in the catalogue;
  likewise every star of the Gaia DR3 field (100 to 200 pc, five- or six-parameter solutions) that
  no such DR4 star stands for, with its DR3 values. Inside 100 pc these are the stars that DR4
  measures reliably and the GCNS lacks; inside 20 pc the census decides (see *Phantom neighbours*).
* **Precise Gaia stars beyond 200 pc.** Every Gaia DR4 source beyond the field whose corrected
  parallax is better than 1 % (errors inflated by the RUWE; downloaded with a margin, ϖ/σ > 90),
  binaries with orbit or acceleration solutions included, and every such star of Gaia DR3 that no
  DR4 star stands for; each star once, and none that the catalogue has already. They go through
  the bulk path chunk by chunk (`docs/SCALING.md`): a star keeps its Gaia DR3 number as its
  designation where it has one, else it is designated by its DR4 number; wide binaries among them
  are not searched for ([`docs/GAIA_DR4.md`](docs/GAIA_DR4.md)).
* **Quality cut.** Stars with a parallax error above 100 % or beyond 15 kpc are dropped. The
  app can additionally hide stars by distance uncertainty (5 % by default; named stars stay).

Multiple systems (`systems.py`) are grouped from four sources:
* the census hierarchy;
* the Gliese system grouping;
* the Washington Double Star catalogue (WDS numbers from SIMBAD by HIP and Gaia number, at any
  distance), every pair of components checked for consistent distances, a projected separation
  of at most 50,000 AU and proper motions that allow an orbit: their difference at most the
  escape velocity of the two (masses from the luminosities), and at least 10 km/s for
  measurement errors. WDS lists chance alignments too: "Aldebaran C" is 2.7 times as far away
  as Aldebaran and moves 16 km/s differently;
* a wide-binary search on Gaia data, using projected separation, parallax agreement and the
  escape velocity.

Then every member outside the census is checked against its system's best-measured star by the
same rules (distance, motion): links chain, and a star next to a companion is not necessarily a
companion of the primary.

### Level of detail

The stars are stored in an octree (`pipeline/galmap/octree.py`):
* Each node keeps the most luminous stars of its cube that are not already in an ancestor
  (equal luminosities: ordered by a hash of the designation, so the tree does not depend on the
  order in which the stars arrive).
* Distant regions therefore show their brightest stars first.
* **Even density** (`src/render/starfield.ts`, `completenessCut`): while the point budget does not
  reach every star in view, some cubes are loaded a level finer than their neighbours and would
  show many more faint stars (square structures in large views at low detail). The app therefore
  draws only the stars bright enough, seen from the camera, to be loaded everywhere in view: for
  every drawn node whose children are not all drawn, its faintest star at its nearest distance
  gives a limit of apparent brightness, and the brightest such limit applies to all (the stars
  fade in over 0.15 dex below it). The nodes are refined in the order of these limits (the node
  that limits the view most first; a node not loaded yet is estimated by its size), so that the
  budget brings the limit down as far as it can. Labels, picking and the count of stars in view
  use the same limit. A complete view (the usual case close to the Sun) is not limited. Nodes on
  their way count as drawn: the nodes the level of detail chose that are still loading, and those
  whose descendants' list is loading, in the sphere the level of detail last saw. Otherwise a zoom
  out would hide most stars for the moment the new nodes take to arrive.
* **Light** (`src/render/star-buffer.ts`): where the device can render to a half-float buffer, the
  stars' light is added up there and composited onto the screen with a soft shoulder (light up to
  0.6 unchanged, more compressed towards white), instead of being clipped in the 8-bit screen.
  The faint stars' brightness floor keeps falling with the number of stars in view, beyond
  100,000 stars the point-like stars are dimmed by (100,000 / n)^0.6, and an exposure meter (32 x
  32 blocks of the buffer, read back three times a second without waiting) lowers the exposure
  once the 6th brightest block averages more than 0.4: millions of stars in view no longer merge
  into one white blob. Ordinary views measure up to about 0.35 and are drawn as before. The meter
  sees the stars' own light only (the buffer's alpha channel), not the rims of marked stars: a
  faction's thousands of rims seen from afar would otherwise darken all other stars. Far away,
  where a marked star is only a point, it takes its rim's colour instead of the rim. Stars drawn
  only because a faction or the filter has them (below the level of detail) count neither for the
  number of stars in view (the floor and the dimming above) nor for the meter: a large faction
  leaves the brightness of all other stars as it is.
* The writer (`pipeline/galmap/ooc.py`) works out of core: stars are spooled to disk in chunks
  and split into buckets of at most 8 million stars; the levels above the buckets are built
  exactly from each bucket's brightest candidates, and each bucket's subtree is built and
  written on its own. So memory does not grow with the number of stars. Large trees get
  sub-manifests (`m/<path>.json`) that the app loads on demand. See
  [`docs/SCALING.md`](docs/SCALING.md) for hundreds of millions of stars.
* Nodes are bundled into a few pack files that the app reads with HTTP range requests. A range
  that comes back short (Chrome's cache sometimes answers a revalidated range with an empty body,
  e.g. after a reload) is asked for once more past the browser cache.
* Labels: a view of a few hundred light years holds tens of thousands of named stars, but only a
  few dozen get a label. After each view change the app keeps the best of them on screen by label
  priority (eight times the number of labels, at least 500); each frame places labels among
  those only, so large views stay smooth.

## Building

Requirements: Python ≥ 3.11 and Node ≥ 20.

```bash
# star data (downloads ~900 MB of catalogues on the first run, ~30 min)
python -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
cd pipeline && ../.venv/bin/python -m galmap.build --out ../public/data
../.venv/bin/python -m galmap.verify ../public/data    # sanity checks against known stars
# planets (after the stars: their hosts are found among them)
../.venv/bin/python -m galmap.planets --data ../public/data
# galaxies (downloads ~60 MB, mostly the 2MASS XSC, ~10 min the first time)
../.venv/bin/python -m galmap.galaxies --out ../public/data
# spacecraft (JPL Horizons, a few seconds)
../.venv/bin/python -m galmap.probes --out ../public/data
cd ..

# web app
npm install
npm run dev        # http://localhost:5173
npm run build      # static site in dist/
npm run bench:route  # route search benchmark (see docs/ROUTES.md, Measurements)
```

Tests: `npm test` (decoder, cross-checked against a fixture written by the Python writer)
and `cd pipeline && python -m pytest`.

Large datasets (prepared, see [`docs/SCALING.md`](docs/SCALING.md)):

```bash
cd pipeline
../.venv/bin/python -m galmap.build --out /tmp/a --field-bulk     # the 100-200 pc field chunk by chunk
../.venv/bin/python -m galmap.compare ../public/data /tmp/a       # star-by-star comparison of two builds
../.venv/bin/python -m galmap.fetch_gaia_bulk --dest /data/gaia_source --limit 2   # ESA bulk files
../.venv/bin/python -m galmap.build --out /data/out --bulk-files /data/gaia_source --work-dir /data/tmp
../.venv/bin/python -m galmap.scale_test --stars 8000000 --out /tmp/scale   # synthetic memory test
../.venv/bin/python -m galmap.sources.gaia check dr4              # is Gaia DR4 in the archive? (docs/GAIA_DR4.md)
../.venv/bin/python -m galmap.build --out /tmp/a --gaia-release dr3   # Gaia DR3 only (as before version 2.0)
```

The app reads the star data from `VITE_DATA_URL` when it is set (e.g. object storage with range
requests), otherwise from `data/` next to it.

To see where a star gains or loses a value or a name, the build follows the Gaia DR3 numbers in
`GALMAP_TRACE_GAIA` (separated by commas) through its steps and logs their rows and their
neighbours' (`pipeline/galmap/trace.py`).

### Versions

The version is shown under *Info* in the settings panel and in *Sources & licences*: 1.00 is the
first public version, and every round of changes that goes live raises it by 0.01 (1.01, 1.02,
...), with an entry in [`CHANGELOG.md`](CHANGELOG.md). package.json holds it in the semver form npm
needs, the minor number counting the steps (1.0.0 is 1.00, 1.1.0 is 1.01; `src/version.ts`):

```bash
npm version minor --no-git-tag-version   # 1.00 -> 1.01
```

### Deployment

`.github/workflows/pages.yml` builds the star data and the app and deploys them to
GitHub Pages on every push to the default branch (`claude/stellar-environment-3d-4hemgg`, or
`main`), or when started by hand (*Actions → Build star data and deploy to GitHub Pages → Run
workflow*). To enable it, set *Settings → Pages → Source* to *GitHub Actions*.

* The catalogue downloads are cached between runs (GitHub deletes a cache unused for 7 days; the
  next run downloads the catalogues again). They are fetched first, each on its own
  (`python -m galmap.prefetch`): a catalogue server that is down does not stop the others, what
  arrives is cached even when the build then fails, and the next run fetches only what is missing.
* Downloads and queries are tried again when a server is down or overloaded: after 2, 4, 8, ... s,
  at most 5 min apart (about half an hour; TAP queries about 50 min). A server that does not
  accept the connection counts as down after 30 s.
* When the CDS (Strasbourg) is down, SIMBAD is asked at its official mirror at the CfA
  (simbad.cfa.harvard.edu, in turn with the CDS), and the GCNS table comes from the ESA Gaia
  archive (`external.gaiaedr3_gcns_main_1`: the same 331,312 stars, the values at full precision
  instead of the CDS file's rounded ones).
* Any failing step stops the run before the deploy, so the site online stays as it was: a
  catalogue server that is down does not publish a map without its stars, planets or galaxies.
  The star data is checked against known stars (`galmap.verify`) before the deploy.
* The galaxies are the exception: when one of their sources is down or refuses, the galaxies
  published on the site stay (`python -m galmap.galaxies --keep-published <the site>/data/`, once
  they are checked to have the build's file format), with a warning on the run's page, and the
  rest of the new version goes online. HyperLEDA, which places the NED-D galaxies, has refused
  requests from cloud servers (403) since 4 December 2026; a refusal is not asked again. Its
  answers are published with the galaxies (`data/nedd_leda.csv.gz`) and taken from the site when
  the cache lacks them (`GALMAP_SITE_DATA`): NED-D does not change, so its names need asking for
  only once.
