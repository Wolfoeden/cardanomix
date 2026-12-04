import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

const KEY = "cmx-cart";

export interface CartItem {
  variantId: string;
  qty: number;
  title: string;
  size: string;
  color: string;
  priceEurCents: number;
  slug: string;
  image: string | null;
}

interface CartState {
  items: CartItem[];
  count: number;
  goodsEurCents: number;
  add: (item: CartItem) => void;
  setQty: (variantId: string, qty: number) => void;
  remove: (variantId: string) => void;
  clear: () => void;
}

const CartContext = createContext<CartState | null>(null);

function load(): CartItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]") as CartItem[];
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.variantId === "string") : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(load);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(items));
  }, [items]);
  const value = useMemo<CartState>(() => {
    const add = (item: CartItem) => {
      setItems((current) => {
        const existing = current.find((line) => line.variantId === item.variantId);
        if (!existing) return [...current, item];
        return current.map((line) => (line.variantId === item.variantId ? { ...line, qty: Math.min(20, line.qty + item.qty) } : line));
      });
    };
    return {
      items,
      count: items.reduce((sum, item) => sum + item.qty, 0),
      goodsEurCents: items.reduce((sum, item) => sum + item.priceEurCents * item.qty, 0),
      add,
      setQty: (variantId, qty) => {
        setItems((current) => (qty <= 0 ? current.filter((item) => item.variantId !== variantId) : current.map((item) => (item.variantId === variantId ? { ...item, qty } : item))));
      },
      remove: (variantId) => setItems((current) => current.filter((item) => item.variantId !== variantId)),
      clear: () => setItems([]),
    };
  }, [items]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart außerhalb des CartProvider");
  return value;
}
