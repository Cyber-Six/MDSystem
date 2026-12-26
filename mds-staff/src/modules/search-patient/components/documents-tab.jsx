import { uploadFile, unstageFile } from '../../health-chat/health-chat-service';
import { axiosRequest } from '../../../packages-core-adapter';
import { tutorialStep } from '../../../tutorial/tutorial-steps';
import { Archive, Check, Eye, FileText, Plus, X, ShieldOff, RotateCcw } from 'lucide-react';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import PatientSectionCard from './section-card';
import UnderlineTabs from '../../../components/ui/UnderlineTabs';
import {
  getRequiredDocuments,
  getGeneratedDocuments,
  downloadGeneratedDocumentBlob,
  viewGeneratedDocumentBlob,
  requestDocument,
  approveDocument,
  rejectDocument,
  archiveDocument,
  cancelDocument,
  viewDocumentFile,
} from '../../../services/document-service';
import ConfirmationModal from '../../../components/modals/ConfirmationModal';
import { useStaffNotifications } from '../../notification/notification-context';

const STATUS_STYLES = {
  Recorded:  'bg-success-100 dark:bg-success-900/30 text-success-700 dark:text-success-400',
  Pending:   'bg-warning-100 dark:bg-warning-900/30 text-warning-700 dark:text-warning-400',
  Requested: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-400',
  Rejected:  'bg-error-100 dark:bg-error-900/30 text-error-700 dark:text-error-400',
  Archived:  'bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-200',
  Missing:   'bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-200',
};

const DOCUMENT_PAGE_SIZE = 10;

/* Compact row tokens for the document list */
const META_TEXT = 'm-0 mt-0.5 break-words text-[11px] leading-4 text-secondary-600 dark:text-neutral-300';
const NOTE_INPUT = 'h-7 min-w-[12rem] flex-1 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-0 text-xs text-secondary-800 placeholder:text-secondary-400 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white dark:placeholder:text-neutral-500';
const BUTTON_BASE = 'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500 disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_PRIMARY = `${BUTTON_BASE} bg-primary-500 text-white hover:bg-primary-600`;
const BUTTON_SUCCESS = `${BUTTON_BASE} bg-success-600 text-white hover:bg-success-700`;
const BUTTON_DANGER = `${BUTTON_BASE} bg-error-600 text-white hover:bg-error-700`;
const BUTTON_DANGER_SOFT = `${BUTTON_BASE} border border-error-300 bg-error-50 text-error-700 hover:bg-error-100 dark:border-error-800 dark:bg-error-900/20 dark:text-error-300 dark:hover:bg-error-900/40`;
const BUTTON_NEUTRAL = `${BUTTON_BASE} border border-neutral-200 text-secondary-700 hover:bg-neutral-100 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700`;

const Spinner = () => (
  <span aria-hidden="true" className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
);

const DocumentIcon = () => (
  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-neutral-100 dark:bg-neutral-700">
    <FileText aria-hidden="true" className="h-4 w-4 text-secondary-400 dark:text-neutral-400" />
  </span>
);

