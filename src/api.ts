import type { ConfigResponse, Me, PricesResponse } from "../shared/types";
import type { PaymentPreview, Product, QuoteLine, ShippingAddress, ShippingRate, ShopOrder } from "../shared/shop";
import type { PaymentAssetId } from "../shared/payment-assets";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(method: string, path: string, body?: unknown, headers?: HeadersInit): Promise<T> {
  let response: Response;
  try {
    const init: RequestInit = { method, credentials: "same-origin", headers: { accept: "application/json", ...headers } };
    if (body instanceof Uint8Array) {
      const copy = new Uint8Array(body.byteLength);
      copy.set(body);
      init.body = copy;
    } else if (body !== undefined) {
      (init.headers as Record<string, string>)["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "network", "Keine Verbindung zum Server. Bitte Internetverbindung prüfen.");
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = data as { error?: string; code?: string } | null;
    throw new ApiError(response.status, error?.code ?? "error", error?.error ?? `Fehler ${response.status}`);
  }
  return data as T;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unbekannter Fehler.";
}

export interface CheckoutBody {
  paymentAsset: PaymentAssetId;
  items: { variantId: string; qty: number }[];
  shipping: ShippingAddress;
}

export const api = {
  config: () => request<ConfigResponse>("GET", "/api/config"),
  prices: () => request<PricesResponse>("GET", "/api/prices"),
  health: () => request<{ ok: boolean; database: boolean; login: boolean; shopAddress: boolean }>("GET", "/api/health"),
  products: (collection?: string) =>
    request<{ products: Product[] }>("GET", `/api/products${collection ? `?collection=${collection}` : ""}`),
  product: (slug: string) => request<{ product: Product }>("GET", `/api/products/${slug}`),
  shipping: () => request<{ rates: ShippingRate[] }>("GET", "/api/shipping"),
  quotes: (eurCents: number) => request<{ quotes: QuoteLine[] }>("GET", `/api/quotes?eurCents=${eurCents}`),
  challenge: () => request<{ nonce: string; message: string }>("GET", "/api/auth/challenge"),
  login: (body: { nonce: string; signature: string; key: string; receiveAddress?: string }) =>
    request<{ user: Me }>("POST", "/api/auth/login", body),
  logout: () => request<{ ok: boolean }>("POST", "/api/auth/logout", {}),
  me: () => request<{ user: Me }>("GET", "/api/me"),
  checkout: (body: CheckoutBody) => request<{ order: ShopOrder }>("POST", "/api/checkout", body),
  orders: () => request<{ orders: ShopOrder[] }>("GET", "/api/orders"),
  order: (id: string) => request<{ order: ShopOrder }>("GET", `/api/orders/${id}`),
  cancelOrder: (id: string) => request<{ order: ShopOrder }>("POST", `/api/orders/${id}/cancel`, {}),
  paymentTx: (id: string, body: { utxos: string[]; changeAddress: string }) =>
    request<PaymentPreview>("POST", `/api/orders/${id}/payment-tx`, body),
  submitPayment: (id: string, body: { txHash: string; witnessSet: string }) =>
    request<{ txHash: string }>("POST", `/api/orders/${id}/payment`, body),
  checkOrder: (id: string) => request<{ order: ShopOrder }>("POST", `/api/orders/${id}/check`, {}),
  adminProducts: () => request<{ products: Product[] }>("GET", "/api/admin/products"),
  createProduct: (body: unknown) => request<{ product: Product }>("POST", "/api/admin/products", body),
  updateProduct: (id: string, body: unknown) => request<{ product: Product }>("PUT", `/api/admin/products/${id}`, body),
  addVariant: (id: string, body: unknown) => request<{ product: Product }>("POST", `/api/admin/products/${id}/variants`, body),
  updateVariant: (id: string, body: unknown) => request<{ product: Product }>("PATCH", `/api/admin/variants/${id}`, body),
  uploadImage: (id: string, bytes: Uint8Array, type: string) =>
    request<{ product: Product }>("POST", `/api/admin/products/${id}/images`, bytes, { "content-type": type }),
  adminOrders: () => request<{ orders: ShopOrder[] }>("GET", "/api/admin/orders"),
  updateOrder: (id: string, body: { status?: string; trackingUrl?: string | null; trackingCarrier?: string | null }) =>
    request<{ order: ShopOrder }>("PATCH", `/api/admin/orders/${id}`, body),
  saveShipping: (body: ShippingRate) => request<{ rates: ShippingRate[] }>("PUT", "/api/admin/shipping", body),
};
