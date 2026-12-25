import { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  CreditCard,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { DishVisual } from '../../components/BrandMark';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { ComboItemsList } from '../../components/ComboItemsList';
import { Modal } from '../../components/Modal';
import type { Bill, DiningTable, MenuItem, Order, OrderType, PaymentMode } from '../../shared/types';

interface PosCartLine {
  menuItem: MenuItem;
  qty: number;
}

export default function VendorPosPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, tables, orders, bills, menuItems, reload, ensureModules, isModuleReady } =
    useVendorWorkspace();

  // Lazy-load POS collections beyond the initial orders+tables pack.
  useEffect(() => {
    void ensureModules('bills', 'menu');
  }, [ensureModules]);

  const [tab, setTab] = useState<'tables' | 'walkin' | 'pending' | 'bills'>('tables');
  const [selectedTable, setSelectedTable] = useState<DiningTable | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('upi');
  const [splitCash, setSplitCash] = useState(0);
  const [splitUpi, setSplitUpi] = useState(0);
  const [splitCard, setSplitCard] = useState(0);
  const [settling, setSettling] = useState(false);

  // Quick POS state (Dine-In / Takeaway / Delivery)
  const [walkinOrderType, setWalkinOrderType] = useState<OrderType>('dine_in');
  const [walkinSearch, setWalkinSearch] = useState('');
  const [walkinTableId, setWalkinTableId] = useState<string>('');
  const [walkinDeliveryAddress, setWalkinDeliveryAddress] = useState('');
  const [walkinCustomer, setWalkinCustomer] = useState('Walk-in Guest');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [posCart, setPosCart] = useState<PosCartLine[]>([]);
  const [walkinDiscount, setWalkinDiscount] = useState(0);
  const [pendingPayModes, setPendingPayModes] = useState<Record<string, PaymentMode>>({});
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);

  // Receipt Preview Modal
  const [activeReceipt, setActiveReceipt] = useState<Bill | null>(null);
  const [error, setError] = useState('');

  // Settled receipts: search, filters, selection & delete
  const [billSearch, setBillSearch] = useState('');
  const [billPayFilter, setBillPayFilter] = useState<'all' | PaymentMode>('all');
  const [selectedBillIds, setSelectedBillIds] = useState<string[]>([]);
  const [deletingBills, setDeletingBills] = useState(false);
  const [billDeleteConfirm, setBillDeleteConfirm] = useState<{ ids: string[]; label: string } | null>(null);

  if (!vendor) return null;
  if (!isModuleReady('bills') || !isModuleReady('menu')) {
    return (
      <VendorLayout moduleKey="pos_billing" title="POS Billing">
        <div className="flex items-center justify-center py-24">
          <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
        </div>
      </VendorLayout>
    );
  }
  const cur = vendor.settings.currencySymbol;
  const canPosCreate = can('pos', 'create');
  const canPosEdit = can('pos', 'edit');
  const canDeleteBills = can('pos', 'delete');

  const filteredBills = bills.filter((b) => {
    if (billPayFilter !== 'all' && b.paymentMode !== billPayFilter) return false;
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return [b.billNumber, b.customerName, b.customerPhone, b.tableNumber, b.paymentTransactionId, b.paymentMode]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const allFilteredBillsSelected =
    filteredBills.length > 0 && filteredBills.every((b) => selectedBillIds.includes(b.id));

  const toggleBillSelection = (id: string) => {
    setSelectedBillIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllBills = () => {
    setSelectedBillIds(allFilteredBillsSelected ? [] : filteredBills.map((b) => b.id));
  };

  const handleDeleteBills = async () => {
    if (!billDeleteConfirm) return;
    setDeletingBills(true);
    setError('');
    try {
      await apiFetch('/api/vendor/pos/bills', {
        method: 'DELETE',
        body: JSON.stringify({ billIds: billDeleteConfirm.ids }),
      });
      const removed = new Set(billDeleteConfirm.ids);
      setSelectedBillIds((prev) => prev.filter((id) => !removed.has(id)));
      setBillDeleteConfirm(null);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeletingBills(false);
    }
  };

  const getUnpaidOrdersForTable = (tableId: string) =>
    orders.filter(
      (o) => o.tableId === tableId && o.paymentStatus !== 'paid' && o.status !== 'cancelled'
    );

  const openTablePanel = (table: DiningTable) => {
    setSelectedTable(table);
    const unpaid = getUnpaidOrdersForTable(table.id);
    setSelectedOrderIds(unpaid.map((o) => o.id));
    setDiscountAmount(0);
    setError('');
  };

  const selectedOrders = selectedTable
    ? getUnpaidOrdersForTable(selectedTable.id).filter((o) => selectedOrderIds.includes(o.id))
    : [];

  const mergedSubtotal = selectedOrders.reduce((s, o) => s + o.subtotal, 0);
  const mergedTaxable = Math.max(0, mergedSubtotal - discountAmount);
  const mergedTax = Number(((mergedTaxable * vendor.settings.taxPercentage) / 100).toFixed(2));
  const mergedTotal = Number((mergedTaxable + mergedTax).toFixed(2));

  const handleSettleTable = async () => {
    if (!selectedTable || selectedOrderIds.length === 0) return;
    setError('');
    if (paymentMode === 'split') {
      const sum = Number((splitCash + splitUpi + splitCard).toFixed(2));
      if (Math.abs(sum - mergedTotal) > 1) {
        setError(`Split amounts (${cur}${sum}) must equal bill total (${cur}${mergedTotal.toFixed(2)}).`);
        return;
      }
    }
    setSettling(true);
    try {
      const data = await apiFetch<{ bill: Bill }>('/api/vendor/pos/settle', {
        method: 'POST',
        body: JSON.stringify({
          tableId: selectedTable.id,
          orderIds: selectedOrderIds,
          discountAmount,
          paymentMode,
          splitDetails:
            paymentMode === 'split'
              ? { cash: splitCash, upi: splitUpi, card: splitCard }
              : undefined,
        }),
      });
      setActiveReceipt(data.bill);
      setSelectedTable(null);
      setSelectedOrderIds([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSettling(false);
    }
  };

  const addPosItem = (dish: MenuItem) => {
    setPosCart((prev) => {
      const idx = prev.findIndex((p) => p.menuItem.id === dish.id);
      if (idx >= 0) {
        return prev.map((p, i) => (i === idx ? { ...p, qty: p.qty + 1 } : p));
      }
      return [...prev, { menuItem: dish, qty: 1 }];
    });
  };

  const walkinSubtotal = posCart.reduce((s, l) => s + (l.menuItem.price ?? 0) * l.qty, 0);
  const walkinTaxable = Math.max(0, walkinSubtotal - walkinDiscount);
  const walkinTax = Number(((walkinTaxable * vendor.settings.taxPercentage) / 100).toFixed(2));
  const otConfig = vendor.settings.orderTypes;
  const walkinDeliveryFee =
    walkinOrderType === 'delivery' && otConfig
      ? otConfig.freeDeliveryAbove > 0 && walkinSubtotal >= otConfig.freeDeliveryAbove
        ? 0
        : otConfig.deliveryFee
      : 0;
  const walkinTotal = Number((walkinTaxable + walkinTax + walkinDeliveryFee).toFixed(2));

  const submitWalkinOrder = async (settleImmediately: boolean) => {
    if (posCart.length === 0) return;
    if (walkinOrderType === 'delivery' && !walkinDeliveryAddress.trim()) {
      setError('Please enter a delivery address.');
      return;
    }
    setSettling(true);
    setError('');
    try {
      const data = await apiFetch<{ bill: Bill | null }>('/api/vendor/pos/orders', {
        method: 'POST',
        body: JSON.stringify({
          orderType: walkinOrderType,
          tableId: walkinOrderType === 'dine_in' ? walkinTableId || undefined : undefined,
          deliveryAddress: walkinOrderType === 'delivery' ? walkinDeliveryAddress.trim() : undefined,
          customerName: walkinCustomer,
          customerPhone: walkinPhone || undefined,
          items: posCart.map((l) => ({ menuItemId: l.menuItem.id, qty: l.qty })),
          discountAmount: walkinDiscount,
          settleImmediately,
          paymentMode,
        }),
      });
      setPosCart([]);
      setWalkinDiscount(0);
      setWalkinDeliveryAddress('');
      if (data.bill) {
        setActiveReceipt(data.bill);
      } else {
        setTab('pending');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSettling(false);
    }
  };

  const filteredMenu = menuItems.filter(
    (m) =>
      // Combo-only components are never sold standalone — not even at POS.
      (m.availabilityType || 'common') !== 'combo_only' &&
      (!walkinSearch.trim() || m.name.toLowerCase().includes(walkinSearch.trim().toLowerCase()))
  );

  const pendingPosOrders = orders.filter(
    (o) => o.source !== 'qr' && o.paymentStatus !== 'paid' && o.status !== 'cancelled'
  );

  const handleSettlePendingOrder = async (order: Order) => {
    const pm = pendingPayModes[order.id] || 'cash';
    setSettlingOrderId(order.id);
    setError('');
    try {
      const data = await apiFetch<{ bill: Bill }>('/api/vendor/pos/settle', {
        method: 'POST',
        body: JSON.stringify({
          orderIds: [order.id],
          discountAmount: 0,
          paymentMode: pm,
        }),
      });
      setActiveReceipt(data.bill);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSettlingOrderId(null);
    }
  };

  return (
    <VendorLayout moduleKey="pos_billing" title="POS Billing & Tables">
      <div className="space-y-6">
        {/* Top Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {[
              { key: 'tables', label: 'Table Grid & Bill Merge' },
              { key: 'walkin', label: 'Quick POS (Dine-In / Takeaway / Delivery)' },
              { key: 'pending', label: `Pending Unpaid (${pendingPosOrders.length})` },
              { key: 'bills', label: `Settled Receipts (${bills.length})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key as typeof tab)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  tab === t.key ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* TAB 1: TABLE GRID & MERGE BILLING */}
        {tab === 'tables' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className={selectedTable ? 'lg:col-span-7' : 'lg:col-span-12'}>
              <div className="grid sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                {tables.map((tbl) => {
                  const unpaid = getUnpaidOrdersForTable(tbl.id);
                  const runningTotal = unpaid.reduce((s, o) => s + o.total, 0);
                  const isOccupied = unpaid.length > 0 || tbl.status === 'occupied';
                  const isSelected = selectedTable?.id === tbl.id;

                  return (
                    <button
                      key={tbl.id}
                      type="button"
                      onClick={() => openTablePanel(tbl)}
                      className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/15'
                          : isOccupied
                            ? 'border-amber-300 bg-amber-50/40 hover:border-amber-400'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-lg font-bold text-slate-950">
                          {tbl.number}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                            isOccupied
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isOccupied ? 'Occupied' : 'Vacant'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 truncate">
                        {tbl.label} · {tbl.zone}
                      </p>
                      <div className="mt-4 pt-3 border-t border-slate-200/70 flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          {unpaid.length} open {unpaid.length === 1 ? 'order' : 'orders'}
                        </span>
                        <span className="font-mono font-bold text-slate-950 tabular-nums">
                          {cur}
                          {runningTotal.toFixed(0)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedTable && (
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-950">
                      Table {selectedTable.number} Running Bill
                    </h2>
                    <p className="text-xs text-slate-500">
                      Select one or multiple QR orders to merge into a single invoice
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTable(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {getUnpaidOrdersForTable(selectedTable.id).length === 0 ? (
                  <div className="py-6 text-center space-y-3">
                    <p className="text-sm text-slate-500">This table is currently vacant.</p>
                    {canPosCreate && (
                    <button
                      type="button"
                      onClick={() => {
                        setWalkinTableId(selectedTable.id);
                        setTab('walkin');
                      }}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                    >
                      Ring Up Order for {selectedTable.number}
                    </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="space-y-2 max-h-56 overflow-y-auto">
                      {getUnpaidOrdersForTable(selectedTable.id).map((ord) => {
                        const checked = selectedOrderIds.includes(ord.id);
                        return (
                          <label
                            key={ord.id}
                            className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedOrderIds((prev) =>
                                  e.target.checked
                                    ? [...prev, ord.id]
                                    : prev.filter((id) => id !== ord.id)
                                );
                              }}
                              className="mt-0.5 w-4 h-4 accent-slate-900"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between text-xs font-semibold text-slate-900">
                                <span className="font-mono">{ord.orderNumber}</span>
                                <span className="font-mono tabular-nums">
                                  {cur}
                                  {ord.subtotal.toFixed(2)}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 truncate">
                                {ord.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    <div className="space-y-2.5 pt-3 border-t border-slate-200 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Merged Subtotal</span>
                        <span className="font-mono font-medium tabular-nums">
                          {cur}
                          {mergedSubtotal.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-600">Discount ({cur})</span>
                        <input
                          type="number"
                          min={0}
                          max={mergedSubtotal}
                          value={discountAmount}
                          onChange={(e) => setDiscountAmount(Math.max(0, Number(e.target.value) || 0))}
                          className="w-24 px-2.5 py-1 rounded border border-slate-300 text-right font-mono text-sm"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Tax ({vendor.settings.taxPercentage}%)</span>
                        <span className="font-mono tabular-nums">
                          {cur}
                          {mergedTax.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-base font-bold text-slate-950 pt-2 border-t border-slate-200">
                        <span>Payable Total</span>
                        <span className="font-mono tabular-nums">
                          {cur}
                          {mergedTotal.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-slate-700">Payment Mode</p>
                      <div className="grid grid-cols-4 gap-2">
                        {(['upi', 'card', 'cash', 'split'] as const).map((pm) => (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => setPaymentMode(pm)}
                            className={`py-2 rounded-lg border text-xs font-semibold uppercase cursor-pointer ${
                              paymentMode === pm
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-300'
                            }`}
                          >
                            {pm}
                          </button>
                        ))}
                      </div>

                      {paymentMode === 'split' && (
                        <div className="grid grid-cols-3 gap-2 pt-2">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Cash</label>
                            <input
                              type="number"
                              min={0}
                              value={splitCash}
                              onChange={(e) => setSplitCash(Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">UPI</label>
                            <input
                              type="number"
                              min={0}
                              value={splitUpi}
                              onChange={(e) => setSplitUpi(Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Card</label>
                            <input
                              type="number"
                              min={0}
                              value={splitCard}
                              onChange={(e) => setSplitCard(Number(e.target.value) || 0)}
                              className="w-full px-2 py-1.5 rounded border border-slate-300 text-xs font-mono"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={settling || selectedOrderIds.length === 0 || !canPosEdit}
                      onClick={handleSettleTable}
                      className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                      style={{ backgroundColor: vendor.settings.primaryColor }}
                    >
                      <CreditCard className="w-4 h-4" />
                      {settling ? 'Settling...' : `Settle & Generate Receipt (${cur}${mergedTotal.toFixed(2)})`}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: QUICK WALK-IN POS */}
        {tab === 'walkin' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="sticky top-20 z-10 bg-[#F6F7F9] pb-1">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={walkinSearch}
                    onChange={(e) => setWalkinSearch(e.target.value)}
                    placeholder="Search menu items for quick billing..."
                    className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {filteredMenu.map((dish) => (
                  <button
                    key={dish.id}
                    type="button"
                    disabled={!dish.available || !canPosCreate}
                    onClick={() => addPosItem(dish)}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-3 ${
                      dish.available
                        ? 'border-slate-200 bg-white hover:border-slate-400'
                        : 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 shrink-0">
                      <DishVisual
                        name={dish.name}
                        imageUrl={dish.imageUrl}
                        category={dish.category}
                        accentColor={vendor.settings.primaryColor}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">{dish.name}</p>
                      <p className="text-xs text-slate-500">{dish.category}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                        {cur}
                        {dish.price}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          dish.available
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {dish.available ? 'Available' : 'Sold Out'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
              <h2 className="font-display text-lg font-bold text-slate-950">POS Order Ticket</h2>

              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
                {(
                  [
                    { key: 'dine_in', label: 'Dine-In' },
                    { key: 'takeaway', label: 'Takeaway' },
                    { key: 'delivery', label: 'Delivery' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    onClick={() => setWalkinOrderType(mode.key)}
                    className={`py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      walkinOrderType === mode.key
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                {walkinOrderType === 'dine_in' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Assign Table</label>
                    <select
                      value={walkinTableId}
                      onChange={(e) => setWalkinTableId(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="">Counter / Any</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.number} — {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className={walkinOrderType === 'dine_in' ? '' : 'col-span-2'}>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Customer Name</label>
                  <input
                    type="text"
                    value={walkinCustomer}
                    onChange={(e) => setWalkinCustomer(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                {walkinOrderType === 'delivery' && (
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">Delivery Address *</label>
                    <input
                      type="text"
                      value={walkinDeliveryAddress}
                      onChange={(e) => setWalkinDeliveryAddress(e.target.value)}
                      placeholder="Flat/House No, Street, Landmark"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                )}
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Phone (Optional for CRM/Alerts)</label>
                  <input
                    type="text"
                    value={walkinPhone}
                    onChange={(e) => setWalkinPhone(e.target.value)}
                    placeholder="+91 ..."
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2 max-h-60 overflow-y-auto">
                {posCart.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">Tap menu items on the left to build ticket.</p>
                ) : (
                  posCart.map((line) => (
                    <div key={line.menuItem.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate font-medium text-slate-900">{line.menuItem.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPosCart((prev) =>
                              prev
                                .map((p) =>
                                  p.menuItem.id === line.menuItem.id ? { ...p, qty: p.qty - 1 } : p
                                )
                                .filter((p) => p.qty > 0)
                            )
                          }
                          className="p-1 rounded border border-slate-200 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-mono text-xs w-5 text-center">{line.qty}</span>
                        <button
                          type="button"
                          onClick={() => addPosItem(line.menuItem)}
                          className="p-1 rounded border border-slate-200 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPosCart((prev) => prev.filter((p) => p.menuItem.id !== line.menuItem.id))
                          }
                          className="p-1 text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {posCart.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-mono">{cur}{walkinSubtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span>Discount ({cur})</span>
                    <input
                      type="number"
                      min={0}
                      max={walkinSubtotal}
                      value={walkinDiscount}
                      onChange={(e) => setWalkinDiscount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 px-2 py-1 border border-slate-300 rounded text-right font-mono"
                    />
                  </div>
                  <div className="flex justify-between">
                    <span>Tax ({vendor.settings.taxPercentage}%)</span>
                    <span className="font-mono">{cur}{walkinTax.toFixed(2)}</span>
                  </div>
                  {walkinOrderType === 'delivery' && (
                    <div className="flex justify-between">
                      <span>Delivery Fee</span>
                      <span className="font-mono">
                        {walkinDeliveryFee === 0 ? 'Free' : `${cur}${walkinDeliveryFee.toFixed(2)}`}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold text-slate-950 pt-1">
                    <span>Total</span>
                    <span className="font-mono">{cur}{walkinTotal.toFixed(2)}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2">
                    {(['cash', 'upi', 'card'] as const).map((pm) => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMode(pm)}
                        className={`py-1.5 rounded border text-xs font-semibold uppercase cursor-pointer ${
                          paymentMode === pm ? 'bg-slate-900 text-white border-slate-900' : 'border-slate-300'
                        }`}
                      >
                        {pm}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      disabled={settling || !canPosCreate}
                      onClick={() => submitWalkinOrder(false)}
                      className="py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 hover:bg-slate-50 cursor-pointer"
                    >
                      Send to KOT (Unpaid)
                    </button>
                    <button
                      type="button"
                      disabled={settling || !canPosCreate}
                      onClick={() => submitWalkinOrder(true)}
                      className="py-2.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: vendor.settings.primaryColor }}
                    >
                      Settle &amp; Print Bill
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Pending Unpaid POS Orders — settle moves them to Settled Receipts */}
        {tab === 'pending' && (
          <div className="bg-white border border-amber-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">
                Pending Unpaid Orders ({pendingPosOrders.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Quick POS orders sent to KOT without payment. Settle a customer to generate their receipt.
              </p>
            </div>
            {pendingPosOrders.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No unpaid orders. Orders sent to KOT without payment will appear here.
              </p>
            ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {pendingPosOrders.map((ord) => {
                const pm = pendingPayModes[ord.id] || 'cash';
                return (
                  <div
                    key={ord.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-slate-950">{ord.orderNumber}</p>
                        <p className="text-sm font-semibold text-slate-900 truncate">{ord.customerName}</p>
                        {ord.customerPhone && (
                          <p className="font-mono text-[11px] text-slate-500">{ord.customerPhone}</p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                          {cur}
                          {ord.total.toFixed(2)}
                        </p>
                        <p className="text-[10px] text-slate-500 uppercase">
                          {ord.orderType === 'delivery'
                            ? 'Delivery'
                            : ord.orderType === 'takeaway'
                              ? 'Takeaway'
                              : ord.tableNumber
                                ? `Table ${ord.tableNumber}`
                                : 'Dine-In'}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 truncate">
                      {ord.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                    </p>
                    {ord.orderType === 'delivery' && ord.deliveryAddress && (
                      <p className="text-[11px] text-slate-500 truncate">Deliver to: {ord.deliveryAddress}</p>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <div className="flex items-center gap-1">
                        {(['cash', 'upi', 'card'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              setPendingPayModes((prev) => ({ ...prev, [ord.id]: mode }))
                            }
                            className={`px-2.5 py-1 rounded border text-[10px] font-semibold uppercase cursor-pointer ${
                              pm === mode
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-600 border-slate-300'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={settlingOrderId === ord.id || !canPosEdit}
                        onClick={() => handleSettlePendingOrder(ord)}
                        className="ml-auto px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                        style={{ backgroundColor: vendor.settings.primaryColor }}
                      >
                        {settlingOrderId === ord.id ? 'Settling...' : 'Settle & Receipt'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
        )}

        {/* TAB 4: SETTLED RECEIPTS */}
        {tab === 'bills' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Search & filter toolbar */}
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  placeholder="Search invoice, guest, table, transaction ID..."
                  className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </div>
              <select
                value={billPayFilter}
                onChange={(e) => setBillPayFilter(e.target.value as 'all' | PaymentMode)}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm shrink-0"
              >
                <option value="all">All Payment Modes</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="split">Split</option>
              </select>
              {canDeleteBills && selectedBillIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setBillDeleteConfirm({
                      ids: selectedBillIds,
                      label: `${selectedBillIds.length} selected bill${selectedBillIds.length === 1 ? '' : 's'}`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected ({selectedBillIds.length})
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  {canDeleteBills && (
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allFilteredBillsSelected}
                        onChange={toggleSelectAllBills}
                        className="w-4 h-4 accent-slate-900 cursor-pointer"
                        aria-label="Select all bills"
                      />
                    </th>
                  )}
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Guest &amp; Table</th>
                  <th className="py-3 px-4">Payment Mode</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBills.map((b) => (
                  <tr key={b.id} className={selectedBillIds.includes(b.id) ? 'bg-red-50/40' : undefined}>
                    {canDeleteBills && (
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedBillIds.includes(b.id)}
                          onChange={() => toggleBillSelection(b.id)}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                          aria-label={`Select bill ${b.billNumber}`}
                        />
                      </td>
                    )}
                    <td className="py-3 px-4 font-mono text-xs font-semibold">{b.billNumber}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{b.customerName}</p>
                      <p className="text-xs text-slate-500">
                        {b.tableNumber ? `Table ${b.tableNumber}` : 'Walk-in'} · {new Date(b.createdAt).toLocaleString()}
                      </p>
                    </td>
                    <td className="py-3 px-4 uppercase text-xs font-mono text-slate-700">
                      <p>
                        {b.paymentMode}
                        {b.paymentLast4 ? ` ·••• ${b.paymentLast4}` : ''}
                      </p>
                      {b.paymentTransactionId && (
                        <p className="text-[10px] text-emerald-700 normal-case">{b.paymentTransactionId}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                      {b.vendorSnapshot.currencySymbol}
                      {b.total.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveReceipt(b)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          View / Print
                        </button>
                        {canDeleteBills && (
                          <button
                            type="button"
                            onClick={() =>
                              setBillDeleteConfirm({ ids: [b.id], label: `bill ${b.billNumber}` })
                            }
                            className="p-1.5 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                            aria-label={`Delete bill ${b.billNumber}`}
                            title="Delete bill"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredBills.length === 0 && (
                  <tr>
                    <td colSpan={canDeleteBills ? 6 : 5} className="py-10 text-center text-slate-500">
                      {bills.length === 0 ? 'No bills settled yet.' : 'No bills match your search or filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </div>

      {/* Printable GST Receipt Modal (Always reflects live Vendor Settings) */}
      <AnimatePresence>
      {activeReceipt && (
        <Modal onClose={() => setActiveReceipt(null)} panelClassName="max-w-md overflow-hidden" ariaLabel="GST receipt">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between no-print">
              <span className="font-display font-bold text-sm">Digital GST Receipt</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setActiveReceipt(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 font-mono text-xs text-slate-900 space-y-4">
              <div className="text-center space-y-1 border-b border-dashed border-slate-300 pb-4">
                <p className="font-display text-base font-bold">{vendor.settings.restaurantName}</p>
                <p className="text-[11px] text-slate-600">{vendor.settings.address}</p>
                <p className="text-[11px] text-slate-600">Tel: {vendor.settings.phone}</p>
                <p className="text-[11px] text-slate-600">GSTIN: {vendor.settings.gstin}</p>
              </div>

              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Bill: {activeReceipt.billNumber}</span>
                <span>
                  {activeReceipt.orderType === 'delivery'
                    ? 'Delivery'
                    : activeReceipt.orderType === 'takeaway'
                      ? 'Takeaway'
                      : activeReceipt.tableNumber
                        ? `Table ${activeReceipt.tableNumber}`
                        : 'Dine-In'}
                </span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>Guest: {activeReceipt.customerName}</span>
                <span>{new Date(activeReceipt.createdAt).toLocaleDateString()}</span>
              </div>
              {activeReceipt.deliveryAddress && (
                <p className="text-[11px] text-slate-600">Deliver to: {activeReceipt.deliveryAddress}</p>
              )}

              <div className="border-y border-dashed border-slate-300 py-3 space-y-1.5">
                {activeReceipt.items.map((item, idx) => (
                  <div key={idx}>
                    <div className="flex justify-between gap-2">
                      <span>
                        {item.qty}× {item.name}
                        {item.isCombo ? ' (Combo)' : ''}
                      </span>
                      <span className="tabular-nums">
                        {vendor.settings.currencySymbol}
                        {item.lineTotal.toFixed(2)}
                      </span>
                    </div>
                    {item.isCombo && item.comboItems && item.comboItems.length > 0 && (
                      <div className="pl-4">
                        <ComboItemsList items={item.comboItems} />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>
                    {vendor.settings.currencySymbol}
                    {activeReceipt.subtotal.toFixed(2)}
                  </span>
                </div>
                {activeReceipt.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>
                      -{vendor.settings.currencySymbol}
                      {activeReceipt.discountAmount.toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Tax ({activeReceipt.taxPercentage}%)</span>
                  <span>
                    {vendor.settings.currencySymbol}
                    {activeReceipt.taxAmount.toFixed(2)}
                  </span>
                </div>
                {(activeReceipt.deliveryFee || 0) > 0 && (
                  <div className="flex justify-between">
                    <span>Delivery Fee</span>
                    <span>
                      {vendor.settings.currencySymbol}
                      {(activeReceipt.deliveryFee || 0).toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-300">
                  <span>GRAND TOTAL</span>
                  <span>
                    {vendor.settings.currencySymbol}
                    {activeReceipt.total.toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 pt-1 uppercase">
                  Paid via {activeReceipt.paymentMode}
                  {activeReceipt.paymentLast4 ? ` (•••• ${activeReceipt.paymentLast4})` : ''}
                </p>
                {activeReceipt.paymentTransactionId && (
                  <p className="text-[11px] text-emerald-700">
                    Gateway Ref: {activeReceipt.paymentTransactionId}
                  </p>
                )}
              </div>
            </div>
        </Modal>
      )}
      </AnimatePresence>

      {/* Delete Bill(s) Confirmation Modal */}
      <ConfirmDeleteModal
        open={Boolean(billDeleteConfirm)}
        title="Delete Settled Receipt"
        itemName={billDeleteConfirm?.label}
        description="This will permanently remove the receipt(s) and return the linked orders to unpaid so they can be settled again. This action cannot be undone."
        confirmLabel="Delete Receipt"
        deleting={deletingBills}
        onCancel={() => setBillDeleteConfirm(null)}
        onConfirm={handleDeleteBills}
      />
    </VendorLayout>
  );
}
