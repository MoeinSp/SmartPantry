import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { writeJson } from '../lib/api'
import { invalidateKitchen } from '../lib/queries'
import {
  householdKeys,
  inviteLink,
  roleLabel,
  useActivity,
  useHousehold,
  useInvitePreview,
  type Household,
  type Invite,
  type Member,
  type Role,
} from '../lib/household'
import { shamsi } from '../lib/dates'
import { Button, Choice, FloatField, LoadingStack, Status } from '../components/ui'
import { Avatar } from '../components/controls'

/** Household: create or join one, then members, invites, roles and the activity feed. */
export function HouseholdView({ initialCode = '' }: { initialCode?: string }) {
  const household = useHousehold()
  if (household.isPending) return <LoadingStack rows={3} />
  if (household.isError && household.data === undefined) return <Status>خانوار خوانده نشد.</Status>
  return household.data ? <Members household={household.data} /> : <NoHousehold initialCode={initialCode} />
}

function useRefresh() {
  const client = useQueryClient()
  return async (next?: Household | null) => {
    if (next !== undefined) client.setQueryData(householdKeys.mine, next)
    // Joining or leaving changes whose pantry, lists and recipes this account sees.
    await Promise.all([client.invalidateQueries({ queryKey: ['household'] }), invalidateKitchen(client)])
  }
}

function NoHousehold({ initialCode }: { initialCode: string }) {
  const refresh = useRefresh()
  const [name, setName] = useState('')
  const [code, setCode] = useState(initialCode)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const preview = useInvitePreview(code.trim())

  async function run(work: () => Promise<Household>) {
    setBusy(true)
    setError('')
    try {
      await refresh(await work())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'انجام نشد.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings">
      {error ? <Status>{error}</Status> : null}
      <section className="setting-group">
        <h2>پیوستن با کد دعوت</h2>
        <form
          className="card setting-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            void run(() => writeJson<Household>('/api/household/join', { code: code.trim() }))
          }}
        >
          <FloatField label="کد دعوت" value={code} onChange={(event) => setCode(event.target.value)} dir="ltr" minLength={4} required />
          {preview.data ? (
            <p className="quiet">
              «{preview.data.household_name}» — {preview.data.member_count} نفر، به عنوان {roleLabel[preview.data.role]}
            </p>
          ) : null}
          {preview.isError ? <p className="quiet">این کد معتبر نیست یا منقضی شده.</p> : null}
          <Button block type="submit" disabled={busy}>
            پیوستن
          </Button>
        </form>
      </section>
      <section className="setting-group">
        <h2>ساختن خانوار تازه</h2>
        <form
          className="card setting-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            void run(() => writeJson<Household>('/api/household', { name: name.trim() }))
          }}
        >
          <FloatField label="نام خانوار" value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
          <Button tone="ghost" block type="submit" disabled={busy}>
            ساختن
          </Button>
        </form>
        <p className="quiet">موجودی، لیست خرید، دستورها و برنامهٔ هفته بین اعضای خانوار مشترک میشود.</p>
      </section>
    </div>
  )
}

