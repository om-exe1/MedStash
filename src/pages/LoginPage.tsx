import React, { useId, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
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
} from "lucide-react";
import { useApp } from "../context/AppContext";

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get("role") === "pharmacy_owner" ? "pharmacy_owner" : "patient";
  const redirectPath = searchParams.get("redirect");

  const { loginWithCredentials, loginAsDemo, registerAccount, demoLoginEnabled, userLocation } =
    useApp();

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
  const formHeadingId = useId();
  const pwdConstraintId = useId();
  const toggleWarningId = useId();

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setErrorMsg("Browser geolocation is unavailable.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPharmacyLat(pos.coords.latitude.toFixed(6));
        setPharmacyLng(pos.coords.longitude.toFixed(6));
        setErrorMsg(null);
      },
      () => {
        setErrorMsg(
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
        const target =
          redirectPath && redirectPath.startsWith("/")
            ? redirectPath
            : user.role === "pharmacy_owner"
            ? "/pharmacy-dashboard"
            : "/dashboard";
        navigate(target, { replace: true });
      } else {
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
            setErrorMsg("Valid pharmacy latitude and longitude are required.");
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
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Clinical Assurance Panel */}
        <aside className="hidden lg:flex lg:col-span-5 bg-gradient-to-br from-navy-900 via-navy-800 to-navy-950 text-white rounded-3xl p-8 flex-col justify-between shadow-elevated border border-navy-800">
          <div className="space-y-6">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-navy-800 border border-navy-700 text-teal-400 flex items-center justify-center">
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
              <span className="font-extrabold text-xl tracking-tight">
                Med<span className="text-teal-400">Stash</span>
              </span>
            </div>

            <div className="space-y-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-teal-300 block">
                Secure Healthcare Access
              </span>
              <h2 className="text-2xl font-extrabold text-white leading-snug">
                Verified accounts for patients &amp; community pharmacies.
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Manage atomic 24-hour pickup reservations or publish live store stock and counter prices from one secure portal.
              </p>
            </div>

            <ul className="space-y-3 pt-2 text-xs text-slate-200">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={15} className="text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>HttpOnly cookie sessions with server-side JWT verification</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={15} className="text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Bcrypt password hashing and strict pharmacy ownership isolation</span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={15} className="text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Zero browser storage of passwords or bearer tokens</span>
              </li>
            </ul>
          </div>

          <div className="pt-6 border-t border-navy-700/80 text-[11px] text-slate-400 flex items-center gap-2">
            <ShieldCheck size={15} className="text-teal-400 shrink-0" aria-hidden="true" />
            <span>Encrypted transit &amp; role-scoped route enforcement</span>
          </div>
        </aside>

        {/* Right Primary Form Card */}
        <section className="lg:col-span-7 med-section-panel max-w-xl w-full mx-auto space-y-6">
          <div className="space-y-1.5">
            <h1 id={formHeadingId} className="text-2xl font-extrabold text-navy-900">
              {mode === "login" ? "Sign In to MedStash" : "Create Your MedStash Account"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              {mode === "login"
                ? "Sign in with your patient or pharmacy partner credentials."
                : "Register as a patient or onboard your neighborhood pharmacy counter."}
            </p>
          </div>

          {/* Mode Switcher */}
          <div
            role="group"
            aria-label="Authentication mode"
            className="grid grid-cols-2 p-1 bg-surface-canvas border border-slate-200 rounded-xl text-xs font-bold"
          >
            <button
              type="button"
              aria-pressed={mode === "login"}
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-lg transition-colors ${
                mode === "login"
                  ? "bg-navy-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-navy-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              aria-pressed={mode === "register"}
              onClick={() => {
                setMode("register");
                setErrorMsg(null);
              }}
              className={`py-2.5 rounded-lg transition-colors ${
                mode === "register"
                  ? "bg-navy-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-navy-900"
              }`}
            >
              Create Account
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-900 flex items-start gap-2.5"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
              <span className="font-medium leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <form
            method="post"
            aria-labelledby={formHeadingId}
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            {mode === "register" && (
              <>
                <div className="space-y-1.5">
                  <span className="med-label">Account Role</span>
                  <div className="grid grid-cols-2 p-1 bg-surface-canvas border border-slate-200 rounded-xl text-xs font-bold">
                    <button
                      type="button"
                      aria-pressed={role === "patient"}
                      onClick={() => setRole("patient")}
                      className={`py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                        role === "patient"
                          ? "bg-navy-900 text-white shadow-xs"
                          : "text-slate-600 hover:text-navy-900"
                      }`}
                    >
                      <User size={14} aria-hidden="true" /> Patient
                    </button>
                    <button
                      type="button"
                      aria-pressed={role === "pharmacy_owner"}
                      onClick={() => setRole("pharmacy_owner")}
                      className={`py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                        role === "pharmacy_owner"
                          ? "bg-navy-900 text-white shadow-xs"
                          : "text-slate-600 hover:text-navy-900"
                      }`}
                    >
                      <Store size={14} aria-hidden="true" /> Pharmacy Owner
                    </button>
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
                    className="med-input"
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
                className="med-input"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label htmlFor="auth-password" className="med-label mb-0">
                  Password <span aria-hidden="true">*</span>
                </label>
                {mode === "register" && (
                  <span id={pwdConstraintId} className="text-[11px] text-slate-500">
                    Minimum 8 characters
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
                  placeholder={mode === "register" ? "Minimum 8 characters" : "Enter password"}
                  className="med-input pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-describedby={toggleWarningId}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-navy-900 rounded-lg transition-colors"
                >
                  {showPassword ? (
                    <EyeOff size={16} aria-hidden="true" />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
                <span id={toggleWarningId} className="visually-hidden">
                  Toggling visibility displays your password on screen.
                </span>
              </div>
            </div>

            {mode === "register" && role === "pharmacy_owner" && (
              <fieldset className="space-y-3.5 pt-4 border-t border-slate-200">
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
                    className="med-input"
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
                    className="med-input"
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
                      className="med-input"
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
                      className="med-input"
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
                        className="med-input tabular-nums"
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
                        className="med-input tabular-nums"
                      />
                    </div>
                  </div>
                </div>
              </fieldset>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full btn-lg">
              <span>
                {loading
                  ? mode === "login"
                    ? "Signing in..."
                    : "Creating account..."
                  : mode === "login"
                  ? "Sign In"
                  : "Create Account"}
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </form>

          {demoLoginEnabled && mode === "login" && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-extrabold text-amber-950 uppercase tracking-wider text-[11px]">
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
                      setErrorMsg(err instanceof Error ? err.message : "Demo login failed");
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="p-3 bg-white border border-amber-300 hover:border-amber-500 rounded-xl text-left transition-colors"
                >
                  <strong className="block font-bold text-navy-900">Demo Patient</strong>
                  <span className="text-[11px] text-slate-600">Patient Pickup Portal</span>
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
                      setErrorMsg(err instanceof Error ? err.message : "Demo login failed");
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="p-3 bg-white border border-amber-300 hover:border-amber-500 rounded-xl text-left transition-colors"
                >
                  <strong className="block font-bold text-navy-900">Demo Pharmacy Owner</strong>
                  <span className="text-[11px] text-slate-600">Demo Pharmacy A Portal</span>
                </button>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <ShieldCheck size={14} className="text-teal-600 shrink-0" aria-hidden="true" />
            <span>Protected by HttpOnly cookie sessions &amp; bcrypt password verification.</span>
          </div>
        </section>
      </div>
    </main>
  );
};
