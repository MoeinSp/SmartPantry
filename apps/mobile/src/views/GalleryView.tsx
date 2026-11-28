/*
 * Component gallery: every design-system piece on one screen, for a quick
 * visual check in light/dark and at each type scale. Reached from Settings.
 */
import { useState } from 'react'
import { IconCheck, IconLeaf, IconPlus, IconSearch, IconTrash } from '../lib/icons'
import { Button, EmptyCard, LoadingStack, Status, Toggle } from '../components/ui'
import {
  Avatar,
  Badge,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  ListItem,
  NumberStepper,
  Select,
  SwipeRow,
  Tabs,
} from '../components/controls'
import { BottomSheet, Dialog } from '../components/overlays'
import { useToast } from '../components/toast'
import { tr } from '../lib/i18n'

type DemoTab = 'one' | 'two' | 'three'

export function GalleryView() {
  const toast = useToast()
  const [qty, setQty] = useState(2)
  const [tab, setTab] = useState<DemoTab>('one')
  const [unit, setUnit] = useState('g')
  const [on, setOn] = useState(true)
  const [dialog, setDialog] = useState(false)
  const [sheet, setSheet] = useState(false)

  return (
    <div className="gallery">
      <section>
        <h2>{tr('دکمه‌ها', 'Buttons')}</h2>
        <div className="row">
          <Button tone="accent">{tr('اصلی', 'Primary')}</Button>
          <Button tone="ink">{tr('پررنگ', 'Strong')}</Button>
          <Button tone="ghost">{tr('کم‌رنگ', 'Subtle')}</Button>
          <Button tone="plain">{tr('ساده', 'Plain')}</Button>
          <Button tone="accent" disabled>
            {tr('غیرفعال', 'Disabled')}
          </Button>
        </div>
        <div className="row">
          <IconButton icon={IconPlus} label={tr("افزودن", 'Add')} tone="accent" />
          <IconButton icon={IconSearch} label={tr("جستجو", 'Search')} />
          <IconButton icon={IconTrash} label={tr("حذف", 'Delete')} size="sm" tone="ghost" />
        </div>
      </section>

      <section>
        <h2>{tr('برچسب‌ها', 'Tags')}</h2>
        <div className="row">
          <Chip>{tr('معمولی', 'Normal')}</Chip>
          <Chip tone="good" icon={IconCheck}>
            {tr('موجود', 'In stock')}
          </Chip>
          <Chip tone="warn">{tr('رو به اتمام', 'Running low')}</Chip>
          <Chip tone="accent" icon={IconLeaf}>
            {tr('فصلی', 'Seasonal')}
          </Chip>
          <Badge count={3} label={tr("۳ مورد تازه", '3 new items')} />
          <Badge count={120} tone="warn" label={tr("بیش از ۹۹ مورد", 'More than 99 items')} />
          <Avatar name={tr("مریم", 'Maryam')} size="sm" />
          <Avatar name={tr("علی رضایی", 'Ali Rezaei')} />
          <Avatar name={tr("سارا", 'Sara')} size="lg" />
        </div>
      </section>

      <section>
        <h2>{tr('ورودی‌ها', 'Inputs')}</h2>
        <NumberStepper label={tr("مقدار", 'Amount')} value={qty} onChange={setQty} unit={tr("عدد", 'pcs')} min={0} max={10} />
        <Select
          label={tr("واحد", 'Unit')}
          value={unit}
          onChange={(event) => setUnit(event.target.value)}
          options={[
            { value: 'g', label: tr('گرم', 'Grams') },
            { value: 'kg', label: tr('کیلوگرم', 'Kilograms') },
            { value: 'pcs', label: tr('عدد', 'Pieces') },
          ]}
        />
        <Toggle on={on} label={tr("کلید", 'Switch')} hint={tr("یک توضیح کوتاه", 'A short hint')} onChange={setOn} />
        <Tabs<DemoTab>
          label={tr("نمونهٔ زبانه", 'Sample tabs')}
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'one', label: tr('یک', 'One'), count: 4 },
            { id: 'two', label: tr('دو', 'Two') },
            { id: 'three', label: tr('سه', 'Three'), count: 12 },
          ]}
        />
      </section>

      <section>
        <h2>{tr('کارت و فهرست', 'Cards and lists')}</h2>
        <Card lip>
          <strong>{tr('کارت با لبه', 'Card with lip')}</strong>
          <p className="quiet">{tr('متن نمونه برای دیدن فاصله‌ها.', 'Sample text to check the spacing.')}</p>
        </Card>
        <Card pad={false}>
          <ListItem title={tr("گوجه‌فرنگی", 'Tomato')} subtitle={tr("۵۰۰ گرم", '500 g')} leading={<Avatar name={tr("گوجه", 'Tomato')} size="sm" />} trailing={<Chip tone="good">{tr('کافی', 'Enough')}</Chip>} />
          <ListItem title={tr("پیاز", 'Onion')} subtitle={tr("۱ عدد", '1 pc')} trailing={<Chip tone="warn">{tr('کم', 'Low')}</Chip>} onClick={() => toast.show({ message: tr('پیاز', 'Onion') })} />
        </Card>
        <SwipeRow actionLabel={tr("حذف", 'Delete')} actionIcon={IconTrash} onAction={() => toast.undoable(tr('حذف شد', 'Deleted'), () => toast.show({ message: tr('برگشت', 'Restored'), tone: 'good' }))}>
          <ListItem title={tr("برای حذف بکشید", 'Swipe to delete')} subtitle={tr("یا دکمهٔ حذف را بزنید", 'or tap the delete button')} />
        </SwipeRow>
      </section>

      <section>
        <h2>{tr('وضعیت‌ها', 'States')}</h2>
        <LoadingStack rows={2} />
        <EmptyCard title={tr("خالی", 'Empty')} body={tr("هنوز چیزی اینجا نیست.", 'Nothing here yet.')} />
        <EmptyState title={tr("یخچال خالی است", 'The pantry is empty')} body={tr("اولین قلم را اضافه کنید.", 'Add your first item.')} icon={IconLeaf} action={{ label: tr('افزودن', 'Add'), onClick: () => {} }} />
        <ErrorState body={tr("اتصال برقرار نشد.", 'Could not connect.')} onRetry={() => toast.show({ message: tr('دوباره امتحان شد', 'Retried') })} />
        <Status>{tr('پیام خطای کوتاه', 'Short error message')}</Status>
      </section>

      <section>
        <h2>{tr('پوشش‌ها', 'Overlays')}</h2>
        <div className="row">
          <Button tone="ghost" onClick={() => setDialog(true)}>
            {tr('پنجره', 'Dialog')}
          </Button>
          <Button tone="ghost" onClick={() => setSheet(true)}>
            {tr('برگهٔ پایین', 'Bottom sheet')}
          </Button>
          <Button tone="ghost" onClick={() => toast.show({ message: tr('ذخیره شد', 'Saved'), tone: 'good' })}>
            {tr('پیام', 'Toast')}
          </Button>
          <Button tone="ghost" onClick={() => toast.show({ message: tr('موجودی کم است', 'Stock is low'), tone: 'warn' })}>
            {tr('هشدار', 'Warning')}
          </Button>
        </div>
      </section>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title={tr("پنجرهٔ نمونه", 'Sample dialog')}
        actions={
          <>
            <Button tone="plain" onClick={() => setDialog(false)}>
              {tr('بستن', 'Close')}
            </Button>
            <Button tone="accent" onClick={() => setDialog(false)}>
              {tr('تأیید', 'Confirm')}
            </Button>
          </>
        }
      >
        <p>{tr('متن پنجره.', 'Dialog text.')}</p>
      </Dialog>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title={tr("برگهٔ نمونه", 'Sample sheet')}>
        <p>{tr('برای بستن پایین بکشید.', 'Swipe down to close.')}</p>
      </BottomSheet>
    </div>
  )
}
