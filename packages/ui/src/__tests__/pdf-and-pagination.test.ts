import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPaginationInfo } from '../components/pagination.js';
import {
  emitPdfOrDownload,
  type BillcraftPdfEventDetail,
} from '../pdf/document-pdf.js';

describe('emitPdfOrDownload', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('dispatches cancelable, bubbling, composed billcraft-pdf event with detail and skips fallback when prevented', async () => {
    const host = new EventTarget();
    const shareMock = vi.fn();
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: shareMock,
    });

    let captured: CustomEvent<BillcraftPdfEventDetail> | null = null;
    host.addEventListener('billcraft-pdf', (ev: Event) => {
      captured = ev as CustomEvent<BillcraftPdfEventDetail>;
      ev.preventDefault();
    });

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    await emitPdfOrDownload(host, {
      blob,
      filename: 'INV-001.pdf',
      title: 'INV-001',
      kind: 'bill',
    });

    expect(captured).not.toBeNull();
    expect(captured!.bubbles).toBe(true);
    expect(captured!.composed).toBe(true);
    expect(captured!.cancelable).toBe(true);
    expect(captured!.detail).toEqual({
      blob,
      filename: 'INV-001.pdf',
      title: 'INV-001',
      kind: 'bill',
    });
    expect(shareMock).not.toHaveBeenCalled();
  });

  it('defaults title to filename and runs navigator.share fallback when event is not prevented', async () => {
    const host = new EventTarget();
    const shareMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      canShare: () => true,
      share: shareMock,
    });

    let capturedTitle: string | undefined;
    host.addEventListener('billcraft-pdf', (ev: Event) => {
      capturedTitle = (ev as CustomEvent<BillcraftPdfEventDetail>).detail.title;
    });

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    await emitPdfOrDownload(host, {
      blob,
      filename: 'sample-classic.pdf',
      kind: 'quote',
    });

    expect(capturedTitle).toBe('sample-classic.pdf');
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(shareMock.mock.calls[0]?.[0]).toMatchObject({
      title: 'sample-classic.pdf',
    });
  });

  it('falls back to anchor download when navigator.canShare is unavailable and event is not prevented', async () => {
    const host = new EventTarget();
    vi.stubGlobal('navigator', {});

    const clickMock = vi.fn();
    const anchorMock = { href: '', download: '', click: clickMock };
    vi.stubGlobal('document', {
      createElement: vi.fn(() => anchorMock),
    });
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    await emitPdfOrDownload(host, {
      blob,
      filename: 'QT-001.pdf',
      title: 'QT-001',
    });

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchorMock.href).toBe('blob:mock-url');
    expect(anchorMock.download).toBe('QT-001.pdf');
    expect(clickMock).toHaveBeenCalledTimes(1);
  });
});

describe('getPaginationInfo', () => {
  it('handles empty result sets without showing prev/next controls', () => {
    expect(getPaginationInfo(1, 20, 0, 1)).toEqual({
      page: 1,
      totalPages: 1,
      total: 0,
      start: 0,
      end: 0,
      hasPrev: false,
      hasNext: false,
      showControls: false,
    });
  });

  it('hides prev/next controls on single-page results while computing item range', () => {
    expect(getPaginationInfo(1, 20, 8, 1)).toEqual({
      page: 1,
      totalPages: 1,
      total: 8,
      start: 1,
      end: 8,
      hasPrev: false,
      hasNext: false,
      showControls: false,
    });
  });

  it('computes accurate ranges and prev/next flags across multi-page results', () => {
    expect(getPaginationInfo(1, 20, 45, 3)).toEqual({
      page: 1,
      totalPages: 3,
      total: 45,
      start: 1,
      end: 20,
      hasPrev: false,
      hasNext: true,
      showControls: true,
    });

    expect(getPaginationInfo(2, 20, 45, 3)).toEqual({
      page: 2,
      totalPages: 3,
      total: 45,
      start: 21,
      end: 40,
      hasPrev: true,
      hasNext: true,
      showControls: true,
    });

    expect(getPaginationInfo(3, 20, 45, 3)).toEqual({
      page: 3,
      totalPages: 3,
      total: 45,
      start: 41,
      end: 45,
      hasPrev: true,
      hasNext: false,
      showControls: true,
    });
  });

  it('clamps out-of-bounds page and non-positive inputs', () => {
    expect(getPaginationInfo(5, 20, 45, 3)).toEqual({
      page: 3,
      totalPages: 3,
      total: 45,
      start: 41,
      end: 45,
      hasPrev: true,
      hasNext: false,
      showControls: true,
    });

    expect(getPaginationInfo(0, 0, -5, 0)).toEqual({
      page: 1,
      totalPages: 1,
      total: 0,
      start: 0,
      end: 0,
      hasPrev: false,
      hasNext: false,
      showControls: false,
    });
  });
});
