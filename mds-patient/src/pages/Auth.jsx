import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import Login from '../modules/auth/login';
import Register from '../modules/auth/register.jsx';
import clinicDesk from '../assets/clinic-desk.webp';

const Auth = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isRegistering = pathname === '/auth/register';
  const [isVerificationView, setIsVerificationView] = useState(false);
  const [registerStep, setRegisterStep] = useState(1);
  const [hasOpenedRegister, setHasOpenedRegister] = useState(isRegistering);
  const panelRef = useRef(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (previousPath.current !== pathname) {
      panelRef.current?.focus();
      previousPath.current = pathname;
    }
  }, [pathname]);

  const openRegistration = () => {
    setHasOpenedRegister(true);
    navigate('/auth/register', { replace: true });
  };

  const backToLogin = () => navigate('/auth/login', { replace: true });
  const title = isRegistering ? 'Create Account' : 'Patient Portal';
  const showHeader = isRegistering ? registerStep === 1 : !isVerificationView;

  return (
    <main className="grid min-h-dvh bg-[#e8f2f5] md:grid-cols-[minmax(0,1fr)_max(36%,400px)]">
      <aside
        aria-labelledby="patient-welcome"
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
        <h2 id="patient-welcome" aria-label="Welcome to MDSystem" className="mb-3 font-heading text-3xl font-bold leading-tight tracking-tight text-slate-900 lg:text-4xl xl:text-5xl">
          Welcome to <span className="whitespace-nowrap text-black"><span className="text-primary-500">MD</span>System</span>
        </h2>
        <p className="m-0 max-w-md text-base leading-relaxed text-slate-700 lg:text-lg">
          Access your health records and manage your clinic appointments in one place.
        </p>
      </aside>
      <section
        aria-label="Patient account"
        data-auth-verification={isRegistering ? registerStep === 2 : isVerificationView}
        className="flex min-w-0 flex-col justify-center bg-gradient-to-r from-[#f2f8fa] to-[#ffffff] to-40% px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] sm:px-10 md:px-8 xl:px-14"
      >
        <div
          ref={panelRef}
          role="group"
          aria-label={isRegistering ? 'Registration' : 'Sign in'}
          tabIndex={-1}
          className="mx-auto w-full max-w-[480px] outline-none"
        >
          {showHeader && (
            <header className="mb-6 text-center">
              <img src="/MDSystem.png" alt="MDSystem" className="mx-auto mb-4 h-16 w-16 mix-blend-multiply sm:h-20 sm:w-20" />
              <div key={pathname} className={isRegistering ? 'auth-enter-register' : 'auth-enter-login'}>
                <h1 className="m-0 font-heading text-2xl font-bold text-secondary-900 sm:text-3xl">{title}</h1>
                <p className="mb-0 mt-1 text-base text-neutral-600">
                  {isRegistering ? 'Create your patient account' : 'Sign in to your patient account'}
                </p>
              </div>
            </header>
          )}

          <div hidden={isRegistering} className="auth-enter-login">
            <Login onVerificationViewChange={setIsVerificationView} />
            {!isVerificationView && (
              <div className="mt-6 border-t border-neutral-200 pt-6">
                <button
                  type="button"
                  onClick={openRegistration}
                  className="min-h-[48px] w-full rounded-full border border-solid border-slate-500 bg-transparent px-5 text-base font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
                >
                  Create Account
                </button>
              </div>
            )}
          </div>

          {(isRegistering || hasOpenedRegister) && (
            <div hidden={!isRegistering} className="auth-enter-register">
              <Register onBackToLogin={backToLogin} onStepChange={setRegisterStep} />
              {registerStep > 1 && (
                <button type="button" className="mx-auto mt-4 block min-h-[44px] px-3 text-sm font-medium text-accent-700 hover:underline" onClick={backToLogin}>
                  Back to sign in
                </button>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  );
};

export default Auth;
