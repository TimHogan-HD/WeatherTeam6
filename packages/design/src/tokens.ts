/**
 * WeatherTeam6 — Design Tokens
 * Extracted from: design_handoff_crux_conditions (radar.css, walls.css, trips.css, README).
 * Those mockup files were deleted on 2026-09-23 — recover them from the
 * `archive/2026-09-23-pre-cleanup` tag. Canonical source was the `.crux-phone`
 * CSS custom properties block in radar.css.
 * Shape: React Native style objects, from the deleted Expo app. The web app is the only
 * consumer and reads `type`, `shadow` and `layout` through its adapter,
 * `apps/miniapp/src/theme/tokens.css.ts`.
 *
 * Usage:
 *   import { colors, type, spacing, radius, shadow } from '@weatherteam6/design/tokens'
 */

// ─────────────────────────────────────────────
// COLORS
// ─────────────────────────────────────────────

export const colors = {
  // Background
  /** Screen background — use as LinearGradient start/mid/end */
  bgGradientTop: '#4a5568',
  bgGradientMid: '#1a202c',
  bgGradientBottom: '#0d1117',

  /** Radar map canvas / deep wells */
  mapCanvas: '#0a0e14',

  // Text hierarchy
  /** Hero / primary text, stat values */
  txt1: '#f0f4f8',
  /** Body copy / stat values — min opacity 0.82 */
  txt2: 'rgba(226,232,240,0.82)',
  /** Subtitles / meta — min opacity 0.62 */
  txt3: 'rgba(226,232,240,0.62)',
  /** Labels / keys — min opacity 0.50 */
  txt4: 'rgba(226,232,240,0.50)',
  /** Time-axis ticks ONLY — reserved, do not use elsewhere */
  txt5: 'rgba(226,232,240,0.38)',

  // Surfaces
  /** Default card background */
  card: 'rgba(255,255,255,0.07)',
  /** Raised / active card background */
  card2: 'rgba(255,255,255,0.10)',

  // Borders
  /** Default border */
  line: 'rgba(226,232,240,0.14)',
  /** Stronger border / input outline */
  line2: 'rgba(226,232,240,0.22)',

  // Status / conditions
  /** Good conditions, primary action, high confidence (lime) */
  good: '#b8f542',
  /** Fair conditions, medium confidence (amber) */
  fair: '#f6ad55',
  /** Poor conditions, severe weather, compass N (red) */
  poor: '#fc8181',
  /** Precip / rain accents, info-blue */
  rain: 'rgba(144,205,244,0.95)',
  /** Sun window / direct-sun viz */
  sun: 'rgba(253,186,116,0.9)',

  // On-lime text (lime fill backgrounds only)
  /** Text color when rendered on a --good (lime) fill */
  onGood: '#0d1117',

  // Radar intensity ramp (precip echoes)
  radarLight: 'rgba(99,179,237,0.65)',
  radarModerate: 'rgba(63,131,248,0.75)',
  radarBand: 'rgba(59,130,246,0.15)',
  radarHeavy: 'rgba(246,173,85,0.80)',    // amber — maps to --fair language
  radarSevere: 'rgba(252,129,129,0.85)',  // red — maps to --poor language

  // Interactive / selection states
  /** Active lime tint background (chips, selected rows) */
  goodTint: 'rgba(184,245,66,0.10)',
  /** Active lime tint border */
  goodTintBorder: 'rgba(184,245,66,0.28)',
  /** Stronger lime tint (in-range calendar cells) */
  goodTintStrong: 'rgba(184,245,66,0.14)',
  /** Selected lime tint (crag option selected) */
  goodTintSelected: 'rgba(184,245,66,0.08)',
  goodTintSelectedBorder: 'rgba(184,245,66,0.30)',

  /** Fair tint background */
  fairTint: 'rgba(246,173,85,0.10)',
  /** Sun tint background */
  sunTint: 'rgba(253,186,116,0.10)',
} as const;

/**
 * The v2 surface palette — **dark only**, from the WT6 Figma file's "V2" page
 * (2026-09). The light variant on the same page lands in its own pass.
 *
 * **Tonal steps on a dark grey ground** (owner's pick G, 2026-11-24,
 * `docs/handoffs/design-mockups/background-variants.html`): a neutral
 * `#121416` instead of near-black, and each level a fixed step lighter (bands
 * and wells, cards, tiles), so surfaces separate by tone and the hairline stays
 * quiet. The ground is flat; the teal glow above it was removed. The status hues are
 * `colors.good`/`fair`/`poor` unchanged; what v2 adds is an *ink* for each —
 * a lighter tone for text set on that hue's own tint, where the base hue reads
 * dim.
 *
 * `poorInk` was first derived by lightening `poor`, when the Locations frame
 * showed no poor score; the Overview frame's day pill draws one, and `poorInk`
 * is now its colour.
 */
export const colorsV2 = {
  /** Screen ground. */
  bg: '#121416',
  /** Header band, legend strip, and the wells chips sit in. */
  surface: '#1a1d1f',
  /** Card fill. */
  card: '#1d2022',
  /** Hairline on cards, chips and controls: quiet, since tone does the grouping. */
  line: '#26292c',
  /** A field's border: what says there is something to fill in, so 3:1 or better on every surface (WCAG 1.4.11). */
  fieldLine: '#767d84',
  /** Primary text. */
  txt1: '#f4f7fa',
  /** Secondary text — meta, legend, the card chevron. The hybrid mockup's `--muted`. */
  txtMuted: '#bccad0',
  /** Text on a `good` tint. */
  goodInk: '#c8f76a',
  /** Text on a `fair` tint. */
  fairInk: '#f8bd72',
  /** Text on a `poor` tint. */
  poorInk: '#ff8b91',
  /** A well inside a card: the hour cells of the Overview's Today strip. */
  raised: '#282b2e',
  /** Secondary text on a tinted surface: the hero's high/low and weather line. The hybrid mockup's `--txt2`. */
  txt2: '#d3e1e4',
  /** An unselected tab: 4.5:1 or better on every surface, `raised` included. */
  txtTab: '#959ca3',
  /**
   * The hybrid look's accent (owner, 2026-10-19, the mockup's aqua): what is
   * chosen — a tab's pill, the lit app-bar tab, the crag switcher's underline —
   * and the back chevron. `brandInk` is the lighter one for words and icons.
   * Never a score colour; `good` stays the conditions rung.
   */
  brand: '#1DC5D2',
  brandInk: '#6fe3ec',
  /** Words on a filled `brand` button — "+ New trip", "Create trip" (the mockup's `--onBrand`). */
  onBrand: '#032026',
  /** Chance of rain, as a figure. The hybrid mockup's `--rain`. */
  rain: '#bcc7fd',
  /** Rain as a mark — chance capsules and columns, rain dots — and the dew point line (hybrid mockup). */
  rainMark: '#a5b4fc',
  /** The rain amount line on Hourly, and its range band (hybrid mockup). */
  rainLine: '#dfe4ff',
  /**
   * Rain as an amount in inches: the rain charts' block columns and their
   * figures, a cyan apart from `rainMark`'s chance (owner, 2026-10-30, rain
   * chart mockup version 1).
   */
  rainAmount: '#7fd1f0',
  /** The ends of a filled chance capsule on Overview's Today chart, either side of `rainMark` (hybrid mockup). */
  rainCapsuleTop: '#e3e8ff',
  rainCapsuleBottom: '#6f7fe0',
  /** The "Raining now" pill (#313): `rainMark` as a tint and a border, words in `rain`. */
  rainTint: 'rgba(165,180,252,0.14)',
  rainTintBorder: 'rgba(165,180,252,0.38)',
  /** A trip day's Agreement chip: its tint and its words (the mockup's `.agree`). */
  agreement: '#c3a6ff',
  agreementInk: '#d9c8ff',
  /** A p10–p90 band on the temperature chart (hybrid mockup). */
  rangeFrost: '#cfe8ff',
  /** The air line with no score to colour it: a city, or an hour without one (hybrid mockup). */
  airNeutral: '#dfe6ec',
  /** Daily's low–high bar: its cool and warm ends, and the track under it (hybrid mockup's `.tbar`). */
  tempBarCool: '#7fd1c4',
  tempBarWarm: '#ffd36b',
  tempBarTrack: 'rgba(255,255,255,0.08)',
  /** The sustained-wind line and its range (hybrid mockup's `--wind`). */
  wind: '#7fd1c4',
  /** Gusts, dashed, beside `wind`. */
  gust: '#e8fbf7',
  /** River gage height, as a line: the Gauges card's River chart (#589 mockup's `--river`). */
  river: '#9ec5ff',
  /** Soil moisture at 5 cm, as a line: the Gauges card's Ground chart (#589 mockup's `--soil`). A tan kept clear of `fair`'s amber. */
  soil: '#d9b98a',
  /** The Crag tab's line of how far the rock sits above its dew point (hybrid mockup's condensation chart). */
  dewMargin: '#7fd1c4',
  /**
   * The sun in the sky icons, Daily and Hourly. A pale yellow kept clear of
   * the score ladder's `fair` amber, so a sunny day never reads as a fair
   * score. 12.5:1 on `card`, 13.7:1 on `surface`. Clouds take `txtMuted`.
   */
  sun: '#f3e08a',
  /**
   * The Today tab's sun lane (WT6 UI Fix, owner 2026-12-09): an hour with some
   * bright sun, and an hour with little, beside `sun` for a sunny one. Greys,
   * so a dull hour never reads as a score colour.
   */
  sunSome: '#c9cdd3',
  sunLittle: '#5b6068',
  /** A chart's value gridlines, on the Hourly tab. */
  grid: '#232e3b',
  /** A chart legend's words, and the sustained-wind line. */
  legend: '#c9d2dc',
  /**
   * The humidity line on Hourly's temperature chart. Orchid (owner, 2026-10-29):
   * it shares that chart with the dashed dew-point line in `rainMark`, and the
   * mockup's violet `--hum` was a second shade of the same hue. `agreement`
   * keeps the violet; it appears only on Trips.
   */
  humidity: '#ee9fe0',
  /**
   * Snow, and rain and snow together, on the Precip tab — beside `rain`.
   * The Figma frame draws a mixed event in `fair` amber; that colour is the
   * conditions ladder's and is not available for a data mark, so the kinds
   * take their own hues, cooler to warmer: rain, mix, snow.
   */
  precipMix: '#b794f4',
  precipSnow: '#e2dcfb',
  /**
   * `gradeStep1`-`5`: the Crag tab's grade bars, easiest to hardest, one grey
   * in rising lightness (the WT6 UI Fix mockup's `--g0` to `--g4`, owner 2026-12-06).
   * Difficulty, not conditions: grey keeps them off the score ladder.
   */
  gradeStep1: '#6c7079',
  gradeStep2: '#8a8e96',
  gradeStep3: '#a9acb3',
  gradeStep4: '#c9cbd0',
  gradeStep5: '#eceef2',
} as const;

