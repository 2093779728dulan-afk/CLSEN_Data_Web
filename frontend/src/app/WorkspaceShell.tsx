import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, ChevronsUpDown, ClipboardCheck, ClipboardList, Factory, History, House, KeyRound, LayoutDashboard, LogOut, Menu, Package, PanelLeftClose, PanelLeftOpen, ShieldCheck, Store, Warehouse } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import type { Principal } from "../api/types";
import { Button, Dialog, Select, StatusMessage } from "../design-system";
import { productionSection, productionSections } from "../features/production/productionSections";
import { isAiAccessPath, salesNavigation } from "../features/products/salesNavigation";
import styles from "./AppShell.module.css";

export type WorkspaceSiteContext = {
  site_id: number;
  site_code: string;
  display_name: string;
  site_config_version_id: number;
  source_timezone: string;
  reporting_timezone: string;
  currency_code: string;
};

export type WorkspaceShellProps = {
  children: ReactNode;
  principal: Principal;
  siteContext: WorkspaceSiteContext;
  today: string;
  productionEnabled?: boolean;
  analyticsSource: "p0_catalog" | "legacy_parser";
  online: boolean;
  logoutBusy: boolean;
  logoutError?: string;
  onLogout: () => void;
  storeControl?: ReactNode;
};

const SIDEBAR_COLLAPSED_KEY = "clsen.workspace.sidebar-collapsed";
const roleNames: Record<string, string> = { admin: "管理员", data_manager: "数据管理员", viewer: "查看人员" };

export function StoreSwitcher({ value, choices, disabled = false, onChange }: {
  value: string; choices: { store_id: number; display_name: string }[];
  disabled?: boolean; onChange: (value: string) => void;
}) {
  const name = choices.find(store => String(store.store_id) === value)?.display_name ?? "请选择有权店铺";
  const unavailable = disabled || !choices.length;
  return <label className={styles.storeSwitcher} data-store-switcher data-disabled={unavailable || undefined} title={`当前店铺：${name}`}>
    <Store aria-hidden="true" className={styles.storeSwitcherIcon} />
    <span aria-hidden="true" className={styles.storeSwitcherContent}><span className={styles.storeSwitcherLabel}>当前店铺</span><span className={styles.storeSwitcherName}>{name}</span></span>
    <ChevronsUpDown aria-hidden="true" className={styles.storeSwitcherArrow} />
    <Select aria-label="当前店铺" className={styles.storeSwitcherSelect} disabled={unavailable} value={value} onChange={event => onChange(event.target.value)}>
      <option disabled value="">请选择有权店铺</option>
      {choices.map(store => <option key={store.store_id} value={store.store_id}>{store.display_name}</option>)}
    </Select>
  </label>;
}

