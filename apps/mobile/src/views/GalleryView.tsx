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
        <h2>دکمهها</h2>
        <div className="row">
          <Button tone="accent">اصلی</Button>
          <Button tone="ink">پررنگ</Button>
          <Button tone="ghost">کمرنگ</Button>
          <Button tone="plain">ساده</Button>
          <Button tone="accent" disabled>
            غیرفعال
          </Button>
        </div>
        <div className="row">
          <IconButton icon={IconPlus} label="افزودن" tone="accent" />
          <IconButton icon={IconSearch} label="جستجو" />
          <IconButton icon={IconTrash} label="حذف" size="sm" tone="ghost" />
        </div>
      </section>

      <section>
        <h2>برچسبها</h2>
        <div className="row">
          <Chip>معمولی</Chip>
          <Chip tone="good" icon={IconCheck}>
            موجود
          </Chip>
          <Chip tone="warn">رو به اتمام</Chip>
          <Chip tone="accent" icon={IconLeaf}>
            فصلی
          </Chip>
          <Badge count={3} label="۳ مورد تازه" />
          <Badge count={120} tone="warn" label="بیش از ۹۹ مورد" />
          <Avatar name="مریم" size="sm" />
          <Avatar name="علی رضایی" />
          <Avatar name="سارا" size="lg" />
        </div>
      </section>

      <section>
        <h2>ورودیها</h2>
        <NumberStepper label="مقدار" value={qty} onChange={setQty} unit="عدد" min={0} max={10} />
        <Select
          label="واحد"
          value={unit}
          onChange={(event) => setUnit(event.target.value)}
          options={[
            { value: 'g', label: 'گرم' },
            { value: 'kg', label: 'کیلوگرم' },
            { value: 'pcs', label: 'عدد' },
          ]}
        />
        <Toggle on={on} label="کلید" hint="یک توضیح کوتاه" onChange={setOn} />
        <Tabs<DemoTab>
          label="نمونهٔ زبانه"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'one', label: 'یک', count: 4 },
            { id: 'two', label: 'دو' },
            { id: 'three', label: 'سه', count: 12 },
          ]}
        />
      </section>

      <section>
        <h2>کارت و فهرست</h2>
        <Card lip>
          <strong>کارت با لبه</strong>
          <p className="quiet">متن نمونه برای دیدن فاصلهها.</p>
        </Card>
        <Card pad={false}>
          <ListItem title="گوجهفرنگی" subtitle="۵۰۰ گرم" leading={<Avatar name="گوجه" size="sm" />} trailing={<Chip tone="good">کافی</Chip>} />
          <ListItem title="پیاز" subtitle="۱ عدد" trailing={<Chip tone="warn">کم</Chip>} onClick={() => toast.show({ message: 'پیاز' })} />
        </Card>
        <SwipeRow actionLabel="حذف" actionIcon={IconTrash} onAction={() => toast.undoable('حذف شد', () => toast.show({ message: 'برگشت', tone: 'good' }))}>
          <ListItem title="برای حذف بکشید" subtitle="یا دکمهٔ حذف را بزنید" />
        </SwipeRow>
      </section>

      <section>
        <h2>وضعیتها</h2>
        <LoadingStack rows={2} />
        <EmptyCard title="خالی" body="هنوز چیزی اینجا نیست." />
        <EmptyState title="یخچال خالی است" body="اولین قلم را اضافه کنید." icon={IconLeaf} action={{ label: 'افزودن', onClick: () => {} }} />
        <ErrorState body="اتصال برقرار نشد." onRetry={() => toast.show({ message: 'دوباره امتحان شد' })} />
        <Status>پیام خطای کوتاه</Status>
      </section>

      <section>
        <h2>پوششها</h2>
        <div className="row">
          <Button tone="ghost" onClick={() => setDialog(true)}>
            پنجره
          </Button>
          <Button tone="ghost" onClick={() => setSheet(true)}>
            برگهٔ پایین
          </Button>
          <Button tone="ghost" onClick={() => toast.show({ message: 'ذخیره شد', tone: 'good' })}>
            پیام
          </Button>
          <Button tone="ghost" onClick={() => toast.show({ message: 'موجودی کم است', tone: 'warn' })}>
            هشدار
          </Button>
        </div>
      </section>

      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="پنجرهٔ نمونه"
        actions={
          <>
            <Button tone="plain" onClick={() => setDialog(false)}>
              بستن
            </Button>
            <Button tone="accent" onClick={() => setDialog(false)}>
              تأیید
            </Button>
          </>
        }
      >
        <p>متن پنجره.</p>
      </Dialog>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="برگهٔ نمونه">
        <p>برای بستن پایین بکشید.</p>
      </BottomSheet>
    </div>
  )
}
