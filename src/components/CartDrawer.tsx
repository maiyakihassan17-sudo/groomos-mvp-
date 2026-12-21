import React, { useState } from 'react';
import {
  Check,
  Copy,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { CartItem, ProductItem } from '../types/groomos';
import { formatNaira } from '../utils/groomLogic';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  products: ProductItem[];
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

const RETAIL_VIRTUAL_ACCOUNT = '8094551204';

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  onClose,
  cart,
  products,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onNotify,
}) => {
  const [orderDone, setOrderDone] = useState<{
    orderRef: string;
    totalNgn: number;
    address: string;
  } | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState('Wuse II, Abuja');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const lineItems = cart
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      return { product, quantity: item.quantity };
    })
    .filter((entry): entry is { product: ProductItem; quantity: number } => entry !== null);

  const subtotalNgn = lineItems.reduce(
    (sum, item) => sum + item.product.priceNgn * item.quantity,
    0
  );
  const deliveryNgn = subtotalNgn === 0 || subtotalNgn >= 50000 ? 0 : 1500;
  const totalNgn = subtotalNgn + deliveryNgn;

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(RETAIL_VIRTUAL_ACCOUNT);
    } catch {
      // Ignore clipboard permissions
    }
    setCopied(true);
    onNotify(`Copied Monnify account ${RETAIL_VIRTUAL_ACCOUNT}`, 'obsidian');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCheckout = () => {
    if (lineItems.length === 0) return;
    const ref = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
    setOrderDone({
      orderRef: ref,
      totalNgn,
      address: deliveryAddress.trim() || 'Abuja Same-Day Dispatch',
    });
    onClearCart();
    onNotify(`Order ${ref} confirmed · Same-day Abuja dispatch queued`, 'emerald');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Shopping bag"
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E4E4E7] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#09090B]">
              Your GroomOS Bag
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setOrderDone(null);
              onClose();
            }}
            aria-label="Close shopping bag"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {orderDone ? (
            <div className="rounded-xl border border-[#059669]/30 bg-[#059669]/5 p-5 space-y-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
                <Check className="h-4 w-4" aria-hidden="true" />
                Monnify Transfer Confirmed
              </div>
              <h3 className="text-lg font-bold text-[#09090B] font-mono tabular-nums">
                {orderDone.orderRef}
              </h3>
              <p className="text-sm text-[#09090B]">
                Total Settled:{' '}
                <strong className="tabular-nums">{formatNaira(orderDone.totalNgn)}</strong>
              </p>
              <p className="text-xs text-[#71717A]">
                Same-day Abuja courier assigned for: <strong className="text-[#09090B]">{orderDone.address}</strong>.
              </p>
              <button
                type="button"
                onClick={() => {
                  setOrderDone(null);
                  onClose();
                }}
                className="mt-2 w-full min-h-[44px] rounded-lg bg-[#09090B] py-2.5 text-xs font-medium text-white hover:bg-[#27272A]"
              >
                Continue Browsing
              </button>
            </div>
          ) : lineItems.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center text-center">
              <ShoppingBag className="h-8 w-8 text-[#D4D4D8]" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-[#09090B]">Your bag is empty</p>
              <p className="mt-1 text-xs text-[#71717A]">
                Add human hair wigs, pre-stretched attachments, or beard grooming kits from the Shop.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {lineItems.map(({ product, quantity }) => (
                <div
                  key={product.id}
                  className="flex items-start justify-between gap-3 border-b border-[#E4E4E7] pb-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#71717A]">{product.brand}</p>
                    <h3 className="text-sm font-semibold text-[#09090B] leading-snug">
                      {product.name}
                    </h3>
                    <p className="mt-1 text-sm font-medium text-[#09090B] tabular-nums">
                      {formatNaira(product.priceNgn * quantity)}
                    </p>

                    <div className="mt-2.5 flex items-center gap-2">
                      <div className="inline-flex items-center rounded-lg border border-[#E4E4E7]">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, -1)}
                          aria-label={`Decrease quantity of ${product.name}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center text-[#09090B] hover:bg-[#F4F4F5]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="px-2.5 text-xs font-semibold tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, 1)}
                          aria-label={`Increase quantity of ${product.name}`}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center text-[#09090B] hover:bg-[#F4F4F5]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveItem(product.id)}
                        aria-label={`Remove ${product.name} from bag`}
                        className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}

              {/* Delivery District */}
              <div className="pt-2">
                <label
                  htmlFor="cart-delivery-address"
                  className="block text-xs font-semibold text-[#09090B]"
                >
                  Abuja Dispatch District / Street
                </label>
                <input
                  id="cart-delivery-address"
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  className="mt-1.5 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-sm text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Monnify Account Box */}
              <div className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-3.5">
                <div className="flex items-center justify-between text-xs text-[#71717A]">
                  <span>Monnify Retail Virtual Account</span>
                  <span>Moniepoint MFB</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#09090B] tabular-nums">
                    {RETAIL_VIRTUAL_ACCOUNT}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                  >
                    {copied ? <Check className="h-3 w-3 text-[#059669]" /> : <Copy className="h-3 w-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Totals & Checkout */}
        {lineItems.length > 0 && !orderDone && (
          <div className="border-t border-[#E4E4E7] bg-[#FAFAFA] p-5 space-y-3">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-[#71717A]">
                <span>Subtotal</span>
                <span className="font-medium text-[#09090B] tabular-nums">
                  {formatNaira(subtotalNgn)}
                </span>
              </div>
              <div className="flex justify-between text-[#71717A]">
                <span>Abuja Same-Day Delivery</span>
                <span className="font-medium text-[#09090B] tabular-nums">
                  {deliveryNgn === 0 ? 'Free' : formatNaira(deliveryNgn)}
                </span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-[#E4E4E7] text-sm font-bold text-[#09090B]">
                <span>Total</span>
                <span className="tabular-nums">{formatNaira(totalNgn)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCheckout}
              className="w-full min-h-[46px] rounded-lg bg-[#09090B] py-2.5 text-sm font-semibold text-white hover:bg-[#27272A] transition-colors"
            >
              Confirm Monnify Checkout
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
