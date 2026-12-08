import React, { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  MapPin,
  Check,
  Copy,
  CheckCheck,
  ExternalLink,
  AlertCircle,
  Upload,
  FileCheck,
  Phone,
  Navigation,
  Printer,
  LogIn,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { DialogModal } from "./ui/DialogModal";
import { ReservationQrCode } from "./ui/ReservationQrCode";

export const ReservationModal: React.FC = () => {
  const {
    currentUser,
    pharmacies,
    reservationModalTarget,
    closeReservationModal,
    createReservation,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const [quantity, setQuantity] = useState(1);
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [timeSlot, setTimeSlot] = useState("Today within 2 hours");
  const [step, setStep] = useState<"form" | "confirmed">("form");
  const [lastCode, setLastCode] = useState("");
  const [confirmedQrPayload, setConfirmedQrPayload] = useState("");
  const [confirmedTotal, setConfirmedTotal] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [rxFileName, setRxFileName] = useState<string | null>(null);
  const [rxImagePreview, setRxImagePreview] = useState<string | null>(null);

  const titleId = useId();
  const slotId = useId();
  const nameId = useId();
  const phoneId = useId();

  const generateKey = () =>
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  useEffect(() => {
    if (reservationModalTarget) {
      idempotencyKeyRef.current = generateKey();
    }
  }, [reservationModalTarget?.medicine.id, reservationModalTarget?.pharmacy.id]);

  useEffect(() => {
    if (currentUser?.name) {
      setPatientName(currentUser.name);
    }
  }, [currentUser]);

  const handleClose = () => {
    if (submitting) return;
    setStep("form");
    setQuantity(1);
    setErrorMsg(null);
    setCopied(false);
    setRxFileName(null);
    setRxImagePreview(null);
    idempotencyKeyRef.current = "";
    closeReservationModal();
  };

  if (!reservationModalTarget) return null;

  const { medicine, pharmacy: targetPharmacy } = reservationModalTarget;
  const pharmacy = pharmacies.find((p) => p.id === targetPharmacy.id) || targetPharmacy;
  const stock = pharmacy.inventory?.[medicine.id];
  const stockQty = stock?.quantity ?? 0;
  const maxAllowedQty = Math.min(10, stockQty);
  const isAvailable = Boolean(
    stock &&
      stock.status !== "Out of stock" &&
      stock.status !== "Unknown" &&
      stock.quantity !== null &&
      stock.quantity > 0 &&
      stock.price !== null
  );
  const unitPrice = stock?.price ?? medicine.basePrice;
  const totalPrice = unitPrice * quantity;

  const handleRxUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setRxFileName(file.name);
      const reader = new FileReader();
      reader.onload = () => {
        setRxImagePreview(reader.result as string);
        addToast(
          "Prescription Attached",
          "Attached locally for reference. Present the original prescription at the counter.",
          "info"
        );
      };
      reader.readAsDataURL(file);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || submitting) {
      return;
    }
    if (!isAvailable || quantity < 1 || quantity > maxAllowedQty) {
      setErrorMsg("Insufficient stock available at this pharmacy.");
      return;
    }

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateKey();
    }

    submitLockRef.current = true;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await createReservation({
        medicine,
        pharmacy,
        quantity,
        patientName: patientName.trim() || currentUser?.name || "Patient",
        patientPhone: patientPhone.trim(),
        timeSlot,
        idempotencyKey: idempotencyKeyRef.current,
      });
      setLastCode(res.code);
      setConfirmedQrPayload(res.qrPayload || `MEDSTASH:${res.code}:${res.qrToken || res.code}`);
      setConfirmedTotal(res.totalPrice);
      setStep("confirmed");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not confirm reservation");
      idempotencyKeyRef.current = generateKey();
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(lastCode);
    setCopied(true);
    addToast("Pass Code Copied", `Pickup pass ${lastCode} copied to clipboard`, "info");
    setTimeout(() => setCopied(false), 2500);
  };

  const directionsDest =
    pharmacy.lat != null && pharmacy.lng != null
      ? `${pharmacy.lat},${pharmacy.lng}`
      : encodeURIComponent(`${pharmacy.name}, ${pharmacy.address}`);
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${directionsDest}`;

  return (
    <DialogModal
      open={Boolean(reservationModalTarget)}
      onClose={handleClose}
      titleId={titleId}
      closeDisabled={submitting}
      closeLabel="Close reservation dialog"
    >
      {!currentUser ? (
        <div className="text-center space-y-4 py-4">
          <div className="w-12 h-12 rounded-2xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center mx-auto">
            <LogIn size={22} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 id={titleId} className="text-xl font-extrabold text-navy-900">
              Sign In Required
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 max-w-xs mx-auto leading-relaxed">
              Sign in with your MedStash account to hold{" "}
              <strong className="text-navy-900">{medicine.name}</strong> at{" "}
              <strong className="text-navy-900">{pharmacy.name}</strong>.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-2">
            <button type="button" onClick={handleClose} className="btn-outline btn-sm">
              Cancel
            </button>
            <Link to="/login" onClick={handleClose} className="btn-primary btn-sm">
              Go to Sign In
            </Link>
          </div>
        </div>
      ) : step === "form" ? (
        <form onSubmit={handleConfirm} className="space-y-4">
          <div className="pr-8">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-800 bg-teal-50 px-3 py-1 rounded-full border border-teal-200 mb-2">
              <ShieldCheck size={13} aria-hidden="true" /> Free 24-Hour Counter Hold
            </div>
            <h1 id={titleId} className="text-xl font-extrabold text-navy-900">
              Reserve {medicine.name}
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Units are validated and deducted atomically on server confirmation.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 flex items-start gap-2"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
              <span className="font-medium">{errorMsg}</span>
            </div>
          )}

          <div className="bg-surface-canvas border border-slate-200 rounded-2xl p-4 grid grid-cols-2 gap-3 text-xs">
            <div className="min-w-0">
              <span className="text-slate-500 block uppercase font-bold text-[10px] tracking-wider">
                Medication
              </span>
              <strong className="text-navy-900 font-extrabold text-sm block truncate">
                {medicine.name}
              </strong>
              <span className="text-slate-600 block truncate">
                {medicine.generic} · {medicine.strength}
              </span>
            </div>
            <div className="border-l border-slate-200 pl-3 min-w-0">
              <span className="text-slate-500 block uppercase font-bold text-[10px] tracking-wider">
                Pharmacy
              </span>
              <strong className="text-navy-900 font-extrabold text-sm block truncate">
                {pharmacy.name}
              </strong>
              <span className="text-slate-600 flex items-center gap-1 truncate">
                <MapPin size={11} className="text-teal-600 shrink-0" aria-hidden="true" />
                {pharmacy.area} ({stock ? `${stock.quantity} left` : "Unavailable"})
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="med-label">Quantity ({medicine.form}s)</span>
              <div className="flex items-center border border-slate-300 rounded-xl bg-white overflow-hidden min-h-[44px]">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  disabled={quantity <= 1 || !isAvailable}
                  className="px-4 py-2 text-navy-900 font-bold hover:bg-surface-subtle disabled:opacity-40"
                >
                  -
                </button>
                <span className="flex-1 text-center text-sm font-extrabold text-navy-900 tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setQuantity((q) => Math.min(maxAllowedQty, q + 1))}
                  disabled={quantity >= maxAllowedQty || !isAvailable}
                  className="px-4 py-2 text-navy-900 font-bold hover:bg-surface-subtle disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <div>
              <label htmlFor={slotId} className="med-label">
                Pickup Window
              </label>
              <select
                id={slotId}
                name="timeSlot"
                value={timeSlot}
                onChange={(e) => setTimeSlot(e.target.value)}
                className="med-select"
              >
                <option value="Today within 2 hours">Today within 2 hours</option>
                <option value="Today before 8:00 PM">Today before 8:00 PM</option>
                <option value="Tomorrow morning (9 AM - 12 PM)">Tomorrow morning</option>
                <option value="Tomorrow evening">Tomorrow evening</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={nameId} className="med-label">
                Pickup Person Name
              </label>
              <input
                id={nameId}
                name="patientName"
                type="text"
                required
                autoComplete="name"
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Enter full name"
                className="med-input"
              />
            </div>
            <div>
              <label htmlFor={phoneId} className="med-label">
                Contact Phone (Optional)
              </label>
              <input
                id={phoneId}
                name="patientPhone"
                type="tel"
                autoComplete="tel"
                value={patientPhone}
                onChange={(e) => setPatientPhone(e.target.value)}
                placeholder="+91 98XXX XXXXX"
                className="med-input"
              />
            </div>
          </div>

          {medicine.prescriptionRequired && (
            <div className="space-y-2.5 bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertCircle
                  size={15}
                  className="shrink-0 mt-0.5 text-amber-700"
                  aria-hidden="true"
                />
                <span className="leading-relaxed">
                  <strong>Prescription Required:</strong> Bring your original doctor&apos;s prescription to the counter for pharmacist verification.
                </span>
              </div>

              {rxImagePreview ? (
                <div className="flex items-center justify-between bg-white border border-amber-200 rounded-xl p-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={rxImagePreview}
                      alt="Uploaded prescription reference preview"
                      className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="font-bold text-navy-900 block text-xs truncate max-w-[180px]">
                        {rxFileName || "Prescription Slip"}
                      </span>
                      <span className="text-[11px] text-amber-800 inline-flex items-center gap-1 font-medium">
                        <FileCheck size={11} aria-hidden="true" /> Local reference only
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRxImagePreview(null);
                      setRxFileName(null);
                    }}
                    className="text-xs text-rose-700 hover:underline font-bold shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-amber-300 rounded-xl cursor-pointer bg-white/70 hover:bg-amber-100/50 transition-colors text-xs font-bold text-amber-900">
                  <Upload size={14} aria-hidden="true" />
                  <span>Attach Local Rx Preview (Optional)</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleRxUpload}
                    className="visually-hidden"
                  />
                </label>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-100 pt-4 gap-3">
            <div>
              <span className="text-[11px] text-slate-500 font-semibold block">
                Total Counter Payment
              </span>
              <span className="text-2xl font-extrabold text-navy-900 tabular-nums">
                ₹{totalPrice}
              </span>
              <span className="text-[11px] text-slate-500 block tabular-nums">
                ₹{unitPrice} per unit · Pay at store
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || !isAvailable}
              className="btn-primary"
            >
              <span>{submitting ? "Reserving..." : "Confirm Hold"}</span>
              <Check size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
      ) : (
        <div className="text-center space-y-4 py-1">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <Check size={24} aria-hidden="true" />
          </div>

          <div className="space-y-1">
            <h1 id={titleId} className="text-xl font-extrabold text-navy-900">
              Counter Hold Confirmed
            </h1>
            <p className="text-xs text-slate-600">
              Reserved at <strong className="text-navy-900">{pharmacy.name}</strong> for 24 hours.
            </p>
          </div>

          <div className="bg-navy-900 text-white rounded-2xl p-5 max-w-sm mx-auto space-y-3 shadow-sm">
            <span className="text-[11px] font-bold text-teal-300 uppercase tracking-wider block">
              Pickup QR &amp; Pass Code
            </span>
            <ReservationQrCode
              value={confirmedQrPayload || `MEDSTASH:${lastCode}`}
              size={140}
              label={`Pickup QR code for ${lastCode}`}
            />
            <div className="text-2xl font-mono font-extrabold tracking-widest tabular-nums">
              {lastCode}
            </div>
            <p className="text-[11px] text-slate-300">
              Show this QR code or pass code at the pharmacy counter
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-xs font-semibold text-white border border-navy-700 transition-colors"
              >
                {copied ? (
                  <CheckCheck size={13} className="text-teal-300" aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copied ? "Copied!" : "Copy Code"}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-xs font-semibold text-white border border-navy-700 transition-colors"
              >
                <Printer size={13} aria-hidden="true" /> Print Pass
              </button>
            </div>
          </div>

          <div className="bg-surface-canvas border border-slate-200 rounded-2xl p-3.5 text-left text-xs space-y-2 max-w-sm mx-auto">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Medication</span>
              <span className="font-bold text-navy-900">
                {quantity}x {medicine.name}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Pharmacy</span>
              <span className="font-bold text-navy-900">{pharmacy.name}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Address</span>
              <span className="text-slate-700 truncate max-w-[200px]">{pharmacy.address}</span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-slate-200">
              <span className="text-slate-600 font-bold">Pay on Pickup</span>
              <span className="font-extrabold text-navy-900 tabular-nums">
                ₹{confirmedTotal || totalPrice}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 max-w-sm mx-auto">
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-outline btn-sm flex-1"
            >
              <Navigation size={13} aria-hidden="true" /> Get Route
            </a>
            {pharmacy.phone && (
              <a href={`tel:${pharmacy.phone}`} className="btn-outline btn-sm flex-1">
                <Phone size={13} aria-hidden="true" /> Call Chemist
              </a>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 pt-1">
            <button type="button" onClick={handleClose} className="btn-primary btn-sm">
              Done
            </button>
            <button
              type="button"
              onClick={() => {
                handleClose();
                navigate("/dashboard");
              }}
              className="btn-secondary btn-sm"
            >
              <span>View Dashboard</span>
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </DialogModal>
  );
};
