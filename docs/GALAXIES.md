# Galaxies

The map shows the galaxies whose distances are measured independently of their redshift: the
Local Group, the galaxies of the Local Volume (to about 36 million ly), the 55,877 galaxies of
Cosmicflows-4 (to about 1.5 billion ly) and those of NED-D (to 3 billion ly): 158,881 in all.
Galaxies with only a redshift distance or only a position on the sky are not included. This document is the specification the implementation follows.

## Data (`pipeline/galmap/galaxies.py`)

    cd pipeline && python -m galmap.galaxies --out ../public/data

With `--keep-published <URL>` (the website workflow passes the site's data directory) a source that
is down or refuses does not stop the build: the galaxies published at that URL are written instead,
unchanged, once they are checked to have this build's file format (`format`, `version`,
`recordBytes`, the size of `galaxies.bin`). HyperLEDA has refused requests from cloud servers since
4 December 2026, so the galaxies of 16 November 2026 stay online until it answers again.

HyperLEDA's answers (`nedd_leda.csv`, every NED-D name asked for, found or not) are written next to
the galaxies as `nedd_leda.csv.gz` and published with them; a build whose cache lacks them takes
them from the site (the environment variable `GALMAP_SITE_DATA`, the site's data directory) before
it asks HyperLEDA, which it then does only for names the published table lacks. NED-D v17.1 never
changes, so once HyperLEDA has answered for all its names, no later build needs HyperLEDA.

### Sources

| Catalogue | What | Galaxies |
|---|---|---|
| Local Volume Database (Pace 2025, release v1.1.1, GitHub) | dwarf galaxies of the Local Group and the Local Volume: satellites of the Milky Way and Andromeda, field dwarfs to about 10 Mpc; distances, half-light radii, ellipticities, position angles, magnitudes | 732 with a distance |
| Updated Nearby Galaxy Catalog (Karachentsev, Makarov & Kaisina 2013, AJ 145, 101) | all known galaxies within about 11 Mpc: distances and their method, Holmberg diameters, axis ratios, types, luminosities | 869, of which 90 have a distance from their velocity only (left out) |
| Cosmicflows-4 (Tully et al. 2023, ApJ 944, 94) | distances of 55,877 galaxies from the tip of the red giant branch, Cepheids, masers, surface brightness fluctuations, supernovae, the fundamental plane and the Tully-Fisher relation | 55,877 |
| NED-D, NED Redshift-Independent Distances v17.1 (Steer et al. 2017, AJ 153, 37) | 293,568 distances of 150,802 galaxies from the literature (fundamental plane, Tully-Fisher, supernovae, Cepheids, TRGB, SBF, …), each with method, distance modulus, error and paper; galaxies by NED's preferred name, no positions | 139,864 (102,350 not in the catalogues above) |
| HyperLEDA (Makarov et al. 2014, A&A 570, A13; the mirror at the Observatoire de Haute-Provence) | positions and PGC numbers of the NED-D galaxies: its SQL interface resolves any designation (`objname('UGC 03657')`), 300 per request (133,874 of the 150,802; cached in `nedd_leda.csv`, so a later run asks only for new names) | |
| 2MASS Extended Source Catalog (IRSA) | total radius, axis ratio, position angle and K magnitude of the galaxies it has | |
| Wikidata | English and German names, Wikipedia articles, catalogue numbers (Messier, NGC, IC, UGC, ESO) and sky positions of the 17,000 galaxies with a PGC number; the names of the dwarf galaxies it lists without one (Fornax Dwarf Galaxy, Boötes I, …), looked up by label | |

The machine-readable tables of both papers come from the publisher (the VizieR and EDD copies
were not reachable when this was built); all downloads are cached in `pipeline/cache/galaxies`.

### One list

* Cosmicflows-4 is the base (PGC numbers). A UNGC galaxy is the same as a Cosmicflows-4 galaxy
  within 1.5' (or a sixth of its Holmberg diameter, for large nearby galaxies), an LVDB dwarf within
  1.5' (or half its half-light radius), if their distance moduli also agree within 1 mag; the
  nearest one wins. Unmatched galaxies are added. The UNGC and the LVDB have no PGC numbers: an
  added galaxy gets one from Wikidata by its name (UNGC "MESSIER081" = "M 81" = PGC 28630), else by
  its position (within the same match radius). If that galaxy is already in the list, or one is
  listed under the same UNGC / LVDB name (the SMC, whose centres differ by 1°), the two are merged.
  The UNGC's own entry for the Milky Way is left out (it is a record of its own).
* **NED-D** (`pipeline/galmap/nedd.py`) is merged last. The individual stars of the Magellanic
  Clouds it lists (OGLE RR Lyrae and Cepheids) are left out. Each galaxy gets one distance: that of
  its most precise method (the method's typical error: masers, eclipsing binaries, Cepheids, TRGB
  0.1 mag, RR Lyrae 0.12, SBF, SN Ia, horizontal branch 0.15, … the fundamental plane and
  Tully-Fisher 0.45), among that method's measurements the median modulus and the median error
  (at least half the typical one). Positions: HyperLEDA's, else the coordinates in the designation
  (2MASX J…, SDSS J…; 8,261 galaxies). A NED-D galaxy is a listed one with the same PGC number
  (if the distances agree within 1 mag; else the listed one stays as it is), else one within 1.5'
  whose distance agrees within 1 mag, or within 5" whatever the distance (the listed one's stays);
  else it is added: one per PGC number, one without a number only if no other lies within 5",
  and only from 6.3 Mpc (20 million ly; nearer, the UNGC and the LVDB are complete, and what
  NED-D adds there are globular clusters and stars of the Milky Way) to 3 billion ly (NED-D's
  distances are luminosity distances, which farther out grow ever larger than the distance a map
  needs). The two fundamental plane studies agree on the whole (median offset 0.04 mag) but scatter
  by about 0.5 mag each: 4,102 galaxies whose NED-D distance disagrees by more than 1 mag keep
  their Cosmicflows-4 one.
* **Distance:** the most precise of the catalogues' distances (smallest distance-modulus error;
  where a catalogue gives none, the method's typical error). NED-D's against the others by its
  method's typical error plus 0.05 mag, not the errors its papers quote: it replaces a distance
  only with a better method (Cepheids for a Tully-Fisher one, say), so Cosmicflows-4 stays the
  reference for its galaxies. The method is kept (TRGB, Cepheids,
  masers, SBF, SN Ia, SN II, fundamental plane, Tully-Fisher, RR Lyrae, horizontal branch, CMD,
  brightest stars, group membership, …). Galaxies without a redshift-independent distance are
  left out.
* **Position:** right ascension, declination and distance → heliocentric galactic Cartesian
  coordinates in light years, the frame of the stars.
* **Size:** the UNGC's Holmberg diameter (about the 26.5 mag/arcsec² isophote in B); else
  HyperLEDA's D25 (NED-D galaxies), the 2MASS total diameter or the LVDB half-light diameter,
  scaled to the Holmberg diameter by the median ratio of the galaxies that have both (1.21 × D25,
  1.31 × 2MASS); else from the luminosity (a fit of size against luminosity).
* **Shape:** axis ratio and position angle from the LVDB, else 2MASS, else the UNGC's axis ratio,
  else HyperLEDA's (NED-D galaxies); an unknown position angle is a fixed pseudo-random one.
* **Orientation in space:** the major axis lies on the sky at the position angle; the disk is
  tilted out of the sky plane about it by the inclination that the axis ratio gives
  (`cos² i = (q² − 0.2²) / (1 − 0.2²)`, 0.2 being a disk's own thickness). Which way it is tilted
  the sky does not tell; a fixed pseudo-random choice. So every galaxy looks from the Sun as it
  does on the sky.
* **Class:** spiral, lenticular, elliptical, irregular, spheroidal (dwarf spheroidal / dwarf
  elliptical) from the UNGC's type, else HyperLEDA's (NED-D galaxies; the same limits of the
  numerical type); for galaxies without one, elliptical if their
  distance comes from the fundamental plane or SBF and not from Tully-Fisher, else spiral; LVDB
  dwarfs without one: spheroidal for satellites, irregular for field dwarfs.
* **Luminosity** (log L☉): the UNGC's K-band luminosity, else from the 2MASS K magnitude, else from
  M_V (LVDB) or M_B (UNGC), else from HyperLEDA's total B magnitude, else from the size.
* **Names:** the Wikidata label in English and German where it is a common name with a Wikipedia
  article (Andromeda Galaxy / Andromedagalaxie); else the best designation: Messier (short, "M 81",
  in both languages), NGC, IC, then the LVDB and UNGC names that are not catalogue numbers
  ("Bootes I", "WLM"; the LVDB's spelling first), then UGC, ESO and other catalogue names. A
  galaxy without a common name whose LVDB / UNGC name is the start of the English label of a
  Wikidata item with a Wikipedia article at the same place (within 20' or its own size) takes that
  item's names ("Fornax" → Fornax Dwarf Galaxy / Fornax-Zwerggalaxie). Every galaxy keeps its
  other designations; the primary one is its PGC number (else its first designation). NED-D's
  name counts like the UNGC's, in the map's spelling ("UGC 03657" → "UGC 3657", "ESO 563- G 028" →
  "ESO 563-28", "MESSIER 031" → "M 31"); a designation with coordinates (2MASX J…, SDSS J…) only
  for a galaxy without a PGC number, and it is no name to label it with. Name ranks: 0 common
  name, 1 Messier, 2 NGC, 3 IC, 4 other, 99 PGC number (or coordinate designation) only.
* **Local Group:** members are the galaxies within 1.5 Mpc of the barycentre between the Milky Way
  and Andromeda (at 55 % of the way to Andromeda).
* **The Milky Way** is the first record, drawn as a model (see below), at the Galactic Centre
  (Sgr A*, 8.178 kpc).

### Files

`galaxies.bin`: one 36-byte record per galaxy (little-endian):

| Offset | Type | Field |
|---|---|---|
| 0 | f32 ×3 | x, y, z (ly, heliocentric galactic) |
| 12 | f32 | diameter (ly) |
| 16 | i8 ×3 | major axis (unit vector × 127) |
| 19 | i8 ×3 | disk normal (unit vector × 127) |
| 22 | u8 | axis ratio × 255 |
| 23 | u8 | class (0 spiral, 1 lenticular, 2 elliptical, 3 irregular, 4 spheroidal, 5 Milky Way model) |
| 24 | i16 | log L☉ × 1000 (−32768: unknown) |
| 26 | u8 | relative distance error × 200 (255: unknown) |
| 27 | u8 | distance method (index into `methods`) |
| 28 | u8 | flags: 1 LVDB, 2 UNGC, 4 Cosmicflows-4, 8 Local Group, 16 named, 32 model, 64 NED-D |
| 29 | u8, u16 | reserved |
| 32 | u32 | PGC number (0: none) |

`galaxies.json`: `count`, `recordBytes`, `data` (the records' file, relative to galaxies.json),
`classes`, `methods`, `sources`, `stats` and `names`: for every galaxy with a name or without a PGC
number `[index, English, German or null, rank, designation, [other designations]]` (the other
designations leave out the primary one). A galaxy without an entry is called "PGC <number>".

## App

### Scales

* The visible radius reaches 2 billion ly, the camera 5 billion ly. Distances of a million light
  years and more are written in millions ("2.5 million ly" / "2,5 Mio. Lj") and billions.
* The galaxy files (5.7 MB and 1.4 MB, 4.2 and 0.3 MB compressed) are loaded the first time the visible radius exceeds
  20,000 ly, or with the search index (the search knows the stars and the galaxies at once).
* A view far from the stars waits for none of them (no "loading" notice); the status line counts
  the galaxies in the visible sphere ("38 galaxies in view").

### Drawing (`src/render/galaxies.ts`)

* Like the stars, a galaxy is drawn while it lies in the visible sphere (the same fade at its
  edge), relative to an origin near the view centre (float precision). Only the galaxies within
  1.15 visible radii of the view centre are copied into the instance buffers (again when the view
  centre has moved by 1 % of the radius, or the radius has grown by 10 % or halved): drawing all
  56,000 (now 159,000) every frame cost most of the frame time at the scales of the Local Group and the Local
  Volume.
* **Disk galaxies** (spiral, lenticular, irregular) are quads in their disk plane (seen from
  either side), of their true size and orientation, with a procedural pattern: a spiral has an exponential disk, two
  logarithmic arms (pitch 15°, a phase of its own) and a bulge; a lenticular a smooth disk and a
  bulge; an irregular clumpy noise. **Ellipticals and spheroidals** face the camera, with their
  axis ratio along their major axis's projection. Every galaxy also has a small glow facing the
  camera, so that disks seen edge-on stay visible.
* **Symbols.** Like the stars, galaxies are drawn larger than they are at large scales, so that
  their distribution shows: a galaxy is drawn with a radius of at least a fraction of the visible
  radius, 0.065 × 10^(0.18 (log L − 10)) (the Milky Way and Andromeda 9 %, the Large Magellanic
  Cloud 5 %, a dwarf of log L 5 0.8 %), never smaller than its true size, and a little brighter
  while it is enlarged. With many galaxies in the visible sphere the symbols shrink by
  (300 / n)^0.75 (from 300 galaxies on; Cosmicflows-4 views draw nearly all of them as small
  glows), and the small glows dim by √(2500 / n), down to 0.22. The Milky Way model grows in the
  same way.
* A galaxy smaller than 2 pixels on screen is drawn as a 2-pixel glow. Brightness follows the
  luminosity (log L 6.45 and below → 0.35, 11 → full), colours the class (spiral disks blue-white
  with a yellow bulge, ellipticals and lenticulars warm, irregulars blue, spheroidals pale).
* **The Milky Way model:** a disk of 100,000 ly with a bar (half length 16,000 ly, 27° from the
  Sun–centre line) and four arms (logarithmic, pitch 12°; two major ones, Scutum-Centaurus and
  Perseus, and two minor ones) plus the Local Arm, which passes the Sun; a stylised picture, not
  data. It fades in as the visible radius grows from 4,000 to
  30,000 ly; the stars stay drawn over it.
* **The stars at galaxy scales:** above a visible radius of 12,000 ly the stars fade
  (radius^-2.5), so that the known stars (a few thousand light years around the Sun), crowding into
  fewer and fewer pixels, do not outshine the Milky Way model and the galaxies. Star labels: from
  a radius of 50,000 ly only the Sun, from 500,000 ly none (the selected star keeps its label).
  While they fade, fewer stars are loaded: the detail level's budget times √ of the brightness
  factor (at least a quarter), each drawn brighter by the inverse, so that the faint haze looks
  the same. Below a factor of 0.02 (a radius of about 57,000 ly) no star is loaded or drawn at all;
  the Sun's label then comes from the root node, which holds the Sun.
* Setting *Galaxies* (on) shows them, *Milky Way model* (on) the model.

### Labels, picking, card, search

* Named galaxies (rank < 99) in the visible sphere are label candidates, ranked by name rank and
  luminosity. The Milky Way is labelled first whenever its model is drawn, like the Sun: at its
  centre, or, with the centre off screen, as far towards it from the view centre as the screen
  reaches (also with *Galaxies* off).
* A click picks a star first (as before); otherwise the galaxy whose ellipse on screen (as drawn,
  enlarged at large scales, at its view depth: the projection is scaled, `src/render/clip.ts`)
  contains the pointer, the smallest of several; else the nearest within 12 px (22 px by touch).
* The galaxy card shows name (and German name), class, distance with error and method (in plain
  words: "its brightest red giant stars" for the tip of the red giant branch, "how grainy its light
  looks" for surface brightness fluctuations, ...), the catalogues, diameter, luminosity, Local Group membership and the designations; *Centre view
  here* and a link to NED.
* The search knows the names and designations of all galaxies (PGC numbers too); a name followed
  only by a generic word (*Galaxy*, *-galaxie*, *Dwarf*, …) counts as an exact match, so
  "Andromeda" finds the Andromeda Galaxy first.
* Picking a galaxy in the search, double-clicking it or *Centre* on its card centres the
  view on it. At galaxy scales (a visible radius of 20,000 ly and more) like a star: the zoom and
  the direction of view stay. From the stars' scales the view flies out to a distance that shows
  the whole galaxy, turning to look from the Sun's side, so that it looks as it does on the sky;
  the Milky Way from above, a little towards the Sun.
