import type { RockType } from './index.js'

/**
 * The Crag tab's field guide: what each rock is, how it formed, how that made
 * its holds, what rain and sun do to it, and how to look after it.
 *
 * **`formed` and `holds` are sourced, sentence by sentence.** Each was checked
 * against a page actually read — the table is in `rock-drying-research.md`
 * beside §7 — and says no more than that page does (owner, 2026-09-29:
 * "Don't make up shit").
 *
 * **General knowledge about a rock type, not a reading of this crag.** Nothing
 * here is measured at the location; the tab says so. The claims follow
 * `.claude/docs/rock-drying-research.md` (§2.4 wet strength, §3 porosity, §3.1
 * friction, §4 per-family notes, §10 corrections) and carry no figure that §10
 * could not source.
 *
 * **`dries` is a band of the drying table, not a copy of it.** The hours live
 * only in `dryingModel.ts` (`MIN_HOURS`/`MAX_HOURS`); `dryingModel.test.ts`
 * holds every row here to the band its `MAX_HOURS` falls in, so the words on
 * this tab cannot drift from the clock the score runs on.
 *
 * **`unknown` has no guide.** It means nobody recorded the rock, and a profile
 * for it would describe a rock that may not be there.
 */

/** How long rain keeps it off-limits: `hours` ≤ 12 h, `day` ≤ 48 h, `days` beyond. */
export type DryingPace = 'hours' | 'day' | 'days'

/**
 * What water does to its strength (§2.4, §3's wet-strength column). Not display only:
 * `fragile` caps the score's drying clock at elapsed time (`maxDryingRate`, apps/api).
 */
export type WetStrength = 'holds' | 'softens' | 'fragile'

/** The pattern the tab drew for it. **No screen reads it since the Crag tab's variant B** (owner, 2026-11-29, which dropped the header art); kept so it can come back. */
export type RockTexture =
  | 'crystalline'
  | 'bedded'
  | 'columnar'
  | 'vesicular'
  | 'banded'
  | 'sheeted'
  | 'pocketed'
  | 'clastic'

/** Its colour family — the key into `rockSwatchV2` in `packages/design`. **No screen reads it since the Crag tab's variant B** (owner, 2026-11-29, which dropped the header art and "Most similar to"); kept so either can come back. */
export type RockSwatch =
  | 'granite'
  | 'pale'
  | 'rhyolite'
  | 'basalt'
  | 'tuff'
  | 'quartzite'
  | 'slate'
  | 'gneiss'
  | 'sandstoneBuff'
  | 'sandstoneRed'
  | 'grit'
  | 'limestone'
  | 'conglomerate'

export type RockGuide = {
  swatch: RockSwatch
  texture: RockTexture
  /** One line under the name. */
  tagline: string
  dries: DryingPace
  whenWet: WetStrength
  /** The holds and features it is known for, as chips. */
  styles: readonly string[]
  rain: string
  sun: string
  /** How the rock itself came to be. */
  formed: string
  /** How that made the holds climbers use. */
  holds: string
  /** Do. */
  care: readonly string[]
  /** Don't. */
  avoid: readonly string[]
  /** The familiar rock it is most like as a material; null for a familiar rock, or none sourced. */
  similar: RockSimilar | null
}

/** "Most similar to: Granite", and the one sourced reason why. **No screen reads it since the Crag tab's variant B** (owner, 2026-11-29, which dropped the header art and "Most similar to"); kept so either can come back. */
export type RockSimilar = {
  rock: Exclude<RockType, 'unknown'>
  /** One sentence, in its own words, of what the source says. */
  why: string
}

const NO_WIRE = 'Scrub with a wire brush — use nylon or bristle'

