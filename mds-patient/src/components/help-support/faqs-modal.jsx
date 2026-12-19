import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import Modal from '@core/components/modals/modal';

const FAQsModal = ({ isOpen, onClose }) => {
  const [openIndex, setOpenIndex] = useState(null);

  const faqs = [
    {
      question: 'How do I create an account and verify my email?',
      answer: 'Choose Create Account on the patient sign-in page and complete the registration form. Enter the six-digit code sent to your email. If you need another code, use Resend code when the cooldown ends.'
    },
    {
      question: 'What if I forget my password?',
      answer: 'Select Forgot password on the sign-in page and follow the email instructions. If you are signed in and know your current password, use Change Password in Settings.'
    },
    {
      question: 'Why do I need to complete my medical record?',
      answer: 'New patients complete an initial record for staff review. Some features remain unavailable until the record is approved. Students and employees see the fields appropriate to their profile.'
    },
    {
      question: 'How do I update my medical or dental record?',
      answer: 'Open Update Record and choose Medical, Dental, or Both. Complete the form, review your answers, and submit the request. Staff review the update before it is saved to your approved record.'
    },
    {
      question: 'What happens when staff request corrections?',
      answer: 'Open the requested revision, read the staff feedback, update the requested information, and submit again. Your revision returns to staff for review.'
    },
    {
      question: 'Can I cancel a record update request?',
      answer: 'On the website, open Update Record and choose Cancel request on the request card. Confirm the cancellation. A request that has already changed status may need to be refreshed before you can act.'
    },
    {
      question: 'Why is an update option unavailable?',
      answer: 'An active request can prevent another update for the same record scope. Check the request status or complete the requested revision before starting a conflicting update.'
    },
    {
      question: 'How do I book an appointment?',
      answer: 'Open Appointments, choose an available service, date and session, upload any required files, enter your purpose, and submit. Staff review your request and notify you of their decision.'
    },
    {
      question: 'Can I cancel or rebook an appointment?',
      answer: 'You can cancel an eligible active appointment from its appointment card. If your request is declined or expires, the appointment page lets you start a new request.'
    },
    {
      question: 'How do medicine requests work?',
      answer: 'Open Medicine Request, select your branch and medicines, enter your purpose, and submit. Staff review requests before dispensing. The page shows request limits and status, and lets you cancel an eligible pending request.'
    },
    {
      question: 'How do I contact clinic staff through Health Chat?',
      answer: 'Open Health Chat and submit your concern to start a request. Once connected with staff, you can exchange messages and supported attachments and review the session status.'
    },
    {
      question: 'Where do I find requested or issued documents?',
      answer: 'Open My Documents to view requests from the clinic, upload requested files, check review status, and open available issued documents. If a file is rejected, review the feedback and submit again.'
    },
    {
      question: 'Where can I see updates from the clinic?',
      answer: 'Use the notification bell for updates about your requests and the dashboard announcements for clinic news. Notification settings let you manage available delivery preferences.'
    },
    {
      question: 'How do I enable two-factor authentication?',
      answer: 'Open Settings and choose Two-Factor Authentication. Follow the setup instructions with an authenticator app and enter the verification code to complete setup.'
    },
    {
      question: 'What if I see unfamiliar login activity?',
      answer: 'Check Login Activity in Settings, change your password, and contact support if you do not recognize a sign-in. You can also enable two-factor authentication in Settings.'
    },
    {
      question: 'How do I change the appearance?',
      answer: 'Open the user menu and choose Appearance to change the theme. You can also manage your preferences in Settings.'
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
    const isOpen = openIndex === index;

    return (
      <div className="border border-gray-200 dark:border-neutral-700 rounded-lg overflow-hidden">
        <button
          onClick={() => toggleFAQ(index)}
          type="button"
          aria-expanded={isOpen}
          className="
            w-full px-4 py-3 flex items-center justify-between
            bg-white dark:bg-neutral-800
            hover:bg-gray-50 dark:hover:bg-neutral-700
            transition-colors duration-200
            text-left
          "
        >
          <span className="font-medium text-gray-800 dark:text-white pr-4">
            {faq.question}
          </span>
          {isOpen ? (
            <ChevronUp className="w-5 h-5 text-primary-500 flex-shrink-0" />
          ) : (
            <ChevronDown className="w-5 h-5 text-gray-400 dark:text-neutral-400 flex-shrink-0" />
          )}
        </button>
        <div
          className="grid overflow-hidden transition-[grid-template-rows,opacity] duration-200 ease-out"
          style={{
            gridTemplateRows: isOpen ? '1fr' : '0fr',
            opacity: isOpen ? 1 : 0,
          }}
          aria-hidden={!isOpen}
        >
          <div className="min-h-0">
            <div className={`bg-gray-50 dark:bg-neutral-700 border-t transition-colors duration-200 ${
              isOpen
                ? 'border-gray-200 dark:border-neutral-700 px-4 py-3'
                : 'border-transparent px-4 py-0'
            }`}>
              <p className="text-sm text-gray-700 dark:text-neutral-300 leading-relaxed">
                {faq.answer}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Frequently Asked Questions"
      size="lg"
      backdropBlur={4}
      backdropOpacity={0.72}
    >
      <div className="space-y-4">
        {/* Info Banner */}
        <div className="p-4 bg-gray-50 dark:bg-neutral-800 rounded-lg border border-gray-200 dark:border-neutral-700">
          <p className="text-sm text-gray-700 dark:text-neutral-300">
            Find answers to common questions about using the system. If you can't find what you're looking for, please contact support.
          </p>
        </div>

        {/* FAQ List */}
        <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
          {faqs.map((faq, index) => (
            <FAQItem key={index} faq={faq} index={index} />
          ))}
        </div>

        {/* Close Button */}
        <button
          onClick={onClose}
          className="
            w-full px-4 py-2.5 
            bg-gray-100 dark:bg-neutral-700
            text-gray-700 dark:text-neutral-300
            rounded-lg font-medium
            hover:bg-neutral-200 dark:hover:bg-neutral-600
            transition-colors duration-200
          "
        >
          Close
        </button>
      </div>
    </Modal>
  );
};

export default FAQsModal;
