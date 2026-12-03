import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useMatch } from "react-router";
import { Avatar } from "../../components/Avatar";
import { fileUrl, useMe } from "../../features/account/account-api";
import { useUnreadTotal } from "../../features/inbox/unread";
import { useNotificationUnread } from "../../features/notifications/notifications-api";
import { WalletBalancePill } from "../../features/wallet/WalletNotice";
import { Footer } from "./Footer";
import { IconLink } from "./IconLink";
import { Logo } from "./Logo";
import { accountLink, bottomTabs, desktopLinks, notificationsLink } from "./nav-items";
import styles from "./layout.module.css";

// Phone (under 768 px): top bar + bottom tabs. Desktop: one top navbar and
// content centred at about 1100 px (proposal sections 3 and 5). Both are in the
// page; CSS shows the one that fits.
export function AppLayout() {
  const { t } = useTranslation();
  const me = useMe();
  // Unread chat messages (B2b) and notifications (B2c), kept live by the socket.
  const unread = { messages: useUnreadTotal(), notifications: useNotificationUnread() };
  // An open chat fills the screen down to its message box: no footer there.
  const inChat = useMatch("/inbox/:chatId") !== null;

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <Logo />
        <div className={styles.iconLinks}>
          <WalletBalancePill />
          <IconLink item={notificationsLink} unread={unread.notifications} />
          <IconLink item={accountLink} />
        </div>
      </header>

      {/* Desktop floating pill navbar */}
      <div className={styles.desktopBarWrapper}>
        <header className={styles.desktopBar}>
          <Logo />
          <nav aria-label={t("nav.main")} className={styles.desktopNav}>
            {desktopLinks.map(({ to, labelKey, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => linkClass(styles.desktopLink, isActive)}>
                <Icon aria-hidden size={16} strokeWidth={1.9} className={styles.desktopLinkIcon} />
                {t(labelKey)}
                {to === "/inbox" && unread.messages > 0 && (
                  <span className={styles.inlineBadge}>
                    {unread.messages}
                    <span className="visually-hidden"> {t("nav.unread", { count: unread.messages })}</span>
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className={styles.desktopActions}>
            <WalletBalancePill />
            <IconLink item={notificationsLink} unread={unread.notifications} />
            <NavLink to="/account" aria-label={t("nav.account")} className={({ isActive }) => linkClass(styles.avatarLink, isActive)}>
              <Avatar
                name={me?.profile?.fullName ?? me?.email ?? "?"}
                src={fileUrl(me?.photo)}
                size={34}
              />
            </NavLink>
          </div>
        </header>
      </div>

      <main className={styles.main}>
        <Outlet />
      </main>

      {!inChat && <Footer />}

      <nav aria-label={t("nav.tabs")} className={styles.bottomTabs}>
        {bottomTabs.map(({ to, labelKey, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => linkClass(styles.tab, isActive)}>
            <span className={styles.tabIcon}>
              <Icon aria-hidden strokeWidth={1.9} />
              {to === "/inbox" && unread.messages > 0 && (
                <span className={styles.badge}>
                  {unread.messages}
                  <span className="visually-hidden"> {t("nav.unread", { count: unread.messages })}</span>
                </span>
              )}
            </span>
            <span className={styles.tabLabel}>{t(labelKey)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function linkClass(base: string, isActive: boolean) {
  return isActive ? `${base} ${styles.active}` : base;
}
