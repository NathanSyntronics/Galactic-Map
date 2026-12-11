/**
 * "Where the data come from": what the map takes from which source, by which rules, why, and what
 * it does where sources disagree, for readers without a background in astronomy (Info tab of the
 * settings). Loaded when one of its sections is opened. It describes rules, not figures that depend
 * on the data (CLAUDE.md); the docs/ files are the specification.
 */

export type GuideSection = 'principles' | 'stars' | 'planets' | 'galaxies' | 'probes';

export const GUIDE_SECTIONS: GuideSection[] = ['principles', 'stars', 'planets', 'galaxies', 'probes'];

type Lang = 'en' | 'de';

const TITLES: Record<Lang, Record<GuideSection, string>> = {
  de: {
    principles: 'Grundsätze',
    stars: 'Sterne',
    planets: 'Planeten und Monde',
    galaxies: 'Galaxien',
    probes: 'Raumsonden',
  },
  en: {
    principles: 'Principles',
    stars: 'Stars',
    planets: 'Planets and moons',
    galaxies: 'Galaxies',
    probes: 'Spacecraft',
  },
};

const DE: Record<GuideSection, string> = {
  principles: `
<p>Die Galaktische Karte will jedes Objekt – Sterne, Planeten, Monde, Galaxien, Raumsonden – so zeigen, wie wir es heute am genauesten kennen. Sie verwendet dafür keine eigenen Schätzungen, sondern die Messungen der großen wissenschaftlichen Kataloge, und von jeder Angabe die genaueste, die es gibt. Erscheint eine bessere Quelle, etwa eine neue Datenveröffentlichung des Gaia-Satelliten, stellt die Karte darauf um.</p>
<h4>Messung statt Schätzung</h4>
<p>Jede Zahl auf der Karte hat eine Herkunft: Die Entfernung eines Sterns stammt aus einer gemessenen Parallaxe, die Bahn eines Planeten aus Beobachtungen, die Entfernung einer Galaxie aus einer anerkannten Messmethode. Die Infokarte eines Objekts nennt, woher seine Werte stammen. Wo etwas nicht gemessen ist – zum Beispiel, wie die Bahn eines fernen Planeten im Raum gedreht ist –, setzt die Karte einen plausiblen Wert ein und sagt das auf der Infokarte.</p>
<h4>Jede Messung hat einen Fehler</h4>
<p>Keine Messung ist exakt. Zu jeder Entfernung gehört eine Unsicherheit, und bei fernen Sternen wird sie groß. Deshalb nimmt die Karte nur Sterne auf, deren Entfernung genau genug bekannt ist, und sie kann unsichere Sterne zusätzlich ausblenden (Einstellungen, Sterne). Die Fehler, die die Karte zeigt, sind die der Messungen selbst.</p>
<h4>Wenn Quellen sich widersprechen</h4>
<p>Viele Sterne stehen in mehreren Katalogen, oft mit verschiedenen Werten. Die Regel ist einfach: Es zählt die genauere Messung – aber nur, wenn sie vertrauenswürdig ist. Dafür prüft die Karte die Gütezahlen, die die Kataloge selbst mitliefern (bei Gaia etwa, wie gut die Lösung zu den einzelnen Beobachtungen passt), und vergrößert den Fehler einer auffälligen Lösung, bevor sie vergleicht. Hat eine Quelle bekannte Schwächen, muss eine zweite, unabhängige Messung sie bestätigen. Und ein Stern, der in mehreren Katalogen steht, erscheint nur einmal: Die Einträge werden zu einem Stern zusammengeführt, mit all seinen Namen.</p>
<h4>Was die Karte bewusst vereinfacht</h4>
<p>Sterne, Planeten und Galaxien sind viel größer gezeichnet, als sie sind, sonst wäre nichts zu sehen. Die Milchstraße ist ein Modell, weil wir in ihr sitzen und ihre Form nur ungefähr kennen. Sprungnetz, Routen, Gitter und Lotlinien sind Hilfsmittel, keine Himmelsobjekte (mehr unter „Über die Karte“).</p>
<h4>Immer neu gebaut</h4>
<p>Bei jeder neuen Version werden die Daten nach festen, offen dokumentierten Regeln neu aus den Originalquellen zusammengesetzt. Die übrigen Abschnitte erklären diese Regeln für Sterne, Planeten und Monde, Galaxien und Raumsonden; „Quellen und Lizenzen“ nennt alle Kataloge mit ihren Zitaten.</p>`,

  stars: `
<p>Ein Stern auf der Karte ist ein Punkt im Raum. Seine Richtung am Himmel ist sehr genau gemessen. Seine Entfernung ergibt sich aus der <b>Parallaxe</b>: der winzigen scheinbaren Verschiebung des Sterns vor dem fernen Hintergrund, während die Erde im Lauf eines Jahres die Sonne umrundet. Je näher der Stern, desto größer die Verschiebung. Aus Richtung und Entfernung entsteht seine Position in einem Koordinatensystem mit der Sonne im Ursprung.</p>
<h4>Woher die Messungen stammen</h4>
<ul>
<li><b>Gaia</b> (ESA): Der Satellit hat mehr als zehn Jahre lang den ganzen Himmel vermessen, genauer als je zuvor. Seine vierte Datenveröffentlichung (DR4, Dezember 2026) ist die Hauptquelle für Positionen, Parallaxen, Bewegungen, Farben und Radialgeschwindigkeiten. Wo DR4 einen Stern weniger genau oder gar nicht misst, gelten die Werte der dritten Veröffentlichung (DR3).</li>
<li><b>Der 20-Parsec-Zensus</b> (Kirkpatrick et al. 2024): eine sorgfältig geprüfte Liste aller bekannten Objekte innerhalb von 20 Parsec (65 Lichtjahren), auch der Braunen Zwerge, die Gaia kaum sieht, mit dem Aufbau der Mehrfachsysteme.</li>
<li><b>Der Gaia-Katalog naher Sterne</b> (bis 100 Parsec) und <b>Hipparcos</b> (der Vorgänger von Gaia, neu ausgewertet von van Leeuwen 2007): Hipparcos misst die hellsten Sterne, die Gaia überbelichtet, oft besser.</li>
<li><b>AT-HYG und HYG</b> (D. Nash): die klassischen Sterne mit ihren Bezeichnungen aus Hipparcos, Tycho-2, Gliese, Bayer und Flamsteed.</li>
<li>Für Namen und Sterntypen: der <b>Katalog der Sternnamen der IAU</b>, die Datenbank <b>SIMBAD</b> (Straßburg) und <b>Wikidata/Wikipedia</b>.</li>
</ul>
<h4>Welche Sterne die Karte zeigt</h4>
<ul>
<li>alle Sterne der klassischen Kataloge (Hipparcos, Tycho-2) mit einer brauchbaren Entfernung;</li>
<li>innerhalb von 20 Parsec die Objekte des Zensus;</li>
<li>innerhalb von 200 Parsec (650 Lichtjahren) jeden Gaia-Stern, dessen Entfernung auf 10 % genau gemessen ist und dessen Lösung Gaia nicht als unzuverlässig markiert;</li>
<li>jenseits von 200 Parsec die Gaia-Sterne mit einer Entfernung auf 1 % genau. Das sind die besten Messungen, die es gibt; ungenauere Entfernungen würden die fernen Sterne über Hunderte Lichtjahre verschmieren;</li>
<li>dazu jeden Stern mit bekannten Planeten, auch wenn kein anderer Katalog ihn führt.</li>
</ul>
<p>Sterne mit einem Entfernungsfehler über 100 % oder weiter als 15 000 Parsec entfallen. Zusätzlich kann die Karte Sterne ausblenden, deren Entfernung unsicherer ist als eine einstellbare Grenze; benannte Sterne bleiben immer.</p>
<h4>Welche Messung gewinnt</h4>
<p>Für jeden Stern zählt die genaueste vertrauenswürdige Entfernung, geprüft in dieser Reihenfolge: der Zensus für die nächsten Sterne (mit den Werten von Gaia DR4, wo DR4 genauer misst), dann Gaia DR4, wo es genauer ist als DR3, dann Gaia DR3, dann Hipparcos für helle Sterne mit schwacher Gaia-Lösung, zuletzt alte Gliese-Entfernungen. Gaia-Parallaxen werden um kleine bekannte Fehler des Instruments korrigiert (für DR3 nach Lindegren et al. 2021, für DR4 mit der Korrektur, die DR4 selbst angibt). Passt eine Gaia-Lösung schlecht zu ihren Beobachtungen (ausgedrückt im Gütewert RUWE), wird ihr Fehler vergrößert, bevor sie mit anderen Messungen verglichen wird.</p>
<h4>Konflikte und Doppelungen</h4>
<ul>
<li><b>Ein Stern, mehrere Einträge:</b> Einträge werden über die Gaia-Nummer, die Hipparcos-Nummer oder über Position (mit der Bewegung des Sterns), Entfernung und Helligkeit zusammengeführt. Der Stern behält alle seine Namen.</li>
<li><b>Falsche Zuordnungen:</b> Passt die Helligkeit eines verknüpften Gaia-Sterns nicht zum Katalogstern, wird die Verknüpfung verworfen.</li>
<li><b>Scheinbare Nachbarn:</b> Ältere Kataloge setzen einige Sterne irrtümlich in die nächste Nachbarschaft. Liegt ein solcher Stern sicher innerhalb von 20 Parsec und kennt der Zensus ihn nicht, wird er entfernt. Einen Stern, den erst Gaia DR4 so nah zeigt, nimmt die Karte nur auf, wenn DR4 ihn auf 5 % genau misst, er sich am Himmel so schnell bewegt, wie es ein so naher Stern tut, und kein Objekt des Zensus an derselben Stelle steht.</li>
<li><b>Enge Sternpaare in DR4:</b> Für sehr enge Paare hat DR4 eine eigene Auswertung, der die üblichen Gütewerte fehlen. Ihre Werte gelten nur, wenn DR3 die Entfernung bestätigt; sonst bleibt die bewährte Messung. Eine solche Lösung hätte etwa den Stern HR 7637 fälschlich innerhalb von 20 Parsec gerückt.</li>
</ul>
<h4>Doppel- und Mehrfachsterne</h4>
<p>Systeme stammen aus dem Zensus, aus den Gliese-Systemen, aus dem Washington-Doppelsternkatalog und aus einer Suche in den Gaia-Daten. Jedes Paar wird geprüft: Beide Sterne müssen gleich weit entfernt sein und sich so ähnlich bewegen, dass sie einander umkreisen können. Nicht jeder Begleiter aus einem Katalog besteht: „Aldebaran C“ ist fast dreimal so weit entfernt wie Aldebaran.</p>
<h4>Bewegung</h4>
<p>Aus der Bewegung am Himmel (Eigenbewegung) und, wo gemessen, der Geschwindigkeit entlang der Sichtlinie (Radialgeschwindigkeit) ergibt sich die Bewegung im Raum. Lässt man die Zeit laufen, ziehen die Sterne in geraden Linien weiter – für einige zehntausend Jahre eine gute Näherung.</p>
<h4>Namen, Farben, Helligkeiten</h4>
<p>Der angezeigte Name folgt einer festen Rangfolge: offizieller Name der IAU, der Titel des Wikipedia-Artikels (er zeigt am besten, wie ein Stern gewöhnlich heißt), Bayer- und Flamsteed-Namen, historische Namen, dann Katalognummern, eine HD-Nummer vor einer Durchmusterungs-Nummer. Die Farbe eines Sterns folgt seiner Temperatur, die aus seiner gemessenen Farbe bestimmt wird (nach der Tabelle von Pecaut und Mamajek), die Größe seines Symbols seiner Leuchtkraft. Beides ist überzeichnet, damit die Unterschiede sichtbar werden.</p>`,

  planets: `
<h4>Planeten anderer Sterne</h4>
<p>Die Planeten stammen aus dem <b>NASA Exoplanet Archive</b>: alle bestätigten Planeten mit ihren Bahnen, Radien und Massen, aus der Tabelle, die für jeden Planeten die besten veröffentlichten Werte zusammenstellt. Jeder Planet wird seinem Stern auf der Karte zugeordnet (über die Gaia- oder Hipparcos-Nummer, sonst über Position und Entfernung). Sterne, die kein Sternkatalog der Karte führt – viele Sterne der Missionen Kepler und TESS –, werden mit den Werten des Archivs ergänzt.</p>
<p>Von den meisten Planeten ist nicht alles bekannt. Wie ihre Bahn im Raum gedreht ist, weiß man fast nie; oft fehlen die Neigung, die Form der Bahn oder der Ort des Planeten darauf. Dann setzt die Karte plausible Werte ein – für alle Planeten eines Systems dieselbe Ausrichtung, eine Kreisbahn, wo die Form unbekannt ist – und die Infokarte des Planeten sagt, was gewählt ist.</p>
<h4>Das Sonnensystem</h4>
<p>Die Planeten und der Mond stehen dort, wo die <b>JPL-Ephemeride DE440</b> (Park et al. 2021) sie hinsetzt: die Referenz, mit der die NASA ihre Raumsonden navigiert, gestützt auf Radarmessungen, die Verfolgung von Raumsonden und Laser-Entfernungsmessungen zum Mond. Sie reicht von 1850 bis 2150; die Karte gibt sie auf etwa zehn Kilometer genau wieder. Davor und danach rechnet die Karte mit den Näherungsbahnen des JPL (nach Standish), die für 3000 v. Chr. bis 3000 n. Chr. gelten und sich langsam mit der Zeit ändern.</p>
<p>Die <b>Monde</b> folgen den Satelliten-Ephemeriden des JPL (etwa JUP365 für Jupiters Monde, SAT441 für die Saturns), abgerufen über JPL Horizons. Für die Karte werden sie in Stücke sich langsam drehender Ellipsen übersetzt: für die größeren Monde, deren Durchmesser bekannt ist, von 1850 bis 2150 (soweit ihre Ephemeride reicht) auf 0,2 bis 0,4 % ihres Bahnradius genau (für einige, an denen ihre Nachbarn stark zerren, wie Hyperion, gröber), für die kleinen Monde von 1990 bis 2060 auf 3 %, denn ihre Bahnen beruhen auf wenigen Beobachtungen. Außerhalb dieser Jahre läuft ein Mond auf seiner ersten oder letzten Bahn weiter, und seine Infokarte sagt das. Weil die großen Monde an ihrem Planeten ziehen, steht ein Planet wie Saturn ein wenig neben dem Schwerpunkt seines Systems; auch so zeigt es die Karte.</p>
<p>Die Uhr der Karte läuft in Weltzeit (UTC), die Ephemeriden des JPL in der gleichmäßigen Zeit der Astronomen, die der Weltzeit heute um 69 Sekunden voraus ist; die Karte rechnet um. Gezeichnet wird jeweils die Bahn am gezeigten Datum: Der Körper liegt immer genau auf seiner Linie, auch wenn die Zeit schnell läuft. Die Infokarte nennt, woher die Position stammt; die Zahlen darauf (große Halbachse, Umlaufzeit) sind die mittleren Werte der Bahn.</p>
<h4>Die habitable Zone</h4>
<p>Das grüne Band um Sterne mit Planeten zeigt die Zone, in der ein Gesteinsplanet flüssiges Wasser auf seiner Oberfläche haben könnte, berechnet nach Kopparapu et al. 2013 aus Temperatur und Leuchtkraft des Sterns. „Potenziell bewohnbar“ heißt hier nur: in dieser Zone und klein genug für einen Gesteinsplaneten (bis 2,5 Erdradien, ohne gemessenen Radius bis 10 Erdmassen).</p>`,

  galaxies: `
<p>Die Karte zeigt nur Galaxien, deren Entfernung unabhängig von ihrer Rotverschiebung gemessen ist: mit „Standardkerzen“ wie veränderlichen Cepheiden, der Helligkeit der hellsten Roten Riesen (TRGB), Supernovae vom Typ Ia oder den Beziehungen zwischen Drehgeschwindigkeit und Leuchtkraft einer Galaxie (Tully-Fisher-Beziehung, Fundamentalebene). Galaxien, deren Entfernung nur aus der Rotverschiebung stammt, fehlen bewusst: Diese Entfernung hängt von einem Modell der Ausdehnung des Universums ab und wird durch die eigene Bewegung der Galaxie verfälscht.</p>
<h4>Woher die Daten stammen</h4>
<ul>
<li><b>Cosmicflows-4</b> (Tully et al. 2023): die Grundlage, mit den Entfernungen von 55 877 Galaxien;</li>
<li>der <b>Updated Nearby Galaxy Catalog</b> (Karachentsev et al. 2013) für die Galaxien bis etwa 11 Megaparsec (36 Millionen Lichtjahre) und die <b>Local Volume Database</b> (Pace 2025) für die Zwerggalaxien der Lokalen Gruppe;</li>
<li><b>NED-D</b> (NASA/IPAC): Entfernungen aus der Fachliteratur, mit den Positionen der Datenbank <b>HyperLEDA</b>;</li>
<li>der <b>2MASS Extended Source Catalog</b> für Größe, Form und Ausrichtung, <b>Wikidata</b> für die Namen.</li>
</ul>
<h4>Konflikte und Doppelungen</h4>
<p>Dieselbe Galaxie steht oft in mehreren Katalogen. Zwei Einträge gelten als dieselbe Galaxie, wenn ihre PGC-Nummern übereinstimmen, oder wenn sie am Himmel höchstens anderthalb Bogenminuten auseinanderliegen und ihre Entfernungen zusammenpassen. Hat eine Galaxie in der Literatur mehrere Entfernungen, zählt die genaueste Methode (Cepheiden etwa vor Tully-Fisher) und von deren Messungen der Median. Galaxien näher als 6,3 Megaparsec stammen nur aus den Katalogen der nahen Galaxien, denn dort würde NED-D vor allem Sternhaufen und Sterne der Milchstraße hinzufügen.</p>
<h4>Die Milchstraße</h4>
<p>Unsere eigene Galaxie ist ein stilisiertes Modell mit Balken und Spiralarmen: Wir sehen sie nur von innen, und ihre genaue Form ist Gegenstand der Forschung. Galaxienentfernungen sind deutlich unsicherer als die der Sterne, oft um 20 % und mehr.</p>`,

  probes: `
<p>Die Karte zeigt die fünf Raumsonden auf dem Weg aus dem Sonnensystem: Voyager 1 und 2, Pioneer 10 und 11 und New Horizons. Ihre Bahnen stammen aus <b>JPL Horizons</b>, für die Vergangenheit aus der Navigation der Missionen, für die Zukunft als Vorausberechnung (bei den Voyagers bis 2100, bei den anderen bis 2050); danach fliegen sie auf der Karte geradeaus weiter. Die Pioneer-Sonden senden seit Jahrzehnten nicht mehr; ihre Positionen sind berechnet.</p>
<p>Die Infokarte einer Sonde zeigt ihre Entfernung von der Sonne, wie lange ein Funksignal zu ihr braucht und ihre Geschwindigkeit, jeweils für das gezeigte Datum.</p>`,
};