/**
 * Stone colours for the Crag tab's textured header, one set per rock family.
 * **Decoration, not data**: nothing is encoded in them, so they sit outside
 * the status ladder and the data ramps. `base` fills, `grain` and `fleck` draw
 * the texture over it; each set is muted so it sits on the dark `colorsV2`
 * ground without competing with the card's text.
 * **No screen reads it since the Crag tab's variant B** (owner, 2026-11-29, which dropped the header art and "Most similar to"); kept so either can come back.
 */
export const rockSwatchV2 = {
  granite: { base: '#6f6663', grain: '#9a8d88', fleck: '#2f2b2a' },
  pale: { base: '#8d9096', grain: '#b4b7bc', fleck: '#5c6066' },
  rhyolite: { base: '#6e4f4a', grain: '#8f6a62', fleck: '#3f2c29' },
  basalt: { base: '#2c3034', grain: '#454b51', fleck: '#16191c' },
  tuff: { base: '#8a7a62', grain: '#a8977b', fleck: '#5d503f' },
  quartzite: { base: '#9b8a88', grain: '#c2b3ae', fleck: '#6c5d5b' },
  slate: { base: '#3c4652', grain: '#566271', fleck: '#252c34' },
  gneiss: { base: '#5d6166', grain: '#8c9197', fleck: '#2e3135' },
  sandstoneBuff: { base: '#9a7f57', grain: '#bca06f', fleck: '#6b5639' },
  sandstoneRed: { base: '#8e4f33', grain: '#b26a44', fleck: '#5e3120' },
  grit: { base: '#7d6450', grain: '#a2826a', fleck: '#4a3a2e' },
  limestone: { base: '#8a8a84', grain: '#aeaea6', fleck: '#5e5e59' },
  conglomerate: { base: '#6e5a48', grain: '#9a8068', fleck: '#3d3127' },
} as const;

/**
 * The Map tab's basemap: OpenFreeMap's `dark` style with every layer recoloured
 * onto this palette (`apps/miniapp/src/lib/mapStyle.ts`), plus hillshade and
 * contours. **Decoration, not data**: the ground stays dark and quiet so the
 * pins' status colours are the brightest marks on the map. A value that is
 * already a `colorsV2` surface is that token rather than a copy of it.
 */
export const mapV2 = {
  /** Land, and any fill no other key names. */
  land: colorsV2.surface,
  /** Lakes and sea. */
  water: '#0b1a2a',
  /** Rivers and streams, as lines. */
  river: '#1d4f73',
  /** Parks, woods, landcover and land use. */
  park: '#131c22',
  building: colorsV2.card,
  /** Minor roads, paths, railways, and building outlines. */
  minorLine: colorsV2.line,
  /** Motorways, trunk and primary roads. */
  majorRoad: '#4a5a6c',
  /** State and country borders. */
  boundary: '#3a4858',
  /** Place and road names. */
  label: colorsV2.txtMuted,
  /** Names of lakes, seas and rivers. */
  waterLabel: '#5f8fb4',
  /** The halo behind every label, so it reads over hillshade. */
  labelHalo: colorsV2.bg,
  /** Hillshade's slopes facing away from the light. */
  hillshadeShadow: '#05070a',
  /** Hillshade's slopes facing the light. */
  hillshadeHighlight: colorsV2.txtMuted,
  /** Contour lines, warm so they are not read as roads. */
  contour: '#5c5244',
  /** A major contour's elevation figure. */
  contourLabel: '#a39580',
} as const;

/**
 * A saved location's pin on the Map tab: a dot in its score's status colour,
 * ringed in the ground colour so it holds against any basemap, with its name
 * and score in a chip beside it.
 */
export const mapPin = {
  /** The dot's diameter, ring included. */
  dot: 14,
  /** The ground-coloured ring inside the dot's edge. */
  ring: 2,
  /** The status-coloured halo outside it. */
  halo: 1.5,
} as const;

/**
 * The status ladder as **surfaces**: each rung's tinted card, row and pill,
 * from the Overview frame of the WT6 Figma "V2" page.
 *
 * Opaque, not `withOpacity` over the ground: the Figma's values are hand-picked
 * and a computed tint lands visibly off them. `good` is the Figma's own. The
 * frame draws `fair` and `poor` only as the day row and its pill; their `hero`
 * and `heroMuted` are the row tint and a neutral muted ink, since the frame
 * shows no hero on either rung.
 */
export const toneSurfacesV2 = {
  good: {
    hero: '#132a1f',
    heroLine: 'rgba(184,245,66,0.35)',
    heroRule: '#2a4034',
    heroMuted: '#93a69a',
    heroBand: 'rgba(184,245,66,0.13)',
    row: '#111d18',
    pill: '#213d28',
    pillLine: '#3e6b43',
    pillInk: '#b8f542',
  },
  fair: {
    hero: '#1d1912',
    heroLine: 'rgba(246,173,85,0.35)',
    heroRule: '#40331f',
    heroMuted: '#a69a8a',
    heroBand: 'rgba(246,173,85,0.13)',
    row: '#1d1912',
    pill: '#3a2b17',
    pillLine: '#7a5727',
    pillInk: '#f8bd72',
  },
  poor: {
    hero: '#211416',
    heroLine: 'rgba(252,129,129,0.35)',
    heroRule: '#40262a',
    heroMuted: '#a68e91',
    heroBand: 'rgba(252,129,129,0.13)',
    row: '#211416',
    pill: '#432126',
    pillLine: '#7a3438',
    pillInk: '#ff8b91',
  },
} as const;

export const uvScale = [
  '#4ade80', '#86efac', '#fde047', '#fbbf24', '#fb923c',
  '#f97316', '#ef4444', '#dc2626', '#b91c1c', '#7c3aed', '#6d28d9',
] as const

