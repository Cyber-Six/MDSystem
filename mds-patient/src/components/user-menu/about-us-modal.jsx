import { CalendarDays, FileHeart, MessageCircle, Pill } from 'lucide-react';
import Modal from '../modals/modal';

const features = [
  { icon: FileHeart, title: 'Health records', description: 'View and update your medical and dental information.' },
  { icon: CalendarDays, title: 'Appointments', description: 'Request and keep track of your clinic appointments.' },
  { icon: Pill, title: 'Medicine requests', description: 'Request medicines and follow their status.' },
  { icon: MessageCircle, title: 'Health chat', description: 'Communicate with the healthcare team.' },
];

export default function AboutUsModal({ isOpen, onClose }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="About Us" size="md" backdropBlur={4} backdropOpacity={0.72}>
      <div className="space-y-5">
        <div className="flex items-center gap-4 rounded-xl border border-primary-200 bg-primary-50 p-4 dark:border-primary-800 dark:bg-primary-900/30">
          <img src="/MDSystem.png" alt="" className="h-14 w-14 shrink-0 object-contain" />
          <div>
            <h3 className="m-0 text-lg font-bold text-secondary-900 dark:text-white">MDSystem</h3>
            <p className="m-0 mt-1 text-sm text-secondary-700 dark:text-neutral-200">Your patient portal for medical and dental services.</p>
          </div>
        </div>
        <p className="m-0 text-sm leading-relaxed text-secondary-700 dark:text-neutral-300">
          MDSystem brings patient services and health information together, helping patients and healthcare staff manage care in one place.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {features.map(({ icon: Icon, title, description }) => (
            <div key={title} className="flex gap-3 rounded-xl border border-neutral-200 p-3 dark:border-neutral-700">
              <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary-700 dark:text-primary-400" />
              <div>
                <h4 className="m-0 text-sm font-semibold text-secondary-900 dark:text-neutral-100">{title}</h4>
                <p className="m-0 mt-1 text-sm leading-relaxed text-secondary-600 dark:text-neutral-300">{description}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
