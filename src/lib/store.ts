import { get, put } from '@vercel/blob';
import { createInitialWorkspace } from './seed.ts';
import type { WorkspaceState } from './types.ts';

const globalStore = globalThis as unknown as {
  __snapledgerWorkspaces?: Map<string, WorkspaceState>;
  __snapledgerImages?: Map<string, { buffer: Buffer; contentType: string }>;
};

function getMemWorkspaces(): Map<string, WorkspaceState> {
  if (!globalStore.__snapledgerWorkspaces) {
    globalStore.__snapledgerWorkspaces = new Map();
  }
  return globalStore.__snapledgerWorkspaces;
}

function getMemImages(): Map<string, { buffer: Buffer; contentType: string }> {
  if (!globalStore.__snapledgerImages) {
    globalStore.__snapledgerImages = new Map();
  }
  return globalStore.__snapledgerImages;
}

function hasBlobToken(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function sanitizeId(value: string, fallback = 'ws_demo'): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '') || fallback;
}

export function normalizeWorkspaceState(state: WorkspaceState): WorkspaceState {
  const receipts = Array.isArray(state.receipts) ? state.receipts : [];
  const docsProcessed =
    typeof state.billing?.documentsProcessedThisMonth === 'number' &&
    Number.isFinite(state.billing.documentsProcessedThisMonth) &&
    state.billing.documentsProcessedThisMonth >= 0
      ? state.billing.documentsProcessedThisMonth
      : receipts.length;

  return {
    ...state,
    receipts,
    billing: {
      plan: 'free',
      billingCycle: 'free_forever',
      monthlyPriceUsd: 0,
      documentCap: null,
      documentsProcessedThisMonth: docsProcessed,
      cancelAnytime: true,
    },
  };
}

function workspaceBlobPath(workspaceId: string): string {
  const safe = sanitizeId(workspaceId, 'ws_demo');
  return `workspaces/${safe}.json`;
}

function imageBlobPath(workspaceId: string, receiptId: string): string {
  const safeWs = sanitizeId(workspaceId, 'ws_demo');
  const safeRcpt = sanitizeId(receiptId, 'rcpt');
  return `receipts/${safeWs}/${safeRcpt}.img`;
}

function imageMemoryKey(workspaceId: string, receiptId: string): string {
  return `${sanitizeId(workspaceId, 'ws_demo')}:${sanitizeId(receiptId, 'rcpt')}`;
}

export async function loadWorkspace(workspaceId: string): Promise<WorkspaceState> {
  const safeId = sanitizeId(workspaceId, 'ws_demo');

  if (hasBlobToken()) {
    try {
      const result = await get(workspaceBlobPath(safeId), {
        access: 'private',
        useCache: false,
      });
      if (result && result.statusCode === 200 && result.stream) {
        const text = await new Response(result.stream).text();
        const parsed = normalizeWorkspaceState(JSON.parse(text) as WorkspaceState);
        getMemWorkspaces().set(safeId, parsed);
        return parsed;
      }
    } catch {
      // Not found in Blob yet; initialize below
    }
  }

  const mem = getMemWorkspaces().get(safeId);
  if (mem) {
    const normalized = normalizeWorkspaceState(mem);
    getMemWorkspaces().set(safeId, normalized);
    return normalized;
  }

  const initial = createInitialWorkspace(safeId);
  await saveWorkspace(initial);
  return initial;
}

export async function saveWorkspace(state: WorkspaceState): Promise<WorkspaceState> {
  const safeId = sanitizeId(state.workspaceId, 'ws_demo');
  const next: WorkspaceState = normalizeWorkspaceState({
    ...state,
    workspaceId: safeId,
    updatedAt: new Date().toISOString(),
  });
  getMemWorkspaces().set(safeId, next);

  if (hasBlobToken()) {
    try {
      await put(workspaceBlobPath(safeId), JSON.stringify(next), {
        access: 'private',
        allowOverwrite: true,
        addRandomSuffix: false,
        cacheControlMaxAge: 0,
        contentType: 'application/json',
      });
    } catch (err) {
      console.error('Blob saveWorkspace error:', err);
    }
  }

  return next;
}

export async function resetWorkspace(workspaceId: string): Promise<WorkspaceState> {
  const safeId = sanitizeId(workspaceId, 'ws_demo');
  const fresh = createInitialWorkspace(safeId);
  return saveWorkspace(fresh);
}

export async function saveReceiptImage(
  workspaceId: string,
  receiptId: string,
  dataUrl: string
): Promise<string | undefined> {
  if (dataUrl.length > MAX_IMAGE_BYTES * 1.45) return undefined;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return undefined;

  const rawMime = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(rawMime)) return undefined;

  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
    return undefined;
  }

  const safeReceiptId = sanitizeId(receiptId, 'rcpt');
  const key = imageMemoryKey(workspaceId, safeReceiptId);
  getMemImages().set(key, { buffer, contentType });

  if (hasBlobToken()) {
    try {
      await put(imageBlobPath(workspaceId, safeReceiptId), buffer, {
        access: 'private',
        allowOverwrite: true,
        addRandomSuffix: false,
        contentType,
      });
    } catch (err) {
      console.error('Blob saveReceiptImage error:', err);
    }
  }

  return `/api/receipts/${encodeURIComponent(safeReceiptId)}/image`;
}

export async function loadReceiptImage(
  workspaceId: string,
  receiptId: string
): Promise<{ stream: ReadableStream<Uint8Array> | Buffer; contentType: string } | null> {
  const safeReceiptId = sanitizeId(receiptId, 'rcpt');
  if (hasBlobToken()) {
    try {
      const res = await get(imageBlobPath(workspaceId, safeReceiptId), {
        access: 'private',
      });
      if (res && res.statusCode === 200 && res.stream) {
        return {
          stream: res.stream,
          contentType: res.blob?.contentType || 'image/jpeg',
        };
      }
    } catch {
      // Fallback to in-memory cache
    }
  }

  const mem = getMemImages().get(imageMemoryKey(workspaceId, safeReceiptId));
  if (!mem) return null;
  return { stream: mem.buffer, contentType: mem.contentType };
}
