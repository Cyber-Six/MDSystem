import { tutorialStep } from '../../../tutorial/tutorial-steps';
import React, { useState, useEffect } from 'react';
import { ChevronDown, CircleAlert, ImageIcon, Megaphone, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import ModuleHeader from '../../../components/ui/ModuleHeader';
import {
  fetchAllAnnouncementsAdmin,
  fetchAnnouncementById,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  uploadPubmat,
} from '../announcement-service';
import { axiosRequest } from '../../../packages-core-adapter';
import { usePermissions } from '../../../context/permissions-context';
import {
  formatAnnouncementDate,
  formatAnnouncementDateTime,
  getAnnouncementTimeZone,
  getLocalMinDateTime,
  isPastLocalDateTime,
  toLocal,
  toUTC,
} from '../timezoneUtils';

const ANNOUNCEMENT_DETAILS_CACHE_TTL_MS = 5 * 60 * 1000;
const AUTH_IMAGE_SRC_CACHE = new Map();
const AUTH_IMAGE_FETCH_CACHE = new Map();

const getCachedAuthImageSrc = async (path) => {
  if (!path) return null;
  const cachedSrc = AUTH_IMAGE_SRC_CACHE.get(path);
  if (cachedSrc) return cachedSrc;
  const pendingFetch = AUTH_IMAGE_FETCH_CACHE.get(path);
  if (pendingFetch) return pendingFetch;
  const fetchPromise = axiosRequest
    .get(path, { responseType: 'blob' })
    .then((res) => {
      const objectUrl = URL.createObjectURL(res.data);
      AUTH_IMAGE_SRC_CACHE.set(path, objectUrl);
      AUTH_IMAGE_FETCH_CACHE.delete(path);
      return objectUrl;
    })
    .catch((error) => {
      AUTH_IMAGE_FETCH_CACHE.delete(path);
      throw error;
    });
  AUTH_IMAGE_FETCH_CACHE.set(path, fetchPromise);
  return fetchPromise;
};

function AuthImage({ path, alt, className, onClick }) {
  const [src, setSrc] = React.useState(null);
  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    getCachedAuthImageSrc(path)
      .then((cachedSrc) => { if (!cancelled) setSrc(cachedSrc); })
      .catch(() => { if (!cancelled) setSrc(null); });
    return () => { cancelled = true; };
  }, [path]);
  if (!src) return (
    <div className="w-full h-24 flex items-center justify-center bg-neutral-100 dark:bg-neutral-800 rounded-lg">
      <span className="animate-spin w-5 h-5 border-2 border-primary-500 border-t-transparent rounded-full" />
    </div>
  );
  return <img src={src} alt={alt} className={className} onClick={onClick} />;
}

