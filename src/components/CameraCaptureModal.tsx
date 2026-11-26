'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crop,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  generateSampleReceiptCanvasUrl,
  processReceiptImageDataUrl,
} from '@/lib/canvas-crop';
import type { WorkspaceState } from '@/lib/types';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCaptured: (workspace: WorkspaceState, matchedMsg?: string) => void;
}

const SAMPLE_RECEIPTS = [
  {
    id: 'sweetgreen',
    label: 'Sweetgreen',
    amountLabel: '$18.75',
    hint: 'Matches Chase 4821 pending charge',
    merchant: 'Sweetgreen',
    amountCents: 1875,
    cardLast4: '4821',
    lines: [
      'SWEETGREEN #041 SOMA',
      'Date: 2026-11-11',
      '1x Harvest Bowl       $16.25',
      'Tax                    $1.50',
      'Tip                    $1.00',
      'TOTAL                 $18.75',
      'VISA ****4821',
    ],
  },
  {
    id: 'homedepot',
    label: 'Home Depot',
    amountLabel: '$84.50',
    hint: 'Matches Mercury 9034 debit',
    merchant: 'Home Depot',
    amountCents: 8450,
    cardLast4: '9034',
    lines: [
      'THE HOME DEPOT #6612',
      'Date: 2026-11-10',
      '1x Desk Surge Strip   $34.00',
      '2x Acoustic Panel     $44.00',
      'Sales Tax              $6.50',
      'TOTAL                 $84.50',
      'CARD ENDING 9034',
    ],
  },
  {
    id: 'coffee',
    label: 'Sightglass Coffee',
    amountLabel: '$14.20',
    hint: 'New paper receipt slip',
    merchant: 'Sightglass Coffee',
    amountCents: 1420,
    cardLast4: '4821',
    lines: [
      'SIGHTGLASS COFFEE',
      'Date: 2026-11-11',
      '2x Pour Over          $11.00',
      'Tax                    $1.20',
      'Tip                    $2.00',
      'TOTAL                 $14.20',
      'VISA ****4821',
    ],
  },
];

