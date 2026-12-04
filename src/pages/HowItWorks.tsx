import { useDocumentTitle } from "../hooks";

export function HowItWorksPage() {
  useDocumentTitle("So funktioniert's");
  return (
    <section className="container section narrow">
      <h1>So funktioniert die Zahlung</h1>
      <p>Preise stehen in Euro. An der Kasse rechnet der Shop den Betrag in ADA, NIGHT oder USDR um und friert Menge, Asset-ID und Kurs für 15 Minuten ein.</p>
      <ol>
        <li>Du legst Größe und Farbe in den Warenkorb und gibst eine Lieferadresse in der EU an.</li>
        <li>Der Server baut die Transaktion. Sie zahlt genau den eingefrorenen Betrag an die Shop-Adresse, Wechselgeld geht an deine Wallet zurück.</li>
        <li>Deine Wallet signiert. Der Shop verwahrt keine Schlüssel und kein Guthaben.</li>
        <li>Nach zehn Bestätigungen gilt die Bestellung als bezahlt. Versand und Tracking setzt der Shop danach.</li>
      </ol>
      <p>USDR ist nur aktiv, wenn Policy-ID und Nachkommastellen in der Konfiguration gesetzt und gegen die Token-Registry geprüft sind. Eine andere Asset-ID wird nicht als Zahlung angenommen.</p>
      <p>Eine Blockchain-Zahlung beweist keine Lieferung. Bezahlt, versandt und abgeschlossen sind getrennte Zustände.</p>
    </section>
  );
}