/**
 * Wind speed, as a single-hue magnitude ramp: calm to strong.
 *
 * **Not diverging, and not the status hues.** There is no ideal wind to diverge
 * around — the score's wind component is monotonic, full marks at or below
 * 15 km/h and zero at or above 50 — so one hue getting brighter is the honest
 * encoding of a magnitude. Two stops, interpolated like `tempScale`.
 */
export const windScale = ['#a0aec0', '#f0f4f8'] as const;

/**
 * Chance of rain, as a single-hue ramp across 0-100% of ensemble members.
 *
 * **Its own scale, and it has to be.** The radar intensity ramp's thresholds
 * are *rates* in mm/h; feeding a percentage into it reaches two of its four
 * steps and puts a hard break at exactly 50%, above which 51% and 100% are the
 * same colour. A probability is not a rate.
 */
export const chanceScale = ['#2c5282', '#63b3ed'] as const;

/**
 * Route difficulty on the guidebook screens, easiest band first: 5.9 and under,
 * 5.10, 5.11, 5.12, 5.13 and up (`GRADE_BANDS` in `packages/types`).
 *
 * **The WT6 Figma's own colours, by owner decision 2026-09-29** — blue, teal,
 * lime, amber, red, exactly as the "03 · Guidebook Flow" Crag frame draws them.
 * Three of them are `colors.good`/`fair`/`poor`, which the rule reserves for the
 * conditions ladder; the owner chose these over a single-hue violet ramp that
 * kept them apart, so **the exception covers grade marks only** — a grade bar,
 * column, legend swatch or chip, always beside its printed grade or count. No
 * other data mark borrows the status hues on the strength of this.
 */
export const gradeScale = ['#90cdf4', '#7fd1c4', '#b8f542', '#f6ad55', '#fc8181'] as const;

/**
 * Boulder problems beside `gradeScale` — the Figma's violet, which is also
 * `colorsV2.precipMix`. Off the ramp because a V grade is not on that scale: a
 * V4 is not "harder than 5.13", and a sixth step would say it is.
 */
export const gradeBoulder = '#b794f4';

/**
 * The Map radar's legend: IEM's N0Q composite colours every 5 dBZ from 0 to
 * 65 (pyIEM `ramps/composite_n0q.txt`). Not the app's palette and never to be
 * restyled: the legend has to match the tiles IEM draws, so these change only
 * if IEM's ramp does.
 */
export const radarN0q = {
  0: '#9098b4',
  5: '#6376a8',
  10: '#4568a6',
  15: '#60b4d4',
  20: '#43d67e',
  25: '#0eb314',
  30: '#0b840e',
  35: '#327308',
  40: '#ffe200',
  45: '#ffac00',
  50: '#f80000',
  55: '#aa0000',
  60: '#ffeaff',
  65: '#f960fa',
} as const;

/**
 * The Map's rain-total legend (24 and 72 hours): IEM's MRMS accumulation
 * colours at each inch mark, from pyIEM `mrms.make_colorramp()` read through
 * IEM's millimetre-to-index encoding (`scripts/mrms/make_mrms_rasters.py`).
 * Like `radarN0q`, it matches the tiles IEM draws and is never restyled.
 * `radarNoCoverage` is the grey IEM paints where radar does not reach; the Map
 * matches it pixel for pixel and redraws it as a hatch (`hatchNoCoverage`).
 */
export const radarRainIn = {
  0.01: '#0006ff',
  0.1: '#003cff',
  0.25: '#0096ff',
  0.5: '#00fea2',
  0.75: '#00fe06',
  1: '#8afe00',
  1.5: '#c6fe00',
  2: '#fed800',
  3: '#fe6000',
  4: '#fe0006',
  6: '#fe0096',
  10: '#fe24fe',
} as const;

export const radarNoCoverage = '#909090';

/**
 * Air temperature, as a **diverging ramp around the ideal climbing temperature**.
 *
 * A named scale rather than five loose colours, exactly as `uvScale` above is — it is one
 * encoding, and splitting it across five token names would let a consumer use half of it.
 *
 * Offsets are **degrees Fahrenheit from ideal**, matching the mockup this was lifted from:
 * neutral at ideal, cool below, warm then hot above. Interpolate *between* the stops — the
 * ramp is continuous, which is what lets `fair` and `poor` sit next to each other in it
 * without being confusable. As discrete steps they measure ΔE 13.0 apart, below the floor
 * for telling two hues apart, and that was a real defect in the first Phase 3 build.
 *
 * `rain`, `fair` and `poor` are the palette's own values, repeated here as literals only
 * because a ramp has to be a flat list of stops. The two ends are new.
 */
/**
 * The Crag A score as a **continuous** ramp, 0-100, for a mark that draws the
 * score itself (the Overview's Today line). Owner, 2026-09-30: a range rather
 * than hard cut-offs.
 *
 * **The colour never contradicts the band word** (owner, 2026-10-29). Each
 * `SCORE_BANDS` rung — poor under 40, fair 40-59, good 60+ — holds its own
 * status hue flat, and the ramp blends only within 4 points of each edge
 * (36→44, 56→64), so 39 and 40 stay neighbours without a 61 reading amber.
 * The stops once sat at each rung's middle (20 · 50 · 80), which painted a
 * 61, a good hour, nearer fair than good. Above 64 good brightens to its ink
 * by 100, so a 95 still stands out from a 64. These are the status hues
 * because this mark *is* the ladder; no other data mark borrows them.
 */
export const scoreScale = [
  { score: 36, color: colors.poor },
  { score: 44, color: colors.fair },
  { score: 56, color: colors.fair },
  { score: 64, color: colors.good },
  { score: 100, color: colorsV2.goodInk },
] as const

export const tempScale = [
  { offsetF: -25, color: '#4299e1' },  // deep blue — too cold to pull hard
  { offsetF: -8,  color: '#90cdf4' },  // = colors.rain
  { offsetF: 0,   color: '#cbd5e0' },  // neutral ink — ideal
  { offsetF: 22,  color: '#f6ad55' },  // = colors.fair
  { offsetF: 48,  color: '#fc8181' },  // = colors.poor — too hot for the rubber
] as const

// ─────────────────────────────────────────────
// TYPOGRAPHY
// ─────────────────────────────────────────────
// Google Fonts: Barlow Condensed (400/500/600/700), Barlow (400/500/600).
// The family names below are the old expo-font names; the web maps them in
// `apps/miniapp/src/theme/fonts.ts`.

/**
 * Two faces. Figures are set in the display face since the interim cleanup
 * (2026-12-06), which retired IBM Plex Mono so one screen no longer mixes three.
 */
export const fonts = {
  /** Display / UI — headings, stat values, labels, nav, buttons */
  display: 'BarlowCondensed',
  /** Body / running copy — sentences, hints, metadata, provenance */
  body: 'Barlow',
} as const;