const GUIDES: Record<Exclude<RockType, 'unknown'>, Omit<RockGuide, 'similar'>> = {
  granite: {
    swatch: 'granite',
    texture: 'crystalline',
    tagline: 'Coarse crystals locked into a sealed, tough surface.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Cracks', 'Slab', 'Friction', 'Edges'],
    rain: 'Sheds water fast and loses no strength wet — but rubber won’t stick until it’s dry.',
    sun: 'Friction fades as it warms. Chase shade in summer and sun in winter.',
    formed: 'Granite is magma that cooled slowly deep underground, which gave its crystals time to grow large and lock together.',
    holds: 'Expect cracks and slabs. The cracks opened as the rock above eroded away, and the coarse crystals give slabs their friction.',
    care: ['Brush off chalk and tick marks as you leave', 'Let wet streaks in cracks drain before trusting them'],
    avoid: [NO_WIRE],
  },
  granite_weathered: {
    swatch: 'granite',
    texture: 'crystalline',
    tagline: 'Granite with a gritty, crumbling rind.',
    dries: 'hours',
    whenWet: 'softens',
    styles: ['Slab', 'Friction', 'Slopers'],
    rain: 'The gritty rind holds water after the face looks dry.',
    sun: 'A dry, cool day gives the best friction on the grit.',
    formed: 'This is granite that has sat at the surface long enough for the weather to start breaking down its crystals.',
    holds: 'Expect slab and friction climbing on a gritty surface. Crystals and flakes can snap off, so test them before you pull.',
    care: ['Test crystals and flakes before weighting them'],
    avoid: ['Pulling hard on wet crystals — they pop off', NO_WIRE],
  },
  anorthosite: {
    swatch: 'pale',
    texture: 'crystalline',
    tagline: 'Dense, pale and abrasive.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Edges', 'Crimps', 'Friction'],
    rain: 'Dense rock that sheds rain within hours.',
    sun: 'Pale rock reflects sunlight, so it stays cooler than dark rock beside it.',
    formed: 'Anorthosite formed in a magma chamber, where light crystals floated up and piled together into rock that is almost one mineral.',
    holds: 'Expect edges and crimps on very strong rock. Its surface is so abrasive that it wears through skin and rope fast.',
    care: ['Tape up — it’s hard on skin'],
    avoid: [NO_WIRE],
  },
  syenite_porous: {
    swatch: 'granite',
    texture: 'pocketed',
    tagline: 'A porous igneous rock riddled with huecos.',
    dries: 'day',
    whenWet: 'fragile',
    styles: ['Huecos', 'Pockets', 'Roofs', 'Slopers'],
    rain: 'Huecos hold water for days, and wet holds snap.',
    sun: 'Desert sun dries the face quickly; the pockets lag behind.',
    formed: 'This syenite is magma that cooled underground about 35 million years ago and was uncovered as the limestone above it wore away.',
    holds: 'Expect huecos: hollows that wind and water carved into the rock. They make pockets, jugs and roofs, and they trap rainwater.',
    care: ['Wait at least a day after rain — the park enforces it'],
    avoid: ['Climbing after rain — a snapped hold is gone for good'],
  },
  rhyolite: {
    swatch: 'rhyolite',
    texture: 'crystalline',
    tagline: 'Fine-grained volcanic rock, dense and fast to dry.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Edges', 'Crimps', 'Cracks'],
    rain: 'Low porosity — sheds rain within hours.',
    sun: 'Darker faces soak up sun and warm quickly.',
    formed: 'Rhyolite is silica-rich lava that cooled fast at the surface, so its crystals are too small to see.',
    holds: 'Expect edges, crimps and cracks on dense, fine-grained rock.',
    care: ['Check blocks and flakes — fractured volcanic rock can be loose'],
    avoid: [NO_WIRE],
  },
  basalt_dense: {
    swatch: 'basalt',
    texture: 'columnar',
    tagline: 'Dense lava rock, split by cooling cracks into blocks or columns.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Cracks', 'Stemming', 'Corners', 'Arêtes'],
    rain: 'Almost no pore space — dries in hours and loses no strength.',
    sun: 'Dark rock soaks up sun, so a sunny face gets hot fast.',
    formed: 'Dense basalt is lava that cooled at the surface into hard, fine-grained rock.',
    holds: 'Expect cracks and columns. The lava shrank as it cooled and split into columns, most with six sides, with cracks between them.',
    care: ['Check blocks between cracks — freeze and thaw loosens them'],
    avoid: [NO_WIRE],
  },
  basalt: {
    swatch: 'basalt',
    texture: 'vesicular',
    tagline: 'Lava rock — dense columns or bubbly flow tops.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Cracks', 'Edges', 'Pockets'],
    rain: 'The kind isn’t recorded, so we time it like the slow, bubbly kind.',
    sun: 'Dark rock soaks up sun, so a sunny face gets hot fast.',
    formed: 'Basalt is lava that cooled quickly at the surface.',
    holds: 'Expect cracks and columns. The lava shrank as it cooled and split into columns, most with six sides, with cracks between them.',
    care: ['Check blocks and bubble edges before weighting them'],
    avoid: [NO_WIRE],
  },
  basalt_vesicular: {
    swatch: 'basalt',
    texture: 'vesicular',
    tagline: 'Bubbly lava rock full of gas holes.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Pockets', 'Jugs', 'Edges'],
    rain: 'The gas holes trap water and take a day or more to empty.',
    sun: 'Dark rock soaks up sun, so a sunny face gets hot fast.',
    formed: 'This basalt came from gas-rich lava. Bubbles formed as the lava rose and were frozen in place when it cooled.',
    holds: 'Expect pockets. Every hole you pull on was once a gas bubble in the lava.',
    care: ['Tape up — bubble edges are sharp'],
    avoid: ['Cranking on thin bubble walls — they snap'],
  },
  tuff_welded: {
    swatch: 'tuff',
    texture: 'pocketed',
    tagline: 'Volcanic ash, fused solid by its own heat.',
    dries: 'day',
    whenWet: 'holds',
    styles: ['Edges', 'Pockets', 'Knobs'],
    rain: 'Dries fast and holds up like granite. Locals go once the ground is dry.',
    sun: 'Shade and a breeze beat full sun for friction.',
    formed: 'Welded tuff is volcanic ash that landed so hot, over 1,100 °F, that it fused into solid rock.',
    holds: 'Expect pockets, knobs and edges. Minerals harden the surface into a crust, and pockets form where the softer rock behind it wears away.',
    care: ['Test knobs before pulling on them'],
    avoid: [NO_WIRE],
  },
  tuff_nonwelded: {
    swatch: 'tuff',
    texture: 'pocketed',
    tagline: 'Soft, porous volcanic ash rock.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Pockets', 'Huecos', 'Slopers'],
    rain: 'Soaks up rain and weakens for days.',
    sun: 'Sun dries the face first; the core stays wet long after.',
    formed: 'Soft tuff is volcanic ash that landed too cool to fuse and was cemented together later.',
    holds: 'Expect huecos, pockets and cracks. The soft rock erodes easily, which carves those features but also leaves the holds fragile.',
    care: ['Give it days after rain, not hours'],
    avoid: ['Climbing it damp — holds crumble', NO_WIRE],
  },
  volcanic_breccia: {
    swatch: 'tuff',
    texture: 'clastic',
    tagline: 'Angular chunks of rock set in a finer cement.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Knobs', 'Edges', 'Pockets'],
    rain: 'Brittle when wet and slow to dry. Locals give it several sunny days after a storm.',
    sun: 'Shade and a breeze beat full sun for friction.',
    formed: 'Volcanic breccia is broken volcanic rock: angular chunks welded together by lava or ash.',
    holds: 'Expect knobs and edges: the chunks sticking out of the rock are the holds. Some are loose, so test each one before you weight it.',
    care: ['Test every knob before you trust it'],
    avoid: ['Pulling on knobs while the rock is wet'],
  },
  quartzite: {
    swatch: 'quartzite',
    texture: 'bedded',
    tagline: 'Sandstone baked into glassy, very hard rock.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Edges', 'Crimps', 'Cracks', 'Roofs'],
    rain: 'Near-zero pore space — sheds water fast and never weakens.',
    sun: 'Slick once it’s warm or humid. Go on cool, dry days.',
    formed: 'Quartzite is sandstone that mountain building heated and squeezed until its quartz grains fused together.',
    holds: 'Expect sharp edges and crimps. The rock breaks straight through its grains instead of around them, which leaves crisp holds.',
    care: ['Keep holds clean — polish shows fast'],
    avoid: ['Climbing it humid and expecting friction'],
  },
  slate: {
    swatch: 'slate',
    texture: 'sheeted',
    tagline: 'Old seafloor mud, pressed into thin sheets.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Edges', 'Slab', 'Crimps'],
    rain: 'No pore space to fill — one of the fastest rocks to dry.',
    sun: 'Dark slate heats quickly in the sun.',
    formed: 'Slate is seafloor mud that mountain building squeezed until its clay turned into flat mica flakes, all lined up.',
    holds: 'Expect thin edges and smooth slabs. The rock splits cleanly along its flakes, which makes sharp edges and faces with little friction.',
    care: ['Check thin edges — they can snap'],
    avoid: ['Pulling outward on loose sheets'],
  },
  gneiss_schist: {
    swatch: 'gneiss',
    texture: 'banded',
    tagline: 'Banded rock, squeezed and folded deep underground.',
    dries: 'hours',
    whenWet: 'holds',
    styles: ['Edges', 'Crimps', 'Flakes'],
    rain: 'The face dries fast, but water seeps along the bands for longer.',
    sun: 'Friction is best on cool days; seeps dry slowest in shade.',
    formed: 'Gneiss and schist are older rocks that were reheated and squeezed until their minerals lined up in layers.',
    holds: 'Expect edges and flakes that follow the layers. The rock splits along its grain, so the holds run the same way as the banding.',
    care: ['Watch for seep lines along the bands'],
    avoid: ['Pulling outward on flakes that follow the layers'],
  },
  sandstone: {
    swatch: 'sandstoneBuff',
    texture: 'bedded',
    tagline: 'Sand grains cemented into stone.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Slopers', 'Pockets', 'Edges', 'Cracks'],
    rain: 'The kind isn’t recorded, so we time it like the softest sandstone.',
    sun: 'The surface dries first — the inside takes far longer.',
    formed: 'Sandstone is sand laid down by rivers or wind, then buried and cemented together by silica, calcite or iron.',
    holds: 'Expect cracks and edges. Cracks follow natural fractures down through the layers, and the glue between the grains sets how strong holds are.',
    care: ['Dig into the sand at the base: damp sand means damp rock'],
    avoid: ['Climbing it damp — holds break and never grow back', NO_WIRE],
  },
  // Fragile, not holds (owner, 2026-09-29): Hinckley Sandstone at Robinson Park
  // is ~96% quartz and still breaks after rain, and the local ethic is to stay
  // off it. The ~0% wet strength loss in the research is one lab result for
  // clean, clay-free rock — the cement decides, and it is not visible.
  sandstone_quartz_arenite: {
    swatch: 'sandstoneBuff',
    texture: 'bedded',
    tagline: 'Quartz sand grains, cemented together.',
    dries: 'day',
    whenWet: 'fragile',
    styles: ['Edges', 'Slopers', 'Friction'],
    rain: 'Tough quartz grains, but the cement between them weakens when wet. Give it a day or two.',
    sun: 'Grippy when cool; slopers go greasy in the heat.',
    formed: 'This sandstone is almost pure quartz. The sand weathered until little else was left, and then it was cemented.',
    holds: 'Expect smooth, solid rock with slopers, edges and friction. The quartz grains are tough, but the cement between them breaks when wet.',
    care: ['Dig into the sand at the base: damp sand means damp rock'],
    avoid: ['Climbing it damp — holds break and never grow back', NO_WIRE],
  },
  sandstone_ferruginous: {
    swatch: 'sandstoneRed',
    texture: 'bedded',
    tagline: 'Iron-cemented sandstone with a hard outer skin.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Crimps', 'Edges', 'Pockets', 'Roofs'],
    rain: 'The hard skin is thin, and the rock behind it stays damp longer.',
    sun: 'Iron-dark faces warm fast in direct sun.',
    formed: 'This sandstone formed when groundwater carried iron through it and left it behind in hard bands.',
    holds: 'Expect pockets and iron edges. The iron bands stick out of the face as extra holds, and weathering hollows pockets between them.',
    care: ['Stay off it until it’s dry'],
    avoid: ['Brushing hard — it wears through the case', NO_WIRE],
  },
  sandstone_arkose: {
    swatch: 'grit',
    texture: 'clastic',
    tagline: 'Coarse, pebbly grit with pink feldspar grains.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Slopers', 'Friction', 'Arêtes', 'Cracks'],
    rain: 'Slick and prone to seeps when wet, though tougher than desert sandstone.',
    sun: 'Best on cold, breezy days — friction drops off fast in warmth.',
    formed: 'Arkose is feldspar-rich sand that eroded off granite and was laid down by rivers and their deltas.',
    holds: 'Expect rounded breaks, slopers and friction. Feldspar wears away faster than quartz, leaving the rough grains your rubber grips.',
    care: ['Save the slopers for a cold day'],
    avoid: ['Climbing it damp', NO_WIRE],
  },
  sandstone_eolian: {
    swatch: 'sandstoneRed',
    texture: 'bedded',
    tagline: 'Ancient desert dunes, turned to stone.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Cracks', 'Splitters', 'Slopers'],
    rain: 'Soaks up rain and loses much of its strength until it’s dry right through.',
    sun: 'Sun dries the surface fast; the inside takes far longer.',
    formed: 'This sandstone was once desert dunes, buried and turned to stone. Its sweeping lines are the old dune layers.',
    holds: 'Expect incut edges. A dark desert varnish coats the face, and where it has partly worn away it leaves sharp, positive holds.',
    care: ['Dig into the sand at the base: damp sand means damp rock'],
    avoid: ['Climbing it wet — snapped holds are gone for good', NO_WIRE],
  },
  sandstone_soft: {
    swatch: 'sandstoneBuff',
    texture: 'bedded',
    tagline: 'Weakly cemented sandstone — the most fragile kind.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Slopers', 'Pockets', 'Cracks'],
    rain: 'The slowest rock to dry, and it weakens badly while wet.',
    sun: 'The surface dries first — the inside takes far longer.',
    formed: 'Soft sandstone is sand that rivers carried into a shallow sea, where it settled in layers held by a weak clay cement.',
    holds: 'Expect towers and cracks. Vertical cracks split the layers into towers, and the weak glue means holds wear down and break easily.',
    care: ['Follow the local rules — they exist for this rock'],
    avoid: ['Climbing it damp', 'Wedging metal gear into cracks'],
  },
  limestone: {
    swatch: 'limestone',
    texture: 'pocketed',
    tagline: 'Stone built from ancient sea life.',
    dries: 'days',
    whenWet: 'softens',
    styles: ['Pockets', 'Tufas', 'Crimps', 'Overhangs'],
    rain: 'The kind isn’t recorded, so we time it like soft limestone. Seeps can run for weeks.',
    sun: 'Steep, shady walls stay climbable when slabs bake.',
    formed: 'Limestone is built from the shells and skeletons of sea creatures that piled up on warm, shallow sea floors.',
    holds: 'Expect pockets and tufas. Slightly acidic rain dissolves pockets into the rock, and water running down the wall builds tufas.',
    care: ['Watch for polish on popular routes'],
    avoid: ['Trusting a seep-stained hold'],
  },
  limestone_dense: {
    swatch: 'limestone',
    texture: 'pocketed',
    tagline: 'Hard, compact limestone.',
    dries: 'day',
    whenWet: 'holds',
    styles: ['Pockets', 'Crimps', 'Tufas', 'Overhangs'],
    rain: 'The face dries within a day — seeps can stay wet for weeks.',
    sun: 'Steep, shady walls stay climbable when slabs bake.',
    formed: 'Limestone is built from the shells and skeletons of sea creatures that piled up on warm, shallow sea floors.',
    holds: 'Expect pockets and edges. Slightly acidic rain slowly dissolves the rock, widening its cracks and carving pockets and caves.',
    care: ['Watch for polish on popular routes'],
    avoid: ['Trusting a seep-stained hold'],
  },
  limestone_porous: {
    swatch: 'limestone',
    texture: 'pocketed',
    tagline: 'Soft, chalky limestone or tufa.',
    dries: 'days',
    whenWet: 'fragile',
    styles: ['Tufas', 'Pockets', 'Jugs'],
    rain: 'Drinks water and softens — wet tufa breaks.',
    sun: 'Sun helps the face, but soaked rock dries from the inside out slowly.',
    formed: 'Limestone is built from the shells and skeletons of sea creatures that piled up on warm, shallow sea floors.',
    holds: 'Expect tufas, the ribs and columns you pinch. They grow where water running down the wall leaves dissolved limestone behind.',
    care: ['Give it days after rain'],
    avoid: ['Pulling on wet tufa', NO_WIRE],
  },
  dolomite: {
    swatch: 'pale',
    texture: 'pocketed',
    tagline: 'Limestone’s harder, magnesium-rich cousin.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Pockets', 'Edges', 'Crimps'],
    rain: 'Pockets hold water after the face has dried, and damp holds can break.',
    sun: 'Pale rock reflects sunlight and stays cooler than dark rock.',
    formed: 'Dolomite is limestone in which magnesium replaced some of the calcium, often before the rock had hardened.',
    holds: 'Expect pockets, edges and crimps. Water seeping through the rock slowly dissolves it and hollows out the pockets.',
    care: ['Check pockets for water before committing'],
    avoid: ['Trusting a seep-stained hold'],
  },
  carbonate_cherty: {
    swatch: 'limestone',
    texture: 'banded',
    tagline: 'Limestone or dolomite with hard chert bands.',
    dries: 'day',
    whenWet: 'softens',
    styles: ['Edges', 'Crimps', 'Pockets'],
    rain: 'Holds loosen where the chert meets the softer rock, most of all when wet.',
    sun: 'Pale rock reflects sunlight and stays cooler than dark rock.',
    formed: 'This is limestone or dolomite with lumps and bands of chert, a hard silica that replaced some of the carbonate.',
    holds: 'Expect pockets that water has dissolved into the rock, and hard lumps of chert. Holds loosen where the chert meets the softer rock.',
    care: ['Test chert edges before weighting them'],
    avoid: ['Pulling on chert lumps while the rock is wet'],
  },
  conglomerate: {
    swatch: 'conglomerate',
    texture: 'clastic',
    tagline: 'Rounded pebbles and cobbles set in cement.',
    dries: 'days',
    whenWet: 'softens',
    styles: ['Cobbles', 'Pinches', 'Pockets'],
    rain: 'The cement holding the cobbles softens when wet, and you can’t see it happen.',
    sun: 'Shade and a breeze beat full sun for friction.',
    formed: 'Conglomerate is river or glacial gravel: rounded cobbles glued together by finer sand and mud.',
    holds: 'Expect cobbles to pinch and the pockets left where cobbles fell out. How well the cement holds decides which cobbles stay put.',
    care: ['Test every cobble before pulling'],
    avoid: ['Pulling on cobbles while the rock is wet'],
  },
}

