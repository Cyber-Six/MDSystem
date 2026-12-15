import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useState, useEffect } from 'react';

const FAQsModal = ({ isOpen, onClose }) => {
  const [openIndex, setOpenIndex] = useState(null);

  useEffect(() => {
    if (!isOpen) {
      setOpenIndex(null);
      return;
    }
    const handleEscape = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  const faqs = [
    {
      question: 'How do I sign in and manage my account?',
      answer: 'Use your staff credentials on the sign-in page. If you forget your password, select Forgot password and follow the email instructions. You can change your password or enable two-factor authentication in Settings.'
    },
    {
      question: 'How do I review and approve patient records?',
      answer: 'Open the patient record from the dashboard or patient list. Review the submitted information, request corrections if needed, or approve the record. Patients are notified of your decision.'
    },
    {
      question: 'How do I manage appointments?',
      answer: 'Use the Appointments module to view, approve, decline, or reschedule patient appointment requests. You can also configure available services, dates, and session slots from the availability manager.'
    },
    {
      question: 'How do medicine requests work?',
      answer: 'Patient medicine requests appear in the Medicine Requests module. Review each request, check inventory availability, and approve or decline. Approved requests are tracked through dispensing.'
    },
    {
      question: 'How do I use Health Chat?',
      answer: 'Open Health Chat to view patient inquiries. Accept a chat request to start a session. You can exchange messages, share attachments, transfer chats to other staff, and close sessions when resolved.'
    },
    {
      question: 'How do I manage documents?',
      answer: 'Use the Documents module to request files from patients, review uploaded documents, and issue documents. Patients are notified when you request or issue a document.'
    },
    {
      question: 'How do I send announcements?',
      answer: 'Use the Announcements module to create and publish clinic announcements. Announcements appear on the patient dashboard and in notifications.'
    },
    {
      question: 'How do I manage medical inventory?',
      answer: 'Use the Medical Inventory module to track supplies, add new items, manage batches, handle direct releases, and monitor expiring items.'
    },
    {
      question: 'Where can I see staff analytics?',
      answer: 'Open the Analytics module for an overview of clinic activity including patient records, appointments, medicine requests, and other metrics. You can export reports as needed.'
    },
    {
      question: 'How do I change the appearance?',
      answer: 'Open the user menu and choose Theme to cycle between light, dark, and system themes.'
    },
    {
      question: 'What if I see unfamiliar login activity?',
      answer: 'Check Login Activity in Settings, change your password immediately, and contact support if you do not recognize a sign-in. Enable two-factor authentication for added security.'
    },
    {
      question: 'How do I contact support or send feedback?',
      answer: 'Open Help & Support in the user menu. Contact Support opens an email to the support address, and Feedback opens the feedback form in a new tab.'
    }
  ];

  const toggleFAQ = (index) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  const FAQItem = ({ faq, index }) => {
    const isItemOpen = openIndex === index;

    return (
      <div className="border border-neutral-200 dark:border-neutral-700 rounded-lg overflow-hidden">
        <button
          onClick={() => toggleFAQ(index)}
          type="button"
          aria-expanded={isItemOpen}
          className="
            w-full px-4 py-3 flex items-center justify-between
            bg-white dark:bg-neutral-800
            hover:bg-neutral-50 dark:hover:bg-neutral-700
            transition-colors duration-200
            text-left
          "
        >
          <span className="font-medium text-secondary-800 dark:text-white pr-4">
            {faq.question}
          </span>
          {isItemOpen ? (
            <ChevronUp className="w-5 h-5 text-primary-500 flex-shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-neutral-400 dark:text-neutral-400 flex-shrink-0" />
          )}
        </button>
        <div
          className="grid overflow-hidden transition-[grid-template-rows,opacity] duration-200 ease-out"
          style={{
            gridTemplateRows: isItemOpen ? '1fr' : '0fr',
            opacity: isItemOpen ? 1 : 0,
          }}
          aria-hidden={!isItemOpen}
        >
          <div className="min-h-0">
            <div className={`bg-neutral-50 dark:bg-neutral-700 border-t transition-colors duration-200 ${
              isItemOpen
                ? 'border-neutral-200 dark:border-neutral-700 px-4 py-3'
                : 'border-transparent px-4 py-0'
            }`}>
              <p className="text-sm text-secondary-600 dark:text-neutral-300 leading-relaxed">
                {faq.answer}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[4px]"
        onClick={onClose}
      />
      <div className="relative w-full max-w-lg mx-4 bg-white dark:bg-neutral-900 rounded-xl shadow-2xl border border-neutral-200 dark:border-neutral-700 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-700">
          <h2 className="text-lg font-semibold text-secondary-800 dark:text-white">
            Frequently Asked Questions
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-secondary-400 hover:text-secondary-600 dark:text-neutral-400 dark:hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="p-4 bg-neutral-50 dark:bg-neutral-800 rounded-lg border border-neutral-200 dark:border-neutral-700">
            <p className="text-sm text-secondary-600 dark:text-neutral-300">
              Find answers to common questions about using the staff portal. If you can't find what you're looking for, please contact support.
            </p>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
            {faqs.map((faq, index) => (
              <FAQItem key={index} faq={faq} index={index} />
            ))}
          </div>

          <button
            onClick={onClose}
            className="
              w-full px-4 py-2.5
              bg-neutral-100 dark:bg-neutral-800
              text-secondary-600 dark:text-neutral-300
              rounded-lg font-medium
              hover:bg-neutral-200 dark:hover:bg-neutral-700
              transition-colors duration-200
            "
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default FAQsModal;