export const type = {
  /** Screen title: 30/700, tracking -0.01em */
  screenTitle: {
    fontFamily: fonts.display,
    fontSize: 30,
    fontWeight: '700' as const,
    letterSpacing: -0.3, // -0.01em @ 30px
    color: colors.txt1,
    lineHeight: 31,
  },

  /** Setup flow question: 24/700 */
  setupQuestion: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: '700' as const,
    letterSpacing: -0.24,
    color: colors.txt1,
    lineHeight: 26,
  },

  /** Big stat / dial number: 36/700 (range 26–46, use size prop) */
  bigStat: {
    fontFamily: fonts.display,
    fontSize: 36,
    fontWeight: '700' as const,
    color: colors.txt1,
    lineHeight: 36,
  },

  /** Card / wall name: 16/700, uppercase, tracking 0.03em */
  cardTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '700' as const,
    letterSpacing: 0.48, // 0.03em @ 16px
    textTransform: 'uppercase' as const,
    color: colors.txt1,
  },

  /** Card title large variant (walls data card): 17/700 */
  cardTitleLg: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700' as const,
    letterSpacing: 0.51,
    textTransform: 'uppercase' as const,
    color: colors.txt1,
  },

  /** Score display large (wall cards): 30/700 */
  scoreLg: {
    fontFamily: fonts.display,
    fontSize: 30,
    fontWeight: '700' as const,
    lineHeight: 30,
  },

  /** Score display medium (wall rows): 26/700 */
  scoreMd: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 26,
  },

  /** Body / hint: 12/400–500, line-height 1.5 */
  bodyMd: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colors.txt3,
    lineHeight: 18,
  },

  /** Body small: 12/400, the smallest text on screen (#644). */
  bodySm: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colors.txt3,
    lineHeight: 16,
  },

  /** Label / key: 10/600, uppercase, tracking 0.16em */
  label: {
    fontFamily: fonts.display,
    fontSize: 10,
    fontWeight: '600' as const,
    letterSpacing: 1.6, // 0.16em @ 10px
    textTransform: 'uppercase' as const,
    color: colors.txt4,
  },

  /** Label small: 9/600, uppercase, tracking 0.12em */
  labelSm: {
    fontFamily: fonts.display,
    fontSize: 9,
    fontWeight: '600' as const,
    letterSpacing: 1.08,
    textTransform: 'uppercase' as const,
    color: colors.txt4,
  },

  /** Nav / top bar location: 12/600, uppercase, tracking 0.14em */
  navLabel: {
    fontFamily: fonts.display,
    fontSize: 12,
    fontWeight: '600' as const,
    letterSpacing: 1.68,
    textTransform: 'uppercase' as const,
    color: colors.txt1,
  },

  /** Nav / top bar title: 14/700, uppercase, tracking 0.12em */
  navTitle: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '700' as const,
    letterSpacing: 1.68,
    textTransform: 'uppercase' as const,
    color: colors.txt1,
  },

  /** Time-axis tick: 9/500, txt5 ONLY */
  timeTick: {
    fontFamily: fonts.display,
    fontSize: 9,
    fontWeight: '500' as const,
    color: colors.txt5,
  },

  /** Screen subtitle: Barlow 12/400 */
  screenSub: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colors.txt3,
    marginTop: 5,
  },

  /** Source provenance badge: Barlow 9/600 */
  sourceBadge: {
    fontFamily: fonts.body,
    fontSize: 9,
    fontWeight: '600' as const,
    letterSpacing: 0.36,
    color: colors.txt4,
  },

  /** Calendar day number: 14/600 */
  calDay: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colors.txt2,
  },

  /** Calendar month heading: 17/700 */
  calMonth: {
    fontFamily: fonts.display,
    fontSize: 17,
    fontWeight: '700' as const,
    letterSpacing: 0.34,
    color: colors.txt1,
  },
} as const;

/**
 * The v2 type styles, set against `colorsV2`. Three faces with three jobs:
 * Barlow for names and controls, Barlow Condensed for the one uppercase
 * eyebrow and every figure.
 */
