import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { categoryLabel, tintFor, toman, unitLabel } from '../lib/format'
import { IconSearch } from '../lib/icons'
import { Button } from '../components/ui'
import { EmptyState } from '../components/controls'
import { QueryState } from '../components/QueryState'
import { useCatalogPages } from '../lib/queries'
import type { Ingredient } from '../lib/types'
import { tr } from '../lib/i18n'

const categories = Object.keys(categoryLabel)

/** کاتالوگ مواد: صافی دسته، جستجو روی سرور، و بارگذاری صفحه‌به‌صفحه هنگام اسکرول. */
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
          <h1>{tr('کاتالوگ مواد', 'Ingredient catalog')}</h1>
          <p className="sub">{items
              ? tr(`${toman(String(total))} ماده آشپزخانه`, `${toman(String(total))} kitchen ingredients`)
              : tr('فهرست کامل مواد', 'Full ingredient list')}</p>
        </div>
      </div>

      <label className="search">
        <span className="sr">{tr('جستجو', 'Search')}</span>
        <input value={query} placeholder={tr('جستجوی ماده…', 'Search ingredients…')} onChange={(event) => setQuery(event.target.value)} />
      </label>

      <div className="catalog-filter" role="group" aria-label={tr('دسته‌بندی', 'Category')}>
        <button type="button" aria-pressed={category === ''} onClick={() => setCategory('')}>
          {tr('همه', 'All')}
        </button>
        {categories.map((id) => (
          <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
            {categoryLabel[id]}
          </button>
        ))}
      </div>

      <QueryState queries={[pages]} rows={4} errorBody={tr('مواد را نتوانستیم بخوانیم.', "Couldn't load ingredients.")} />

      {items ? (
        <>
          {items.length === 0 ? (
            <EmptyState
              title={tr('ماده‌ای پیدا نشد', 'No ingredients found')}
              body={
                needle
                  ? tr('عبارت دیگری را امتحان کن.', 'Try a different search.')
                  : tr('در این دسته هنوز ماده‌ای ثبت نشده.', 'No ingredients in this category yet.')
              }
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
                {isFetchingNextPage ? tr('در حال بارگذاری…', 'Loading…') : tr('مواد بیشتر', 'More ingredients')}
              </Button>
            </div>
          ) : null}

          <p className="cook-note">
            <IconSearch size={13} />{' '}
            {tr(
              'برای افزودن یا کسر، از عکس محصول یا عکس پخت در یخچال استفاده کن.',
              'To add or remove stock, use a product photo or a cooking photo in the fridge.',
            )}
          </p>
        </>
      ) : null}
    </>
  )
}
