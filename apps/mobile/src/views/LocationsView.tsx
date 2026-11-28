import { useState } from 'react'
import { toman } from '../lib/format'
import { IconEdit, IconPin, IconPlus, IconTrash } from '../lib/icons'
import { Button, FloatField, Status } from '../components/ui'
import { Select } from '../components/controls'
import { BottomSheet } from '../components/overlays'
import { QueryState } from '../components/QueryState'
import { useToast } from '../components/toast'
import { tap } from '../lib/native'
import { kindLabel, useLocations, usePantryActions, type Location, type LocationKind } from '../lib/pantry'
import { tr } from '../lib/i18n'

type Sheet = { kind: 'add' } | { kind: 'rename'; loc: Location } | { kind: 'remove'; loc: Location } | null

const kinds: { value: LocationKind; label: string }[] = (Object.keys(kindLabel) as LocationKind[]).map((kind) => ({
  value: kind,
  label: kindLabel[kind],
}))

export function LocationsView() {
  const query = useLocations()
  const actions = usePantryActions()
  const toast = useToast()
  const [sheet, setSheet] = useState<Sheet>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<LocationKind>('custom')
  const [moveTo, setMoveTo] = useState('')
  const [error, setError] = useState('')
  const locations = query.data ?? []

  function open(next: Sheet) {
    setError('')
    setName(next?.kind === 'rename' ? next.loc.name : '')
    setKind('custom')
    if (next?.kind === 'remove') {
      setMoveTo(String(locations.find((loc) => loc.location_id !== next.loc.location_id)?.location_id ?? ''))
    }
    setSheet(next)
  }

  async function submit() {
    if (!sheet) return
    setError('')
    try {
      if (sheet.kind === 'add') {
        await actions.addLocation.mutateAsync({ name: name.trim(), kind })
        toast.show({ message: tr('محل تازه ساخته شد', 'Location created'), tone: 'good' })
      } else if (sheet.kind === 'rename') {
        await actions.renameLocation.mutateAsync({ id: sheet.loc.location_id, name: name.trim() })
        toast.show({ message: tr('نام عوض شد', 'Renamed'), tone: 'good' })
      } else {
        await actions.removeLocation.mutateAsync({
          id: sheet.loc.location_id,
          moveTo: sheet.loc.batch_count > 0 && moveTo ? Number(moveTo) : undefined,
        })
        toast.show({ message: tr('محل حذف شد', 'Location deleted'), tone: 'good' })
      }
      tap('success')
      setSheet(null)
    } catch (failure) {
      tap('warn')
      setError(failure instanceof Error ? failure.message : tr('ثبت انجام نشد', 'Could not save'))
    }
  }

  const titles = {
    add: tr('محل تازه', 'New location'),
    rename: tr('تغییر نام', 'Rename'),
    remove: tr('حذف محل', 'Delete location'),
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{tr('محل‌های نگهداری', 'Storage locations')}</h1>
          <p className="sub">
            {tr('یخچال، فریزر، کابینت و هر جای دیگری که داری', 'Fridge, freezer, cupboard and anywhere else you keep food')}
          </p>
        </div>
      </div>

      <QueryState queries={[query]} rows={3} errorBody={tr('محل‌ها را نتوانستیم بخوانیم.', "Couldn't load locations.")} />

      {query.data ? (
        <ul className="panel locations">
          {locations.map((loc) => (
            <li key={loc.location_id}>
              <span className="batch-main">
                <strong>
                  <IconPin size={14} /> {loc.name}
                </strong>
                <span className="sub">
                  {kindLabel[loc.kind as LocationKind] ?? loc.kind} · {toman(loc.batch_count)} {tr('بچ', 'batches')}
                </span>
              </span>
              <span className="batch-actions">
                <button type="button" className="icon-btn" aria-label={tr(`تغییر نام ${loc.name}`, `Rename ${loc.name}`)} onClick={() => open({ kind: 'rename', loc })}>
                  <IconEdit size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={tr(`حذف ${loc.name}`, `Delete ${loc.name}`)}
                  disabled={locations.length <= 1}
                  onClick={() => open({ kind: 'remove', loc })}
                >
                  <IconTrash size={16} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <Button tone="accent" block onClick={() => open({ kind: 'add' })}>
        <IconPlus size={16} />
        {tr('محل تازه', 'New location')}
      </Button>

      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)} title={sheet ? titles[sheet.kind] : ''}>
        <form
          className="sheet-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {sheet?.kind !== 'remove' ? (
            <FloatField label={tr('نام', 'Name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
          ) : null}
          {sheet?.kind === 'add' ? (
            <Select label={tr('نوع', 'Type')} value={kind} onChange={(e) => setKind(e.target.value as LocationKind)} options={kinds} />
          ) : null}
          {sheet?.kind === 'remove' ? (
            sheet.loc.batch_count > 0 ? (
              <Select
                label={tr(
                  `${toman(sheet.loc.batch_count)} بچ اینجاست؛ به کجا منتقل شود؟`,
                  `${toman(sheet.loc.batch_count)} batches are here; move them where?`,
                )}
                value={moveTo}
                onChange={(e) => setMoveTo(e.target.value)}
                options={locations
                  .filter((loc) => loc.location_id !== sheet.loc.location_id)
                  .map((loc) => ({ value: String(loc.location_id), label: loc.name }))}
              />
            ) : (
              <p className="sub">
                {tr(`«${sheet.loc.name}» خالی است و حذف می‌شود.`, `"${sheet.loc.name}" is empty and will be deleted.`)}
              </p>
            )
          ) : null}
          {error ? <Status>{error}</Status> : null}
          <Button type="submit" tone={sheet?.kind === 'remove' ? 'ink' : 'accent'} block>
            {sheet?.kind === 'remove' ? tr('حذف', 'Delete') : tr('ذخیره', 'Save')}
          </Button>
        </form>
      </BottomSheet>
    </>
  )
}