export const typeV2 = {
  /**
   * A line above a location's title, its rock and elevation: Barlow 13/500, sentence
   * case, muted (owner, 2026-11-23, #644: no tracked caps, lime only on scores).
   */
  eyebrow: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /** Screen title: Barlow 30/600. */
  screenTitle: {
    fontFamily: fonts.body,
    fontSize: 30,
    fontWeight: '600' as const,
    lineHeight: 36,
    color: colorsV2.txt1,
  },
  /** Line under a title — count, freshness: Barlow 12/400. */
  meta: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** Location name on a card: Barlow 19/600. */
  cardName: {
    fontFamily: fonts.body,
    fontSize: 19,
    fontWeight: '600' as const,
    lineHeight: 23,
    color: colorsV2.txt1,
  },
  /** Primary button label: Barlow 14/600. */
  button: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colors.onGood,
  },
  /** Control label — "Sort by": Barlow 13/500. */
  controlLabel: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /** Control value — "Score": Barlow 13/600. */
  controlValue: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** Figure in a chip, and the legend's key: Barlow 12/500. */
  chip: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.txt1,
  },
  /** A badge's label — "Score": Barlow 12/500. */
  badgeLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
  },
  /** A badge's figure — "100": Barlow Condensed 13/600. */
  badgeValue: {
    fontFamily: fonts.display,
    fontSize: 13,
    fontWeight: '600' as const,
  },
  /** A reading pill's label — "Dryness": Barlow 11/500. */
  pill: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
  },
  /** A reading pill's value — "Dry": Barlow 12/600. */
  pillValue: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '600' as const,
  },

  // ── Detail screen — the Overview frame ──

  /** "‹ Locations": Barlow 14/500. */
  backLink: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /**
   * The slim header (hybrid look, 2026-10-19): the crag's name in Barlow
   * Condensed 14/600 capitals, the tab's key figure in Barlow Condensed 44/700,
   * and what that figure is, in Barlow 11/500 under it. Colour is the figure's.
   */
  slimName: {
    // Sentence case since #644 variant C (owner, 2026-11-23); it was tracked caps at 14.
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 19,
    color: colorsV2.txt1,
  },
  /** Hourly's slim header names the crag as its headline (owner, 2026-10-20): Barlow Condensed 28/700. */
  slimHeadline: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 30,
    color: colorsV2.txt1,
  },
  slimFigure: {
    fontFamily: fonts.display,
    fontSize: 44,
    fontWeight: '700' as const,
    lineHeight: 40,
  },
  slimFigureLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /** A crag's name in the switcher across a crag's top (owner, 2026-10-19): Barlow Condensed 16/600. Colour is its state. */
  switcher: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  // ── Hybrid look (docs/handoffs/design-mockups/weatherteam6-hybrid.html) ──

  /** The Overview hero's crag name: Barlow Condensed 34/700 (overview rework, owner 2026-10-29). */
  heroName: {
    fontFamily: fonts.display,
    fontSize: 34,
    fontWeight: '700' as const,
    lineHeight: 36,
    color: colorsV2.txt1,
  },
  /** "Score at 2pm", under the hero's name: Barlow 13/400. */
  heroWhen: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** The Overview hero's score: Barlow Condensed 124/700. Colour is the score's. */
  heroScore: {
    fontFamily: fonts.display,
    fontSize: 124,
    fontWeight: '700' as const,
    letterSpacing: -2,
    lineHeight: 102,
  },
  /** A Score breakdown row's cause — "Humidity": Barlow Condensed 18/700. */
  whyTitle: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '700' as const,
    lineHeight: 22,
    color: colorsV2.txt1,
  },
  /** A Score breakdown row's figure — "dew point 57°F": Barlow Condensed 15/600. */
  whyFigure: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '600' as const,
    color: colorsV2.txt2,
  },
  /** A Score breakdown row's rule and meaning: Barlow 13/400. */
  whyText: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 18,
    color: colorsV2.txt2,
  },
  /** The hero's side lines — "Score", "Dryness: Dry": Barlow Condensed 18/600. */
  heroSide: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** The hero's small side line — "Basalt · 7 PM": Barlow 12/400. */
  heroSideSm: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txt2,
  },
  /** The hero's line under the score: Barlow 15/400. */
  lead: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '400' as const,
    lineHeight: 22,
    color: colorsV2.txt2,
  },
  /**
   * A section's heading — "Today", "Rain": Barlow Condensed 20/600, sentence case
   * (owner, 2026-11-23, #644 variant C: the tracked-caps brand-ink eyebrow went).
   */
  sect: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colorsV2.txt1,
  },
  /** What a section heading's right side says — "mph · GFS": Barlow 13/400. */
  sectAside: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    letterSpacing: 0.3,
    color: colorsV2.txtMuted,
  },
  /** The read hour's chip over the Overview's Today chart, a step up from the Hourly chips' `keyRow`: Barlow 14/400. */
  readChip: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** A chart's key row: Barlow 12/400, the readable floor (#644). */
  keyRow: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** A read-out figure — "54° / 38°": Barlow Condensed 21/700. */
  readFigure: {
    fontFamily: fonts.display,
    fontSize: 21,
    fontWeight: '700' as const,
    color: colorsV2.txt1,
  },
  /**
   * A reading's label, above its figure — "Dew point": Barlow 13/400, sentence
   * case (#644 variant C; it was tracked caps at 11). The tile keeps a label and
   * its figure in one column rather than at the two ends of a card (owner, 2026-10-20).
   */
  statLabel: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    lineHeight: 16,
    color: colorsV2.txtMuted,
  },
  /** A stat tile's figure — "38°F": Barlow Condensed 28/700, the mockup's `.stat3 b`. */
  statFigure: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 32,
    color: colorsV2.txt1,
  },
  /** A labelled line's label — "Dew point": Barlow 14/400. */
  lineLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '400' as const,
    color: colorsV2.txt2,
  },
  /** A labelled line's figure — "38°F": Barlow Condensed 22/700. */
  lineFigure: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: '700' as const,
    color: colorsV2.txt1,
  },
  /** Score breakdown's order — "Humidity › Cold": Barlow Condensed 19/600. */
  order: {
    fontFamily: fonts.display,
    fontSize: 19,
    fontWeight: '600' as const,
    lineHeight: 26,
    color: colorsV2.txt1,
  },
  /** A next day's score: Barlow Condensed 26/700. */
  dayScore: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 26,
  },
  /** The Conditions list's title: Barlow Condensed 40/700. */
  listTitle: {
    fontFamily: fonts.display,
    fontSize: 40,
    fontWeight: '700' as const,
    lineHeight: 40,
    color: colorsV2.txt1,
  },
  /** A filled `brand` button's label — "+ New trip", "Create trip": Barlow Condensed 16/700 (the mockup's `.pbtn`). */
  brandButton: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '700' as const,
    color: colorsV2.onBrand,
  },
  /** A crag's name on the list, and a trip's: Barlow Condensed 22/700. */
  listName: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: '700' as const,
    lineHeight: 24,
    color: colorsV2.txt1,
  },
  /** A crag's score on the list: Barlow Condensed 40/700. Colour is the score's. */
  listScore: {
    fontFamily: fonts.display,
    fontSize: 40,
    fontWeight: '700' as const,
    lineHeight: 36,
  },
  /** The list's and Daily's small lines — "Dryness: Dry · Limestone": Barlow 12/400. */
  rowSmall: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    lineHeight: 17,
    color: colorsV2.txt2,
  },
  /** The Crag tab: the OpenBeta area's name at the top (WT6 UI Fix mockup, owner 2026-12-06). */
  cragArea: {
    fontFamily: fonts.body,
    fontSize: 24,
    fontWeight: '600' as const,
    lineHeight: 28,
    letterSpacing: -0.48, // -0.02em @ 24px
  },
  /** The Crag tab: a section's name (Walls, Routes, Grades, The rock). */
  cragHeading: {
    fontFamily: fonts.body,
    fontSize: 17,
    fontWeight: '600' as const,
    lineHeight: 20,
  },
  /** The Crag tab: a small label under a figure or beside a heading. */
  cragLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    lineHeight: 15,
    color: colorsV2.txtMuted,
  },
  /** The Crag tab: a count (routes, walls, a route type). */
  cragFigure: {
    fontFamily: fonts.display,
    fontSize: 24,
    fontWeight: '600' as const,
    lineHeight: 24,
  },
  /** The sun dial's time, in its middle. */
  dialTime: {
    fontFamily: fonts.display,
    fontSize: 56,
    fontWeight: '600' as const,
    lineHeight: 56,
    letterSpacing: -0.56, // -0.01em @ 56px
  },
  /** The sun dial's line under the time: the light left. */
  dialNote: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '500' as const,
    lineHeight: 18,
    color: colorsV2.txt2,
  },
  /** Sunrise and sunset at the sun dial's ends. */
  dialEnd: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '600' as const,
    lineHeight: 15,
  },
  /** A wall's name on the Crag tab's list. */
  wallName: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  /** A wall's hours of sun, right of its name. */
  wallSun: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  /** A grade bar's count over the bar; a past-week gauge's inches over the tube. */
  gradeValue: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '600' as const,
    lineHeight: 15,
  },
  /** The Crag tab's rock: its name, under The rock. */
  rockName: {
    fontFamily: fonts.body,
    fontSize: 20,
    fontWeight: '400' as const,
    lineHeight: 25,
    letterSpacing: -0.2,
  },
  /** The Crag tab's rock: one line beside its label. */
  rockLine: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '500' as const,
    lineHeight: 20,
  },
  /** The Crag tab: an area's, a wall's or a route's name (the mockup's `.wt`). */
  guideTitle: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 30,
    color: colorsV2.txt1,
  },
  /** A route's grade under its name (`.rtop .grade`). */
  routeGrade: {
    fontFamily: fonts.display,
    fontSize: 40,
    fontWeight: '700' as const,
    lineHeight: 42,
  },
  /** A route row's grade and name (`.rrow`). */
  guideRowGrade: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '700' as const,
    lineHeight: 22,
  },
  guideRowName: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colorsV2.txt1,
  },
  /** A day's score in a wall's week (`.wk b`). */
  weekScore: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '700' as const,
    lineHeight: 24,
  },
  /** A day's name on Daily — "Wednesday": Barlow Condensed 22/700. */
  dayName: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: '700' as const,
    lineHeight: 24,
    color: colorsV2.txt1,
  },
  /** A day's date under its name on Daily — "Oct 21": Barlow 13/500. */
  dayDate: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
    lineHeight: 16,
    color: colorsV2.txtMuted,
  },
  /** A day's score on Daily: Barlow Condensed 34/700. Colour is the score's. */
  dailyScore: {
    fontFamily: fonts.display,
    fontSize: 34,
    fontWeight: '700' as const,
    lineHeight: 34,
  },
  /** A day's low and high on Daily, either side of its bar: Barlow 15/600. */
  dayTemp: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  /** A day's chance of rain on Daily: Barlow Condensed 20/600, rain ink. */
  dayChance: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colorsV2.rain,
  },
  /** Daily's line under a day — "good 9a–11p · Dry · 0 in · peak wind 11 mph": Barlow 14/400. */
  daySub: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 20,
    color: colorsV2.txt2,
  },
  /**
   * The Daily list's rows (owner, 2026-11-24, mockup `daily-card-text.html` B with the stat
   * row): sized for reading at arm's length (owner, 2026-11-24: 14 px was too small on a
   * 450 px phone): the score 28, the day 22, the stat values 18, the figures 17, the dates
   * and labels 14–16. The score is the only colour on a row.
   */
  /** A day's short name on Daily — "Wed": Barlow Condensed 22/700. */
  dailyDay: {
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: '700' as const,
    lineHeight: 26,
    color: colorsV2.txt1,
  },
  /** A day's date beside its name on Daily — "Nov 25": Barlow 16/500. */
  dailyDate: {
    fontFamily: fonts.body,
    fontSize: 16,
    fontWeight: '500' as const,
    lineHeight: 20,
    color: colorsV2.txtMuted,
  },
  /** A day's low, high and chance of rain on Daily: Barlow 17/600. */
  dailyFigure: {
    fontFamily: fonts.body,
    fontSize: 17,
    fontWeight: '600' as const,
    lineHeight: 22,
    color: colorsV2.txt2,
  },
  /** A stat's label on a Daily row — "Score", "Good", and "forecasts differ" under a Sun value: Barlow 14/400. */
  dailyStatLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '400' as const,
    lineHeight: 18,
    color: colorsV2.txtTab,
  },
  /** A stat's value on a Daily row — "9a–8p", "Dry": Barlow 18/600. */
  dailyStatValue: {
    fontFamily: fonts.body,
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colorsV2.txt1,
  },
  /** A day's score in its stat on Daily: Barlow Condensed 28/700. Colour is the score's. */
  dailyStatScore: {
    fontFamily: fonts.display,
    fontSize: 28,
    fontWeight: '700' as const,
    lineHeight: 30,
  },
  /** The list card's "now" under its score: Barlow 12/400, the readable floor (#644). */
  daySmall: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** Hourly's day picker — "Today", "Thu": Barlow Condensed 15/600. Colour is its state. */
  dayPick: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '600' as const,
  },
  /**
   * Hourly's rows (owner, 2026-11-24, hourly-rows mockup): a row's hour, a
   * day's word and a view chip — "9 AM", "Thu", "Wind": Barlow Condensed 16/600.
   * Colour is its state.
   */
  hourPick: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600' as const,
    lineHeight: 18,
  },
  /** A figure in an Hourly row or an opened hour — "12%", "8": Barlow Condensed 18/600. Colour is its series'. */
  hourFigure: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '600' as const,
    lineHeight: 20,
  },
  /** Hourly's open day over the week strip — "Wednesday": Barlow Condensed 26/700. */
  dayHeadline: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 30,
  },
  /** A week-strip tile's word — "Wed", "Today": Barlow 13/600, as written (#644: no tracked caps). Colour is its state. */
  dayTileWord: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '600' as const,
  },
  /** A week-strip tile's date — "21": Barlow Condensed 26/700. Colour is its state. */
  dayTileDate: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '700' as const,
    lineHeight: 26,
  },
  /** A tab label: Barlow 15/600. Colour is the tab's state. */
  tab: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '600' as const,
  },
  /** A bottom bar tab's word under its glyph — "Conditions": Barlow 12/14, 500 (Construct `tab-bar`; 12 since the December audit's decision 12, for the 12 px floor). Colour is the tab's state. */
  navLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 14,
    fontWeight: '500' as const,
    letterSpacing: 0.11,
  },
  /** A small line over a figure — "Conditions now · 13:00": Barlow 13/500, as written (#644: no tracked caps). */
  kicker: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
  },
  /** The hero's present temperature: Barlow Condensed 46/600. */
  heroTemp: {
    fontFamily: fonts.display,
    fontSize: 46,
    fontWeight: '600' as const,
    lineHeight: 52,
    color: colorsV2.txt1,
  },
  /** The hero's labelled high and low: Barlow 13/400. */
  heroHiLo: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    color: colorsV2.txt2,
  },
  /** Running text on a card — the hero's weather line: Barlow 14/400. */
  body: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '400' as const,
    color: colorsV2.txt2,
  },
  /** A gauge's label — "Dryness": Barlow 12/500. */
  gaugeLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
  },
  /** A gauge's word — "Dry": Barlow 26/600. */
  gaugeWord: {
    fontFamily: fonts.body,
    fontSize: 26,
    fontWeight: '600' as const,
    lineHeight: 31,
    color: colorsV2.txt1,
  },
  /** A gauge's figure — the score: Barlow Condensed 26/600. */
  gaugeFigure: {
    fontFamily: fonts.display,
    fontSize: 26,
    fontWeight: '600' as const,
    lineHeight: 31,
  },
  /** A band's label — "Good hours": Barlow 14/500. */
  bandLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '500' as const,
    color: colorsV2.txt2,
  },
  /** A band's value — "All day": Barlow 16/600. */
  bandValue: {
    fontFamily: fonts.body,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  /** Caveats, captions and the sources footer: Barlow 12/400, 17 leading. */
  note: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    lineHeight: 17,
    color: colorsV2.txtMuted,
  },
  /** A disclosure control — "Measurements": Barlow 13/500. */
  disclosure: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
    color: colorsV2.txt2,
  },
  /** A card's title — "Today": Barlow 17/600. */
  cardTitle: {
    // The same heading as `sect` (#644 variant C), so every section on every tab reads alike.
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '600' as const,
    lineHeight: 24,
    color: colorsV2.txt1,
  },
  /** A link inside a card — "Reset", "Create another link": Barlow 14/600, in the hybrid's aqua ink. */
  cardLink: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colorsV2.brandInk,
  },
  /** An hour cell's clock label: Barlow 12/400. */
  cellHour: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** An hour cell's temperature: Barlow Condensed 16/600. */
  cellFigure: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** An hour cell's reading word: Barlow 12/500. */
  cellWord: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
  },
  /** A day row's date — "Thursday · 9/24": Barlow 14/600. */
  rowTitle: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** A day row's pill — "Score 82": Barlow Condensed 12/600. */
  rowPill: {
    fontFamily: fonts.display,
    fontSize: 12,
    fontWeight: '600' as const,
  },
  /** A Daily row's figure chip — "36% · 0.03 in", and the low: Barlow 12/400. */
  dayChip: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** The emphasised figure in a Daily chip — the high: Barlow 12/500. */
  dayChipStrong: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.txt1,
  },
  /** The sky word beside a day's date — "Sunny morning": Barlow 13/500, under the date's weight. */
  daySky: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '500' as const,
    color: colorsV2.txt2,
  },
  /** A fact's label — "Last rain": Barlow 14/500. */
  factLabel: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /** A fact's value — "about 41 h ago": Barlow Condensed 14/600. */
  factValue: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** A footer's heading — "Sources": Barlow 12/500. */
  footerLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },

  // ── Detail screen — the Hourly frame ──

  /** A day chip — "Today", "Thu": Barlow 12/600. Colour is the chip's state. */
  dayTab: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '600' as const,
  },
  /** Beside a card title — "in 3 days": Barlow 13/400. */
  aside: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** A reading tile's label — "Dryness": Barlow 11/500. */
  tileLabel: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.txtMuted,
  },
  /** A reading tile's word — "Drying": Barlow 20/600. */
  tileWord: {
    fontFamily: fonts.body,
    fontSize: 20,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** A reading tile's figure — the score: Barlow Condensed 20/600. */
  tileFigure: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** A chart's name — "Temperature": Barlow 16/600. */
  chartTitle: {
    fontFamily: fonts.body,
    fontSize: 16,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** A chart's unit beside its name — "°F": Barlow 12/400. */
  chartUnit: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** A chart's headline figure — "56–64°F": Barlow Condensed 14/600. */
  chartValue: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '600' as const,
    color: colorsV2.txt1,
  },
  /** An axis tick — "06", "70°": Barlow 12/400. */
  axisTick: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
  /** A chart legend's key — "Dew point": Barlow 12/500. */
  legend: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '500' as const,
    color: colorsV2.legend,
  },

  // ── Detail screen — the Precip tab ──

  /** A compact legend key — "Dry", "Snow": Barlow 11/400. */
  legendSm: {
    fontFamily: fonts.body,
    fontSize: 12,
    fontWeight: '400' as const,
    color: colorsV2.txtMuted,
  },
} as const;

