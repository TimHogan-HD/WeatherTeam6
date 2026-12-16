# Colorado climbing regions

What the app's Colorado data holds, grouped the way a climber plans a trip. **The data is
`colorado-regions.json`**, held to the snapshot by `apps/api/src/lib/weather/coloradoRegions.test.ts`.
This file is the prose around it. The map to look at is `docs/colorado-climbing-map.html`.

Sources: the OpenBeta snapshot `climbingAreasCo.ts` (route counts below are its cumulative
`totalClimbs`, last pulled before 2026-12-02), `AREA_ROCK`, `KNOWN_CRAGS`,
`rock-drying-research.md` §4.9, and the web pages cited inline. Claims are tagged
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
| Poudre Canyon (1,178) | granite with gneiss and schist; quality varies to loose ([MP](https://www.mountainproject.com/area/105744373/poudre-canyon)) | High | picker |
| Horsetooth Reservoir (324) | Dakota sandstone bouldering ([Wikipedia](https://en.wikipedia.org/wiki/Horsetooth_Reservoir)) | High | picker |
| Lumpy Ridge (400) | Silver Plume granite | High | granite |
| Big Thompson Canyon (514) | Precambrian granite and metamorphics | Low | picker |
| St. Vrain Canyons (654) | granite; Dakota sandstone cliffs NW of Lyons ([MP](https://mountainproject.com/area/105802046/lyons)) | Medium | picker |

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
| Alderfer/Three Sisters (404) | Precambrian granite/gneiss bouldering | Low | picker |
| Castlewood Canyon SP (545) | Castle Rock conglomerate | Medium | picker |

Castlewood sits under OpenBeta's "Denver Metropolitan Area Bouldering" (as "Denver South").

### 4. Front Range high country (nine small areas, 3–104 routes each)

Idaho Springs, Dumont, Empire, Georgetown (Guanella Pass), Silver Plume, Black Hawk, Eldora,
Rollins Pass, Swamp Rock. Higher and colder than region 3 for the same drive; no key crag
researched.

### 5. South Platte (3,019)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Devil's Head (601) | Pikes Peak granite | Medium | granite |
| Staunton State Park (317) | Precambrian granite | Medium | granite |
| Elevenmile Canyon (291) | Pikes Peak granite | Medium | granite |
| Cathedral Spires (177) | Pikes Peak granite | Medium | granite |
| Buffalo Creek (209) | Pikes Peak granite | Medium | granite |
| Turkey Rocks (125) | Pikes Peak granite, southerly aspect | High | granite |

One `AREA_ROCK` entry covers the whole region as granite. Domes and slabs; the big ones
face every way, so aspect matters more than the crag.

### 6. Pikes Peak and the lower Arkansas (Colorado Springs 779 · Canon City 1,347 · Wet Mountains 78 · Spanish Peaks 30 · Palmer Park 6 · St. Charles 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Shelf Road (1,196) | pocketed limestone, brittle ([BLM](https://www.blm.gov/visit/shelf-road-sites), [ClimbingHouse](https://climbinghouse.com/shelf-road-rock-guide/)) | High | **picker** |
| Garden of the Gods (180) | Lyons and Fountain sandstone; chalk banned, permit, fragile wet | Medium | **picker** |
| North Cheyenne Canyon (133) | Pikes Peak granite | Medium | granite |

### 7. Central mountains (16 areas: Buena Vista 588, Independence Pass 737, Eagle/Vail 370, 10 Mile Canyon 114, Keystone 152 and small ones)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Independence Pass (737) | compact granite with gneiss at the Grotto Wall ([MP](https://www.mountainproject.com/area/105744331/independence-pass)) | High | picker |
| Arkansas Valley Bouldering (209) | Mount Princeton batholith granite | Medium | granite |

Summer climbing above 8,000 ft. Fairplay and Grand County sit here as the nearest fit.

### 8. Roaring Fork and the Colorado River (Glenwood Springs 461 · Rifle 465 · Carbondale 246 · Gold Butte 40 · Parachute 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Rifle Mountain Park (452) | Leadville limestone; the tufa sector seeps for months | High | limestone_dense |
| Glenwood Canyon (225) | Paleozoic limestone over Precambrian granite | Low | picker |

Rifle is `rock-drying-research.md` §4.16's within-crag control for seepage.

### 9. Northwest (Steamboat Springs 183 · Irish Canyon 26 · Cross Mountain 12 · Wild Mountain 2)

Small and far; no key crag researched.

### 10. Grand Valley and Unaweep (Grand Junction Area 3,666)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Unaweep Canyon (2,721) | Precambrian granite and gneiss, quartz monzonite; bouldering on Dakota sandstone ([MP](https://www.mountainproject.com/area/105744400/unaweep-canyon)) | High | **picker** |
| Colorado National Monument (201) | Wingate sandstone towers | High | sandstone_eolian |

Unaweep is the second-largest area in the state by routes and has no rock lock.

### 11. Gunnison, Crested Butte and the Black Canyon (Gunnison 706 · Montrose 77 · Crested Butte 55 · Silver Basin 4)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Hartman Rocks (210) | granite | Medium | granite |
| Taylor Canyon (173) | Precambrian granite | Low | picker |
| Black Canyon of the Gunnison (134) | gneiss and schist with pegmatite; long and serious | High | gneiss_schist |

Gunnison is one of the coldest valleys in the lower 48 in winter (**Medium**).

### 12. San Juans and the Southwest (9 areas: Durango 999, Telluride/Norwood 378, Ouray 223, Pagosa 204, Four Corners 116, Naturita/Paradox 104, Silverton 57, small ones)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| East Animas (138) | sedimentary | Low | picker |
| Ophir (151) | igneous intrusive | Low | picker |

The least researched region here, and two of its pins are among the nine outside the state.

### 13. San Luis Valley (San Luis Valley 413 · Crestone 2)

| Key crag | Rock | Conf. | App stores |
| --- | --- | --- | --- |
| Penitente Canyon (142) | Fish Canyon Tuff, densely welded; huecos hold water | High | tuff_welded |

### 14. Eastern plains (Vogel Canyon 44 · Pawnee Grasslands 1)

Picket Wire Canyon carries Vogel Canyon's routes.

### 15. Statewide alpine and ice (Alpine Rock 1,069 · CO Ice & Mixed 75)

OpenBeta files these by discipline, so their sub-areas are all over the state: RMNP rock 523,
Mt. Evans 300 (its bouldering 166), San Juans 90, Indian Peaks 72. A save here takes the
sub-area's own point; the top-level point (39.34, -106.26) is the middle of nowhere.

## What this suggests for the app

For the owner to decide; nothing here was changed.

- **Rock locks the research already backs**: Shelf Road (limestone, High) and Unaweep
  (granite and gneiss, High) are two of the five largest areas and still go to the picker.
  Shelf's limestone is not Rifle's Leadville, so which `limestone*` value it takes is a
  judgement.
- **Nine bad pins** (above): each a repin with a researched point, or left alone.
- `apps/api/src/scripts/seedCrags.json` gives Clear Creek Canyon `"granite"` under the id
  `ob-red-rocks-co`; `KNOWN_CRAGS` says `gneiss_schist`. No code reads the file (grep,
  2026-12-16), so it misleads only a reader.