function Members({ household }: { household: Household }) {
  const refresh = useRefresh()
  const owner = household.my_role === 'owner'
  const activity = useActivity(true)
  const [inviteRole, setInviteRole] = useState<Exclude<Role, 'owner'>>('member')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function act<T>(work: () => Promise<T>, done?: string) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const result = await work()
      await refresh(result && typeof result === 'object' && 'household_id' in result ? (result as unknown as Household) : undefined)
      if (done) setNote(done)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'انجام نشد.')
    } finally {
      setBusy(false)
    }
  }

  async function share(invite: Invite) {
    const link = inviteLink(invite)
    const text = `به خانوار «${household.name}» در اسمارت‌پنتری بپیوند: ${link}\nکد: ${invite.code}`
    try {
      if (navigator.share) await navigator.share({ title: household.name, text })
      else {
        await navigator.clipboard.writeText(text)
        setNote('لینک دعوت کپی شد.')
      }
    } catch {
      // The user closed the share sheet.
    }
  }

  return (
    <div className="settings">
      <div className="user-card">
        <Avatar name={household.name} size="lg" />
        <span className="hello">
          <span>خانوار · {roleLabel[household.my_role]}</span>
          <strong>{household.name}</strong>
        </span>
      </div>
      {error ? <Status>{error}</Status> : null}
      {note ? <p className="ok-note">{note}</p> : null}

      <section className="setting-group">
        <h2>اعضا ({household.members.length})</h2>
        <div className="card setting-form">
          {household.members.map((member) => (
            <MemberRow
              key={member.user_id}
              member={member}
              canManage={owner && !member.is_me}
              busy={busy}
              onRole={(role) =>
                act(() => writeJson<Household>(`/api/household/members/${member.user_id}`, { role }, 'PATCH'))
              }
              onRemove={() =>
                act(() => writeJson<Household>(`/api/household/members/${member.user_id}`, {}, 'DELETE'), 'عضو برداشته شد.')
              }
            />
          ))}
        </div>
      </section>

      {owner ? (
        <section className="setting-group">
          <h2>دعوت</h2>
          <div className="card setting-form">
            <Choice<Exclude<Role, 'owner'>>
              value={inviteRole}
              label="نقش عضو تازه"
              onChange={setInviteRole}
              options={[
                { id: 'member', label: 'عضو' },
                { id: 'guest', label: 'مهمان (فقط دیدن)' },
              ]}
            />
            <Button
              block
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const invite = await writeJson<Invite>('/api/household/invites', { role: inviteRole, max_uses: 1, days: 7 })
                  await share(invite)
                  return invite
                })
              }
            >
              ساختن دعوت
            </Button>
            {household.invites.map((invite) => (
              <div className="version-row" key={invite.invite_id}>
                <span dir="ltr">{invite.code}</span>
                <span className="quiet">
                  {roleLabel[invite.role]} · تا {shamsi(invite.expires_at)}
                </span>
                <Button tone="plain" onClick={() => void share(invite)}>
                  فرستادن
                </Button>
                <Button
                  tone="plain"
                  disabled={busy}
                  onClick={() => void act(() => writeJson(`/api/household/invites/${invite.invite_id}`, {}, 'DELETE'))}
                >
                  باطل
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="setting-group">
        <h2>فعالیت</h2>
        <div className="card setting-form">
          {activity.isPending ? <LoadingStack rows={2} /> : null}
          {activity.data?.length === 0 ? <p className="quiet">هنوز تغییری ثبت نشده.</p> : null}
          {activity.data?.map((row) => (
            <p key={row.seq} className="activity-row">
              <span>{row.text}</span>
              <span className="quiet">{shamsi(row.at)}</span>
            </p>
          ))}
        </div>
      </section>

      <button
        type="button"
        className="logout"
        disabled={busy}
        onClick={() => {
          if (window.confirm(owner ? 'ترک خانوار؟ اگر تنها عضو باشی خانوار بسته میشود.' : 'ترک خانوار؟'))
            void act(async () => (await writeJson<{ household: Household | null }>('/api/household/leave', {})).household)
        }}
      >
        ترک خانوار
      </button>
    </div>
  )
}

function MemberRow({
  member,
  canManage,
  busy,
  onRole,
  onRemove,
}: {
  member: Member
  canManage: boolean
  busy: boolean
  onRole: (role: Role) => void
  onRemove: () => void
}) {
  return (
    <div className="member-row">
      <Avatar name={member.display_name} size="sm" />
      <span className="member-name">
        {member.display_name}
        {member.is_me ? ' (من)' : ''}
      </span>
      {canManage ? (
        <>
          <select
            aria-label={`نقش ${member.display_name}`}
            value={member.role}
            disabled={busy}
            onChange={(event) => {
              const role = event.target.value as Role
              if (role !== 'owner' || window.confirm(`مالکیت به ${member.display_name} منتقل شود؟`)) onRole(role)
            }}
          >
            <option value="member">عضو</option>
            <option value="guest">مهمان</option>
            <option value="owner">مالک</option>
          </select>
          <Button tone="plain" disabled={busy} onClick={onRemove}>
            برداشتن
          </Button>
        </>
      ) : (
        <span className="quiet">{roleLabel[member.role]}</span>
      )}
    </div>
  )
}
