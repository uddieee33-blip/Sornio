'use client';

/**
 * The Sornio landing page.
 *
 * Composition is unchanged from the direction the founder selected: an editorial
 * hero on the left, the signature object on the right, then proof, then the
 * hands-on tour, then the practical sections. What W12.2 changes is the object
 * (a 3D ribbon sculpture instead of flat cards), the identity (the vector
 * ribbon mark and the approved tagline, no retired slogans), and the finish:
 * one type scale, one spacing rhythm, one optical baseline.
 *
 * Copy model. Nothing here claims a capability the product does not have. The
 * sample figures are labelled as samples, the UPI note says Sornio does not
 * receive payments, and the Windows note says the preview still needs a
 * connection. That honesty is part of the design, not a disclaimer bolted on.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowDownToLine, ArrowRight, BarChart3, Boxes, Check, Menu, Monitor, Receipt, Users, X } from 'lucide-react';
import { BusinessShowcase } from '@/components/brand/business-showcase';
import { CommerceScene } from '@/components/brand/commerce-scene';
import { SignatureRibbon } from '@/components/brand/signature-ribbon';
import { Reveal } from '@/components/motion/reveal';
import { useHeroScrollMotion, type HeroMotionHandle } from '@/components/motion/hero-scroll';
import { ScrollStage } from '@/components/motion/scroll-stage';
import { BrandMark } from '@/components/ui/BrandLogo';
import { AppearanceMenu } from '@/components/theme/appearance-menu';
import { LanguagePicker } from '@/components/ui/LanguagePicker';
import { useI18n } from '@/lib/i18n';
import { useMotionScale } from '@/lib/theme/appearance-provider';
import { PLAN_CATALOGUE, monthlyEquivalent, type BillingInterval } from '@/lib/plans';

const TAGLINE = 'Powering possibilities.';

const navigation = [
  { label: 'For your business', href: '#businesses' },
  { label: 'Features', href: '#features' },
  { label: 'Plans', href: '#pricing' },
  { label: 'Windows', href: '#windows' },
];

const features = [
  { icon: Receipt, title: 'Billing that keeps up.', description: 'Create bills, print receipts and keep each sale connected to your records.' },
  { icon: Boxes, title: 'Know what is in stock.', description: 'Manage items, prices and stock movements without a separate notebook.' },
  { icon: Users, title: 'Keep customer dues clear.', description: 'See who owes what, record collections and prepare payment reminders.' },
  { icon: BarChart3, title: 'See the day clearly.', description: 'Follow sales, expenses and cash flow from the entries your business records.' },
];

const questions = [
  { question: 'Can I start without adding bank details?', answer: 'Yes. Set up your business and start recording your work. You can add your own UPI ID and bank details later.' },
  { question: 'Does Sornio receive my customers’ payments?', answer: 'Your UPI collection QR uses your own UPI ID. Customers pay your account directly. A QR or payment reference is not confirmation that money has settled.' },
  { question: 'Does the Windows app work fully offline?', answer: 'The current Windows preview needs an internet connection. A desktop app that can start and run fully offline is in development.' },
  { question: 'Are WhatsApp and SMS reminders automatic?', answer: 'Current reminders prepare a message for you to send. Automatic sending and delivery tracking are not yet connected.' },
];

function intervalLabel(interval: BillingInterval) {
  switch (interval) {
    case 'month': return '/ month';
    case 'quarter': return '/ 3 months';
    case 'year': return '/ year';
    default: return 'forever';
  }
}

export default function LandingPage() {
  const { t, locale } = useI18n();
  const motionScale = useMotionScale();

  // The hero's scroll progress is handed straight to the WebGL loop through a
  // ref. Nothing about scrolling should cause this page to render.
  const heroStage = useRef<HTMLElement>(null);
  const heroCopy = useRef<HTMLDivElement>(null);
  const heroProgressRef = useRef<() => number>(() => 0);
  const heroProgress = useCallback(() => heroProgressRef.current(), []);
  const onHeroMotion = useCallback((handle: HeroMotionHandle) => {
    heroProgressRef.current = handle.progress;
  }, []);
  useHeroScrollMotion({
    copyRef: heroCopy,
    stageRef: heroStage,
    motionScale,
    onReady: onHeroMotion,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [intervals, setIntervals] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [menuOpen]);

  return (
    <div className="sornio-site">
      <header className="sornio-site-header">
        <div className="sornio-container sornio-header-row">
          <Link href="/" aria-label="Sornio home" className="sornio-brand">
            <BrandMark size={34} className="sornio-brand-icon" />
            <span>Sornio</span>
          </Link>
          <nav aria-label="Main navigation" className="sornio-desktop-links">
            {navigation.map((item) => <a key={item.href} href={item.href}>{item.label}</a>)}
          </nav>
          <div className="sornio-header-actions">
            <AppearanceMenu />
            <span className="sornio-desktop-language"><LanguagePicker /></span>
            <Link href="/auth" className="sornio-sign-in">{t('nav.signIn')}</Link>
            <Link href="/auth?mode=signup" className="sornio-button sornio-button-small">
              Start free <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <button
              ref={menuButton}
              type="button"
              className="sornio-menu-toggle"
              onClick={() => setMenuOpen((value) => !value)}
              aria-expanded={menuOpen}
              aria-controls="sornio-mobile-menu"
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        {menuOpen ? (
          <nav id="sornio-mobile-menu" aria-label="Mobile navigation" className="sornio-container sornio-mobile-menu">
            {navigation.map((item) => (
              <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
                {item.label}<ArrowRight size={15} aria-hidden="true" />
              </a>
            ))}
            <Link href="/auth" onClick={() => setMenuOpen(false)}>
              {t('nav.signIn')}<ArrowRight size={15} aria-hidden="true" />
            </Link>
            <LanguagePicker />
          </nav>
        ) : null}
      </header>

      <ScrollStage motionScale={motionScale} />

      <main id="main">
        <section id="overview" ref={heroStage} className="sornio-hero-wrap">
          <div className="sornio-hero sornio-hero-grid">
            <div ref={heroCopy} className="sornio-hero-copy">
              <p className="sornio-eyebrow"><span />Built for everyday commerce</p>
              <h1>
                <span className="sornio-hero-line">The whole business.</span>
                <span className="sornio-hero-line sornio-hero-line-accent">One clear surface.</span>
              </h1>
              <p className="sornio-hero-description">
                Billing, stock, customers and money, joined into one place that works the way
                your counter already does. Built for the businesses that keep a street open.
              </p>
              <div className="sornio-hero-actions">
                <Link href="/auth?mode=signup" className="sornio-button">
                  Start free <ArrowRight size={18} aria-hidden="true" />
                </Link>
                <a href="#workspace" className="sornio-text-link">
                  Try the workspace <ArrowDown size={16} aria-hidden="true" />
                </a>
              </div>
              <p className="sornio-hero-note">Free to start · No card needed · Made in India</p>
            </div>

            <div className="sornio-hero-object">
              <SignatureRibbon motionScale={motionScale} progress={heroProgress} />
            </div>
          </div>

          <div className="sornio-container sornio-hero-foot">
            <p className="sornio-tagline">{TAGLINE}</p>
            <dl className="sornio-hero-facts">
              <div><dt>One workspace</dt><dd>for the counter and the books</dd></div>
              <div><dt>Eight businesses</dt><dd>retail, food, services, trade</dd></div>
              <div><dt>Windows ready</dt><dd>preview available today</dd></div>
            </dl>
          </div>
        </section>

        <div className="sornio-container sornio-business-strip">
          <span>Small business, big numbers.</span>
          <p>Built around your day <i /> Ready for your next chapter</p>
        </div>

        <BusinessShowcase />

        <section id="workspace" data-scroll-stage className="sornio-container sornio-workspace-section">
          <div className="sornio-section-heading">
            <div>
              <p className="sornio-eyebrow">Take it for a spin</p>
              <h2>Less explaining.<br /><span>More exploring.</span></h2>
            </div>
            <p>Try a sample bill, adjust a quantity, or explore the stock list. This preview uses sample records.</p>
          </div>
          <CommerceScene />
        </section>

        <section id="features" data-scroll-stage className="sornio-container sornio-section">
          <div className="sornio-section-heading">
            <div>
              <p className="sornio-eyebrow">Less friction, more flow</p>
              <h2>The whole day.<br /><span>In good order.</span></h2>
            </div>
            <p>Open your shop. Make a sale. Know where you stand. The essentials work together, with a clear place for every detail.</p>
          </div>
          <div className="sornio-feature-grid">
            {features.map((feature, index) => (
              <Reveal as="article" key={feature.title} index={index} className="sornio-feature-card">
                <div>
                  <span className="sornio-feature-index">0{index + 1}</span>
                  <feature.icon size={24} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="windows" data-scroll-stage className="sornio-container sornio-windows-section">
          <div className="sornio-windows-symbol" aria-hidden="true">
            <div><BrandMark size={64} /></div>
            <Monitor size={160} strokeWidth={0.8} />
          </div>
          <div>
            <p className="sornio-eyebrow">At home on your counter</p>
            <h2>Made for the desk<br />behind the business.</h2>
            <p>Keep Sornio within reach on the computer you use for your business. Explore installation options and the current desktop preview.</p>
            <p className="sornio-release-note">The Windows preview currently requires internet. Fully offline working is in development.</p>
          </div>
          <Link href="/install" className="sornio-button sornio-button-secondary">
            <ArrowDownToLine size={17} aria-hidden="true" /> Windows installation
          </Link>
        </section>

        <section id="pricing" data-scroll-stage className="sornio-container sornio-section">
          <div className="sornio-section-heading">
            <div>
              <p className="sornio-eyebrow">Room to grow</p>
              <h2>Start small.<br /><span>Keep growing.</span></h2>
            </div>
            <p>Start with the essentials. Compare the plans and choose what fits your business.</p>
          </div>
          <div className="sornio-plan-grid">
            {PLAN_CATALOGUE.filter((plan) => plan.id !== 'trial').map((plan) => {
              const selected = intervals[plan.id] ?? 0;
              const price = plan.prices[selected] ?? plan.prices[0];
              const monthly = monthlyEquivalent(plan, selected);
              return (
                <article key={plan.id} className={`sornio-plan-card ${plan.popular ? 'sornio-plan-emphasis' : ''}`}>
                  <div className="sornio-plan-title">
                    <h3>{plan.name}</h3>
                    {plan.popular ? <span>Grow with Sornio</span> : null}
                  </div>
                  <p className="sornio-plan-description">{plan.tagline}</p>
                  <div className="sornio-plan-options" aria-label={`${plan.name} billing period`}>
                    {plan.prices.map((option, index) => (
                      <button
                        key={option.interval}
                        type="button"
                        aria-pressed={selected === index}
                        onClick={() => setIntervals((current) => ({ ...current, [plan.id]: index }))}
                      >
                        {option.interval === 'forever' ? 'Free' : option.interval === 'month' ? 'Monthly' : option.interval === 'quarter' ? 'Quarterly' : 'Yearly'}
                      </button>
                    ))}
                  </div>
                  <p className="sornio-plan-price">
                    <strong>₹{price.amount.toLocaleString(locale)}</strong>
                    <span>{intervalLabel(price.interval)}</span>
                  </p>
                  <p className="sornio-plan-monthly">
                    {monthly && monthly > 0 ? `Equivalent to ₹${monthly.toLocaleString(locale)} / month` : 'Start with the free essentials'}
                  </p>
                  <ul>{plan.highlights.map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul>
                  {plan.excluded.length ? <p className="sornio-plan-excluded">{plan.excluded.join(' · ')}</p> : null}
                  <Link
                    href={price.amount === 0 ? '/auth?mode=signup' : `/auth?mode=signup&plan=${plan.id}&interval=${price.interval}`}
                    className={`sornio-button ${plan.popular ? '' : 'sornio-button-secondary'}`}
                  >
                    {price.amount === 0 ? 'Start free' : `Explore ${plan.name}`}<ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>
          <p className="sornio-pricing-note">Message reminders currently prepare drafts for you to send. Automatic WhatsApp and SMS delivery is not yet connected.</p>
        </section>

        <section className="sornio-container sornio-section sornio-faq">
          <div><p className="sornio-eyebrow">A few useful details</p><h2>Before you begin.</h2></div>
          <div>
            {questions.map((item) => (
              <details key={item.question}>
                <summary>{item.question}<span aria-hidden="true">+</span></summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section data-scroll-stage className="sornio-container sornio-final-cta">
          <p className="sornio-eyebrow">Your next chapter</p>
          <h2>Your ambition.<br /><span>Now open for business.</span></h2>
          <p>{TAGLINE}</p>
          <Link href="/auth?mode=signup" className="sornio-button">Get started <ArrowRight size={17} aria-hidden="true" /></Link>
        </section>
      </main>

      <footer className="sornio-site-footer">
        <div className="sornio-container">
          <Link href="/" className="sornio-brand"><BrandMark size={26} /><span>Sornio</span></Link>
          <p>{TAGLINE}</p>
          <nav aria-label="Footer">
            <Link href="/install">Installation</Link>
            <a href="#pricing">Plans</a>
            <Link href="/auth">Sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
