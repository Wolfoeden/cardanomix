import { BrowserRouter, Link, Route, Routes } from "react-router";
import { AuthProvider } from "./auth";
import { CartProvider } from "./cart";
import { Layout } from "./components/Layout";
import { useDocumentTitle } from "./hooks";
import { AccountPage } from "./pages/Account";
import { AdminPage } from "./pages/Admin";
import { CartPage } from "./pages/Cart";
import { CheckoutPage } from "./pages/Checkout";
import { CollectionPage } from "./pages/Collection";
import { HomePage } from "./pages/Home";
import { HowItWorksPage } from "./pages/HowItWorks";
import { LegalPage } from "./pages/Legal";
import { OrderPage } from "./pages/Order";
import { ProductPage } from "./pages/Product";

function NotFoundPage() {
  useDocumentTitle("Nicht gefunden");
  return (
    <div className="container section narrow">
      <h1>Seite nicht gefunden</h1>
      <p className="muted">Diese Seite gibt es nicht.</p>
      <Link to="/" className="btn btn-primary">Zum Shop</Link>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <CartProvider>
          <Layout>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/cardano" element={<CollectionPage collection="cardano" />} />
              <Route path="/midnight" element={<CollectionPage collection="midnight" />} />
              <Route path="/produkt/:slug" element={<ProductPage />} />
              <Route path="/warenkorb" element={<CartPage />} />
              <Route path="/kasse" element={<CheckoutPage />} />
              <Route path="/bestellung/:id" element={<OrderPage />} />
              <Route path="/konto" element={<AccountPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/so-funktionierts" element={<HowItWorksPage />} />
              <Route path="/rechtliches" element={<LegalPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Layout>
        </CartProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