function savedSidebarCollapsed() {
  try { return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true"; }
  catch { return false; }
}

/** Shared application navigation; Radix Dialog supplies the shadcn Sheet interaction. */
export function WorkspaceShell({ children, principal, siteContext, today, analyticsSource, productionEnabled = false, online, logoutBusy, logoutError, onLogout, storeControl }: WorkspaceShellProps) {
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(savedSidebarCollapsed);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const previousNavigationPath = useRef(location.pathname);
  const mobileNavigationToggle = useRef<HTMLButtonElement>(null);
  const isAdmin = principal.roles.includes("admin");
  const canWrite = isAdmin || principal.roles.includes("data_manager");
  const warehouseFocusMode = location.pathname === "/production/warehouses" || location.pathname.startsWith("/production/warehouses/");
  const entries = [
    ...(productionEnabled ? [{ label: "首页", to: "/home", section: "/home", icon: House }] : []),
    { label: "发布总表", to: "/", section: "/", icon: LayoutDashboard },
    { label: "商品主档", to: "/catalog", section: "/catalog", icon: Package },
    ...(analyticsSource === "p0_catalog" ? [{ label: "产品分析", to: "/products", section: "/products", icon: BarChart3 }] : []),
    ...(analyticsSource === "p0_catalog" ? [{ label: "AI 接入", to: "/ai-access", section: "/ai-access", icon: KeyRound }] : []),
    ...(canWrite ? [{ label: "数据审核", to: `/review/${today}`, section: "/review", icon: ClipboardCheck }] : []),
    ...(productionEnabled ? productionSections.map(section => ({ label: section.label, to: section.to, section: section.to, icon: section.id === "overview" ? LayoutDashboard : section.id === "orders" ? ClipboardList : section.id === "factories" ? Factory : Warehouse })) : []),
    { label: "版本记录", to: "/versions", section: "/versions", icon: History },
    ...(isAdmin ? [{ label: "店铺管理", to: "/stores", section: "/stores", icon: Store }, { label: "管理员控制台", to: "/admin", section: "/admin", icon: ShieldCheck }] : []),
  ];
  const salesContext = salesNavigation(location).context;
  const activePath = isAiAccessPath(location.pathname) ? "/ai-access" : location.pathname;
  const production = productionEnabled ? productionSection(location.pathname, location.search) : undefined;
  const activeEntry = production ? entries.find(entry => entry.to === production.to) : [...entries].sort((a, b) => b.section.length - a.section.length).find(entry => entry.section === "/" ? activePath === "/" : activePath === entry.section || activePath.startsWith(`${entry.section}/`) || entry.section === "/review" && activePath.startsWith("/review-advanced/"));
  useEffect(() => {
    if (previousNavigationPath.current === location.pathname) return;
    previousNavigationPath.current = location.pathname;
    setNavigationOpen(false);
  }, [location.pathname]);
  // A responsive resize must not leave a modal hiding the now-visible desktop navigation.
  useEffect(() => {
    if (!navigationOpen) return;
    const closeAtDesktop = () => { if (window.innerWidth > 860) setNavigationOpen(false); };
    window.addEventListener("resize", closeAtDesktop);
    return () => window.removeEventListener("resize", closeAtDesktop);
  }, [navigationOpen]);
  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); }
    catch { /* The sidebar remains usable without browser storage. */ }
  };
  const navigation = (inDrawer = false) => <nav aria-label="工作区" className={`${styles.navigation}${inDrawer ? ` ${styles.drawerNavigation}` : ""}`} id={inDrawer ? "mobile-primary-navigation" : "primary-navigation"}>
    {entries.map(({ label, to, icon: Icon }) => {
      const active = activeEntry?.label === label;
      return <Fragment key={to}>{productionEnabled && (to === "/production/overview" || to === "/versions") && <span className={styles.navigationGroupLabel}>{to === "/production/overview" ? "生产与库存" : "管理与记录"}</span>}<Link aria-current={active ? "page" : undefined} aria-label={label} className={`${styles.navigationLink}${active ? ` ${styles.navigationLinkActive}` : ""}`} onClick={() => setNavigationOpen(false)} title={label} to={to === "/products" ? salesContext.analysisReturnUrl : to} state={to === "/products" || to === "/ai-access" ? salesContext : undefined}>
        <span aria-hidden="true" className={styles.navigationMark}><Icon /></span><span className={styles.navigationLabel}>{label}</span>
      </Link></Fragment>;
    })}
  </nav>;
  const connection = (inDrawer = false) => <div className={`${styles.connectionState}${inDrawer ? ` ${styles.drawerConnection}` : ""}`}>
    <span aria-hidden="true" className={styles.avatar}>{principal.display_name.slice(0, 1).toUpperCase()}</span>
    <span className={styles.connectionIdentity}><strong title={principal.display_name}>{principal.display_name}</strong><small>{principal.roles.map(role => roleNames[role] ?? role).join(" / ")}</small></span>
    <Button aria-label={logoutBusy ? "退出中" : "退出"} className={styles.logoutButton} disabled={logoutBusy} icon={<LogOut />} loading={logoutBusy} onClick={onLogout} title="退出登录" variant="quiet">退出</Button>
  </div>;
  const logoutFailure = logoutError && <StatusMessage action={<Button disabled={logoutBusy} loading={logoutBusy} onClick={onLogout} variant="secondary">重试退出</Button>} kind="danger" title="退出没有完成">{logoutError}</StatusMessage>;
  return <>
    <a className={styles.skipLink} href="#main-content">跳到主要内容</a>
    <div className={`app-shell ${styles.shell}${sidebarCollapsed ? ` ${styles.shellCollapsed}` : ""}`} data-product-analytics-source={analyticsSource} data-sidebar-collapsed={sidebarCollapsed || undefined}>
      <aside aria-label="主导航" className={styles.sidebar}>
        <div className={styles.brand}>
          <span aria-hidden="true" className={styles.brandMonogram}>CL</span><span className={styles.brandIdentity}><strong>CLSEN</strong><small>每日数据核验台</small></span>
          <Button aria-expanded={!sidebarCollapsed} aria-label={sidebarCollapsed ? "展开侧栏" : "收起侧栏"} className={styles.desktopSidebarToggle} icon={sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />} onClick={toggleSidebar} title={sidebarCollapsed ? "展开侧栏" : "收起侧栏"} variant="quiet" />
          <button aria-controls={navigationOpen ? "mobile-primary-navigation" : undefined} aria-expanded={navigationOpen} aria-haspopup="dialog" aria-label="打开主导航" className={styles.mobileNavigationToggle} onClick={() => setNavigationOpen(true)} ref={mobileNavigationToggle} type="button"><Menu aria-hidden="true" /><span>导航</span></button>
        </div>
        {navigation()}
        <div className={`${styles.boundary}${storeControl ? ` ${styles.storeBoundary}` : ""}`}><span className={styles.boundaryLabel}>当前站点</span><strong>{siteContext.display_name}</strong>{storeControl}<span>报告日期以站点时区为准</span></div>
        {connection()}
      </aside>
      <div className={styles.workspace}>
        {!warehouseFocusMode && <header className={styles.topbar}><div className={styles.topbarContext}><span>当前工作区</span><p><strong>{siteContext.display_name}</strong><i aria-hidden="true" /><span>{activeEntry?.label ?? "数据工作台"}</span></p></div>
          <div className={styles.topbarMeta}><span aria-live="polite" className={`${styles.connectionIndicator}${online ? ` ${styles.connected}` : ""}`}><i aria-hidden="true" />{online ? "已连接" : "连接不可用"}</span><span className={`topbar__timezone ${styles.topbarTimezone}`}><small>报告时区</small><strong>{siteContext.reporting_timezone}</strong></span></div>
        </header>}
        {logoutError && !navigationOpen && <div className={styles.sessionError}>{logoutFailure}</div>}
        {import.meta.env.VITE_RECOVERY_READ_ONLY === "true" && <StatusMessage kind="warning" title="只读恢复模式">可查看当前库存和历史资料；录入、导入、收货、更正及后台写任务已暂停。</StatusMessage>}
        {children}
      </div>
    </div>
    <Dialog closeLabel="关闭主导航" contentClassName={styles.navigationDrawer} description={`${siteContext.display_name} · ${principal.roles.map(role => roleNames[role] ?? role).join(" / ")}`} eyebrow="CLSEN" onOpenChange={setNavigationOpen} open={navigationOpen} presentation="drawer" title="工作区导航">
      {storeControl && <div className={`${styles.drawerSite} ${styles.drawerStoreSite}`}><strong>{siteContext.display_name}</strong>{storeControl}<span>报告时区 · {siteContext.reporting_timezone}</span><span aria-live="polite">{online ? "已连接" : "连接不可用"}</span></div>}
      {navigation(true)}
      {!storeControl && <div className={styles.drawerSite}><strong>{siteContext.display_name}</strong><span>报告时区 · {siteContext.reporting_timezone}</span><span aria-live="polite">{online ? "已连接" : "连接不可用"}</span></div>}
      {logoutError && <div className={styles.drawerFailure}>{logoutFailure}</div>}
      {connection(true)}
    </Dialog>
  </>;
}
