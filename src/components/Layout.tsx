import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { formatPrice } from "../../shared/money";
import { useAuth } from "../auth";
import { useCart } from "../cart";
import { useConfig, usePrices } from "../hooks";
import { social } from "../site";
import { CloseIcon, MenuIcon, WalletIcon, XIcon } from "./Icons";
import { Avatar } from "./Ui";

function PriceChip() {
  const prices = usePrices();
  const eur = prices?.prices.EUR;
  if (!eur) return null;
  const change = eur.change24h;
  return (
    <span className="price-chip" title={prices?.source ? `Quelle: ${prices.source}` : undefined}>
      <span className="price-chip-label">ADA</span>
      <span>{formatPrice(eur.priceMicro, "EUR")}</span>
      {change != null && (
        <span className={change >= 0 ? "up" : "down"}>
          {change >= 0 ? "+" : "−"}
          {Math.abs(change).toFixed(1).replace(".", ",")} %
        </span>
      )}
    </span>
  );
}

function AccountMenu() {
  const { me, ready, openLogin, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (!ready) return <span className="account-placeholder" />;
  if (!me) {
    return (
      <button type="button" className="header-link wallet-link" onClick={openLogin} aria-label="Wallet verbinden">
        <WalletIcon size={17} />
        <span>Wallet</span>
      </button>
    );
  }
  return (
    <div className="account" ref={ref}>
      <button type="button" className="account-button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={`Konto von ${me.displayName}`}>
        <Avatar user={me} size={28} />
        <span className="account-name">{me.displayName}</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <Link to="/konto" role="menuitem">Bestellungen</Link>
          {me.isAdmin && <Link to="/admin" role="menuitem">Shop verwalten</Link>}
          <button type="button" role="menuitem" onClick={() => void logout()}>Abmelden</button>
        </div>
      )}
    </div>
  );
}

function Analytics() {
  const config = useConfig();
  useEffect(() => {
    const domain = config?.analytics.domain;
    const src = config?.analytics.src;
    if (!domain || !src) return;
    if (document.querySelector("script[data-cmx-analytics]")) return;
    const script = document.createElement("script");
    script.defer = true;
    script.dataset.domain = domain;
    script.dataset.cmxAnalytics = "1";
    script.src = src;
    document.head.appendChild(script);
  }, [config]);
  return null;
}

export function Layout({ children }: { children: ReactNode }) {
  const cart = useCart();
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  useEffect(() => setMenu(false), [location.pathname]);
  return (
    <div className="page">
      <Analytics />
      <header className="header">
        <div className="container header-inner">
          <Link to="/" className="brand">CardanoMix</Link>
          <nav className={menu ? "nav open" : "nav"} aria-label="Hauptnavigation">
            <NavLink to="/cardano">Cardano</NavLink>
            <NavLink to="/midnight">Midnight</NavLink>
            <NavLink to="/so-funktionierts">So funktioniert's</NavLink>
          </nav>
          <div className="header-actions">
            <PriceChip />
            <Link to="/warenkorb" className="header-link">Warenkorb{cart.count > 0 ? ` (${cart.count})` : ""}</Link>
            <AccountMenu />
            <button type="button" className="icon-btn menu-btn" aria-label="Menü" onClick={() => setMenu((value) => !value)}>
              {menu ? <CloseIcon /> : <MenuIcon />}
            </button>
          </div>
        </div>
      </header>
      <main>{children}</main>
      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <strong>CardanoMix</strong>
            <p className="muted">Official Cardano &amp; Midnight merch. Pay with ADA, USDR or NIGHT.</p>
          </div>
          <div className="footer-links">
            <Link to="/rechtliches">Impressum &amp; Datenschutz</Link>
            <Link to="/so-funktionierts">Zahlung</Link>
            {social.x && (
              <a href={social.x} target="_blank" rel="noreferrer">
                <XIcon size={16} /> X
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
