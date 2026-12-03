import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { formatPrice } from "../../shared/money";
import { useAuth } from "../auth";
import { useConfig, usePrices } from "../hooks";
import { social } from "../site";
import { MenuIcon, WalletIcon, CloseIcon, XIcon } from "./Icons";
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
      <button
        type="button"
        className="account-button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`Konto-Menü von ${me.displayName}`}
      >
        <Avatar user={me} size={28} />
        <span className="account-name">{me.displayName}</span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <Link to="/konto?tab=bestellungen" role="menuitem">Bestellungen</Link>
          <Link to="/konto?tab=nachrichten" role="menuitem">Nachrichten</Link>
          {me.canSell && (
            <>
              <Link to="/marktplatz/angebot/neu" role="menuitem">Neues Produkt</Link>
              <Link to="/konto?tab=inserate" role="menuitem">Meine Produkte</Link>
            </>
          )}
          <Link to="/konto" role="menuitem">
            ADA-Trades
          </Link>
          <Link to="/konto?tab=profil" role="menuitem">
            Profil &amp; Wallet
          </Link>
          {me.isAdmin && (
            <Link to="/admin" role="menuitem">
              Moderation
            </Link>
          )}
          <button type="button" role="menuitem" onClick={() => void logout()}>
            Abmelden
          </button>
        </div>
      )}
    </div>
  );
}

function XLink({ className }: { className?: string }) {
  if (!social.x) return null;
  return (
    <a className={className ?? "header-link"} href={social.x} target="_blank" rel="noopener noreferrer" aria-label="CardanoMix auf X">
      <XIcon />
    </a>
  );
}

/** Hauptnavigation; Shop und Dienstleistungen teilen sich die Startseite und unterscheiden sich nur im Filter. */
function MainNav({ open }: { open: boolean }) {
  const location = useLocation();
  const type = new URLSearchParams(location.search).get("type");
  const onShop = location.pathname === "/";
  return (
    <nav className={`nav ${open ? "nav-open" : ""}`} aria-label="Hauptnavigation">
      <Link to="/" className={onShop && type !== "service" ? "active" : ""}>
        Shop
      </Link>
      <Link to="/?type=service" className={onShop && type === "service" ? "active" : ""}>
        Dienstleistungen
      </Link>
      <NavLink to="/so-funktionierts">So funktioniert’s</NavLink>
    </nav>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const config = useConfig();
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setNavOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname, location.search]);

  return (
    <div className="app">
      <a className="skip-link" href="#inhalt">
        Zum Inhalt springen
      </a>
      {config?.network === "preprod" && (
        <div className="network-banner">Testnetz (Preprod) – hier wird nur mit Test-ADA bezahlt.</div>
      )}
      <header className="header">
        <div className="container header-inner">
          <button
            type="button"
            className="header-link nav-toggle"
            aria-label={navOpen ? "Menü schließen" : "Menü öffnen"}
            aria-expanded={navOpen}
            onClick={() => setNavOpen((value) => !value)}
          >
            {navOpen ? <CloseIcon /> : <MenuIcon />}
          </button>
          <MainNav open={navOpen} />
          <Link to="/" className="wordmark" aria-label="CardanoMix – Startseite">
            CardanoMix
          </Link>
          <div className="header-actions">
            <PriceChip />
            <XLink />
            <AccountMenu />
          </div>
        </div>
      </header>
      <main id="inhalt" className="main">
        {children}
      </main>
      <footer className="footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <Link to="/" className="wordmark">
              CardanoMix
            </Link>
            <p>
              Merch und Dienstleistungen, bezahlt direkt aus deiner Cardano-Wallet. Jede Zahlung ist auf der
              Blockchain nachvollziehbar.
            </p>
          </div>
          <nav className="footer-col" aria-label="Shop">
            <span>Shop</span>
            <Link to="/">Alle Produkte</Link>
            <Link to="/?type=service">Dienstleistungen</Link>
            <Link to="/so-funktionierts">So funktioniert’s</Link>
          </nav>
          <nav className="footer-col" aria-label="Rechtliches">
            <span>Rechtliches</span>
            <Link to="/rechtliches#impressum">Impressum</Link>
            <Link to="/rechtliches#datenschutz">Datenschutz</Link>
            <Link to="/rechtliches#bedingungen">Bedingungen</Link>
            <Link to="/rechtliches#risiken">Risikohinweis</Link>
          </nav>
          {social.x && (
            <div className="footer-col">
              <span>Folgen</span>
              <a href={social.x} target="_blank" rel="noopener noreferrer">
                X
              </a>
            </div>
          )}
        </div>
        <div className="container footer-base">
          <span>© {new Date().getFullYear()} CardanoMix</span>
          <span>
            Bezahlung in {(config?.paymentAssets ?? [{ ticker: "ADA" }]).map((asset) => asset.ticker).join(" · ")} ·
            Cardano {config?.network === "preprod" ? "Preprod" : "Mainnet"}
          </span>
        </div>
      </footer>
    </div>
  );
}
