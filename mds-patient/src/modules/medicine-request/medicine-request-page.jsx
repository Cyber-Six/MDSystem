import { usePatientRefresh } from '../../components/layout/patient-refresh';
import React, { useState, useEffect, useCallback } from 'react';
import { sendGraphQLRequest } from '../../utils/graphql-client';
import { getMyPersonalEmail } from '../../services/emr-service';
import { usePatientNotifications } from '../notification/notification-context';
import { detectRoleFromHostname } from '@mdsystem/core/utils/role-detection';
import { formatBatchDisplay } from '../../utils/batch-display-utils';
import RequestNotificationModal from './components/request-notification-modal';
import SuccessMessageModal from '../../components/modals/SuccessMessageModal';
import RequestGuidelines from './components/request-guidelines';
import { Check, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, History, Inbox, MapPin, PackageCheck, Pill, Send, Sparkles, TriangleAlert, X } from 'lucide-react';

const MedicineRequestPage = () => {
  const { subscribe } = usePatientNotifications();
  const canViewBatchDetails = detectRoleFromHostname(window.location.hostname) === 'medical';

  // User info
  const [userEmail, setUserEmail] = useState('');
  const [emailPrefix, setEmailPrefix] = useState('');
  const [assignedLocation, setAssignedLocation] = useState('');
  const [allowedLocations, setAllowedLocations] = useState([]);

  // Form state
  const [formData, setFormData] = useState({
    purpose: '',
    location: '',
    items: []
  });

  // UI state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingMedicines, setIsLoadingMedicines] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [isLoadingUser, setIsLoadingUser] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [successModalData, setSuccessModalData] = useState({ title: 'Success', message: '' });

  // Cancel-and-resubmit confirmation
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [pendingSubmitPayload, setPendingSubmitPayload] = useState(null);

  // Notification modal state - persist dismissed notifications in localStorage
  const [dismissedNotifications, setDismissedNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('dismissedMedicalNotifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [notificationRequest, setNotificationRequest] = useState(null);

  // Persist dismissed notifications to localStorage
  useEffect(() => {
    localStorage.setItem('dismissedMedicalNotifications', JSON.stringify(dismissedNotifications));
  }, [dismissedNotifications]);

  // Data
  const [availableMedicines, setAvailableMedicines] = useState([]);
  const [groupedMedicines, setGroupedMedicines] = useState({});
  const [allMedicinesForDisplay, setAllMedicinesForDisplay] = useState([]);
  const [requests, setRequests] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  
  // Notes Modal state
  const [selectedNotes, setSelectedNotes] = useState(null);
  
  // Purpose Modal state
  const [selectedPurpose, setSelectedPurpose] = useState(null);
  
  // Track selected medicines by item_code
  const [selectedMedicinesByCode, setSelectedMedicinesByCode] = useState({});

  // Fetch user email and determine branch access on mount
  useEffect(() => {
    const fetchUserInfo = async () => {
      setIsLoadingUser(true);
      try {
        const email = await getMyPersonalEmail();
        if (email) {
          const lowerEmail = String(email).toLowerCase().trim();
          setUserEmail(lowerEmail);
          
          const prefix = lowerEmail.charAt(0);
          setEmailPrefix(prefix);
          
          // Determine location access based on email prefix
          if (prefix === 'm') {
            setAllowedLocations(['Arlegui', 'Casal']);
            setFormData(prev => ({ ...prev, location: '' })); // Let user choose
          } else if (prefix === 'q') {
            setAllowedLocations(['QuezonCity']);
            setAssignedLocation('QuezonCity');
            setFormData(prev => ({ ...prev, location: 'QuezonCity' })); // Auto-assign
          }
        }
      } catch (error) {
        console.error('Error fetching user email:', error);
      } finally {
        setIsLoadingUser(false);
      }
    };

    fetchUserInfo();
  }, []);

  // Fetch all medicines for display purposes (used for resolving history items)
  useEffect(() => {
    const fetchAllMedicinesForDisplay = async () => {
      try {
        const query = `
          query GetAvailableMedicine($offset: Int, $limit: Int) {
            getAvailableMedicine(offset: $offset, limit: $limit) {
              id
              item_name
              category
            }
          }
        `;
        
        const data = await sendGraphQLRequest(
          query,
          { offset: 0, limit: 500 },
          { endpoint: '/medical-inventory/medicine-request/patient' }
        );
        
        const medicines = data.getAvailableMedicine || [];
        const dedupedMedicines = Array.from(
          new Map(medicines.map((medicine) => [String(medicine.id), medicine])).values()
        );
        setAllMedicinesForDisplay(dedupedMedicines);
      } catch (error) {
        console.error('Error fetching medicines for display:', error);
      }
    };

    fetchAllMedicinesForDisplay();
  }, []);

  const [stockRefresh, setStockRefresh] = useState(0);

  // Fetch available medicines on mount and when location changes
  useEffect(() => {
    // Only fetch if user location is determined
    if (!assignedLocation && emailPrefix !== 'm') return;
    
    let current = true;
    const fetchAvailableMedicines = async () => {
      setIsLoadingMedicines(true);
      setErrorMessage('');
      try {
        // Use assigned location for 'q' profile, or selected location for 'm' profile
        const locationFilter = assignedLocation || formData.location;
        
        if (!locationFilter) {
          setAvailableMedicines([]);
          setGroupedMedicines({});
          return;
        }

        const query = `
          query GetAvailableMedicine($location: LocationDesignation, $offset: Int, $limit: Int) {
            getAvailableMedicine(location: $location, offset: $offset, limit: $limit) {
              id
              item_name
              category
            }
          }
        `;
        
        const data = await sendGraphQLRequest(
          query,
          { location: locationFilter, offset: 0, limit: 100 },
          { endpoint: '/medical-inventory/medicine-request/patient' }
        );
        
        if (!current) return;
        const medicines = data.getAvailableMedicine || [];
        const dedupedMedicines = Array.from(
          new Map(medicines.map((medicine) => [String(medicine.id), medicine])).values()
        );
        setAvailableMedicines(dedupedMedicines);
        
        // Keep the grouped structure for existing selection/submission logic.
        const grouped = {};
        dedupedMedicines.forEach(medicine => {
          const code = String(medicine.id);
          if (!grouped[code]) {
            grouped[code] = {
              item_code: code,
              item_name: medicine.item_name,
              category: medicine.category,
              batches: []
            };
          }
          grouped[code].batches.push(medicine);
        });
        
        setGroupedMedicines(grouped);
      } catch (error) {
        if (!current) return;
        console.error('Error fetching medicines:', error);
        setErrorMessage('Failed to load available medicines. Please try again.');
      } finally {
        if (current) setIsLoadingMedicines(false);
      }
    };

    fetchAvailableMedicines();
    return () => { current = false; };
  }, [assignedLocation, formData.location, emailPrefix, stockRefresh]);

  // Fetch request history
  const fetchRequestHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const query = `
          query GetMedicineStatus {
            getMedicineStatus {
              id
              patientId
              status
              purpose
              notes
              approved_by
              created_at
              items {
                id
                medicineId
                requestId
                quantity
                dispensedQuantity
              }
            }
          }
        `;

      const data = await sendGraphQLRequest(
        query,
        {},
        { endpoint: '/medical-inventory/medicine-request/patient' }
      );

      setRequests(data.getMedicineStatus || []);
    } catch (error) {
      console.error('Error fetching request history:', error);
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  // Fetch request history on mount
  useEffect(() => {
    fetchRequestHistory();
  }, [fetchRequestHistory]);

  usePatientRefresh(() => {
    setStockRefresh(value => value + 1);
    return fetchRequestHistory();
  });

  // Reload history when staff updates medicine request status via socket
  useEffect(() => {
    const handleApproved = async (data) => {
      console.log('🎉 Medicine request approved:', data);
      // Clear this request from dismissed notifications so modal can show
      setDismissedNotifications(prev => prev.filter(id => id !== data.requestId));
      // Fetch updated history which will trigger the notification modal
      await fetchRequestHistory();
    };

    const handleRejected = async (data) => {
      console.log('❌ Medicine request rejected:', data);
      // Clear this request from dismissed notifications so modal can show
      setDismissedNotifications(prev => prev.filter(id => id !== data.requestId));
      // Fetch updated history which will trigger the notification modal
      await fetchRequestHistory();
    };

    const unsub1 = subscribe('medicine:request:approved', handleApproved);
    const unsub2 = subscribe('medicine:request:rejected', handleRejected);
    const unsubCancelled = subscribe('medicine:request:cancelled', fetchRequestHistory);
    const unsub3 = subscribe('medicine:request:pending', fetchRequestHistory);
    const unsub4 = subscribe('medicine:prescription:issued', fetchRequestHistory);
    return () => { unsub1(); unsub2(); unsub3(); unsub4(); unsubCancelled(); };
  }, [subscribe, fetchRequestHistory]);

  // Check for notification-worthy requests (approved/rejected)
  useEffect(() => {
    if (!requests || requests.length === 0) return;

    // Filter for approved or rejected requests
    const notificationWorthyRequests = requests.filter((r) => {
      const status = r.status?.toLowerCase();
      return status === 'approved' || status === 'rejected';
    });

    if (notificationWorthyRequests.length === 0) {
      setNotificationRequest(null);
      return;
    }

    // Sort by created_at (most recent first)
    const sortedByDate = notificationWorthyRequests.sort((a, b) => {
      const dateA = new Date(a.created_at).getTime();
      const dateB = new Date(b.created_at).getTime();
      return dateB - dateA; // Newest first
    });

    // Only show notification for the most recent approved/rejected request that hasn't been dismissed
    const mostRecentNotifiable = sortedByDate.find(
      (r) => !dismissedNotifications.includes(r.id)
    );

    // If there's a most recent one that hasn't been dismissed, show it
    // Otherwise, check if ALL notifications have been dismissed (meaning user has seen the recent ones)
    if (mostRecentNotifiable) {
      setNotificationRequest(mostRecentNotifiable);
    } else {
      // All recent notifications have been dismissed, don't show any
      setNotificationRequest(null);
    }
  }, [requests, dismissedNotifications]);

  const handleDismissNotification = () => {
    if (notificationRequest) {
      setDismissedNotifications([...dismissedNotifications, notificationRequest.id]);
      setNotificationRequest(null);
    }
  };

  const selectBranch = (location) => {
    setFormData(previous => ({ ...previous, location, items: [] }));
    setSelectedMedicinesByCode({});
    setGroupedMedicines({});
    setAvailableMedicines([]);
  };

  const handleMedicineToggle = (itemCode, medicineGroup) => {
    const isSelected = formData.items.some(item => item.itemCode === itemCode);
    
    if (isSelected) {
      // Remove medicine
      setFormData({
        ...formData,
        items: formData.items.filter(item => item.itemCode !== itemCode)
      });
      const newSelected = { ...selectedMedicinesByCode };
      delete newSelected[itemCode];
      setSelectedMedicinesByCode(newSelected);
    } else {
      // Add medicine with quantity of 1 (fixed)
      setFormData({
        ...formData,
        items: [...formData.items, { itemCode, quantity: 1 }]
      });
      setSelectedMedicinesByCode({
        ...selectedMedicinesByCode,
        [itemCode]: medicineGroup
      });
    }
  };

  // Helper function to show success modal
  const showSuccess = (title = 'Success', message = '') => {
    setSuccessModalData({ title, message });
    setShowSuccessModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    
    // Validate form
    if (!formData.purpose.trim()) {
      setErrorMessage('Please enter a purpose for your request');
      return;
    }
    
    if (formData.items.length === 0) {
      setErrorMessage('Please select at least one medicine');
      return;
    }
    
    // For 'm' prefix users, location must be selected
    if (emailPrefix === 'm' && !formData.location) {
      setErrorMessage('Please select a location/branch');
      return;
    }

    // Build the submission payload once (reused after confirmation if needed)
    let requestItems;
    try {
      requestItems = formData.items.map(item => {
        const medicineGroup = selectedMedicinesByCode[item.itemCode];
        const batchId = medicineGroup.batches[0]?.id;
        if (!batchId) throw new Error(`No available batch for ${medicineGroup.item_name}`);
        return { batchId: parseInt(batchId, 10), quantity: 1 };
      });
    } catch (error) {
      setErrorMessage(error.message);
      return;
    }

    // Check if there's already a pending request
    const hasPending = requests.some(
      (r) => r.status?.toLowerCase() === 'pending'
    );
    if (hasPending) {
      setPendingSubmitPayload({ requestItems });
      setShowCancelConfirm(true);
      return;
    }

    await submitRequest(requestItems);
  };

  const cancelPendingAndResubmit = async () => {
    setShowCancelConfirm(false);
    if (!pendingSubmitPayload) return;
    setIsSubmitting(true);
    setErrorMessage('');
    try {
      // Find and cancel all pending requests
      const pendingRequests = requests.filter(
        (r) => r.status?.toLowerCase() === 'pending'
      );

      // Use the cancelMedicineRequest mutation (patient endpoint)
      // instead of setStatusMedicineRequest (which is staff-only)
      const cancelMutation = `
        mutation CancelMedicineRequest {
          cancelMedicineRequest {
            id
            status
          }
        }
      `;

      // Call cancel for each pending request
      const cancelResults = await Promise.all(
        pendingRequests.map((r) =>
          sendGraphQLRequest(
            cancelMutation,
            {},
            { endpoint: '/medical-inventory/medicine-request/patient' }
          ).catch((error) => {
            console.warn(`Failed to cancel request ${r.id}:`, error);
            return null;
          })
        )
      );

      // Verify at least one cancel succeeded
      const anySucceeded = cancelResults.some(
        (r) => r?.cancelMedicineRequest !== null && r?.cancelMedicineRequest !== undefined
      );
      if (!anySucceeded && pendingRequests.length > 0) {
        setErrorMessage(
          'Your pending request cannot be cancelled online. Please contact clinic staff to cancel your existing request before submitting a new one.'
        );
        return;
      }

      // Update local state to reflect cancelled
      setRequests((prev) =>
        prev.map((r) =>
          r.status?.toLowerCase() === 'pending' ? { ...r, status: 'Cancelled' } : r
        )
      );
      await submitRequest(pendingSubmitPayload.requestItems);
    } catch (error) {
      console.error('Error cancelling and resubmitting:', error);
      setErrorMessage(
        'Unable to cancel your existing request. Please contact clinic staff to cancel your pending request before submitting a new one.'
      );
    } finally {
      setIsSubmitting(false);
      setPendingSubmitPayload(null);
    }
  };

  const submitRequest = async (requestItems) => {
    setIsSubmitting(true);
    try {
      const mutation = `
        mutation CreateMedicineRequest($input: CreateMedicineRequestInput!) {
          createMedicineRequest(input: $input) {
            id
            patientId
            status
            purpose
            created_at
            items {
              id
              medicineId
              quantity
            }
          }
        }
      `;
      
      const data = await sendGraphQLRequest(
        mutation,
        {
          input: {
            purpose: formData.purpose,
            location: formData.location,
            items: requestItems
          }
        },
        { endpoint: '/medical-inventory/medicine-request/patient' }
      );
      
      // Add new request to history
      setRequests([data.createMedicineRequest, ...requests]);
      
      // Reset form
      setFormData({
        purpose: '',
        location: assignedLocation || '',
        items: []
      });
      setSelectedMedicinesByCode({});
      
      showSuccess('Request Submitted', 'Medicine request submitted successfully!');
    } catch (error) {
      console.error('Error submitting request:', error);
      setErrorMessage(error.message || 'Error submitting request. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusColor = (status) => {
    const statusLower = status?.toLowerCase() || '';
    switch (statusLower) {
      case 'pending':
        return 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300';
      case 'inprogress':
        return 'bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300';
      case 'approved':
        return 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300';
      case 'rejected':
        return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300';
      case 'revision':
        return 'bg-orange-100 dark:bg-orange-900/30 text-orange-800 dark:text-orange-300';
      case 'revisionsubmitted':
        return 'bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300';
      case 'cancelled':
        return 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-300';
      case 'expired':
        return 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300';
      default:
        return 'bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-300';
    }
  };

  const getMedicineDisplayText = (itemCode) => {
    const medicine = selectedMedicinesByCode[itemCode];
    if (!medicine) return 'Unknown';
    return `${medicine.item_name}`;
  };

  // Helper function to resolve medicine names from medicineId
  const resolveMedicineNamesForRequest = (items, status) => {
    if (!items || items.length === 0) return '—';
    
    const medicineNames = items
      .map(item => {
        // Try to find the medicine by ID in allMedicinesForDisplay
        const medicine = allMedicinesForDisplay.find(m => String(m.id) === String(item.medicineId));
        const name = item.itemName || medicine?.item_name || `Medicine #${item.medicineId}`;
        if (status !== 'Completed') return name;
        const amount = item.dispensedQuantity == null ? 'quantity unknown' : `${item.dispensedQuantity} dispensed`;
        return `${name} (${amount})`;
      })
      .filter(name => name);
    
    if (medicineNames.length === 0) return `${items.length} item(s)`;
    
    // Join names with comma, or show count if too many
    if (status !== 'Completed' && medicineNames.length > 2) {
      return medicineNames.slice(0, 2).join(', ') + ` +${medicineNames.length - 2}`;
    }
    return medicineNames.join(', ');
  };

  const formatDate = (dateValue) => {
    // Handle empty/null/undefined
    if (!dateValue && dateValue !== 0) return 'N/A';
    
    try {
      let date;
      
      // Handle string format (ISO 8601 or other formats)
      if (typeof dateValue === 'string') {
        // Try parsing directly
        date = new Date(dateValue);
        if (!isNaN(date.getTime())) {
          return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
        
        // If it looks like a timestamp number in string form
        const asNumber = parseInt(dateValue, 10);
        if (!isNaN(asNumber)) {
          if (asNumber > 10000000000) {
            date = new Date(asNumber);
          } else {
            date = new Date(asNumber * 1000);
          }
          if (!isNaN(date.getTime())) {
            return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
          }
        }
      } 
      // Handle numeric timestamps
      else if (typeof dateValue === 'number') {
        // If the number is very large (> 10 billion), it's already in milliseconds
        if (dateValue > 10000000000) {
          date = new Date(dateValue);
        } else {
          // Otherwise, treat as seconds and multiply by 1000
          date = new Date(dateValue * 1000);
        }
        if (!isNaN(date.getTime())) {
          return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
      } 
      // Handle Date objects
      else if (dateValue instanceof Date) {
        if (!isNaN(dateValue.getTime())) {
          return dateValue.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }
      }
      
      // If nothing worked
      console.warn('Could not parse date:', dateValue, 'Type:', typeof dateValue);
      return 'N/A';
    } catch (err) {
      console.error('Date formatting error:', err, dateValue);
      return 'N/A';
    }
  };

  const totalPages = Math.ceil(requests.length / itemsPerPage);
  const pageRequests = requests.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
  const pillBtn = 'cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
  const linkBtn = 'max-w-full cursor-pointer truncate bg-transparent p-0 text-left text-sm font-medium text-primary-700 hover:underline dark:text-primary-400';

  const spinner = (cls = 'h-6 w-6') => (
    <svg className={`animate-spin ${cls}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
    </svg>
  );

  // Pop-up used for staff notes and the full purpose text
  const renderTextModal = (title, text, onClose) => (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">{title}</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="mb-4 max-h-[300px] overflow-y-auto rounded-xl bg-neutral-100/70 p-4 dark:bg-neutral-800/60">
          <p className="m-0 whitespace-pre-wrap break-words text-sm text-neutral-700 dark:text-neutral-200">{text}</p>
        </div>
        <button type="button" onClick={onClose} className={`${pillBtn} w-full bg-primary-500 text-neutral-800 hover:bg-primary-600`}>Close</button>
      </div>
    </div>
  );

  const purposeCell = (request) => (request.purpose && request.purpose.length > 30 ? (
    <button type="button" onClick={() => setSelectedPurpose(request.purpose)} className={linkBtn} title={request.purpose}>
      {request.purpose.substring(0, 30)}...
    </button>
  ) : (
    <span className="text-sm text-neutral-800 dark:text-neutral-100">{request.purpose || '—'}</span>
  ));

  const notesCell = (request) => (request.notes && (request.status === 'Approved' || request.status === 'Rejected') ? (
    <button type="button" onClick={() => setSelectedNotes(request.notes)} className={linkBtn} title={request.notes}>
      {request.notes.length > 30 ? `${request.notes.substring(0, 30)}...` : request.notes}
    </button>
  ) : (
    <span className="text-sm text-neutral-400 dark:text-neutral-600">—</span>
  ));

  const optionCard = (selected) => (selected
    ? 'border-primary-400 bg-primary-50 dark:border-primary-500/60 dark:bg-primary-500/10'
    : 'border-neutral-200 bg-white hover:border-primary-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-primary-500/50');

  return (
    <div className="space-y-4 sm:space-y-5">

      {/* Request Notification Modal */}
      <RequestNotificationModal request={notificationRequest} onDismiss={handleDismissNotification} batches={availableMedicines} />

      {/* Cancel-and-Resubmit Confirmation Modal */}
      {showCancelConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="pending-request-title" className="w-full max-w-md rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500 text-white">
                <TriangleAlert className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 id="pending-request-title" className="m-0 text-base font-bold text-neutral-800 dark:text-neutral-100">You have a pending request</h3>
                <p className="m-0 mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                  You already have a <span className="font-semibold text-amber-700 dark:text-amber-400">pending medicine request</span> that has not been processed yet.
                </p>
                <p className="m-0 mt-2 text-sm text-neutral-600 dark:text-neutral-300">
                  Would you like to <span className="font-semibold text-red-600 dark:text-red-400">cancel the existing request</span> and submit this new one instead?
                </p>
                <p className="m-0 mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                  Note: If cancellation fails, please contact clinic staff directly.
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => { setShowCancelConfirm(false); setPendingSubmitPayload(null); }}
                className={`${pillBtn} bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700`}
              >
                Keep Old Request
              </button>
              <button
                type="button"
                onClick={cancelPendingAndResubmit}
                className={`${pillBtn} bg-red-600 text-white hover:bg-red-700`}
              >
                Cancel Old &amp; Submit New
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Show loading while fetching user info */}
      {isLoadingUser ? (
        <div className="py-12 text-center text-neutral-500 dark:text-neutral-400">
          <span className="mx-auto mb-4 block w-fit text-primary-500">{spinner('h-8 w-8')}</span>
          <p className="m-0 text-neutral-600 dark:text-neutral-400">Loading your profile...</p>
        </div>
      ) : (
        <>
      {/* Header Banner (same style as Appointment and Record Update) */}
      <header className="relative overflow-hidden rounded-2xl bg-primary-500 px-5 py-5 sm:px-7 sm:py-6">
        <span aria-hidden="true" className="absolute -right-8 -top-12 h-40 w-40 rounded-full bg-white/25" />
        <span aria-hidden="true" className="absolute -bottom-16 right-24 h-32 w-32 rounded-full bg-white/20" />
        <div className="relative flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="m-0 inline-flex items-center gap-1.5 rounded-full bg-white/25 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
              <Sparkles aria-hidden="true" className="h-3 w-3" />
              Clinic pharmacy
            </p>
            <h1 className="m-0 mt-2 font-heading text-2xl font-bold leading-tight text-white dark:text-white sm:text-3xl">Medicine Request</h1>
            <p className="m-0 mt-1 text-sm text-white/90 dark:text-white/90">Request medicines from the clinic</p>
          </div>
          <div aria-hidden="true" className="mr-2 hidden shrink-0 items-center gap-3 lg:flex">
            <span className="grid h-12 w-12 -rotate-12 place-items-center rounded-2xl bg-white text-green-500 shadow-md"><Pill className="h-6 w-6" /></span>
            <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white text-primary-600 shadow-md"><ClipboardList className="h-8 w-8" /></span>
            <span className="grid h-12 w-12 rotate-12 place-items-center rounded-2xl bg-white text-blue-500 shadow-md"><PackageCheck className="h-6 w-6" /></span>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-3 lg:items-start">
        {/* Request Form */}
        <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900 sm:p-6 lg:col-span-2">
          <div className="mb-4 flex items-center gap-3 sm:mb-5">
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-green-600 text-white shadow-sm">
              <Pill className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">New Medicine Request</h2>
              <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">Tell us how you feel and pick up to 2 medicines</p>
            </div>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-solid border-red-300 bg-red-50 px-3 py-2.5 dark:border-red-700/60 dark:bg-red-950/40">
              <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <p className="m-0 text-sm text-red-800 dark:text-red-200">{errorMessage}</p>
            </div>
          )}

          {/* Success Modal */}
          <SuccessMessageModal
            isOpen={showSuccessModal}
            onClose={() => setShowSuccessModal(false)}
            title={successModalData.title}
            message={successModalData.message}
            autoCloseDuration={3000}
          />

          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Purpose */}
            <div>
              <label htmlFor="medicine-purpose" className="mb-1.5 flex flex-wrap items-baseline gap-x-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                <span>Medical Condition / Purpose<span className="ml-0.5 text-red-500">*</span></span>
                <span className="text-xs font-normal text-neutral-400">({formData.purpose.length}/250)</span>
              </label>
              <textarea
                id="medicine-purpose"
                required
                maxLength={250}
                value={formData.purpose}
                onChange={(e) => setFormData({ ...formData, purpose: e.target.value.slice(0, 250) })}
                rows="2"
                placeholder="E.g., Headache, Fever, Cold symptoms, etc."
                className="w-full resize-none rounded-xl border border-solid border-neutral-300 bg-white px-3 py-2.5 text-sm text-neutral-800 placeholder-neutral-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/40 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white dark:placeholder-neutral-500"
              />
            </div>

            {/* Location */}
            {emailPrefix === 'q' ? (
              // QuezonCity user: auto-assigned, no choice
              <div>
                <p className="m-0 mb-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-300">Branch / Location</p>
                <div className="flex items-center gap-3 rounded-xl bg-neutral-100/70 px-3 py-2.5 dark:bg-neutral-800/60">
                  <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-primary-600 dark:bg-neutral-900 dark:text-primary-400"><MapPin className="h-4 w-4" /></span>
                  <div className="min-w-0">
                    <p className="m-0 text-sm font-semibold text-neutral-800 dark:text-white">QuezonCity</p>
                    <p className="m-0 text-xs text-neutral-500 dark:text-neutral-400">Automatically assigned based on your profile</p>
                  </div>
                </div>
              </div>
            ) : emailPrefix === 'm' ? (
              // Manila user: choose between Arlegui or Casal
              <fieldset className="m-0 border-0 p-0">
                <legend className="mb-1.5 p-0 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                  Location / Branch<span className="ml-0.5 text-red-500">*</span>
                </legend>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  {allowedLocations.map(loc => {
                    const checked = formData.location === loc;
                    return (
                      <label key={loc} className={`relative flex cursor-pointer items-center gap-2.5 rounded-xl border border-solid px-3 py-2.5 transition-colors sm:min-w-[9rem] ${optionCard(checked)}`}>
                        <input
                          required
                          type="radio"
                          name="location"
                          value={loc}
                          checked={checked}
                          onChange={(e) => selectBranch(e.target.value)}
                          className="peer sr-only"
                        />
                        <span aria-hidden="true" className={`grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2 border-solid peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-1 ${checked ? 'border-primary-500 bg-primary-500' : 'border-neutral-300 bg-white dark:border-neutral-600 dark:bg-neutral-800'}`}>
                          {checked && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                        </span>
                        <MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-neutral-400" />
                        <span className="text-sm font-medium text-neutral-800 dark:text-neutral-100">{loc}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {/* Medicine Selection */}
            <div>
              <p className="m-0 mb-1.5 flex flex-wrap items-baseline gap-x-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                <span>Select Medicines<span className="ml-0.5 text-red-500">*</span></span>
                <span className="text-xs font-normal text-neutral-400">(Maximum 2 · {formData.items.length}/2 selected)</span>
                {isLoadingMedicines && <span className="text-xs font-normal text-neutral-500">(Loading...)</span>}
              </p>

              {isLoadingMedicines ? (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-neutral-100/70 p-8 text-sm text-neutral-500 dark:bg-neutral-800/60 dark:text-neutral-400">
                  {spinner()}
                  Loading available medicines...
                </div>
              ) : Object.keys(groupedMedicines).length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center dark:border-neutral-700">
                  <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-2xl bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500"><Pill className="h-6 w-6" /></span>
                  <p className="m-0 text-sm text-neutral-500 dark:text-neutral-400">No medicines available at this time. Please try again later.</p>
                </div>
              ) : (
                <div className="grid max-h-[28rem] grid-cols-1 items-start gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                  {Object.values(groupedMedicines).map((medicineGroup) => {
                    const itemCode = medicineGroup.item_code;
                    const isSelected = formData.items.some(item => item.itemCode === itemCode);
                    const selectedCount = formData.items.length;
                    const canSelect = isSelected || selectedCount < 2;
                    const sortedBatches = canViewBatchDetails
                      ? [...(medicineGroup.batches || [])].sort((a, b) => {
                        const dateA = new Date(a.expiryDate || '2099-12-31').getTime();
                        const dateB = new Date(b.expiryDate || '2099-12-31').getTime();
                        return dateA - dateB;
                      })
                      : [];

                    return (
                      <div key={itemCode} className={`rounded-xl border border-solid px-3 py-2.5 transition-colors ${canSelect ? optionCard(isSelected) : 'border-neutral-200 bg-neutral-50 opacity-60 dark:border-neutral-800 dark:bg-neutral-900'}`}>
                        <label className={`relative flex items-start gap-2.5 ${canSelect ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={!canSelect}
                            onChange={() => {
                              if (isSelected) {
                                handleMedicineToggle(itemCode, medicineGroup);
                              } else if (canSelect) {
                                handleMedicineToggle(itemCode, medicineGroup);
                              }
                            }}
                            className="peer sr-only"
                          />
                          <span aria-hidden="true" className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-md border-2 border-solid peer-focus-visible:ring-2 peer-focus-visible:ring-primary-500 peer-focus-visible:ring-offset-1 ${isSelected ? 'border-primary-500 bg-primary-500 text-white' : 'border-neutral-300 bg-white dark:border-neutral-600 dark:bg-neutral-800'}`}>
                            {isSelected && <Check className="h-3 w-3" strokeWidth={3.5} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-neutral-800 dark:text-white">{medicineGroup.item_name}</span>
                            {!canSelect && !isSelected && (
                              <span className="mt-0.5 block text-xs text-red-600 dark:text-red-400">Maximum 2 medicines reached</span>
                            )}
                          </span>
                        </label>

                        {canViewBatchDetails && (
                          <div className="mt-2 space-y-0.5 border-t border-solid border-neutral-200 pt-2 text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-600 dark:text-neutral-500">Available Batches:</div>
                            {sortedBatches.length > 0 ? (
                              <ul className="m-0 list-none space-y-0.5 p-0">
                                {sortedBatches.map((batch, idx) => (
                                  <li key={batch.id} className="flex items-start gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-400">
                                    <span className="flex-shrink-0">
                                      {idx === 0 && sortedBatches.length > 1 ? (
                                        <span title="First to be dispensed (FEFO)" className="rounded bg-success-100 px-1 py-0.5 text-[9px] font-bold leading-none text-success-700 dark:bg-success-900/30 dark:text-success-300">FEFO</span>
                                      ) : (
                                        <span className="text-neutral-400 dark:text-neutral-600">•</span>
                                      )}
                                    </span>
                                    <span className="flex-1">{formatBatchDisplay(batch, { compact: true, showUnit: false })}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <div className="text-[10px] text-neutral-400 dark:text-neutral-600">No batches available</div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Selected Medicines Summary */}
            {formData.items.length > 0 && (
              <div className="rounded-xl border border-solid border-primary-200 bg-primary-50 px-3 py-2.5 dark:border-primary-500/30 dark:bg-primary-500/10">
                <p className="m-0 mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-300">Selected Medicines ({formData.items.length}/2)</p>
                <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                  {formData.items.map((item) => (
                    <li key={item.itemCode} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-neutral-800 shadow-sm dark:bg-neutral-800 dark:text-neutral-100">
                      <Pill aria-hidden="true" className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                      {getMedicineDisplayText(item.itemCode)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Submit Button */}
            <div className="flex justify-end border-t border-solid border-neutral-100 pt-4 dark:border-neutral-800">
              <button
                type="submit"
                disabled={isSubmitting || formData.items.length === 0}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary-500 px-6 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {isSubmitting ? (
                  <>
                    {spinner('h-4 w-4')}
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <Send aria-hidden="true" className="h-4 w-4" />
                    <span>Submit Medicine Request</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Info Card */}
        <RequestGuidelines />
      </div>

      {/* Request History */}
      <section className="rounded-2xl border border-solid border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white shadow-sm">
            <History className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-lg font-bold leading-tight text-neutral-800 dark:text-neutral-100 sm:text-xl">Request History</h2>
            <p className="m-0 mt-0.5 text-xs text-neutral-500 dark:text-neutral-400 sm:text-sm">Your past medicine requests and their status</p>
          </div>
          {requests.length > 0 && <span className="shrink-0 rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">{requests.length}</span>}
        </div>

        {isLoadingHistory ? (
          <div className="flex flex-col items-center gap-2 p-8 text-sm text-neutral-500 dark:text-neutral-400">
            {spinner()}
            Loading request history...
          </div>
        ) : requests.length > 0 ? (
          <>
            {/* Desktop: table */}
            <div className="hidden overflow-x-auto rounded-xl border border-solid border-neutral-200 dark:border-neutral-700 md:block">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-neutral-50 dark:bg-neutral-800/60">
                    {['Date', 'Purpose', 'Items', 'Notes', 'Status'].map((label) => (
                      <th key={label} className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageRequests.map((request) => (
                    <tr key={request.id} className="border-t border-solid border-neutral-100 transition-colors hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50">
                      <td className="whitespace-nowrap px-4 py-3 text-sm text-neutral-800 dark:text-neutral-100">{formatDate(request.created_at ?? request.createdAt ?? request.requestDate)}</td>
                      <td className="max-w-[220px] px-4 py-3">{purposeCell(request)}</td>
                      <td className="px-4 py-3 text-sm text-neutral-800 dark:text-neutral-100">{resolveMedicineNamesForRequest(request.items, request.status)}</td>
                      <td className="max-w-[180px] px-4 py-3">{notesCell(request)}</td>
                      <td className="px-4 py-3">
                        <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${getStatusColor(request.status)}`}>
                          {request.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phones: cards */}
            <ul className="m-0 list-none space-y-2 p-0 md:hidden">
              {pageRequests.map((request) => (
                <li key={request.id} className="rounded-xl border border-solid border-neutral-200 px-3 py-2.5 dark:border-neutral-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">{formatDate(request.created_at ?? request.createdAt ?? request.requestDate)}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getStatusColor(request.status)}`}>{request.status}</span>
                  </div>
                  <p className="m-0 mt-1 text-sm font-semibold text-neutral-800 dark:text-neutral-100">{resolveMedicineNamesForRequest(request.items, request.status)}</p>
                  <div className="mt-1.5 space-y-1">
                    <div className="flex min-w-0 items-baseline gap-2"><span className="w-14 shrink-0 text-xs text-neutral-500 dark:text-neutral-400">Purpose</span><span className="min-w-0">{purposeCell(request)}</span></div>
                    <div className="flex min-w-0 items-baseline gap-2"><span className="w-14 shrink-0 text-xs text-neutral-500 dark:text-neutral-400">Notes</span><span className="min-w-0">{notesCell(request)}</span></div>
                  </div>
                </li>
              ))}
            </ul>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className="grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-neutral-100 text-neutral-600 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {Array.from({ length: totalPages }, (_, i) => (
                  <button
                    key={i + 1}
                    type="button"
                    aria-current={currentPage === i + 1 ? 'page' : undefined}
                    onClick={() => setCurrentPage(i + 1)}
                    className={`grid h-9 min-w-[2.25rem] cursor-pointer place-items-center rounded-full px-2 text-sm font-semibold transition-colors ${
                      currentPage === i + 1
                        ? 'bg-primary-500 text-white'
                        : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700'
                    }`}
                  >
                    {i + 1}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className="grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-neutral-100 text-neutral-600 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-2xl bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500"><Inbox className="h-7 w-7" /></span>
            <p className="m-0 text-sm text-neutral-600 dark:text-neutral-400">No medicine requests yet. Submit your first request above!</p>
          </div>
        )}
      </section>

      {/* Staff Notes Modal */}
      {selectedNotes && renderTextModal('Staff Notes', selectedNotes, () => setSelectedNotes(null))}

      {/* Purpose Modal */}
      {selectedPurpose && renderTextModal('Medical Condition / Purpose', selectedPurpose, () => setSelectedPurpose(null))}
        </>
      )}
    </div>
  );
};

export default MedicineRequestPage;
