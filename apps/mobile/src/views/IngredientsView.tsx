import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { categoryLabel, tintFor, toman, unitLabel } from '../lib/format'
import { IconSearch } from '../lib/icons'
import { Button } from '../components/ui'
import { EmptyState } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useCatalogPages } from '../lib/queries'
import type { Ingredient } from '../lib/types'

const categories = Object.keys(categoryLabel)

/** کاتالوگ مواد: صافی دسته، جستجو روی سرور، و بارگذاری صفحهبهصفحه هنگام اسکرول. */
export function IngredientsView() {
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const needle = useDeferredValue(query.trim())
  const pages = useCatalogPages(category, needle)
  const sentinel = useRef<HTMLDivElement>(null)

  const items = pages.data ? pages.data.pages.flatMap((page) => page.rows) : null
  const total = pages.data?.pages.at(-1)?.total ?? 0
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages

  useEffect(() => {
    const node = sentinel.current
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const groups = useMemo(() => {
    const map = new Map<string, Ingredient[]>()
    ;(items ?? []).forEach((item) => {
      const list = map.get(item.category) ?? []
      list.push(item)
      map.set(item.category, list)
    })
    return [...map.entries()]
  }, [items])

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>کاتالوگ مواد</h1>
          <p className="sub">{items ? `${toman(String(total))} ماده آشپزخانه` : 'فهرست کامل مواد'}</p>
        </div>
      </div>

      <label className="search">
        <span className="sr">جستجو</span>
        <input value={query} placeholder="جستجوی ماده…" onChange={(event) => setQuery(event.target.value)} />
      </label>

      <div className="catalog-filter" role="group" aria-label="دستهبندی">
        <button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>
          همه
        </button>
        {categories.map((id) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
            {categoryLabel[id]}
          </button>
        ))}
      </div>

      <QueryState queries={[pages]} rows={4} errorBody="مواد را نتوانستیم بخوانیم." />

      {items ? (
        <>
          {items.length === 0 ? (
            <EmptyState
              title="مادهای پیدا نشد"
              body={needle ? 'عبارت دیگری را امتحان کن.' : 'در این دسته هنوز مادهای ثبت نشده.'}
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

          {hasNextPage ? (
            <div ref={sentinel} className="load-more">
              <Button tone="ghost" block disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                {isFetchingNextPage ? 'در حال بارگذاری…' : 'مواد بیشتر'}
              </Button>
            </div>
          ) : null}

          <p className="cook-note">
            <IconSearch size={13} /> برای افزودن یا کسر، از عکس محصول یا عکس پخت در یخچال استفاده کن.
          </p>
        </>
      ) : null}
    </>
  )
}
