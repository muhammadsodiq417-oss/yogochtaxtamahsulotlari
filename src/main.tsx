import '@fontsource/golos-text/latin-400';
import '@fontsource/golos-text/latin-500';
import '@fontsource/golos-text/latin-600';
import '@fontsource/golos-text/latin-700';
import '@fontsource/golos-text/latin-ext-400';
import '@fontsource/golos-text/latin-ext-600';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/big-shoulders-display/latin-ext-800';
import '@fontsource/big-shoulders-stencil-display/latin-800';
import './styles.css';
import { render } from 'preact';
import { installHaptics } from './lib/haptic';
import { useEffect } from 'preact/hooks';
import { phase, boot, watchIdle, role } from './data/auth';
import { canPage, isBoss, type Page } from './data/perm';
import { route } from './ui/router';
import { applyTheme } from './ui/theme';
import { Toasts, AskHost } from './ui/kit';
import { DialogHost } from './ui/forms';
import { MenuPage } from './ui/shell';
import { Setup, Login, PinScreen, DeviceWait, Blocked, BootError } from './pages/auth';
import { Home } from './pages/home';
import { LoadsPage } from './pages/loads';
import { SawPage } from './pages/saw';
import { StockPage } from './pages/stock';
import { SalesPage } from './pages/sales';
import { ReturnsPage } from './pages/returns';
import { PartyList, DebtsPage } from './pages/parties';
import { StaffPage, ExpensesPage } from './pages/staff';
import { ReportsPage } from './pages/reports';
import { JournalPage } from './pages/journal';
import { SettingsPage } from './pages/settings';
import { AuditPage } from './pages/audit';
import { ProductsPage } from './pages/products';
import { SupplyPage } from './pages/supply';
import { startAutoAudit } from './data/auditRunner';
import { autoBackup, loadBackupInfo } from './data/backup';
import { startReportReminder } from './ui/daily';
import { startResetWatch, resumeServerCleanup } from './data/reset';

applyTheme();

function Router() {
  const p = route.value.parts[0] as Page | 'menu';
  const r = role.value;
  if (p === 'menu') return <MenuPage />;
  const page: Page = canPage(r, p as Page) ? (p as Page) : 'home';
  switch (page) {
    case 'loads': return <LoadsPage />;
    case 'saw': return <SawPage />;
    case 'stock': return <StockPage />;
    case 'sales': return <SalesPage />;
    case 'returns': return <ReturnsPage />;
    case 'clients': return <PartyList kind="client" />;
    case 'suppliers': return <PartyList kind="supplier" />;
    case 'debts': return <DebtsPage />;
    case 'expenses': return <ExpensesPage />;
    case 'staff': return <StaffPage />;
    case 'reports': return <ReportsPage />;
    case 'journal': return <JournalPage />;
    case 'settings': return <SettingsPage />;
    case 'audit': return <AuditPage />;
    case 'products': return <ProductsPage />;
    case 'supply': return <SupplyPage />;
    default: return <Home />;
  }
}

function Splash() {
  return <div style="min-height:100%;display:grid;place-items:center;background:var(--pine);color:var(--pine-ink)"><span style="font-family:var(--f-stencil);font-weight:800;font-size:42px;letter-spacing:.04em">TORETS</span></div>;
}

let started = false;
function App() {
  const ph = phase.value;
  useEffect(() => {
    if (ph === 'app' && !started) {
      started = true;
      startResetWatch();
      if (role.value === 'egasi' || role.value === 'dasturchi') setTimeout(() => { void resumeServerCleanup(); }, 8000);
      if (isBoss(role.value)) { void autoBackup().catch(() => {}); void startAutoAudit(); startReportReminder(); }
      void loadBackupInfo();
    }
  }, [ph]);
  let view;
  switch (ph) {
    case 'boot': view = <Splash />; break;
    case 'setup': view = <Setup />; break;
    case 'login': view = <Login />; break;
    case 'device-wait': view = <DeviceWait />; break;
    case 'blocked': view = <Blocked />; break;
    case 'pin-set': view = <PinScreen setting />; break;
    case 'locked': view = <PinScreen />; break;
    case 'error': view = <BootError />; break;
    default: view = <Router />;
  }
  return <>{view}{ph === 'app' && <DialogHost />}<AskHost /><Toasts /></>;
}

installHaptics();
render(<App />, document.getElementById('app')!);
void boot();
watchIdle();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
