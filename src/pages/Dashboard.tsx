import React, { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Heart,
  ShoppingBag,
  Clock,
  MapPin,
  Phone,
  Trash2,
  ArrowRight,
  ShieldCheck,
  Copy,
  CheckCheck,
  Navigation,
  Printer,
  Search,
  Bell,
  BellOff,
  Check,
} from "lucide-react";
import { useApp, Reservation } from "../context/AppContext";
import { Badge, ReservationStatusBadge, RxBadge } from "../components/ui/Badge";
import { DialogModal } from "../components/ui/DialogModal";
import { ReservationQrCode } from "../components/ui/ReservationQrCode";
import {
  CardSkeletonGrid,
  EmptyState,
  ErrorState,
} from "../components/ui/StateViews";

export const Dashboard: React.FC = () => {
  const {
    currentUser,
    medicines,
    pharmacies,
    reservations,
    loadingReservations,
    reservationsError,
    refreshData,
    cancelReservation,
    savedMedicineIds,
    savedMedicinesList,
    toggleSaveMedicine,
    toggleMedicineAlert,
    alertPreferences,
    updateAlertPreferences,
    notifications,
    unreadNotifsCount,
    markNotificationsAsRead,
    markNotificationRead,
    openReservationModal,
    addToast,
  } = useApp();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<"reservations" | "saved" | "alerts">("reservations");
  const [selectedPass, setSelectedPass] = useState<Reservation | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyReservationId, setBusyReservationId] = useState<string | null>(null);
  const [notifFilter, setNotifFilter] = useState<"all" | "availability_alert">("all");
  const [draftPrefs, setDraftPrefs] = useState(alertPreferences);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const passDialogTitleId = useId();

  React.useEffect(() => {
    setDraftPrefs(alertPreferences);
  }, [alertPreferences]);

  if (!currentUser) {
    return null;
  }

  const activeReservations = reservations.filter((r) => r.status !== "Cancelled");
  const pastReservations = reservations.filter((r) => r.status === "Cancelled");
  const savedMedicines = medicines.filter((m) => savedMedicineIds.includes(m.id));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Patient Portal Header */}
      <section className="med-section-panel flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-xs font-bold text-clinical-700 uppercase tracking-wider block">
            Patient Portal
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900">
            Welcome, {currentUser.name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Track your active counter holds, digital pickup codes, and saved medications.
          </p>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-3 bg-surface-canvas border border-slate-200 rounded-2xl px-4 py-2.5 text-xs">
            <div className="w-9 h-9 rounded-xl bg-navy-900 text-teal-300 font-extrabold flex items-center justify-center text-xs shrink-0">
              {currentUser.name.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <strong className="block text-navy-900 font-bold">{currentUser.name}</strong>
              <span className="text-slate-500">{currentUser.email}</span>
            </div>
          </div>

          <Link to="/search" className="btn-primary btn-sm">
            <Search size={14} aria-hidden="true" />
            <span>Find Medicine</span>
          </Link>
        </div>
      </section>

      {/* Summary KPI Cards */}
      <section aria-label="Account summary" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="med-card flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-clinical-50 text-clinical-700 border border-clinical-100 flex items-center justify-center shrink-0">
            <ShoppingBag size={22} aria-hidden="true" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
              {activeReservations.length}
            </span>
            <span className="text-xs text-slate-600 font-semibold">Active Holds</span>
          </div>
        </div>

        <div className="med-card flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
            <Heart size={22} aria-hidden="true" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
              {savedMedicines.length}
            </span>
            <span className="text-xs text-slate-600 font-semibold">Saved Medications</span>
          </div>
        </div>

        <div className="med-card flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-700 border border-teal-100 flex items-center justify-center shrink-0">
            <ShieldCheck size={22} aria-hidden="true" />
          </div>
          <div>
            <span className="text-2xl font-extrabold text-navy-900 tabular-nums block">
              {pharmacies.length}
            </span>
            <span className="text-xs text-slate-600 font-semibold">Listed Pharmacies</span>
          </div>
        </div>
      </section>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Patient dashboard sections"
        className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "reservations"}
          onClick={() => setActiveTab("reservations")}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors inline-flex items-center gap-2 ${
            activeTab === "reservations"
              ? "bg-navy-900 text-white shadow-xs"
              : "text-slate-600 hover:text-navy-900 hover:bg-white"
          }`}
        >
          <ShoppingBag size={15} aria-hidden="true" />
          <span>My Reservations ({activeReservations.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "saved"}
          onClick={() => setActiveTab("saved")}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors inline-flex items-center gap-2 ${
            activeTab === "saved"
              ? "bg-navy-900 text-white shadow-xs"
              : "text-slate-600 hover:text-navy-900 hover:bg-white"
          }`}
        >
          <Heart size={15} aria-hidden="true" />
          <span>Saved Medicines ({savedMedicines.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "alerts"}
          onClick={() => setActiveTab("alerts")}
          className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors inline-flex items-center gap-2 ${
            activeTab === "alerts"
              ? "bg-navy-900 text-white shadow-xs"
              : "text-slate-600 hover:text-navy-900 hover:bg-white"
          }`}
        >
          <Bell size={15} aria-hidden="true" />
          <span>Availability Alerts</span>
          {unreadNotifsCount > 0 && (
            <span className="px-1.5 py-0.5 bg-teal-600 text-white text-[11px] font-bold rounded-full tabular-nums leading-none">
              {unreadNotifsCount}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: Reservations */}
      {activeTab === "reservations" && (
        <div role="tabpanel" className="space-y-4">
          {loadingReservations && activeReservations.length === 0 ? (
            <CardSkeletonGrid count={2} columns="grid-cols-1" />
          ) : reservationsError && activeReservations.length === 0 ? (
            <ErrorState
              title="Could Not Load Reservations"
              message={reservationsError}
              onRetry={() => refreshData()}
            />
          ) : activeReservations.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag size={24} aria-hidden="true" />}
              title="No Active Medicine Reservations"
              description="Search nearby pharmacies to place a free 24-hour counter hold without prepayment."
              action={
                <Link to="/search" className="btn-primary btn-sm">
                  Find &amp; Reserve Medicine <ArrowRight size={13} aria-hidden="true" />
                </Link>
              }
            />
          ) : (
            <div className="space-y-3.5">
              {activeReservations.map((res) => (
                <article key={res.id} className="med-card space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-slate-100 gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-[11px] text-slate-500 uppercase font-bold tracking-wider">
                        Pickup Pass
                      </span>
                      <strong className="font-mono text-base font-extrabold text-navy-900 bg-surface-canvas px-3 py-1 rounded-xl border border-slate-200 tabular-nums">
                        {res.code}
                      </strong>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap text-xs">
                      <ReservationStatusBadge status={res.status} />
                      <span className="text-slate-600 inline-flex items-center gap-1 font-medium">
                        <Clock size={13} className="text-slate-400" aria-hidden="true" />
                        <span>{res.pickupDeadline}</span>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="space-y-1">
                      <span className="text-slate-500 uppercase font-bold text-[10px] tracking-wider block">
                        Medication
                      </span>
                      <strong className="text-sm text-navy-900 block font-extrabold">
                        {res.medicineName}
                      </strong>
                      <span className="text-slate-600 block">
                        {res.medicineStrength} · Qty:{" "}
                        <strong className="text-navy-900 tabular-nums">{res.quantity}</strong>
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-slate-500 uppercase font-bold text-[10px] tracking-wider block">
                        Pickup Pharmacy
                      </span>
                      <strong className="text-sm text-navy-900 block font-extrabold">
                        {res.pharmacyName}
                      </strong>
                      <span className="text-slate-600 flex items-start gap-1">
                        <MapPin size={12} className="text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{res.pharmacyAddress}</span>
                      </span>
                    </div>

                    <div className="sm:text-right space-y-0.5">
                      <span className="text-slate-500 uppercase font-bold text-[10px] tracking-wider block">
                        Pay at Counter
                      </span>
                      <strong className="text-xl font-extrabold text-navy-900 tabular-nums block">
                        ₹{res.totalPrice}
                      </strong>
                      <span className="text-slate-500 text-[11px] tabular-nums">
                        ₹{res.unitPrice} per unit
                      </span>
                    </div>
                  </div>

                  <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                    {res.pharmacyPhone ? (
                      <a
                        href={`tel:${res.pharmacyPhone.replace(/[^0-9+]/g, "")}`}
                        className="btn-outline btn-sm"
                      >
                        <Phone size={13} aria-hidden="true" /> Call Store
                      </a>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setSelectedPass(res)}
                        className="btn-secondary btn-sm"
                      >
                        Show Pickup Pass
                      </button>

                      {(res.status === "Confirmed" || res.status === "Ready for pickup") && (
                        <button
                          type="button"
                          disabled={busyReservationId === res.id}
                          onClick={async () => {
                            if (busyReservationId) return;
                            setBusyReservationId(res.id);
                            try {
                              await cancelReservation(res.id);
                            } catch {
                              // Toast handled by AppContext
                            } finally {
                              setBusyReservationId(null);
                            }
                          }}
                          className="btn-danger btn-sm"
                        >
                          {busyReservationId === res.id ? "Cancelling..." : "Cancel Hold"}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {pastReservations.length > 0 && (
            <div className="med-card bg-surface-canvas/80 p-4 space-y-2.5 text-xs">
              <h2 className="font-bold text-navy-900">
                Cancelled Holds ({pastReservations.length})
              </h2>
              <div className="divide-y divide-slate-200">
                {pastReservations.map((p) => (
                  <div
                    key={p.id}
                    className="py-2 flex justify-between items-center gap-2 text-slate-600"
                  >
                    <span>
                      <strong className="text-navy-900">{p.medicineName}</strong>
                      {p.medicineStrength ? ` (${p.medicineStrength})` : ""} at{" "}
                      {p.pharmacyName}
                    </span>
                    <ReservationStatusBadge status={p.status} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Saved Medicines */}
      {activeTab === "saved" && (
        <div role="tabpanel">
          {savedMedicines.length === 0 ? (
            <EmptyState
              icon={<Heart size={24} aria-hidden="true" />}
              title="No Saved Medications Yet"
              description="Save routine prescriptions or household medicines to check nearby prices in one click."
              action={
                <Link to="/search" className="btn-primary btn-sm">
                  Browse Medicines <ArrowRight size={13} aria-hidden="true" />
                </Link>
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {savedMedicines.map((med) => {
                const knownPrices = pharmacies
                  .map((p) => p.inventory[med.id]?.price)
                  .filter((p): p is number => typeof p === "number");
                const lowest = knownPrices.length > 0 ? Math.min(...knownPrices) : med.basePrice;
                const stockedPharmacy = pharmacies.find((p) => {
                  const st = p.inventory[med.id];
                  return Boolean(
                    st &&
                      st.status !== "Out of stock" &&
                      st.status !== "Unknown" &&
                      (st.quantity ?? 0) > 0 &&
                      st.price !== null
                  );
                });

                return (
                  <article
                    key={med.id}
                    className="med-card-interactive flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-navy-900 bg-surface-canvas px-2.5 py-0.5 rounded-full border border-slate-200">
                            {med.category}
                          </span>
                          <RxBadge prescriptionRequired={med.prescriptionRequired} />
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSaveMedicine(med.id)}
                          className="text-slate-400 hover:text-rose-600 hover:bg-rose-50 p-1.5 rounded-lg transition-colors"
                          aria-label={`Remove ${med.name} from saved medicines`}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>

                      <div>
                        <h2 className="text-base font-extrabold text-navy-900">
                          <Link
                            to={`/medicine/${med.id}`}
                            className="hover:text-clinical-700 transition-colors"
                          >
                            {med.name}
                          </Link>
                        </h2>
                        <p className="text-xs text-slate-500 font-medium">
                          {med.generic} · {med.strength}
                        </p>
                        <p className="text-xs text-slate-600 line-clamp-2 pt-1 leading-relaxed">
                          {med.description}
                        </p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">
                          Price From
                        </span>
                        <span className="text-lg font-extrabold text-navy-900 tabular-nums">
                          ₹{lowest}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {(() => {
                          const savedRec = savedMedicinesList.find((s) => s.medicineId === med.id);
                          const alertOn = savedRec ? savedRec.alertEnabled : true;
                          return (
                            <button
                              type="button"
                              aria-pressed={alertOn}
                              onClick={() => toggleMedicineAlert(med.id, !alertOn).catch(() => {})}
                              className={`btn-outline btn-sm ${
                                alertOn ? "text-teal-800 border-teal-200 bg-teal-50/70" : ""
                              }`}
                              title={alertOn ? "Pause stock alerts" : "Enable stock alerts"}
                            >
                              {alertOn ? (
                                <Bell size={13} aria-hidden="true" />
                              ) : (
                                <BellOff size={13} aria-hidden="true" />
                              )}
                              <span>{alertOn ? "Alerts On" : "Paused"}</span>
                            </button>
                          );
                        })()}
                        <Link to={`/medicine/${med.id}`} className="btn-outline btn-sm">
                          Details
                        </Link>
                        <button
                          type="button"
                          disabled={!stockedPharmacy}
                          onClick={() =>
                            stockedPharmacy && openReservationModal(med, stockedPharmacy)
                          }
                          className="btn-primary btn-sm"
                        >
                          Reserve
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Availability Alerts & Preferences */}
      {activeTab === "alerts" && (
        <div role="tabpanel" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Notification History */}
          <section className="lg:col-span-7 med-card space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-extrabold text-navy-900">
                  Notification History ({notifications.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Real-time alerts emitted when participating pharmacies update stock or pricing.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter notifications"
                  value={notifFilter}
                  onChange={(e) =>
                    setNotifFilter(e.target.value as "all" | "availability_alert")
                  }
                  className="px-2.5 py-1.5 bg-surface-canvas border border-slate-300 rounded-xl text-xs font-semibold text-navy-900"
                >
                  <option value="all">All Notifications</option>
                  <option value="availability_alert">Availability Alerts Only</option>
                </select>
                {unreadNotifsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markNotificationsAsRead()}
                    className="btn-outline btn-sm"
                  >
                    <CheckCheck size={13} aria-hidden="true" /> Mark All Read
                  </button>
                )}
              </div>
            </div>

            {(() => {
              const filtered = notifications.filter((n) =>
                notifFilter === "all" ? true : n.category === "availability_alert"
              );
              if (filtered.length === 0) {
                return (
                  <EmptyState
                    icon={<Bell size={24} aria-hidden="true" />}
                    title="No Availability Alerts Yet"
                    description="Save medicines you track and keep alerts enabled to be notified when participating pharmacies restock."
                  />
                );
              }
              return (
                <div className="space-y-2.5">
                  {filtered.map((n) => (
                    <article
                      key={n.id}
                      className={`p-4 rounded-2xl border text-xs flex items-start justify-between gap-3 ${
                        n.read
                          ? "bg-surface-canvas/70 border-slate-200"
                          : "bg-clinical-50/60 border-clinical-100"
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge
                            tone={n.category === "availability_alert" ? "teal" : "blue"}
                          >
                            {n.category === "availability_alert" ? "Stock Alert" : "Reservation"}
                          </Badge>
                          {!n.read && <Badge tone="warning">Unread</Badge>}
                          <span className="text-[11px] text-slate-500">{n.time}</span>
                        </div>
                        <strong className="text-sm font-bold text-navy-900 block">
                          {n.title}
                        </strong>
                        <p className="text-slate-600 leading-relaxed">{n.message}</p>
                      </div>

                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => markNotificationRead(n.id)}
                          className="btn-outline btn-sm shrink-0"
                          title="Mark notification as read"
                        >
                          <Check size={12} aria-hidden="true" /> Read
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              );
            })()}
          </section>

          {/* Alert Preferences */}
          <aside className="lg:col-span-5 med-card space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-base font-extrabold text-navy-900">Alert Preferences</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Choose which real stock changes trigger alerts for your saved medicines.
              </p>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingPrefs(true);
                try {
                  await updateAlertPreferences(draftPrefs);
                } catch {
                  // Handled via toast
                } finally {
                  setSavingPrefs(false);
                }
              }}
              className="space-y-3 text-xs"
            >
              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-canvas border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.inAppAlertsEnabled}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, inAppAlertsEnabled: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-clinical-700"
                />
                <div>
                  <strong className="text-navy-900 block">Enable In-App Availability Alerts</strong>
                  <span className="text-slate-500">Master toggle for stock notifications.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-canvas border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyRestock}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyRestock: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-clinical-700"
                />
                <div>
                  <strong className="text-navy-900 block">Restock Notifications</strong>
                  <span className="text-slate-500">
                    Alert when an out-of-stock medicine becomes available.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-canvas border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyLowStock}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyLowStock: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-clinical-700"
                />
                <div>
                  <strong className="text-navy-900 block">Low Stock Warnings</strong>
                  <span className="text-slate-500">
                    Alert when inventory drops below 5 units at a pharmacy.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-canvas border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.notifyPriceDrop}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, notifyPriceDrop: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-clinical-700"
                />
                <div>
                  <strong className="text-navy-900 block">Counter Price Drops</strong>
                  <span className="text-slate-500">
                    Alert when a pharmacy lowers the unit price on a stocked item.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl bg-teal-50/70 border border-teal-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftPrefs.verifiedStoresOnly}
                  onChange={(e) =>
                    setDraftPrefs((p) => ({ ...p, verifiedStoresOnly: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 accent-teal-600"
                />
                <div>
                  <strong className="text-navy-900 block">Verified Pharmacies Only</strong>
                  <span className="text-slate-600">
                    Ignore unverified or demonstration store updates.
                  </span>
                </div>
              </label>

              <button type="submit" disabled={savingPrefs} className="btn-primary w-full">
                {savingPrefs ? "Saving Preferences..." : "Save Alert Preferences"}
              </button>
            </form>
          </aside>
        </div>
      )}

      {/* Native Digital Pickup Pass Modal */}
      <DialogModal
        open={Boolean(selectedPass)}
        onClose={() => setSelectedPass(null)}
        titleId={passDialogTitleId}
        maxWidthClass="max-w-sm"
        closeLabel="Close pickup pass"
      >
        {selectedPass && (
          <div className="space-y-4">
            <div className="text-center space-y-1 pr-6">
              <span className="text-[11px] font-bold text-clinical-700 uppercase tracking-wider block">
                Digital Pickup Pass
              </span>
              <h1 id={passDialogTitleId} className="text-xl font-extrabold text-navy-900">
                Present at Pharmacy Counter
              </h1>
            </div>

            <div className="bg-navy-900 text-white rounded-2xl p-5 text-center space-y-3 shadow-sm">
              <span className="text-[11px] text-teal-300 font-bold uppercase tracking-wider block">
                Reservation QR &amp; Pass Code
              </span>
              <ReservationQrCode
                value={
                  selectedPass.qrPayload ||
                  `MEDSTASH:${selectedPass.code}:${selectedPass.qrToken || selectedPass.code}`
                }
                size={148}
                label={`QR Code for ${selectedPass.code}`}
              />
              <div className="text-2xl font-mono font-extrabold text-white tracking-widest tabular-nums">
                {selectedPass.code}
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(selectedPass.code);
                  setCopiedCode(true);
                  addToast(
                    "Pass Code Copied",
                    `${selectedPass.code} copied to clipboard`,
                    "info"
                  );
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-navy-800 hover:bg-navy-700 text-xs font-semibold text-white border border-navy-700 transition-colors"
              >
                {copiedCode ? (
                  <CheckCheck size={13} className="text-teal-300" aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copiedCode ? "Copied" : "Copy Pass Code"}</span>
              </button>
            </div>

            <div className="bg-surface-canvas border border-slate-200 rounded-2xl p-4 text-xs space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Medication</span>
                <span className="font-bold text-navy-900 text-right">
                  {selectedPass.quantity}x {selectedPass.medicineName}
                  {selectedPass.medicineStrength ? ` (${selectedPass.medicineStrength})` : ""}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Chemist</span>
                <span className="font-bold text-navy-900 text-right">
                  {selectedPass.pharmacyName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Address</span>
                <span className="text-slate-700 text-right max-w-[180px] truncate">
                  {selectedPass.pharmacyAddress}
                </span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-200">
                <span className="text-slate-600 font-bold">Total at Counter</span>
                <span className="font-extrabold text-navy-900 text-sm tabular-nums">
                  ₹{selectedPass.totalPrice}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-outline btn-sm"
              >
                <Printer size={13} aria-hidden="true" /> Print Pass
              </button>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                  selectedPass.pharmacyAddress || selectedPass.pharmacyName
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-outline btn-sm"
              >
                <Navigation size={13} aria-hidden="true" /> Directions
              </a>
            </div>

            <button
              type="button"
              onClick={() => setSelectedPass(null)}
              className="btn-primary w-full"
            >
              Done
            </button>
          </div>
        )}
      </DialogModal>
    </main>
  );
};
