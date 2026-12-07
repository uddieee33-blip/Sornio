/**
 * Sornio icon set — one 20px grid, 1.75px rounded strokes, currentColor.
 *
 * Every workspace module and settings category draws from this file so the
 * shell reads as one system. Icons are decorative companions to visible
 * labels (aria-hidden); the accessible name always comes from the label.
 */
type IconProps = { className?: string };

function Svg({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      aria-hidden="true"
      focusable="false"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export function IconOverview(props: IconProps) {
  return <Svg {...props}><rect x="3.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.4" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.4" /><path d="M13.5 15h7M13.5 18.5h7" /></Svg>;
}

export function IconCounter(props: IconProps) {
  return <Svg {...props}><path d="M3 5h2l2.4 9.6a1.5 1.5 0 0 0 1.45 1.15h7.6a1.5 1.5 0 0 0 1.45-1.15L20 8H6.2" /><circle cx="10" cy="20" r="1.2" /><circle cx="17" cy="20" r="1.2" /><path d="M13 3v5M11 5.5 13 3l2 2.5" /></Svg>;
}

export function IconTables(props: IconProps) {
  return <Svg {...props}><path d="M7 3v8M17 3v8M4 11h16M9 11l-1.2 9M15 11l1.2 9M8 15h8" /></Svg>;
}

export function IconStock(props: IconProps) {
  return <Svg {...props}><path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2z" /><path d="M4 7.2 12 11.5l8-4.3M12 11.5V21" /></Svg>;
}

export function IconCustomers(props: IconProps) {
  return <Svg {...props}><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.7-3.1 2.9-4.8 5.5-4.8s4.8 1.7 5.5 4.8" /><circle cx="17" cy="9.5" r="2.3" /><path d="M15.4 14.6c2.6-.6 4.6.9 5.1 3.7" /></Svg>;
}

export function IconSuppliers(props: IconProps) {
  return <Svg {...props}><path d="M2.5 6.5h11v10h-11zM13.5 9.5H17l3.5 3.2v3.8h-7" /><circle cx="7" cy="18.5" r="1.6" /><circle cx="16.5" cy="18.5" r="1.6" /></Svg>;
}

export function IconPayments(props: IconProps) {
  return <Svg {...props}><rect x="3" y="6" width="18" height="12.5" rx="2.2" /><path d="M3 10h18M7 15h4" /></Svg>;
}

export function IconFinance(props: IconProps) {
  return <Svg {...props}><path d="M4 20V4M4 20h16M7.5 16v-4.5M11.5 16V8M15.5 16v-2.5M19 16V6" /></Svg>;
}

export function IconSettings(props: IconProps) {
  return <Svg {...props}><path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h7M15 17h5" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="13" cy="17" r="2" /></Svg>;
}

export function IconSearch(props: IconProps) {
  return <Svg {...props}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Svg>;
}

export function IconBusiness(props: IconProps) {
  return <Svg {...props}><path d="M4 9.5V20h16V9.5" /><path d="M2.5 9.5 5 4h14l2.5 5.5a3 3 0 0 1-5.4 2.3 3 3 0 0 1-4.2 0 3 3 0 0 1-5.4-2.3z" /><path d="M10 20v-5h4v5" /></Svg>;
}

export function IconBilling(props: IconProps) {
  return <Svg {...props}><path d="M6 3h12v18l-2.4-1.6L13.2 21l-2.4-1.6L8.4 21 6 19.4z" /><path d="M9 8h6M9 12h6" /></Svg>;
}

export function IconDevices(props: IconProps) {
  return <Svg {...props}><rect x="3" y="5" width="13" height="9.5" rx="1.6" /><path d="M6 18h7" /><rect x="16.5" y="9" width="5" height="10" rx="1.4" /></Svg>;
}

export function IconShield(props: IconProps) {
  return <Svg {...props}><path d="M12 3l7.5 2.8v5.4c0 4.4-3 8-7.5 9.8-4.5-1.8-7.5-5.4-7.5-9.8V5.8z" /><path d="M9 11.8l2.1 2.2 4-4.3" /></Svg>;
}

export function IconLanguage(props: IconProps) {
  return <Svg {...props}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5S14.6 18.1 12 20.5c-2.6-2.4-3.9-5.2-3.9-8.5S9.4 5.9 12 3.5z" /></Svg>;
}

export function IconAdvanced(props: IconProps) {
  return <Svg {...props}><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /><circle cx="12" cy="12" r="3.4" /></Svg>;
}

export function IconChevron(props: IconProps) {
  return <Svg {...props}><path d="M9 5l7 7-7 7" /></Svg>;
}
