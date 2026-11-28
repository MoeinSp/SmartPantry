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
import { tr } from '../lib/i18n'
import { Button, Choice, FloatField, LoadingStack, Status } from '../components/ui'
import { Avatar } from '../components/controls'

/** Household: create or join one, then members, invites, roles and the activity feed. */
export function HouseholdView({ initialCode = '' }: { initialCode?: string }) {
  const household = useHousehold()
  if (household.isPending) return <LoadingStack rows={3} />
  if (household.isError && household.data === undefined) return <Status>{tr('خانوار خوانده نشد.', "Couldn't load the household.")}</Status>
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
      setError(caught instanceof Error ? caught.message : tr('انجام نشد.', "Couldn't do that."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings">
      {error ? <Status>{error}</Status> : null}
      <section className="setting-group">
        <h2>{tr('پیوستن با کد دعوت', 'Join with an invite code')}</h2>
        <form
          className="card setting-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            void run(() => writeJson<Household>('/api/household/join', { code: code.trim() }))
          }}
        >
          <FloatField label={tr('کد دعوت', 'Invite code')} value={code} onChange={(event) => setCode(event.target.value)} dir="ltr" minLength={4} required />
          {preview.data ? (
            <p className="quiet">
              {tr(
                `«${preview.data.household_name}» — ${preview.data.member_count} نفر، به عنوان ${roleLabel[preview.data.role]}`,
                `“${preview.data.household_name}” — ${preview.data.member_count} ${preview.data.member_count === 1 ? 'member' : 'members'}, joining as ${roleLabel[preview.data.role]}`,
              )}
            </p>
          ) : null}
          {preview.isError ? <p className="quiet">{tr('این کد معتبر نیست یا منقضی شده.', 'This code is invalid or has expired.')}</p> : null}
          <Button block type="submit" disabled={busy}>
            {tr('پیوستن', 'Join')}
          </Button>
        </form>
      </section>
      <section className="setting-group">
        <h2>{tr('ساختن خانوار تازه', 'Create a new household')}</h2>
        <form
          className="card setting-form"
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            void run(() => writeJson<Household>('/api/household', { name: name.trim() }))
          }}
        >
          <FloatField label={tr('نام خانوار', 'Household name')} value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} />
          <Button tone="ghost" block type="submit" disabled={busy}>
            {tr('ساختن', 'Create')}
          </Button>
        </form>
        <p className="quiet">
          {tr(
            'موجودی، لیست خرید، دستورها و برنامهٔ هفته بین اعضای خانوار مشترک می‌شود.',
            'The pantry, shopping list, recipes and weekly plan are shared by everyone in the household.',
          )}
        </p>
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
      setError(caught instanceof Error ? caught.message : tr('انجام نشد.', "Couldn't do that."))
    } finally {
      setBusy(false)
    }
  }

  async function share(invite: Invite) {
    const link = inviteLink(invite)
    const text = tr(
      `به خانوار «${household.name}» در اسمارت‌پنتری بپیوند: ${link}\nکد: ${invite.code}`,
      `Join the “${household.name}” household on SmartPantry: ${link}\nCode: ${invite.code}`,
    )
    try {
      if (navigator.share) await navigator.share({ title: household.name, text })
      else {
        await navigator.clipboard.writeText(text)
        setNote(tr('لینک دعوت کپی شد.', 'Invite link copied.'))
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
          <span>
            {tr('خانوار', 'Household')} · {roleLabel[household.my_role]}
          </span>
          <strong>{household.name}</strong>
        </span>
      </div>
      {error ? <Status>{error}</Status> : null}
      {note ? <p className="ok-note">{note}</p> : null}

      <section className="setting-group">
        <h2>{tr(`اعضا (${household.members.length})`, `Members (${household.members.length})`)}</h2>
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
                act(() => writeJson<Household>(`/api/household/members/${member.user_id}`, {}, 'DELETE'), tr('عضو برداشته شد.', 'Member removed.'))
              }
            />
          ))}
        </div>
      </section>

      {owner ? (
        <section className="setting-group">
          <h2>{tr('دعوت', 'Invite')}</h2>
          <div className="card setting-form">
            <Choice<Exclude<Role, 'owner'>>
              value={inviteRole}
              label={tr('نقش عضو تازه', 'Role for the new member')}
              onChange={setInviteRole}
              options={[
                { id: 'member', label: tr('عضو', 'Member') },
                { id: 'guest', label: tr('مهمان (فقط دیدن)', 'Guest (view only)') },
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
              {tr('ساختن دعوت', 'Create invite')}
            </Button>
            {household.invites.map((invite) => (
              <div className="version-row" key={invite.invite_id}>
                <span dir="ltr">{invite.code}</span>
                <span className="quiet">
                  {roleLabel[invite.role]} · {tr('تا', 'until')} {shamsi(invite.expires_at)}
                </span>
                <Button tone="plain" onClick={() => void share(invite)}>
                  {tr('فرستادن', 'Send')}
                </Button>
                <Button
                  tone="plain"
                  disabled={busy}
                  onClick={() => void act(() => writeJson(`/api/household/invites/${invite.invite_id}`, {}, 'DELETE'))}
                >
                  {tr('باطل', 'Revoke')}
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="setting-group">
        <h2>{tr('فعالیت', 'Activity')}</h2>
        <div className="card setting-form">
          {activity.isPending ? <LoadingStack rows={2} /> : null}
          {activity.data?.length === 0 ? <p className="quiet">{tr('هنوز تغییری ثبت نشده.', 'No changes yet.')}</p> : null}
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
          if (
            window.confirm(
              owner
                ? tr('ترک خانوار؟ اگر تنها عضو باشی خانوار بسته می‌شود.', "Leave the household? If you're the only member, it will be closed.")
                : tr('ترک خانوار؟', 'Leave the household?'),
            )
          )
            void act(async () => (await writeJson<{ household: Household | null }>('/api/household/leave', {})).household)
        }}
      >
        {tr('ترک خانوار', 'Leave household')}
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
        {member.is_me ? tr(' (من)', ' (me)') : ''}
      </span>
      {canManage ? (
        <>
          <select
            aria-label={tr(`نقش ${member.display_name}`, `Role of ${member.display_name}`)}
            value={member.role}
            disabled={busy}
            onChange={(event) => {
              const role = event.target.value as Role
              if (role !== 'owner' || window.confirm(tr(`مالکیت به ${member.display_name} منتقل شود؟`, `Transfer ownership to ${member.display_name}?`))) onRole(role)
            }}
          >
            <option value="member">{tr('عضو', 'Member')}</option>
            <option value="guest">{tr('مهمان', 'Guest')}</option>
            <option value="owner">{tr('مالک', 'Owner')}</option>
          </select>
          <Button tone="plain" disabled={busy} onClick={onRemove}>
            {tr('برداشتن', 'Remove')}
          </Button>
        </>
      ) : (
        <span className="quiet">{roleLabel[member.role]}</span>
      )}
    </div>
  )
}