// ─────────────────────────────────────────────
// SPACING
// ─────────────────────────────────────────────

export const spacing = {
  /**
   * Horizontal screen gutter: where hairlines and filled surfaces start. Text
   * sits `textInset` further in, so every screen has one text edge at 18px
   * (#644 variant C: a 16px phone padding, sections inset 2px).
   */
  screenH: 16,
  /** Text inset inside the gutter; the one text edge is `screenH + textInset`. */
  textInset: 2,
  /** Top safe area / status bar clearance */
  topSafe: 48,
  /**
   * Top clearance in the web app. The browser's `env(safe-area-inset-top)`
   * already clears the status bar, so `topSafe` stacked on it double-counted.
   */
  topWeb: 16,
  /** Standard card internal padding */
  cardPad: 14,
  /** Card padding compact variant */
  cardPadSm: 12,
  /** List item vertical gap */
  listGap: 8,
  /** List item vertical gap compact */
  listGapSm: 6,
  /** Chip / tag row gap */
  chipGap: 5,
  /** Chip / tag row gap standard */
  chipGapMd: 6,
  /** Inline gap (icon + text) */
  inlineGap: 7,
  /** Section top margin */
  sectionTop: 14,
  /** Setup body top padding */
  setupBodyTop: 22,
  /** Bottom nav inset (home indicator clearance) */
  bottomInset: 24,
  /** Bottom bar height above the home indicator: `bottomNav`'s row plus its bottom padding. */
  bottomNavH: 62,
  /** Micro gap — tight stack spacing (2px) */
  micro: 2,
  /** Tight gap — 4px nudges */
  tight: 4,
  /** Cell internal padding */
  cellPad: 10,
  /** Section gap — larger vertical separation */
  sectionGap: 16,
  /** v2 card-to-card gap */
  listGapLg: 12,
  /** v2 hero card padding */
  heroPad: 18,
  /** v2 gap between tab labels */
  tabGap: 20,
} as const;

// ─────────────────────────────────────────────
// BORDER RADIUS
// ─────────────────────────────────────────────

export const radius = {
  /** Standard card radius */
  card: 10,
  /** v2 card radius */
  cardV2: 16,
  /** v2 hero card radius */
  heroV2: 18,
  /** v2 row inside a card — a day row */
  rowV2: 12,
  /** A glass section card, the hybrid look's (owner, 2026-10-19). */
  glassCard: 30,
  /** Large card variant */
  cardLg: 11,
  /** Inner element radius */
  inner: 7,
  /** Chip / tile small */
  chip: 5,
  /** Chip / tile standard */
  chipMd: 8,
  /** Input / search bar */
  input: 10,
  /** Segmented control container */
  seg: 9,
  /** Segmented control item */
  segItem: 6,
  /** Step bar segment */
  stepBar: 2,
  /** Circular (aspect badge, avatar, play button) */
  full: 9999,
  /** Small tag / wtag */
  tag: 4,
  /** Source badge */
  badge: 5,
  /** Calendar day cell (range ends) */
  calRangeEnd: 8,
  /** Calendar day cell (range start) */
  calRangeStart: 8,
  /** Rail (floating layer control) */
  rail: 11,
  /** Rail button */
  railBtn: 8,
  /** A tile in Hourly's week strip, and its selection fill. */
  dayTile: 14,
} as const;

