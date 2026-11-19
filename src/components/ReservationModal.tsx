import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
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
  Share2
} from "lucide-react";
import { useApp } from "../context/AppContext";

export const ReservationModal: React.FC = () => {
  const { reservationModalTarget, closeReservationModal, createReservation, addToast } = useApp();
  const navigate = useNavigate();
  const [quantity, setQuantity] = useState(1);
  const [patientName, setPatientName] = useState("Om");
  const [timeSlot, setTimeSlot] = useState("Today within 2 hours");
  const [step, setStep] = useState<"form" | "confirmed">("form");
  const [lastCode, setLastCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [rxImagePreview, setRxImagePreview] = useState<string | null>(null);

  useEffect(() => {
    if (!reservationModalTarget) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
    };
  }, [reservationModalTarget]);

  if (!reservationModalTarget) return null;

  const { medicine, pharmacy } = reservationModalTarget;
  const stock = pharmacy.inventory?.[medicine.id];
  const unitPrice = stock?.price ?? medicine.basePrice;
  const totalPrice = unitPrice * quantity;

  const handleRxUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setRxImagePreview(reader.result as string);
        addToast("Prescription Attached", "Doctor's Rx prescription verified for order.", "success");
      };
      reader.readAsDataURL(file);
    }
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createReservation({
      medicine,
      pharmacy,
      quantity,
      patientName: patientName.trim() || "Guest Patient",
      timeSlot
    });
    setLastCode(res.code);
    setStep("confirmed");
  };

  const handleClose = () => {
    setStep("form");
    setQuantity(1);
    setCopied(false);
    setRxImagePreview(null);
    closeReservationModal();
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(lastCode);
    setCopied(true);
    addToast("Pass Code Copied", `Pickup pass ${lastCode} copied to clipboard`, "info");
    setTimeout(() => setCopied(false), 2500);
  };

  const handlePrint = () => {
    window.print();
  };

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${pharmacy.lat || 12.9735},${pharmacy.lng || 77.6420}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl relative border border-gray-100 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={handleClose}
          className="absolute top-4 right-4 p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors"
          aria-label="Close dialog"
        >
          <X size={18} />
        </button>

        {step === "form" ? (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-md border border-teal-200 mb-2">
                <ShieldCheck size={14} /> Free 24-Hour Counter Hold (Zero Prepayment)
              </div>
              <h2 className="text-xl font-bold text-gray-900">
                Reserve {medicine.name}
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Held exclusively for you at the pharmacy. Pay directly upon pickup.
              </p>
            </div>

            {/* Medicine and Pharmacy Summary Card */}
            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-gray-400 block uppercase font-medium text-[10px]">Medicine</span>
                <strong className="text-gray-900 font-semibold text-sm">{medicine.name}</strong>
                <span className="text-gray-500 block truncate">{medicine.generic} · {medicine.strength}</span>
              </div>
              <div className="border-l border-gray-200 pl-3">
                <span className="text-gray-400 block uppercase font-medium text-[10px]">Chemist Store</span>
                <strong className="text-gray-900 font-semibold text-sm truncate block">{pharmacy.name}</strong>
                <span className="text-gray-500 block truncate flex items-center gap-1">
                  <MapPin size={11} /> {pharmacy.area} ({pharmacy.distanceText || `${pharmacy.distance} km`})
                </span>
              </div>
            </div>

            {/* Form Fields: Quantity and Timeslot */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Quantity ({medicine.form}s)
                </label>
                <div className="flex items-center border border-gray-300 rounded-lg bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1}
                    className="px-3 py-2 text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                  >
                    -
                  </button>
                  <span className="flex-1 text-center text-sm font-semibold text-gray-800">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                    disabled={quantity >= 10}
                    className="px-3 py-2 text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Pickup Window
                </label>
                <select
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value)}
                  className="med-select py-2 text-xs"
                >
                  <option value="Today within 2 hours">Today within 2 hours</option>
                  <option value="Today before 8:00 PM">Today before 8:00 PM</option>
                  <option value="Tomorrow morning (9 AM - 12 PM)">Tomorrow morning</option>
                  <option value="Tomorrow evening">Tomorrow evening</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Patient / Pickup Person Name
              </label>
              <input
                type="text"
                required
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                placeholder="Enter patient full name"
                className="med-input py-2 text-sm"
              />
            </div>

            {/* Digital Prescription Upload Feature for Rx Medications */}
            {medicine.prescriptionRequired && (
              <div className="space-y-2 bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    <strong>Prescription Required (Schedule H/X):</strong> Attach photo of doctor's prescription for expedited counter verification.
                  </span>
                </div>

                {rxImagePreview ? (
                  <div className="flex items-center justify-between bg-white border border-amber-200 rounded-lg p-2 mt-2">
                    <div className="flex items-center gap-2">
                      <img src={rxImagePreview} alt="Rx Slip Preview" className="w-10 h-10 object-cover rounded border" />
                      <div>
                        <span className="font-semibold text-gray-800 block text-xs">Prescription Slip Attached</span>
                        <span className="text-[10px] text-emerald-600 flex items-center gap-1 font-medium">
                          <FileCheck size={11} /> Verified Ready for Chemist
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRxImagePreview(null)}
                      className="text-xs text-rose-600 hover:underline font-medium"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-amber-300 rounded-lg cursor-pointer bg-amber-50/50 hover:bg-amber-100/50 transition-colors text-xs font-semibold text-amber-800 mt-2">
                    <Upload size={14} />
                    <span>Upload Prescription Photo / PDF</span>
                    <input
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleRxUpload}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            )}

            {/* Price Row & Submit Button */}
            <div className="flex items-center justify-between border-t border-gray-100 pt-4">
              <div>
                <span className="text-[11px] text-gray-500 block">Total counter payment:</span>
                <span className="text-xl font-bold text-gray-900">₹{totalPrice}</span>
                <span className="text-[10px] text-gray-400 block">(₹{unitPrice} per unit)</span>
              </div>

              <button type="submit" className="btn-primary">
                Confirm Reservation <Check size={16} />
              </button>
            </div>
          </form>
        ) : (
          <div className="text-center space-y-4 py-2">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <Check size={24} />
            </div>

            <div>
              <h2 className="text-xl font-bold text-gray-900">Hold Confirmed!</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Your order is reserved at <strong>{pharmacy.name}</strong> for 24 hours.
              </p>
            </div>

            {/* Pass Code Card */}
            <div className="bg-teal-50 border border-teal-200 rounded-xl p-4 max-w-sm mx-auto space-y-2">
              <span className="text-[11px] font-semibold text-teal-800 uppercase tracking-wider block">
                Pickup Pass Code
              </span>
              <div className="text-3xl font-mono font-bold text-teal-900 tracking-wider">
                {lastCode}
              </div>
              <p className="text-[11px] text-teal-700">Show this code at the pharmacy counter</p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="btn-outline btn-sm text-xs bg-white"
                >
                  {copied ? <CheckCheck size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  {copied ? "Copied!" : "Copy Code"}
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="btn-outline btn-sm text-xs bg-white"
                  title="Print or Save PDF"
                >
                  <Printer size={13} /> Print Pass
                </button>
              </div>
            </div>

            {/* Summary Box */}
            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-left text-xs space-y-1.5 max-w-sm mx-auto">
              <div className="flex justify-between">
                <span className="text-gray-500">Item:</span>
                <span className="font-semibold text-gray-800">{quantity}x {medicine.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Store:</span>
                <span className="font-semibold text-gray-800">{pharmacy.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Address:</span>
                <span className="text-gray-700 truncate max-w-[200px]">{pharmacy.address}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Payment:</span>
                <span className="font-bold text-teal-700">₹{totalPrice} (Pay on pickup)</span>
              </div>
            </div>

            {/* Directions & Call Quick Actions */}
            <div className="flex items-center justify-center gap-2 max-w-sm mx-auto">
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline text-xs py-2 px-3 flex-1 inline-flex items-center justify-center gap-1 font-semibold"
              >
                <Navigation size={13} /> Get Route
              </a>
              <a
                href={`tel:${pharmacy.phone}`}
                className="btn-outline text-xs py-2 px-3 flex-1 inline-flex items-center justify-center gap-1 font-semibold"
              >
                <Phone size={13} /> Call Chemist
              </a>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button onClick={handleClose} className="btn-primary text-xs py-2 px-4">
                Done & Continue
              </button>
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  navigate("/dashboard");
                }}
                className="btn-outline text-xs py-2 px-4"
              >
                View Dashboard <ExternalLink size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