const EN: Record<GuideSection, string> = {
  principles: `
<p>The Galactic Map aims to show every object – stars, planets, moons, galaxies, spacecraft – as precisely as we know it today. It makes no estimates of its own: it uses the measurements of the major scientific catalogues, and for every value the most precise one there is. When a better source appears, such as a new data release of the Gaia satellite, the map moves to it.</p>
<h4>Measurements, not estimates</h4>
<p>Every number on the map comes from somewhere: a star's distance from a measured parallax, a planet's orbit from observations, a galaxy's distance from a recognised method. An object's card says where its values come from. Where something has not been measured – for instance how the orbit of a distant planet is turned in space – the map fills in a plausible value and says so on the card.</p>
<h4>Every measurement has an error</h4>
<p>No measurement is exact. Every distance comes with an uncertainty, and for distant stars it grows large. So the map takes only stars whose distance is known well enough, and it can hide uncertain ones as well (settings, Stars). The errors the map shows are those of the measurements themselves.</p>
<h4>When sources disagree</h4>
<p>Many stars appear in several catalogues, often with different values. The rule is simple: the more precise measurement counts – but only when it can be trusted. The map checks the quality figures the catalogues provide (for Gaia, how well a solution fits its individual observations) and enlarges the error of a doubtful solution before comparing. A source with known weaknesses needs a second, independent measurement to confirm it. And a star listed in several catalogues appears only once: the entries are merged into one star, with all its names.</p>
<h4>What the map simplifies on purpose</h4>
<p>Stars, planets and galaxies are drawn far larger than they are; otherwise nothing could be seen. The Milky Way is a model, because we sit inside it and know its shape only roughly. The jump network, routes, the grid and the drop lines are aids, not objects in the sky (more under “About the map”).</p>
<h4>Built anew</h4>
<p>With every new version the data are assembled again from the original sources, by fixed rules that are documented openly. The other sections explain these rules for stars, planets and moons, galaxies and spacecraft; “Sources and licences” lists every catalogue with its citation.</p>`,

  stars: `
<p>A star on the map is a point in space. Its direction on the sky is measured very precisely. Its distance comes from its <b>parallax</b>: the tiny apparent shift of the star against the distant background as the Earth goes around the Sun in a year. The nearer the star, the larger the shift. Direction and distance give its position in a frame with the Sun at its origin.</p>
<h4>Where the measurements come from</h4>
<ul>
<li><b>Gaia</b> (ESA): for more than ten years the satellite measured the whole sky, more precisely than ever before. Its fourth data release (DR4, December 2026) is the main source of positions, parallaxes, motions, colours and radial velocities. Where DR4 measures a star less precisely or not at all, the values of the third release (DR3) apply.</li>
<li><b>The 20 parsec census</b> (Kirkpatrick et al. 2024): a carefully checked list of every known object within 20 parsecs (65 light years), including the brown dwarfs that Gaia hardly sees, with the make-up of the multiple systems.</li>
<li><b>The Gaia Catalogue of Nearby Stars</b> (to 100 parsecs) and <b>Hipparcos</b> (Gaia's predecessor, reprocessed by van Leeuwen 2007): Hipparcos often measures the brightest stars, which overexpose Gaia, better.</li>
<li><b>AT-HYG and HYG</b> (D. Nash): the classical stars with their designations from Hipparcos, Tycho-2, Gliese, Bayer and Flamsteed.</li>
<li>For names and types of stars: the <b>IAU Catalog of Star Names</b>, the <b>SIMBAD</b> database (Strasbourg) and <b>Wikidata/Wikipedia</b>.</li>
</ul>
<h4>Which stars the map shows</h4>
<ul>
<li>every star of the classical catalogues (Hipparcos, Tycho-2) with a usable distance;</li>
<li>within 20 parsecs the objects of the census;</li>
<li>within 200 parsecs (650 light years) every Gaia star whose distance is measured to 10 % and whose solution Gaia does not mark as unreliable;</li>
<li>beyond 200 parsecs the Gaia stars with a distance measured to 1 %. These are the best measurements there are; less precise distances would smear distant stars over hundreds of light years;</li>
<li>and every star with known planets, even where no other catalogue lists it.</li>
</ul>
<p>Stars with a distance error above 100 % or farther than 15,000 parsecs are left out. The map can also hide stars whose distance is more uncertain than an adjustable limit; named stars always stay.</p>
<h4>Which measurement wins</h4>
<p>For every star the most precise distance that can be trusted counts, checked in this order: the census for the nearest stars (with Gaia DR4's values where DR4 measures more precisely), then Gaia DR4 where it is more precise than DR3, then Gaia DR3, then Hipparcos for bright stars with a weak Gaia solution, and last old Gliese distances. Gaia parallaxes are corrected for small known errors of the instrument (for DR3 after Lindegren et al. 2021, for DR4 by the correction DR4 itself gives). Where a Gaia solution fits its observations badly (expressed in its quality figure RUWE), its error is enlarged before it is compared with other measurements.</p>
<h4>Conflicts and duplicates</h4>
<ul>
<li><b>One star, several entries:</b> entries are merged by Gaia number, by Hipparcos number, or by position (allowing for the star's motion), distance and brightness. The star keeps all its names.</li>
<li><b>Wrong cross-identifications:</b> where a linked Gaia star is not as bright as the catalogue star, the link is rejected.</li>
<li><b>Phantom neighbours:</b> older catalogues put a few stars into our immediate neighbourhood by mistake. A star certainly within 20 parsecs that the census does not know is removed. A star that only Gaia DR4 shows that close joins the map only when DR4 measures it to 5 %, it moves across the sky as fast as a star that close does, and no object of the census stands at the same spot.</li>
<li><b>Close pairs in DR4:</b> for very close pairs DR4 has a separate analysis that lacks the usual quality figures. Its values count only where DR3 confirms the distance; otherwise the proven measurement stays. One such solution would have moved the star HR 7637 inside 20 parsecs by mistake.</li>
</ul>
<h4>Double and multiple stars</h4>
<p>Systems come from the census, the Gliese systems, the Washington Double Star Catalog and a search in the Gaia data. Every pair is checked: both stars must be at the same distance and move so similarly that they can orbit each other. Not every catalogue companion passes: “Aldebaran C” is almost three times as far away as Aldebaran.</p>
<h4>Motion</h4>
<p>The motion across the sky (proper motion) and, where measured, the speed along the line of sight (radial velocity) give the motion in space. When the time runs, the stars move on in straight lines – a good approximation for some tens of thousands of years.</p>
<h4>Names, colours, brightness</h4>
<p>The name shown follows a fixed order: the official IAU name, the title of the Wikipedia article (the best guide to what a star is usually called), Bayer and Flamsteed names, historical names, then catalogue numbers, an HD number before a Durchmusterung number. A star's colour follows its temperature, which is derived from its measured colour (after the table of Pecaut and Mamajek), the size of its symbol its luminosity. Both are exaggerated so that the differences show.</p>`,

  planets: `
<h4>Planets of other stars</h4>
<p>The planets come from the <b>NASA Exoplanet Archive</b>: every confirmed planet with its orbit, radius and mass, from the table that brings together the best published values for each planet. Each planet is linked to its star on the map (by Gaia or Hipparcos number, otherwise by position and distance). Stars that no star catalogue of the map lists – many of the Kepler and TESS missions' stars – are added with the archive's values.</p>
<p>For most planets not everything is known. How their orbit is turned in space is almost never known; often the inclination, the shape of the orbit or the planet's place on it are missing. The map then fills in plausible values – the same orientation for all planets of a system, a circular orbit where the shape is unknown – and the planet's card says what was chosen.</p>
<h4>The Solar System</h4>
<p>The planets and the Moon are where <b>JPL's ephemeris DE440</b> (Park et al. 2021) puts them: the reference NASA navigates its spacecraft by, based on radar measurements, the tracking of spacecraft and laser ranging to the Moon. It covers 1850 to 2150; the map reproduces it to about ten kilometres. Before and after, the map uses JPL's approximate orbits (after Standish), which hold for 3000 BC to AD 3000 and change slowly with time.</p>
<p>The <b>moons</b> follow JPL's satellite ephemerides (such as JUP365 for Jupiter's moons, SAT441 for Saturn's), retrieved through JPL Horizons. For the map they are turned into pieces of slowly turning ellipses: for the larger moons, whose diameter is known, from 1850 to 2150 (as far as their ephemeris reaches) to within 0.2 to 0.4 % of their orbit's radius (coarser for a few that their neighbours pull about strongly, such as Hyperion), for the small moons from 1990 to 2060 to within 3 %, as their orbits rest on few observations. Beyond these years a moon goes on along its first or last orbit, and its card says so. Because the large moons pull at their planet, a planet such as Saturn stands slightly beside the centre of mass of its system; the map shows that too.</p>
<p>The map's clock runs on Coordinated Universal Time (UTC), JPL's ephemerides on the astronomers' uniform time, 69 seconds ahead of it today; the map converts between them. The orbit drawn is always the one of the date shown: the body lies exactly on its line, even while the time runs fast. The card says where the position comes from; its figures (semi-major axis, period) are the orbit's mean values.</p>
<h4>The habitable zone</h4>
<p>The green band around stars with planets shows the zone where a rocky planet could have liquid water on its surface, computed after Kopparapu et al. 2013 from the star's temperature and luminosity. “Potentially habitable” means only: in this zone and small enough for a rocky planet (up to 2.5 Earth radii, without a measured radius up to 10 Earth masses).</p>`,

  galaxies: `
<p>The map shows only galaxies whose distance is measured independently of their redshift: with “standard candles” such as Cepheid variables, the brightness of the brightest red giants (TRGB), type Ia supernovae, or the relations between a galaxy's rotation and its luminosity (the Tully-Fisher relation, the fundamental plane). Galaxies whose distance comes from their redshift alone are left out on purpose: such a distance depends on a model of the expansion of the universe and is distorted by the galaxy's own motion.</p>
<h4>Where the data come from</h4>
<ul>
<li><b>Cosmicflows-4</b> (Tully et al. 2023): the basis, with the distances of 55,877 galaxies;</li>
<li>the <b>Updated Nearby Galaxy Catalog</b> (Karachentsev et al. 2013) for the galaxies within about 11 megaparsecs (36 million light years) and the <b>Local Volume Database</b> (Pace 2025) for the dwarf galaxies of the Local Group;</li>
<li><b>NED-D</b> (NASA/IPAC): distances from the literature, with positions from the <b>HyperLEDA</b> database;</li>
<li>the <b>2MASS Extended Source Catalog</b> for size, shape and orientation, <b>Wikidata</b> for the names.</li>
</ul>
<h4>Conflicts and duplicates</h4>
<p>The same galaxy is often listed in several catalogues. Two entries count as the same galaxy when their PGC numbers agree, or when they are at most one and a half arcminutes apart on the sky and their distances agree. Where the literature gives a galaxy several distances, the most precise method counts (Cepheids, say, before Tully-Fisher), and the median of its measurements. Galaxies nearer than 6.3 megaparsecs come only from the catalogues of nearby galaxies, because there NED-D would mainly add star clusters and stars of the Milky Way.</p>
<h4>The Milky Way</h4>
<p>Our own galaxy is a stylised model with a bar and spiral arms: we see it only from inside, and its exact shape is a subject of research. Galaxy distances are much more uncertain than those of stars, often by 20 % or more.</p>`,

  probes: `
<p>The map shows the five spacecraft on their way out of the Solar System: Voyager 1 and 2, Pioneer 10 and 11 and New Horizons. Their trajectories come from <b>JPL Horizons</b>, for the past from the missions' navigation, for the future as predictions (to 2100 for the Voyagers, to 2050 for the others); after that they fly on in a straight line on the map. The Pioneers have been silent for decades; their positions are computed.</p>
<p>A probe's card shows its distance from the Sun, how long a radio signal takes to reach it and its speed, all for the date shown.</p>`,
};

export function guideTitle(section: GuideSection, lang: Lang): string {
  return TITLES[lang][section];
}

export function guideHtml(section: GuideSection, lang: Lang): string {
  return (lang === 'de' ? DE : EN)[section];
}
