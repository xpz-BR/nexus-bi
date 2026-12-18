import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BarChart3,
  LayoutDashboard,
  Lightbulb,
  Menu,
  Package,
  ShieldCheck,
  Table2,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useDataset } from '../../context/DatasetContext';
import { cn } from '../../lib/cn';
import { formatNumber, gradeForScore, gradeTone } from '../../lib/format';
import { Badge } from '../ui/Badge';

const NAV_ITEMS: Array<{ to: string; label: string; end: boolean; icon: LucideIcon }> = [
  { to: '/', label: 'Overview', end: true, icon: LayoutDashboard },
  { to: '/analytics', label: 'Sales Analytics', end: false, icon: BarChart3 },
  { to: '/products', label: 'Products', end: false, icon: Package },
  { to: '/quality', label: 'Data Quality', end: false, icon: ShieldCheck },
  { to: '/insights', label: 'Business Insights', end: false, icon: Lightbulb },
  { to: '/explorer', label: 'Data Explorer', end: false, icon: Table2 },
  { to: '/import', label: 'Data Import', end: false, icon: Upload },
];

const SOURCE_LABEL: Record<string, string> = {
  demo: 'Demo data',
  validation_sample: 'Validation sample',
  imported: 'Imported file',
};

function currentNav(pathname: string) {
  if (pathname === '/') return NAV_ITEMS[0];
  const match = NAV_ITEMS.slice(1).find((item) => pathname.startsWith(item.to));
  return match ?? { to: pathname, label: 'Not found', end: false, icon: LayoutDashboard };
}

function useScrollProgress() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - window.innerHeight;
      if (scrollable <= 0) {
        setProgress(0);
        return;
      }
      const next = Math.min(1, Math.max(0, window.scrollY / scrollable));
      setProgress(next);
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return progress;
}

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="NEXUS home">
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#C9DDFF] to-[#6E9EF0] shadow-[0_6px_16px_-8px_rgba(110,158,240,0.9)]"
      >
        <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M9 24V8l14 16V8" fill="none" stroke="#0B0B0D" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-[14.5px] font-semibold tracking-[-0.01em] text-ink">NEXUS</span>
        <span className="mt-1 text-[10px] font-medium text-ink-3">Business Intelligence</span>
      </span>
    </Link>
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-3">
      <p className="ui-label px-2 pb-2 text-ink-3">Workspace</p>
      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors duration-150',
                  isActive
                    ? 'bg-ink text-[#0B0B0D] shadow-[0_4px_14px_-8px_rgba(0,0,0,0.9)]'
                    : 'text-ink-2 hover:bg-surface hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon
                    size={16}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={cn('shrink-0', isActive ? 'text-[#0B0B0D]' : 'text-ink-3')}
                  />
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SidebarFooter() {
  const { meta } = useDataset();
  if (!meta) {
    return (
      <div className="mx-3 mb-3 rounded-[16px] border border-line bg-surface/50 px-3.5 py-3">
        <p className="ui-label text-ink-3">Active dataset</p>
        <p className="mt-1.5 text-[12px] text-ink-3">Loading dataset metadata…</p>
      </div>
    );
  }
  const grade = gradeForScore(meta.quality_score);
  const tone = gradeTone(grade);
  const toneClass =
    tone === 'positive' ? 'text-pos' : tone === 'warning' ? 'text-warn' : tone === 'negative' ? 'text-neg' : 'text-ink-2';
  return (
    <div className="mx-3 mb-3 rounded-[16px] border border-line bg-surface/50 px-3.5 py-3">
      <p className="ui-label text-ink-3">Active dataset</p>
      <p className="mt-1.5 truncate text-[12.5px] font-medium text-ink" title={meta.label}>
        {meta.label}
      </p>
      <dl className="mt-2 space-y-1 text-[11.5px] text-ink-3">
        <div className="flex items-baseline justify-between gap-2">
          <dt>Records</dt>
          <dd className="data-num text-ink-2">{formatNumber(meta.row_count)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt>Quality</dt>
          <dd className={cn('data-num', toneClass)}>
            {meta.quality_score.toFixed(1)} · {grade}
          </dd>
        </div>
      </dl>
      <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-3">In-memory · resets on restart</p>
    </div>
  );
}

function Topbar({
  onOpenNav,
  menuButtonRef,
  navOpen,
  scrollProgress,
}: {
  onOpenNav: () => void;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  navOpen: boolean;
  scrollProgress: number;
}) {
  const { meta } = useDataset();
  const location = useLocation();
  const nav = currentNav(location.pathname);
  const grade = meta ? gradeForScore(meta.quality_score) : '—';
  const tone = gradeTone(grade);
  const toneClass =
    tone === 'positive' ? 'text-pos' : tone === 'warning' ? 'text-warn' : tone === 'negative' ? 'text-neg' : 'text-ink-2';
  const scrollPct = String(Math.round(scrollProgress * 100)).padStart(3, '0');

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line/70 bg-base/80 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 left-0 h-[2px] origin-left bg-accent transition-transform duration-75 ease-out"
        style={{ transform: `scaleX(${scrollProgress})` }}
      />
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onOpenNav}
          aria-label="Open navigation"
          aria-expanded={navOpen}
          aria-controls="mobile-navigation"
          className="-ml-1.5 inline-flex h-9 w-9 items-center justify-center rounded-full border border-transparent text-ink-2 hover:border-line hover:bg-surface hover:text-ink lg:hidden"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[12.5px]">
          <span className="hidden font-medium text-ink-3 sm:inline">NEXUS</span>
          <span aria-hidden="true" className="hidden text-ink-3/60 sm:inline">
            /
          </span>
          <span aria-current="page" className="truncate font-medium text-ink-2">
            {nav.label}
          </span>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className="hidden h-7 items-center rounded-full border border-line bg-surface/70 px-2.5 text-[11px] text-ink-3 tabular-nums md:inline-flex"
        >
          SCR {scrollPct}%
        </span>
        {meta ? (
          <Link
            to="/import"
            title={`Active dataset: ${meta.label}. Manage in Data Import.`}
            className="hidden h-7 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-2.5 text-[11px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink sm:inline-flex"
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
            {SOURCE_LABEL[meta.source] ?? meta.source}
          </Link>
        ) : null}
        {meta ? (
          <Link
            to="/quality"
            title={`Data quality score ${meta.quality_score.toFixed(1)} of 100 (${grade}). Review in Data Quality.`}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-2.5 text-[11px] font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
          >
            <span>QA</span>
            <span className={cn('data-num', toneClass)}>{meta.quality_score.toFixed(1)}</span>
            <span aria-hidden="true" className="text-ink-3">
              ·
            </span>
            <span className={toneClass}>{grade}</span>
          </Link>
        ) : (
          <Badge tone="neutral">API offline</Badge>
        )}
        <span
          aria-hidden="true"
          title="NEXUS workspace"
          className="hidden h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#8FB8FF] to-[#5B8DEF] text-[11px] font-semibold text-[#0B0B0D] shadow-[0_6px_16px_-8px_rgba(110,158,240,0.9)] sm:inline-flex"
        >
          NX
        </span>
      </div>
    </header>
  );
}

