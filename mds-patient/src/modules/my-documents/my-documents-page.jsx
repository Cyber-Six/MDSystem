import { formatMediaUploadLimit, useMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';
import { usePatientRefresh } from '../../components/layout/patient-refresh';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  getMyDocuments, 
  downloadMyDocument,
  getRequestedDocuments,
  uploadRequestedDocument,
} from '../../services/documents-service';
import { axiosRequest, bannerService } from '../../packages-core-adapter';
import { usePatientNotifications } from '../notification/notification-context';
import { Check, CheckCircle2, ChevronDown, CircleAlert, ClipboardList, Clock, Download, Eye, FileCheck, FileText, FolderOpen, Inbox, Lightbulb, Loader2, Send, Upload, UploadCloud, X } from 'lucide-react';

function DocumentPagination({ page, totalPages, onChange, label }) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label={`${label} pages`} className="mt-4 rounded-xl border border-solid border-primary-200 bg-primary-50 p-3 dark:border-primary-700/60 dark:bg-neutral-800">
      <p role="status" className="m-0 mb-2 text-sm font-semibold text-neutral-800 dark:text-neutral-100">{label} · Page {page + 1} of {totalPages}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={page === 0} onClick={() => onChange(page - 1)} className="min-h-11 rounded-full bg-neutral-200 px-4 text-sm font-semibold text-neutral-800 disabled:opacity-50 dark:bg-neutral-700 dark:text-white">Previous</button>
        <button type="button" disabled={page >= totalPages - 1} onClick={() => onChange(page + 1)} className="min-h-11 rounded-full bg-primary-500 px-4 text-sm font-semibold text-neutral-900 disabled:opacity-50">Next</button>
      </div>
    </nav>
  );
}

const TYPE_LABELS = {
  prescription: 'Prescription',
  'medical-certificate': 'Medical Certificate',
  'diagnosis-report': 'Diagnosis Report',
  'staff-report': 'Staff Report',
};

const TYPE_STYLES = {
  prescription: 'bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300',
  'medical-certificate': 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
  'diagnosis-report': 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300',
  'staff-report': 'bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300',
};

// Solid icon tile colour per document type
const TYPE_TILES = {
  prescription: 'bg-primary-500',
  'medical-certificate': 'bg-blue-500',
  'diagnosis-report': 'bg-green-600',
  'staff-report': 'bg-purple-500',
};

const STATUS_STYLES = {
  Requested: 'bg-primary-100 text-primary-700 dark:bg-primary-500/15 dark:text-primary-300',
  Pending: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  Recorded: 'bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300',
  Rejected: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
};

