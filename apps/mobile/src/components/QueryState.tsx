/*
 * The non-success states of a screen's queries: loading (skeleton), error
 * (with retry) and "offline with nothing saved yet". Renders nothing once
 * every query has data — cached data counts, so offline screens still show.
 */
import { LoadingStack } from './ui'
import { EmptyState, ErrorState } from './controls'

type QueryLike = {
  data: unknown
  isError: boolean
  fetchStatus: 'fetching' | 'paused' | 'idle'
  refetch: () => unknown
}

export function QueryState({
  queries,
  rows = 3,
  errorBody,
}: {
  queries: QueryLike[]
  rows?: number
  errorBody: string
}) {
  if (queries.every((query) => query.data !== undefined)) return null
  if (queries.some((query) => query.isError && query.data === undefined)) {
    return (
      <ErrorState
        body={errorBody}
        onRetry={() => {
          queries.forEach((query) => void query.refetch())
        }}
      />
    )
  }
  if (queries.some((query) => query.fetchStatus === 'paused' && query.data === undefined)) {
    return (
      <EmptyState
        title="آفلاین هستی"
        body="این بخش هنوز ذخیره نشده. با وصل شدن اینترنت خودش بارگذاری میشود."
      />
    )
  }
  return <LoadingStack rows={rows} />
}
