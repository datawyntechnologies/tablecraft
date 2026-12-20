import { useState } from 'react';
import { BellRing, Star, Trash2, Volume2, VolumeX } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { ViewToggle } from '../../components/ViewToggle';
import { Pagination } from '../../components/Pagination';
import { useViewModePreference } from '../../hooks/useViewModePreference';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { ComboItemsList } from '../../components/ComboItemsList';
import type { Order, OrderStatus, OrderType } from '../../shared/types';

const NEXT_STATUS: Record<OrderStatus, { next: OrderStatus; label: string } | null> = {
  placed: { next: 'preparing', label: 'Accept & Start Preparing' },
  preparing: { next: 'ready', label: 'Mark Ready / Served' },
  ready: { next: 'completed', label: 'Complete Order' },
  completed: null,
  cancelled: null,
};

const ORDERS_PAGE_SIZE = 12;

function formatOrderTypeLabel(type?: OrderType): string {
  if (type === 'delivery') return 'Delivery';
  if (type === 'takeaway') return 'Takeaway';
  return 'Dine-In';
}

function formatStatusBadgeText(order: Order): string {
  if (order.status === 'placed') return 'New Order';
  if (order.status === 'preparing') return 'Preparing';
  if (order.status === 'ready') {
    if (order.orderType === 'delivery') return 'Out for Delivery';
    if (order.orderType === 'takeaway') return 'Ready for Pickup';
    return 'Ready / Served';
  }
  return order.status;
}

function formatCancelInfo(order: Order): string | null {
  if (order.status !== 'cancelled') return null;
  const who = order.cancelledBy === 'customer' ? 'customer' : 'restaurant';
  return order.cancelReason
    ? `Cancelled by ${who}: ${order.cancelReason}`
    : `Cancelled by ${who}`;
}

