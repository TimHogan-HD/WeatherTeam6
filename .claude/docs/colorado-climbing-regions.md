# Colorado climbing regions

What the app's Colorado data holds, grouped the way a climber plans a trip. **The data is
`colorado-regions.json`**, held to the snapshot by `apps/api/src/lib/weather/coloradoRegions.test.ts`.
This file is the prose around it. The map to look at is `docs/colorado-climbing-map.html`.

Sources: the OpenBeta snapshot `climbingAreasCo.ts` (route counts below are its cumulative
`totalClimbs`, last pulled before 2026-12-02), `AREA_ROCK`, `KNOWN_CRAGS`,
`rock-drying-research.md` §4.9, and the web pages cited inline. Every key crag's rock was
re-checked against those pages on 2026-12-16 (Mountain Project, land agencies, NPS, USGS); none
was field-checked. Where climbing sources do not name the rock, the crag's own snapshot point was
looked up on the **state geologic map** (Tweto 1979, USGS 1:500,000, and the USGS State Geologic
Map Compilation), served by [Macrostrat](https://macrostrat.org/api/v2/geologic_units/map) (`geologic_units/map?lat=&lng=&scale=medium`). At that
scale a pin can land on a neighbouring unit, so a mapped unit is Medium alone and High only beside a
climbing source; the control, Rifle Mountain Park, maps as Leadville Limestone. Claims are tagged
**High** (repo-cited or several sources agree), **Medium** (one good source, or well-known
regional geology), **Low** (inference; check before anything leans on it). None of this
changes what the app does: rock is the owner's call (`CLAUDE.md`).

## What OpenBeta's Colorado tree looks like

- **6,035 areas, 70 at the top level**, and the top level is not regions: it mixes towns
  (Boulder), canyons (Independence Pass), a reservoir (Gross Reservoir) and disciplines (Alpine
  Rock, CO Ice & Mixed). `/add`'s browse shows that flat list of 70. The 15 regions below are
  ours, so every top-level area sits in exactly one.
- **The biggest by route count**: Boulder 5,140, Grand Junction Area 3,666 (Unaweep alone
  2,721), South Platte 3,019, Golden 2,019, Fort Collins 1,865, Estes Park Valley 1,444,
  Canon City 1,347 (Shelf Road 1,196), Alpine Rock 1,069, Durango 999.
- **Nine areas are pinned outside Colorado** (listed in the JSON with where each lands). The
  worst: *Dihedrals* (under X Rock) sits in San Francisco, *New Dark Ages Crag* near El Paso,
  *Baby Turtle* in Wyoming, and the top-level *Pagosa Springs* area sits on the New Mexico
  line, about 30 km south of the town. **A reader who saves one through `/add` gets that
  point's weather.** Each is a candidate for `climbingAreaRepins.ts` once someone knows where
  the rock is (**High** that the pins are wrong; the right points are not researched).

## Climate in one paragraph per elevation band

Colorado's weather sorts by elevation and side of the Divide more than by latitude (**Medium**,
general climatology; the app's forecasts already carry the specifics per point).

- **Plains edge and foothills (Front Range, 5,000–8,000 ft)**: a year-round season. Winter has
  climbable sunny days between storms; spring (March–May) brings upslope snow, the
  wettest-feeling season on the Front Range; July–August afternoons build thunderstorms (the
  monsoon), so mornings are the window; fall is the most settled.
- **Montane (South Platte, Estes, the I-70 towns, 7,000–10,000 ft)**: spring through fall,
  same afternoon storm pattern, snow lingering on north faces into May.
- **High and alpine (Independence Pass, RMNP, Mt. Evans, 10,000–14,000 ft)**: roughly
  June–September. Highway 82 over Independence Pass closes for winter (CDOT, usually
  November to late May) (**High**). Lightning by early afternoon most summer days.
- **Western Slope desert (Grand Valley, Unaweep, Colorado National Monument, 4,500–7,000 ft)**:
  spring and fall; summer is hot. Wingate sandstone must not be climbed wet
  (`rock-drying-research.md`).
- **Seasonal crags people choose for temperature**: Shelf Road and the Golden Cliffs are
  winter sun crags; Rifle, Lumpy Ridge, Independence Pass and the upper Poudre are summer
  crags. Shelf's local strategy is aspect rotation, sun faces in winter and shade in summer
  (`rock-drying-research.md` §4.9, **High**).

## The regions

Counts are each top-level area's cumulative routes in the snapshot. "App stores" is what `/add`
saves as rock type for that key crag today (KNOWN_CRAGS, then AREA_ROCK); "picker" means the
reader chooses. The test fails if that column drifts from the code.

### 1. Northern Front Range (Fort Collins 1,865 · Estes Park Valley 1,444 · Lyons 710)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Poudre Canyon (1,178) | granite, gneiss and schist, "solid granite to complete choss" ([MP](https://www.mountainproject.com/area/105744373/poudre-canyon)); Greyrock is Log Cabin batholith granite | High | picker |
| Horsetooth Reservoir (324) | hard Dakota sandstone bouldering ([Wikipedia](https://en.wikipedia.org/wiki/Horsetooth_Reservoir)) | High | picker |
| Lumpy Ridge (400) | Silver Plume granite | High | granite |
| Big Thompson Canyon (514) | granite and gneiss crags ([MP](https://www.mountainproject.com/area/105744364/big-thompson-canyon)); the canyon crosses every metamorphic zone, low-grade biotite rock at the mouth ([CGS](https://coloradogeologicalsurvey.org/geology/colorado/metamorphic-rocks/)); some rock suspect | Medium | picker |
| St. Vrain Canyons (654) | granite, Button Rock smoother, South St. Vrain coarser, "superb to choss"; Dakota sandstone cliffs NW of Lyons ([MP](https://www.mountainproject.com/area/105744322/longmont-reservoir-area-aka-buttonrock)) | High | picker |

Estes Park Valley and Fort Collins mix rocks, so `AREA_ROCK` lists only their one-rock
sub-areas, by design.

### 2. Boulder and the Flatirons (Boulder 5,140 · Gross Reservoir 78 · Coal Creek Canyon 42)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Boulder Canyon (1,786) | Boulder Creek granodiorite | High | granite |
| Flatirons (1,300) | Fountain Formation conglomeratic arkose | High | sandstone_arkose |
| Eldorado Canyon SP (1,219) | Fountain sandstone, hard and fine-grained | High | sandstone_arkose |
| Flagstaff (360) | Fountain sandstone bouldering | High | sandstone_arkose |

The densest climbing in the state. `rock-drying-research.md` flags the arkose drying window as
probably over-cautious for Eldorado and the Flatirons.

### 3. Golden and the Denver foothills (Golden 2,019 · Morrison/Evergreen/Littleton 792 · Denver Metro bouldering 679)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Clear Creek Canyon (1,287) | migmatitic gneiss and gneissic granite | High | gneiss_schist |
| North Table Mountain / Golden Cliffs (489) | basalt flow | High | basalt |
| Alderfer/Three Sisters (404) | granite blocks ([MP](https://www.mountainproject.com/area/106122647/alderferthree-sisters-park)); one aggregator says Silver Plume granite, unconfirmed | Medium | picker |
| Castlewood Canyon SP (545) | Castle Rock Conglomerate, cobbles cemented by volcanic ash and opal, angular rhyolite clasts ([CPW](https://cpw.state.co.us/placestogo/parks/CastlewoodCanyon/Pages/Geology.aspx)) | High | picker |

Castlewood sits under OpenBeta's "Denver Metropolitan Area Bouldering" (as "Denver South").

### 4. Front Range high country (nine small areas, 3–104 routes each)

Idaho Springs, Dumont, Empire, Georgetown (Guanella Pass), Silver Plume, Black Hawk, Eldora,
Rollins Pass, Swamp Rock. Higher and colder than region 3 for the same drive.

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Georgetown | granite, the Georgetown Buttress crags to 160 ft ([MP](https://www.mountainproject.com/area/105744355/georgetown)) | Medium | picker |
| Idaho Springs | gneiss: the district is biotite and granite gneiss, granitic rock sparse (Colorado DNR mining report) | Medium | picker |

Dumont has both granite and gneiss (MP).

### 5. South Platte (3,019)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Devil's Head (601) | fine-grained granite ([MP](https://www.mountainproject.com/area/105744261/devils-head)); Pikes Peak batholith by regional geology, no source found | Medium | granite |
| Staunton State Park (317) | Pikes Peak batholith granite ([CPW](https://cpw.state.co.us/placestogo/parks/Staunton/Pages/Nature.aspx)) | High | granite |
| Elevenmile Canyon (291) | Pikes Peak batholith granite, pink weathering gray, solid ([SummitPost](https://summitpost.org/elevenmile-canyon/195711)) | High | granite |
| Cathedral Spires (177) | Pikes Peak granite | Medium | granite |
| Buffalo Creek (209) | Pikes Peak granite | Medium | granite |
| Turkey Rocks (125) | Pikes Peak granite, southerly aspect | High | granite |

One `AREA_ROCK` entry covers the whole region as granite. Domes and slabs; the big ones
face every way, so aspect matters more than the crag.

### 6. Pikes Peak and the lower Arkansas (Colorado Springs 779 · Canon City 1,347 · Wet Mountains 78 · Spanish Peaks 30 · Palmer Park 6 · St. Charles 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Shelf Road (1,196) | pocketed limestone, brittle, dries within hours ([BLM](https://www.blm.gov/visit/shelf-road-sites), [ClimbingHouse](https://climbinghouse.com/shelf-road-rock-guide/)); flat-lying bands about 500 million years old ([SummitPost](https://www.summitpost.org/shelf-road/827139)) | High | limestone |
| Garden of the Gods (180) | porous, fragile sandstone varying by fin, the Fountain parts firmer; never climb it wet; chalk banned; free annual permit ([city](https://coloradosprings.gov/GOG), [MP](https://www.mountainproject.com/area/105744301/garden-of-the-gods)) | High | **picker** |
| North Cheyenne Canyon (133) | mostly Pikes Peak granite, better higher up; free city permit ([MP](https://www.mountainproject.com/area/105744346/north-cheyenne-canyon)) | High | granite |

**Shelf's unit**: 12 of its 15 wall pins (the Bank, Gallery, Gym, Vault, Cash Wall, Great Black
North and others) map in Tweto's Ordovician unit, "Fremont Limestone, Harding Sandstone, and
Manitou Limestone"; Cactus Cliff, Spiney Ridge and Valhalla land on the granite below it at this
scale ([Macrostrat](https://macrostrat.org/api/v2/geologic_units/map)). A geology blog puts the road's shelf on the Manitou's contact with the
Precambrian ([Earthly Musings](https://earthly-musings.blogspot.com/2012/08/)). So the climbing
is the **Manitou and Fremont limestones (High)**, not Rifle's Mississippian Leadville, which is
missing from eastern Fremont County ([Cañon City Geology Club](https://www.canoncitygeologyclub.com/uploads/4/5/5/2/45523343/short_version_-_overview_of_local_stratigraphy.pdf)).
Both are partly dolomitized elsewhere ([Wikipedia: Manitou](https://en.wikipedia.org/wiki/Manitou_Limestone)),
so the owner chose plain `limestone` (2026-12-16), not Rifle's `limestone_dense`; `AREA_ROCK`
locks it for every Shelf wall.

### 7. Central mountains (16 areas: Buena Vista 588, Independence Pass 737, Eagle/Vail 370, 10 Mile Canyon 114, Keystone 152 and small ones)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Independence Pass (737) | "a sometimes confounding mixture of compact granite and metamorphosed gneiss" ([MP](https://www.mountainproject.com/area/105744331/independence-pass)) | High | picker |
| Arkansas Valley Bouldering (209) | mostly Mount Princeton batholith quartz monzonite, crumbly where geothermally altered ([MP](https://www.mountainproject.com/area/121336797/chalk-creek-canyon), [USGS](https://pubs.usgs.gov/bul/1864/report.pdf)) | Medium | granite |
| Nathrop Blocks (under it) | Sugarloaf rhyolite, Oligocene ([MP](https://www.mountainproject.com/area/109135042/nathrop-blocks)) | Medium | rhyolite |

Nathrop Blocks has its own `AREA_ROCK` entry as rhyolite (owner, 2026-12-16), which overrides
Buena Vista's granite for it and its boulders.

Summer climbing above 8,000 ft. Fairplay and Grand County sit here as the nearest fit.

### 8. Roaring Fork and the Colorado River (Glenwood Springs 461 · Rifle 465 · Carbondale 246 · Gold Butte 40 · Parachute 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Rifle Mountain Park (452) | Leadville limestone; the tufa sector seeps for months | High | limestone_dense |
| Glenwood Canyon (225) | three rocks: limestone at Puoux (west end), Precambrian granite mid-canyon (No Name Canyon), hard banded quartzite at Dead Horse Crag ([MP](https://mountainproject.com/area/105744430/glenwood-canyon), [Puoux](https://www.mountainproject.com/area/105745594/puoux), [Dead Horse](https://www.mountainproject.com/area/106075001/dead-horse-crag)) | High | picker |

Glenwood is a parent that mixes rocks, so a lock belongs on its sub-areas, not on it.

Rifle is `rock-drying-research.md` §4.16's within-crag control for seepage.

### 9. Northwest (Steamboat Springs 183 · Irish Canyon 26 · Cross Mountain 12 · Wild Mountain 2)

Small and far.

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Blob Rock (Fish Creek Falls, Steamboat) | Precambrian felsic and hornblendic gneiss on the state map; "hard metamorphic rock", very slippery when wet ([SummitPost](https://www.summitpost.org/blob-rock-5-7-5-11/999276)) | High | picker |
| Seedhouse Crag (Elk River) | Precambrian felsic and hornblendic gneiss on the state map, beside glacial gravels; climbers call it granite ([MP](https://www.mountainproject.com/area/106840473/seedhouse-camp-boulder)) | Medium | picker |
| Butcher Knife (in town) | Browns Park Formation sandstone and siltstone, Miocene, at every point around the pin on the state map; 20 ft top ropes with a "granular texture" ([MP](https://www.mountainproject.com/area/105883769/butcher-knife)) | Medium | picker |

Rose Dome (Grand County) is quartz-feldspar with nubbins.

### 10. Grand Valley and Unaweep (Grand Junction Area 3,666)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Unaweep Canyon (2,721) | low-grade metamorphic granite and gneiss, the same basement as the Black Canyon, with quartz monzonite and pegmatite; solid to blocky without warning ([MP](https://www.mountainproject.com/area/106571734/main-canyon-unaweep-granite)); bouldering on Dakota sandstone | High | **picker** |
| Colorado National Monument (201) | Wingate sandstone towers | High | sandstone_eolian |

Unaweep is the second-largest area in the state by routes and has no rock lock, by the owner's
choice (2026-12-16).

### 11. Gunnison, Crested Butte and the Black Canyon (Gunnison 706 · Montrose 77 · Crested Butte 55 · Silver Basin 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Hartman Rocks (210) | granite over a billion years old, bomber in most places, crumbly in others ([MP](https://www.mountainproject.com/area/105744394/hartman-rocks), [Wikipedia](https://en.wikipedia.org/wiki/Hartman_Rocks_Recreation_Area)) | High | granite |
| Taylor Canyon (173) | granite, loose in places ([MP](https://www.mountainproject.com/area/105744418/taylor-canyon)) | Medium | picker |
| Black Canyon of the Gunnison (134) | quartz-mica gneiss and schist cut by pink pegmatite dikes ([NPS](https://www.nps.gov/articles/nps-geodiversity-atlas-black-canyon-of-the-gunnison.htm)); long and serious | High | gneiss_schist |

Gunnison is one of the coldest valleys in the lower 48 in winter (**Medium**).

### 12. San Juans and the Southwest (9 areas: Durango 999, Telluride/Norwood 378, Ouray 223, Pagosa 204, Four Corners 116, Naturita/Paradox 104, Silverton 57, small ones)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| East Animas (138) | sandstone ([MP](https://www.mountainproject.com/area/105819668/east-animas), [SummitPost](https://summitpost.org/east-animas-climbing-area/886937)) | High | picker |
| Cascade Canyon (Durango) | steep limestone sport ([MP](https://mountainproject.com/area/105827468/cascade-canyon)) | High | picker |
| Golf Wall (Durango) | steep limestone sport (MP, Durango page) | Medium | picker |
| X Rock (Durango) | soft sandstone ([MP](https://mountainproject.com/area/105820409/x-rock)); pinned in Utah | High | picker |
| Ophir (151) | an Oligocene intrusive (20 to 40 million years), intermediate to felsic, on the state map ([Macrostrat](https://macrostrat.org/api/v2/geologic_units/map)); granodiorite and quartz monzonite mapped nearby ([Mindat](https://www.mindat.org/feature-5433528.html)); "granitic rock" on the wall's own page ([MP](https://www.mountainproject.com/area/105744454/ophir-wall)), but "Diorite Rhyolite (close to granite)" on the Telluride page ([MP](https://mountainproject.com/area/105969849/telluridenorwood-area)) and "rhyolite ... slicker and less friction than the granite" from a local ([MP forum](https://www.mountainproject.com/forum/message/119898888)). Climbers disagree on the name; none ties the cliff to a mapped unit, so the geology carries the tag. The rhyolite label does not fit an intrusive | High | picker |
| Naturita and Paradox Valley (104) | Wingate sandstone cracks and towers, Navajo at 16-Z, Dakota at Atomic Energy Crag ([MP](https://www.mountainproject.com/area/105925205/naturita-and-paradox-valley)) | High | picker |
| Ouray vicinity (rock) | mixed: quartzite (Waterfall Wall), sandstone cut by a basalt dike, crumbly welded tuff (Camp Bird) ([MP](https://www.mountainproject.com/area/105846105/ouray-vicinity-rock)) | Medium | picker |
| The Pillars (Pagosa) | basalt, quality intermittent ([MP](https://www.mountainproject.com/area/107659186/the-pillars)) | Medium | picker |
| Fire and Blood Crag (Pagosa) | fine-grained welded tuff, very high quality (MP, Pagosa page) | Medium | picker |
| Blanco Basin Crags (Pagosa) | Oligocene igneous: the pin sits on alluvium, with a Middle Tertiary intrusive 1 km west and andesitic lavas and breccias around it on the state map; the climber's "seems like a form of granite" ([MP](https://www.mountainproject.com/area/107692111/blanco-basin-crags)) fits the intrusive | Low | picker |

Durango and Pagosa both mix rocks, so a lock belongs on sub-areas. Pagosa is volcanic (East Fork
basalt at Wild River Crag too), and
its top-level pin is on the New Mexico line, though these sub-areas carry their own points. Two of the region's pins are among the nine outside the state.

### 13. San Luis Valley (San Luis Valley 413 · Crestone 2)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Penitente Canyon (142) | Fish Canyon Tuff, densely welded; huecos hold water | High | tuff_welded |

### 14. Eastern plains (Vogel Canyon 44 · Pawnee Grasslands 1)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Vogel Canyon (44) | Dakota sandstone, soft and brittle in places, "very soft after a rain or snow" ([MP](https://www.mountainproject.com/area/111893769/picket-wire-canyon)) | High | picker |

Picket Wire Canyon carries Vogel Canyon's routes.

### 15. Statewide alpine and ice (Alpine Rock 1,069 · CO Ice & Mixed 75)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| RMNP - Rock (523) | Silver Plume granite at Longs Peak and the Diamond, coarse with tabular feldspar ([NPS](https://www.nps.gov/articles/nps-geodiversity-atlas-rocky-mountain-national-park-colorado.htm)) | High | picker |
| Mt. Evans (300) | Mount Evans batholith monzogranite and granodiorite ([USGS](https://pubs.usgs.gov/publication/70018241)), climbed as rough, incut granite ([MP](https://www.mountainproject.com/area/106497694/mt-blue-sky-formerly-mount-evans-bouldering)) | High | picker |

OpenBeta files these by discipline, so their sub-areas are all over the state: RMNP rock 523,
Mt. Evans 300 (its bouldering 166), San Juans 90, Indian Peaks 72. A save here takes the
sub-area's own point; the top-level point (39.34, -106.26) is the middle of nowhere.

## What this suggests for the app

For the owner to decide; nothing here was changed.

- **Unaweep stays on the picker** (owner, 2026-12-16): its rock runs from solid granite to blocky
  gneiss without warning. Shelf Road is locked as `limestone`. One-rock crags now High that
  also go to the picker: Castlewood (conglomerate), East Animas, X Rock and Vogel Canyon
  (sandstone), Cascade Canyon (limestone), Naturita (Wingate, like Colorado National Monument's
  `sandstone_eolian`).
- **Nine bad pins** (above): each a repin with a researched point, or left alone.
- `apps/api/src/scripts/seedCrags.json` gives Clear Creek Canyon `"granite"` under the id
  `ob-red-rocks-co`; `KNOWN_CRAGS` says `gneiss_schist`. No code reads the file (grep,
  2026-12-16), so it misleads only a reader.
