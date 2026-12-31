import { useState, useEffect, useMemo, createContext, useContext } from 'react';
import { usePersistedState } from '@/lib/usePersistedState';
import { runAutoDownloadNow } from '@/lib/snapshots';
import { Link, useLocation } from 'wouter';
import {
  Building2,
  ChevronLeft, ChevronRight, Bell, Search, Settings,
  Sun, Moon, User, LogOut, ChevronDown, PanelLeftClose, PanelLeftOpen,
  Database, FileBarChart, CalendarRange,
  Activity, HardHat, Palette, Upload, X, ImageIcon, Check,
  Crown, Edit3, Eye, Shield
, ClipboardList , Presentation } from 'lucide-react';
import type { PortfolioRole } from '@/pages/ClientPortal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger
} from '@/components/ui/tooltip';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

// ── Branding Context ──────────────────────────────────────────────────────────
interface BrandingContextType {
  globalLogo: string;
  setGlobalLogo: (logo: string) => void;
  companyName: string;
  setCompanyName: (name: string) => void;
}

const BrandingContext = createContext<BrandingContextType>({
  globalLogo: '', setGlobalLogo: () => {},
  companyName: '', setCompanyName: () => {},
});

export const useBranding = () => useContext(BrandingContext);

// ── Theme Context ─────────────────────────────────────────────────────────────
const ThemeContext = createContext<{ theme: string; toggle: () => void }>({
  theme: 'light', toggle: () => {}
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Default to light mode on every page (ignore OS preference)
  const [theme, setTheme] = useState<string>('light');

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
  };

  // Force-clear any 'dark' class set previously and apply current theme
  useState(() => {
    document.documentElement.classList.remove('dark');
    if (theme === 'dark') document.documentElement.classList.add('dark');
  });

  // Global branding state — persisted so an uploaded logo survives reloads,
  // sign-outs, and app updates instead of silently disappearing.
  const [globalLogo, setGlobalLogo] = usePersistedState<string>('cre_dashboard_logo', '');
  const [companyName, setCompanyName] = usePersistedState<string>('cre_company_name', '');

  return (
    <BrandingContext.Provider value={{ globalLogo, setGlobalLogo, companyName, setCompanyName }}>
      <ThemeContext.Provider value={{ theme, toggle }}>
        {children}
      </ThemeContext.Provider>
    </BrandingContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);

// ── Navigation Config ─────────────────────────────────────────────────────────
const navConfig = [
  {
    id: 'portfolio',
    label: 'Portfolio Tracker',
    icon: Building2,
    href: '/',
    color: 'text-blue-400',
    modules: [
      { label: 'Property Database',   icon: Database,      tab: 'leases' },
      { label: 'Active Initiatives',  icon: Activity,      tab: 'initiatives' },
      { label: 'Project Management',  icon: HardHat,       tab: 'pm' },
      { label: 'Roadmap',             icon: CalendarRange, tab: 'roadmap' },
      { label: 'QBR Report',          icon: FileBarChart,  tab: 'qbr' },
      { label: 'Activity Report',     icon: ClipboardList, tab: 'activity' },
      { label: 'Reports',             icon: Presentation,  tab: '__reports' },
    ]
  },


];

// ── Sidebar ───────────────────────────────────────────────────────────────────
interface SidebarProps {
  collapsed: boolean;
  onCollapse: (v: boolean) => void;
  onBackToPortal?: () => void;
  onLogout?: () => void;
}

function getHashTab(): string {
  const hash = window.location.hash || '#/';
  const qIdx = hash.indexOf('?');
  if (qIdx < 0) return '';
  return new URLSearchParams(hash.slice(qIdx)).get('tab') ?? '';
}

export function Sidebar({ collapsed, onCollapse, onBackToPortal, onLogout }: SidebarProps) {
  const [location] = useLocation();
  const [expanded, setExpanded] = useState<string | null>('portfolio');
  const [currentTab, setCurrentTab] = useState<string>(getHashTab);

  useEffect(() => {
    const onHash = () => setCurrentTab(getHashTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const isActive = (href: string) => {
    if (href === '/') return location === '/' || location === '';
    return location.startsWith(href);
  };

  const isModuleActive = (tab: string, itemHref: string) => {
    if (!isActive(itemHref)) return false;
    if (!currentTab) {
      // Default first tab for each section
      const defaults: Record<string, string> = { '/': 'leases' };
      return tab === (defaults[itemHref] ?? '');
    }
    return currentTab === tab;
  };

  const toggleExpand = (id: string) => {
    setExpanded(prev => prev === id ? null : id);
  };

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          'sidebar-nav flex flex-col border-r border-sidebar-border transition-all duration-300',
          'bg-sidebar text-sidebar-foreground relative',
          collapsed ? 'w-[60px]' : 'w-[240px]'
        )}
      >
        {/* Logo */}
        <div className={cn(
          'flex items-center gap-3 px-4 py-4 border-b border-sidebar-border min-h-[60px]',
          collapsed && 'justify-center px-2'
        )}>
          {/* Transwestern logo */}
          <img
            src="/transwestern-logo.png"
            alt="Transwestern"
            className={cn(
              'shrink-0 object-contain',
              collapsed ? 'h-10 w-10' : 'h-8 w-auto max-w-[160px]'
            )}
            style={collapsed ? { objectPosition: 'left center', clipPath: 'inset(0 78% 0 0)' } : undefined}
          />
          {!collapsed && <div className="flex-1" />}
          {!collapsed && (
            <button
              onClick={() => onCollapse(true)}
              className="w-6 h-6 flex items-center justify-center rounded text-sidebar-foreground/40 hover:text-white hover:bg-sidebar-accent/60 transition-all"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Navigation */}
        <ScrollArea className="flex-1 py-3">
          <nav className="px-2 space-y-0.5">
            {navConfig.map((item) => {
              const active     = isActive(item.href);
              const isExpanded = expanded === item.id;

              return (
                <div key={item.id}>
                  {collapsed ? (
                    // Collapsed mode: show icon with tooltip
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Link href={item.href}>
                          <button
                            onClick={() => { setExpanded(item.id); }}
                            className={cn(
                              'w-full flex items-center justify-center py-2.5 rounded-md transition-all',
                              'hover:bg-sidebar-accent hover:text-white',
                              active ? 'bg-sidebar-accent text-white' : 'text-sidebar-foreground/70'
                            )}
                          >
                            <item.icon className={cn('w-5 h-5 shrink-0', active && item.color)} />
                          </button>
                        </Link>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="text-xs font-medium">
                        {item.label}
                        <div className="mt-1 space-y-0.5">
                          {item.modules.map(mod => (
                            <p key={mod.tab} className="text-[11px] opacity-70">{mod.label}</p>
                          ))}
                        </div>
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    // Expanded mode
                    <>
                      <div className="flex items-center">
                        <Link href={item.href} className="flex-1">
                          <button
                            onClick={() => toggleExpand(item.id)}
                            className={cn(
                              'w-full flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-all',
                              'hover:bg-sidebar-accent hover:text-white',
                              active ? 'bg-sidebar-accent text-white font-medium' : 'text-sidebar-foreground/80'
                            )}
                          >
                            <item.icon className={cn('w-4 h-4 shrink-0', active && item.color)} />
                            <span className="flex-1 text-left truncate">{item.label}</span>
                            <ChevronDown
                              className={cn('w-3.5 h-3.5 transition-transform opacity-60 shrink-0', isExpanded && 'rotate-180')}
                            />
                          </button>
                        </Link>
                      </div>

                      {/* Sub-modules */}
                      {isExpanded && (
                        <div className="ml-3 mt-0.5 space-y-0.5 border-l border-sidebar-border/40 pl-3">
                          {item.modules.map((mod) => {
                            const modActive = isModuleActive(mod.tab, item.href);
                            return (
                              <button
                                key={mod.tab}
                                onClick={() => {
                                  if (mod.tab === '__reports') { window.dispatchEvent(new CustomEvent('cre:open-reports')); return; }
                                  window.location.hash = mod.tab === 'leases' ? '#/' : `#/?tab=${mod.tab}`;
                                }}
                                className={cn(
                                  'w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs transition-all',
                                  modActive
                                    ? 'bg-sidebar-accent/80 text-white font-medium'
                                    : 'hover:bg-sidebar-accent/60 hover:text-white text-sidebar-foreground/60'
                                )}
                              >
                                <mod.icon className={cn('w-3.5 h-3.5 shrink-0', modActive && 'text-white')} />
                                <span className="truncate">{mod.label}</span>
                                {modActive && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </nav>
        </ScrollArea>

        {/* Bottom section */}
        <div className="border-t border-sidebar-border p-2 space-y-1">
          {collapsed ? (
            // Collapsed: just expand button
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => onCollapse(false)}
                  className="w-full flex items-center justify-center py-2 rounded text-sidebar-foreground/40 hover:bg-sidebar-accent/60 hover:text-white transition-all"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs">Expand sidebar</TooltipContent>
            </Tooltip>
          ) : (
            <>
              {onBackToPortal && (
                <button
                  onClick={onBackToPortal}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-sidebar-foreground/60 hover:bg-sidebar-accent/60 hover:text-white transition-all"
                  data-testid="button-back-to-portal"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>All Portfolios</span>
                </button>
              )}
              <div className="flex items-center gap-2 px-2 py-1.5">
                <Avatar className="w-7 h-7 shrink-0">
                  <AvatarFallback className="bg-blue-500 text-white text-xs font-bold">JW</AvatarFallback>
                </Avatar>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-white truncate">Jordan Wade</p>
                  <p className="text-[10px] text-sidebar-foreground/50 truncate">jomwade13@icloud.com</p>
                </div>
              </div>
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-red-400/70 hover:bg-red-500/10 hover:text-red-400 transition-all"
                  data-testid="button-sidebar-logout"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </>
          )}
        </div>

        {/* Collapse toggle — floating on right edge */}
        {!collapsed && (
          <button
            onClick={() => onCollapse(true)}
            className="absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-sidebar border border-sidebar-border flex items-center justify-center text-sidebar-foreground/60 hover:text-white hover:bg-sidebar-accent transition-all shadow-md"
            title="Collapse sidebar"
          >
            <ChevronLeft className="w-3 h-3" />
          </button>
        )}
        {collapsed && (
          <button
            onClick={() => onCollapse(false)}
            className="absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-sidebar border border-sidebar-border flex items-center justify-center text-sidebar-foreground/60 hover:text-white hover:bg-sidebar-accent transition-all shadow-md"
            title="Expand sidebar"
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        )}
      </aside>
    </TooltipProvider>
  );
}

// ── Role Badge Helper ─────────────────────────────────────────────────────────
const ROLE_DISPLAY: Record<PortfolioRole, { label: string; icon: typeof Crown; color: string; bgColor: string }> = {
  owner:  { label: 'Owner',  icon: Crown,  color: '#F59E0B', bgColor: '#F59E0B20' },
  editor: { label: 'Editor', icon: Edit3,  color: '#3B82F6', bgColor: '#3B82F620' },
  viewer: { label: 'Viewer', icon: Eye,    color: '#6B7280', bgColor: '#6B728020' },
};

function RoleBadge({ role }: { role: PortfolioRole }) {
  const cfg = ROLE_DISPLAY[role];
  const Icon = cfg.icon;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full text-[10px] px-2 py-0.5 font-medium"
      style={{ backgroundColor: cfg.bgColor, color: cfg.color }}
      data-testid="badge-user-role"
    >
      <Icon className="w-3 h-3" />
      {cfg.label}
    </span>
  );
}

// ── Header ────────────────────────────────────────────────────────────────────
interface HeaderProps {
  title: string;
  subtitle?: string;
  onLogout?: () => void;
  userRole?: PortfolioRole;
  portfolioId?: number;
}

// ── Branding Settings Panel ───────────────────────────────────────────────────
function BrandingPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { globalLogo, setGlobalLogo, companyName, setCompanyName } = useBranding();
  const [dragOver, setDragOver] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => setGlobalLogo(reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    setSaved(true);
    setTimeout(() => { setSaved(false); onClose(); }, 800);
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-primary/10 rounded-md">
              <Palette className="w-4 h-4 text-primary" />
            </div>
            <div>
              <h2 className="text-sm font-bold">Branding Settings</h2>
              <p className="text-xs text-muted-foreground">Upload once, apply across all dashboards</p>
            </div>
          </div>
        </div>

        <div className="px-5 py-5 space-y-5">
          {/* Company Name */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Company / Client Name</label>
            <Input
              value={companyName}
              onChange={e => setCompanyName(e.target.value)}
              placeholder="e.g. Acme Corporation"
              className="h-9 text-sm"
            />
          </div>

          {/* Logo Upload */}
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Dashboard Logo</label>
            {globalLogo ? (
              <div className="border border-border rounded-lg p-4 flex items-center gap-4">
                <div className="bg-muted/50 rounded-md p-3 flex items-center justify-center min-w-[80px]">
                  <img src={globalLogo} alt="Logo" className="h-10 max-w-[140px] object-contain" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium">Logo uploaded</p>
                  <p className="text-[10px] text-muted-foreground">Displays in both dashboard headers</p>
                </div>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive" onClick={() => setGlobalLogo('')}>
                  <X className="w-3 h-3 mr-1" />Remove
                </Button>
              </div>
            ) : (
              <div
                onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
                onClick={() => document.getElementById('branding-logo-input')?.click()}
                className={cn(
                  'border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors',
                  dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'
                )}
              >
                <input id="branding-logo-input" type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
                <ImageIcon className="w-8 h-8 mx-auto mb-2 text-muted-foreground/50" />
                <p className="text-xs font-medium">Drop logo image here or click to browse</p>
                <p className="text-[10px] text-muted-foreground mt-1">PNG, SVG, or JPG · Recommended 200×60px</p>
              </div>
            )}
          </div>

          {/* Preview */}
          {(globalLogo || companyName) && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Preview</label>
              <div className="border border-border rounded-lg p-3 bg-muted/20">
                <div className="flex items-center gap-3">
                  {globalLogo ? (
                    <img src={globalLogo} alt="Preview" className="h-8 max-w-[120px] object-contain" />
                  ) : (
                    <div className="p-1.5 bg-blue-50 dark:bg-blue-950/50 rounded-md">
                      <Building2 className="w-4 h-4 text-blue-500" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold">{companyName || 'Dashboard Title'}</p>
                    <p className="text-[10px] text-muted-foreground">As it appears in dashboard headers</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border bg-muted/20">
          <p className="text-[10px] text-muted-foreground">Changes apply to all dashboards instantly</p>
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={handleSave}>
            {saved ? <><Check className="w-3 h-3" />Saved</> : 'Done'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Header({ title, subtitle, onLogout, userRole, portfolioId = 1 }: HeaderProps) {
  const { theme, toggle } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);
  const [brandingOpen, setBrandingOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // ⌘K / Ctrl+K opens the search field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Live results from this portfolio's own lease data
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    try {
      const key = portfolioId === 1 ? 'cre_leases' : `cre_leases__p${portfolioId}`;
      const raw = window.localStorage.getItem(key);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter((l: any) =>
        (l.tenant || '').toLowerCase().includes(q) ||
        (l.property || '').toLowerCase().includes(q) ||
        (l.address || '').toLowerCase().includes(q) ||
        (l.market || '').toLowerCase().includes(q)
      ).slice(0, 8);
    } catch { return []; }
  }, [searchQuery, portfolioId]);

  // Live notifications for this portfolio
  const [notifRefresh, setNotifRefresh] = useState(0);
  const notifications = useMemo(() => {
    try {
      const sfx = portfolioId === 1 ? '' : `__p${portfolioId}`;
      const leases = JSON.parse(window.localStorage.getItem('cre_leases' + sfx) || '[]');
      const milestonesByLease = JSON.parse(window.localStorage.getItem('cre_milestones' + sfx) || '{}');
      const today = new Date().toISOString().slice(0, 10);
      const plusDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
      const out: { sev: 'red' | 'amber'; msg: string; date: string; leaseId?: number }[] = [];
      (Array.isArray(leases) ? leases : []).forEach((l: any) => {
        if (l.status === 'Archive') return;
        if (l.leaseEnd && l.leaseEnd >= today && l.leaseEnd <= plusDays(365))
          out.push({ sev: 'red', msg: `${l.tenant} — lease expires soon`, date: l.leaseEnd, leaseId: l.id });
        if (l.renewalActionDate && l.renewalActionDate >= today && l.renewalActionDate <= plusDays(120))
          out.push({ sev: 'amber', msg: `${l.tenant} — renewal action date approaching`, date: l.renewalActionDate, leaseId: l.id });
        if (l.terminationActionDate && l.terminationActionDate >= today && l.terminationActionDate <= plusDays(120))
          out.push({ sev: 'amber', msg: `${l.tenant} — termination action date approaching`, date: l.terminationActionDate, leaseId: l.id });
      });
      const leaseById = new Map((Array.isArray(leases) ? leases : []).map((l: any) => [String(l.id), l]));
      Object.entries(milestonesByLease || {}).forEach(([lid, list]) => {
        (Array.isArray(list) ? list : []).forEach((m: any) => {
          if (m.completed) return;
          const tenant = (leaseById.get(lid) as any)?.tenant ?? 'Property';
          if (m.date && m.date < today)
            out.push({ sev: 'red', msg: `${tenant} — overdue milestone: ${m.label}`, date: m.date, leaseId: Number(lid) });
          else if (m.date && m.date <= plusDays(14))
            out.push({ sev: 'amber', msg: `${tenant} — milestone due: ${m.label}`, date: m.date, leaseId: Number(lid) });
        });
      });
      return out.sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 20);
    } catch { return []; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portfolioId, notifRefresh]);

  const openProfile = (leaseId: number) => {
    window.dispatchEvent(new CustomEvent('cre:open-profile', { detail: { leaseId } }));
    setSearchOpen(false);
    setSearchQuery('');
  };

  return (
    <header className="dashboard-header bg-card border-b border-border px-6 py-3 flex items-center gap-4 min-h-[60px]">
      {/* Brand mark */}
      <img
        src="/transwestern-logo-primary.png"
        alt="Transwestern"
        className="h-7 w-auto max-w-[180px] object-contain shrink-0 dark:brightness-0 dark:invert"
        data-testid="img-header-logo"
      />
      <div className="h-6 w-px bg-border shrink-0" aria-hidden />
      {/* Title */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="text-base font-semibold text-foreground leading-tight">{title}</h1>
          {userRole && <RoleBadge role={userRole} />}
        </div>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </div>

      {/* Search */}
      <div className={cn('relative transition-all duration-200', searchOpen ? 'w-64' : 'w-auto')}>
        {searchOpen ? (
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              autoFocus
              placeholder="Search tenants, properties, addresses…"
              className="pl-9 pr-3 h-8 text-sm w-64"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && searchResults.length > 0) openProfile(searchResults[0].id); }}
              onBlur={() => setTimeout(() => { setSearchOpen(false); setSearchQuery(''); }, 150)}
              data-testid="header-search-input"
            />
            {searchQuery.trim() && (
              <div className="absolute top-9 right-0 w-80 bg-card border border-border rounded-lg shadow-xl z-50 overflow-hidden" data-testid="header-search-results">
                {searchResults.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-muted-foreground">No locations match "{searchQuery}"</p>
                ) : searchResults.map((l: any) => (
                  <button
                    key={l.id}
                    onMouseDown={e => { e.preventDefault(); openProfile(l.id); }}
                    className="w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors border-b border-border/50 last:border-0"
                    data-testid={`header-search-result-${l.id}`}
                  >
                    <p className="text-xs font-semibold truncate">{l.tenant} — {l.property}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{l.address || l.market || ''}</p>
                  </button>
                ))}
                {searchResults.length > 0 && (
                  <p className="px-3 py-1.5 text-[10px] text-muted-foreground bg-muted/30">Enter opens the top result</p>
                )}
              </div>
            )}
          </div>
        ) : (
          <Button
            variant="ghost" size="sm"
            className="h-8 gap-2 text-muted-foreground hover:text-foreground"
            onClick={() => setSearchOpen(true)}
          >
            <Search className="w-4 h-4" />
            <span className="text-xs hidden sm:inline">Search…</span>
            <kbd className="hidden sm:inline-flex h-5 items-center gap-1 rounded border bg-muted px-1.5 text-[10px] font-mono text-muted-foreground">⌘K</kbd>
          </Button>
        )}
      </div>

      {/* Notifications — derived live from this portfolio's own data:
          expirations within 365 days, action dates within 120, and milestones. */}
      <DropdownMenu onOpenChange={open => { if (open) setNotifRefresh(x => x + 1); }}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="relative h-8 w-8" data-testid="button-notifications">
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className={cn('absolute top-1 right-1 w-2 h-2 rounded-full', notifications.some(n => n.sev === 'red') ? 'bg-red-500' : 'bg-amber-500')} />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-96 max-h-[420px] overflow-y-auto">
          <DropdownMenuLabel>Notifications ({notifications.length})</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {notifications.length === 0 && (
            <p className="px-3 py-4 text-xs text-muted-foreground">All clear — no upcoming expirations, action dates, or overdue milestones.</p>
          )}
          {notifications.map((n, i) => (
            <DropdownMenuItem key={i} className="flex gap-2.5 py-2.5 cursor-pointer"
              onClick={() => { if (n.leaseId != null) window.dispatchEvent(new CustomEvent('cre:open-profile', { detail: { leaseId: n.leaseId } })); }}>
              <span className={cn('mt-1 w-2 h-2 rounded-full shrink-0', n.sev === 'red' ? 'bg-red-500' : 'bg-amber-500')} />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium whitespace-normal leading-snug">{n.msg}</p>
                <p className="text-[10px] text-muted-foreground tabular-nums">{n.date}</p>
              </div>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Theme */}
      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={toggle} aria-label="Toggle theme">
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </Button>

      {/* Settings */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8">
            <Settings className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel>Dashboard Settings</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setBrandingOpen(true)}>
            <Palette className="w-3.5 h-3.5 mr-2" />Branding & Logo
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { runAutoDownloadNow({ label: 'Manual download' }).catch(() => {}); }}>
            <Bell className="w-3.5 h-3.5 mr-2" />Download Backup Now
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Branding Settings Panel */}
      <BrandingPanel open={brandingOpen} onClose={() => setBrandingOpen(false)} />

      {/* Profile */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-8 gap-2 pl-1 pr-2">
            <Avatar className="w-6 h-6">
              <AvatarFallback className="bg-primary text-primary-foreground text-xs font-bold">JW</AvatarFallback>
            </Avatar>
            <ChevronDown className="w-3 h-3 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel>
            <div>
              <p className="font-semibold">Jordan Wade</p>
              <p className="text-xs font-normal text-muted-foreground">jomwade13@icloud.com</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem><User className="w-3.5 h-3.5 mr-2" />Profile settings</DropdownMenuItem>
          <DropdownMenuItem><Settings className="w-3.5 h-3.5 mr-2" />Preferences</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onLogout}>
            <LogOut className="w-3.5 h-3.5 mr-2" />Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

// ── App Layout ────────────────────────────────────────────────────────────────
export function AppLayout({ children, title, subtitle, onBackToPortal, onLogout, userRole, portfolioId }: {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  onBackToPortal?: () => void;
  onLogout?: () => void;
  userRole?: PortfolioRole;
  portfolioId?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="dashboard-layout">
      <Sidebar collapsed={collapsed} onCollapse={setCollapsed} onBackToPortal={onBackToPortal} onLogout={onLogout} />
      <Header title={title} subtitle={subtitle} onLogout={onLogout} userRole={userRole} portfolioId={portfolioId} />
      <main className="dashboard-main">
        {children}
      </main>
    </div>
  );
}
