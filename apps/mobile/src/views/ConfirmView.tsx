import { useEffect, useState } from 'react'
import { readJson, sendJson } from '../lib/api'
import { toman, unitLabel } from '../lib/format'
import { IconCheck, IconPlus, IconSparkle } from '../lib/icons'
import type { Draft, Ingredient, Purpose, View } from '../lib/types'

type Props = {
  purpose: Purpose
  photoId: number
  initialDrafts: Draft[]
  note: string
  onOpen: (view: View) => void
}

function complete(draft: Draft): boolean {
  return draft.ingredient_id !== null && Number(draft.qty) > 0
}

const copy: Record<Purpose, { title: string; action: string; done: View }> = {
  product: { title: 'عکس محصول', action: 'به یخچال اضافه کن', done: { name: 'pantry' } },
  receipt: { title: 'خریدهای رسید', action: 'به یخچال اضافه کن', done: { name: 'pantry' } },
  cook: { title: 'مواد پخت', action: 'از موجودی کم کن', done: { name: 'shopping' } },
}

export function ConfirmView({ purpose, photoId, initialDrafts, note, onOpen }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>(initialDrafts)
  const [catalog, setCatalog] = useState<Ingredient[]>([])
  const [picked, setPicked] = useState('')
  const [pickedQty, setPickedQty] = useState('')
  const [error, setError] = useState('')
  const [adderError, setAdderError] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let active = true
    readJson<Ingredient[]>('/api/catalog/ingredients')
      .then((rows) => {
        if (active) setCatalog(rows)
      })
      .catch(() => {
        if (active) setError('فهرست مواد خوانده نشد.')
      })
    return () => {
      active = false
    }
  }, [])

  const label = copy[purpose]
  const open = drafts.filter((draft) => !complete(draft)).length
  const ready = drafts.length > 0 && open === 0

  function patch(key: string, partial: Partial<Draft>) {
    setDrafts((rows) => rows.map((row) => (row.key === key ? { ...row, ...partial } : row)))
  }

  function assign(key: string, value: string) {
    if (!value) {
      patch(key, { ingredient_id: null, name_fa: 'انتخاب نشده', unit: 'pcs' })
      return
    }
    const pickedRow = catalog.find((item) => item.ingredient_id === Number(value))
    if (!pickedRow) return
    patch(key, { ingredient_id: pickedRow.ingredient_id, name_fa: pickedRow.name_fa, unit: pickedRow.unit })
  }

  function remove(key: string) {
    setDrafts((rows) => rows.filter((row) => row.key !== key))
  }

  function add() {
    const pickedRow = catalog.find((item) => item.ingredient_id === Number(picked))
    if (!pickedRow) {
      setAdderError('اول یک ماده انتخاب کن.')
      return
    }
    if (!(Number(pickedQty) > 0)) {
      setAdderError('مقدار باید بیشتر از صفر باشد.')
      return
    }
    if (drafts.some((row) => row.ingredient_id === pickedRow.ingredient_id)) {
      setAdderError('این ماده همین حالا در فهرست است.')
      return
    }
    setAdderError('')
    setDrafts((rows) => [
      ...rows,
      {
        key: `manual-${pickedRow.ingredient_id}`,
        ingredient_id: pickedRow.ingredient_id,
        name_fa: pickedRow.name_fa,
        unit: pickedRow.unit,
        qty: pickedQty,
        raw_label: '',
      },
    ])
    setPickedQty('')
  }

  async function submit() {
    if (!ready || pending) return
    setError('')
    setPending(true)
    const items = drafts.flatMap((draft) =>
      draft.ingredient_id === null ? [] : [{ ingredient_id: draft.ingredient_id, qty: draft.qty }],
    )
    try {
      if (purpose === 'cook') {
        await sendJson('/api/pantry/cooks', { photo_id: photoId, items })
      } else {
        await sendJson('/api/pantry/restocks', {
          photo_id: photoId,
          reason: purpose === 'receipt' ? 'RECEIPT' : 'RESTOCK_PHOTO',
          items,
        })
      }
      onOpen(label.done)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ثبت انجام نشد')
      setPending(false)
    }
  }

  return (
    <>
      <section className="confirm-hero">
        <h1>{label.title}</h1>
        <p>
          {drafts.length === 0
            ? 'هنوز سطری نیست'
            : `${toman(String(drafts.length))} سطر${open > 0 ? ` · ${toman(String(open))} ناقص` : ' · آمادهٔ ثبت'}`}
        </p>
      </section>

      {note ? <p className="cook-note">{note}</p> : null}
      {error ? <p className="status">{error}</p> : null}
      {adderError ? <p className="status">{adderError}</p> : null}

      <ul className="drafts">
        {drafts.map((draft) => (
          <li key={draft.key} className={`draft${complete(draft) ? '' : ' open'}`}>
            <div className="draft-top">
              <strong>{draft.name_fa}</strong>
              <small>{draft.raw_label || 'دستی'}</small>
            </div>
            <div className="draft-row">
              <select
                value={draft.ingredient_id === null ? '' : String(draft.ingredient_id)}
                onChange={(event) => assign(draft.key, event.target.value)}
                aria-label="ماده"
              >
                <option value="">انتخاب ماده</option>
                {catalog.map((item) => (
                  <option key={item.ingredient_id} value={item.ingredient_id}>
                    {item.name_fa}
                  </option>
                ))}
              </select>
              <input
                value={draft.qty}
                onChange={(event) => patch(draft.key, { qty: event.target.value })}
                inputMode="decimal"
                dir="ltr"
                aria-label="مقدار"
                placeholder="مقدار"
              />
              <button type="button" className="drop" aria-label="حذف سطر" onClick={() => remove(draft.key)}>
                ×
              </button>
            </div>
            {draft.ingredient_id !== null ? (
              <small className="sub">
                {unitLabel[draft.unit] ?? draft.unit}
              </small>
            ) : null}
          </li>
        ))}
      </ul>

      {drafts.length === 0 ? (
        <div className="empty-card">
          <strong>چیزی خوانده نشد</strong>
          <p>می‌توانی قلم‌ها را دستی اضافه کنی.</p>
        </div>
      ) : null}

      <div className="composer">
        <div className="composer-head">
          <IconPlus size={13} />
          افزودن دستی
        </div>
        <div className="composer-row">
          <select value={picked} onChange={(event) => setPicked(event.target.value)} aria-label="ماده">
            <option value="">انتخاب ماده</option>
            {catalog.map((item) => (
              <option key={item.ingredient_id} value={item.ingredient_id}>
                {item.name_fa}
              </option>
            ))}
          </select>
          <input
            value={pickedQty}
            onChange={(event) => setPickedQty(event.target.value)}
            inputMode="decimal"
            dir="ltr"
            placeholder="مقدار"
            aria-label="مقدار"
          />
        </div>
        <button type="button" className="btn btn-ghost btn-block" onClick={add}>
          <IconPlus size={15} />
          افزودن به فهرست
        </button>
      </div>

      <button
        type="button"
        className="btn btn-accent btn-block btn-lg"
        disabled={!ready || pending}
        onClick={() => void submit()}
      >
        {pending ? 'در حال ثبت' : ready ? label.action : 'سطرهای ناقص را کامل کن'}
        {ready && !pending ? <IconCheck size={17} /> : <IconSparkle size={17} />}
      </button>
    </>
  )
}