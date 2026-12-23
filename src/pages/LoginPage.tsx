import React, { useEffect, useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";
import {
  User,
  Store,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  LocateFixed,
  Eye,
  EyeOff,
  CheckCircle2,
  FlaskConical,
  MapPin,
  Clock,
  Search,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { MagneticButton } from "../components/ui/MagneticButton";

const TILT_SPRING = { stiffness: 240, damping: 26, mass: 0.65 };
const PARALLAX_SPRING = { stiffness: 140, damping: 24, mass: 0.8 };
const PILL_SPRING = { type: "spring" as const, stiffness: 460, damping: 35, mass: 0.75 };
const FORM_EASE = [0.22, 1, 0.36, 1] as const;

function useFinePointer(): boolean {
  const [isFine, setIsFine] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(pointer: fine) and (hover: hover)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(pointer: fine) and (hover: hover)");
    const onChange = (event: MediaQueryListEvent) => setIsFine(event.matches);
    setIsFine(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isFine;
}

const VALUE_CARDS = [
  {
    icon: MapPin,
    title: "Live neighborhood stock",
    detail: "Verified unit counts near your GPS",
    accent: "text-[#115E59] bg-[#E6F4F1] border-[#99F6E4]",
    position: "lg:self-start lg:mr-6",
    factorX: 10,
    factorY: 8,
    floatDelay: "0s",
  },
  {
    icon: Clock,
    title: "Atomic counter holds",
    detail: "Lock stock before leaving home — pay on pickup",
    accent: "text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]",
    position: "lg:self-end lg:ml-6",
    factorX: -12,
    factorY: 10,
    floatDelay: "1.4s",
  },
  {
    icon: Search,
    title: "Generic salt lookup",
    detail: "Compare exact chemical molecules side by side",
    accent: "text-[#1E40AF] bg-[#EFF6FF] border-[#BFDBFE]",
    position: "lg:self-start lg:mr-10",
    factorX: 8,
    factorY: -9,
    floatDelay: "2.6s",
  },
] as const;

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get("role") === "pharmacy_owner" ? "pharmacy_owner" : "patient";
  const redirectPath = searchParams.get("redirect");

  const {
    loginWithCredentials,
    loginAsDemo,
    registerAccount,
    demoLoginEnabled,
    storageBackend,
    userLocation,
  } = useApp();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<"patient" | "pharmacy_owner">(initialRole);
  const [name, setName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);

  const [pharmacyName, setPharmacyName] = useState<string>("");
  const [pharmacyAddress, setPharmacyAddress] = useState<string>("");
  const [pharmacyArea, setPharmacyArea] = useState<string>("");
  const [pharmacyPhone, setPharmacyPhone] = useState<string>("");
  const [pharmacyLat, setPharmacyLat] = useState<string>(
    userLocation ? String(userLocation.lat) : ""
  );
  const [pharmacyLng, setPharmacyLng] = useState<string>(
    userLocation ? String(userLocation.lng) : ""
  );

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);

  const prefersReducedMotion = useReducedMotion();
  const isFinePointer = useFinePointer();
  const shakeControls = useAnimationControls();

  const cardHostRef = useRef<HTMLDivElement>(null);
  const formHeadingId = useId();
  const pwdConstraintId = useId();
  const toggleWarningId = useId();

  // Gentle ambient pane pointer parallax
  const ambientTargetX = useMotionValue(0);
  const ambientTargetY = useMotionValue(0);
  const ambientX = useSpring(ambientTargetX, PARALLAX_SPRING);
  const ambientY = useSpring(ambientTargetY, PARALLAX_SPRING);

  // Subtle card micro-tilt (max ~3deg, pauses cleanly while any input is focused)
  const tiltTargetRx = useMotionValue(0);
  const tiltTargetRy = useMotionValue(0);
  const cardRx = useSpring(tiltTargetRx, TILT_SPRING);
  const cardRy = useSpring(tiltTargetRy, TILT_SPRING);

  const parallaxEnabled = isFinePointer && !prefersReducedMotion;
  const tiltEnabled = parallaxEnabled && !isInputFocused;
  const isPharmacyAccent = mode === "register" && role === "pharmacy_owner";

  useEffect(() => {
    if (!tiltEnabled) {
      tiltTargetRx.set(0);
      tiltTargetRy.set(0);
    }
  }, [tiltEnabled, tiltTargetRx, tiltTargetRy]);

  const triggerErrorFeedback = (message: string) => {
    setErrorMsg(message);
    if (!prefersReducedMotion) {
      void shakeControls.start({
        x: [0, -8, 7, -5, 4, -2, 0],
        transition: { duration: 0.42, ease: "easeInOut" },
      });
    }
  };

  const handleScenePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!parallaxEnabled || e.pointerType !== "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    ambientTargetX.set(nx);
    ambientTargetY.set(ny);
  };

  const handleScenePointerLeave = () => {
    ambientTargetX.set(0);
    ambientTargetY.set(0);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tiltEnabled || e.pointerType !== "mouse") return;
    const el = cardHostRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    tiltTargetRy.set((px - 0.5) * 2 * 2.8);
    tiltTargetRx.set((0.5 - py) * 2 * 2.8);
  };

  const handleCardPointerLeave = () => {
    tiltTargetRx.set(0);
    tiltTargetRy.set(0);
  };

  const handleCardFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const tag = e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      setIsInputFocused(true);
    }
  };

  const handleCardBlurCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as HTMLElement | null;
    if (next && (next.tagName === "INPUT" || next.tagName === "TEXTAREA" || next.tagName === "SELECT")) {
      return;
    }
    setIsInputFocused(false);
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      triggerErrorFeedback("Browser geolocation is unavailable.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPharmacyLat(pos.coords.latitude.toFixed(6));
        setPharmacyLng(pos.coords.longitude.toFixed(6));
        setErrorMsg(null);
      },
      () => {
        triggerErrorFeedback(
          "Could not read GPS coordinates. Please enter latitude and longitude manually."
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      if (mode === "login") {
        const user = await loginWithCredentials(email.trim(), password);
        const isSafeRedirect =
          Boolean(redirectPath) &&
          redirectPath!.startsWith("/") &&
          !redirectPath!.startsWith("/login") &&
          !(user.role === "patient" && redirectPath!.startsWith("/pharmacy-dashboard")) &&
          !(user.role === "pharmacy_owner" && redirectPath!.startsWith("/dashboard"));
        const target = isSafeRedirect
          ? redirectPath!
          : user.role === "pharmacy_owner"
          ? "/pharmacy-dashboard"
          : "/dashboard";
        navigate(target, { replace: true });
      } else {
        if (
          password.length < 8 ||
          !/[a-zA-Z]/.test(password) ||
          !/\d/.test(password)
        ) {
          triggerErrorFeedback(
            "Password must be at least 8 characters and include both letters and numbers."
          );
          setLoading(false);
          return;
        }

        const payload: Parameters<typeof registerAccount>[0] = {
          role,
          name: name.trim(),
          email: email.trim(),
          password,
        };

        if (role === "pharmacy_owner") {
          const parsedLat = parseFloat(pharmacyLat);
          const parsedLng = parseFloat(pharmacyLng);
          if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
            triggerErrorFeedback("Valid pharmacy latitude and longitude are required.");
            setLoading(false);
            return;
          }
          payload.pharmacyName = pharmacyName.trim();
          payload.pharmacyAddress = pharmacyAddress.trim();
          payload.pharmacyArea = pharmacyArea.trim();
          payload.pharmacyPhone = pharmacyPhone.trim();
          payload.lat = parsedLat;
          payload.lng = parsedLng;
        }

        const user = await registerAccount(payload);
        navigate(user.role === "pharmacy_owner" ? "/pharmacy-dashboard" : "/dashboard", {
          replace: true,
        });
      }
    } catch (err) {
      triggerErrorFeedback(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  // Subtle accent CSS variables shifting smoothly between Patient (emerald/teal) and Pharmacy (clinical blue)
  const accentVars = isPharmacyAccent
    ? ({
        "--auth-accent": "#1D4ED8",
        "--auth-accent-ring": "rgba(29, 78, 216, 0.16)",
        "--auth-accent-inner": "rgba(29, 78, 216, 0.08)",
      } as React.CSSProperties)
    : ({
        "--auth-accent": "#0D9488",
        "--auth-accent-ring": "rgba(13, 148, 136, 0.16)",
        "--auth-accent-inner": "rgba(13, 148, 136, 0.08)",
      } as React.CSSProperties);

  return (
    <main
      onPointerMove={handleScenePointerMove}
      onPointerLeave={handleScenePointerLeave}
      className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 lg:py-12"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left Spatial Ambient Pane (Desktop — Clinical Daylight) */}
        <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden rounded-3xl p-8 flex-col justify-between text-[#0F172A] border border-[#CBD5E1] shadow-card bg-gradient-to-br from-[#E6F4F1] via-[#F4F7FA] to-[#FFFFFF]">
          {/* Architectural Mesh & Radial Gradient Backdrop */}
          <div aria-hidden="true" className="absolute inset-0 auth-arch-grid opacity-80 pointer-events-none" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-20 w-72 h-72 rounded-full bg-[#99F6E4]/40 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -right-16 w-72 h-72 rounded-full bg-[#BFDBFE]/45 blur-3xl"
          />

          {/* Subtle Brand Mark & Calm Heading */}
          <div className="relative z-10 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shadow-contact-sm specular-top-edge">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                >
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </div>
              <span className="font-extrabold text-xl tracking-tight text-[#0F172A]">
                Med<span className="text-[#0F766E]">Stash</span>
              </span>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#0F766E] block">
                High-Trust Access
              </span>
              <h2 className="text-2xl font-extrabold text-[#0F172A] leading-snug tracking-tight">
                Verified stock discovery for patients &amp; pharmacies.
              </h2>
              <p className="text-xs text-[#334155] leading-relaxed max-w-xs">
                One calm, encrypted portal connecting neighborhood counters and patient pickup holds.
              </p>
            </div>
          </div>

          {/* 3 Slowly Drifting Frosted Depth Cards with Gentle Pointer Parallax */}
          <div className="relative z-10 my-8 flex flex-col gap-3.5">
            {VALUE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <ParallaxValueCard
                  key={card.title}
                  icon={Icon}
                  title={card.title}
                  detail={card.detail}
                  accent={card.accent}
                  position={card.position}
                  parallaxX={ambientX}
                  parallaxY={ambientY}
                  factorX={card.factorX}
                  factorY={card.factorY}
                  floatDelay={card.floatDelay}
                  parallaxEnabled={parallaxEnabled}
                />
              );
            })}
          </div>

          {/* Concise Security Trust Footer */}
          <div className="relative z-10 pt-5 border-t border-[#CBD5E1] space-y-2 text-[11px] text-[#334155]">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={13} className="text-[#0F766E] shrink-0" aria-hidden="true" />
              <span>HttpOnly cookie sessions with server-side JWT verification</span>
            </div>
            <div className="flex items-center gap-2 text-[#475569]">
              <ShieldCheck size={13} className="text-[#0F766E] shrink-0" aria-hidden="true" />
              <span>Bcrypt hashing &amp; zero browser storage of bearer tokens</span>
            </div>
          </div>
        </aside>

        {/* Right Primary Elevated Glass Auth Card */}
        <div
          ref={cardHostRef}
          onPointerMove={handleCardPointerMove}
          onPointerLeave={handleCardPointerLeave}
          onFocusCapture={handleCardFocusCapture}
          onBlurCapture={handleCardBlurCapture}
          style={{ perspective: "1100px" }}
          className="lg:col-span-7 flex items-center justify-center"
        >
          <motion.div
            animate={shakeControls}
            style={
              tiltEnabled
                ? { rotateX: cardRx, rotateY: cardRy, transformStyle: "preserve-3d" }
                : undefined
            }
            className="w-full max-w-xl"
          >
            <motion.section
              layout="size"
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.28, ease: FORM_EASE }}
              style={accentVars}
              className="surface-glass rounded-3xl p-6 sm:p-8 space-y-5 relative overflow-hidden"
            >
              {/* Subtle role-reactive top accent glow line */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] transition-colors duration-300 ${
                  isPharmacyAccent
                    ? "bg-gradient-to-r from-transparent via-clinical-600/80 to-transparent"
                    : "bg-gradient-to-r from-transparent via-brand-500/80 to-transparent"
                }`}
              />

              {/* Heading */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <h1 id={formHeadingId} className="text-2xl font-extrabold text-navy-900 tracking-tight">
                    {mode === "login" ? "Sign In to MedStash" : "Create Your MedStash Account"}
                  </h1>
                  <span
                    className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                      isPharmacyAccent
                        ? "bg-clinical-50 text-clinical-700 border-clinical-100"
                        : "bg-brand-50 text-brand-700 border-brand-200/80"
                    }`}
                  >
                    <ShieldCheck size={11} aria-hidden="true" />
                    {mode === "register" ? (role === "pharmacy_owner" ? "Partner" : "Patient") : "Secure"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-ink-secondary">
                  {mode === "login"
                    ? "Sign in with your patient or pharmacy partner credentials."
                    : "Register as a patient or onboard your neighborhood pharmacy counter."}
                </p>
              </div>

              {/* Morphing Mode Switcher (layoutId spring pill) */}
              <div
                role="group"
                aria-label="Authentication mode"
                className="relative grid grid-cols-2 p-1 bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl text-xs font-bold"
              >
                {(
                  [
                    { key: "login", label: "Sign In" },
                    { key: "register", label: "Create Account" },
                  ] as const
                ).map((tab) => {
                  const active = mode === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setMode(tab.key);
                        setErrorMsg(null);
                      }}
                      className={`relative py-2.5 rounded-lg transition-colors ${
                        active ? "text-white" : "text-ink-secondary hover:text-navy-900"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="auth-mode-pill"
                          transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                          aria-hidden="true"
                          className={`absolute inset-0 rounded-lg shadow-contact-sm specular-top-edge transition-colors ${
                            isPharmacyAccent
                              ? "bg-[#1E40AF]"
                              : "bg-[#0F766E]"
                          }`}
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Accessible Error Alert */}
              <div aria-live="assertive" aria-atomic="true">
                <AnimatePresence initial={false}>
                  {errorMsg && (
                    <motion.div
                      key={errorMsg}
                      role="alert"
                      initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="bg-alert-coral-bg border border-alert-coral-border rounded-xl p-3.5 text-xs text-alert-coral-ink flex items-start gap-2.5"
                    >
                      <AlertCircle
                        size={16}
                        className="shrink-0 mt-0.5 text-alert-coral"
                        aria-hidden="true"
                      />
                      <span className="font-medium leading-relaxed">{errorMsg}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Smooth Mode-Morphing Form */}
              <form
                method="post"
                aria-labelledby={formHeadingId}
                onSubmit={handleSubmit}
                className="space-y-4"
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={mode}
                    initial={prefersReducedMotion ? false : { opacity: 0, x: mode === "register" ? 12 : -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReducedMotion ? undefined : { opacity: 0, x: mode === "register" ? -12 : 12 }}
                    transition={{ duration: 0.2, ease: FORM_EASE }}
                    className="space-y-4"
                  >
                    {mode === "register" && (
                      <>
                        {storageBackend === "ephemeral_tmp_sqlite" && (
                          <div
                            role="note"
                            className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed"
                          >
                            <strong className="font-bold">Temporary demo storage active:</strong>{" "}
                            This serverless deployment resets between instances, so newly registered
                            accounts may lose their session immediately. For reliable testing right
                            now, use the <strong className="font-bold">1-click Demo sign-in</strong>{" "}
                            below (or attach a PostgreSQL <code>DATABASE_URL</code>).
                          </div>
                        )}
                        {/* Morphing Role Switcher (Patient / Pharmacy Owner) */}
                        <div className="space-y-1.5">
                          <span className="med-label">Account Role</span>
                          <div
                            role="group"
                            aria-label="Account role"
                            className={`relative grid grid-cols-2 p-1 rounded-xl text-xs font-bold border transition-colors duration-200 ${
                              role === "pharmacy_owner"
                                ? "bg-clinical-50/70 border-clinical-100"
                                : "bg-brand-50/70 border-brand-200/70"
                            }`}
                          >
                            {(
                              [
                                { key: "patient", label: "Patient", icon: User },
                                { key: "pharmacy_owner", label: "Pharmacy Owner", icon: Store },
                              ] as const
                            ).map((item) => {
                              const active = role === item.key;
                              const Icon = item.icon;
                              return (
                                <button
                                  key={item.key}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setRole(item.key)}
                                  className={`relative py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                                    active
                                      ? "text-white"
                                      : "text-ink-secondary hover:text-navy-900"
                                  }`}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="auth-role-pill"
                                      transition={prefersReducedMotion ? { duration: 0 } : PILL_SPRING}
                                      aria-hidden="true"
                                      className={`absolute inset-0 rounded-lg shadow-contact-sm specular-top-edge transition-colors ${
                                        item.key === "pharmacy_owner"
                                          ? "bg-gradient-to-b from-clinical-600 to-clinical-700"
                                          : "bg-[#0F766E]"
                                      }`}
                                    />
                                  )}
                                  <span className="relative z-10 inline-flex items-center gap-1.5">
                                    <Icon size={14} aria-hidden="true" />
                                    <span>{item.label}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="auth-name" className="med-label">
                            Full Name <span aria-hidden="true">*</span>
                          </label>
                          <input
                            id="auth-name"
                            name="name"
                            type="text"
                            required
                            minLength={2}
                            autoComplete="name"
                            enterKeyHint="next"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Enter your full name"
                            className="auth-input"
                          />
                        </div>
                      </>
                    )}

                    <div>
                      <label htmlFor="auth-email" className="med-label">
                        Email Address <span aria-hidden="true">*</span>
                      </label>
                      <input
                        id="auth-email"
                        name="email"
                        type="email"
                        required
                        autoComplete="username"
                        spellCheck={false}
                        enterKeyHint="next"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@example.com"
                        className="auth-input"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="auth-password" className="med-label mb-0">
                          Password <span aria-hidden="true">*</span>
                        </label>
                        {mode === "register" && (
                          <span id={pwdConstraintId} className="text-[11px] text-ink-muted">
                            8+ chars, letters &amp; numbers
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          id="auth-password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={mode === "register" ? 8 : 1}
                          autoComplete={mode === "login" ? "current-password" : "new-password"}
                          aria-describedby={mode === "register" ? pwdConstraintId : undefined}
                          enterKeyHint={
                            mode === "register" && role === "pharmacy_owner" ? "next" : "done"
                          }
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            mode === "register"
                              ? "8+ chars, letters & numbers"
                              : "Enter password"
                          }
                          className="auth-input pr-12"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-pressed={showPassword}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          aria-describedby={toggleWarningId}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors"
                        >
                          <AnimatePresence mode="wait" initial={false}>
                            {showPassword ? (
                              <motion.span
                                key="eye-off"
                                initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.75, rotate: -20 }}
                                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                                exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.75, rotate: 20 }}
                                transition={{ duration: 0.14 }}
                                className="inline-flex"
                              >
                                <EyeOff size={16} aria-hidden="true" />
                              </motion.span>
                            ) : (
                              <motion.span
                                key="eye-on"
                                initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.75, rotate: 20 }}
                                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                                exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.75, rotate: -20 }}
                                transition={{ duration: 0.14 }}
                                className="inline-flex"
                              >
                                <Eye size={16} aria-hidden="true" />
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </button>
                        <span id={toggleWarningId} className="visually-hidden">
                          Toggling visibility displays your password on screen.
                        </span>
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {mode === "register" && role === "pharmacy_owner" && (
                        <motion.fieldset
                          key="pharmacy-details"
                          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
                          transition={{ duration: 0.2, ease: FORM_EASE }}
                          className="space-y-3.5 pt-4 border-t border-slate-200/80"
                        >
                          <legend className="text-xs font-extrabold text-clinical-700 uppercase tracking-wider">
                            Store Registration Details
                          </legend>

                          <div>
                            <label htmlFor="store-name" className="med-label">
                              Pharmacy Name <span aria-hidden="true">*</span>
                            </label>
                            <input
                              id="store-name"
                              name="pharmacyName"
                              type="text"
                              required
                              autoComplete="organization"
                              value={pharmacyName}
                              onChange={(e) => setPharmacyName(e.target.value)}
                              placeholder="e.g. Green Cross Pharmacy"
                              className="auth-input"
                            />
                          </div>

                          <div>
                            <label htmlFor="store-address" className="med-label">
                              Street Address <span aria-hidden="true">*</span>
                            </label>
                            <input
                              id="store-address"
                              name="pharmacyAddress"
                              type="text"
                              required
                              autoComplete="street-address"
                              value={pharmacyAddress}
                              onChange={(e) => setPharmacyAddress(e.target.value)}
                              placeholder="Shop 12, Main Market Road"
                              className="auth-input"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="store-area" className="med-label">
                                Area / Locality <span aria-hidden="true">*</span>
                              </label>
                              <input
                                id="store-area"
                                name="pharmacyArea"
                                type="text"
                                required
                                value={pharmacyArea}
                                onChange={(e) => setPharmacyArea(e.target.value)}
                                placeholder="e.g. Indiranagar"
                                className="auth-input"
                              />
                            </div>
                            <div>
                              <label htmlFor="store-phone" className="med-label">
                                Store Phone <span aria-hidden="true">*</span>
                              </label>
                              <input
                                id="store-phone"
                                name="pharmacyPhone"
                                type="tel"
                                required
                                autoComplete="tel"
                                value={pharmacyPhone}
                                onChange={(e) => setPharmacyPhone(e.target.value)}
                                placeholder="+91 80 1234 5678"
                                className="auth-input"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="med-label mb-0">Store Coordinates (Lat / Lng)</span>
                              <button
                                type="button"
                                onClick={handleUseCurrentGps}
                                className="text-xs font-bold text-clinical-700 hover:underline inline-flex items-center gap-1"
                              >
                                <LocateFixed size={12} aria-hidden="true" /> Use Current GPS
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label htmlFor="store-lat" className="visually-hidden">
                                  Latitude
                                </label>
                                <input
                                  id="store-lat"
                                  name="lat"
                                  type="number"
                                  step="any"
                                  required
                                  value={pharmacyLat}
                                  onChange={(e) => setPharmacyLat(e.target.value)}
                                  placeholder="Lat (e.g. 12.9735)"
                                  className="auth-input tabular-nums"
                                />
                              </div>
                              <div>
                                <label htmlFor="store-lng" className="visually-hidden">
                                  Longitude
                                </label>
                                <input
                                  id="store-lng"
                                  name="lng"
                                  type="number"
                                  step="any"
                                  required
                                  value={pharmacyLng}
                                  onChange={(e) => setPharmacyLng(e.target.value)}
                                  placeholder="Lng (e.g. 77.6420)"
                                  className="auth-input tabular-nums"
                                />
                              </div>
                            </div>
                          </div>
                        </motion.fieldset>
                      )}
                    </AnimatePresence>
                  </motion.div>
                </AnimatePresence>

                {/* Tactile Loading State Submit Button */}
                <MagneticButton
                  type="submit"
                  disabled={loading}
                  variant={isPharmacyAccent ? "primary" : "emerald"}
                  size="lg"
                  maxPull={3}
                  className="w-full"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {loading ? (
                      <motion.span
                        key="loading"
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="inline-flex items-center gap-2"
                      >
                        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                        <span>
                          {mode === "login" ? "Signing in..." : "Creating account..."}
                        </span>
                      </motion.span>
                    ) : (
                      <motion.span
                        key={`idle-${mode}`}
                        initial={prefersReducedMotion ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="inline-flex items-center gap-2"
                      >
                        <span>{mode === "login" ? "Sign In" : "Create Account"}</span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </MagneticButton>
              </form>

              {demoLoginEnabled && mode === "login" && (
                <div className="bg-alert-amber-bg/85 border border-alert-amber-border rounded-2xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-alert-amber-ink uppercase tracking-wider text-[11px]">
                    <FlaskConical size={13} aria-hidden="true" />
                    <span>Academic Demo Access (Non-Production Only)</span>
                  </div>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    Signs into a seeded demonstration account using a server-issued HttpOnly JWT session. Disabled in production.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={async () => {
                        setErrorMsg(null);
                        setLoading(true);
                        try {
                          await loginAsDemo("patient");
                          navigate("/dashboard", { replace: true });
                        } catch (err) {
                          triggerErrorFeedback(
                            err instanceof Error ? err.message : "Demo login failed"
                          );
                        } finally {
                          setLoading(false);
                        }
                      }}
                      className="p-3 bg-white border border-amber-300 hover:border-amber-500 rounded-xl text-left transition-all active:scale-[0.98] disabled:opacity-60"
                    >
                      <strong className="block font-bold text-navy-900">Demo Patient</strong>
                      <span className="text-[11px] text-ink-secondary">Patient Pickup Portal</span>
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={async () => {
                        setErrorMsg(null);
                        setLoading(true);
                        try {
                          await loginAsDemo("pharmacy_owner");
                          navigate("/pharmacy-dashboard", { replace: true });
                        } catch (err) {
                          triggerErrorFeedback(
                            err instanceof Error ? err.message : "Demo login failed"
                          );
                        } finally {
                          setLoading(false);
                        }
                      }}
                      className="p-3 bg-white border border-amber-300 hover:border-amber-500 rounded-xl text-left transition-all active:scale-[0.98] disabled:opacity-60"
                    >
                      <strong className="block font-bold text-navy-900">Demo Pharmacy Owner</strong>
                      <span className="text-[11px] text-ink-secondary">Demo Pharmacy A Portal</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200/70 flex items-center justify-center gap-1.5 text-[11px] text-ink-muted">
                <ShieldCheck size={14} className="text-brand-600 shrink-0" aria-hidden="true" />
                <span>Protected by HttpOnly cookie sessions &amp; bcrypt password verification.</span>
              </div>
            </motion.section>
          </motion.div>
        </div>
      </div>
    </main>
  );
};

interface ParallaxValueCardProps {
  icon: LucideIcon;
  title: string;
  detail: string;
  accent: string;
  position: string;
  parallaxX: ReturnType<typeof useSpring>;
  parallaxY: ReturnType<typeof useSpring>;
  factorX: number;
  factorY: number;
  floatDelay: string;
  parallaxEnabled: boolean;
}

const ParallaxValueCard: React.FC<ParallaxValueCardProps> = ({
  icon: Icon,
  title,
  detail,
  accent,
  position,
  parallaxX,
  parallaxY,
  factorX,
  factorY,
  floatDelay,
  parallaxEnabled,
}) => {
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  useEffect(() => {
    if (!parallaxEnabled) {
      x.set(0);
      y.set(0);
      return;
    }
    const unsubX = parallaxX.on("change", (v) => x.set(v * factorX));
    const unsubY = parallaxY.on("change", (v) => y.set(v * factorY));
    return () => {
      unsubX();
      unsubY();
    };
  }, [parallaxEnabled, parallaxX, parallaxY, factorX, factorY, x, y]);

  return (
    <motion.div
      style={parallaxEnabled ? { x, y } : undefined}
      className={`w-full max-w-[290px] ${position}`}
    >
      <div
        className="ms-float-slow rounded-2xl bg-white border border-[#E2E8F0] p-3.5 shadow-card flex items-start gap-3"
        style={{ animationDelay: floatDelay }}
      >
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${accent}`}
        >
          <Icon size={16} aria-hidden={true} />
        </div>
        <div className="min-w-0">
          <strong className="text-xs font-bold text-[#0F172A] block leading-snug">{title}</strong>
          <span className="text-[11px] text-[#475569] leading-snug block mt-0.5">{detail}</span>
        </div>
      </div>
    </motion.div>
  );
};
