import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { IconCheck, IconClose, IconSparkle } from '../lib/icons'
import { Button, Status } from '../components/ui'
import { Chip } from '../components/controls'
import { useToast } from '../components/toast'
import { askAssistant, confirmProposal, invalidatePlan, rejectProposal, useAssistantInfo, type ChatLine } from '../lib/planner'
import type { Proposal, View } from '../lib/types'

type Turn = ChatLine & { key: number; proposals?: Proposal[] }

const starters = ['با این موجودی چی بپزم؟', 'برای هفته برنامهٔ غذایی بچین', 'لیست خرید مهمانی ۸ نفره']

const statusLabel: Record<string, string> = {
  pending: 'منتظر تأیید',
  running: 'در حال اجرا',
  done: 'انجام شد',
  rejected: 'رد شد',
  failed: 'انجام نشد',
}

/** Where a finished proposal's result can be seen. */
function resultView(proposal: Proposal): View | null {
  if (proposal.status !== 'done') return null
  return proposal.tool === 'plan_week' ? { name: 'planner' } : { name: 'shopping' }
}

export function AssistantView({ onOpen }: { onOpen: (view: View) => void }) {
  const client = useQueryClient()
  const toast = useToast()
  const info = useAssistantInfo().data
  const [turns, setTurns] = useState<Turn[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [deciding, setDeciding] = useState<string | null>(null)
  const nextKey = useRef(1)
  const end = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end', behavior: 'smooth' })
  }, [turns.length])

  async function send(message: string) {
    const content = message.trim()
    if (!content || busy) return
    const mine: Turn = { key: nextKey.current++, role: 'user', content }
    const history = [...turns, mine]
    setTurns(history)
    setText('')
    setBusy(true)
    setError('')
    try {
      const reply = await askAssistant(history.map(({ role, content: body }) => ({ role, content: body })))
      setTurns((current) => [...current, { key: nextKey.current++, role: 'assistant', content: reply.reply, proposals: reply.proposals }])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'دستیار جواب نداد')
    } finally {
      setBusy(false)
    }
  }

  function replace(updated: Proposal) {
    setTurns((current) =>
      current.map((turn) =>
        turn.proposals
          ? { ...turn, proposals: turn.proposals.map((item) => (item.proposal_id === updated.proposal_id ? updated : item)) }
          : turn,
      ),
    )
  }

  async function decide(proposal: Proposal, accept: boolean) {
    setDeciding(proposal.proposal_id)
    setError('')
    try {
      const updated = accept ? await confirmProposal(proposal.proposal_id) : await rejectProposal(proposal.proposal_id)
      replace(updated)
      if (accept) {
        await invalidatePlan(client)
        toast.show(
          updated.status === 'done'
            ? { message: 'انجام شد', tone: 'good' }
            : { message: String(updated.result?.error ?? 'انجام نشد'), tone: 'warn' },
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'انجام نشد')
    } finally {
      setDeciding(null)
    }
  }

  return (
    <>
      <div className="pantry-bar">
        <div>
          <h1>دستیار آشپزخانه</h1>
          <p className="sub">
            {info?.model === 'llm' ? 'با هوش مصنوعی' : 'حالت آفلاین'} · هر تغییری اول از تو تأیید میگیرد
          </p>
        </div>
      </div>

      <div className="as-thread" aria-live="polite">
        {turns.length === 0 ? (
          <div className="as-starters">
            <p className="sub">میتوانی بپرسی:</p>
            {starters.map((starter) => (
              <button key={starter} type="button" className="as-starter" onClick={() => void send(starter)}>
                <IconSparkle size={14} />
                {starter}
              </button>
            ))}
          </div>
        ) : null}

        {turns.map((turn) => (
          <div key={turn.key} className={`as-turn ${turn.role}`}>
            <p className="as-bubble">{turn.content}</p>
            {turn.proposals?.map((proposal) => {
              const pending = proposal.status === 'pending'
              const open = resultView(proposal)
              return (
                <div key={proposal.proposal_id} className="as-proposal" data-status={proposal.status}>
                  <Chip tone={proposal.status === 'done' ? 'good' : proposal.status === 'failed' ? 'warn' : undefined}>
                    {statusLabel[proposal.status] ?? proposal.status}
                  </Chip>
                  <p>{proposal.summary}</p>
                  {pending ? (
                    <span className="as-actions">
                      <Button tone="plain" disabled={deciding !== null} onClick={() => void decide(proposal, false)}>
                        <IconClose size={15} />
                        نه
                      </Button>
                      <Button tone="accent" disabled={deciding !== null} onClick={() => void decide(proposal, true)}>
                        <IconCheck size={15} />
                        {deciding === proposal.proposal_id ? 'در حال انجام' : 'تأیید'}
                      </Button>
                    </span>
                  ) : null}
                  {open ? (
                    <button type="button" className="text-action" onClick={() => onOpen(open)}>
                      {open.name === 'planner' ? 'دیدن برنامه' : 'دیدن لیست خرید'}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        ))}
        {busy ? <p className="as-turn assistant as-typing">در حال فکر کردن…</p> : null}
        <div ref={end} />
      </div>

      {error ? <Status>{error}</Status> : null}

      <form
        className="as-compose"
        onSubmit={(event) => {
          event.preventDefault()
          void send(text)
        }}
      >
        <input
          aria-label="پیام به دستیار"
          placeholder="مثلاً: شام امشب چی درست کنم؟"
          value={text}
          maxLength={2000}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" tone="accent" disabled={busy || !text.trim()}>
          بفرست
        </Button>
      </form>
    </>
  )
}