function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.Requested;
  const label = status === 'Recorded' ? 'Approved' : status;
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${style}`}>
      {label}
    </span>
  );
}

/**
 * Status filter dropdown — shows the selected status,
 * opens a menu with every status. Closes on outside click or Escape.
 */
function StatusDropdown({ options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const current = options.find((o) => o.id === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative w-full sm:w-fit sm:shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Request status: ${current.label}`}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-xl border border-solid bg-neutral-50 px-3.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-700 dark:bg-neutral-900 dark:focus-visible:outline-primary-400 sm:h-10 sm:min-h-0 sm:bg-white sm:dark:bg-neutral-800 ${
          open
            ? 'border-primary-500 ring-2 ring-primary-500/20'
            : 'border-neutral-200 dark:border-neutral-600 sm:border-neutral-300 sm:hover:border-primary-500 sm:dark:border-neutral-600'
        }`}
      >
        <span className="mr-auto text-neutral-500 dark:text-neutral-400 sm:mr-0">Status</span>
        <span className="font-semibold text-neutral-800 dark:text-neutral-100">{current.label}</span>
        <ChevronDown aria-hidden="true" className={`ml-1 h-4 w-4 shrink-0 text-neutral-500 transition-transform dark:text-neutral-400 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label="Request status"
          className="absolute right-0 z-30 m-0 mt-2 w-full list-none space-y-0.5 rounded-xl border border-solid border-neutral-200 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-neutral-800 sm:w-auto sm:min-w-[10rem]"
        >
          {options.map(({ id, label }) => {
            const selected = id === value;
            return (
              <li key={id} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => { onChange(id); setOpen(false); }}
                  className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-3 py-2 text-left text-sm transition-colors sm:min-h-0 ${
                    selected
                      ? 'bg-primary-50 font-semibold text-neutral-800 dark:bg-primary-500/15 dark:text-neutral-100 sm:bg-neutral-100 sm:dark:bg-neutral-700'
                      : 'bg-transparent text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-600'
                  }`}
                >
                  {label}
                  <Check aria-hidden="true" className={`h-4 w-4 shrink-0 text-primary-900 dark:text-primary-400 sm:text-primary-500 sm:dark:text-primary-500 ${selected ? '' : 'invisible'}`} strokeWidth={3} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: '2-digit',
  });
}

function formatDateTime(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString('en-PH', {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}

export default function MyDocumentsPage() {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const [documents, setDocuments] = useState([]);
  const [requestedDocs, setRequestedDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(null);
  const [uploading, setUploading] = useState(null);
  const [submitting, setSubmitting] = useState(null);
  const [uploadProgress, setUploadProgress] = useState({});
  const [filter, setFilter] = useState('requested');
  const [requestPage, setRequestPage] = useState(0);
  const [openRequestId, setOpenRequestId] = useState(null);
  const [issuedPage, setIssuedPage] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  // Staged files: { documentId: { file: File, fileId: string (staged UUID) } }
  const [stagedFiles, setStagedFiles] = useState({});
  const stagedFilesRef = useRef({});
  const mountedRef = useRef(true);
  const actionLocksRef = useRef(new Set());

  const unstage = (fileId) => axiosRequest.delete(`/media/unstage/${fileId}`).catch(() => {});

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      Object.values(stagedFilesRef.current).forEach(({ fileId }) => { void unstage(fileId); });
      stagedFilesRef.current = {};
    };
  }, []);

  const { subscribe } = usePatientNotifications();

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const docs = await getMyDocuments();
      setDocuments(docs);
    } catch (err) {
      setError(err.message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRequestedDocuments = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const docs = await getRequestedDocuments();
      setRequestedDocs(docs);
    } catch (err) {
      console.error('Failed to load requested documents:', err);
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    loadDocuments();
    loadRequestedDocuments();
  }, [loadDocuments, loadRequestedDocuments]);

  usePatientRefresh(() => Promise.all([loadDocuments(), loadRequestedDocuments()]));

  // Subscribe to document notifications to auto-refresh the lists
  useEffect(() => {
    const unsubscribeRequested = subscribe('document:requested', () => {
      console.log('Document requested - refreshing requested documents');
      loadRequestedDocuments();
    });
    
    const unsubscribeApproved = subscribe('document:approved', () => {
      console.log('Document approved - refreshing requested documents');
      loadRequestedDocuments();
    });
    
    const unsubscribeRejected = subscribe('document:rejected', () => {
      console.log('Document rejected - refreshing requested documents');
      loadRequestedDocuments();
    });
    
    const unsubscribeCancelled = subscribe('document:cancelled', () => {
      console.log('Document cancelled - refreshing requested documents');
      loadRequestedDocuments();
    });

    const unsubscribeArchived = subscribe('document:archived', () => {
      loadDocuments();
      loadRequestedDocuments();
    });
    const unsubscribeNew = subscribe('document:new', () => {
      console.log('New document available - refreshing my documents');
      loadDocuments();
    });

    return () => {
      unsubscribeRequested();
      unsubscribeApproved(); 
      unsubscribeRejected();
      unsubscribeCancelled();
      unsubscribeNew();
      unsubscribeArchived();
    };
  }, [subscribe, loadRequestedDocuments, loadDocuments]);

  const uploadFileToStaging = async (file) => {
    const sizeError = getFileSizeError(file, fileSizeMB);
    if (sizeError) throw new Error(sizeError);
    const body = new FormData();
    body.append('file', file);

    const response = await axiosRequest.post('/media/stage', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });

    if (!response.data?.fileId) {
      throw new Error('File upload failed - no fileId returned');
    }

    return response.data.fileId;
  };

  const handleFileSelect = async (documentId, file) => {
    if (!file) return;

    setUploading(documentId);
    setError('');
    setUploadProgress(prev => ({ ...prev, [documentId]: 0 }));

    try {
      // Stage the file (upload to temporary storage)
      setUploadProgress(prev => ({ ...prev, [documentId]: 50 }));
      const fileUUID = await uploadFileToStaging(file);

      if (!mountedRef.current) {
        await unstage(fileUUID);
        return;
      }
      const previous = stagedFilesRef.current[documentId];
      if (previous) void unstage(previous.fileId);
      stagedFilesRef.current = { ...stagedFilesRef.current, [documentId]: { file, fileId: fileUUID } };

      setUploadProgress(prev => ({ ...prev, [documentId]: 100 }));

      // Store staged file info - do NOT submit yet
      setStagedFiles(prev => ({
        ...prev,
        [documentId]: { file, fileId: fileUUID },
      }));

      // Clear progress after a brief delay
      setTimeout(() => {
        setUploadProgress(prev => {
          const next = { ...prev };
          delete next[documentId];
          return next;
        });
      }, 500);
    } catch (err) {
      setError(err.message || 'Failed to upload file.');
      setUploadProgress(prev => {
        const next = { ...prev };
        delete next[documentId];
        return next;
      });
    } finally {
      setUploading(null);
    }
  };

  // Manual submit - patient must click Submit to send staged file
  const handleSubmit = async (documentId) => {
    const staged = stagedFiles[documentId];
    if (!staged?.fileId) {
      setError('No file selected. Please select a file first.');
      return;
    }

    setSubmitting(documentId);
    setError('');
    delete stagedFilesRef.current[documentId];

    try {
      await uploadRequestedDocument(documentId, staged.fileId);

      delete stagedFilesRef.current[documentId];

      // Clear staged file
      setStagedFiles(prev => {
        const next = { ...prev };
        delete next[documentId];
        return next;
      });

      // Reload both lists
      await Promise.all([loadDocuments(), loadRequestedDocuments()]);
    } catch (err) {
      if (mountedRef.current) stagedFilesRef.current[documentId] = staged;
      else void unstage(staged.fileId);
      setError(err.message || 'Failed to submit document.');
    } finally {
      setSubmitting(null);
    }
  };

  // Cancel staged file
  const handleCancelStaged = (documentId) => {
    const staged = stagedFilesRef.current[documentId];
    if (staged) void unstage(staged.fileId);
    delete stagedFilesRef.current[documentId];
    setStagedFiles(prev => {
      const next = { ...prev };
      delete next[documentId];
      return next;
    });
  };

  const handleDownload = async (doc) => {
    const lockKey = `doc:${doc.id}`;
    if (actionLocksRef.current.has(lockKey)) return;
    actionLocksRef.current.add(lockKey);
    setDownloading(doc.id);
    try {
      const blob = await downloadMyDocument(doc, { mode: 'download' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${doc.templateType || 'document'}_${formatDate(doc.createdAt).replace(/\s/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      const message = err?.message || 'Failed to download document.';
      setError(message);
      bannerService.showBanner({ type: 'error', message });
    } finally {
      setDownloading(null);
      actionLocksRef.current.delete(lockKey);
    }
  };

  const handleView = async (doc) => {
    const lockKey = `doc:${doc.id}`;
    if (actionLocksRef.current.has(lockKey)) return;
    actionLocksRef.current.add(lockKey);
    setDownloading(doc.id);
    try {
      const blob = await downloadMyDocument(doc, { mode: 'view' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
    } catch (err) {
      const message = err?.message || 'Failed to open document.';
      setError(message);
      bannerService.showBanner({ type: 'error', message });
    } finally {
      setDownloading(null);
      actionLocksRef.current.delete(lockKey);
    }
  };

  const getFilteredRequestedDocs = () => {
    if (filter === 'requested') {
      // Documents that need patient upload (status = Requested)
      return requestedDocs.filter(d => d.submission?.status === 'Requested');
    }
    if (filter === 'pending') {
      // Documents awaiting staff review
      return requestedDocs.filter(d => d.submission?.status === 'Pending');
    }
    if (filter === 'recorded') {
      return requestedDocs.filter(d => ['Recorded', 'Rejected'].includes(d.submission?.status));
    }
    return requestedDocs;
  };

  const filteredRequested = getFilteredRequestedDocs();
  const requestedCount = requestedDocs.filter(d => d.submission?.status === 'Requested').length;
  const pendingCount = requestedDocs.filter(d => d.submission?.status === 'Pending').length;
  const recordedCount = requestedDocs.filter(d => ['Recorded', 'Rejected'].includes(d.submission?.status)).length;

  // For the "My Documents" section, show all documents (issued documents)
  const filtered = documents;
  const requestPages = Math.ceil(filteredRequested.length / 4);
  const issuedPages = Math.ceil(filtered.length / 4);
  const currentRequestPage = Math.min(requestPage, Math.max(0, requestPages - 1));
  const currentIssuedPage = Math.min(issuedPage, Math.max(0, issuedPages - 1));

  const FILTER_TABS = [
    { id: 'requested', label: 'Requested', hint: 'Needs your upload', count: requestedCount, Icon: Upload, tile: 'bg-primary-500' },
    { id: 'pending', label: 'Pending', hint: 'Waiting for clinic review', count: pendingCount, Icon: Clock, tile: 'bg-amber-500' },
    { id: 'recorded', label: 'Reviewed', hint: 'Approved or rejected', count: recordedCount, Icon: CheckCircle2, tile: 'bg-green-600' },
  ];
  const pillBtn = 'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
  const nothingYet = !loading && !loadingRequests && requestedDocs.length === 0 && documents.length === 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Banner (same style as the other pages) */}
      <header className="relative overflow-hidden rounded-2xl bg-primary-500 dark:bg-neutral-800 dark:ring-1 dark:ring-inset dark:ring-neutral-600 px-5 py-5 sm:px-7 sm:py-6">
        <span aria-hidden="true" className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/25 dark:bg-white/5" />
        <span aria-hidden="true" className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/20 dark:bg-white/5" />
        <div className="relative flex items-start justify-between gap-4 sm:items-center">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-white/25 dark:bg-primary-500/15 dark:text-primary-400 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
              <FolderOpen aria-hidden="true" className="h-3 w-3" />
              Health records
            </p>
            <h1 className="m-0 mt-2 font-heading text-2xl font-bold leading-tight text-white dark:text-white sm:text-3xl">My Documents</h1>
            <p className="m-0 mt-1 text-sm text-white/90 dark:text-neutral-300">Track document requests and download your issued documents</p>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <div aria-hidden="true" className="mr-2 hidden items-center gap-3 lg:flex">
              <span className="grid h-12 w-12 -rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-blue-500 shadow-md dark:text-blue-400"><Upload className="h-6 w-6" /></span>
              <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-primary-600 shadow-md dark:text-primary-400"><FileText className="h-8 w-8" /></span>
              <span className="grid h-12 w-12 rotate-12 place-items-center rounded-2xl bg-white dark:bg-neutral-700 text-green-500 shadow-md dark:text-green-400"><Download className="h-6 w-6" /></span>
            </div>
          </div>
        </div>
      </header>

      <section className="rounded-2xl border border-solid border-primary-200 bg-primary-50 dark:border-neutral-700 dark:bg-neutral-800">
        <button type="button" aria-expanded={guideOpen} aria-controls="document-guide" onClick={() => setGuideOpen(open => !open)} className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-transparent px-4 py-3 text-left">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-500 text-white"><Lightbulb className="h-5 w-5" /></span>
          <h2 className="m-0 flex-1 text-sm font-bold text-neutral-800 dark:text-neutral-100">How Documents Work</h2>
          <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{guideOpen ? 'Hide' : 'Show'}</span>
          <ChevronDown aria-hidden="true" className={`h-4 w-4 text-neutral-500 ${guideOpen ? 'rotate-180' : ''}`} />
        </button>
        {guideOpen && <ol id="document-guide" className="m-0 grid list-none gap-2 px-4 pb-4 pt-1 lg:grid-cols-2">
          {['Check Document Requests for files the clinic has requested.', 'Choose a supported file and submit it for staff review.', 'Check the status and any staff feedback. If a document is rejected, wait for a new request before uploading again.', 'Open or download available clinic-issued documents below.'].map(step => (
            <li key={step} className="flex items-start gap-2.5 rounded-xl bg-white px-3 py-2.5 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"><Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-600" /><span>{step}</span></li>
          ))}
        </ol>}
      </section>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-solid border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
          <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Document Requests */}
      {requestedDocs.length > 0 && (
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-500 text-white shadow-sm">
                <ClipboardList className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">Document Requests</h2>
                <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">Documents your clinic asked you to upload</p>
              </div>
            </div>

            {/* Status filter dropdown */}
            <StatusDropdown options={FILTER_TABS} value={filter} onChange={value => { setFilter(value); setRequestPage(0); setOpenRequestId(null); }} />
          </div>

          {/* Documents List */}
          {loadingRequests ? (
            <div className="py-12 text-center text-neutral-500 dark:text-neutral-400">
              <Loader2 aria-hidden="true" className="mx-auto mb-3 h-8 w-8 animate-spin text-primary-500" />
              <p className="m-0 text-sm">Loading documents...</p>
            </div>
          ) : filteredRequested.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-neutral-200 px-4 py-8 text-center dark:border-neutral-700">
              <span aria-hidden="true" className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-green-100 text-green-600 dark:bg-green-500/15 dark:text-green-400">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <p className="m-0 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                {filter === 'requested' && 'No requested documents'}
                {filter === 'pending' && 'No pending documents'}
                {filter === 'recorded' && 'No reviewed documents'}
              </p>
              <p className="m-0 mt-1 text-xs text-neutral-500 dark:text-neutral-400">You're all caught up here.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequested.slice(currentRequestPage * 4, currentRequestPage * 4 + 4).map((doc) => {
                const progress = uploadProgress[doc.id];
                const isUploading = uploading === doc.id;
                const isSubmitting = submitting === doc.id;
                const stagedFile = stagedFiles[doc.id];
                const status = doc.submission?.status || 'Requested';
                const canUpload = status === 'Requested';
                const needsReview = status === 'Pending';
                const isApproved = status === 'Recorded';
                const isRejected = status === 'Rejected';
                const tone = isApproved
                  ? { card: 'border-green-200 dark:border-green-800/60', tile: 'bg-green-600', Icon: Check }
                  : isRejected
                    ? { card: 'border-red-200 dark:border-red-800/60', tile: 'bg-red-500', Icon: X }
                    : needsReview
                      ? { card: 'border-amber-200 dark:border-amber-800/60', tile: 'bg-amber-500', Icon: Clock }
                      : { card: 'border-primary-200 dark:border-primary-500/30', tile: 'bg-primary-500', Icon: FileText };
                const ToneIcon = tone.Icon;
                const isOpen = String(openRequestId) === String(doc.id);

                return (
                  <div key={doc.id} className={`rounded-2xl border border-solid bg-white p-3.5 dark:bg-neutral-800 sm:p-4 ${tone.card}`}>
                    <button type="button" aria-expanded={isOpen} aria-controls={`document-request-details-${doc.id}`} onClick={() => setOpenRequestId(current => String(current) === String(doc.id) ? null : doc.id)} className="flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl border-0 bg-transparent p-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-500">
                        <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white shadow-sm ${tone.tile}`}>
                          <ToneIcon className="h-5 w-5" strokeWidth={isApproved || isRejected ? 3 : 2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block [overflow-wrap:anywhere] text-base font-bold leading-snug text-neutral-800 dark:text-neutral-100">{doc.label}</span>
                          {doc.description?.trim() && (
                            <span className="mt-1 block whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{doc.description}</span>
                          )}
                          <span className="mt-1 block break-words [overflow-wrap:anywhere] text-xs font-medium text-neutral-600 dark:text-neutral-400">
                            {status === 'Requested' || status === 'Pending' ? 'Requested' : 'Reviewed'} by {doc.submission?.recordedBy?.name && doc.submission.recordedBy.name !== 'Unknown' ? doc.submission.recordedBy.name : 'clinic staff'}
                          </span>
                      </span>
                      <ChevronDown aria-hidden="true" className={`mt-1 h-5 w-5 shrink-0 text-neutral-500 transition-transform dark:text-neutral-400 ${isOpen ? 'rotate-180' : ''}`} />
                    </button>

                    <div id={`document-request-details-${doc.id}`} hidden={!isOpen}>
                      {status !== 'Requested' && <div className="mt-3 flex flex-wrap items-center gap-2">
                        <StatusBadge status={status} />
                        {doc.submission?.submittedAt && needsReview && <span className="text-xs text-neutral-500 dark:text-neutral-400">Submitted: {formatDate(doc.submission.submittedAt)}</span>}
                      </div>}

                    {/* Notes - show when staff added notes (for any status) */}
                    {status === 'Requested' && doc.rejectedSubmissions?.[0]?.notes && (
                      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-solid border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-200">
                        <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                        <span>Previous rejection: {doc.rejectedSubmissions[0].notes}</span>
                      </div>
                    )}
                    {doc.submission?.notes && (
                      <div className={`mt-3 rounded-xl border border-solid px-3 py-2 text-sm ${
                        status === 'Requested' ? 'border-primary-200 bg-primary-50 dark:border-primary-500/30 dark:bg-primary-500/10' :
                        isApproved ? 'border-green-200 bg-green-50 dark:border-green-800/60 dark:bg-green-950/40' :
                        'border-neutral-200 bg-neutral-100/70 dark:border-neutral-700 dark:bg-neutral-700/60'
                      }`}>
                        <p className={`m-0 mb-1 text-[10px] font-semibold uppercase tracking-wider ${
                          status === 'Requested' ? 'text-primary-700 dark:text-primary-400' :
                          isApproved ? 'text-green-700 dark:text-green-400' :
                          'text-neutral-500 dark:text-neutral-400'
                        }`}>
                          {status === 'Requested' ? 'Request Details' :
                           isApproved ? 'Staff Notes' :
                           'Additional Notes'}
                        </p>
                        <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed text-neutral-800 dark:text-neutral-100">
                          {doc.submission.notes}
                        </p>
                      </div>
                    )}

                    {/* Status Messages - only show if no notes */}
                    {needsReview && !doc.submission?.notes && (
                      <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-solid border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                        <Clock aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-500" />
                        Under review — you'll be notified once approved
                      </div>
                    )}
                    {isApproved && !doc.submission?.notes && (
                      <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-solid border-green-200 bg-green-50 p-3 text-sm font-medium text-green-800 dark:border-green-800/60 dark:bg-green-950/40 dark:text-green-200">
                        <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
                        Approved and recorded — no action required
                      </div>
                    )}

                    {/* Upload Area - only show if status is Requested */}
                    {canUpload && (
                      <div className="relative mt-3 focus-within:rounded-xl focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-neutral-900">
                        {stagedFile ? (
                          // File is staged - show file info with Submit/Cancel buttons
                          <div className="rounded-xl border border-solid border-green-200 bg-green-50 p-3 dark:border-green-800/60 dark:bg-green-950/40 sm:p-4">
                            <div className="mb-3 flex items-center gap-3">
                              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-green-600 text-white">
                                <FileCheck className="h-5 w-5" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="m-0 truncate text-sm font-semibold text-neutral-800 dark:text-neutral-100">
                                  {stagedFile.file.name}
                                </p>
                                <p className="m-0 text-xs text-green-700 dark:text-green-400">
                                  {(stagedFile.file.size / 1024).toFixed(1)} KB • Ready to submit
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleCancelStaged(doc.id)}
                                disabled={isSubmitting}
                                className={`${pillBtn} flex-1 bg-white px-4 py-2.5 text-sm text-neutral-700 hover:bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700`}
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleSubmit(doc.id)}
                                disabled={isSubmitting}
                                className={`${pillBtn} flex-[2] bg-primary-500 px-4 py-2.5 text-sm text-neutral-800 hover:bg-primary-600`}
                              >
                                {isSubmitting ? (
                                  <>
                                    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                                    Submitting...
                                  </>
                                ) : (
                                  <>
                                    <Send aria-hidden="true" className="h-4 w-4" />
                                    Submit Document
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          // No file staged - show upload area
                          <>
                            <input
                              type="file"
                              id={`file-upload-${doc.id}`}
                              accept="image/*,application/pdf"
                              onChange={(e) => handleFileSelect(doc.id, e.target.files[0])}
                              disabled={isUploading}
                              className="sr-only"
                            />
                            <label
                              htmlFor={`file-upload-${doc.id}`}
                              className={`block w-full rounded-xl border-2 border-dashed px-4 py-4 text-center transition-colors sm:py-5 ${
                                isUploading
                                  ? 'cursor-not-allowed border-neutral-300 bg-neutral-50 opacity-60 dark:border-neutral-600 dark:bg-neutral-800/40'
                                  : 'cursor-pointer border-primary-300 bg-primary-50/40 hover:border-primary-500 hover:bg-primary-50 dark:border-primary-500/40 dark:bg-primary-500/5 dark:hover:bg-primary-500/10'
                              }`}
                            >
                              {isUploading ? (
                                <div className="space-y-2">
                                  <Loader2 aria-hidden="true" className="mx-auto h-8 w-8 animate-spin text-primary-500" />
                                  <p className="m-0 text-sm font-semibold text-primary-700 dark:text-primary-400">
                                    Uploading... {progress || 0}%
                                  </p>
                                </div>
                              ) : (
                                <div className="flex items-center gap-3 text-left">
                                  <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary-500 text-white shadow-sm">
                                    <UploadCloud className="h-5 w-5" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="m-0 text-sm font-bold text-neutral-800 dark:text-neutral-100">
                                      Upload your document
                                    </p>
                                    <p className="m-0 mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                                      Choose a PDF or image{uploadLimit}
                                    </p>
                                  </div>
                                </div>
                              )}
                            </label>
                          </>
                        )}
                      </div>
                    )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <DocumentPagination page={currentRequestPage} totalPages={requestPages} onChange={page => { setRequestPage(page); setOpenRequestId(null); }} label="Document requests" />
        </section>
      )}

      {/* Loading */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-neutral-200/70 dark:bg-neutral-700" />
          ))}
        </div>
      )}

      {/* Nothing at all yet */}
      {nothingYet && (
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white px-5 py-12 text-center dark:border-neutral-700 dark:bg-neutral-800">
          <span aria-hidden="true" className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-blue-500 text-white shadow-sm">
            <FolderOpen className="h-7 w-7" />
          </span>
          <h2 className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">No documents yet</h2>
          <p className="m-0 mx-auto mt-1 max-w-sm text-sm text-neutral-500 dark:text-neutral-400">
            Document requests from the clinic and documents issued to you will show up here.
          </p>
        </section>
      )}

      {/* My Documents Header - Only show if there are documents */}
      {documents.length > 0 && (
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-500 text-white shadow-sm">
                <FileText className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">Issued Documents</h2>
                <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">
                  View and download documents issued by your healthcare provider
                </p>
              </div>
            </div>
          </div>

          {/* Document list */}
          <div className="space-y-3">
            {filtered.slice(currentIssuedPage * 4, currentIssuedPage * 4 + 4).map(doc => (
              <div
                key={doc.id}
                className="flex flex-col gap-3 rounded-2xl border border-solid border-neutral-200 p-4 transition-colors hover:border-primary-300 dark:border-neutral-700 dark:hover:border-primary-500/40 sm:flex-row sm:items-center sm:gap-4"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                  {/* Icon */}
                  <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white ${TYPE_TILES[doc.templateType] || 'bg-neutral-500'}`}>
                    <FileText className="h-5 w-5" />
                  </span>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TYPE_STYLES[doc.templateType] || 'bg-neutral-100 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-300'}`}>
                        {TYPE_LABELS[doc.templateType] || doc.templateType}
                      </span>
                      {doc.description && (
                        <span className="min-w-0 truncate text-xs text-neutral-500 dark:text-neutral-400">{doc.description}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      <span>Issued: {formatDateTime(doc.createdAt)}</span>
                      {doc.issuedBy?.name && <span>By: {doc.issuedBy.name}</span>}
                      {doc.expiredAt && <span className="font-medium text-amber-600 dark:text-amber-400">Expires: {formatDate(doc.expiredAt)}</span>}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => handleView(doc)}
                    disabled={downloading === doc.id}
                    className={`${pillBtn} flex-1 bg-neutral-100 px-4 py-2 text-xs text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-600 sm:flex-none`}
                  >
                    <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                    View
                  </button>
                  <button
                    onClick={() => handleDownload(doc)}
                    disabled={downloading === doc.id}
                    className={`${pillBtn} flex-1 bg-primary-500 px-4 py-2 text-xs text-neutral-800 hover:bg-primary-600 sm:flex-none`}
                  >
                    {downloading === doc.id ? (
                      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download aria-hidden="true" className="h-3.5 w-3.5" />
                    )}
                    Download
                  </button>
                </div>
              </div>
            ))}
          </div>
          <DocumentPagination page={currentIssuedPage} totalPages={issuedPages} onChange={setIssuedPage} label="Issued documents" />
        </section>
      )}
    </div>
  );
}
