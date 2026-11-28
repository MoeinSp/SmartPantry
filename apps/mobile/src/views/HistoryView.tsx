import { useState } from 'react'
import { reasonLabel, toman, unitLabel } from '../lib/format'
import { BlockHead, Segment } from '../components/ui'
import { EmptyState } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useHistory, useUsage, useWaste, type Reason, type UsagePoint } from '../lib/pantry'
import { locale, tr } from '../lib/i18n'

type ReasonFilter = 'all' | Reason

function reasonOptions(): { id: ReasonFilter; label: string }[] {
  return [
    { id: 'all', label: tr('همه', 'All') },
    { id: 'PHOTO_COOK', label: tr('پخت', 'Cooking') },
    { id: 'MANUAL', label: tr('دستی', 'Manual') },
    { id: 'WASTE', label: tr('دورریز', 'Waste') },
    { id: 'RECEIPT', label: tr('رسید', 'Receipt') },
  ]
}

function labels(): Record<string, string> {
  return { ...reasonLabel, WASTE: tr('دورریز', 'Waste') }
}

/** Bars for used, wasted and added per day; heights share one scale. */
function UsageChart({ points }: { points: UsagePoint[] }) {
  const peak = Math.max(1, ...points.flatMap((p) => [Number(p.used), Number(p.wasted), Number(p.added)]))
  const total = (key: 'used' | 'wasted' | 'added') => points.reduce((sum, p) => sum + Number(p[key]), 0)
  return (
    <figure className="usage-chart">
      <div
        className="usage-bars"
        role="img"
        aria-label={tr(
          `مصرف ${toman(total('used'))}، دورریز ${toman(total('wasted'))}، ورود ${toman(total('added'))} در ${toman(points.length)} روز`,
          `Used ${toman(total('used'))}, wasted ${toman(total('wasted'))}, added ${toman(total('added'))} over ${toman(points.length)} ${points.length === 1 ? 'day' : 'days'}`,
        )}
      >
        {points.map((point) => (
          <span key={point.day} className="usage-day" title={point.day}>
            <span className="bar added" style={{ height: `${(Number(point.added) / peak) * 100}%` }} />
            <span className="bar used" style={{ height: `${(Number(point.used) / peak) * 100}%` }} />
            <span className="bar wasted" style={{ height: `${(Number(point.wasted) / peak) * 100}%` }} />
          </span>
        ))}
      </div>
      <figcaption className="usage-legend">
        <span><i className="dot added" /> {tr('ورود', 'Added')} {toman(total('added'))}</span>
        <span><i className="dot used" /> {tr('مصرف', 'Used')} {toman(total('used'))}</span>
        <span><i className="dot wasted" /> {tr('دورریز', 'Wasted')} {toman(total('wasted'))}</span>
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
  const reasonNames = labels()

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>{tr('تاریخچه', 'History')}</h1>
          <p className="sub">{tr('همهٔ ورود و خروج‌های موجودی', 'Every stock movement in and out')}</p>
        </div>
      </div>

      <section className="block">
        <BlockHead title={tr('۱۴ روز اخیر', 'Last 14 days')} />
        <QueryState queries={[usageQuery]} rows={1} errorBody={tr('نمودار مصرف را نتوانستیم بخوانیم.', "We couldn't load the usage chart.")} />
        {usageQuery.data ? <UsageChart points={usageQuery.data} /> : null}
      </section>

      <section className="block">
        <BlockHead title={tr('دورریز ۳۰ روز اخیر', 'Waste, last 30 days')} />
        <QueryState queries={[wasteQuery]} rows={1} errorBody={tr('آمار دورریز را نتوانستیم بخوانیم.', "We couldn't load waste stats.")} />
        {wasteQuery.data ? (
          wasteQuery.data.events === 0 ? (
            <p className="sub">{tr('در این مدت چیزی دور ریخته نشده.', 'Nothing was thrown away in this period.')}</p>
          ) : (
            <ul className="panel">
              {wasteQuery.data.lines.map((line) => (
                <li key={line.ingredient_id}>
                  <strong>{line.name_fa}</strong>
                  <span>
                    {toman(line.quantity)} {unitLabel[line.unit] ?? line.unit} ·{' '}
                    {tr(`${toman(line.times)} بار`, `${toman(line.times)} ${line.times === 1 ? 'time' : 'times'}`)}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>

      <section className="block">
        <BlockHead title={tr('دفتر', 'Ledger')} />
        <Segment value={reason} options={reasonOptions()} onChange={setReason} label={tr('فیلتر دلیل', 'Filter by reason')} />
        <QueryState queries={[historyQuery]} rows={4} errorBody={tr('تاریخچه را نتوانستیم بخوانیم.', "We couldn't load history.")} />
        {historyQuery.data ? (
          rows.length === 0 ? (
            <EmptyState title={tr('چیزی ثبت نشده', 'Nothing recorded')} body={tr('با این فیلتر تراکنشی نیست.', 'No transactions with this filter.')} />
          ) : (
            <ul className="panel ledger">
              {rows.map((row) => {
                const positive = Number(row.delta_qty) >= 0
                return (
                  <li key={row.tx_id}>
                    <span>
                      <strong style={{ display: 'block', fontSize: 'calc(12.5px * var(--t))' }}>{row.name_fa}</strong>
                      <span className="sub">
                        {reasonNames[row.reason] ?? row.reason}
                        {row.note ? ` · ${row.note}` : ''}
                        {row.at ? ` · ${new Date(row.at).toLocaleDateString(locale())}` : ''}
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
