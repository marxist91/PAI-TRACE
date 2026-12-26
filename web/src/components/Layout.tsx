import { Fragment, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowsLeftRight,
  Stack,
  Bell,
  ChartBar,
  Clock,
  Gear,
  List,
  MapPin,
  ShippingContainer,
  SignOut,
  SquaresFour,
  Users,
  Warning,
  X,
  CaretRight,
  FileXls,
  Anchor,
  Warehouse,
  type Icon,
} from '@phosphor-icons/react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { notificationService } from '../services/api';
import { createRealtimeSocket } from '../services/realtime';
import { OcreBrand, ThemeSwitch } from './OcreBrand';
import NotificationCenter from './NotificationCenter';
import PageLoader from './PageLoader';

const navItems: Array<{ path: string; label: string; icon: Icon }> = [
  { path: '/', label: 'Pilotage', icon: SquaresFour },
  { path: '/manifestes', label: 'Manifestes', icon: FileXls },
  { path: '/quai', label: 'Vue à quai', icon: Anchor },
  { path: '/conteneurs', label: 'Conteneurs', icon: ShippingContainer },
  { path: '/checkpoints', label: 'Sorties terminaux', icon: MapPin },
  { path: '/pia', label: 'Flux PIA', icon: Warehouse },
  { path: '/mouvements', label: 'Mouvements', icon: ArrowsLeftRight },
  { path: '/lots', label: 'Lots traités', icon: Stack },
  { path: '/anomalies', label: 'Anomalies', icon: Warning },
  { path: '/rapports', label: 'Statistiques', icon: ChartBar },
  { path: '/utilisateurs', label: 'Utilisateurs', icon: Users },
  { path: '/parametres', label: 'Paramètres', icon: Gear },
];

const terminalNavItems: typeof navItems = [
  { path: '/', label: 'File de contrôle', icon: SquaresFour },
  { path: '/file-terminal', label: 'Restant à sortir', icon: Clock },
  { path: '/manifestes', label: 'Mes manifestes', icon: FileXls },
  { path: '/quai', label: 'Vue à quai', icon: Anchor },
  { path: '/conteneurs', label: 'Conteneurs', icon: ShippingContainer },
  { path: '/checkpoints', label: 'Sorties terminal', icon: MapPin },
  { path: '/mouvements', label: 'Mouvements', icon: ArrowsLeftRight },
  { path: '/lots', label: 'Lots traités', icon: Stack },
  { path: '/anomalies', label: 'Anomalies', icon: Warning },
  { path: '/rapports', label: 'Statistiques', icon: ChartBar },
];

const piaNavItems: typeof navItems = [
  { path: '/', label: 'Réceptions PIA', icon: SquaresFour },
  { path: '/sejours', label: 'En séjour', icon: Clock },
  { path: '/conteneurs', label: 'Conteneurs', icon: ShippingContainer },
  { path: '/pia', label: 'Entrées / sorties', icon: Warehouse },
  { path: '/checkpoints', label: 'Contrôles PIA', icon: MapPin },
  { path: '/mouvements', label: 'Mouvements', icon: ArrowsLeftRight },
  { path: '/lots', label: 'Lots traités', icon: Stack },
  { path: '/anomalies', label: 'Anomalies', icon: Warning },
  { path: '/rapports', label: 'Statistiques', icon: ChartBar },
];

const roleLabels: Record<string, string> = {
  ADMIN: 'Administrateur',
  LOGISTICIEN: 'Logisticien PAL',
  CONTROLEUR_LCT: 'Contrôleur LCT',
  CONTROLEUR_TOGO: 'Contrôleur Togo Terminal',
  AGENT_PIA: 'Agent PIA',
};

