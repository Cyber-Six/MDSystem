import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Minus, Plus, X } from 'lucide-react';

const ZOOM_STEP = 0.25;
const MAX_ZOOM = 4;

function normalizeImageExtension(contentType) {
  const subtype = String(contentType || '').split(';')[0].trim().toLowerCase().match(/^image\/([a-z0-9]+)(?:\+xml)?$/)?.[1];
  return subtype === 'jpeg' ? 'jpg' : subtype;
}

function getMediaType(contentType, filename) {
  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type === 'application/pdf') return 'pdf';
  if (type.startsWith('video/')) return 'video';

  const extension = filename?.split('.').pop()?.toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(extension)) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (['mp4', 'mov', 'webm', 'ogg', 'avi'].includes(extension)) return 'video';
  return 'file';
}

const titles = { image: 'Image preview', pdf: 'Document preview', video: 'Video preview', file: 'Attachment preview' };
const controlClass = 'grid min-h-11 min-w-11 place-items-center rounded-lg text-neutral-700 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-200 dark:hover:bg-neutral-700';

export default function MediaLightbox({ url, filename, contentType, onClose }) {
  const media = getMediaType(contentType, filename);
  const isImage = media === 'image';
  const dialog = useRef(null);
  const viewport = useRef(null);
  const imageCenter = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState(1);
  const [failed, setFailed] = useState(false);
  const displayName = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\.\w+)?$/i.test(filename || '') ? '' : filename;
  const imageExtension = normalizeImageExtension(contentType);
  const downloadName = displayName && /\.\w+$/.test(displayName)
    ? displayName
    : `${displayName || 'chat-image'}${imageExtension ? '.' + imageExtension : ''}`;

  useLayoutEffect(() => {
    const node = dialog.current;
    const previousOverflow = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      node.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const changeZoom = useCallback(next => {
    const clamped = Math.min(MAX_ZOOM, Math.max(1, next));
    if (clamped === zoom) return;
    const pane = viewport.current;
    imageCenter.current = {
      x: (pane.scrollLeft + pane.clientWidth / 2) / pane.scrollWidth,
      y: (pane.scrollTop + pane.clientHeight / 2) / pane.scrollHeight,
    };
    setZoom(clamped);
  }, [zoom]);

  useLayoutEffect(() => {
    const pane = viewport.current;
    const center = imageCenter.current;
    if (!pane || !center) return;
    pane.scrollLeft = center.x * pane.scrollWidth - pane.clientWidth / 2;
    pane.scrollTop = center.y * pane.scrollHeight - pane.clientHeight / 2;
    imageCenter.current = null;
  }, [zoom]);

  useEffect(() => {
    const pane = viewport.current;
    if (!isImage || failed || !pane) return;
    const wheelZoom = event => {
      if (!event.deltaY || event.ctrlKey || event.metaKey || event.shiftKey) return;
      // Preserve native scrolling when an enlarged image extends beyond the viewer.
      if (zoom > 1 && !event.altKey) return;
      event.preventDefault();
      changeZoom(zoom + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
    };
    pane.addEventListener('wheel', wheelZoom, { passive: false });
    return () => pane.removeEventListener('wheel', wheelZoom);
  }, [isImage, failed, zoom, changeZoom]);

  function handleKeys(event) {
    if (!isImage || failed || event.ctrlKey || event.metaKey) return;
    const next = { '+': zoom + ZOOM_STEP, '=': zoom + ZOOM_STEP, '-': zoom - ZOOM_STEP, '0': 1 }[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    changeZoom(next);
  }

  return createPortal(
    <dialog ref={dialog} aria-label={titles[media]} data-tutorial-dialog=""
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onWheel={event => event.stopPropagation()} onKeyDown={handleKeys}
      style={isImage ? { width: `min(calc(100vw - 1.5rem), max(19rem, calc((100dvh - 9rem) * ${ratio})), 68rem)` } : undefined}
      className={`fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl bg-white p-0 text-neutral-900 shadow-2xl backdrop:bg-black/75 dark:bg-neutral-900 dark:text-white ${media === 'pdf' ? 'h-[90dvh] w-[min(54rem,100%)]' : !isImage ? 'w-[min(48rem,100%)]' : ''}`}>
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col" style={media === 'pdf' ? { height: '100%' } : undefined}>
        <header className="flex shrink-0 flex-wrap items-center gap-x-2 border-b border-neutral-200 px-2 py-1 dark:border-neutral-700">
          <div className="min-w-0 flex-1 px-2">
            <div className="text-sm font-semibold">{titles[media]}</div>
            {displayName && <div className="truncate text-xs text-neutral-600 dark:text-neutral-300" title={displayName}>{displayName}</div>}
          </div>
          {isImage && !failed && (
            <div className="flex items-center" role="group" aria-label="Image zoom">
              <button type="button" aria-label="Zoom out" disabled={zoom === 1} onClick={() => changeZoom(zoom - ZOOM_STEP)} className={controlClass}><Minus size={17} /></button>
              <button type="button" aria-label={`Reset zoom, currently ${Math.round(zoom * 100)} percent`} onClick={() => changeZoom(1)} className={controlClass + ' px-1 text-xs tabular-nums'}>{Math.round(zoom * 100)}%</button>
              <button type="button" aria-label="Zoom in" disabled={zoom === MAX_ZOOM} onClick={() => changeZoom(zoom + ZOOM_STEP)} className={controlClass}><Plus size={17} /></button>
            </div>
          )}
          {isImage && (
            <a href={url} download={downloadName} aria-label="Download image" title="Download image" className={controlClass}>
              <Download size={18} aria-hidden="true" />
            </a>
          )}
          <button type="button" aria-label="Close preview" onClick={onClose} className={controlClass}><X size={19} /></button>
        </header>
        {isImage ? (
          failed ? <div role="status" className="p-6 text-center text-sm">This image could not be loaded.</div> : (
            <div ref={viewport} tabIndex={0} aria-label="Image canvas" className="max-h-[calc(100dvh-8rem)] overflow-auto overscroll-contain bg-neutral-100 p-2 dark:bg-neutral-800">
              <img src={url} alt={displayName || 'Chat attachment'} draggable={false}
                onLoad={event => {
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (naturalWidth && naturalHeight) setRatio(naturalWidth / naturalHeight);
                }}
                onError={() => setFailed(true)}
                className="mx-auto block max-w-none"
                style={{ width: `calc(min(100%, (100dvh - 9rem) * ${ratio}) * ${zoom})` }} />
            </div>
          )
        ) : media === 'pdf' ? (
          <iframe src={url} title={displayName || 'PDF document'} className="min-h-0 w-full flex-1 border-0" />
        ) : media === 'video' ? (
          <video src={url} controls controlsList="nodownload" className="max-h-[75dvh] w-full bg-black" />
        ) : (
          <div className="flex items-center justify-center gap-2 p-8 text-center text-sm">
            <FileText size={18} aria-hidden="true" /> Preview is unavailable for this file type.
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
