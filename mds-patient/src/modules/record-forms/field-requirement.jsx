export default function FieldRequirement({ required }) {
  return required
    ? <span aria-hidden="true" className="ml-1 text-error-600 dark:text-error-400">*</span>
    : <span aria-hidden="true" className="ml-2 font-normal text-secondary-500 dark:text-neutral-400">Optional</span>;
}
