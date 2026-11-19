const areas = [
  {
    title: 'یخچال',
    text: 'موجودی، شارژ با عکس محصول، و کسر پخت بعد از تأیید',
  },
  {
    title: 'دستور پخت',
    text: 'پیشنهاد غذا بر اساس موادی که واقعاً در یخچال هست',
  },
  {
    title: 'خرید',
    text: 'خواندن رسید، لیست کسری، و ارزان‌ترین سبد',
  },
] as const

export default function App() {
  return (
    <main>
      <header>
        <p>SmartPantry</p>
        <h1>دستیار یخچال</h1>
      </header>
      <ul>
        {areas.map((area) => (
          <li key={area.title}>
            <h2>{area.title}</h2>
            <p>{area.text}</p>
          </li>
        ))}
      </ul>
    </main>
  )
}