/**
 * **The familiar rock an obscure one is most like, as a material** (owner,
 * 2026-11-12): what it formed from or shares its make-up with, never how it
 * climbs, which would be an opinion. Sourced like `formed` (the pages are in
 * `rock-drying-research.md` beside §7). The familiar rocks themselves and
 * their variants have none, and so does any rock no page compares
 * (anorthosite, slate, non-welded tuff): a gap, never a guess.
 */
const SIMILAR: Record<Exclude<RockType, 'unknown'>, RockSimilar | null> = {
  granite: null,
  granite_weathered: null,
  anorthosite: null,
  syenite_porous: { rock: 'granite', why: 'Close to granite in make-up, with little or no quartz.' },
  rhyolite: { rock: 'granite', why: 'Granite’s volcanic twin: it erupted instead of cooling underground.' },
  basalt_dense: null,
  basalt: null,
  basalt_vesicular: null,
  tuff_welded: { rock: 'rhyolite', why: 'Welded tuff is usually rhyolite ash, fused solid.' },
  tuff_nonwelded: null,
  volcanic_breccia: { rock: 'conglomerate', why: 'Like conglomerate, but its chunks are sharp, not rounded.' },
  quartzite: { rock: 'sandstone', why: 'It began as quartz sandstone, hardened by heat and pressure.' },
  slate: null,
  gneiss_schist: { rock: 'granite', why: 'Much gneiss is granite, banded later by heat and pressure.' },
  sandstone: null,
  sandstone_quartz_arenite: null,
  sandstone_ferruginous: null,
  sandstone_arkose: null,
  sandstone_eolian: null,
  sandstone_soft: null,
  limestone: null,
  limestone_dense: null,
  limestone_porous: null,
  dolomite: { rock: 'limestone', why: 'Most dolomite began as limestone and was changed by magnesium.' },
  carbonate_cherty: { rock: 'limestone', why: 'Limestone or dolomite with hard chert set in it.' },
  conglomerate: { rock: 'sandstone', why: 'A close relative of sandstone, with rounded gravel in place of sand.' },
}

/** The guide for a rock type; `null` for `unknown` — nobody recorded the rock. */
export function rockGuide(rockType: RockType): RockGuide | null {
  return rockType === 'unknown' ? null : { ...GUIDES[rockType], similar: SIMILAR[rockType] }
}

/** The word under a drying gauge. */
export const DRYING_PACE_LABEL: Record<DryingPace, string> = {
  hours: 'Hours',
  day: 'A day or two',
  days: 'Days',
}

/** The word under a wet-strength gauge. */
export const WET_STRENGTH_LABEL: Record<WetStrength, string> = {
  holds: 'Holds up',
  softens: 'Softens',
  fragile: 'Fragile',
}