export function CameraCaptureModal({
  open,
  onClose,
  onCaptured,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const openRef = useRef<boolean>(open);
  const captureStartRef = useRef<number>(Date.now());

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [enhanceScan, setEnhanceScan] = useState(true);
  const [enableAutoCrop, setEnableAutoCrop] = useState(true);

  const [rawImage, setRawImage] = useState<string | null>(null);
  const [croppedImage, setCroppedImage] = useState<string | null>(null);
  const [autoCropped, setAutoCropped] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number>(1850);

  const [rawText, setRawText] = useState('');
  const [fallbackMerchant, setFallbackMerchant] = useState('');
  const [fallbackAmount, setFallbackAmount] = useState('');
  const [fallbackCard, setFallbackCard] = useState('4821');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    openRef.current = open;
    if (!open) {
      stopCamera();
      return;
    }
    captureStartRef.current = Date.now();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      openRef.current = false;
      window.removeEventListener('keydown', onKeyDown);
      stopCamera();
    };
  }, [open, onClose, stopCamera]);

  async function startCamera() {
    setCameraError(null);
    captureStartRef.current = Date.now();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera is not available in this browser. Upload a photo or pick a sample receipt below.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!openRef.current) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current && openRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        'Camera permission was declined or no camera was found. Upload a photo or try a sample receipt below.'
      );
    }
  }

  async function processImage(sourceUrl: string) {
    setError(null);
    try {
      setRawImage(sourceUrl);
      const res = await processReceiptImageDataUrl(sourceUrl, {
        enhanceScan,
        enableAutoCrop,
      });
      setCroppedImage(res.croppedDataUrl);
      setAutoCropped(res.autoCropped);
      setElapsedMs(
        Math.min(3400, Math.max(950, Date.now() - captureStartRef.current))
      );
    } catch {
      setError('Could not read that image file. Please try a JPG or PNG photo.');
      setRawImage(null);
      setCroppedImage(null);
    }
  }

  async function snapFromCamera() {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 720;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    await processImage(dataUrl);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    captureStartRef.current = Date.now();
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await processImage(reader.result);
        if (!fallbackMerchant) {
          setFallbackMerchant(
            file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
          );
        }
      }
    };
    reader.onerror = () => {
      setError('Could not read the selected file. Please try another image.');
    };
    reader.readAsDataURL(file);
  }

  async function runSample(sample: (typeof SAMPLE_RECEIPTS)[number]) {
    captureStartRef.current = Date.now();
    const dataUrl = generateSampleReceiptCanvasUrl(sample.lines);
    setRawText(sample.lines.join('\n'));
    setFallbackMerchant(sample.merchant);
    setFallbackAmount((sample.amountCents / 100).toFixed(2));
    setFallbackCard(sample.cardLast4);
    await processImage(dataUrl);
  }

  async function handleReprocess(nextEnhance: boolean, nextCrop: boolean) {
    setEnhanceScan(nextEnhance);
    setEnableAutoCrop(nextCrop);
    if (rawImage) {
      try {
        const res = await processReceiptImageDataUrl(rawImage, {
          enhanceScan: nextEnhance,
          enableAutoCrop: nextCrop,
        });
        setCroppedImage(res.croppedDataUrl);
        setAutoCropped(res.autoCropped);
      } catch {
        setError('Could not reprocess receipt image.');
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (fallbackAmount.trim()) {
      const parsedCheck = Number.parseFloat(fallbackAmount);
      if (Number.isNaN(parsedCheck) || parsedCheck <= 0) {
        setError('Please enter a valid positive amount.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const parsedAmount = Number.parseFloat(fallbackAmount);
      const fallbackAmountCents =
        !Number.isNaN(parsedAmount) && parsedAmount > 0
          ? Math.round(parsedAmount * 100)
          : undefined;

      const res = await fetch('/api/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: rawText.trim() || undefined,
          imageBase64: croppedImage || undefined,
          source: 'camera_pwa',
          autoCropped,
          captureTimeMs: elapsedMs,
          fallbackMerchant: fallbackMerchant.trim() || undefined,
          fallbackAmountCents,
          fallbackCardLast4: fallbackCard.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not save receipt.');
      }
      const data = (await res.json()) as {
        workspace: WorkspaceState;
        receipt: { merchant: string; totalCents: number; status: string };
      };
      const statusMsg =
        data.receipt.status === 'matched'
          ? `Saved and matched ${data.receipt.merchant} ($${(data.receipt.totalCents / 100).toFixed(2)})`
          : `Saved ${data.receipt.merchant} ($${(data.receipt.totalCents / 100).toFixed(2)})`;
      onCaptured(data.workspace, statusMsg);
      setRawImage(null);
      setCroppedImage(null);
      setRawText('');
      setFallbackMerchant('');
      setFallbackAmount('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save receipt. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-xs overscroll-contain sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-xl border border-slate-200 bg-white shadow-xl sm:rounded-lg">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
          <div>
            <h2
              id="capture-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              Scan or upload a receipt
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Edges are cropped automatically and matched against your bank transactions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close receipt upload"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {/* Capture Actions */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={cameraActive ? snapFromCamera : startCamera}
              className="flex items-center justify-center gap-2 rounded-md bg-[#0f6e56] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#0b5643]"
            >
              <Camera className="h-4 w-4" />
              {cameraActive ? 'Take photo' : 'Use camera'}
            </button>

            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-slate-50">
              <Upload className="h-4 w-4 text-[#0f6e56]" />
              Upload photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>

          {cameraError && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {cameraError}
            </div>
          )}

          {/* Live Camera Viewfinder */}
          {cameraActive && (
            <div className="relative overflow-hidden rounded-md border border-slate-300 bg-slate-950">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-64 w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-6 rounded border-2 border-dashed border-emerald-400/90" />
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2">
                <button
                  type="button"
                  onClick={snapFromCamera}
                  className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-slate-900 shadow-md"
                >
                  Capture receipt
                </button>
              </div>
            </div>
          )}

          {/* 1-Click Sample Receipts */}
          <div className="rounded-md border border-slate-200 bg-[#f6f8fa] p-3.5">
            <div className="mb-2 text-xs font-medium text-slate-700">
              Or try a sample receipt
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {SAMPLE_RECEIPTS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => runSample(sample)}
                  className="rounded-md border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-[#0f6e56] hover:bg-emerald-50/30"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {sample.label}
                    </span>
                    <span className="font-mono text-xs font-medium text-[#0f6e56] tabular-nums">
                      {sample.amountLabel}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{sample.hint}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Cropped Image Preview */}
          {croppedImage && (
            <div className="rounded-md border border-slate-200 bg-[#f6f8fa] p-3.5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1 font-medium text-[#0f6e56]">
                    <Crop className="h-3.5 w-3.5" />
                    {autoCropped ? 'Edges auto-cropped' : 'Full image'}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {(elapsedMs / 1000).toFixed(2)}s
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-700">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={enableAutoCrop}
                      onChange={(e) => handleReprocess(enhanceScan, e.target.checked)}
                      className="accent-[#0f6e56]"
                    />
                    Auto-crop
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={enhanceScan}
                      onChange={(e) => handleReprocess(e.target.checked, enableAutoCrop)}
                      className="accent-[#0f6e56]"
                    />
                    Boost contrast
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {rawImage && (
                  <div>
                    <div className="mb-1 text-[11px] text-slate-500">Original photo</div>
                    <img
                      src={rawImage}
                      alt="Original receipt"
                      className="h-44 w-full rounded border border-slate-200 bg-white object-contain"
                    />
                  </div>
                )}
                <div>
                  <div className="mb-1 text-[11px] font-medium text-[#0f6e56]">
                    Cropped scan
                  </div>
                  <img
                    src={croppedImage}
                    alt="Auto-cropped receipt"
                    className="h-44 w-full rounded border border-[#0f6e56]/40 bg-white object-contain"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Receipt Details */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="capture-merchant"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Merchant
              </label>
              <input
                id="capture-merchant"
                type="text"
                placeholder="e.g. Sweetgreen"
                value={fallbackMerchant}
                onChange={(e) => setFallbackMerchant(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>
            <div>
              <label
                htmlFor="capture-amount"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Total (USD)
              </label>
              <input
                id="capture-amount"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="18.75"
                value={fallbackAmount}
                onChange={(e) => setFallbackAmount(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400"
              />
            </div>
            <div>
              <label
                htmlFor="capture-card"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Card last 4
              </label>
              <input
                id="capture-card"
                type="text"
                maxLength={4}
                placeholder="4821"
                value={fallbackCard}
                onChange={(e) => setFallbackCard(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums placeholder:text-slate-400"
              />
            </div>
          </div>

          <details
            open={Boolean(rawText)}
            className="rounded-md border border-slate-200 bg-slate-50/50"
          >
            <summary className="cursor-pointer px-3.5 py-2 text-xs font-medium text-slate-700">
              Receipt text (optional)
            </summary>
            <div className="border-t border-slate-200 p-3">
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Paste text from a receipt or pick a sample above..."
                className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-800 placeholder:text-slate-400"
              />
            </div>
          </details>

          {error && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                submitting ||
                (!croppedImage && !rawText.trim() && !fallbackMerchant.trim())
              }
              className="inline-flex items-center gap-2 rounded-md bg-[#0f6e56] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#0b5643] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Matching receipt...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Save and match receipt
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
