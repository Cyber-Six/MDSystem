import React, { useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../packages-core-adapter';

const path = '/documents/issuer/profile';
const input = 'mt-1 block w-full rounded-md border border-neutral-400 bg-transparent p-2';

export default function IssuerProfile({ close }) {
  const dialog = useRef(null);
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    dialog.current.showModal();
    axiosRequest.get(path, { signal: controller.signal, sensitive: true })
      .then(({ data }) => setProfile(data))
      .catch(() => {
        if (!controller.signal.aborted) setMessage('Unable to load your credentials.');
      });
    return () => controller.abort();
  }, []);

  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = fields.get('image');
    if (file.size > 256 * 1024) return setMessage('Choose a PNG under 256 KB.');
    setSaving(true);
    setMessage('');
    try {
      const image = file.size ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob([file], { type: 'image/png' }));
      }) : null;
      const ptrNo = fields.get('ptrNo').trim();
      const licenseNo = fields.get('licenseNo').trim();
      await axiosRequest.put(path, { ptrNo, licenseNo, image, password: fields.get('password') }, { sensitive: true });
      setProfile({ ptrNo, licenseNo, signed: true });
      form.elements.image.value = '';
      setMessage('Credentials saved for future documents.');
    } catch (error) {
      setMessage(error.response?.data?.message || ({ 400: 'The request was rejected. Check that all fields are filled and the PNG can be opened.', 403: 'Check your password and issuing permission.',
        429: 'Too many attempts. Try again in five minutes.' })[error.response?.status] || 'Could not save credentials. Contact your administrator.');
    } finally {
      form.elements.password.value = '';
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="issuer-title"
      onClick={event => { if (event.target === event.currentTarget && !saving) dialog.current.close(); }}
      onCancel={event => { if (saving) event.preventDefault(); }}
      className="fixed left-1/2 top-1/2 m-0 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-black/60 dark:bg-neutral-800 dark:text-white">
      <div className="space-y-4 p-6 text-sm">
        <div className="flex items-center justify-between">
          <h2 id="issuer-title" className="text-lg font-semibold">Document credentials</h2>
          <button disabled={saving} onClick={() => dialog.current.close()}>Close</button>
        </div>
        <p>These details and your signature will appear on certificates and prescriptions you issue.</p>
        {profile && <form onSubmit={save} className="space-y-4">
          <label className="block">PTR number<input required className={input} name="ptrNo" maxLength={40} defaultValue={profile.ptrNo} /></label>
          <label className="block">License number<input required className={input} name="licenseNo" maxLength={40} defaultValue={profile.licenseNo} /></label>
          <label className="block">{profile.signed ? 'Replace saved signature (optional)' : 'Doctor e-signature'}
            <input name="image" className={input} type="file" accept="image/png" required={!profile.signed} />
          </label>
          <p>PNG up to 256 KB, 4096 pixels per side and 8 million pixels total. Large signatures are resized to fit.</p>
          <label className="block">Confirm your password<input name="password" type="password" autoComplete="current-password" className={input} required /></label>
          <button disabled={saving} className="rounded-md bg-primary-500 px-4 py-2 font-semibold text-black">{saving ? 'Saving…' : 'Save credentials'}</button>
        </form>}
        <p role="status">{message}</p>
      </div>
    </dialog>
  );
}
