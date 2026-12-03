# Factions

A faction grows from its home star along the jump network, year by year, and the map shows it for
the date on the clock. The **Solar Empire** (*Solares Imperium*) starts from the Sun in 2027; more
factions can be made with any home star. Several factions grow together, and a system belongs to
one of them at most. The example factions of earlier versions (a dataset of fixed territories)
were removed in 1.18.

Switch them on under *Layers → Factions* (off by default; switching them on also shows the
legend), and set the clock (top left) to a year per second or faster to watch them grow.

## Rules

* **Income.** Every colony earns credits each year: in its first year the *income step* (0.1
  credits), and each year after that as much more (0.2, 0.3, …), up to the *maximum* (10 credits a
  year, reached after 100 years). The home system's first year is the *first year* (2027); a
  colony founded during a year earns from the next one. All credits go into one pool per faction.
* **Route.** The faction looks for the place it reaches at the lowest cost: a star of one of its
  *classes* (F, G, K) that is not part of a multiple system (*only single stars*). The route can
  start at any of its systems, colonies and stations alike. It runs through the jump network, and
  a jump costs what the jump network's route costs say (*Layers → Jump network*, the same for
  every faction): d light years cost d^k (polynomial, default k = 1: the distance) or k^(d − 1)
  (exponential); see docs/ROUTES.md, "Jump costs".
* **Building.** As soon as the pool holds the cost of the route's next jump, the jump is paid. The
  system reached gets a **station**, or a **colony** at the end of the route. Stations earn
  nothing. Then the faction looks for the next route. Several jumps can be paid in one year.
* **Several factions.** Each year all factions get their income first; then they buy their jumps
  in turn, one each, round and round, as long as any of them can, so that none is served first. A
  system one faction holds (colony or station) is closed to all others: their routes go around it,
  and a route that it cuts is planned anew. A faction whose home system another one already holds
  never starts.
* **End.** A faction stops growing when it has its *most colonies* (50,000 by default) or when no
  suitable place is left within reach in its region (at most 900,000 places, see below); its
  credits keep adding up.

Ties (equal costs) go to the place with the smaller stable key, so the same stars and settings
always give the same history.

## New factions

*New faction* asks for a name and a home star: a named star by its name or designation
("Vega", "HR 7001"), or any star selected on the map. A new faction gets the Solar Empire's
parameters and the next free colour (turquoise, red, yellow, purple, green, orange, blue, pink); its
name, first year, income, classes, most colonies and colour can be changed under *Parameters*, where it
can also be deleted. At most eight factions. They are stored in the browser.

## The region

The faction grows in the jump network of the stars of its *region*, computed with the settings of
the jump network (range, links per star, hubs, connecting groups) and from the stars shown (brown
and white dwarfs, distance uncertainty); changing them starts it again. The region is made of
balls: the first one around its home, 104 ly in radius with the default jump range (twice three
jump ranges plus 50 ly, at least 100 ly). As soon as the faction's search for its next route
reaches a place near the region's edge (within three jump ranges of it, where stars beyond the
edge could still change its links), a ball is added half a radius beyond that place, and the
faction goes on there; meanwhile its simulation waits (the panel says *its region grows, to … ly
from home*). So the region follows the faction's arms wherever they reach, with no limit in
distance, and the faction grows as in a jump network without an edge: its history so far stays as
it was.

Each ball adds the places of its stars, and links are computed again only around it: among its new
places and the places near the edge next to it, given the links these have to the rest (which use
up links per star) and the places the rest connects already (so that *connecting groups* adds only
the links still missing). The links of the places deeper inside never change again. The network
made this way is, but for a few links at the balls' edges, the one computed for the whole region at
once: around the Sun in 2110 (17 balls, 73,500 places), 134,512 of its 134,517 links are the same,
and every place within 60 ly has the same links.

A region holds at most 900,000 places, as many as 500 ly around the Sun: then it grows no more, its
edge is final, and the faction settles what is left within it. The Solar Empire alone reaches that
in 2149 with 26,000 colonies, its region then reaching 720 ly from the Sun in 449 balls; it ends in
2161 with 49,677 colonies (nothing left within reach), 2,622 of them farther than 500 ly from the
Sun, the farthest at 674 ly. Before 1.27 the region was a sphere around the home of at most 500 ly,
whose network was computed again as a whole each time it grew: the farthest arm, not the bulk of
the faction's systems, set its size, so the whole sphere had to be held for a few arms.

