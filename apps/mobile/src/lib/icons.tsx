import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function Base({ size = 20, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  )
}

export function IconHome(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 10.6 12 4l8 6.6V19a1 1 0 0 1-1 1h-4.4v-5.2H9.4V20H5a1 1 0 0 1-1-1z" />
    </Base>
  )
}

export function IconFridge(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="6" y="3" width="12" height="18" rx="2.4" />
      <path d="M6 10.5h12M9.4 6.4v1.8M9.4 13.4V16" />
    </Base>
  )
}

export function IconBook(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5 4.6h9.4A2.6 2.6 0 0 1 17 7.2V20H7.4A2.4 2.4 0 0 1 5 17.6z" />
      <path d="M8.6 8.6h5M8.6 12h5M8.6 15.4h3" />
    </Base>
  )
}

export function IconBag(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5.4 7.6h13.2L17.4 20H6.6z" />
      <path d="M9 7.6V6a3 3 0 0 1 6 0v1.6" />
    </Base>
  )
}

export function IconGear(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M12 3.2v2.1M12 18.7v2.1M4.8 8.2l1.8 1M17.4 14.8l1.8 1M4.8 15.8l1.8-1M17.4 9.2l1.8-1" />
    </Base>
  )
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M14.6 6.4 9 12l5.6 5.6" />
    </Base>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 5.4v13.2M5.4 12h13.2" />
    </Base>
  )
}

export function IconMinus(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5.4 12h13.2" />
    </Base>
  )
}

export function IconClock(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.6V12l3 1.9" />
    </Base>
  )
}

export function IconFlame(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3.4c3.2 3 4.8 5.4 4.8 8a4.8 4.8 0 0 1-9.6 0c0-1.5.7-2.7 1.8-4 .8 1 1.6 1.6 2.4 1.9-.3-2.2-.1-4 .6-5.9z" />
    </Base>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5 12.6 9.4 17 19 7.4" />
    </Base>
  )
}

export function IconAlert(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 4.4 20.4 19H3.6z" />
      <path d="M12 9.6v4.2M12 16.9v.1" />
    </Base>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="10.6" cy="10.6" r="6.2" />
      <path d="M15.2 15.2 20 20" />
    </Base>
  )
}

export function IconSparkle(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3.8 13.5 9 18.7 10.5 13.5 12 12 17.2 10.5 12 5.3 10.5 10.5 9z" />
      <path d="M18.4 15.6l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
    </Base>
  )
}

export function IconLeaf(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M20 4.4c0 8-4.6 12.4-11.6 12.4A4.4 4.4 0 0 1 4 12.4C4 7 8.6 4.4 20 4.4z" />
      <path d="M4.6 19.4 13 11" />
    </Base>
  )
}

export function IconStore(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 9.4h16l-1.2 9.6a1 1 0 0 1-1 .9H6.2a1 1 0 0 1-1-.9z" />
      <path d="M4 9.4 5.6 4.8h12.8L20 9.4M9.6 13.6h4.8" />
    </Base>
  )
}

export function IconReceipt(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M6.4 3.6h11.2v17l-2.8-1.8-2.8 1.8-2.8-1.8-2.8 1.8z" />
      <path d="M9.2 8.4h5.6M9.2 12h5.6M9.2 15.4h3.4" />
    </Base>
  )
}

export function IconEye({ off, ...props }: IconProps & { off?: boolean }) {
  return (
    <Base {...props}>
      <path d="M2.8 12S6.4 6.8 12 6.8 21.2 12 21.2 12 17.6 17.2 12 17.2 2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.5" />
      {off ? <path d="M5 19 19 5" /> : null}
    </Base>
  )
}

export function IconLogout(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M14.4 4.4H6.2a1 1 0 0 0-1 1v13.2a1 1 0 0 0 1 1h8.2" />
      <path d="M17.6 8.6 21 12l-3.4 3.4M10.4 12H20.6" />
    </Base>
  )
}

export function IconPalette(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3.6a8.4 8.4 0 0 0 0 16.8c1.2 0 2-.8 2-2s-.8-2-.8-2.8c0-1 .8-1.8 1.9-1.8h1.6a3.7 3.7 0 0 0 3.7-3.7c0-3.6-3.8-6.5-8.4-6.5z" />
      <circle cx="8.6" cy="10" r="1" />
      <circle cx="12" cy="7.6" r="1" />
      <circle cx="15.4" cy="9.6" r="1" />
    </Base>
  )
}

export function IconType(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5 6.4h14M12 6.4V19M9 19h6" />
    </Base>
  )
}

export function IconRefresh(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M19.6 12a7.6 7.6 0 1 1-2.6-5.7" />
      <path d="M20 4v4.4h-4.4" />
    </Base>
  )
}

export function IconDownload(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 4v10M8.2 10.4 12 14.2l3.8-3.8M5 19.4h14" />
    </Base>
  )
}
