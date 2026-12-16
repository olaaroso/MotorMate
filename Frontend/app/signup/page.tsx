"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";

import { auth, db, googleProvider } from "@/lib/firebase";

import { GoogleMark } from "@/components/GoogleMark";

export default function SignupPage() {
  const router = useRouter();

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // First-time Google SSO profile & role onboarding gate
  const [pendingGoogleUser, setPendingGoogleUser] = useState<User | null>(null);
  const [onboardRole, setOnboardRole] = useState<"individual" | "business">("individual");
  const [onboardFirstName, setOnboardFirstName] = useState("");
  const [onboardLastName, setOnboardLastName] = useState("");
  const [onboardPhone, setOnboardPhone] = useState("");
  const [onboardError, setOnboardError] = useState("");
  const [savingOnboard, setSavingOnboard] = useState(false);

  function routeByAccountType(accountType?: string) {
    if (accountType === "business") {
      router.push("/mechanic");
    } else {
      router.push("/userDashboard");
    }
  }

  async function handleGoogleContinue() {
    setError("");
    setGoogleLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      const existing = await getDoc(doc(db, "users", user.uid));
      if (existing.exists()) {
        routeByAccountType(existing.data().accountType);
        return;
      }

      const parts = (user.displayName || "").trim().split(/\s+/).filter(Boolean);
      setOnboardFirstName(parts[0] || "");
      setOnboardLastName(parts.slice(1).join(" "));
      setOnboardPhone(user.phoneNumber || "");
      setOnboardRole("individual");
      setOnboardError("");
      setPendingGoogleUser(user);
    } catch (err: any) {
      if (
          err?.code === "auth/popup-blocked" ||
          err?.code === "auth/operation-not-supported-in-this-environment"
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (err?.code !== "auth/popup-closed-by-user") {
        setError(err?.message || "Google sign-in failed.");
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function handleCompleteGoogleProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingGoogleUser || savingOnboard) return;

    if (!onboardFirstName.trim() || !onboardLastName.trim() || !onboardPhone.trim()) {
      setOnboardError("Please complete your first name, last name, and phone number.");
      return;
    }

    setSavingOnboard(true);
    setOnboardError("");

    try {
      await setDoc(doc(db, "users", pendingGoogleUser.uid), {
        email: pendingGoogleUser.email || "",
        firstName: onboardFirstName.trim(),
        lastName: onboardLastName.trim(),
        phone: onboardPhone.trim(),
        profileImage: pendingGoogleUser.photoURL || "",
        accountType: onboardRole,
        authProvider: "google",
        isNewUser: true,
        createdAt: serverTimestamp(),
      });

      const chosenRole = onboardRole;
      setPendingGoogleUser(null);
      routeByAccountType(chosenRole);
    } catch (err: any) {
      setOnboardError(err?.message || "Could not save your profile.");
    } finally {
      setSavingOnboard(false);
    }
  }

  async function handleSignup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setLoading(true);

    const formData = new FormData(event.currentTarget);

    const phone = formData.get("phone") as string;
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;
    const confirmPassword = formData.get("confirmPassword") as string;
    const accountType = formData.get("accountType") as string;

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }

    if (!accountType) {
      setError("Please select an account type.");
      setLoading(false);
      return;
    }

    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password)
          .catch(async (error) => {
            if (error.code !== "auth/email-already-in-use") throw error;
            const existing = await signInWithEmailAndPassword(auth, email, password);
            if ((await getDoc(doc(db, "users", existing.user.uid))).exists()) throw error;
            return existing;
          });
      const user = credential.user;

      await setDoc(doc(db, "users", user.uid), {
        email: user.email,
        phone: phone,
        accountType: accountType,
        isNewUser: true,
        createdAt: serverTimestamp(),
      });

      await signOut(auth);
      router.push("/signin");
    } catch (error) {
      await signOut(auth).catch(() => {});

      if (error instanceof Error) {
        if (error.message.includes("auth/email-already-in-use")) {
          setError("An account with this email already exists.");
        } else if (error.message.includes("auth/weak-password")) {
          setError("Password must be at least 6 characters.");
        } else if (error.message.includes("auth/invalid-email")) {
          setError("Please enter a valid email address.");
        } else {
          setError("Something went wrong while creating your account.");
        }
      }
    } finally {
      setLoading(false);
    }
  }

  return (
      <main className="min-h-screen bg-white lg:grid lg:grid-cols-[54%_46%]">

        {/* LEFT SIDE */}
        <section className="flex min-h-screen items-center justify-center bg-white px-5 sm:px-8 py-10">
          <div className="w-full max-w-[590px]">

            {/* Heading */}
            <h1 className="text-3xl font-semibold tracking-tight text-[#001F3F] sm:text-4xl">
              Let&apos;s Get Started
            </h1>

            <div className="mt-5 text-center font-medium text-xl sm:text-2xl leading-tight text-black">
              <p>Your Garage,</p>
              <p className="ml-28">Upgraded.</p>
            </div>

            {/* Intro text */}
            <p className="mt-8 text-xs text-black">
              Welcome to MotorMate let&apos;s create your account.
            </p>

            <div className="mt-1 h-px w-full bg-gray-500" />

            {/* FORM */}
            <form
                onSubmit={handleSignup}
                className="mx-auto mt-5 w-full max-w-[370px]"
            >

              {/* Phone */}
              <div className="mb-3">
                <label
                    htmlFor="phone"
                    className="mb-1 block text-xs text-black"
                >
                  Phone Number
                </label>

                <input
                    id="phone"
                    name="phone"
                    type="tel"
                    required
                    className="h-[48px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-black outline-none focus:ring-2 focus:ring-[#001F3F]"
                />
              </div>

              {/* Email */}
              <div className="mb-3">
                <label
                    htmlFor="email"
                    className="mb-1 block text-xs text-black"
                >
                  Email
                </label>

                <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    className="h-[48px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-black outline-none focus:ring-2 focus:ring-[#001F3F]"
                />
              </div>

              {/* Password */}
              <div className="mb-3">
                <label
                    htmlFor="password"
                    className="mb-1 block text-xs text-black"
                >
                  Password
                </label>

                <input
                    id="password"
                    name="password"
                    type="password"
                    required
                    minLength={6}
                    className="h-[48px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-black outline-none focus:ring-2 focus:ring-[#001F3F]"
                />
              </div>

              {/* Confirm Password */}
              <div>
                <label
                    htmlFor="confirmPassword"
                    className="mb-1 block text-xs text-black"
                >
                  Confirm Password
                </label>

                <input
                    id="confirmPassword"
                    name="confirmPassword"
                    type="password"
                    required
                    minLength={6}
                    className="h-[48px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-black outline-none focus:ring-2 focus:ring-[#001F3F]"
                />
              </div>

              {/* Account type */}
              <div className="mt-4">
                <p className="text-sm leading-tight text-black">
                  Are you creating an account as an
                  <br />
                  individual or as a business/mechanic?
                </p>

                <div className="mt-2 flex flex-wrap gap-5 sm:gap-14 text-xs text-black">
                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                        type="radio"
                        name="accountType"
                        value="individual"
                        required
                        className="h-4 w-4"
                    />
                    Individual
                  </label>

                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                        type="radio"
                        name="accountType"
                        value="business"
                        required
                        className="h-4 w-4"
                    />
                    Business
                  </label>
                </div>
              </div>

              {/* Error message */}
              {error && (
                  <p className="mt-3 text-sm text-red-600">
                    {error}
                  </p>
              )}

              {/* Sign Up button */}
              <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="mt-4 h-[54px] w-full rounded-lg bg-[#002C5A] text-base font-semibold text-white transition hover:bg-[#00386f] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Creating Account..." : "Sign Up"}
              </button>

              <button
                  type="button"
                  disabled={loading || googleLoading}
                  onClick={() => void handleGoogleContinue()}
                  className="mt-3 flex h-[54px] w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white text-base font-normal text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <GoogleMark size={20} />
                <span>{googleLoading ? "Connecting to Google..." : "Sign in with Google"}</span>
              </button>
            </form>

            {/* Bottom separator */}
            <div className="mt-11 h-px w-full bg-gray-500" />

            {/* Login */}
            <div className="mt-9 text-center text-sm text-black">
              <p>Already have an account?</p>

              <Link
                  href="/signin"
                  className="underline underline-offset-2"
              >
                Log In
              </Link>
            </div>

          </div>
        </section>

        {/* RIGHT SIDE */}
        <section className="hidden min-h-screen bg-[#001F3F] text-white lg:flex lg:flex-col lg:items-center">

          <div className="mt-14 text-center">
            <h2 className="text-4xl font-normal">
              MotorMate
            </h2>

            <p className="mt-9 text-lg">
              Your car care.
            </p>

            <p className="mt-5 text-lg">
              All in one place.
            </p>

            <div className="mx-auto mt-6 h-px w-[230px] bg-gray-300" />
          </div>

          {/* Benefits */}
          <div className="mt-28 space-y-16">

            <div className="flex items-center gap-8">
              <Check
                  size={48}
                  strokeWidth={1.5}
                  className="shrink-0"
              />

              <p className="text-xl leading-tight">
                Stay Ahead on
                <br />
                Maintenance
              </p>
            </div>

            <div className="flex items-center gap-8">
              <Check
                  size={48}
                  strokeWidth={1.5}
                  className="shrink-0"
              />

              <p className="text-xl">
                Find Tools Nearby
              </p>
            </div>

            <div className="flex items-center gap-8">
              <Check
                  size={48}
                  strokeWidth={1.5}
                  className="shrink-0"
              />

              <p className="text-xl leading-tight">
                Connect with
                <br />
                Trusted Mechanics
              </p>
            </div>

          </div>
        </section>

        {/* FIRST-TIME GOOGLE ROLE & PROFILE GATE */}
        {pendingGoogleUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
              <form
                  onSubmit={handleCompleteGoogleProfile}
                  className="viewport-panel w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
              >
                <h3 className="text-xl font-bold text-[#001F3F]">Complete Your Profile</h3>
                <p className="mt-1 text-sm text-gray-600">
                  Signed in as <strong>{pendingGoogleUser.email}</strong>. Choose your account type and required details to continue.
                </p>

                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-xs font-semibold uppercase text-gray-600">Account Type</p>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <button
                          type="button"
                          onClick={() => setOnboardRole("individual")}
                          className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                              onboardRole === "individual"
                                  ? "border-[#001F3F] bg-[#001F3F] text-white"
                                  : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                          }`}
                      >
                        Personal
                      </button>
                      <button
                          type="button"
                          onClick={() => setOnboardRole("business")}
                          className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                              onboardRole === "business"
                                  ? "border-[#001F3F] bg-[#001F3F] text-white"
                                  : "border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100"
                          }`}
                      >
                        Mechanic Shop
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-600">
                        First Name
                      </label>
                      <input
                          type="text"
                          required
                          value={onboardFirstName}
                          onChange={(e) => setOnboardFirstName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-black outline-none focus:border-[#001F3F]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase text-gray-600">
                        Last Name
                      </label>
                      <input
                          type="text"
                          required
                          value={onboardLastName}
                          onChange={(e) => setOnboardLastName(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-black outline-none focus:border-[#001F3F]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-600">
                      Phone Number
                    </label>
                    <input
                        type="tel"
                        required
                        value={onboardPhone}
                        onChange={(e) => setOnboardPhone(e.target.value)}
                        placeholder="(555) 123-4567"
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm text-black outline-none focus:border-[#001F3F]"
                    />
                  </div>
                </div>

                {onboardError && <p className="mt-3 text-sm text-red-600">{onboardError}</p>}

                <div className="mt-6 flex justify-end gap-3">
                  <button
                      type="button"
                      disabled={savingOnboard}
                      onClick={() => {
                        setPendingGoogleUser(null);
                        void signOut(auth);
                      }}
                      className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700"
                  >
                    Cancel
                  </button>
                  <button
                      type="submit"
                      disabled={savingOnboard}
                      className="rounded-lg bg-[#001F3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#003366] disabled:opacity-60"
                  >
                    {savingOnboard ? "Saving..." : "Continue to Dashboard"}
                  </button>
                </div>
              </form>
            </div>
        )}
      </main>
  );
}
