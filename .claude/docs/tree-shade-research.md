# Tree shade from lidar: Red Wing, Phase 1

Measured 2026-12-23 with `npm run compare:tree-shade --workspace=apps/api`. Research only: the app
still ships bare-earth skylines and the owner's `tree_shaded` list (`locations.md`), and the owner's
list wins where it and this disagree. Sources, licences and file quirks are in `api-sources.md`
§ "Tree canopy".

## The survey behind the trees

- **Flown 2 May 2020 over these walls** [High]: the GPS time on every point sampled in the window
  says so, and it matches lift 05022020B in the
  [collection report](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/metadata/MN_GoodhueCounty_2020_A20/MN_GoodhueCo_1_2020/reports/Collection%20Report%20Goodhue%20County%203DEP%20Lidar_Ayres.pdf).
  The whole county ran 8 April to 3 May 2020.
- **Leaf-off or just breaking bud** [Medium, inferred]: no document for this survey states a leaf
  condition. USGS [prefers leaf-off](https://pubs.usgs.gov/tm/11b4/pdf/tm11-B4.pdf) without requiring
  it, and early May is about when southern Minnesota's trees start to leaf. In the window, 40% of the
  last returns from split pulses reached the ground.
- **Wisconsin's survey does not help.** `WI_Statewide_2021`'s Pierce County cloud (1 to 22 April 2021,
  [metadata](https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/metadata/WI_Statewide_2021_B21/WI_StWide_2_Pierce_2021/reports/vendor_provided_xml/WI_Statewide_2021_B21_WU30034_ClassifiedPointCloud.xml))
  is in the bucket and only grazes the window. [High]
- **Meta's source image is dated 17 September 2018** here, in the tile's own metadata [High], so
  leaves were on [Medium, inferred from the date].

## Sun hours

Each cell is bare earth / lidar with trees / Meta canopy on bare earth. "Trees" marks the owner's list.

**At the foot, 1.5 m up, as the app measures it:**

| Wall | Faces | Owner | 21 June | 20 March | 21 December |
| --- | --- | --- | --- | --- | --- |
| Annadonia Area | 25° | trees | 6.3 / 0.7 / 0.6 | 2.2 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 |
| Large Roof Area | 37° | trees | 5.9 / 0.0 / 0.0 | 0.6 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 |
| New Vice Area | 40° | trees | 6.1 / 0.0 / 0.0 | 0.3 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 |
| Perfect Crimb Area | 4° | trees | 4.2 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 |
| Cyclops Area | 172° | | 8.1 / 0.0 / 2.3 | 9.8 / 0.0 / 0.0 | 8.3 / 0.0 / 0.0 |
| Winter Wall | 164° | | 8.8 / 2.9 / 5.4 | 10.3 / 1.5 / 0.0 | 8.4 / 0.0 / 0.0 |

**Half way up the wall** (not asked for; run to explain the first table):

| Wall | Faces | Owner | 21 June | 20 March | 21 December |
| --- | --- | --- | --- | --- | --- |
| Annadonia Area | 25° | trees | 6.3 / 4.9 / 6.2 | 2.2 / 2.2 / 2.2 | 0.0 / 0.0 / 0.0 |
| Large Roof Area | 37° | trees | 5.9 / 4.0 / 5.8 | 3.1 / 0.0 / 0.5 | 0.0 / 0.0 / 0.0 |
| New Vice Area | 40° | trees | 6.1 / 0.8 / 5.8 | 3.3 / 0.0 / 0.1 | 0.0 / 0.0 / 0.0 |
| Perfect Crimb Area | 4° | trees | 6.8 / 0.1 / 5.1 | 0.3 / 0.0 / 0.0 | 0.0 / 0.0 / 0.0 |
| Cyclops Area | 172° | | 8.6 / 8.6 / 8.6 | 10.9 / 10.5 / 10.8 | 8.5 / 8.3 / 8.5 |
| Winter Wall | 164° | | 8.8 / 8.4 / 8.8 | 10.5 / 9.8 / 10.5 | 8.6 / 8.6 / 8.6 |

## Verdict

- **At the foot, only Meta's canopy in June tells the owner's four walls from the other two.** The four
  keep 0.6 h or less; Cyclops keeps 2.3 h (28% of its bare-earth sun) and Winter Wall 5.4 h (61%). [High
  that this is what the method gives; one day, one source, six walls]
- **Every other foot reading shades the south walls too.** The lidar leaves Cyclops 0 h and Winter Wall
  2.9 h in June, and Meta leaves both 0 h in March. By either source both read 0 h in December, from
  over 8 h on bare earth. So computed foot shade cannot replace the list as it stands. [High]
- **Half way up, the lidar separates them, but not cleanly.** The south walls keep 93% or more of
  their sun on all three days. In June, New Vice and Perfect Crimb lose 87% and 99% of theirs, Large
  Roof 32% and Annadonia 22%. In June Meta's canopy takes 25% from Perfect Crimb
  there and 5% or less from the rest.
- **Why the foot over-reads, most likely** [Medium]: a tree is a solid column from its top to the
  ground here, so one crown a few metres out blocks everything below it. Real trees let light under
  and through, and in December the broadleaf ones are bare. OpenBeta's wall names are pointers, so a
  face's foot may also not be where climbers stand.

## What was checked, and what was not

- The survey's ground points sit on the 1 m DEM with a median of 0.00 m and a spread of 0.05 m, best
  aligned with no shift. A survey more than 0.5 m off is refused.
- Bare earth walked again agrees with the committed skylines within 0.17 h. The committed feet are
  rounded to about a metre, which is the difference.
- Reading the point cloud one level denser (`-- --depth 11`) moved no figure at the foot by more than
  0.2 h, and half way up only Large Roof (4.0 to 3.4 h) and Winter Wall (8.4 to 8.1 h) in June.
- The bare earth has no hole in the window; one would stop the script.
- 30 cells of the window had no return. None could change a wall's sun, so no wall was withheld.
- **Not verified:** anything on the ground, the leaf state from a record, the accuracy of Meta's
  heights on this bluff, trees growing or falling since 2018 and 2020, and trees more than 300 m from
  the walls (25 m of tree there stands under 5° high).

## What the owner said (2026-12-23)

- **Winter Wall gets full sun all year; the trees there do not block much.** So its foot figures above
  are wrong, by either source. The half-way-up figures (93% or more of bare earth) are the ones that
  agree with the owner.
- **Tree shade follows the seasons**: less in winter, when the leaves are down. No dates given.
- **Full or partial depends on how close the trees are to the wall.** This method ignores that: every
  tree is solid at any distance.
- **Computed shade adds to or checks `tree_shaded`, never replaces it**, and only after testing and
  observation on the ground.
- **Shade could feed the score later**, once there is more data and confirmation. Nothing does now.
- **No observations are coming soon**: it is winter and the owner is not at the walls. Until some
  exist, nothing here is tested and none of it goes into the app.

Still open: the leaf-on and leaf-off dates, and the choice between adding to the list and checking it.