export function NoticeToast() {
  const { notice, dismissNotice } = useDataset();
  if (!notice) return null;
  const marker =
    notice.tone === 'positive' ? 'bg-pos' : notice.tone === 'negative' ? 'bg-neg' : 'bg-accent';
  return (
    <div
      role={notice.tone === 'negative' ? 'alert' : 'status'}
      aria-live="polite"
      className="fixed right-4 bottom-4 left-4 z-[60] sm:left-auto sm:w-[380px]"
    >
      <div className="relative flex items-start gap-3 overflow-hidden rounded-[16px] border border-line-strong bg-elevated py-3.5 pr-3 pl-4 text-[12.5px] leading-relaxed text-ink shadow-[0_20px_48px_-24px_rgba(0,0,0,0.9)]">
        <span aria-hidden="true" className={cn('absolute top-0 bottom-0 left-0 w-[3px]', marker)} />
        <p className="min-w-0 flex-1">{notice.message}</p>
        <button
          type="button"
          onClick={dismissNotice}
          aria-label="Dismiss notification"
          className="-mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function AppShell() {
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  const scrollProgress = useScrollProgress();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setNavOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const drawer = drawerRef.current;
      if (!drawer) return;
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [navOpen]);

  return (
    <div className="min-h-screen bg-base/60">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      {/* Fixed desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[244px] flex-col border-r border-line/70 bg-base/70 backdrop-blur-xl lg:flex">
        <div className="flex h-14 items-center px-4">
          <Brand />
        </div>
        <SidebarNav />
        <SidebarFooter />
      </aside>

      <div className="flex min-h-screen flex-col lg:pl-[244px]">
        <Topbar
          onOpenNav={() => setNavOpen(true)}
          menuButtonRef={menuButtonRef}
          navOpen={navOpen}
          scrollProgress={scrollProgress}
        />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile navigation drawer */}
      {navOpen ? (
        <div
          id="mobile-navigation"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          className="fixed inset-0 z-50 lg:hidden"
        >
          <button
            type="button"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setNavOpen(false)}
            className="absolute inset-0 h-full w-full cursor-default bg-black/70 backdrop-blur-sm"
          />
          <div
            ref={drawerRef}
            className="absolute inset-y-0 left-0 flex w-[272px] max-w-[86vw] flex-col border-r border-line bg-base/95 backdrop-blur-xl"
          >
            <div className="flex h-14 shrink-0 items-center justify-between px-4">
              <Brand />
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setNavOpen(false)}
                aria-label="Close navigation"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <SidebarNav onNavigate={() => setNavOpen(false)} />
            <SidebarFooter />
          </div>
        </div>
      ) : null}

      <NoticeToast />
    </div>
  );
}
