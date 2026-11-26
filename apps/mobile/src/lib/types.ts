import type { components } from './api-schema'

export type Purpose = 'product' | 'receipt' | 'cook'

export type Draft = {
  key: string
  ingredient_id: number | null
  name_fa: string
  unit: string
  qty: string
  raw_label: string
  /** 0..1 from OCR matching; undefined for a line the user added. */
  confidence?: number
  /** Line price read from a receipt, as printed. */
  price?: string | null
}

export type View =
  | { name: 'home' }
  | { name: 'recipes' }
  | { name: 'recipe'; id: number }
  | { name: 'recipe-edit'; id?: number }
  | { name: 'cook'; id: number; servings?: number }
  | { name: 'ingredients' }
  | { name: 'pantry' }
  | { name: 'stock'; id: number }
  | { name: 'history' }
  | { name: 'locations' }
  | { name: 'shopping' }
  | { name: 'settings' }
  | { name: 'gallery' }
  | { name: 'household'; code?: string }
  | { name: 'planner' }
  | { name: 'assistant' }
  | { name: 'confirm'; purpose: Purpose; photoId: number; drafts: Draft[]; note: string }

export type Tab = 'home' | 'pantry' | 'recipes' | 'shopping'

// API shapes come from the backend's OpenAPI document (npm run gen:api).
// Do not hand-write response types here: change the FastAPI model instead.
type Schemas = components['schemas']

export type RecipeSummary = Schemas['RecipeSummaryOut']
export type RecipeItem = Schemas['RecipeItemOut']
export type RecipeDetail = Schemas['RecipeOut']
export type Ingredient = Schemas['IngredientOut']
export type Stock = Schemas['StockOut']
export type Movement = Schemas['MovementOut']
export type ShoppingLine = Schemas['LineOut']
export type Basket = Schemas['BasketOut']
export type Store = Schemas['StoreOut']
export type ShoppingList = Schemas['ListOut']
export type ListItem = Schemas['ItemOut']
export type ListDetail = Schemas['ListDetailOut']
export type FillResult = Schemas['FillOut']
export type Purchase = Schemas['PurchaseOut']
export type PriceHistory = Schemas['PriceHistoryOut']
export type Budget = Schemas['BudgetOut']
export type SpendingMonth = Schemas['SpendingMonth']
export type ShareResult = Schemas['ShareOut']
export type Candidate = Schemas['CandidateOut']
export type Inspection = Schemas['InspectionOut']
export type Week = Schemas['WeekOut']
export type WeekDay = Schemas['DayOut']
export type MealEntry = Schemas['EntryOut']
export type ToShopping = Schemas['ToShoppingOut']
export type ChatReply = Schemas['ChatOut']
export type Proposal = Schemas['ProposalOut']
export type AssistantInfo = Schemas['AssistantInfo']

export const purposeCopy: Record<Purpose, { title: string; kind: string; action: string }> = {
  product: { title: 'تأیید عکس محصول', kind: 'product', action: 'به یخچال اضافه کن' },
  receipt: { title: 'خریدهای رسید', kind: 'receipt', action: 'به یخچال اضافه کن' },
  cook: { title: 'تأیید مواد پخت', kind: 'scene', action: 'از موجودی کم کن' },
}