function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || STATUS_STYLES.Missing;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded whitespace-nowrap ${style}`}>
      {status}
    </span>
  );
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: '2-digit',
  });
}

function formatTemplateType(templateType) {
  if (!templateType) return 'Generated Document';
  return String(templateType)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

// Document Preview Modal Component
function DocumentPreviewModal({ isOpen, onClose, fileUrl, fileType, fileName }) {
  const [zoom, setZoom] = useState(100);
  const viewport = useRef(null);
  const focus = useRef(null);
  const [pickPoint, setPickPoint] = useState(false);
  useEffect(() => { setZoom(100); setPickPoint(false); }, [fileUrl, isOpen]);
  function magnify(event) {
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    focus.current = {
      target,
      x: event.detail ? (event.clientX - rect.left) / rect.width : 0.5,
      y: event.detail ? (event.clientY - rect.top) / rect.height : 0.5,
    };
    setZoom(zoom >= 250 ? 100 : Math.min(250, zoom + 75));
    setPickPoint(false);
  }
  React.useLayoutEffect(() => {
    const point = focus.current;
    const box = viewport.current;
    focus.current = null;
    if (!box) return;
    if (zoom === 100) {
      box.scrollTo(0, 0);
      return;
    }
    if (!point) return;
    const rect = point.target.getBoundingClientRect();
    const bounds = box.getBoundingClientRect();
    box.scrollBy(rect.left - bounds.left + rect.width * point.x - box.clientWidth / 2,
      rect.top - bounds.top + rect.height * point.y - box.clientHeight / 2);
  }, [zoom]);
  if (!isOpen) return null;

  // Detect file type from MIME or filename
  const isPdf = fileType === 'application/pdf' || fileName?.toLowerCase().endsWith('.pdf');
  const isImage = fileType?.startsWith('image/') || /\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(fileName || '');

  return (
    <div data-tutorial-dialog="" data-tutorial-view="record-document-preview" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div 
        className="relative flex max-h-[92dvh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-neutral-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900">
          <h3 className="text-sm font-medium text-secondary-800 dark:text-white truncate">
            {fileName || 'Document Preview'}
          </h3>
          <div className="flex items-center gap-2">
            <a
              href={fileUrl}
              {...tutorialStep("download", "Document preview", "Review the document in this window. Use Download to save a copy or close the preview to return to the record.")}
              download={fileName}
              className="px-3 py-1.5 text-xs font-medium text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 hover:bg-primary-100 dark:hover:bg-primary-900/40 rounded transition-colors"
            >
              Download
            </a>
            <button
              onClick={onClose}
              className="p-1.5 text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded transition-colors"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-neutral-500/30 px-3 py-2 text-sm">
          <button type="button" className="rounded border px-3 py-1 disabled:opacity-50" disabled={zoom <= 75} onClick={() => setZoom(zoom - 25)}>Zoom out</button>
          <button type="button" className="rounded border px-3 py-1 tabular-nums" onClick={() => setZoom(100)} aria-label={`Reset zoom, currently ${zoom}%`}>{zoom}%</button>
          <button type="button" className="rounded border px-3 py-1 disabled:opacity-50" disabled={zoom >= 250} onClick={() => setZoom(zoom + 25)}>Zoom in</button>
        </div>
        {!isImage && <button type="button" aria-pressed={pickPoint} className="py-2 text-sm" onClick={() => setPickPoint(!pickPoint)}>
          {pickPoint ? 'Click a point to zoom or press here to cancel' : 'Zoom to a point'}
        </button>}
        <div ref={viewport} className="min-h-0 overflow-auto bg-neutral-100 dark:bg-neutral-900">
          <div className="relative" style={{ zoom: zoom / 100, width: `${Math.max(100, zoom)}%` }}>
          {!isImage && <button type="button" aria-label="Magnify selected point" tabIndex={pickPoint ? 0 : -1}
            aria-hidden={!pickPoint} onClick={magnify}
            className={`absolute inset-0 z-10 cursor-zoom-in ${pickPoint ? '' : 'invisible pointer-events-none'}`} />}
          {isImage ? (
            <div className="flex items-center justify-center p-4 min-h-[400px]">
              <button type="button" onClick={magnify} aria-label={zoom >= 250 ? 'Reset zoom' : 'Zoom here'}
                className={zoom >= 250 ? 'cursor-zoom-out' : 'cursor-zoom-in'}>
              <img
                src={fileUrl}
                alt="Document Preview"
                className="max-w-full max-h-[80vh] object-contain rounded shadow-lg"
              />
              </button>
            </div>
          ) : isPdf ? (
            <iframe
              src={fileUrl}
              title="Document Preview"
              className="w-full h-[80vh] border-0"
            />
          ) : (
            // For unknown types, try iframe first (works for many formats)
            <iframe
              src={fileUrl}
              title="Document Preview"
              className="w-full h-[80vh] border-0"
              onError={(e) => {
                // If iframe fails, show download option
                e.target.style.display = 'none';
                e.target.nextSibling.style.display = 'flex';
              }}
            />
          )}
          {/* Fallback download UI (hidden by default) */}
          {!isImage && !isPdf && (
            <div className="hidden flex-col items-center justify-center p-8 text-center h-[80vh]">
              <svg className="w-16 h-16 text-neutral-400 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="text-neutral-600 dark:text-neutral-400 mb-4">
                Preview not available for this file type
              </p>
              <a
                href={fileUrl}
                download={fileName}
                className="px-4 py-2 text-sm font-medium text-white bg-primary-500 hover:bg-primary-600 rounded-lg transition-colors"
              >
                Download File
              </a>
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PatientDocumentsTab({ patient, actions = {} }) {
  const [uploading, setUploading] = useState(null);
  async function submitFile(documentId, file) {
    if (!file || !actions.document_allow_upload || uploading) return;
    setUploading(documentId);
    setError('');
    let fileId;
    try {
      fileId = await uploadFile(file);
      await axiosRequest.post('/documents/required/' + documentId, { patientId, file: fileId });
      fileId = null;
      await loadDocuments();
    } catch (err) {
      if (fileId) await unstageFile(fileId).catch(() => {});
      setError(err.response?.data?.message || err.message || 'Upload failed');
    } finally {
      setUploading(null);
    }
  }
  async function addCustomRequirement(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    try {
      await axiosRequest.post('/documents/required/custom', {
        patientId, label: fields.get('label'), description: fields.get('description')
      });
      event.target.reset();
      await loadDocuments();
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    }
  }
  const canRequest = actions.document_allow_request;
  const canReview = actions.document_allow_review && actions.document_allow_submitted;
  const canArchive = actions.document_allow_archive;
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [requesting, setRequesting] = useState(null);
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [activeSubTab, setActiveSubTab] = useState('non-generated');
  const [filter, setFilter] = useState('All');
  const [searchLabel, setSearchLabel] = useState('');
  const [visibleCount, setVisibleCount] = useState(DOCUMENT_PAGE_SIZE);
  const loadMoreRef = useRef(null);
  const [notes, setNotes] = useState({});
  const [generatedDocuments, setGeneratedDocuments] = useState([]);
  const [generatedLoading, setGeneratedLoading] = useState(false);
  const [changingStatus, setChangingStatus] = useState(null);
  const [revocationDocument, setRevocationDocument] = useState(null);
  const [generatedError, setGeneratedError] = useState('');
  const [downloadingGeneratedId, setDownloadingGeneratedId] = useState(null);
  const [viewingGeneratedId, setViewingGeneratedId] = useState(null);
  
  // Preview modal state
  const [previewModal, setPreviewModal] = useState({ isOpen: false, fileUrl: null, fileType: null, fileName: null });

  // Confirmation modal state
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    type: null, // 'reject', 'archive', 'cancel'
    documentId: null,
    documentLabel: null,
  });

  const patientId = patient?.id;
  const { subscribe } = useStaffNotifications();

  const loadDocuments = useCallback(async () => {
    if (!patientId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const docs = await getRequiredDocuments(patientId);
      setDocuments(docs);
    } catch (err) {
      setError(err.message || 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  const loadGenerated = useCallback(async () => {
    if (!patientId) {
      setGeneratedDocuments([]);
      setGeneratedLoading(false);
      return;
    }

    setGeneratedLoading(true);
    setGeneratedError('');
    try {
      const docs = await getGeneratedDocuments(patientId);
      setGeneratedDocuments(docs);
    } catch (err) {
      setGeneratedError(err.message || 'Failed to load generated documents');
    } finally {
      setGeneratedLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    if (activeSubTab !== 'generated') return;
    loadGenerated();
  }, [activeSubTab, loadGenerated]);

  // Subscribe to document:submitted notifications to auto-refresh this patient's documents
  useEffect(() => {
    if (!patientId) return;

    const unsubscribe = subscribe('document:submitted', (data) => {
      // Only refresh if the notification is for this specific patient
      if (data?.patientId && String(data.patientId) === String(patientId)) {
        console.log('Document submitted for this patient - refreshing documents', {
          notificationPatientId: data.patientId,
          currentPatientId: patientId,
          documentLabel: data?.label
        });
        loadDocuments();
      }
    });

    return unsubscribe;
  }, [subscribe, patientId, loadDocuments]);

  const handleRequest = async (documentId) => {
    if (!canRequest) return;
    setRequesting(documentId);
    setError('');
    try {
      const noteText = notes[documentId] || null;
      await requestDocument(documentId, patientId, noteText);
      setNotes(prev => ({ ...prev, [documentId]: '' }));
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to request document');
    } finally {
      setRequesting(null);
    }
  };

  const handleApprove = async (documentId) => {
    if (!canReview) return;
    setApproving(documentId);
    setError('');
    try {
      const noteText = notes[documentId] || null;
      await approveDocument(documentId, patientId, noteText);
      setNotes(prev => ({ ...prev, [documentId]: '' }));
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to approve document');
    } finally {
      setApproving(null);
    }
  };

  const handleReject = async (documentId, documentLabel) => {
    if (!canReview) return;
    setConfirmModal({
      isOpen: true,
      type: 'reject',
      documentId,
      documentLabel,
    });
  };

  const confirmReject = async (reason) => {
    if (!canReview) return;
    const documentId = confirmModal.documentId;
    setConfirmModal({ isOpen: false, type: null, documentId: null, documentLabel: null });
    setRejecting(documentId);
    setError('');
    try {
      await rejectDocument(documentId, patientId, reason || null);
      setNotes(prev => ({ ...prev, [documentId]: '' }));
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to reject document');
    } finally {
      setRejecting(null);
    }
  };

  const handleArchive = async (documentId, documentLabel) => {
    if (!canArchive) return;
    setConfirmModal({
      isOpen: true,
      type: 'archive',
      documentId,
      documentLabel,
    });
  };

  const confirmArchive = async (archiveNotes) => {
    if (!canArchive) return;
    const documentId = confirmModal.documentId;
    setConfirmModal({ isOpen: false, type: null, documentId: null, documentLabel: null });
    setArchiving(documentId);
    setError('');
    try {
      await archiveDocument(documentId, patientId, archiveNotes || null);
      setNotes(prev => ({ ...prev, [documentId]: '' }));
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to archive document');
    } finally {
      setArchiving(null);
    }
  };

  const handleViewFile = async (fileId, fileName = 'Document') => {
    setViewing(fileId);
    setError('');
    try {
      const blob = await viewDocumentFile(fileId);
      const url = URL.createObjectURL(blob);
      setPreviewModal({
        isOpen: true,
        fileUrl: url,
        fileType: blob.type,
        fileName: fileName,
      });
    } catch {
      setError('Failed to open file');
    } finally {
      setViewing(null);
    }
  };

  const closePreviewModal = () => {
    if (previewModal.fileUrl) {
      URL.revokeObjectURL(previewModal.fileUrl);
    }
    setPreviewModal({ isOpen: false, fileUrl: null, fileType: null, fileName: null });
  };

  const changeRevocation = async doc => {
    const revoked = doc.qrStatus === 'Active';
    setChangingStatus(doc.id);
    setGeneratedError('');
    try {
      await axiosRequest.put(`/documents/generated/${doc.id}/revocation`, { revoked });
      setRevocationDocument(null);
      await loadGenerated();
    } catch (err) {
      setRevocationDocument(null);
      setGeneratedError(err.response?.data?.message || 'Could not update document status. Refresh and try again.');
    } finally {
      setChangingStatus(null);
    }
  };

  const handleDownloadGenerated = async (documentId, templateType) => {
    setDownloadingGeneratedId(documentId);
    setGeneratedError('');
    try {
      const blob = await downloadGeneratedDocumentBlob(documentId, templateType);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${templateType || 'document'}_${documentId}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setGeneratedError(err.message || 'Failed to download generated document');
    } finally {
      setDownloadingGeneratedId(null);
    }
  };

  const handleViewGenerated = async (documentId, templateType) => {
    setViewingGeneratedId(documentId);
    setGeneratedError('');
    try {
      const blob = await viewGeneratedDocumentBlob(documentId, templateType);
      const url = URL.createObjectURL(blob);
      const opened = window.open(url, '_blank', 'noopener,noreferrer');
      if (!opened) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      // Delay revocation so the new tab can fully initialize the PDF object URL.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setGeneratedError(err.message || 'Failed to open generated document');
    } finally {
      setViewingGeneratedId(null);
    }
  };

  const handleCancel = async (documentId, documentLabel) => {
    if (!canRequest) return;
    setConfirmModal({
      isOpen: true,
      type: 'cancel',
      documentId,
      documentLabel,
    });
  };

  const confirmCancel = async () => {
    if (!canRequest) return;
    const documentId = confirmModal.documentId;
    setConfirmModal({ isOpen: false, type: null, documentId: null, documentLabel: null });
    setCancelling(documentId);
    setError('');
    try {
      await cancelDocument(documentId, patientId);
      await loadDocuments();
    } catch (err) {
      setError(err.message || 'Failed to cancel document request');
    } finally {
      setCancelling(null);
    }
  };

  const closeConfirmModal = () => {
    setConfirmModal({ isOpen: false, type: null, documentId: null, documentLabel: null });
  };

  const handleConfirmAction = (notes) => {
    if (confirmModal.type === 'reject') {
      confirmReject(notes);
    } else if (confirmModal.type === 'archive') {
      confirmArchive(notes);
    } else if (confirmModal.type === 'cancel') {
      confirmCancel();
    }
  };

  const getConfirmModalConfig = () => {
    const { type, documentLabel } = confirmModal;
    
    switch (type) {
      case 'reject':
        return {
          title: 'Reject Document',
          message: `Are you sure you want to reject "${documentLabel}"?`,
          description: 'The patient will be notified about this rejection.',
          confirmText: 'Reject',
          variant: 'danger',
          showNotesInput: true,
          notesLabel: 'Rejection Reason',
          notesPlaceholder: 'Enter reason for rejection...',
          notesRequired: false,
        };
      case 'archive':
        return {
          title: 'Archive Document',
          message: `Archive "${documentLabel}"?`,
          description: 'You can request a new document after archiving. This action will move the current document to archived submissions.',
          confirmText: 'Archive',
          variant: 'danger',
          showNotesInput: true,
          notesLabel: 'Archive Notes (Optional)',
          notesPlaceholder: 'Enter notes about why this is being archived...',
          notesRequired: false,
        };
      case 'cancel':
        return {
          title: 'Cancel Document Request',
          message: `Cancel the request for "${documentLabel}"?`,
          description: 'The patient will no longer see this document request.',
          confirmText: 'Cancel Request',
          variant: 'danger',
          showNotesInput: false,
        };
      default:
        return {};
    }
  };

  const getDocStatus = (doc) => {
    // RULE: submission is the CURRENT active submission
    if (!doc.submission) return 'Missing';
    
    // Return the active state this document is in
    return doc.submission.status;
  };

  // For Archived filter, show documents that have archived submissions
  const getFilteredDocs = () => {
    const query = searchLabel.trim().toLowerCase();
    const matchesLabel = (doc) => !query || [doc.label, doc.name, doc.title].some((label) => String(label || '').toLowerCase().includes(query));
    if (filter === 'Archived') {
      // Show documents with archived submissions (historical approved versions)
      return documents.filter(d => 
        d.archivedSubmissions && d.archivedSubmissions.length > 0 && matchesLabel(d)
      );
    }

    if (filter === 'All') {
      return documents.filter(matchesLabel);

    }
    
    if (filter === 'Missing') {
      // Missing = no active submission
      return documents.filter(d => !d.submission && matchesLabel(d));
    }
    
    // For other filters, match by status
    return documents.filter(d => getDocStatus(d) === filter && matchesLabel(d));
  };

  const statuses = ['All', 'Missing', 'Requested', 'Pending', 'Rejected', 'Recorded', 'Archived'];
  const filtered = getFilteredDocs();

  const statusCounts = {
    Missing: documents.filter(d => !d.submission).length,
    Requested: documents.filter(d => getDocStatus(d) === 'Requested').length,
    Pending: documents.filter(d => getDocStatus(d) === 'Pending').length,
    Rejected: documents.filter(d => getDocStatus(d) === 'Rejected').length,
    Recorded: documents.filter(d => getDocStatus(d) === 'Recorded').length,
    // The Archived list shows one row per archived submission
    Archived: documents.reduce((sum, d) => sum + (d.archivedSubmissions?.length ?? 0), 0),
  };
  const generatedSummaryByType = generatedDocuments.reduce((acc, doc) => {
    const key = doc.templateType || 'unknown';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const filteredGeneratedDocuments = generatedDocuments.filter((doc) => {
    const query = searchLabel.trim().toLowerCase();
    const searchableLabels = [
      formatTemplateType(doc.templateType),
      doc.label,
      doc.name,
      doc.title,
      doc.fileName,
      doc.filename,
    ];
    return !query || searchableLabels.some((label) => String(label || '').toLowerCase().includes(query));
  });
  const archivedEntries = filter === 'Archived'
    ? filtered.flatMap((doc) => (doc.archivedSubmissions || []).map((archived, index) => ({ doc, archived, index })))
    : [];
  const nonGeneratedItems = filter === 'Archived' ? archivedEntries : filtered;
  const visibleDocuments = nonGeneratedItems.slice(0, visibleCount);
  const visibleGeneratedDocuments = filteredGeneratedDocuments.slice(0, visibleCount);
  const refreshHandler = activeSubTab === 'generated' ? loadGenerated : loadDocuments;
  const isRefreshing = activeSubTab === 'generated' ? generatedLoading : loading;

  useEffect(() => {
    setVisibleCount(DOCUMENT_PAGE_SIZE);
  }, [searchLabel, filter, activeSubTab, documents, generatedDocuments]);

  useEffect(() => {
    const activeItems = activeSubTab === 'generated' ? filteredGeneratedDocuments : nonGeneratedItems;
    const isLoadingActiveList = activeSubTab === 'generated' ? generatedLoading : loading;
    const sentinel = loadMoreRef.current;
    if (!sentinel || isLoadingActiveList || visibleCount >= activeItems.length || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisibleCount((current) => Math.min(current + DOCUMENT_PAGE_SIZE, activeItems.length));
    }, { rootMargin: '160px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeSubTab, filtered.length, filteredGeneratedDocuments.length, nonGeneratedItems.length, loading, generatedLoading, visibleCount]);

  if (!patientId) {
    return (
      <PatientSectionCard title="Documents">
        <div className="py-8 text-center">
          <p className="text-sm text-secondary-500 dark:text-neutral-400">No patient selected</p>
        </div>
      </PatientSectionCard>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center border-b border-neutral-200 dark:border-neutral-700">
        <UnderlineTabs
          ariaLabel="Document source"
          tabs={[
            { key: 'non-generated', label: 'Patient Documents' },
            { key: 'generated', label: 'Staff Documents' },
          ]}
          activeKey={activeSubTab}
          onChange={setActiveSubTab}
        />
      </div>
      <PatientSectionCard
      title="Documents"
      right={
        <div className="flex items-center gap-2">
          <button
            onClick={refreshHandler}
            disabled={isRefreshing}
            className="p-1.5 text-secondary-400 dark:text-neutral-500 hover:text-secondary-600 dark:hover:text-neutral-300 transition-colors disabled:opacity-50"
            title="Refresh"
          >
            <svg className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <label className="min-w-[220px] flex-1 text-xs font-medium text-secondary-700 dark:text-neutral-200">
          <span className="sr-only">Search documents by title</span>
          <input type="search" value={searchLabel} onChange={(event) => setSearchLabel(event.target.value)} placeholder="Search document title" className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white dark:placeholder:text-neutral-400" />
        </label>
        {activeSubTab !== 'generated' && (
          <label className="text-xs font-medium text-secondary-700 dark:text-neutral-200">
            <span className="sr-only">Filter documents by status</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-secondary-900 focus:outline-none focus:ring-2 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white">
              {statuses.map((status) => <option key={status} value={status}>{status === 'All' ? 'All statuses' : `${status} (${statusCounts[status] ?? 0})`}</option>)}
            </select>
          </label>
        )}
      </div>

      {activeSubTab !== 'generated' && actions.document_allow_custom && actions.labels_allow_edit && (
        <form onSubmit={addCustomRequirement} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <input name="label" required placeholder="Document title" aria-label="Document title" className={NOTE_INPUT} />
          <input name="description" required placeholder="Description" aria-label="Requirement description" className={NOTE_INPUT} />
          <button className={BUTTON_PRIMARY}>Add custom requirement</button>
        </form>
      )}
      {activeSubTab === 'generated' ? (
        <>
          {/* Generated Summary */}
          <p className="m-0 mb-3 text-xs text-secondary-500 dark:text-neutral-400">
            <span className="font-semibold text-secondary-800 dark:text-white">{visibleGeneratedDocuments.length}</span> shown
            {Object.entries(generatedSummaryByType).slice(0, 3).map(([type, count]) => ` · ${formatTemplateType(type)} ${count}`)}
          </p>

          {/* Generated Error */}
          {generatedError && (
            <div className="flex items-center gap-2 p-2 mb-3 bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded text-xs text-error-700 dark:text-error-400">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {generatedError}
            </div>
          )}

          {/* Generated Loading */}
          {generatedLoading && (
            <div className="space-y-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 bg-neutral-100 dark:bg-neutral-700 rounded animate-pulse" />
              ))}
            </div>
          )}

          {/* Generated Empty */}
          {!generatedLoading && filteredGeneratedDocuments.length === 0 && !generatedError && (
            <div className="py-8 text-center">
              <svg className="w-10 h-10 mx-auto text-secondary-300 dark:text-neutral-600 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <p className="text-sm text-secondary-500 dark:text-neutral-400">{searchLabel ? 'No generated documents match that title.' : 'No generated documents yet'}</p>
            </div>
          )}

          {/* Generated List */}
          {!generatedLoading && filteredGeneratedDocuments.length > 0 && (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-700/60 -mx-3 -mb-3">
              {visibleGeneratedDocuments.map((doc) => {
                const unavailable = ['Removed', 'Revoked'].includes(doc.qrStatus);
                const isDownloading = downloadingGeneratedId === doc.id;
                const isViewingGenerated = viewingGeneratedId === doc.id;
                return (
          <div key={doc.id} className="px-3 py-2 hover:bg-neutral-50 dark:hover:bg-neutral-700/30 transition-colors">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium leading-5 text-secondary-800 dark:text-white truncate">
                          {formatTemplateType(doc.templateType)}
                        </p>
                        <p className="text-[11px] leading-4 text-secondary-600 dark:text-neutral-300 mt-0.5">
                          {doc.description || 'System-generated document'}
                        </p>
                        <div className="mt-1 text-[10px] leading-4 text-secondary-600 dark:text-neutral-300 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>Issued: {formatDate(doc.createdAt)}</span>
                          <span>Issuer: {doc.issuedBy?.name || 'Unknown'}</span>
                          <span>Patient: {doc.patient?.name || patient?.name || 'Unknown'}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {doc.qrStatus && <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                          QR {doc.qrStatus} | Expiry {new Date(doc.qrExpiresAt).toLocaleString('en-PH')}
                        </span>}
                        {actions.document_allow_issued && doc.canRevoke && (
                          <button type="button" disabled={changingStatus !== null} onClick={() => setRevocationDocument(doc)}
                            className={doc.qrStatus === 'Revoked' ? BUTTON_SUCCESS : BUTTON_DANGER_SOFT}>
                            {doc.qrStatus === 'Revoked' ? <RotateCcw size={14} /> : <ShieldOff size={14} />}
                            {changingStatus === doc.id ? 'Updating...' : doc.qrStatus === 'Revoked' ? 'Restore' : 'Revoke'}
                          </button>
                        )}
                        {actions.document_allow_issued && !unavailable && <>
                        <button
                          onClick={() => handleViewGenerated(doc.id, doc.templateType)}
                          disabled={isViewingGenerated}
                          className="px-2 py-1 text-[11px] font-medium text-secondary-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-700/70 hover:bg-neutral-200 dark:hover:bg-neutral-600 rounded transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          {isViewingGenerated ? (
                            <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                            </svg>
                          ) : (
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                            </svg>
                          )}
                          View
                        </button>
                        <button
                          onClick={() => handleDownloadGenerated(doc.id, doc.templateType)}
                          disabled={isDownloading}
                          className="px-2 py-1 text-[11px] font-medium text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 hover:bg-primary-100 dark:hover:bg-primary-900/40 rounded transition-colors disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          {isDownloading ? (
                            <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                            </svg>
                          ) : (
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                            </svg>
                          )}
                          Download
                        </button>
                        </>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {!generatedLoading && visibleGeneratedDocuments.length < filteredGeneratedDocuments.length && (
            <div className="py-2 text-center">
              <div ref={loadMoreRef} aria-hidden="true" />
              <button type="button" onClick={() => setVisibleCount((current) => Math.min(current + DOCUMENT_PAGE_SIZE, filteredGeneratedDocuments.length))} className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium text-secondary-700 hover:bg-neutral-100 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700">
                Load more documents
              </button>
            </div>
          )}
        </>
      ) : (
        <>
      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 p-2 mb-3 bg-error-50 dark:bg-error-900/20 border border-error-200 dark:border-error-800 rounded text-xs text-error-700 dark:text-error-400">
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {error}
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="space-y-2">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-14 bg-neutral-100 dark:bg-neutral-700 rounded animate-pulse" />
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && documents.length === 0 && !error && (
        <div className="py-8 text-center">
          <svg className="w-10 h-10 mx-auto text-secondary-300 dark:text-neutral-600 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <p className="text-sm text-secondary-500 dark:text-neutral-400">No document types configured</p>
        </div>
      )}

      {/* Documents List */}
      {!loading && filtered.length > 0 && (
        <ul className="m-0 list-none divide-y divide-neutral-100 overflow-hidden rounded-md border border-neutral-200 p-0 dark:divide-neutral-700/60 dark:border-neutral-700">
          {filter === 'Archived' ? (
            // Special rendering for Archived filter - show each submission as separate item
            visibleDocuments
              .map(({ doc, archived, index: idx }) => {
                // IMPORTANT: Only show archivedSubmissions (never show current submission)
                // Current submission should NEVER have status='Archived'
                return (
                <li key={`${doc.id}-archived-${archived.id}`} className="flex items-start gap-2 px-2.5 py-2">
                    <DocumentIcon />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="m-0 truncate text-sm font-semibold text-secondary-800 dark:text-white">
                          {doc.label} <span className="font-normal text-neutral-500 dark:text-neutral-400">({idx + 1})</span>
                        </p>
                        <StatusBadge status="Archived" />
                      </div>
                      {doc.description && <p className={META_TEXT}>{doc.description}</p>}
                      <p className={META_TEXT}>
                        Archived {formatDate(archived.archivedAt)}
                        {archived.submittedAt && ` · Submitted ${formatDate(archived.submittedAt)}`}
                      </p>
                      {archived.notes && <p className={META_TEXT}><span className="font-medium">Note:</span> {archived.notes}</p>}
                    </div>
                    {archived.file && actions.document_allow_submitted && (
                        <button
                        type="button"
                        onClick={() => handleViewFile(archived.file, `${doc.label} - Archived v${idx + 1}`)}
                        disabled={viewing === archived.file}
                        className={BUTTON_NEUTRAL}
                      >
                        {viewing === archived.file ? <Spinner /> : <Eye aria-hidden="true" className="h-3 w-3" />}
                        View file
                        </button>
                    )}
                  </li>
                );
              })
          ) : (
            // Default rendering for other filters
            visibleDocuments.map((doc) => {
              const status = getDocStatus(doc);
              const isRequesting = requesting === doc.id;
              const isApproving = approving === doc.id;
              const isRejecting = rejecting === doc.id;
              const isArchiving = archiving === doc.id;
              const isViewing = viewing === doc.submission?.file;
              const submittedAt = doc.submission?.submittedAt;

              return (
                <li key={doc.id} className="flex items-start gap-2 px-2.5 py-2">
                  <DocumentIcon />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="m-0 truncate text-sm font-semibold text-secondary-800 dark:text-white">{doc.label}</p>
                      <StatusBadge status={status} />
                      {doc.submission?.status === 'Archived' && (
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300">Archived version</span>
                      )}
                    </div>
                    {doc.description && <p className={META_TEXT}>{doc.description}</p>}
                    {(submittedAt || status === 'Requested') && (
                      <p className={META_TEXT}>
                        {/* Nothing has been uploaded yet for a request, so don't call its date "Submitted" */}
                        {submittedAt && `${status === 'Requested' ? 'Requested' : 'Submitted'} ${formatDate(submittedAt)}`}
                        {status === 'Requested' && (
                          <span className="text-primary-700 dark:text-primary-400">{submittedAt ? ' · ' : ''}Waiting for upload</span>
                        )}
                      </p>
                    )}
                    {doc.submission?.notes && (
                      <p className={META_TEXT}><span className="font-medium">Note:</span> {doc.submission.notes}</p>
                    )}

                    {/* Missing / Rejected: note + Request on one line */}
                    {canRequest && (status === 'Missing' || status === 'Rejected') && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={`Note for ${doc.label}`}
                          value={notes[doc.id] || ''}
                          onChange={(e) => setNotes(prev => ({ ...prev, [doc.id]: e.target.value }))}
                          placeholder="Why is this document needed? (optional)"
                          className={NOTE_INPUT}
                        />
                        <button type="button" onClick={() => handleRequest(doc.id)} disabled={isRequesting} className={BUTTON_PRIMARY}>
                          {isRequesting ? <Spinner /> : <Plus aria-hidden="true" className="h-3 w-3" />}
                          Request
                        </button>
                      </div>
                    )}

                    {/* Pending: review note + decision buttons */}
                    {canReview && status === 'Pending' && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          aria-label={`Review notes for ${doc.label}`}
                          value={notes[doc.id] || ''}
                          onChange={(e) => setNotes(prev => ({ ...prev, [doc.id]: e.target.value }))}
                          placeholder="Review notes (optional)"
                          className={NOTE_INPUT}
                        />
                        <button type="button" onClick={() => handleApprove(doc.id)} disabled={isApproving || isRejecting} className={BUTTON_SUCCESS}>
                          {isApproving ? <Spinner /> : <Check aria-hidden="true" className="h-3 w-3" />}
                          Approve
                        </button>
                        <button type="button" onClick={() => handleReject(doc.id, doc.label)} disabled={isApproving || isRejecting} className={BUTTON_DANGER}>
                          {isRejecting ? <Spinner /> : <X aria-hidden="true" className="h-3 w-3" />}
                          Reject
                        </button>
                        {canRequest && <button type="button" onClick={() => handleCancel(doc.id, doc.label)} disabled={cancelling === doc.id || isApproving || isRejecting} className={BUTTON_NEUTRAL}>
                          {cancelling === doc.id ? <Spinner /> : <X aria-hidden="true" className="h-3 w-3" />}
                          Cancel request
                        </button>}
                      </div>
                    )}

                  </div>

                  {/* Row actions on the right */}
                  {actions.document_allow_upload && ['Missing', 'Requested', 'Rejected'].includes(status) && (
                    <label className={BUTTON_NEUTRAL}>
                      {uploading === doc.id ? 'Uploading?' : 'Upload for review'}
                      <input className="sr-only" type="file" aria-label={'Upload for review: ' + doc.label}
                        accept="application/pdf,image/*" disabled={uploading != null}
                        onChange={event => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          void submitFile(doc.id, file);
                        }} />
                    </label>
                  )}
                  {canRequest && status === 'Requested' && (
                    <button type="button" onClick={() => handleCancel(doc.id, doc.label)} disabled={cancelling === doc.id} className={BUTTON_DANGER_SOFT}>
                      {cancelling === doc.id ? <Spinner /> : <X aria-hidden="true" className="h-3 w-3" />}
                      Cancel request
                    </button>
                  )}
                  {status === 'Pending' && doc.submission?.file && (
                    <button type="button" onClick={() => handleViewFile(doc.submission.file, `${doc.label} - Pending Review`)} disabled={isViewing} className={BUTTON_NEUTRAL}>
                      {isViewing ? <Spinner /> : <Eye aria-hidden="true" className="h-3 w-3" />}
                      View file
                    </button>
                  )}
                  {status === 'Recorded' && doc.submission?.file && (
                    <button type="button" onClick={() => handleViewFile(doc.submission.file, `${doc.label} - Recorded`)} disabled={isViewing} className={BUTTON_NEUTRAL}>
                      {isViewing ? <Spinner /> : <Eye aria-hidden="true" className="h-3 w-3" />}
                      View file
                    </button>
                  )}
                  {status === 'Recorded' && canArchive && (
                    <button type="button" onClick={() => handleArchive(doc.id, doc.label)} disabled={isArchiving} className={BUTTON_NEUTRAL}>
                      {isArchiving ? <Spinner /> : <Archive aria-hidden="true" className="h-3 w-3" />}
                      Archive
                    </button>
                  )}
                </li>
              );
            })
          )}
        </ul>
      )}

      {!loading && visibleDocuments.length < nonGeneratedItems.length && (
        <div className="py-2 text-center">
          <div ref={loadMoreRef} aria-hidden="true" />
          <button type="button" onClick={() => setVisibleCount((current) => Math.min(current + DOCUMENT_PAGE_SIZE, nonGeneratedItems.length))} className="rounded-md border border-neutral-300 px-3 py-1 text-xs font-medium text-secondary-700 hover:bg-neutral-100 dark:border-neutral-600 dark:text-neutral-200 dark:hover:bg-neutral-700">
            Load more documents
          </button>
        </div>
      )}

      {/* No results for filter */}
      {!loading && filtered.length === 0 && documents.length > 0 && (
        <div className="py-6 text-center">
          <p className="text-xs text-secondary-600 dark:text-neutral-300">
            {searchLabel
              ? `${filter === 'All' ? 'No documents' : `No documents with status "${filter}"`} match that title.`
              : filter === 'All' ? 'No documents found.' : `No documents with status "${filter}"`}
          </p>
        </div>
      )}
        </>
      )}

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        isOpen={previewModal.isOpen}
        onClose={closePreviewModal}
        fileUrl={previewModal.fileUrl}
        fileType={previewModal.fileType}
        fileName={previewModal.fileName}
      />

      {/* Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(revocationDocument)}
        onClose={() => { if (!changingStatus) setRevocationDocument(null); }}
        onConfirm={() => changeRevocation(revocationDocument)}
        isLoading={changingStatus !== null}
        title={revocationDocument?.qrStatus === 'Revoked' ? 'Restore document?' : 'Revoke document?'}
        message={revocationDocument ? `${formatTemplateType(revocationDocument.templateType)} #${revocationDocument.id}` : ''}
        description={revocationDocument?.qrStatus === 'Revoked'
          ? 'QR verification and PDF access will be restored until the existing expiration date.'
          : 'QR verification and PDF access will be disabled. The patient will be notified.'}
        confirmText={revocationDocument?.qrStatus === 'Revoked' ? 'Restore document' : 'Revoke document'}
        variant={revocationDocument?.qrStatus === 'Revoked' ? 'primary' : 'danger'}
      />
      <ConfirmationModal
        isOpen={confirmModal.isOpen}
        onClose={closeConfirmModal}
        onConfirm={handleConfirmAction}
        isLoading={rejecting === confirmModal.documentId || archiving === confirmModal.documentId || cancelling === confirmModal.documentId}
        {...getConfirmModalConfig()}
      />
      </PatientSectionCard>
      </div>
  );
}
