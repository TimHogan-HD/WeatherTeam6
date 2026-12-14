import { useState, type CSSProperties } from 'react'
import { colorsV2 } from '@weatherteam6/design/tokens'
import { OBSERVED_CONDITIONS_LABEL, QUICK_ROCKS, type HourlySeries, type QuickRock } from '@weatherteam6/types'
import { typeV2 } from '../theme/tokens.css.js'
import { bareButton } from '../theme/styles.js'
import { quickCheckInput } from '../lib/feedback.js'
import { useCreateFeedback, useDeleteFeedback } from '../hooks/useFeedback.js'

/**
 * **Rock right now?** (#766, owner 2026-12-14, mockup `was-it-dry.html`
 * variant D): one row under Today's hero at a crag. One tap saves a quick
 * forecast check — the rock word, now, and the app's reading for the hour —
 * and the row turns into "Damp at 10:14 · Undo". The full Report keeps grip,
 * sun, walls and the verdict.
 *
 * Words wait for `/hourly` to settle, so a tap never saves "no reading" for an
 * hour that was still loading (defect class 7). A failed `/hourly` still
 * saves, with no reading, as the full form does.
 */
export function RockNowRow({
  locationId,
  hourly,
}: {
  locationId: string
  hourly: { data: HourlySeries | undefined; isPending: boolean }
}) {
  const create = useCreateFeedback()
  const remove = useDeleteFeedback()
  const [saved, setSaved] = useState<{ id: string; rock: QuickRock; at: string } | null>(null)

  const tap = (rock: QuickRock) => {
    const input = quickCheckInput(locationId, rock, hourly.data)
    create.mutate(input, {
      onSuccess: (row) =>
        setSaved({
          id: row.id,
          rock,
          at: new Date(input.observed_at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
        }),
    })
  }
  const undo = () => {
    if (saved === null) return
    remove.mutate(saved.id, {
      onSuccess: () => {
        setSaved(null)
        create.reset()
      },
    })
  }

  const busy = create.isPending || remove.isPending || hourly.isPending
  return (
    <div
      role="group"
      aria-label="Rock right now"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        alignItems: 'center',
        columnGap: '8px',
        minHeight: '44px',
        margin: '14px 2px 0',
        borderTop: `1px solid ${colorsV2.line}`,
        borderBottom: `1px solid ${colorsV2.line}`,
      }}
    >
      <span style={{ ...typeV2.lead, fontSize: '15px', color: colorsV2.txtMuted }}>
        {create.isError ? 'Couldn’t save. Tap again' : remove.isError ? 'Couldn’t undo' : 'Rock right now?'}
      </span>
      {saved === null ? (
        <span style={{ display: 'flex' }}>
          {QUICK_ROCKS.map((r) => (
            <button
              key={r}
              type="button"
              disabled={busy}
              onClick={() => tap(r)}
              style={{ ...word, opacity: busy ? 0.5 : 1 }}
            >
              {OBSERVED_CONDITIONS_LABEL[r]}
            </button>
          ))}
        </span>
      ) : (
        <span role="status" style={{ display: 'flex', alignItems: 'center', ...typeV2.lead, fontSize: '15px', color: colorsV2.txt2 }}>
          <b style={{ fontWeight: 600, color: colorsV2.txt1 }}>{OBSERVED_CONDITIONS_LABEL[saved.rock]}</b>
          &nbsp;at {saved.at}
          <button type="button" disabled={remove.isPending} onClick={undo} style={{ ...word, paddingRight: 0 }}>
            {remove.isPending ? 'Undoing…' : 'Undo'}
          </button>
        </span>
      )}
    </div>
  )
}

/** A word that reads as a link and is still a 44 px target. */
const word: CSSProperties = {
  ...bareButton,
  ...typeV2.lead,
  fontSize: '15px',
  color: colorsV2.brandInk,
  minHeight: '44px',
  minWidth: '44px',
  padding: '0 6px',
  textAlign: 'center',
}
