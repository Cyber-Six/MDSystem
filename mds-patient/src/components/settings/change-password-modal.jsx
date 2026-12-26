import ChangePasswordSettings from '../../modules/settings/change-password-settings';

export default function ChangePasswordModal({ isOpen, onClose }) {
  return isOpen ? <ChangePasswordSettings onClose={onClose} /> : null;
}
