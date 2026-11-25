import { useEffect, useState } from 'react'
import { readJson, sendJson } from '../lib/api'
import { toman, unitLabel } from '../lib/format'
import { IconCheck, IconReceipt, IconStore } from '../lib/icons'
import { CaptureButton } from '../components/CaptureButton'
import { BlockHead, LoadingStack, Status } from '../components/ui'
import { EmptyState, ErrorState } from '../components/controls'
import { usePrefs } from '../prefs'
import type { Basket, ShoppingLine, View } from '../lib/types'

type Data = {
  lines: ShoppingLine[]
  baskets: Basket[]
}

export function ShoppingView({ onOpen }: { onOpen: (view: View) => void }) {
  const prefs = usePrefs()
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [actionError, setActionError] = useState('')

  function load() {
    return Promise.all([
      readJson<ShoppingLine[]>('/api/shopping/lines'),
      readJson<Basket[]>('/api/shopping/baskets'),
    ])
      .then(([lines, baskets]) => {
        setData({ lines, baskets })
        setFailed(false)
      })
      .catch(() => setFailed(true))
  }

  useEffect(() => {
    void load()
  }, [])

  const lines = data?.lines ?? []
  const baskets = data?.baskets ?? []
  const best = baskets[0]
  const rest = baskets.slice(1)

  function markBought(ingredientId: number) {
    setActionError('')
    setBusyId(ingredientId)
    void sendJson(`/api/shopping/lines/${ingredientId}/bought`, {})
      .then(() => load())
      .catch(() => setActionError('این قلم از لیست برداشته نشد.'))
      .finally(() => setBusyId(null))
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>خرید</h1>
          <p className="sub">
            {data
              ? lines.length === 0
                ? 'چیزی برای خرید نیست'
                : `${toman(String(lines.length))} قلم در سبد`
              : 'فهرست خرید'}
          </p>
        </div>
      </div>

      {failed ? (
        <ErrorState
          body="لیست خرید را نتوانستیم بخوانیم."
          onRetry={() => {
            setFailed(false)
            void load()
          }}
        />
      ) : null}
      {data === null && !failed ? <LoadingStack rows={4} /> : null}

      {data ? (
        <>
          <div className="receipt-banner">
            <CaptureButton purpose="receipt" className="capture out" onOpen={onOpen}>
              <span className="mark" aria-hidden="true">
                <IconReceipt size={16} />
              </span>
              <span>
                <strong>عکس رسید</strong>
                <small>خریدهای رسید را یک‌جا به یخچال اضافه می‌کند</small>
              </span>
            </CaptureButton>
          </div>

          {actionError ? <Status>{actionError}</Status> : null}

          {lines.length === 0 ? (
            <EmptyState
              title="سبد خالی است"
              body="وقتی موجودی به آستانه برسد یا چیزی بپزی، قلم‌ها اینجا می‌آیند."
            />
          ) : (
            <ul className="receipt">
              {lines.map((line) => (
                <li className="receipt-line" key={line.ingredient_id}>
                  <strong>{line.name_fa}</strong>
                  <span className="rq">
                    {toman(line.qty_needed)} {unitLabel[line.unit]}
                  </span>
                  <span className="rsub">
                    <small>{line.is_auto_generated ? 'خودکار · زیر آستانه' : 'دستی'}</small>
                    <button
                      type="button"
                      className="buy"
                      disabled={busyId === line.ingredient_id}
                      onClick={() => markBought(line.ingredient_id)}
                    >
                      {busyId === line.ingredient_id ? 'در حال ثبت' : 'خریدم'}
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {baskets.length > 0 && prefs.showPrices ? (
            <section className="block">
              <BlockHead title="ارزان‌ترین سبد" />
              {best ? (
                <div className="basket-hero">
                  <em>
                    <IconStore size={11} /> {best.chain_brand ?? 'فروشگاه'}
                  </em>
                  <strong>{best.store_name}</strong>
                  <p className="bh-price">
                    {toman(best.total_basket_cost)} <small>تومان</small>
                  </p>
                  <p className="sub" style={{ color: 'inherit', opacity: 0.7 }}>
                    {toman(String(best.available_items_count))} از {toman(String(lines.length))} قلم موجود
                  </p>
                </div>
              ) : null}
              {rest.length > 0 ? (
                <ul className="basket-list">
                  {rest.map((basket, index) => (
                    <li key={basket.store_id}>
                      <span className="rank">{toman(String(index + 2))}</span>
                      <span>
                        <span className="b-name">{basket.store_name}</span>
                        <small>
                          {toman(String(basket.available_items_count))} از {toman(String(lines.length))} قلم
                        </small>
                      </span>
                      <span className="price-lg">{toman(basket.total_basket_cost)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <p className="shop-note">
            <IconCheck size={12} /> قیمت‌ها تقریبی است و از آخرین قیمت ثبت‌شدهٔ فروشگاه‌ها می‌آید.
          </p>
        </>
      ) : null}
    </>
  )
}