import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiUrl } from '../api';
import { Download, ExternalLink, Plus, QrCode, X } from 'lucide-react';
import type { DiningTable } from '../shared/types';
import { useAuth } from '../context/AuthContext';

interface QrModalProps {
  vendorId: string;
  vendorName: string;
  vendorSlug: string;
  isOpen: boolean;
  onClose: () => void;
  isAdminMode?: boolean;
}

export function QrModal({
  vendorId,
  vendorName,
  vendorSlug,
  isOpen,
  onClose,
  isAdminMode = false,
}: QrModalProps) {
  const { apiFetch } = useAuth();
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [newTableNum, setNewTableNum] = useState('');
  const [newTableCap, setNewTableCap] = useState(4);
  const [error, setError] = useState('');

  const loadTablesAndQrs = async () => {
    setLoading(true);
    setError('');
    try {
      const endpoint = isAdminMode
        ? `/api/admin/vendors/${vendorId}/tables`
        : `/api/vendor/bootstrap?modules=tables`;
      const data = await apiFetch<{ tables: DiningTable[] }>(endpoint);
      const list = data.tables || [];
      setTables(list);

      const entries = await Promise.all(
        list.map(async (t) => {
          const targetUrl = `${window.location.origin}/r/${vendorSlug}?table=${encodeURIComponent(t.number)}&mode=dine_in`;
          const res = await fetch(apiUrl(`/api/qr/generate?url=${encodeURIComponent(targetUrl)}`));
          const qrData = await res.json();
          return [t.id, qrData.dataUrl as string] as const;
        })
      );
      setQrMap(Object.fromEntries(entries));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && vendorId) {
      loadTablesAndQrs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, vendorId, vendorSlug]);

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTableNum.trim()) return;
    setError('');
    try {
      const endpoint = isAdminMode
        ? `/api/admin/vendors/${vendorId}/tables`
        : `/api/vendor/tables`;
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          number: newTableNum.trim(),
          capacity: newTableCap,
          zone: 'Main Hall',
        }),
      });
      setNewTableNum('');
      await loadTablesAndQrs();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <QrCode className="w-5 h-5 text-slate-900" />
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">
                Table QR Codes — {vendorName}
              </h2>
              <p className="text-xs text-slate-500 font-mono">/r/{vendorSlug}?table=:tableId</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleAddTable} className="flex flex-wrap items-end gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Table Code</label>
              <input
                type="text"
                placeholder="e.g. T9"
                value={newTableNum}
                onChange={(e) => setNewTableNum(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm w-32"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Seats</label>
              <input
                type="number"
                min={1}
                max={20}
                value={newTableCap}
                onChange={(e) => setNewTableCap(Number(e.target.value) || 2)}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm w-24"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Table &amp; Generate QR
            </button>
          </form>

          {loading ? (
            <div className="grid sm:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-60 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-4">
              {tables.map((t) => {
                const targetPath = `/r/${vendorSlug}?table=${encodeURIComponent(t.number)}&mode=dine_in`;
                const dataUrl = qrMap[t.id];
                return (
                  <div
                    key={t.id}
                    className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col items-center text-center"
                  >
                    <p className="font-display font-bold text-slate-950 text-base">
                      {t.number} · {t.label}
                    </p>
                    <p className="text-xs text-slate-500 mb-3">
                      {t.zone} · {t.capacity} Seats
                    </p>
                    {dataUrl ? (
                      <img
                        src={dataUrl}
                        alt={`QR code for ${vendorName} table ${t.number}`}
                        className="w-40 h-40 rounded-lg border border-slate-200 bg-white p-1"
                      />
                    ) : (
                      <div className="w-40 h-40 rounded-lg bg-slate-100 animate-pulse" />
                    )}
                    <div className="mt-3 w-full flex items-center gap-2">
                      {dataUrl && (
                        <a
                          href={dataUrl}
                          download={`${vendorSlug}-${t.number}-qr.png`}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          PNG
                        </a>
                      )}
                      <Link
                        to={targetPath}
                        onClick={onClose}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Menu
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
