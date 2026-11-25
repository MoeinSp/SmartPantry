import { relativeFreshness, reasonLabel, tintForName, toman, unitLabel } from '../lib/format'
import { IconChevronLeft, IconMinus, IconPlus } from '../lib/icons'
import { BlockHead, Meter } from '../components/ui'
import { EmptyState } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useLedger, useStocks } from '../lib/queries'
import { CaptureButton } from '../components/CaptureButton'
import { usePrefs } from '../prefs'
import type { Stock, View } from '../lib/types'

/** سه طبقه؛ هر قلم یک‌بار روی طبقه‌اش می‌نشیند. */
function shelfRows(stocks: Stock[]): Stock[][] {
  const rows: Stock[][] = [[], [], []]
  stocks.forEach((stock, index) => {
    rows[index % 3].push(stock)
  })
  return rows
}

export function PantryView({ onOpen }: { onOpen: (view: View) => void }) {
  const prefs = usePrefs()
  const stocksQuery = useStocks()
  const ledgerQuery = useLedger()
  const data =
    stocksQuery.data !== undefined && ledgerQuery.data !== undefined
      ? { stocks: stocksQuery.data, ledger: ledgerQuery.data }
      : null

  const low = data?.stocks.filter((stock) => Number(stock.quantity) <= Number(stock.min_threshold)) ?? []
  const rows = shelfRows(data?.stocks ?? [])
  const ledger = data?.ledger.slice(0, 8) ?? []

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>یخچال</h1>
          <p className="sub">
            {data ? `${toman(String(data.stocks.length))} قلم` : 'فهرست موجودی'}
            {data && low.length > 0 ? ` · ${toman(String(low.length))} زیر آستانه` : ''}
          </p>
        </div>
        <button type="button" className="pill-count" onClick={() => onOpen({ name: 'ingredients' })}>
          کاتالوگ
          <IconChevronLeft size={13} />
        </button>
      </div>

      <div className="captures">
        <CaptureButton purpose="product" className="capture" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconPlus size={17} />
          </span>
          <span>
            <strong>عکس محصول</strong>
            <small>بعد از تأیید به یخچال اضافه می‌شود</small>
          </span>
        </CaptureButton>
        <CaptureButton purpose="cook" className="capture out" onOpen={onOpen}>
          <span className="mark" aria-hidden="true">
            <IconMinus size={17} />
          </span>
          <span>
            <strong>عکس پخت</strong>
            <small>مواد مصرف‌شده از موجودی کم می‌شود</small>
          </span>
        </CaptureButton>
      </div>

      <QueryState queries={[stocksQuery, ledgerQuery]} rows={4} errorBody="یخچال را نتوانستیم بخوانیم." />

      {data ? (
        <>
          {data.stocks.length === 0 ? (
            <EmptyState title="یخچال خالی است" body="با عکس محصول اولین قلم‌ها را اضافه کن." />
          ) : (
            <div className="shelves">
              {rows.map((row, index) => (
                <div className="shelf" key={index}>
                  {row.length === 0 ? (
                    <p className="shelf-empty">طبقهٔ خالی</p>
                  ) : (
                    <div className="shelf-items">
                      {row.map((stock) => {
                        const fill = relativeFreshness(stock.quantity, stock.min_threshold)
                        const isLow = Number(stock.quantity) <= Number(stock.min_threshold)
                        return (
                          <button
                            key={stock.ingredient_id}
                            type="button"
                            className={`jar${isLow ? ' low' : ''}`}
                            title={`${stock.name_fa} — ${toman(stock.quantity)} ${unitLabel[stock.unit]}`}
                            onClick={() => onOpen({ name: 'ingredients' })}
                          >
                            <span
                              className="jar-body"
                              style={{
                                ['--tint' as string]: tintForName(stock.name_fa, stock.unit),
                                ['--fill' as string]: fill,
                              }}
                            />
                            <span className="jar-name">{stock.name_fa}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {prefs.showLowStock && low.length > 0 ? (
            <section className="block">
              <BlockHead title="زیر آستانه" />
              <ul className="panel">
                {low.map((stock) => (
                  <li key={stock.ingredient_id}>
                    <span>
                      <strong style={{ display: 'block', fontSize: 'calc(13px * var(--t))' }}>{stock.name_fa}</strong>
                      <span style={{ display: 'block', width: 90, marginTop: 5 }}>
                        <Meter value={relativeFreshness(stock.quantity, stock.min_threshold) * 100} tone="warn" />
                      </span>
                    </span>
                    <span>
                      {toman(stock.quantity)} {unitLabel[stock.unit]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {ledger.length > 0 ? (
            <section className="block">
              <BlockHead title="دفتر" />
              <ul className="panel ledger">
                {ledger.map((row) => {
                  const positive = Number(row.delta_qty) >= 0
                  return (
                    <li key={row.tx_id}>
                      <span>
                        <strong style={{ display: 'block', fontSize: 'calc(12.5px * var(--t))' }}>{row.name_fa}</strong>
                        <span className="sub">{reasonLabel[row.reason] ?? row.reason}</span>
                      </span>
                      <span className={`delta ${positive ? 'plus' : 'minus'}`}>
                        {positive ? '+' : '−'}
                        {toman(Math.abs(Number(row.delta_qty)))} {unitLabel[row.unit]}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </>
  )
}