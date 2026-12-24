'use client';

import Link from 'next/link';
import { useId } from 'react';
import { usePlan } from '@/components/billing/plan-provider';
import { checkPlanAccess } from '@/lib/plans/routes';
import { workspaceAreas } from '@/lib/workspace';
import { usePortal } from '@/lib/portals/portal-provider';

/**
 * The cockpit's own everyday actions, shortened into a persistent sidebar.
 * Every destination must already be in this portal's navigation and pass the
 * same plan check as the rest of the console. No new route or access rule.
 */
export function DailyShortcuts({ onNavigate }: { onNavigate?: () => void } = {}) {
  const { nav, portal, allows } = usePortal();
  const { entitlement } = usePlan();
  const headingId = useId();
  const links = workspaceAreas(nav, portal.id).flatMap((area) => area.links);
  const targets = portal.cockpit.actions.flatMap((action) => {
    const destination = links.find((link) => link.href === action.href);
    if (!destination || !allows(action.href) || !checkPlanAccess(entitlement, action.href).allowed) return [];
    return [{ href: action.href, label: action.label, icon: destination.icon }];
  }).slice(0, 4);

  if (!targets.length) return null;

  return (
    <section className="daily-shortcuts shrink-0" aria-labelledby={headingId}>
      <p id={headingId}>Daily work</p>
      <div className="daily-shortcuts-grid">
        {targets.map((target) => {
          const Icon = target.icon;
          return (
            <Link key={target.href} href={target.href} className="daily-shortcut" title={target.label} onClick={onNavigate}>
              <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>{target.label}</span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