function ImageLightbox({ src, onClose }) {
  if (!src) return null;
  return (
    <div
      data-tutorial-view="announcement-image"
      role="dialog"
      aria-modal="true"
      aria-label="Announcement image preview"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.85)' }}
      onClick={onClose}
    >
      <div className="relative max-w-5xl w-full max-h-[90vh] flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt="Enlarged preview" className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl" />
        <button
          type="button"
          {...tutorialStep("close", "Image preview", "Close the preview to return to the announcement.")}
          aria-label="Close image preview"
          onClick={onClose}
          className="absolute top-2 right-2 p-1.5 bg-neutral-900/70 hover:bg-neutral-900/90 text-white rounded-full transition-colors"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/* ── Shared tokens: same values as Inventory / Record Requests / Notifications ── */
const cardClass = 'min-w-0 rounded-lg border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800';
const mutedClass = 'text-secondary-500 dark:text-neutral-400';
const focusClass = 'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-500';
const metaLabelClass = 'text-[10px] font-semibold uppercase tracking-wide text-secondary-400 dark:text-neutral-500';
const fieldLabelClass = 'mb-1 block text-xs font-medium uppercase tracking-wider text-secondary-500 dark:text-neutral-400';
const fieldClass = 'w-full rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-sm text-secondary-800 placeholder:text-secondary-400 focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white dark:placeholder:text-neutral-500';
const filterPillClass = 'flex h-7 items-center gap-1.5 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700';
const filterLabelClass = 'shrink-0 font-medium text-secondary-500 dark:text-neutral-400';
const filterSelectClass = 'min-w-0 cursor-pointer rounded-none border-0 bg-neutral-50 p-0 pr-1 text-xs text-secondary-800 focus:shadow-none focus:outline-none focus:ring-0 dark:bg-neutral-700 dark:text-white';
const iconButtonClass = `grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-secondary-500 transition-colors hover:bg-neutral-100 hover:text-secondary-800 disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-white ${focusClass}`;
const secondaryButtonClass = `cursor-pointer rounded-md border border-neutral-200 px-3 py-1.5 text-xs font-medium text-secondary-700 transition-colors hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-300 dark:hover:bg-neutral-700 ${focusClass}`;
const primaryButtonClass = `inline-flex cursor-pointer items-center justify-center gap-1 rounded-md bg-primary-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50 ${focusClass} focus-visible:ring-offset-1`;
const badgeClass = 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold leading-none';

const getLocationLabel = (location) => (
  location === 'Manila' ? 'Manila' : location === 'QuezonCity' ? 'Quezon City' : 'All branches'
);

/* ── Label + value pair for the expanded row ── */
function MetaField({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className={metaLabelClass}>{label}</dt>
      <dd className="m-0 mt-0.5 text-xs font-medium text-secondary-800 dark:text-neutral-100">{value}</dd>
    </div>
  );
}

const AnnouncementManagement = () => {
  const { branch: staffBranch, isAdmin } = usePermissions();
  const [announcements, setAnnouncements] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [expandedAnnouncementId, setExpandedAnnouncementId] = useState(null);
  const [detailsLoadingId, setDetailsLoadingId] = useState(null);
  const [announcementDetailsCache, setAnnouncementDetailsCache] = useState({});
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [stagedFileId, setStagedFileId] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [existingPubmat, setExistingPubmat] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const fileInputRef = React.useRef(null);
  const detailsRequestCacheRef = React.useRef({});
  const effectiveBranch = staffBranch || 'Both';
  const clientTimeZone = getAnnouncementTimeZone();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [visibilityFilter, setVisibilityFilter] = useState('all');

  const locationOptions = isAdmin || effectiveBranch === 'Both'
    ? [{ value: 'Both', label: 'All Branches' }, { value: 'Manila', label: 'Manila (Arlegui & Casal)' }, { value: 'QuezonCity', label: 'Quezon City' }]
    : effectiveBranch === 'Manila'
      ? [{ value: 'Both', label: 'All Branches' }, { value: 'Manila', label: 'Manila (Arlegui & Casal)' }]
      : [{ value: 'Both', label: 'All Branches' }, { value: 'QuezonCity', label: 'Quezon City' }];

  const defaultLocation = isAdmin || effectiveBranch === 'Both' ? 'Both' : effectiveBranch;

  const [formData, setFormData] = useState({
    label: '',
    description: '',
    isActive: true,
    location: defaultLocation,
    viewableUntil: '',
  });

  useEffect(() => {
    if (!editingId) {
      setFormData((prev) => ({ ...prev, location: defaultLocation }));
    }
  }, [defaultLocation, editingId]);

  useEffect(() => {
    loadAnnouncements();
  }, []);

  const [isPermissionDenied, setIsPermissionDenied] = useState(false);

  const loadAnnouncements = async () => {
    try {
      setIsLoading(true);
      const { data } = await fetchAllAnnouncementsAdmin();
      setAnnouncements(data);
      setAnnouncementDetailsCache((previousCache) => {
        const nextCache = { ...previousCache };
        data.forEach((announcement) => {
          const existingEntry = nextCache[announcement.id];
          if (existingEntry) {
            nextCache[announcement.id] = {
              ...existingEntry,
              data: mergeAnnouncementDetails(announcement, existingEntry.data),
            };
          } else {
            nextCache[announcement.id] = {
              data: mergeAnnouncementDetails(announcement, announcement),
              fetchedAt: 0,
              hasFullDetails: false,
            };
          }
        });
        return nextCache;
      });
      setError(null);
      setIsPermissionDenied(false);
    } catch (err) {
      if (err?.response?.status === 403) {
        setIsPermissionDenied(true);
      } else {
        setError('Failed to load announcements');
      }
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const mergeAnnouncementDetails = (baseAnnouncement, detailedAnnouncement) => ({
    id: detailedAnnouncement?.id ?? baseAnnouncement?.id,
    label: detailedAnnouncement?.label ?? baseAnnouncement?.label ?? '',
    description: detailedAnnouncement?.description ?? baseAnnouncement?.description ?? '',
    pubmat: detailedAnnouncement?.pubmat ?? baseAnnouncement?.pubmat ?? null,
    isActive: detailedAnnouncement?.isActive ?? baseAnnouncement?.isActive ?? true,
    location: detailedAnnouncement?.location ?? baseAnnouncement?.location ?? 'Both',
    created_at: detailedAnnouncement?.created_at ?? baseAnnouncement?.created_at ?? null,
    viewableUntil: detailedAnnouncement?.viewableUntil ?? baseAnnouncement?.viewableUntil ?? null,
  });

  const isDetailsCacheStale = (cacheEntry) => {
    if (!cacheEntry?.fetchedAt) return true;
    return (Date.now() - cacheEntry.fetchedAt) > ANNOUNCEMENT_DETAILS_CACHE_TTL_MS;
  };

  const setAnnouncementDetailsCacheEntry = (announcementId, details, options = {}) => {
    const { hasFullDetails = true, fetchedAt = Date.now() } = options;
    setAnnouncementDetailsCache((previousCache) => ({
      ...previousCache,
      [announcementId]: { data: details, fetchedAt, hasFullDetails },
    }));
  };

  const ensureAnnouncementDetails = async (announcementSummary, options = {}) => {
    const { forceRefresh = false } = options;
    if (!announcementSummary?.id) return announcementSummary;
    const announcementId = announcementSummary.id;
    const pendingRequest = detailsRequestCacheRef.current[announcementId];
    if (pendingRequest) return pendingRequest;
    const cacheEntry = announcementDetailsCache[announcementId];
    const requiresFetch = forceRefresh || !cacheEntry || !cacheEntry.hasFullDetails || isDetailsCacheStale(cacheEntry);
    if (!requiresFetch) return cacheEntry.data;
    const detailsRequestPromise = (async () => {
      setDetailsLoadingId(announcementId);
      try {
        const fetchedAnnouncement = await fetchAnnouncementById(announcementId);
        const mergedAnnouncement = mergeAnnouncementDetails(announcementSummary, fetchedAnnouncement);
        setAnnouncementDetailsCacheEntry(announcementId, mergedAnnouncement, { hasFullDetails: true });
        return mergedAnnouncement;
      } catch (err) {
        const fallbackAnnouncement = mergeAnnouncementDetails(announcementSummary, cacheEntry?.data);
        setAnnouncementDetailsCacheEntry(announcementId, fallbackAnnouncement, { hasFullDetails: true });
        return fallbackAnnouncement;
      } finally {
        delete detailsRequestCacheRef.current[announcementId];
        setDetailsLoadingId((currentId) => (currentId === announcementId ? null : currentId));
      }
    })();
    detailsRequestCacheRef.current[announcementId] = detailsRequestPromise;
    return detailsRequestPromise;
  };

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const processFile = async (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setImagePreview(ev.target.result);
    reader.readAsDataURL(file);
    try {
      setIsUploadingFile(true);
      setError(null);
      const fileId = await uploadPubmat(file);
      setStagedFileId(fileId);
    } catch (err) {
      setError('Failed to upload image. Please try again.');
      setImagePreview(null);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    await processFile(file);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.type === 'image/jpeg' || file.type === 'image/png')) {
      await processFile(file);
    }
  };

  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => setIsDragging(false);

  const removeImage = () => {
    setImagePreview(null);
    setStagedFileId(null);
    setExistingPubmat(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resetForm = () => {
    setFormData({ label: '', description: '', isActive: true, location: defaultLocation, viewableUntil: '' });
    setEditingId(null);
    setStagedFileId(null);
    setImagePreview(null);
    setExistingPubmat(null);
  };

  const handleEdit = async (announcement) => {
    try {
      const detailedAnnouncement = await ensureAnnouncementDetails(announcement);
      setFormData({
        label: detailedAnnouncement.label || '',
        description: detailedAnnouncement.description || '',
        isActive: detailedAnnouncement.isActive !== false,
        location: detailedAnnouncement.location || 'Both',
        viewableUntil: detailedAnnouncement.viewableUntil ? toLocal(detailedAnnouncement.viewableUntil, clientTimeZone) : '',
      });
      setEditingId(detailedAnnouncement.id);
      setStagedFileId(null);
      setImagePreview(null);
      setExistingPubmat(detailedAnnouncement.pubmat || null);
      setIsFormOpen(false);
      setExpandedAnnouncementId(detailedAnnouncement.id);
    } catch (err) {
      console.error('Error in handleEdit:', err);
      setError('Failed to open edit form. Please try again.');
    }
  };

  const toggleExpandedAnnouncement = async (announcement) => {
    if (!announcement?.id) return;
    if (expandedAnnouncementId === announcement.id) {
      if (editingId === announcement.id) {
        setEditingId(null);
        setStagedFileId(null);
        setImagePreview(null);
        setExistingPubmat(null);
      }
      setExpandedAnnouncementId(null);
      return;
    }
    if (editingId && editingId !== announcement.id) {
      setEditingId(null);
      setStagedFileId(null);
      setImagePreview(null);
      setExistingPubmat(null);
    }
    setIsFormOpen(false);
    setExpandedAnnouncementId(announcement.id);
    await ensureAnnouncementDetails(announcement);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setIsSaving(true);
      setError(null);
      const editedAnnouncementId = editingId;
      const normalizedViewableUntil = formData.viewableUntil ? toUTC(formData.viewableUntil, clientTimeZone) : null;
      if (formData.viewableUntil && !normalizedViewableUntil) {
        setError(`Viewable Until must be a valid date and time in ${clientTimeZone}.`);
        return;
      }
      if (formData.viewableUntil && isPastLocalDateTime(formData.viewableUntil, clientTimeZone)) {
        setError('Viewable Until must be a future date and time.');
        return;
      }
      const payload = { ...formData, pubmat: stagedFileId || existingPubmat || null, viewableUntil: normalizedViewableUntil };
      let savedAnnouncement;
      if (editedAnnouncementId) {
        savedAnnouncement = await updateAnnouncement(editedAnnouncementId, payload);
      } else {
        savedAnnouncement = await createAnnouncement(payload);
      }
      if (savedAnnouncement?.id) {
        const normalizedDetails = mergeAnnouncementDetails(savedAnnouncement, savedAnnouncement);
        setAnnouncementDetailsCacheEntry(savedAnnouncement.id, normalizedDetails, { hasFullDetails: true });
      }
      resetForm();
      setIsFormOpen(false);
      await loadAnnouncements();
      if (editedAnnouncementId) setExpandedAnnouncementId(editedAnnouncementId);
    } catch (err) {
      setError(err.message || 'Failed to save announcement');
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id) => {
    const announcement = announcements.find((a) => a.id === id);
    setDeleteConfirm({ id, label: announcement?.label || 'this announcement' });
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    const { id } = deleteConfirm;
    setDeleteConfirm(null);
    try {
      setIsSaving(true);
      await deleteAnnouncement(id);
      setExpandedAnnouncementId((currentId) => (currentId === id ? null : currentId));
      await loadAnnouncements();
    } catch (err) {
      setError(err.message || 'Failed to delete announcement');
      console.error(err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancelForm = () => {
    const editedAnnouncementId = editingId;
    resetForm();
    setIsFormOpen(false);
    if (editedAnnouncementId) setExpandedAnnouncementId(editedAnnouncementId);
  };

  const isModalOpen = isFormOpen || Boolean(editingId);
  const isBusy = isSaving || isUploadingFile;

  const openCreateForm = () => {
    resetForm();
    setError(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    if (isBusy) return;
    handleCancelForm();
  };

  const renderAnnouncementForm = () => {
    const isEdit = Boolean(editingId);
    const checkboxId = isEdit ? `isActive-${editingId}` : 'isActive-create';

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        onKeyDown={(e) => { if (e.key === 'Escape') closeForm(); }}
      >
        <div className="absolute inset-0 bg-black/50" onClick={closeForm} />
        <div
          role="dialog"
          aria-modal="true"
          data-tutorial-view={isEdit ? "announcement-edit" : "announcement-create"}
          aria-labelledby="announcement-form-title"
          className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-800"
        >
          <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-2.5 dark:border-neutral-700">
            <h2 id="announcement-form-title" className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">
              {isEdit ? 'Edit announcement' : 'New announcement'}
            </h2>
            <button type="button" onClick={closeForm} disabled={isBusy} aria-label="Close" className={iconButtonClass}>
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
              <div>
                <label htmlFor="announcement-title" className={fieldLabelClass}>Title</label>
                <input
                  {...tutorialStep("title", "Announcement title", "Use a short title that tells readers what the announcement is about.")} id="announcement-title"
                  type="text"
                  name="label"
                  value={formData.label}
                  onChange={handleInputChange}
                  placeholder="Enter announcement title"
                  className={fieldClass}
                  autoFocus
                  required
                />
              </div>

              <div>
                <label htmlFor="announcement-description" className={fieldLabelClass}>Description</label>
                <textarea
                  {...tutorialStep("description", "Announcement content", "Explain what readers need to know. Include the relevant dates and next action in the message.")} id="announcement-description"
                  name="description"
                  value={formData.description}
                  onChange={handleInputChange}
                  placeholder="Enter announcement description"
                  rows="4"
                  className={`${fieldClass} block resize-y`}
                />
              </div>

              <div>
                <p className={fieldLabelClass}>
                  Image / Pubmat <span className="font-normal normal-case tracking-normal text-secondary-400 dark:text-neutral-500">(optional)</span>
                </p>
                {!imagePreview && !existingPubmat ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onDrop={handleDrop}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onClick={() => !isUploadingFile && fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !isUploadingFile) {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`flex h-24 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed transition-colors ${focusClass} ${
                      isDragging
                        ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                        : 'border-neutral-300 bg-neutral-50 hover:border-primary-400 dark:border-neutral-600 dark:bg-neutral-700/40'
                    } ${isUploadingFile ? 'pointer-events-none opacity-60' : ''}`}
                  >
                    {isUploadingFile
                      ? <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
                      : <ImageIcon aria-hidden="true" className="h-5 w-5 text-secondary-400 dark:text-neutral-500" />}
                    <span className={`text-xs ${mutedClass}`}>
                      {isUploadingFile ? 'Uploading…' : 'Drag & drop or click to upload'}
                    </span>
                    <span className="text-[10px] text-secondary-400 dark:text-neutral-500">PNG or JPG</span>
                    <input ref={fileInputRef} type="file" accept="image/jpeg,image/png" onChange={handleFileChange} disabled={isUploadingFile} className="hidden" />
                  </div>
                ) : (
                  <div className="relative overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-600">
                    {imagePreview ? (
                      <img
                        src={imagePreview}
                        alt="Preview"
                        className="max-h-40 w-full cursor-zoom-in bg-neutral-100 object-contain dark:bg-neutral-900/40"
                        onClick={() => setLightboxSrc(imagePreview)}
                        title="Click to enlarge"
                      />
                    ) : (
                      <AuthImage
                        path={`/media/record/announcement/${existingPubmat}`}
                        alt="Current announcement image"
                        className="max-h-40 w-full cursor-zoom-in bg-neutral-100 object-contain dark:bg-neutral-900/40"
                        onClick={(e) => setLightboxSrc(e.currentTarget.src)}
                      />
                    )}
                    <p className={`m-0 border-t border-neutral-200 px-2.5 py-1 text-[11px] dark:border-neutral-600 ${
                      imagePreview && !isUploadingFile ? 'bg-success-50 text-success-700 dark:bg-success-900/20 dark:text-success-400' : mutedClass
                    }`}>
                      {imagePreview
                        ? (isUploadingFile ? 'Uploading…' : 'Image ready to save')
                        : 'Remove it to upload a different image'}
                    </p>
                    <button
                      type="button"
                      onClick={removeImage}
                      aria-label="Remove image"
                      title="Remove image"
                      className={`absolute right-1.5 top-1.5 grid h-6 w-6 cursor-pointer place-items-center rounded-full bg-neutral-900/60 text-white transition-colors hover:bg-neutral-900/80 ${focusClass}`}
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                    <input ref={fileInputRef} type="file" accept="image/jpeg,image/png" onChange={handleFileChange} disabled={isUploadingFile} className="hidden" />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="announcement-location" className={fieldLabelClass}>Visibility</label>
                  <select {...tutorialStep("location", "Branch visibility", "Choose which branch should see the announcement. Available branches depend on your account.")} id="announcement-location" name="location" value={formData.location} onChange={handleInputChange} className={fieldClass}>
                    {locationOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  <p className="m-0 mt-1 text-[11px] text-secondary-400 dark:text-neutral-500">Which branch patients see this.</p>
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <label htmlFor="announcement-until" className={fieldLabelClass}>Viewable until</label>
                    {formData.viewableUntil && (
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, viewableUntil: '' }))}
                        className={`mb-1 cursor-pointer rounded text-[11px] font-semibold text-primary-900 hover:underline dark:text-primary-400 ${focusClass}`}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    {...tutorialStep("expiry", "End publication", "Choose an end date and time for this announcement. Review the active status before saving.")} id="announcement-until"
                    type="datetime-local"
                    name="viewableUntil"
                    value={formData.viewableUntil}
                    onChange={handleInputChange}
                    min={getLocalMinDateTime(clientTimeZone, 1)}
                    className={fieldClass}
                  />
                  <p className="m-0 mt-1 text-[11px] text-secondary-400 dark:text-neutral-500">Leave blank to keep it visible.</p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-neutral-100 pt-3 dark:border-neutral-700">
                <label htmlFor={checkboxId} className="min-w-0 cursor-pointer">
                  <span className="block text-sm font-medium text-secondary-800 dark:text-white">
                    {formData.isActive ? 'Active' : 'Inactive'}
                  </span>
                  <span className={`block text-xs ${mutedClass}`}>
                    {formData.isActive ? 'Visible to patients' : 'Hidden from patients'}
                  </span>
                </label>
                <label className="relative inline-flex shrink-0 cursor-pointer items-center">
                  <input
                    type="checkbox"
                    id={checkboxId}
                    name="isActive"
                    checked={formData.isActive}
                    onChange={handleInputChange}
                    className="peer sr-only"
                  />
                  <span className="h-5 w-9 rounded-full bg-neutral-300 transition-colors after:absolute after:left-[2px] after:top-[2px] after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all after:content-[''] peer-checked:bg-primary-500 peer-checked:after:translate-x-4 peer-focus-visible:ring-1 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-1 dark:bg-neutral-600" />
                </label>
              </div>

              {error && (
                <p role="alert" className="m-0 rounded-md border border-error-200 bg-error-50 px-2.5 py-1.5 text-xs text-error-700 dark:border-error-800 dark:bg-error-900/20 dark:text-error-400">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 dark:border-neutral-700 dark:bg-neutral-800/50">
              <button type="button" onClick={closeForm} disabled={isBusy} className={secondaryButtonClass}>
                Cancel
              </button>
              <button type="submit" disabled={isBusy} className={primaryButtonClass}>
                {isSaving ? 'Saving…' : isEdit ? 'Save changes' : 'Create announcement'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  const header = (
    <ModuleHeader
      title="Announcements"
      description="Create time-bound announcements with branch-aware visibility"
    />
  );

  /* ── Loading skeleton ── */
  if (isLoading) {
    return (
      <div className="flex w-full flex-col gap-3">
        {header}
        <div className={cardClass}>
          <div className="flex gap-1.5 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700">
            <div className="h-7 flex-1 animate-pulse rounded-md bg-neutral-100 dark:bg-neutral-700" />
            <div className="h-7 w-28 animate-pulse rounded-md bg-neutral-100 dark:bg-neutral-700" />
          </div>
          {[1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 border-b border-neutral-100 px-3 py-3 last:border-0 dark:border-neutral-700/60">
              <div className="h-3.5 w-48 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-neutral-100 dark:bg-neutral-700/50" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isPermissionDenied) {
    return (
      <div className="flex w-full flex-col gap-3">
        {header}
        <div className={`${cardClass} px-6 py-12 text-center`}>
          <p className="m-0 text-sm font-semibold text-secondary-700 dark:text-neutral-300">Access denied</p>
          <p className={`m-0 mt-1 text-xs ${mutedClass}`}>You do not have permission to manage announcements.</p>
        </div>
      </div>
    );
  }

  const visibleAnnouncements = (isAdmin || effectiveBranch === 'Both')
    ? announcements
    : announcements.filter(a => a.location === 'Both' || a.location === effectiveBranch);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredAnnouncements = visibleAnnouncements.filter((announcement) => {
    const details = announcementDetailsCache[announcement.id]?.data || announcement;
    const isActive = details.isActive !== false;
    if (statusFilter !== 'all' && (statusFilter === 'active') !== isActive) return false;
    if (visibilityFilter !== 'all' && (details.location || 'Both') !== visibilityFilter) return false;
    return !normalizedQuery || [details.label, details.description].some((value) => value?.toLowerCase().includes(normalizedQuery));
  });
  const hasFilters = Boolean(normalizedQuery) || statusFilter !== 'all' || visibilityFilter !== 'all';

  return (
    <>
      <div data-tutorial-page="announcements" data-tutorial-view="announcements" className="flex w-full flex-col gap-3">
        {header}

        {/* Global error (form errors are shown inside the modal) */}
        {error && !isModalOpen && (
          <div role="alert" className="flex items-center gap-2 rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-xs text-error-700 dark:border-error-800 dark:bg-error-900/20 dark:text-error-400">
            <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className={cardClass}>
          {/* Toolbar: search + filters + create, same row as the Inventory item list */}
          <div className="flex flex-col items-stretch gap-1.5 border-b border-neutral-200 px-3 py-2 sm:flex-row sm:items-center dark:border-neutral-700">
            <label className="relative flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2.5 text-secondary-400 focus-within:border-primary-500 focus-within:ring-1 focus-within:ring-primary-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-500">
              <span className="sr-only">Search announcements</span>
              <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search announcements…"
                className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-xs text-secondary-800 outline-none placeholder:text-secondary-400 focus:ring-0 dark:text-white dark:placeholder:text-neutral-500"
              />
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className={filterPillClass}>
                <span className={filterLabelClass}>Status</span>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={filterSelectClass}>
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
              <label className={filterPillClass}>
                <span className={filterLabelClass}>Visibility</span>
                <select value={visibilityFilter} onChange={(e) => setVisibilityFilter(e.target.value)} className={filterSelectClass}>
                  <option value="all">All</option>
                  {locationOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>{getLocationLabel(opt.value)}</option>
                  ))}
                </select>
              </label>
              <button type="button" {...tutorialStep("create", "Manage announcements", "Choose New Announcement to create a notice. Open an existing entry to review its details or edit it.")} onClick={openCreateForm} className={`${primaryButtonClass} h-7 py-0 font-medium sm:ml-1`}>
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                New announcement
              </button>
            </div>
          </div>

          {/* List */}
          {filteredAnnouncements.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <Megaphone aria-hidden="true" className="mb-2 h-7 w-7 text-secondary-300 dark:text-neutral-600" />
              <p className="m-0 text-sm font-medium text-secondary-600 dark:text-neutral-300">
                {hasFilters ? 'No announcements match your filters' : 'No announcements yet'}
              </p>
              <p className={`m-0 mt-1 text-xs ${mutedClass}`}>
                {hasFilters ? 'Try a different search or filter.' : 'Use “New announcement” to create one.'}
              </p>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-neutral-700/60">
              {filteredAnnouncements.map((announcement) => {
                const cachedDetails = announcementDetailsCache[announcement.id]?.data;
                const announcementDetails = cachedDetails || announcement;
                const isExpanded = expandedAnnouncementId === announcement.id;
                const isLoadingExpandedDetails = detailsLoadingId === announcement.id;
                const isActive = announcementDetails.isActive !== false;
                const locationLabel = getLocationLabel(announcementDetails.location);
                const untilLabel = announcementDetails.viewableUntil
                  ? formatAnnouncementDateTime(announcementDetails.viewableUntil, clientTimeZone)
                  : 'Indefinite';
                const detailsId = `announcement-details-${announcement.id}`;

                return (
                  <li key={announcement.id} className={isExpanded ? 'bg-neutral-50 dark:bg-neutral-700/25' : ''}>
                    {/* Row */}
                    <div className={`flex items-center gap-2 px-3 py-2 transition-colors ${isExpanded ? '' : 'hover:bg-neutral-50 dark:hover:bg-neutral-700/20'}`}>
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={detailsId}
                        onClick={() => toggleExpandedAnnouncement(announcement)}
                        className={`min-w-0 flex-1 cursor-pointer rounded text-left ${focusClass}`}
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-secondary-800 dark:text-white">{announcementDetails.label}</span>
                          <span className={`${badgeClass} ${isActive
                            ? 'bg-success-100 text-success-700 dark:bg-success-900/30 dark:text-success-400'
                            : 'bg-neutral-100 text-secondary-500 dark:bg-neutral-700 dark:text-neutral-400'}`}>
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                          <span className={`${badgeClass} bg-neutral-100 text-secondary-600 dark:bg-neutral-700 dark:text-neutral-300`}>
                            {locationLabel}
                          </span>
                        </span>
                        <span className={`mt-0.5 block truncate text-xs ${mutedClass}`}>
                          {announcementDetails.description || 'No description provided.'}
                        </span>
                      </button>

                      <span className={`hidden shrink-0 text-xs tabular-nums md:block ${mutedClass}`}>
                        {announcementDetails.viewableUntil ? `Until ${untilLabel}` : 'No end date'}
                      </span>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleEdit(announcement)}
                          disabled={isSaving}
                          aria-label={`Edit ${announcementDetails.label}`}
                          title="Edit"
                          className={iconButtonClass}
                        >
                          <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(announcement.id)}
                          disabled={isSaving}
                          aria-label={`Delete ${announcementDetails.label}`}
                          title="Delete"
                          className={`${iconButtonClass} hover:bg-error-50 hover:text-error-600 dark:hover:bg-error-900/20 dark:hover:text-error-400`}
                        >
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-hidden="true"
                          onClick={() => toggleExpandedAnnouncement(announcement)}
                          className={iconButtonClass}
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div id={detailsId} className="px-3 pb-3 pt-1">
                        {isLoadingExpandedDetails ? (
                          <div className={`flex items-center gap-2 py-1 text-xs ${mutedClass}`}>
                            <span className="h-3 w-3 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
                            Loading announcement details…
                          </div>
                        ) : (
                          <div className="flex flex-col gap-3 sm:flex-row">
                            <div className="min-w-0 flex-1 space-y-3">
                              <dl className="m-0 grid grid-cols-2 gap-3 lg:grid-cols-4">
                                <MetaField label="Visibility" value={locationLabel} />
                                <MetaField label="Status" value={isActive ? 'Active' : 'Inactive'} />
                                <MetaField
                                  label="Posted"
                                  value={formatAnnouncementDate(announcementDetails.created_at, clientTimeZone, {
                                    month: 'long', day: 'numeric', year: 'numeric',
                                  }) || 'Unknown'}
                                />
                                <MetaField label="Viewable until" value={untilLabel} />
                              </dl>
                              <div>
                                <p className={`m-0 ${metaLabelClass}`}>Description</p>
                                <p className="m-0 mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-secondary-700 dark:text-neutral-300">
                                  {announcementDetails.description || (
                                    <span className={`italic ${mutedClass}`}>No description available.</span>
                                  )}
                                </p>
                              </div>
                            </div>

                            {announcementDetails.pubmat && (
                              <div className="w-full shrink-0 sm:w-48">
                                <p className={`m-0 mb-1 ${metaLabelClass}`}>Pubmat</p>
                                <AuthImage
                                  path={`/media/record/announcement/${announcementDetails.pubmat}`}
                                  alt={announcementDetails.label || 'Announcement image'}
                                  className="h-32 w-full cursor-zoom-in rounded-md border border-neutral-200 bg-neutral-100 object-contain dark:border-neutral-700 dark:bg-neutral-900/40"
                                  onClick={(e) => setLightboxSrc(e.currentTarget.src)}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Footer count, like the Inventory list */}
          {visibleAnnouncements.length > 0 && (
            <div className="border-t border-neutral-200 px-3 py-1.5 text-[10px] text-secondary-400 dark:border-neutral-700 dark:text-neutral-500">
              {hasFilters
                ? `${filteredAnnouncements.length} of ${visibleAnnouncements.length} announcements`
                : `${visibleAnnouncements.length} ${visibleAnnouncements.length === 1 ? 'announcement' : 'announcements'}`}
            </div>
          )}
        </div>
      </div>

      {/* ── Create / edit modal ── */}
      {isModalOpen && renderAnnouncementForm()}

      {/* ── Delete confirmation ── */}
      {deleteConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onKeyDown={(e) => { if (e.key === 'Escape') setDeleteConfirm(null); }}
        >
          <div className="absolute inset-0 bg-black/50" onClick={() => setDeleteConfirm(null)} />
          <div
            data-tutorial-view="announcement-remove" role="alertdialog"
            aria-modal="true"
            aria-labelledby="announcement-delete-title"
            aria-describedby="announcement-delete-text"
            className="relative w-full max-w-sm rounded-xl border border-neutral-200 bg-white p-4 shadow-2xl dark:border-neutral-700 dark:bg-neutral-800"
          >
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-error-100 text-error-600 dark:bg-error-900/30 dark:text-error-400">
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 {...tutorialStep("review", "Remove an announcement", "Verify the announcement before confirming removal. Choose Cancel to keep it published.")} id="announcement-delete-title" className="m-0 text-sm font-semibold text-secondary-800 dark:text-white">Delete announcement</h3>
                <p id="announcement-delete-text" className={`m-0 mt-1 text-xs leading-relaxed ${mutedClass}`}>
                  Delete <span className="font-medium text-secondary-700 dark:text-neutral-200">“{deleteConfirm.label}”</span>? This can’t be undone.
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setDeleteConfirm(null)} className={secondaryButtonClass}>
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className={`cursor-pointer rounded-md bg-error-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-error-700 ${focusClass} focus-visible:ring-offset-1`}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
    </>
  );
};

export default AnnouncementManagement;
