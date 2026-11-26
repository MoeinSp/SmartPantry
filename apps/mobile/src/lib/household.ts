/* Household reads and writes. Shapes mirror the FastAPI models in modules/household/schemas.py. */
import { useQuery } from '@tanstack/react-query'
import { readJson } from './api'
import type { ActivityEvent } from './liveSync'
import { localizedRecord } from './format'

export type Role = 'owner' | 'member' | 'guest'

export type Member = { user_id: number; display_name: string; role: Role; joined_at: string; is_me: boolean }

export type Invite = {
  invite_id: number
  code: string
  role: Role
  expires_at: string
  max_uses: number
  uses: number
  join_path: string
}

export type Household = { household_id: number; name: string; my_role: Role; members: Member[]; invites: Invite[] }

export type InvitePreview = { household_name: string; role: Role; member_count: number; expires_at: string }

export const roleLabel: Record<Role, string> = localizedRecord({
  owner: ['مالک', 'Owner'],
  member: ['عضو', 'Member'],
  guest: ['مهمان', 'Guest'],
})

export const householdKeys = {
  mine: ['household', 'mine'] as const,
  activity: ['household', 'activity'] as const,
  invite: (code: string) => ['household', 'invite', code] as const,
}

/** The link another phone opens to join; the app also accepts the bare code. */
export function inviteLink(invite: Pick<Invite, 'code'>): string {
  return `smartpantry://join/${invite.code}`
}

export const useHousehold = () =>
  useQuery({
    queryKey: householdKeys.mine,
    queryFn: async () => (await readJson<{ household: Household | null }>('/api/household')).household,
  })

export const useActivity = (enabled: boolean) =>
  useQuery({
    queryKey: householdKeys.activity,
    queryFn: () => readJson<ActivityEvent[]>('/api/household/activity?limit=30'),
    enabled,
  })

export const useInvitePreview = (code: string) =>
  useQuery({
    queryKey: householdKeys.invite(code),
    queryFn: () => readJson<InvitePreview>(`/api/household/invites/${encodeURIComponent(code)}`),
    enabled: code.trim().length >= 4,
    retry: false,
  })
