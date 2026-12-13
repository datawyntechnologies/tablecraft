import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiUrl } from '../api';
import jsQR from 'jsqr';
import {
  ArrowRight,
  Camera,
  QrCode,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { PublicVendorProfile } from '../shared/types';

interface TableOption {
  id: string;
  number: string;
  label: string;
  zone: string;
}

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

function resolveQrDestination(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  // Match /r/<slug>... whether full URL or relative path
  const match = trimmed.match(/\/r\/([a-zA-Z0-9_-]+)(\?[^\s#]*)?/i);
  if (match) {
    const slug = match[1].toLowerCase();
    const search = match[2] || '';
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    if (!params.get('table')) params.set('table', 'T1');
    if (!params.get('mode')) params.set('mode', 'dine_in');
    return `/r/${slug}?${params.toString()}`;
  }

  return null;
}

export function QrScannerModal({ open, onClose }: QrScannerModalProps) {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [decodeMessage, setDecodeMessage] = useState('');

  // Quick Select Restaurant & Table fallback
  const [vendors, setVendors] = useState<PublicVendorProfile[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('');
  const [tables, setTables] = useState<TableOption[]>([]);
  const [selectedTable, setSelectedTable] = useState('T1');
  const [manualInput, setManualInput] = useState('');

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    fetch(apiUrl('/api/public/vendors'))
      .then((r) => r.json())
      .then((d) => {
        const list: PublicVendorProfile[] = d.vendors || [];
        setVendors(list);
        if (list.length > 0) {
          setSelectedSlug((prev) => prev || list[0].slug);
        }
      })
      .catch(() => {});

    return () => {
      stopCamera();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !selectedSlug) return;
    fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(selectedSlug)}`))
      .then((r) => r.json())
      .then((d) => {
        const tList: TableOption[] = d.tables || [];
        setTables(tList);
        if (tList.length > 0) {
          setSelectedTable(tList[0].number);
        } else {
          setSelectedTable('T1');
        }
      })
      .catch(() => {});
  }, [open, selectedSlug]);

  const handleDecodedText = (raw: string) => {
    const dest = resolveQrDestination(raw);
    if (dest) {
      stopCamera();
      onClose();
      navigate(dest);
      return true;
    }
    setDecodeMessage(
      'QR detected, but it is not a recognized Table QR link. Try scanning a restaurant table QR or select your table below.'
    );
    return false;
  };

  const startCamera = async () => {
    setCameraError('');
    setDecodeMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Upload a QR image or select your table below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.play().catch(() => {});

        const scanFrame = () => {
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || !streamRef.current) return;
          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (code?.data && handleDecodedText(code.data)) {
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      }, 60);
    } catch {
      setCameraError('Camera permission was blocked or unavailable. Upload a Table QR PNG or select your table below.');
    }
  };

  const handleUploadQrImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setDecodeMessage('');
    setCameraError('');

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code?.data) {
          handleDecodedText(code.data);
        } else {
          setDecodeMessage('Could not find a QR code in that image. Please try another QR image or pick your table below.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleManualGo = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualInput.trim()) {
      if (handleDecodedText(manualInput)) return;
      return;
    }
    if (!selectedSlug) return;
    stopCamera();
    onClose();
    navigate(`/r/${selectedSlug}?table=${encodeURIComponent(selectedTable || 'T1')}&mode=dine_in`);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan Table QR Code"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-full sm:max-w-lg bg-white text-stone-900 rounded-t-3xl sm:rounded-3xl overflow-hidden border border-stone-200 shadow-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-[#141416] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--tc-primary)] text-white flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold truncate">Scan Table QR</h2>
              <p className="text-[11px] text-stone-300 truncate">
                Jump straight to your restaurant table menu &amp; place orders
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR scanner"
            className="w-9 h-9 rounded-xl hover:bg-white/10 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Camera Preview / Scanner Controls */}
          <div className="rounded-2xl border border-stone-200 bg-[#FAF6F0] p-4 space-y-3">
            {cameraActive ? (
              <div className="relative rounded-xl overflow-hidden bg-black aspect-[4/3]">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-44 h-44 rounded-2xl border-2 border-[var(--tc-primary)] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                </div>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-white text-stone-900 text-xs font-bold shadow-md cursor-pointer"
                >
                  Stop Camera
                </button>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={startCamera}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Camera Scanner</span>
                </button>

                <label className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4 text-[var(--tc-primary)]" />
                  <span>Upload QR Image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUploadQrImage}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {cameraError && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {cameraError}
              </p>
            )}
            {decodeMessage && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {decodeMessage}
              </p>
            )}
          </div>

          {/* Direct Table Selection / Paste URL */}
          <form onSubmit={handleManualGo} className="space-y-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <Sparkles className="w-3.5 h-3.5 text-[var(--tc-primary)]" />
              <span>Or Select Your Restaurant &amp; Table</span>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-stone-600 mb-1">
                  Restaurant
                </label>
                <select
                  value={selectedSlug}
                  onChange={(e) => setSelectedSlug(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold"
                >
                  {vendors.map((v) => (
                    <option key={v.id} value={v.slug}>
                      {v.settings.restaurantName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-stone-600 mb-1">
                  Table Number
                </label>
                <select
                  value={selectedTable}
                  onChange={(e) => setSelectedTable(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-xs font-mono"
                >
                  {tables.length > 0 ? (
                    tables.map((t) => (
                      <option key={t.id} value={t.number}>
                        {t.number} — {t.label} ({t.zone})
                      </option>
                    ))
                  ) : (
                    <option value="T1">T1 — Table 1</option>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-600 mb-1">
                Or Paste Table QR Link (optional)
              </label>
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="/r/osteria-verde?table=T1"
                className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs font-mono"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Open Restaurant Table Menu</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
