import { formatMediaUploadLimit, useMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';
import { axiosRequest } from '../../packages-core-adapter';
import { getFileSizeError } from '@mdsystem/core/validation/file-upload';
import { useState } from 'react';
import { Mail, Phone, Paperclip, X } from 'lucide-react';
import Modal from '@core/components/modals/modal';

const ContactSupportModal = ({ isOpen, onClose }) => {
  const fileSizeMB = useMediaUploadLimit(axiosRequest);
  const uploadLimit = formatMediaUploadLimit(fileSizeMB);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    description: ''
  });
  const [attachedFile, setAttachedFile] = useState(null);
  const [errors, setErrors] = useState({});

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    // Clear error when user starts typing
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const sizeError = getFileSizeError(file, fileSizeMB);
      if (sizeError) {
        setErrors(prev => ({ ...prev, file: sizeError }));
        return;
      }
      setAttachedFile(file);
      setErrors(prev => ({ ...prev, file: '' }));
    }
  };

  const removeFile = () => {
    setAttachedFile(null);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const newErrors = {};

    if (!formData.name.trim()) newErrors.name = 'Name is required';
    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = 'Email is invalid';
    }
    if (!formData.subject.trim()) newErrors.subject = 'Subject is required';
    if (!formData.description.trim()) newErrors.description = 'Description is required';

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({ submit: 'Support requests cannot be submitted here yet.' });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Contact Support"
      size="lg"
      className="max-h-[88vh]"
      contentClassName="pr-1"
      backdropBlur={4}
      backdropOpacity={0.72}
    >
      <div className="space-y-4">
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          Online support requests are not available yet. This form does not send messages.
        </p>
        {/* Contact Info */}
        <div className="p-4 bg-gray-50 dark:bg-neutral-800 rounded-lg border border-gray-200 dark:border-neutral-700">
          <p className="text-sm font-medium text-gray-800 dark:text-white mb-2">
            Need immediate assistance?
          </p>
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-neutral-300">
              <Mail className="w-4 h-4 text-primary-500" />
              <a href="mailto:support@tip.edu.ph" className="hover:text-primary-500 transition-colors">
                support@tip.edu.ph
              </a>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-700 dark:text-neutral-300">
              <Phone className="w-4 h-4 text-primary-500" />
              <a href="tel:+6329111611" className="hover:text-primary-500 transition-colors">
                +63 2 9111 6111
              </a>
            </div>
          </div>
        </div>

        {/* Support Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Name */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-neutral-300 mb-2">
                Name <span className="text-error-500">*</span>
              </label>
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleChange}
                className={`
                  w-full px-4 py-2.5
                  bg-white dark:bg-neutral-800
                  border ${errors.name ? 'border-error-500' : 'border-gray-300 dark:border-neutral-700'}
                  rounded-lg
                  text-gray-800 dark:text-white
                  placeholder-gray-400 dark:placeholder-gray-500
                  focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                  transition-colors duration-200
                `}
                placeholder="Your name"
              />
              {errors.name && (
                <p className="mt-1 text-sm text-error-500">{errors.name}</p>
              )}
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-neutral-300 mb-2">
                Email <span className="text-error-500">*</span>
              </label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                className={`
                  w-full px-4 py-2.5
                  bg-white dark:bg-neutral-800
                  border ${errors.email ? 'border-error-500' : 'border-gray-300 dark:border-neutral-700'}
                  rounded-lg
                  text-gray-800 dark:text-white
                  placeholder-gray-400 dark:placeholder-gray-500
                  focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                  transition-colors duration-200
                `}
                placeholder="your.email@tip.edu.ph"
              />
              {errors.email && (
                <p className="mt-1 text-sm text-error-500">{errors.email}</p>
              )}
            </div>
          </div>

          {/* Subject */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-neutral-300 mb-2">
              Subject <span className="text-error-500">*</span>
            </label>
            <input
              type="text"
              name="subject"
              value={formData.subject}
              onChange={handleChange}
              className={`
                w-full px-4 py-2.5
                bg-white dark:bg-neutral-800
                border ${errors.subject ? 'border-error-500' : 'border-gray-300 dark:border-neutral-700'}
                rounded-lg
                text-gray-800 dark:text-white
                placeholder-gray-400 dark:placeholder-gray-500
                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                transition-colors duration-200
              `}
              placeholder="Brief description of your issue"
            />
            {errors.subject && (
              <p className="mt-1 text-sm text-error-500">{errors.subject}</p>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-neutral-300 mb-2">
              Issue Description <span className="text-error-500">*</span>
            </label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows="4"
              className={`
                w-full px-4 py-2.5
                bg-white dark:bg-neutral-800
                border ${errors.description ? 'border-error-500' : 'border-gray-300 dark:border-neutral-700'}
                rounded-lg
                text-gray-800 dark:text-white
                placeholder-gray-400 dark:placeholder-gray-500
                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent
                transition-colors duration-200
                resize-none
              `}
              placeholder="Please describe your issue in detail..."
            />
            {errors.description && (
              <p className="mt-1 text-sm text-error-500">{errors.description}</p>
            )}
          </div>

          {/* File Attachment */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-neutral-300 mb-2">
              Attachment (Optional)
            </label>
            {!attachedFile ? (
              <label className="
                flex items-center justify-center gap-2
                w-full px-4 py-3
                border-2 border-dashed border-gray-300 dark:border-neutral-700
                rounded-lg cursor-pointer
                hover:border-primary-400 dark:hover:border-primary-600
                hover:bg-gray-50 dark:hover:bg-neutral-700
                transition-colors duration-200
              ">
                <Paperclip className="w-5 h-5 text-gray-500 dark:text-neutral-400" />
                <span className="text-sm text-gray-700 dark:text-neutral-300">
                  Click to attach a file{uploadLimit}
                </span>
                <input
                  type="file"
                  onChange={handleFileChange}
                  className="hidden"
                  accept="image/*,.pdf,.doc,.docx"
                />
              </label>
            ) : (
              <div className="
                flex items-center justify-between
                px-4 py-3
                bg-gray-50 dark:bg-neutral-800
                border border-gray-300 dark:border-neutral-700
                rounded-lg
              ">
                <div className="flex items-center gap-2">
                  <Paperclip className="w-5 h-5 text-primary-500" />
                  <span className="text-sm text-gray-800 dark:text-white">
                    {attachedFile.name}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-neutral-400">
                    ({(attachedFile.size / 1024).toFixed(2)} KB)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={removeFile}
                  className="p-1 text-neutral-500 hover:text-error-500 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            )}
            {errors.file && (
              <p className="mt-1 text-sm text-error-500">{errors.file}</p>
            )}
          </div>

          {/* Buttons */}
          {errors.submit && <p role="alert" className="text-sm text-error-600 dark:text-error-400">{errors.submit}</p>}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="
                flex-1 px-4 py-2.5 
                border border-gray-300 dark:border-neutral-700
                text-gray-700 dark:text-neutral-300
                rounded-lg font-medium
                hover:bg-gray-50 dark:hover:bg-neutral-700
                transition-colors duration-200
              "
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled
              className="
                flex-1 px-4 py-2.5 
                bg-primary-500 hover:bg-primary-600 
                text-white rounded-lg font-medium
                transition-colors duration-200
                focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2
                disabled:opacity-50 disabled:cursor-not-allowed
              "
            >
              Submit Request
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};

export default ContactSupportModal;
