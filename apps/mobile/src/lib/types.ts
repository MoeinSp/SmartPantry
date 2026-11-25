export type Purpose = 'product' | 'receipt' | 'cook'

export type Draft = {
  key: string
  ingredient_id: number | null
  name_fa: string
  unit: string
  qty: string
  raw_label: string
}

export type View =
  | { name: 'home' }
  | { name: 'recipes' }
  | { name: 'recipe'; id: number }
  | { name: 'ingredients' }
  | { name: 'pantry' }
  | { name: 'shopping' }
  | { name: 'settings' }
  | { name: 'confirm'; purpose: Purpose; photoId: number; drafts: Draft[]; note: string }

export type Tab = 'home' | 'pantry' | 'recipes' | 'shopping'

export type RecipeSummary = {
  recipe_id: number
  title: string
  prep_time_min: number
  cook_time_min: number
  difficulty: string
  match_percentage: string
  available_items: number
  total_needed: number
}

export type RecipeItem = {
  ingredient_id: number
  name_fa: string
  unit: string
  required_qty: string
  on_hand_qty: string
  is_optional: boolean
}

export type RecipeDetail = RecipeSummary & {
  instructions: string
  items: RecipeItem[]
}

export type Ingredient = {
  ingredient_id: number
  name_fa: string
  category: string
  unit: string
}

export type Stock = {
  ingredient_id: number
  name_fa: string
  unit: string
  quantity: string
  min_threshold: string
}

export type Movement = {
  tx_id: number
  name_fa: string
  unit: string
  delta_qty: string
  reason: string
  photo_id: number | null
}

export type ShoppingLine = {
  ingredient_id: number
  name_fa: string
  unit: string
  qty_needed: string
  is_auto_generated: boolean
}

export type Basket = {
  store_id: number
  store_name: string
  chain_brand: string | null
  total_basket_cost: string
  available_items_count: number
}

export type Candidate = {
  raw_label: string
  ingredient_id: number | null
  name_fa: string | null
  unit: string | null
  quantity: string | null
}

export type Inspection = {
  status: 'ready' | 'partial' | 'empty'
  note: string
  items: Candidate[]
}

export const purposeCopy: Record<Purpose, { title: string; kind: string; action: string }> = {
  product: { title: 'تأیید عکس محصول', kind: 'product', action: 'به یخچال اضافه کن' },
  receipt: { title: 'خریدهای رسید', kind: 'receipt', action: 'به یخچال اضافه کن' },
  cook: { title: 'تأیید مواد پخت', kind: 'scene', action: 'از موجودی کم کن' },
}