// ─────────────────────────────────────────────
// SHADOWS / GLOWS
// No drop shadows on cards. Glow accents only.
// ─────────────────────────────────────────────

export const shadow = {
  /** Lime handle / active element glow */
  goodGlow: {
    shadowColor: '#b8f542',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 0,
  },
  /** Status dot glow — good */
  goodDot: {
    shadowColor: 'rgba(184,245,66,0.6)',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 8,
    elevation: 0,
  },
  /** Status dot glow — fair */
  fairDot: {
    shadowColor: colors.fair,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 0,
  },
  /** Status dot glow — poor */
  poorDot: {
    shadowColor: colors.poor,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 0,
  },
} as const;

// ─────────────────────────────────────────────
// COMPONENT PRESETS
// Composed from primitives above. Use these as StyleSheet bases.
// ─────────────────────────────────────────────

export const components = {
  /** Standard list/detail card */
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: spacing.cardPad,
  },

  /** Raised / active card */
  cardActive: {
    backgroundColor: colors.card2,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: spacing.cardPad,
  },

  /** Input / search bar */
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line2,
    borderRadius: radius.input,
    padding: 13,
  },

  /** Layer chip default */
  layerChip: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.chip,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },

  /** Layer chip active */
  layerChipActive: {
    backgroundColor: colors.goodTint,
    borderWidth: 1,
    borderColor: colors.goodTintBorder,
    borderRadius: radius.chip,
    paddingVertical: 7,
    paddingHorizontal: 12,
  },

  /** Primary action button (lime fill) */
  btnPrimary: {
    backgroundColor: colors.good,
    borderRadius: radius.chipMd,
    paddingVertical: 15,
    alignItems: 'center' as const,
  },

  /** Primary button text */
  btnPrimaryText: {
    ...type.navLabel,
    color: colors.onGood,
  },

  /** Wtag — dry state */
  wtagDry: {
    backgroundColor: colors.goodTint,
    borderRadius: radius.tag,
    paddingVertical: 2,
    paddingHorizontal: 7,
  },

  /** Wtag — damp state */
  wtagDamp: {
    backgroundColor: colors.fairTint,
    borderRadius: radius.tag,
    paddingVertical: 2,
    paddingHorizontal: 7,
  },

  /** Wtag — sun window */
  wtagSun: {
    backgroundColor: colors.sunTint,
    borderRadius: radius.tag,
    paddingVertical: 2,
    paddingHorizontal: 7,
  },

  /** Source provenance badge */
  sourceBadge: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.badge,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },

  /** Aspect badge circle (48px) */
  aspectBadge: {
    width: 48,
    height: 48,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.line2,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },

  /** Step bar segment — inactive */
  stepBarInactive: {
    height: 3,
    borderRadius: radius.stepBar,
    backgroundColor: 'rgba(226,232,240,0.12)',
    flex: 1,
  },

  /** Step bar segment — done */
  stepBarDone: {
    height: 3,
    borderRadius: radius.stepBar,
    backgroundColor: 'rgba(184,245,66,0.50)',
    flex: 1,
  },

  /** Step bar segment — current */
  stepBarCurrent: {
    height: 3,
    borderRadius: radius.stepBar,
    backgroundColor: colors.good,
    flex: 1,
  },

  /** Chosen crag chip */
  chosenChip: {
    backgroundColor: colors.goodTint,
    borderWidth: 1,
    borderColor: colors.goodTintBorder,
    borderRadius: radius.full,
    paddingVertical: 5,
    paddingHorizontal: 10,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 5,
  },

  /** Calendar range-start cell */
  calRangeStart: {
    backgroundColor: colors.good,
    borderTopLeftRadius: radius.calRangeStart,
    borderBottomLeftRadius: radius.calRangeStart,
  },

  /** Calendar range-end cell */
  calRangeEnd: {
    backgroundColor: colors.good,
    borderTopRightRadius: radius.calRangeEnd,
    borderBottomRightRadius: radius.calRangeEnd,
  },

  /** Calendar in-range cell */
  calInRange: {
    backgroundColor: colors.goodTintStrong,
  },
} as const;

// ─────────────────────────────────────────────
// SCREEN LAYOUT HELPERS
// ─────────────────────────────────────────────

export const layout = {
  /** Standard screen horizontal padding */
  screenPadding: {
    paddingHorizontal: spacing.screenH,
  },
  /** Standard screen top inset (below safe area) */
  screenTop: {
    paddingTop: spacing.topSafe,
  },
  /** Full-bleed screen background (use with LinearGradient) */
  screen: {
    flex: 1,
  },
  /** Content area below top bar, above bottom nav */
  body: {
    flex: 1,
    paddingHorizontal: spacing.screenH,
  },
} as const;

// ─────────────────────────────────────────────
// BOTTOM NAV
// ─────────────────────────────────────────────

/**
 * The bottom bars: the app's four sections, and a crag's own tabs in the same
 * bar while one is open (owner, 2026-12-10: Construct's `tab-bar`, option A).
 * Every tab is an equal slot with its glyph over its word; the chosen one's
 * glyph fills and its word brightens, so nothing moves sideways when the
 * choice changes. Sections run left to right as the owner set them
 * (2026-10-01): Conditions, the home screen, first, then Trips beside it.
 * `icon` names a glyph in `TabGlyph` (`Icons.tsx`).
 */
export const bottomNav = {
  tabs: [
    { key: 'conditions', icon: 'sun', label: 'Conditions', route: '/' },
    { key: 'trips', icon: 'calendar', label: 'Trips', route: '/trips' },
    { key: 'map', icon: 'map', label: 'Map', route: '/map' },
    { key: 'profile', icon: 'user', label: 'Profile', route: '/profile' },
  ],
  /** A crag's tabs' glyphs, by `DetailTab` (`DetailView.tsx`). */
  detailIcons: { overview: 'sun', daily: 'week', hourly: 'clock', precip: 'drop', crag: 'mountain' },
  /** The row of tabs; the bar is this plus `padBottom` and the home-indicator inset. */
  rowH: 58,
  padTop: 9,
  padBottom: 4,
  /** Either side of the row, inside the bar. */
  padX: 6,
  iconSize: 26,
  iconStroke: 1.8,
  /** Between a glyph and its word. */
  labelGap: 4,
} as const;

/**
 * A control under a finger dims to this opacity instantly, with no transition
 * (owner, 2026-09-30), so a tap shows before a slow screen arrives. It also
 * shrinks to `scale` over `motion.pressMs` (owner, 2026-10-01); the dim does not
 * wait for the shrink.
 */
export const press = {
  opacity: 0.6,
  scale: 0.97,
} as const;

/**
 * Durations and curves for every animation in the web app (`.claude/docs/ui-craft.md`
 * §2). Everything settles at once under `prefers-reduced-motion`. `easeOut` is for
 * a control answering a tap; `drawer` is the iOS sheet curve, for something
 * released by a finger.
 */
