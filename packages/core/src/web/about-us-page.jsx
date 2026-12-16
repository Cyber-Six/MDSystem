import React, { useEffect, useId, useRef, useState } from 'react';
import cyberSixEmblem from './cyber-six-emblem.png';
import alfonsoPhoto from './developer-photos/alfonso.jpg';
import garciaPhoto from './developer-photos/garcia.png';
import penaPhoto from './developer-photos/pena.jpg';
import riveraPhoto from './developer-photos/rivera.jpg';
import samaritaPhoto from './developer-photos/samarita.jpeg';
import yabutPhoto from './developer-photos/yabut.jpg';
import './about-us-page.css';

const developers = [
  {
    id: 1,
    name: 'Alexis Soley M. Alfonso',
    title: 'The Son of Ednis',
    motto: 'All in, all star.',
    photo: alfonsoPhoto,
    roles: ['Backend Developer'],
    description: 'Backend development and system support.',
    linkedIn: 'https://www.linkedin.com/in/soleyalfonso/',
    github: 'https://github.com/Soley999',
    email: '',
  },
  {
    id: 2,
    name: 'John Michael Garcia',
    title: 'Coffee Head',
    motto: <>Know what time it is? It’s <strong>JAY</strong> timeee.</>,
    photo: garciaPhoto,
    roles: ['Full-Stack Developer', 'Frontend Head', 'Infrastructure'],
    description: 'Full-stack development, frontend leadership, and infrastructure.',
    linkedIn: 'https://www.linkedin.com/in/jmgarcia-main/',
    github: 'https://github.com/K1taru',
    email: '',
  },
  {
    id: 3,
    name: 'John Rhey D. Peña',
    title: 'The Anomaly',
    motto: <>Time is <s>gold</s> <strong>gay*</strong></>,
    photo: penaPhoto,
    photoZoom: 1.12,
    roles: ['Full-Stack Developer', 'Backend Head', 'Infrastructure'],
    description: 'Full-stack development, backend leadership, and infrastructure.',
    linkedIn: 'https://www.linkedin.com/in/john-rhey-pena/',
    github: 'https://github.com/Jrhey124',
    email: '',
  },
  {
    id: 4,
    name: 'Bernie B. Rivera Jr.',
    title: 'Mr. Disrespectful',
    motto: '2D waifus is all I need, LOCK IN!!!',
    photo: riveraPhoto,
    roles: ['Frontend Developer'],
    description: 'Frontend development and interface implementation.',
    linkedIn: 'https://www.linkedin.com/in/bernie-jr-rivera/',
    github: 'https://github.com/Burniiiii',
    email: '',
  },
  {
    id: 5,
    name: 'King Rey Mark E. Samarita',
    title: 'The Glorious',
    motto: "If I'm the UI/UX head, then someone should give me head.",
    photo: samaritaPhoto,
    roles: ['Frontend Developer', 'UI/UX Head'],
    description: 'Frontend Development, Analytics, and User Experience Design Leadership.',
    linkedIn: 'https://www.linkedin.com/in/king-rey-mark-samarita/',
    github: 'https://github.com/nixxinix',
    email: '',
  },
  {
    id: 6,
    name: 'Christian Jiro P. Yabut',
    title: 'The First Humanoid',
    motto: 'Your firewall won’t stop me from coming inside.',
    photo: yabutPhoto,
    photoZoom: 1.12,
    roles: ['Frontend Developer'],
    description: 'Frontend development and interface implementation.',
    linkedIn: 'https://www.linkedin.com/in/jiroyabut/',
    github: 'https://github.com/CJ-Yabut',
    email: '',
  },
];

function profileUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function DeveloperLinkIcon({ service }) {
  if (service === 'LinkedIn') {
    return <span aria-hidden="true" className="rounded-sm bg-blue-700 px-1 text-base font-bold leading-5 text-white">in</span>;
  }

  if (service === 'GitHub') {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
        <path d="M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.1c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.64-1.25-1.64-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.71 2.63 1.22 3.27.94.1-.73.39-1.22.71-1.5-2.5-.29-5.13-1.25-5.13-5.56 0-1.23.44-2.23 1.15-3.02-.12-.28-.5-1.43.11-2.98 0 0 .94-.3 3.09 1.15a10.7 10.7 0 0 1 5.63 0c2.15-1.45 3.09-1.15 3.09-1.15.61 1.55.23 2.7.11 2.98.72.79 1.15 1.79 1.15 3.02 0 4.32-2.63 5.27-5.14 5.55.4.35.76 1.04.76 2.1v3.06c0 .3.2.65.77.54A11.25 11.25 0 0 0 12 .75Z" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-5 w-5">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

function DeveloperAvatar({ name, photo, photoZoom, large = false }) {
  const size = large ? 'h-16 w-16 text-2xl sm:h-28 sm:w-28 sm:text-4xl' : 'h-12 w-12 text-lg sm:h-14 sm:w-14';
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('');

  return (
    <div aria-hidden="true" className={`about-developer-avatar grid shrink-0 place-items-center overflow-hidden rounded-full font-heading font-bold ${size}`}>
      {photo ? (
        <img src={photo} alt="" loading={large ? 'eager' : 'lazy'} className="h-full w-full object-cover" style={{ scale: photoZoom }} />
      ) : (
        initials
      )}
    </div>
  );
}

function DeveloperRoles({ roles, featured = false }) {
  return (
    <ul aria-label="Developer roles" className={`m-0 flex list-none flex-wrap gap-1.5 ${featured ? 'rounded-xl border border-primary-200 bg-primary-50 p-2 dark:border-primary-800 dark:bg-primary-900/30' : 'p-0'}`}>
      {roles.map(role => (
        <li key={role} className="max-w-full break-words rounded-full bg-primary-50 px-2 py-0.5 text-xs font-semibold leading-5 text-neutral-800 dark:bg-primary-900/40 dark:text-primary-200">
          {role}
        </li>
      ))}
    </ul>
  );
}

function DeveloperCallingCard({ developer, onOpen }) {
  const { name, photo, photoZoom, roles, description } = developer;

  return (
    <li className="about-developer-entry min-w-0">
      <article className="about-developer-card relative flex h-full flex-col gap-4 rounded-2xl border border-neutral-200 bg-white p-4 pt-6 shadow-sm hover:border-primary-500 hover:shadow-md focus-within:border-primary-500 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-primary-600 dark:focus-within:border-primary-600 sm:p-5 sm:pt-7">
        <div className="flex items-start gap-3">
          <DeveloperAvatar name={name} photo={photo} photoZoom={photoZoom} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-col gap-0.5">
              <h3 className="m-0 break-words font-heading text-base font-bold leading-snug text-neutral-900 dark:text-white sm:text-lg">{name}</h3>
              <p className="m-0 text-xs leading-5 text-neutral-600 dark:text-neutral-300">Computer Engineering Student</p>
            </div>
            <DeveloperRoles roles={roles} />
          </div>
        </div>
        <p className="m-0 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">{description}</p>
        <button
          type="button"
          aria-label={`View profile for ${name}`}
          aria-haspopup="dialog"
          onClick={onOpen}
          className="about-profile-trigger mt-auto flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 bg-transparent pt-2 text-left text-sm font-semibold text-neutral-800 dark:text-primary-200"
        >
          View profile
          <span className="about-profile-arrow grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary-100 text-neutral-900 dark:bg-primary-900/40 dark:text-primary-200">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
              <path d="M6 18 18 6M8 6h10v10" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      </article>
    </li>
  );
}

function DeveloperProfileDialog({ developer, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const { name, title, motto, photo, photoZoom, roles, description, linkedIn, github, email } = developer;
  const links = [
    { service: 'LinkedIn', href: profileUrl(linkedIn), external: true },
    { service: 'GitHub', href: profileUrl(github), external: true },
    { service: 'Email', href: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? `mailto:${email}` : null, external: false },
  ].filter(link => link.href);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="about-profile-dialog border-0 bg-transparent p-4 text-neutral-900 dark:text-white"
    >
      <div className="about-profile-content relative w-full max-w-2xl space-y-5 overflow-y-auto overscroll-contain rounded-3xl border border-primary-200 bg-white p-5 pt-8 shadow-2xl dark:border-neutral-700 dark:bg-neutral-900 sm:space-y-6 sm:p-8 sm:pt-10">
        <button
          type="button"
          aria-label="Close developer profile"
          onClick={() => dialogRef.current.close()}
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-600 dark:text-neutral-300 dark:hover:bg-neutral-800"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
            <path d="m6 6 12 12M6 18 18 6" strokeLinecap="round" />
          </svg>
        </button>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-4 sm:gap-x-6">
          <div className="row-start-1 sm:row-span-2">
            <DeveloperAvatar name={name} photo={photo} photoZoom={photoZoom} large />
          </div>
          <div className="min-w-0 space-y-2 pr-8">
            <h2 id={titleId} className="m-0 break-words font-heading text-xl font-bold leading-tight sm:text-2xl">{name}</h2>
            <p className="m-0 break-words text-sm font-semibold text-neutral-700 dark:text-primary-200">{title}</p>
            <DeveloperRoles roles={roles} featured />
            <p className="m-0 text-sm text-neutral-600 dark:text-neutral-300">Computer Engineering Student</p>
          </div>
          <div className="col-span-2 min-w-0 space-y-2 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300 sm:col-span-1 sm:col-start-2 sm:text-base">
            <p className="m-0">{description}</p>
            <blockquote className="m-0 border-l-2 border-primary-400 pl-3 italic">
              <p className="m-0 text-neutral-800 dark:text-neutral-200">“{motto}”</p>
            </blockquote>
          </div>
        </div>
        {links.length > 0 && (
          <div className="flex flex-wrap justify-center gap-3">
            {links.map(({ service, href, external }) => (
              <a
                key={service}
                href={href}
                target={external ? '_blank' : undefined}
                rel={external ? 'noopener noreferrer' : undefined}
                title={service}
                aria-label={external ? `${service} profile for ${name} (opens in a new tab)` : `Email ${name}`}
                className="about-developer-link inline-flex h-11 w-11 items-center justify-center rounded-lg bg-neutral-100 text-neutral-900 hover:bg-primary-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-primary-900/50 dark:focus-visible:outline-primary-400"
              >
                <DeveloperLinkIcon service={service} />
              </a>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}

export default function AboutUsPage() {
  const [selectedDeveloper, setSelectedDeveloper] = useState(null);

  return (
    <div className="mx-auto max-w-6xl pb-6">
      <header className="about-hero grid grid-cols-1 items-center gap-4 overflow-hidden rounded-3xl border border-primary-200 px-5 py-7 dark:border-neutral-700 sm:px-8 sm:py-9 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.6fr)] lg:gap-5 lg:px-10">
        <div className="contents lg:col-start-1 lg:row-start-1 lg:block lg:min-w-0">
          <div className="row-start-1 min-w-0">
            <p className="about-brand m-0 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary-900 dark:text-primary-200">Cyber Six</p>
            <h1 className="m-0 mt-3 font-heading text-4xl font-bold leading-tight text-neutral-900 [overflow-wrap:anywhere] dark:text-white sm:text-5xl">About Us</h1>
          </div>
          <div className="about-intro row-start-3 max-w-prose space-y-3 [overflow-wrap:anywhere] lg:mt-4">
            <p className="m-0">
              The idea for MDSystem came from a practical challenge at the campus clinic. Paper records and manual follow-ups made it difficult for staff to find information and for patients to track their requests. MDSystem brings medical and dental records, appointments, and clinic requests together in one place.
            </p>
            <p className="m-0">
              Six Computer Engineering students from the Technological Institute of the Philippines – Manila developed the system to make these everyday tasks easier for patients and clinic staff.
            </p>
          </div>
        </div>
        <div className="about-hero-art row-start-2 grid aspect-square w-60 max-w-full place-items-center justify-self-center sm:w-64 lg:col-start-2 lg:row-start-1 lg:w-full lg:max-w-xs" aria-hidden="true">
          <img src={cyberSixEmblem} alt="" width="1254" height="1254" className="about-hero-emblem relative block h-auto w-1/2 rounded-xl" />
        </div>
      </header>

      <section aria-labelledby="about-developers" className="mt-8 sm:mt-10">
        <h2 id="about-developers" className="about-section-title mb-5 flex items-center gap-3 font-heading text-2xl font-bold text-neutral-900 dark:text-white sm:text-3xl">Meet the Developers</h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:auto-rows-fr sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {developers.map(developer => (
            <DeveloperCallingCard key={developer.id} developer={developer} onOpen={() => setSelectedDeveloper(developer)} />
          ))}
        </ul>
      </section>
      {selectedDeveloper && <DeveloperProfileDialog developer={selectedDeveloper} onClose={() => setSelectedDeveloper(null)} />}
    </div>
  );
}