A ball is loaded and linked while the map goes on (its places in pieces between frames, its links
in a worker): about 0.05 s for a ball near the Sun on a desktop, a little more once the region is
large (its links and the simulation's adjacency are copied once per ball). A full region needs
about as much memory as 1.26's 500 ly region: the page takes about 0.5 GB in all with one such
faction. Two factions around the Sun and Arcturus fill their regions in 2149 and stop around 2158
with 60,000 colonies together (nothing left within reach; 1.26: 52,000 within 500 ly), the page
then taking about 1 GB (1.26: 0.9 GB); a smaller *most colonies* keeps them smaller.

The Solar Empire alone, with the default parameters (50,000 colonies at most):

| jump costs | first steps | 2100 | 2200 | region beyond 500 ly | region full | end |
|---|---|---|---|---|---|---|
| linear (default) | station Lalande 21185 (2039), colony Groombridge 1618 (2044), station Sirius (2048), colonies Epsilon Eridani (2051), Tau Ceti (2052) | 351 colonies, 218 stations | (done) | 2139, 12,800 colonies | 2149, 26,200 colonies | 2161: 49,677 colonies, 102,874 stations |
| exponential, k = 2 | stations Proxima Centauri (2040), Luhman 16 (2044), Sirius (2076), …, colony Pi³ Orionis (2089) | 4 colonies, 11 stations | 94 colonies, 189 stations | 2347, 11,800 colonies | 2378, 25,900 colonies | 2418: 49,556 colonies |

## On the map

Colonies get a wide rim in the faction's colour, stations a thin, fainter one, and the jumps by
which they were reached are drawn as lines in the same colour (a station's fainter). Like the stars
the filter finds, the factions' systems are drawn whatever the level of detail. The legend lists
the factions with their colours and the year's figures: colonies and stations, then the year's
income and the credits in the pool. A star's card shows under *Attributes* the faction it belongs to: colony
or station, and since when.

## Implementation

* `src/factions/sim.ts`: `FactionSim`, one faction's simulation on a graph of places and links;
  `FactionsSim` runs several together, year by year as far as the clock asks (`advanceTo`), and
  closes a system taken by one to the others (by the stable key of its brightest star, so also in
  their own networks). Each faction keeps one Dijkstra search running over the whole simulation:
  a new system enters its frontier at cost 0, and the search goes on only as far as the next
  route needs (costs only fall, so no place is searched again unless its cost fell). A place
  closed by another faction leaves some costs too low; they are lower bounds, so a chosen route
  without a closed place is still the cheapest, and only a route through a closed place makes the
  faction search again from all its systems. The colonies' income is summed in constant time
  (their first years are in order, those at the maximum are a prefix).
* Speed (1.22): two factions with 150 ly regions are simulated from 2027 until both regions are
  settled in about 0.1 s in all (two 250 ly regions, 35,000 systems: 0.4 s); version 1.20 took
  minutes for that, as every closed place made the other faction search its whole network again
  from each of its systems. The app gives the simulation at most about 6 ms per frame and draws
  the last year simulated meanwhile (*catching up with the clock*), so even a clock at 100,000
  years a second or a jump far ahead never freezes the map; the rims and links of new systems are
  added to what is drawn, not drawn again.
  Once a faction has nothing left to settle and every colony earns its maximum, its later years
  follow from a formula (the pool grows by the same income each year) instead of being simulated.
  A search for the next route that runs far through a large network pauses at the frame's
  deadline too and goes on in the next frame (`SEARCHING`), with the same result.
* Memory (1.23, 1.27): a place takes some 50 bytes in the region and each of its stars 12 (a list
  in three typed arrays), and some 40 in the simulation, whose adjacency holds link numbers; a
  system taken by one faction is found in the others' networks through their stars (`placeOf`)
  instead of a map of all keys, and the jumps drawn go straight into a growing vertex buffer, of
  which only the new part is uploaded.
* `src/network/links-async.ts` and `links-worker.ts`: the faction's links computed in a worker;
  `placeSteps` (`src/network/places.ts`) groups the stars into places in steps between frames.
* Growth (1.25–1.27): a faction whose search reaches an outer place of its region
  (`FactionGraph.outer`) puts it back and returns `GROW` (the place: `FactionSim.edge`);
  `FactionsSim` waits (`growing`) until the app has added a ball beyond that place and the faction
  has followed (`FactionSim.extend`: places are only added and only links its search has not used
  change, so its systems, events, costs and search go on as they are), or until the region is
  final (`finish`, `finalRegion`); then `grown` closes the other factions' systems among the new
  places and the simulation goes on. Its history is the one it would have in the network it ends
  with, computed from the start (tests/js/factions.test.ts).
* `src/factions/region.ts`: `FactionRegion`, the region: its balls (`growthBall`), places (only
  added; a star of a system that has a place joins it), stars and links. A ball's patch
  (`addPlaces`) lists the places linked again, the links they keep (`taken`) and the components
  of the rest (`component`, from a union-find of the links that never change and those between
  outer places); `computeJumpLinks` (`src/network/jumps.ts`) takes both, and `addLinks` puts the
  result in. A place is outer while it lies within three jump ranges of the region's edge,
  measured in the ball that holds it deepest.
* `src/factions/world.ts`: the stored parameters (`localStorage`, `galactic-map:factions`).
* `src/app.ts` (*factions*): loads each ball's nodes, adds its places and links, and runs the
  simulation; draws the rims (`MARK_FACTION` codes in the star shader) and the lines
  (`src/render/faction-lines.ts`).
* `src/ui/faction-box.ts`: the panel section.
