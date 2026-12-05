import React, { useState, useEffect } from 'react';
import { Check, Info, Pill, X } from 'lucide-react';
import { sendGraphQLRequest } from '../../../utils/graphql-client';

/**
 * Request Notification Modal
 * Shows patient notifications when their medicine request is approved or rejected
 */
const RequestNotificationModal = ({ request, onDismiss, batches, groupedMedicines }) => {
  const [availableMedicines, setAvailableMedicines] = useState([]);
  
  // Fetch available medicines to look up names
  useEffect(() => {
    if (!request) return;
    
    const fetchMedicines = async () => {
      try {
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
          { location: null, offset: 0, limit: 200 },
          { endpoint: '/medical-inventory/medicine-request/patient' }
        );
        
        setAvailableMedicines(data.getAvailableMedicine || []);
      } catch (error) {
        console.error('Error fetching available medicines:', error);
      }
    };
    
    fetchMedicines();
  }, [request?.id]);
  
  if (!request) return null;

  const isApproved = request.status?.toLowerCase() === 'approved';
  const isRejected = request.status?.toLowerCase() === 'rejected';

  if (!isApproved && !isRejected) return null;

  // Helper function to resolve a single medicine name
  const resolveMedicineName = (item) => {
    if (item.itemName) {
      return item.itemName;
    }
    
    const medicineId = item.medicineId;
    const batchId = item.batchId;
    
    // Try to find from availableMedicines (most reliable source)
    const medicine = availableMedicines?.find((m) => 
      String(m.id) === String(batchId) || 
      String(m.id) === String(medicineId) ||
      String(m.batchId) === String(medicineId)
    );
    if (medicine?.item_name) {
      return medicine.item_name;
    }
    
    // Try from batches using medicineId or batchId
    const batch = batches?.find((b) => 
      String(b.id) === String(batchId) || 
      String(b.medicalItemId) === String(medicineId) ||
      String(b.id) === String(medicineId)
    );
    if (batch?.item_name) {
      return batch.item_name;
    }
    
    // Try from groupedMedicines (has item_code -> medicine group mapping)
    if (groupedMedicines && Object.values(groupedMedicines).length > 0) {
      const medicineGroup = Object.values(groupedMedicines).find(m =>
        m.batches?.some(b => 
          String(b.id) === String(medicineId) || 
          String(b.id) === String(batchId)
        )
      );
      if (medicineGroup?.item_name) {
        return medicineGroup.item_name;
      }
    }
    
    return null;
  };
  
  // Get all medicine names from all items in the request
  let medicineNames = [];
  if (request.items && request.items.length > 0) {
    medicineNames = request.items
      .map(item => resolveMedicineName(item))
      .filter(name => name !== null && name !== undefined);
  }
  
  // Format medicine names for display
  let itemName = medicineNames.length > 0 
    ? medicineNames.length === 1 
      ? medicineNames[0]
      : medicineNames.join(', ')
    : 'Your medicine';
  
  const purpose = request.purpose || 'Medicine request';
  const notes = request.notes || '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="medicine-notification-title" className="w-full max-w-lg rounded-2xl border border-solid border-neutral-200 bg-white p-5 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:p-6">
        {/* Header */}
        <div className="mb-4 flex items-center gap-3">
          <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white ${isApproved ? 'bg-green-600' : 'bg-red-500'}`}>
            {isApproved ? <Check className="h-5 w-5" strokeWidth={3} /> : <X className="h-5 w-5" strokeWidth={3} />}
          </span>
          <h2 id="medicine-notification-title" className="m-0 text-lg font-bold text-neutral-800 dark:text-neutral-100">
            {isApproved ? 'Request Approved' : 'Request Rejected'}
          </h2>
        </div>

        {/* Content */}
        <div className="mb-5 space-y-3">
          {/* Status Message */}
          <p className="m-0 text-sm text-neutral-700 dark:text-neutral-300">
            {isApproved
              ? `Your medicine request for ${itemName} has been approved. You may now proceed to the clinic to collect your medicine.`
              : `Your medicine request for ${itemName} has been rejected.`}
          </p>

          {/* Request Details */}
          <div className="space-y-2 rounded-xl bg-neutral-100/70 p-3 dark:bg-neutral-800/60">
            <div className="flex justify-between gap-3">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Request ID</span>
              <span className="font-mono text-xs text-neutral-700 dark:text-neutral-300">#{request.id}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Medicine{medicineNames.length > 1 ? 's' : ''}</span>
              <div className="flex flex-wrap gap-1.5">
                {(medicineNames.length > 0 ? medicineNames : [itemName]).map((name, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-neutral-800 dark:bg-neutral-900 dark:text-neutral-100">
                    <Pill aria-hidden="true" className="h-3 w-3 text-green-600 dark:text-green-400" />
                    {name}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">Purpose</span>
              <span className="break-words text-xs text-neutral-700 dark:text-neutral-300">{purpose}</span>
            </div>
          </div>

          {/* Notes */}
          {notes && (
            <div className={`rounded-xl border border-solid p-3 ${
              isApproved
                ? 'border-primary-200 bg-primary-50 dark:border-primary-500/30 dark:bg-primary-500/10'
                : 'border-red-200 bg-red-50 dark:border-red-800/60 dark:bg-red-950/40'
            }`}>
              <p className={`m-0 mb-1 text-[10px] font-semibold uppercase tracking-wider ${
                isApproved ? 'text-primary-700 dark:text-primary-400' : 'text-red-600 dark:text-red-400'
              }`}>
                {isApproved ? 'Staff Notes' : 'Reason'}
              </p>
              <p className={`m-0 whitespace-pre-wrap break-words text-sm ${
                isApproved ? 'text-neutral-800 dark:text-neutral-100' : 'text-red-800 dark:text-red-200'
              }`}>
                {notes}
              </p>
            </div>
          )}

          {/* Pickup Instructions */}
          {isApproved && (
            <div className="flex items-start gap-2.5 rounded-xl border border-solid border-green-200 bg-green-50 p-3 dark:border-green-800/60 dark:bg-green-950/40">
              <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
              <p className="m-0 text-xs text-green-800 dark:text-green-200">
                Please visit the clinic during business hours to collect your medicine. Bring your patient ID for verification.
              </p>
            </div>
          )}
        </div>

        {/* Action Button */}
        <button
          type="button"
          onClick={onDismiss}
          className="w-full cursor-pointer rounded-full bg-primary-500 px-4 py-2.5 text-sm font-semibold text-neutral-800 transition-colors hover:bg-primary-600"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

export default RequestNotificationModal;