export const motion = {
  easeOut: 'cubic-bezier(0.23, 1, 0.32, 1)',
  drawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
  pressMs: 160,
  /** A tab underline or a day chip's fill moving to the new choice. */
  slideMs: 220,
  disclosureOpenMs: 240,
  disclosureCloseMs: 180,
  fadeMs: 280,
  /**
   * A bottom bar tab's glyph landing as it is chosen: from `tabHopFrom` of its
   * size, on Construct's `tab-bar` spring (owner, 2026-12-10), which settles
   * faster than `spring`.
   */
  tabHopMs: 500,
  tabHop: 'cubic-bezier(0.3, 1.4, 0.5, 1)',
  tabHopFrom: 0.72,
  /** A pulled list springing back to rest, on `drawer`. */
  pullReturnMs: 380,
  /** A score's digits rolling to a new run's value. */
  rollMs: 700,
  /** How long `was 64` stays beside a score that changed. */
  wasHoldMs: 4000,
  /** One frame of the Map's radar loop while it plays; the newest and the last forecast frame hold for `radarHoldMs`. */
  radarFrameMs: 500,
  radarHoldMs: 1500,
  /** One breath of the Map tab's locate control while it waits for a fix. */
  locatingPulseMs: 900,
  /**
   * The hybrid look's spring (owner, 2026-10-19): it overshoots and settles, for
   * the crag's own bar rising into place. Not for a control answering a tap.
   */
  spring: 'cubic-bezier(0.2, 1.5, 0.4, 1)',
  /** The app bar sliding away as a crag opens, and back as it closes. */
  barMs: 340,
  /** The crag's own bar rising on `spring`, a beat after the app bar starts to leave. */
  dockRiseMs: 460,
  dockRiseDelayMs: 120,
  /** The score flying between the Overview's hero and the slim header. */
  headerFlyMs: 400,
  /** The slim header's line and figure arriving when the tab under it changes. */
  headerSwapMs: 350,
  /**
   * A screen drilled into slides in from the right as the one it left drifts
   * `pageDriftPct` left and fades; back is the same run the other way
   * (owner, 2026-10-19, from the hybrid mockup).
   */
  pageMs: 420,
  pageDriftPct: 28,
  /** A crag opened from the list, or the list returned to: the old screen fades and settles back to `pageFadeScale`. */
  pageFadeMs: 380,
  pageFadeScale: 0.97,
  /** One crag to the next by the switcher: the content arrives `swipePx` from the side moved toward. */
  swipeMs: 500,
  swipePx: 40,
  /** The switcher's underline sliding to the chosen crag, on `spring`. */
  switcherMs: 500,
  /**
   * A chart arriving (owner, 2026-10-21, the motion mockup's variant C): its
   * marks are uncovered left to right behind a glowing bead riding the first
   * line, starting `streamDelayMs` after its card, and the bead fades out over
   * `beadFadeMs` where the line ends.
   */
  streamMs: 700,
  streamDelayMs: 60,
  beadFadeMs: 250,
  /** A rain column springing up from its floor as the bead passes it, on `spring`. */
  columnRiseMs: 400,
  /**
   * A crag's cards arriving (owner, 2026-10-21, the mockup's "pour"): each
   * rises in `pourStepMs` after the one above and settles on `pourSpring`.
   * Opacity and position only: a card is glass over a backdrop blur, and
   * squashing it or rounding its corners redraws that blur every frame, which
   * lagged on the owner's phone (2026-10-21). Counted for the first
   * `pourSteps` cards; the rest arrive with the last of them.
   */
  pourMs: 580,
  pourStepMs: 50,
  pourSteps: 8,
  pourSpring: 'cubic-bezier(0.2, 1.3, 0.4, 1)',
  /** The list's rows and Daily's rows rising into place, each `riseStepMs` after the last. */
  riseMs: 380,
  riseStepMs: 35,
  /** A list row's weather icon popping in, on `spring`, `popDelayMs` after its row starts. */
  popMs: 420,
  popDelayMs: 80,
  /** Daily's temperature bar growing out from its low end. */
  growMs: 400,
} as const;

/**
 * The hybrid look (`docs/handoffs/miniapp-hybrid-transition-v1.md`, owner
 * 2026-10-19): a still ground, and each section a frosted glass pane over it.
 * The values are the mockup's (`docs/handoffs/design-mockups/weatherteam6-hybrid.html`)
 * final `.phone`, `.gc`, `.slim`, `.tabs` and `.appbar` rules.
 */
export const glass = {
  /** The ground: flat `colorsV2.bg` since the tonal-steps pick (2026-11-24), which removed the teal glow. */
  ground: colorsV2.bg,
  /** The pane's own colour under the blur: one tonal step above the ground. */
  tint: colorsV2.card,
  /** Light caught by a pane's edges, and the shadow it casts: the alphas below are of these. */
  light: '#ffffff',
  shade: '#000000',
  /**
   * Each pane: its fill (alpha of `tint`, or of `ground` for the header and
   * the bar), from top to bottom where it is a gradient, and
   * the blur and saturation it applies to what is behind it.
   */
  card: { fillTop: 0.36, fillBottom: 0.52, blurPx: 30, saturatePct: 190 },
  header: { fillTop: 0.52, fillBottom: 0.3, blurPx: 24, saturatePct: 200 },
  dock: { fillTop: 0.5, fillBottom: 0.5, blurPx: 18, saturatePct: 170 },
  /** Both bottom bars: Construct's `tab-bar` glass (owner, 2026-12-10), made more solid at the owner's ask ("a little less glass"). */
  bar: { fillTop: 0.92, fillBottom: 0.92, blurPx: 20, saturatePct: 115 },
  /** The Map's radar legend: the dock's fill with a light blur, so the radar under it still shows (owner, 2026-11-10). */
  legend: { fillTop: 0.5, fillBottom: 0.5, blurPx: 3, saturatePct: 100 },
  /** A card's hairline rim (alpha of `light`), a real border so a chosen card can recolour it. */
  rim: 0.12,
  /** The sheen across a card's top-left, and the fainter one at its bottom-right. */
  sheen: 0.16,
  sheenLow: 0.08,
  /**
   * A tile inside a glass card — a trip day, a grid cell (the mockup's
   * `.ttile`, `.gcell`): its fill, and the dashed rim of a day not scored yet
   * (alphas of `light`).
   */
  tileFill: 0.05,
  tileDash: 0.22,
  /** Any pane's fill when the reader asks for less transparency: near-opaque, with no blur. */
  opaqueFill: 0.92,
  /**
   * Light and shadow on each pane, as box-shadow layers in px: the lit top
   * edge, the bottom edge, the inner glow, and the shadow cast on the ground.
   */
  cardLayers: [
    { inset: true, y: 2, blur: 0, spread: 0, of: 'light', alpha: 0.55 },
    { inset: true, y: -1.5, blur: 0, spread: 0, of: 'light', alpha: 0.18 },
    { inset: true, y: 0, blur: 20, spread: 3, of: 'light', alpha: 0.09 },
    { inset: true, y: 16, blur: 28, spread: -16, of: 'light', alpha: 0.36 },
    { inset: true, y: -20, blur: 32, spread: -20, of: 'shade', alpha: 0.45 },
    { inset: false, y: 20, blur: 44, spread: -16, of: 'shade', alpha: 0.55 },
  ],
  headerLayers: [
    { inset: true, y: -1, blur: 0, spread: 0, of: 'light', alpha: 0.12 },
    { inset: false, y: 10, blur: 26, spread: -16, of: 'shade', alpha: 0.6 },
  ],
  dockLayers: [
    { inset: true, y: 1, blur: 0, spread: 0, of: 'light', alpha: 0.2 },
    { inset: true, y: 0, blur: 0, spread: 1, of: 'light', alpha: 0.08 },
    { inset: false, y: 12, blur: 30, spread: 0, of: 'shade', alpha: 0.5 },
  ],
  /** A half-pixel hairline along the bar's top edge. */
  barLayers: [{ inset: true, y: 0.5, blur: 0, spread: 0, of: 'light', alpha: 0.1 }],
} as const;

/**
 * The line charts' glow, "Soft" (owner, 2026-10-19; `GL.soft` in the mockup): a
 * blur of this standard deviation at this alpha under the line, and stroke
 * widths scaled by `strokeScale`. Phase 2 of the transition draws it.
 */
export const chartGlow = {
  blurStdDev: 1.6,
  alpha: 0.4,
  strokeScale: 0.55,
} as const;

// ─────────────────────────────────────────────
// UNITS / LOCALE
// ─────────────────────────────────────────────

export const units = {
  temperature: '°F',
  speed: 'mph',
  precipitation: 'in',
  elevation: 'ft',
  distance: 'mi',
} as const;

// ─────────────────────────────────────────────
// CONTRAST RULES (enforced — do not override)
// ─────────────────────────────────────────────
// - Min opacity 0.50 for any label (txt4)
// - Min opacity 0.65 for body copy (use txt3 at 0.62 as floor)
// - Min opacity 0.82 for stat values (txt2)
// - Never lime (#b8f542) text on dark gradient for body copy
// - Lime reserved for: numbers, accents, primary actions
// - On lime fills: text color must be onGood (#0d1117)
