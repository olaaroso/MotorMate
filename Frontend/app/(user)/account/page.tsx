"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  EmailAuthProvider,
  signOut,
  onAuthStateChanged,
  reauthenticateWithCredential,
  updatePassword,
} from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Save,
  ShieldCheck,
  Trash2,
  Truck,
  User,
} from "lucide-react";
import { auth, db } from "@/lib/firebase";
import { authenticatedFetch } from "@/lib/authenticatedFetch";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type AccessRequestItem = {
  id: string;
  status: "pending" | "approved" | "denied";
  reason: string;
  admin_notes?: string | null;
  created_at?: string;
};

export default function AccountSettingsPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [profileImage, setProfileImage] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [defaultPickupInstructions, setDefaultPickupInstructions] = useState("");
  const [defaultDropoffInstructions, setDefaultDropoffInstructions] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [error, setError] = useState("");
  const [photoMenu, setPhotoMenu] = useState(false);
  const photoMenuRef = useRef<HTMLDivElement>(null);

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");

  // Delete Account Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Admin Role & Access Request State
  const [isAdmin, setIsAdmin] = useState(false);
  const [accessRequests, setAccessRequests] = useState<AccessRequestItem[]>([]);
  const [accessReason, setAccessReason] = useState("");
  const [submittingAccess, setSubmittingAccess] = useState(false);
  const [accessMessage, setAccessMessage] = useState("");
  const [accessError, setAccessError] = useState("");

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (photoMenuRef.current && !photoMenuRef.current.contains(event.target as Node)) {
        setPhotoMenu(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setLoading(false);
        return;
      }
      try {
        setEmail(user.email || "");
        const snapshot = await getDoc(doc(db, "users", user.uid));
        if (snapshot.exists()) {
          const d = snapshot.data();
          setPhone(d.phone || "");
          setFirstName(d.firstName || "");
          setLastName(d.lastName || "");
          setProfileImage(d.profileImage || "");
          setCity(d.city || "");
          setState(d.state || "");
          setZipCode(d.zipCode || "");
          setStreetAddress(d.streetAddress || "");
          setDefaultPickupInstructions(d.defaultPickupInstructions || "");
          setDefaultDropoffInstructions(d.defaultDropoffInstructions || "");
        }

        const [meRes, reqRes] = await Promise.all([
          authenticatedFetch(`${apiUrl}/api/admin/me`),
          authenticatedFetch(`${apiUrl}/api/admin/access-requests/mine`),
        ]);
        if (meRes.ok) {
          const meData = await meRes.json();
          setIsAdmin(Boolean(meData.is_admin));
        }
        if (reqRes.ok) {
          const reqData = await reqRes.json();
          setAccessRequests(Array.isArray(reqData.requests) ? reqData.requests : []);
        }
      } catch (e) {
        console.error("Failed to load account:", e);
        setError("Unable to load your account information.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user) {
      setError("You must be signed in to update your account.");
      return;
    }
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      await setDoc(
          doc(db, "users", user.uid),
          {
            email: user.email,
            phone,
            firstName,
            lastName,
            profileImage,
            city,
            state,
            zipCode,
            streetAddress: streetAddress.trim(),
            defaultPickupInstructions: defaultPickupInstructions.trim(),
            defaultDropoffInstructions: defaultDropoffInstructions.trim(),
          },
          { merge: true }
      );
      setSaved(true);
    } catch (e) {
      console.error("Save account failed", e);
      setError("Could not save your account details.");
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }
    setUploadingImage(true);
    setError("");
    setPhotoMenu(false);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
      const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
      if (!cloud || !preset) throw new Error("Profile photo uploads are not configured.");
      formData.append("upload_preset", preset);
      const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, { method: "POST", body: formData });
      const result = await response.json();
      if (!response.ok || !result.secure_url) throw new Error("Photo upload failed");
      setProfileImage(result.secure_url);
    } catch (e) {
      console.error(e);
      setError("Failed to upload profile picture.");
    } finally {
      setUploadingImage(false);
      event.target.value = "";
    }
  }

  async function handleSubmitAccessRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    if (accessReason.trim().length < 5) {
      setAccessError("Please provide a short reason (at least 5 characters).");
      return;
    }

    setSubmittingAccess(true);
    setAccessError("");
    setAccessMessage("");

    try {
      const requesterName = `${firstName} ${lastName}`.trim() || user.email || "";
      const res = await authenticatedFetch(`${apiUrl}/api/admin/access-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: accessReason.trim(),
          requester_name: requesterName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
            typeof data.detail === "string" ? data.detail : "Could not submit access request."
        );
      }
      if (data.status === "already_admin") {
        setIsAdmin(true);
        setAccessMessage("Your account already has admin access.");
      } else {
        setAccessReason("");
        setAccessMessage("Admin access request submitted. An administrator will review it.");
        const refreshRes = await authenticatedFetch(`${apiUrl}/api/admin/access-requests/mine`);
        if (refreshRes.ok) {
          const refreshData = await refreshRes.json();
          setAccessRequests(Array.isArray(refreshData.requests) ? refreshData.requests : []);
        }
      }
    } catch (err) {
      setAccessError(err instanceof Error ? err.message : "Failed to submit access request.");
    } finally {
      setSubmittingAccess(false);
    }
  }

  async function handleChangePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) {
      setPasswordError("You must be signed in to change your password.");
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }

    setChangingPassword(true);
    setPasswordError("");
    setPasswordMessage("");

    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordMessage("Password updated successfully.");
    } catch (err: any) {
      if (err?.code === "auth/wrong-password" || err?.code === "auth/invalid-credential") {
        setPasswordError("Current password is incorrect.");
      } else {
        setPasswordError(err?.message || "Failed to update password.");
      }
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user || !user.email) return;

    setDeletingAccount(true);
    setDeleteError("");

    try {
      const credential = EmailAuthProvider.credential(user.email, deletePassword);
      await reauthenticateWithCredential(user, credential);

      const token = await user.getIdToken(true);
      const response = await fetch(`${apiUrl}/api/auth/account`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.detail || "Deletion could not be requested. Please try again.");
      }
      await signOut(auth);
      router.push("/signin");
    } catch (err: any) {
      if (err?.code === "auth/wrong-password" || err?.code === "auth/invalid-credential") {
        setDeleteError("Incorrect password. Please try again.");
      } else {
        setDeleteError(err?.message || "Could not delete account.");
      }
    } finally {
      setDeletingAccount(false);
    }
  }

  const field = "mt-2 w-full rounded-xl border border-gray-300 bg-white px-4 py-3 outline-none focus:border-[#001F3F]";
  const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() || "?";
  const hasPendingRequest = accessRequests.some((r) => r.status === "pending");

  if (loading) return <div className="mx-auto max-w-5xl p-8 text-gray-500">Loading account...</div>;

  return (
      <div className="mx-auto max-w-5xl p-8">
        <p className="text-sm font-semibold uppercase tracking-wider text-blue-600">Account</p>
        <h1 className="mt-1 text-3xl font-bold text-[#001F3F]">Account Settings</h1>
        <p className="mt-2 text-gray-500">Manage your profile, security settings, and private ToolDrop handoff defaults.</p>
        {saved && (
            <div role="status" className="mt-6 flex gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-green-700">
              <CheckCircle2 size={19} /> Profile and ToolDrop defaults saved.
            </div>
        )}
        {error && (
            <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
              {error}
            </div>
        )}

        <form onSubmit={save} className="mt-8 space-y-6">
          <section className="rounded-2xl border bg-white p-6 shadow-sm">
            <div className="flex items-center gap-5">
              <div ref={photoMenuRef} className="relative h-20 w-20 shrink-0">
                <button
                    type="button"
                    onClick={() => setPhotoMenu((x) => !x)}
                    aria-label="Change profile photo"
                    className="group relative flex h-full w-full cursor-pointer items-center justify-center overflow-hidden rounded-full bg-[#001F3F] font-bold text-white"
                >
                  {profileImage ? (
                      <img src={profileImage} alt="Profile" className="h-full w-full object-cover transition duration-200 group-hover:brightness-75" />
                  ) : (
                      initials
                  )}
                  <span className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                  {uploadingImage ? <Loader2 size={20} className="animate-spin text-white" /> : <Camera size={20} className="text-white" />}
                </span>
                </button>
                {photoMenu && (
                    <div className="absolute left-0 top-20 z-20 rounded-lg border bg-white p-3 shadow-lg">
                      <label className="cursor-pointer whitespace-nowrap text-sm">
                        Upload photo
                        <input type="file" accept="image/*" onChange={uploadImage} className="hidden" />
                      </label>
                      {profileImage && (
                          <button
                              type="button"
                              onClick={() => {
                                setProfileImage("");
                                setPhotoMenu(false);
                              }}
                              className="mt-2 block text-sm text-red-600"
                          >
                            Remove photo
                          </button>
                      )}
                    </div>
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold text-[#001F3F]">
                  {`${firstName} ${lastName}`.trim() || "Your Profile"}
                </h2>
                <p className="mt-1 text-sm text-gray-500">{email}</p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-3 border-b pb-5 text-xl font-bold text-[#001F3F]">
              <User size={20} /> Personal Information
            </h2>
            <div className="mt-6 grid gap-5 md:grid-cols-2">
              <label className="text-sm font-semibold text-gray-700">
                First Name
                <input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
              </label>
              <label className="text-sm font-semibold text-gray-700">
                Last Name
                <input value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
              </label>
              <label className="text-sm font-semibold text-gray-700">
                Email Address
                <div className="mt-2 flex items-center gap-4 rounded-xl border border-gray-300 bg-gray-100 px-4 py-3 text-gray-500">
                  <Mail className="shrink-0 text-gray-400" size={17} />
                  <input
                      type="email"
                      readOnly
                      value={email}
                      className="w-full border-none bg-transparent p-0 text-gray-500 outline-none"
                  />
                </div>
              </label>
              <label className="text-sm font-semibold text-gray-700">
                Phone Number
                <div className="mt-2 flex items-center gap-4 rounded-xl border border-gray-300 bg-white px-4 py-3 focus-within:border-[#001F3F]">
                  <Phone className="shrink-0 text-gray-400" size={17} />
                  <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full border-none bg-transparent p-0 text-gray-900 outline-none"
                  />
                </div>
              </label>
            </div>
          </section>

          <section className="rounded-2xl border bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-3 border-b pb-5 text-xl font-bold text-[#001F3F]">
              <MapPin size={20} /> Location
            </h2>
            <p className="mt-3 text-sm text-gray-500">
              General location appears on ToolDrop listings. Your street address is private.
            </p>
            <div className="mt-5 grid gap-5 md:grid-cols-3">
              <label className="text-sm font-semibold text-gray-700 md:col-span-2">
                City
                <input value={city} onChange={(e) => setCity(e.target.value)} className={field} />
              </label>
              <label className="text-sm font-semibold text-gray-700">
                State
                <input
                    maxLength={2}
                    value={state}
                    onChange={(e) => setState(e.target.value.toUpperCase())}
                    className={field}
                />
              </label>
              <label className="text-sm font-semibold text-gray-700">
                ZIP Code
                <input maxLength={10} value={zipCode} onChange={(e) => setZipCode(e.target.value)} className={field} />
              </label>
            </div>
          </section>

          <section className="rounded-2xl border border-blue-100 bg-white p-6 shadow-sm">
            <h2 className="flex items-center gap-3 border-b pb-5 text-xl font-bold text-[#001F3F]">
              <Truck size={21} /> ToolDrop Pickup & Drop-off Defaults
            </h2>
            <p className="mt-3 text-sm text-gray-600">
              Used to automatically fill new listings. Each tool can have its own custom instructions in your Tool Inventory. Your exact street address is never shown on public ToolDrop pages.
            </p>
            <div className="mt-5 space-y-5">
              <label className="block text-sm font-semibold text-gray-700">
                Default street address
                <input
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="123 Main Street, Apt 2 (optional)"
                    className={field}
                />
              </label>
              <p className="-mt-3 text-xs text-gray-500">
                Your city, state, and ZIP code are added to the pickup address on new listings.
              </p>
              <label className="block text-sm font-semibold text-gray-700">
                Default pickup instructions
                <textarea
                    rows={3}
                    maxLength={1200}
                    value={defaultPickupInstructions}
                    onChange={(e) => setDefaultPickupInstructions(e.target.value)}
                    placeholder="Please text me when you arrive. I'll meet you in the driveway."
                    className={field}
                />
              </label>
              <label className="block text-sm font-semibold text-gray-700">
                Default drop-off instructions
                <textarea
                    rows={3}
                    maxLength={1200}
                    value={defaultDropoffInstructions}
                    onChange={(e) => setDefaultDropoffInstructions(e.target.value)}
                    placeholder="Return the tool clean, with all accessories, and leave it with me."
                    className={field}
                />
              </label>
            </div>
          </section>

          <div className="flex justify-end">
            <button
                type="submit"
                disabled={saving}
                className="flex items-center gap-2 rounded-xl bg-[#001F3F] px-6 py-3 font-semibold text-white disabled:opacity-60"
            >
              <Save size={18} />
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>

        {/* ADMIN ROLE & ACCESS REQUEST SECTION */}
        <section className="mt-8 rounded-2xl border border-blue-100 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
            <h2 className="flex items-center gap-3 text-xl font-bold text-[#001F3F]">
              <ShieldCheck size={21} /> Admin Access &amp; Moderation
            </h2>
            {isAdmin && (
                <Link
                    href="/admin"
                    className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#003366]"
                >
                  Open Admin Console
                </Link>
            )}
          </div>

          {isAdmin ? (
              <p className="mt-4 text-sm text-emerald-700 font-medium">
                Your account has administrator privileges. You can review pending admin access requests and resolve rental disputes or support tickets in the Admin Console.
              </p>
          ) : (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-gray-600">
                  Need administrator permissions to review disputes or approve access requests? Submit a request below for an existing admin to approve.
                </p>

                {accessMessage && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
                      {accessMessage}
                    </div>
                )}
                {accessError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                      {accessError}
                    </div>
                )}

                {!hasPendingRequest && (
                    <form onSubmit={handleSubmitAccessRequest} className="space-y-3">
                      <label className="block text-sm font-semibold text-gray-700">
                        Reason for Admin Access
                        <textarea
                            rows={3}
                            required
                            value={accessReason}
                            onChange={(e) => setAccessReason(e.target.value)}
                            placeholder="Explain your role on the team or why you need admin access..."
                            className={field}
                        />
                      </label>
                      <div className="flex justify-end">
                        <button
                            type="submit"
                            disabled={submittingAccess}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#003366] disabled:opacity-60"
                        >
                          {submittingAccess && <Loader2 size={15} className="animate-spin" />}
                          {submittingAccess ? "Submitting..." : "Request Admin Access"}
                        </button>
                      </div>
                    </form>
                )}

                {accessRequests.length > 0 && (
                    <div className="mt-4 space-y-2 border-t pt-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Your Access Request History
                      </p>
                      {accessRequests.map((req) => (
                          <div
                              key={req.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm"
                          >
                            <div>
                              <p className="font-medium text-gray-800">{req.reason}</p>
                              {req.admin_notes && (
                                  <p className="mt-0.5 text-xs text-gray-500">Admin note: {req.admin_notes}</p>
                              )}
                            </div>
                            <span
                                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                                    req.status === "approved"
                                        ? "bg-emerald-100 text-emerald-700"
                                        : req.status === "denied"
                                            ? "bg-red-100 text-red-700"
                                            : "bg-amber-100 text-amber-700"
                                }`}
                            >
                        {req.status}
                      </span>
                          </div>
                      ))}
                    </div>
                )}
              </div>
          )}
        </section>

        {/* CHANGE PASSWORD SECTION */}
        <form onSubmit={handleChangePassword} className="mt-8 rounded-2xl border bg-white p-6 shadow-sm">
          <h2 className="flex items-center gap-3 border-b pb-5 text-xl font-bold text-[#001F3F]">
            <KeyRound size={20} /> Change Password
          </h2>
          <p className="mt-3 text-sm text-gray-500">
            Update your password directly without needing email verification.
          </p>

          {passwordMessage && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3.5 text-sm text-green-700">
                <CheckCircle2 size={17} /> {passwordMessage}
              </div>
          )}
          {passwordError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
                {passwordError}
              </div>
          )}

          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <label className="text-sm font-semibold text-gray-700">
              Current Password
              <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={field}
              />
            </label>
            <label className="text-sm font-semibold text-gray-700">
              New Password
              <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={field}
              />
            </label>
            <label className="text-sm font-semibold text-gray-700">
              Confirm New Password
              <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className={field}
              />
            </label>
          </div>

          <div className="mt-5 flex justify-end">
            <button
                type="submit"
                disabled={changingPassword}
                className="flex items-center gap-2 rounded-xl border border-[#001F3F] bg-white px-5 py-2.5 text-sm font-semibold text-[#001F3F] transition hover:bg-blue-50 disabled:opacity-60"
            >
              {changingPassword ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
              {changingPassword ? "Updating..." : "Update Password"}
            </button>
          </div>
        </form>

        <section className="mt-8 rounded-2xl border border-red-200 bg-red-50/40 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-red-700">
                <AlertTriangle size={20} /> Delete Account
              </h2>
              <p className="mt-1 text-sm text-gray-600">
                Request permanent removal of your MotorMate account, vehicles, and personal profile data. Shared bookings and messages remain available to the other participant. This action cannot be undone.
              </p>
            </div>
            <button
                type="button"
                onClick={() => {
                  setDeleteError("");
                  setDeletePassword("");
                  setDeleteModalOpen(true);
                }}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-700"
            >
              <Trash2 size={16} />
              Delete Account
            </button>
          </div>
        </section>


        {deleteModalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
              <form
                  onSubmit={handleDeleteAccount}
                  className="viewport-panel w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
                  <Trash2 size={22} />
                </div>
                <h3 className="mt-4 text-xl font-bold text-gray-900">Confirm Account Deletion</h3>
                <p className="mt-2 text-sm text-gray-600">
                  Enter your current password to permanently delete <strong>{email}</strong>.
                </p>

                <label className="mt-4 block text-sm font-semibold text-gray-700">
                  Password
                  <input
                      type="password"
                      required
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      className={field}
                  />
                </label>

                {deleteError && <p className="mt-3 text-sm text-red-600">{deleteError}</p>}

                <div className="mt-6 flex justify-end gap-3">
                  <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={() => setDeleteModalOpen(false)}
                      className="rounded-xl border px-4 py-2.5 text-sm font-semibold text-gray-700"
                  >
                    Cancel
                  </button>
                  <button
                      type="submit"
                      disabled={deletingAccount}
                      className="flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {deletingAccount && <Loader2 size={15} className="animate-spin" />}
                    {deletingAccount ? "Deleting..." : "Permanently Delete"}
                  </button>
                </div>
              </form>
            </div>
        )}
      </div>
  );
}
