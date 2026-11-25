import { useState } from 'react'
import { reasonLabel, toman, unitLabel } from '../lib/format'
import { BlockHead, Segment } from '../components/ui'
import { EmptyState } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useHistory, useUsage, useWaste, type Reason, type UsagePoint } from '../lib/pantry'

type ReasonFilter = 'all' | Reason

const reasonOptions: { id: ReasonFilter; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'PHOTO_COOK', label: 'پخت' },
  { id: 'MANUAL', label: 'دستی' },
  { id: 'WASTE', label: 'دورریز' },
  { id: 'RECEIPT', label: 'رسید' },
]

const labels: Record<string, string> = { ...reasonLabel, WASTE: 'دورریز' }

/** Bars for used, wasted and added per day; heights share one scale. */
function UsageChart({ points }: { points: UsagePoint[] }) {
  const peak = Math.max(1, ...points.flatMap((p) => [Number(p.used), Number(p.wasted), Number(p.added)]))
  const total = (key: 'used' | 'wasted' | 'added') => points.reduce((sum, p) => sum + Number(p[key]), 0)
  return (
    <figure className="usage-chart">
      <div className="usage-bars" role="img" aria-label={`مصرف ${toman(total('used'))}، دورریز ${toman(total('wasted'))}، ورود ${toman(total('added'))} در ${toman(points.length)} روز`}>
        {points.map((point) => (
          <span key={point.day} className="usage-day" title={point.day}>
            <span className="bar added" style={{ height: `${(Number(point.added) / peak) * 100}%` }} />
            <span className="bar used" style={{ height: `${(Number(point.used) / peak) * 100}%` }} />
            <span className="bar wasted" style={{ height: `${(Number(point.wasted) / peak) * 100}%` }} />
          </span>
        ))}
      </div>
      <figcaption className="usage-legend">
        <span><i className="dot added" /> ورود {toman(total('added'))}</span>
        <span><i className="dot used" /> مصرف {toman(total('used'))}</span>
        <span><i className="dot wasted" /> دورریز {toman(total('wasted'))}</span>
      </figcaption>
    </figure>
  )
}

export function HistoryView() {
  const [reason, setReason] = useState<ReasonFilter>('all')
  const historyQuery = useHistory(reason === 'all' ? {} : { reason })
  const usageQuery = useUsage(14)
  const wasteQuery = useWaste(30)
  const rows = historyQuery.data ?? []

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>تاریخچه</h1>
          <p className="sub">همهٔ ورود و خروجهای موجودی</p>
        </div>
      </div>

      <section className="block">
        <BlockHead title="۱۴ روز اخیر" />
        <QueryState queries={[usageQuery]} rows={1} errorBody="نمودار مصرف را نتوانستیم بخوانیم." />
        {usageQuery.data ? <UsageChart points={usageQuery.data} /> : null}
      </section>

      <section className="block">
        <BlockHead title="دورریز ۳۰ روز اخیر" />
        <QueryState queries={[wasteQuery]} rows={1} errorBody="آمار دورریز را نتوانستیم بخوانیم." />
        {wasteQuery.data ? (
          wasteQuery.data.events === 0 ? (
            <p className="sub">در این مدت چیزی دور ریخته نشده.</p>
          ) : (
            <ul className="panel">
              {wasteQuery.data.lines.map((line) => (
                <li key={line.ingredient_id}>
                  <strong>{line.name_fa}</strong>
                  <span>
                    {toman(line.quantity)} {unitLabel[line.unit] ?? line.unit} · {toman(line.times)} بار
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>

      <section className="block">
        <BlockHead title="دفتر" />
        <Segment value={reason} options={reasonOptions} onChange={setReason} label="فیلتر دلیل" />
        <QueryState queries={[historyQuery]} rows={4} errorBody="تاریخچه را نتوانستیم بخوانیم." />
        {historyQuery.data ? (
          rows.length === 0 ? (
            <EmptyState title="چیزی ثبت نشده" body="با این فیلتر تراکنشی نیست." />
          ) : (
            <ul className="panel ledger">
              {rows.map((row) => {
                const positive = Number(row.delta_qty) >= 0
                return (
                  <li key={row.tx_id}>
                    <span>
                      <strong style={{ display: 'block', fontSize: 'calc(12.5px * var(--t))' }}>{row.name_fa}</strong>
                      <span className="sub">
                        {labels[row.reason] ?? row.reason}
                        {row.note ? ` · ${row.note}` : ''}
                        {row.at ? ` · ${new Date(row.at).toLocaleDateString('fa-IR')}` : ''}
                      </span>
                    </span>
                    <span className={`delta ${positive ? 'plus' : 'minus'}`}>
                      {positive ? '+' : '−'}
                      {toman(Math.abs(Number(row.delta_qty)))} {unitLabel[row.unit] ?? row.unit}
                    </span>
                  </li>
                )
              })}
            </ul>
          )
        ) : null}
      </section>
    </>
  )
}
