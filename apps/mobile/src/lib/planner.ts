/* Weekly meal plan and the chat assistant: query keys, reads and writes. */
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { readJson, writeJson } from './api'
import type { AssistantInfo, ChatReply, MealEntry, Proposal, ToShopping, Week } from './types'
import { localizedList, localizedRecord } from './format'

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export const slots: readonly Slot[] = ['breakfast', 'lunch', 'dinner', 'snack']

export const slotLabel: Record<Slot, string> = localizedRecord({
  breakfast: ['صبحانه', 'Breakfast'],
  lunch: ['ناهار', 'Lunch'],
  dinner: ['شام', 'Dinner'],
  snack: ['میان‌وعده', 'Snack'],
})

/** The API's weekday 0 is Saturday; the Iranian week runs Saturday to Friday. */
export const weekdayLabel: string[] = localizedList([
  ['شنبه', 'Saturday'],
  ['یکشنبه', 'Sunday'],
  ['دوشنبه', 'Monday'],
  ['سه‌شنبه', 'Tuesday'],
  ['چهارشنبه', 'Wednesday'],
  ['پنجشنبه', 'Thursday'],
  ['جمعه', 'Friday'],
])

export const plannerKeys = {
  week: (start: string) => ['planner', 'week', start] as const,
  proposals: ['assistant', 'proposals'] as const,
  info: ['assistant', 'info'] as const,
}

/** Local calendar date as YYYY-MM-DD (not UTC: near midnight in Tehran they differ). */
export function isoDay(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  return isoDay(new Date(year, month - 1, day + days))
}

/** Saturday on or before the given day, matching the API's week_start. */
export function saturdayOf(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const weekday = new Date(year, month - 1, day).getDay() // Sunday 0 … Saturday 6
  return addDays(iso, -((weekday + 1) % 7))
}

export function isSlot(value: string): value is Slot {
  return (slots as readonly string[]).includes(value)
}

/** Entries of one day in slot order, so breakfast always reads first. */
export function bySlot(entries: MealEntry[]): MealEntry[] {
  const rank = (slot: string) => (isSlot(slot) ? slots.indexOf(slot) : slots.length)
  return [...entries].sort((a, b) => rank(a.slot) - rank(b.slot) || a.entry_id - b.entry_id)
}

export const useWeek = (start: string) =>
  useQuery({ queryKey: plannerKeys.week(start), queryFn: () => readJson<Week>(`/api/planner/week?start=${start}`) })

export const useAssistantInfo = () =>
  useQuery({ queryKey: plannerKeys.info, queryFn: () => readJson<AssistantInfo>('/api/assistant/info'), staleTime: 300_000 })

export type EntryDraft = { day: string; slot: Slot; recipe_id: number; servings: number }

export const addEntry = (draft: EntryDraft) => writeJson<MealEntry>('/api/planner/entries', draft)
export const patchEntry = (id: number, patch: Partial<Omit<EntryDraft, 'recipe_id'>>) =>
  writeJson<MealEntry>(`/api/planner/entries/${id}`, patch, 'PATCH')
export const removeEntry = (id: number) => writeJson<MealEntry>(`/api/planner/entries/${id}`, {}, 'DELETE')
export const autofillWeek = (start: string, chosen: Slot[], servings: number) =>
  writeJson<Week>('/api/planner/week/autofill', { start, slots: chosen, servings })
export const weekToShopping = (start: string) => writeJson<ToShopping>('/api/planner/week/shopping', { start })
export const clearWeek = (start: string) => writeJson<Week>(`/api/planner/week?start=${start}`, {}, 'DELETE')

export type ChatLine = { role: 'user' | 'assistant'; content: string }

export const askAssistant = (messages: ChatLine[]) =>
  // The API keeps the last 30 turns; older ones add nothing the model needs.
  writeJson<ChatReply>('/api/assistant/chat', { messages: messages.slice(-30) })
export const confirmProposal = (id: string) => writeJson<Proposal>(`/api/assistant/proposals/${id}/confirm`, {})
export const rejectProposal = (id: string) => writeJson<Proposal>(`/api/assistant/proposals/${id}/reject`, {})

/** A plan or a shopping list changed: refresh both. */
export function invalidatePlan(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ['planner'] }),
    client.invalidateQueries({ queryKey: ['shopping'] }),
  ])
}
