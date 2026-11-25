import { useEffect, useMemo, useState } from 'react'
import { readJson } from '../lib/api'
import { categoryLabel, tintFor, toman, unitLabel } from '../lib/format'
import { IconSearch } from '../lib/icons'
import { LoadingStack } from '../components/ui'
import { EmptyState, ErrorState } from '../components/controls'
import type { Ingredient } from '../lib/types'

const categories = Object.keys(categoryLabel)

/** کاتالوگ مواد: صافی دسته، جستجو، و کارت هر ماده با رنگ دسته. */
export function IngredientsView() {
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [loaded, setLoaded] = useState<{ category: string; rows: Ingredient[] } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    const path = category ? `/api/catalog/ingredients?category=${category}` : '/api/catalog/ingredients'
    readJson<Ingredient[]>(path)
      .then((rows) => {
        if (active) setLoaded({ category, rows })
      })
      .catch(() => {
        if (active) setFailure(category)
      })
    return () => {
      active = false
    }
  }, [category, attempt])

  /** فقط وقتی دادهٔ همین دسته رسیده باشد نمایش داده می‌شود؛ وگرنه در حال بارگذاری. */
  const items = loaded && loaded.category === category ? loaded.rows : null
  const failed = failure === category

  const visible = useMemo(() => {
    const needle = query.trim()
    return (items ?? []).filter((item) => (needle ? item.name_fa.includes(needle) : true))
  }, [items, query])

  const groups = useMemo(() => {
    const map = new Map<string, Ingredient[]>()
    visible.forEach((item) => {
      const list = map.get(item.category) ?? []
      list.push(item)
      map.set(item.category, list)
    })
    return [...map.entries()]
  }, [visible])

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>کاتالوگ مواد</h1>
          <p className="sub">
            {items ? `${toman(String(items.length))} ماده آشپزخانه` : 'فهرست کامل مواد'}
          </p>
        </div>
      </div>

      {failed ? (
        <ErrorState
          body="مواد را نتوانستیم بخوانیم."
          onRetry={() => {
            setFailure(null)
            setAttempt((n) => n + 1)
          }}
        />
      ) : null}
      {items === null && !failed ? <LoadingStack rows={4} /> : null}

      {items ? (
        <>
          <label className="search">
            <span className="sr">جستجو</span>
            <input
              value={query}
              placeholder="جستجوی ماده…"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>

          <div className="catalog-filter" role="group" aria-label="دسته‌بندی">
            <button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>
              همه
            </button>
            {categories.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={category === id}
                onClick={() => setCategory(id)}
              >
                {categoryLabel[id]}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title="ماده‌ای پیدا نشد"
              body={query.trim() ? 'عبارت دیگری را امتحان کن.' : 'در این دسته هنوز ماده‌ای ثبت نشده.'}
            />
          ) : (
            <div className="catalog-groups">
              {groups.map(([cat, rows]) => (
                <section className="block" key={cat}>
                  <div className="block-head">
                    <h2>{categoryLabel[cat] ?? cat}</h2>
                    <span className="more">{toman(String(rows.length))}</span>
                  </div>
                  <ul className="panel">
                    {rows.map((item) => (
                      <li key={item.ingredient_id}>
                        <span className="cat-line">
                          <span
                            className="cat-dot"
                            aria-hidden="true"
                            style={{ ['--tint' as string]: tintFor(item.category) }}
                          />
                          <strong>{item.name_fa}</strong>
                        </span>
                        <span className="cat-unit">{unitLabel[item.unit] ?? item.unit}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          <p className="cook-note">
            <IconSearch size={13} /> برای افزودن یا کسر، از عکس محصول یا عکس پخت در یخچال استفاده کن.
          </p>
        </>
      ) : null}
    </>
  )
}