export default function VendorOrdersPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, orders, tables, audioEnabled, setAudioEnabled, testSoundAlert } =
    useVendorWorkspace();
  const [tableFilter, setTableFilter] = useState<string>('all');
  const [modeFilter, setModeFilter] = useState<'all' | OrderType>('all');
  const [statusTab, setStatusTab] = useState<'active' | 'completed'>('active');
  const [viewMode, setViewMode] = useViewModePreference('tc_view_vendor_orders', 'grid');
  const [page, setPage] = useState(1);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [bulkError, setBulkError] = useState('');

  if (!vendor) return null;
  const cur = vendor.settings.currencySymbol;
  const canUpdateStatus = can('orders', 'update_status');
  const canDeleteOrder = can('orders', 'delete');

  const handleProgress = async (order: Order, nextStatus: OrderStatus) => {
    setUpdatingId(order.id);
    try {
      await apiFetch(`/api/vendor/orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteOrder = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/vendor/orders/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const isOrderDeletable = (o: Order) => !NEXT_STATUS[o.status];

  const filtered = orders.filter((o) => {
    const matchesTab =
      statusTab === 'active'
        ? o.status === 'placed' || o.status === 'preparing' || o.status === 'ready'
        : o.status === 'completed' || o.status === 'cancelled';
    const matchesTable = tableFilter === 'all' || (o.tableNumber || 'Walk-in') === tableFilter;
    const oType: OrderType = o.orderType || (o.tableId ? 'dine_in' : 'takeaway');
    const matchesMode = modeFilter === 'all' || oType === modeFilter;
    return matchesTab && matchesTable && matchesMode;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / ORDERS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = filtered.slice(
    (safePage - 1) * ORDERS_PAGE_SIZE,
    safePage * ORDERS_PAGE_SIZE
  );

  const deletableFiltered = filtered.filter(isOrderDeletable);
  const allDeletableSelected =
    deletableFiltered.length > 0 && deletableFiltered.every((o) => selectedIds.includes(o.id));

  const toggleSelectOrder = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllOrders = () => {
    setSelectedIds(allDeletableSelected ? [] : deletableFiltered.map((o) => o.id));
  };

  const handleBulkDeleteOrders = async () => {
    if (!bulkDeleteIds) return;
    setDeleting(true);
    setBulkError('');
    try {
      const results = await Promise.allSettled(
        bulkDeleteIds.map((id) => apiFetch(`/api/vendor/orders/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = bulkDeleteIds.filter((_, i) => results[i].status === 'fulfilled');
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      setBulkDeleteIds(null);
      if (failed > 0) {
        setBulkError(`${failed} order(s) could not be deleted (only completed or cancelled orders can be removed).`);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <VendorLayout moduleKey="live_orders" title="Live Orders & KOT">
      <div className="space-y-6">
        {/* Controls Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setStatusTab('active')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  statusTab === 'active' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                Active Kitchen Queue
              </button>
              <button
                type="button"
                onClick={() => setStatusTab('completed')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  statusTab === 'completed' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                }`}
              >
                Completed &amp; Cancelled
              </button>
            </div>

            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
              aria-label="Filter by order mode"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="all">All Order Modes</option>
              <option value="dine_in">Dine-In</option>
              <option value="takeaway">Takeaway</option>
              <option value="delivery">Delivery</option>
            </select>

            <select
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              aria-label="Filter by table"
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="all">All Tables</option>
              {tables.map((t) => (
                <option key={t.id} value={t.number}>
                  Table {t.number}
                </option>
              ))}
              <option value="Takeaway">Takeaway</option>
              <option value="Delivery">Delivery</option>
              <option value="Walk-in">Walk-in / Counter</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {canDeleteOrder && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkDeleteIds(selectedIds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected ({selectedIds.length})
              </button>
            )}
            <ViewToggle mode={viewMode} onChange={setViewMode} />

            <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setAudioEnabled(!audioEnabled)}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium cursor-pointer ${
                  audioEnabled ? 'text-slate-900' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {audioEnabled ? <Volume2 className="w-4 h-4 text-emerald-600" /> : <VolumeX className="w-4 h-4" />}
                Sound: {audioEnabled ? 'ON' : 'Muted'}
              </button>
              <button
                type="button"
                onClick={testSoundAlert}
                className="inline-flex items-center gap-1 px-2.5 py-2 border-l border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                title="Test new order sound alert"
              >
                <BellRing className="w-3.5 h-3.5" />
                Test
              </button>
            </div>
          </div>
        </div>

        {bulkError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
            {bulkError}
          </div>
        )}

        {/* KOT Ticket View: Grid vs Structured Table */}
        {filtered.length === 0 ? (
          <div className="p-12 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-500">
            No {statusTab === 'active' ? 'active kitchen tickets' : 'completed orders'} match the selected filter.
          </div>
        ) : viewMode === 'grid' ? (
          <div>
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
            {pagedOrders.map((order) => {
              const step = NEXT_STATUS[order.status];
              const selectable = canDeleteOrder && isOrderDeletable(order);
              return (
                <article
                  key={order.id}
                  className={`relative bg-white border border-slate-200 rounded-xl flex flex-col justify-between overflow-hidden ${
                    selectable && selectedIds.includes(order.id) ? 'ring-2 ring-red-300 border-red-200' : ''
                  }`}
                >
                  {selectable && (
                    <label className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/90 border border-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(order.id)}
                        onChange={() => toggleSelectOrder(order.id)}
                        className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                      />
                      Select
                    </label>
                  )}
                  <div>
                    <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between">
                      <div>
                        <p className="font-mono text-sm font-bold text-slate-950">
                          {order.orderNumber}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatOrderTypeLabel(order.orderType)}
                          {order.orderType === 'dine_in' && order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                          {' · '}
                          {order.source === 'qr' ? 'Online / QR' : 'POS'}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-md capitalize ${
                          order.status === 'placed'
                            ? 'bg-amber-100 text-amber-900'
                            : order.status === 'preparing'
                              ? 'bg-sky-100 text-sky-900'
                              : order.status === 'ready'
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {formatStatusBadgeText(order)}
                      </span>
                    </div>

                    <div className="p-5 space-y-3">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="font-medium text-slate-900">{order.customerName}</span>
                        <span className="font-mono">
                          {new Date(order.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {order.rating ? (
                        <div className="flex items-center gap-1.5 text-xs">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`w-3 h-3 ${n <= order.rating! ? 'text-amber-500 fill-amber-500' : 'text-slate-300'}`}
                              />
                            ))}
                          </div>
                          <span className="font-semibold text-slate-700">{order.rating}/5</span>
                          {order.review && (
                            <span className="text-slate-500 truncate">“{order.review}”</span>
                          )}
                        </div>
                      ) : null}
                      {formatCancelInfo(order) && (
                        <p className="text-xs font-medium text-red-600 dark:text-red-400">
                          {formatCancelInfo(order)}
                        </p>
                      )}

                      {order.orderType === 'delivery' && order.deliveryAddress && (
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">Deliver to: </span>
                          {order.deliveryAddress}
                        </div>
                      )}

                      <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                        {order.items.map((item, idx) => (
                          <li key={idx} className="py-2 flex items-start justify-between gap-2 text-sm">
                            <div>
                              <p className="font-medium text-slate-900">
                                <span className="font-mono text-xs mr-1.5 text-slate-600">
                                  {item.qty}×
                                </span>
                                {item.name}
                              </p>
                              {item.modifiers.length > 0 && (
                                <p className="text-xs text-slate-500 mt-0.5">
                                  + {item.modifiers.map((m) => m.name).join(', ')}
                                </p>
                              )}
                              {item.isCombo && item.comboItems && item.comboItems.length > 0 && (
                                <ComboItemsList items={item.comboItems} className="mt-1" />
                              )}
                              {item.notes && (
                                <p className="text-xs text-amber-700 mt-0.5">Note: {item.notes}</p>
                              )}
                            </div>
                            <span className="font-mono text-xs text-slate-700 tabular-nums shrink-0">
                              {cur}
                              {item.lineTotal.toFixed(0)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 space-y-2.5">
                    <div className="flex items-center justify-between text-sm">
                      <div>
                        <span className="text-slate-600">
                          Total (
                          {order.paymentStatus === 'paid'
                            ? `Paid · ${order.paymentMode?.toUpperCase() || 'CARD'}${order.paymentLast4 ? ` •••• ${order.paymentLast4}` : ''}`
                            : order.paymentMode
                              ? `${order.paymentMode.toUpperCase()} Due`
                              : 'Unpaid'}
                          )
                        </span>
                        {order.paymentTransactionId && (
                          <p className="font-mono text-[11px] text-emerald-700 mt-0.5">
                            Ref: {order.paymentTransactionId}
                          </p>
                        )}
                      </div>
                      <span className="font-mono font-bold text-slate-950 tabular-nums">
                        {cur}
                        {order.total.toFixed(2)}
                      </span>
                    </div>

                    {step && canUpdateStatus && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={updatingId === order.id}
                          onClick={() => handleProgress(order, step.next)}
                          className="flex-1 py-2 px-3 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                          style={{ backgroundColor: vendor.settings.primaryColor }}
                        >
                          {updatingId === order.id ? 'Updating...' : step.label}
                        </button>
                        {order.status === 'placed' && (
                          <button
                            type="button"
                            disabled={updatingId === order.id}
                            onClick={() => handleProgress(order, 'cancelled')}
                            className="py-2 px-3 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    )}

                    {!step && canDeleteOrder && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(order)}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Order
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {filtered.length > ORDERS_PAGE_SIZE && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <Pagination
                total={filtered.length}
                page={safePage}
                pageSize={ORDERS_PAGE_SIZE}
                onPageChange={setPage}
                itemLabel="orders"
              />
            </div>
          )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    {canDeleteOrder && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allDeletableSelected}
                          onChange={toggleSelectAllOrders}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                          aria-label="Select all deletable orders"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4">Order</th>
                    <th className="py-3 px-4">Channel &amp; Table</th>
                    <th className="py-3 px-4">Guest</th>
                    <th className="py-3 px-4">Dishes</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedOrders.map((order) => {
                    const step = NEXT_STATUS[order.status];
                    return (
                      <tr
                        key={order.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          selectedIds.includes(order.id) ? 'bg-red-50/40' : ''
                        }`}
                      >
                        {canDeleteOrder && (
                          <td className="py-3 pl-4 pr-2">
                            {isOrderDeletable(order) ? (
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(order.id)}
                                onChange={() => toggleSelectOrder(order.id)}
                                className="w-4 h-4 accent-slate-900 cursor-pointer"
                                aria-label={`Select order ${order.orderNumber}`}
                              />
                            ) : null}
                          </td>
                        )}
                        <td className="py-3 px-4">
                          <p className="font-mono font-bold text-slate-950">{order.orderNumber}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {new Date(order.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          <p className="font-medium">
                            {formatOrderTypeLabel(order.orderType)}
                            {order.orderType === 'dine_in' && order.tableNumber
                              ? ` · ${order.tableNumber}`
                              : ''}
                          </p>
                          <p className="text-slate-500">{order.source === 'qr' ? 'Online / QR' : 'POS'}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-900">{order.customerName}</p>
                          {order.customerPhone && (
                            <p className="font-mono text-slate-500">{order.customerPhone}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 max-w-[240px]">
                          {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block text-xs font-semibold px-2.5 py-1 rounded-md capitalize ${
                              order.status === 'placed'
                                ? 'bg-amber-100 text-amber-900'
                                : order.status === 'preparing'
                                  ? 'bg-sky-100 text-sky-900'
                                  : order.status === 'ready'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {formatStatusBadgeText(order)}
                          </span>
                          {formatCancelInfo(order) && (
                            <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 max-w-[180px]">
                              {formatCancelInfo(order)}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-950 tabular-nums">
                          <p>
                            {cur}
                            {order.total.toFixed(2)}
                          </p>
                          <p className="text-[10px] font-normal text-slate-500">
                            {order.paymentStatus === 'paid'
                              ? `Paid · ${(order.paymentMode || 'card').toUpperCase()}${order.paymentLast4 ? ` •••• ${order.paymentLast4}` : ''}`
                              : `${(order.paymentMode || 'cash').toUpperCase()} Due`}
                          </p>
                          {order.paymentTransactionId && (
                            <p className="text-[10px] font-normal text-emerald-700">
                              {order.paymentTransactionId}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {step ? (
                              canUpdateStatus ? (
                              <>
                                <button
                                  type="button"
                                  disabled={updatingId === order.id}
                                  onClick={() => handleProgress(order, step.next)}
                                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                  style={{ backgroundColor: vendor.settings.primaryColor }}
                                >
                                  {updatingId === order.id ? 'Updating...' : step.label}
                                </button>
                                {order.status === 'placed' && (
                                  <button
                                    type="button"
                                    disabled={updatingId === order.id}
                                    onClick={() => handleProgress(order, 'cancelled')}
                                    className="px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                )}
                              </>
                              ) : null
                            ) : canDeleteOrder ? (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              total={filtered.length}
              page={safePage}
              pageSize={ORDERS_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="orders"
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        open={!!deleteTarget}
        title="Delete Order"
        itemName={deleteTarget?.orderNumber}
        description={`This permanently removes order ${deleteTarget?.orderNumber || ''} and its items from Live Orders & KOT. This cannot be undone.`}
        confirmLabel="Delete Order"
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteOrder}
      />

      <ConfirmDeleteModal
        open={!!bulkDeleteIds}
        title="Delete Selected Orders"
        itemName={`${bulkDeleteIds?.length ?? 0} order(s)`}
        description="This permanently removes the selected orders and their items. Only completed or cancelled orders can be deleted. This cannot be undone."
        confirmLabel="Delete Orders"
        deleting={deleting}
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={handleBulkDeleteOrders}
      />
    </VendorLayout>
  );
}
