import React, { useEffect, useRef, useState } from 'react';
import { axiosRequest } from '../../packages-core-adapter';

const path = '/documents/issuer/profile';
const input = 'mt-1 block w-full rounded-md border border-neutral-400 bg-transparent p-2';

export default function IssuerProfile({ close, children }) {
  const dialog = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [title, setTitle] = useState('');
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    if (!dialog.current.open) dialog.current.showModal();
    setMessage('');
    axiosRequest.get(path, { signal: controller.signal, sensitive: true })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setTitle(data.title || '');
        setProfile(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage('Unable to load your credentials.');
      });
    return () => controller.abort();
  }, [attempt]);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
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
      await axiosRequest.put(path, { title: title.trim(), ptrNo, licenseNo, image, password: fields.get('password') }, { sensitive: true });
      setProfile(previous => ({ ...previous, title: title.trim(), ptrNo, licenseNo, signed: true, ready: Boolean(previous.issuerName) }));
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

  if (children && profile?.ready) return children;

  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="issuer-title"
      onClick={event => { if (event.target === event.currentTarget && !saving) dialog.current.close(); }}
      onCancel={event => { if (saving) event.preventDefault(); }}
      className="fixed left-1/2 top-1/2 m-0 w-[calc(100%-2rem)] max-h-[90dvh] max-w-lg overflow-y-auto border border-neutral-200 dark:border-neutral-700 -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-black/60 dark:bg-neutral-800 dark:text-white">
      <div className="space-y-4 p-5 text-sm">
        <div className="flex items-center justify-between">
          <h2 id="issuer-title" className="text-lg font-semibold">{children ? "Complete credentials to issue" : "Document credentials"}</h2>
          <button disabled={saving} onClick={() => dialog.current.close()}>Close</button>
        </div>
        {!profile && !message && <p role="status">Checking document credentials…</p>}
        {!profile && message && <button type="button" className="underline" onClick={() => setAttempt(n => n + 1)}>Retry</button>}
        {profile && <>
          <div className="rounded-lg bg-neutral-100 p-3 dark:bg-neutral-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">Printed on certificates and prescriptions</span>
              <span className={profile.ready ? 'text-xs text-emerald-600 dark:text-emerald-300' : 'text-xs text-amber-700 dark:text-amber-300'}>
                {profile.ready ? 'Ready to issue' : 'Issuing locked'}
              </span>
            </div>
            {profile.issuerName
              ? <p className="mt-2 break-words font-semibold">{[profile.issuerName, title.trim()].filter(Boolean).join(', ')}</p>
              : <p role="alert">Ask an administrator to complete your staff surname before issuing documents.</p>}
          </div>
          <form onSubmit={save}>
            <fieldset disabled={saving} className="min-w-0 space-y-4">
              <label className="block">Professional title
                <input name="title" value={title} onChange={event => setTitle(event.target.value)} className={input} required maxLength={50} placeholder="e.g. MD or DMD" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>PTR number<input required className={input} name="ptrNo" maxLength={40} defaultValue={profile.ptrNo} /></label>
                <label>License number<input required className={input} name="licenseNo" maxLength={40} defaultValue={profile.licenseNo} /></label>
              </div>
              <label className="block rounded-lg border border-dashed border-neutral-400 p-3">
                {profile.signed ? 'Signature saved · Replace PNG (optional)' : 'Upload your signature'}
                <input name="image" className="my-2 block w-full text-xs file:mr-2 file:rounded-md file:border-0 file:px-3 file:py-2" type="file" accept="image/png" required={!profile.signed} />
                <span className="text-xs text-neutral-500 dark:text-neutral-400">PNG up to 256 KB, 4096 pixels per side and 8 million pixels total.</span>
              </label>
              <label className="block">Confirm your password<input name="password" type="password" autoComplete="current-password" className={input} required /></label>
              <button disabled={!profile.issuerName || !title.trim()} className="w-full rounded-md bg-primary-500 px-4 py-2.5 font-semibold text-black disabled:opacity-50">
                {saving ? 'Saving…' : children ? 'Save and continue' : 'Save credentials'}
              </button>
            </fieldset>
          </form>
        </>}
        <p role="status">{message}</p>
      </div>
    </dialog>
  );
}