function Navigation({ items, close }: { items: typeof navItems; close?: () => void }) {
  const location = useLocation();

  return (
    <nav className="menu" aria-label="Navigation principale">
      <h3>Opérations</h3>
      {items.map((item) => {
        const active =
          item.path === '/' ? location.pathname === '/' : location.pathname.startsWith(item.path);
        const NavIcon = item.icon;
        return (
          <Fragment key={item.path}>
            {item.path === '/rapports' && <h3>Gestion</h3>}
            <Link
              aria-current={active ? 'page' : undefined}
              to={item.path}
              onClick={close}
              className={active ? 'current' : ''}
              title={item.label}
            >
              <NavIcon size={23} weight={active ? 'fill' : 'regular'} />
              <span>{item.label}</span>
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}

function LocalClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(interval);
  }, []);
  return (
    <time>
      {now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} GMT
    </time>
  );
}

export default function Layout() {
  const { logout, accessToken, user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    document.getElementById('closemenu')?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    const wide = window.matchMedia('(min-width: 1211px)');
    const closeWide = () => setMobileOpen(false);
    window.addEventListener('keydown', close);
    wide.addEventListener('change', closeWide);
    return () => {
      window.removeEventListener('keydown', close);
      wide.removeEventListener('change', closeWide);
      document.getElementById('expand')?.focus({ preventScroll: true });
    };
  }, [mobileOpen]);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationService.getAll({ limit: 30 }),
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!accessToken) return;
    const socket = createRealtimeSocket(accessToken);

    socket.on('connect', () => setOnline(true));
    socket.on('disconnect', () => setOnline(false));
    socket.on('connect_error', () => setOnline(false));

    const refreshOperations = () => {
      queryClient.invalidateQueries({ queryKey: ['manifestes'] });
      queryClient.invalidateQueries({ queryKey: ['conteneurs'] });
      queryClient.invalidateQueries({ queryKey: ['checkpoints'] });
      queryClient.invalidateQueries({ queryKey: ['mouvements'] });
      queryClient.invalidateQueries({ queryKey: ['anomalies'] });
      queryClient.invalidateQueries({ queryKey: ['operations'] });
    };

    // Une sortie groupée conserve une notification par unité, mais ne nécessite
    // qu'une relecture de la liste quand les événements arrivent en rafale.
    let notificationTimer: number | undefined;
    const refreshNotifications = () => {
      window.clearTimeout(notificationTimer);
      notificationTimer = window.setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }, 120);
    };
    socket.on('notification:new', refreshNotifications);
    socket.on('operations:changed', refreshOperations);

    return () => {
      socket.off('notification:new', refreshNotifications);
      window.clearTimeout(notificationTimer);
      socket.off('operations:changed', refreshOperations);
      socket.disconnect();
    };
  }, [accessToken, queryClient]);

  const activeNavItems =
    user?.role === 'CONTROLEUR_LCT' || user?.role === 'CONTROLEUR_TOGO'
      ? terminalNavItems
      : user?.role === 'AGENT_PIA'
        ? piaNavItems
        : user?.role === 'ADMIN'
          ? navItems
          : navItems.filter((item) => !['/parametres', '/utilisateurs'].includes(item.path));
  const homeTitles: Record<string, string> = {
    ADMIN: 'Administration',
    LOGISTICIEN: 'Centre des opérations',
    CONTROLEUR_LCT: 'Poste LCT',
    CONTROLEUR_TOGO: 'Poste Togo Terminal',
    AGENT_PIA: 'Réception PIA',
  };
  const homeTitle = homeTitles[user?.role ?? ''] ?? 'PIA-TRACE';
  const pageTitle =
    activeNavItems.find(
      (item) => item.path === location.pathname || location.pathname.startsWith(item.path + '/'),
    )?.label ?? (location.pathname === '/sejours' ? 'En séjour' : 'PIA-TRACE');
  const unread = notificationsQuery.data?.data.unreadCount ?? 0;
  const handleLogout = async () => {
    try {
      await logout();
      navigate('/login');
    } catch {
      setLogoutError('Déconnexion non confirmée par le serveur. Vérifiez la connexion et réessayez.');
    }
  };

  const closeMenu = () => setMobileOpen(false);
  return (
    <div id="app-shell">
      <div className="ocre chrome">
        {mobileOpen && (
          <button id="shade" className="open" onClick={closeMenu} aria-label="Fermer le menu" tabIndex={-1} />
        )}
        <aside id="drawer" className={mobileOpen ? 'open' : ''}>
          <div className="line">
            <Link to="/" aria-label="PIA-TRACE, accueil" onClick={closeMenu}>
              <OcreBrand />
            </Link>
            <button className="icon end" id="closemenu" onClick={closeMenu} aria-label="Fermer le menu">
              <X size={21} />
            </button>
          </div>
          <Navigation items={activeNavItems} close={closeMenu} />
          <div className="sidefoot">
            <button
              onClick={() => {
                closeMenu();
                void handleLogout();
              }}
            >
              <SignOut size={20} />
              Déconnexion
            </button>
          </div>
        </aside>
      </div>
      <div className="stage" inert={mobileOpen}>
        <div className="ocre app-bar">
          <header className="top">
            <button
              id="expand"
              className="icon"
              aria-expanded={mobileOpen}
              aria-controls="drawer"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
            >
              <List size={23} />
            </button>
            <Link to="/" className="mini" aria-label="PIA-TRACE, accueil">
              <img src="/togo-port-logo.jpg" alt="" />
            </Link>
            <div className="line">
              <span>{homeTitle}</span>
              <CaretRight size={17} />
              {pageTitle}
            </div>
            <div className="end live" data-online={online}>
              {online === null ? 'Connexion…' : online ? 'En direct' : 'Direct indisponible'}
              <LocalClock />
            </div>
            <ThemeSwitch />
            <button
              className="icon bell"
              type="button"
              aria-label={`Consulter les notifications${unread ? `, ${unread} non lues` : ''}`}
              aria-expanded={notificationsOpen}
              onClick={() => setNotificationsOpen(true)}
            >
              <Bell size={23} />
              {unread > 0 && <span>{unread > 99 ? '99+' : unread}</span>}
            </button>
            <div className="profile" title={`${user?.prenom} ${user?.nom} · ${roleLabels[user?.role ?? '']}`}>
              <span className="avatar" aria-hidden="true">
                {user?.prenom?.[0]}
                {user?.nom?.[0]}
              </span>
              <div>
                <b>
                  {user?.prenom} {user?.nom}
                </b>
                <small>{roleLabels[user?.role ?? ''] ?? user?.role}</small>
              </div>
            </div>
          </header>
        </div>
        <main className="command-main">
          {logoutError && <p role="alert">{logoutError}</p>}
          <PageLoader key={location.pathname}>
            <Outlet />
          </PageLoader>
        </main>
      </div>
      <NotificationCenter open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
    </div>
  );
}
