import { useState } from 'react';
import Login from '../modules/auth/login';
import clinicDesk from '../assets/clinic-desk.webp';

const Auth = () => {
  const [isVerificationView, setIsVerificationView] = useState(false);

  return (
    <main className="grid min-h-dvh bg-[#e8f2f5] md:grid-cols-[minmax(0,1fr)_max(36%,400px)]">
      <aside
        aria-labelledby="staff-welcome"
        className="relative isolate hidden min-w-0 flex-col justify-end overflow-hidden p-8 md:flex lg:p-14 xl:p-20"
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 -scale-x-100 bg-no-repeat"
          style={{
            backgroundImage: `linear-gradient(to right, #e8f2f5, transparent 22%), linear-gradient(to top, #e8f2f5 8%, rgba(232,242,245,.87) 24%, transparent 55%), url("${clinicDesk}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center, center, right top clamp(-52px, -5vh, -24px)',
          }}
        />
        <h2 id="staff-welcome" aria-label="Welcome to MDSystem" className="mb-3 font-heading text-3xl font-bold leading-tight tracking-tight text-slate-900 lg:text-4xl xl:text-5xl">
          Welcome to <span className="whitespace-nowrap text-black"><span className="text-primary-500">MD</span>System</span>
        </h2>
        <p className="m-0 max-w-md text-base leading-relaxed text-slate-700 lg:text-lg">
          Manage patient records and clinic appointments in one place.
        </p>
      </aside>
      <section
        aria-label="Staff account"
        data-auth-verification={isVerificationView}
        className={`flex min-w-0 flex-col justify-center bg-gradient-to-r from-[#f2f8fa] to-[#ffffff] to-40% px-6 pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10 md:px-8 xl:px-14 ${
          isVerificationView ? 'pb-[max(1.5rem,env(safe-area-inset-bottom))]' : 'pb-[calc(max(1.5rem,env(safe-area-inset-bottom))+3rem+49px)]'
        }`}
      >
        <div className="mx-auto w-full max-w-[480px]">
          {!isVerificationView && (
            <header className="mb-6 text-center">
              <img src="/MDSystem.png" alt="MDSystem" className="mx-auto mb-4 h-16 w-16 mix-blend-multiply sm:h-20 sm:w-20" />
              <h1 className="m-0 font-heading text-2xl font-bold text-secondary-900 sm:text-3xl">Staff Portal</h1>
              <p className="mb-0 mt-1 text-base text-neutral-600">Sign in to your staff account</p>
            </header>
          )}
          <Login onVerificationViewChange={setIsVerificationView} />
        </div>
      </section>
    </main>
  );
};

export default Auth;
