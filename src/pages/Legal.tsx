import { api } from "../api";
import { ErrorNotice, Spinner } from "../components/Ui";
import { useDocumentTitle, useLoad } from "../hooks";

export function LegalPage() {
  useDocumentTitle("Impressum und Datenschutz");
  const config = useLoad(() => api.config(), []);
  const imprint = config.data?.imprint;
  return (
    <section className="container section narrow">
      <h1>Impressum</h1>
      {config.loading && <Spinner />}
      {config.error != null && <ErrorNotice error={config.error} onRetry={config.reload} />}
      {imprint && !config.data?.imprintComplete && (
        <p className="notice notice-warn">Die Anbieterkennzeichnung ist noch nicht vollständig hinterlegt (IMPRINT_NAME, IMPRINT_STREET, IMPRINT_CITY, IMPRINT_EMAIL).</p>
      )}
      {imprint && (
        <address>
          {imprint.name && <>{imprint.name}<br /></>}
          {imprint.street && <>{imprint.street}<br /></>}
          {(imprint.postalCode || imprint.city) && <>{imprint.postalCode} {imprint.city}<br /></>}
          {imprint.country && <>{imprint.country}<br /></>}
          {imprint.email && <a href={`mailto:${imprint.email}`}>{imprint.email}</a>}
          {imprint.phone && <><br />{imprint.phone}</>}
          {imprint.register && <><br />{imprint.register}</>}
        </address>
      )}
      <h2>Datenschutz</h2>
      <p>Die Anmeldung läuft über eine Wallet-Signatur (CIP-30/CIP-8). Gespeichert werden die Stake-Adresse, eine Empfangsadresse, ein Anzeigename und die Sitzung. Eine Bestellung speichert die Lieferadresse, die E-Mail und den Zahlungsstatus. Es gibt kein Kundenkonto mit Passwort.</p>
      <p>Zahlungen stehen öffentlich auf der Cardano-Blockchain. Der Shop nimmt keine Kartenzahlung entgegen und speichert keine Kartendaten.</p>
      <p>Besucherstatistik ist aus. Sie startet nur, wenn PLAUSIBLE_DOMAIN gesetzt ist, und dann ohne Cookies im Plausible-Stil.</p>
      <p>Bilder von Produkten liegen auf dem Server des Shops. Hochgeladene Dateien werden neu als WebP kodiert, damit Metadaten der Kamera nicht mit ausgeliefert werden.</p>
    </section>
  );
}
