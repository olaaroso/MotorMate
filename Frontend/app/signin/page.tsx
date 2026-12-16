"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  getRedirectResult,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";

import { auth, db, googleProvider } from "@/lib/firebase";

import { GoogleMark } from "@/components/GoogleMark";


export default function SigninPage() {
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
  // Password reset modal state
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState("");
  const [resetSuccess, setResetSuccess] = useState("");

  function routeByAccountType(accountType?: string) {
    if (accountType === "business") {
      router.push("/mechanic");
    } else {
      router.push("/userDashboard");
    }
  }

  function openGoogleOnboarding(user: User) {
    const parts = (user.displayName || "").trim().split(/\s+/).filter(Boolean);
    setOnboardFirstName(parts[0] || "");
    setOnboardLastName(parts.slice(1).join(" "));
    setOnboardPhone(user.phoneNumber || "");
    setOnboardRole("individual");
    setOnboardError("");
    setPendingGoogleUser(user);
  }

  async function completeAuthenticatedUser(user: User) {
    const userDoc = await getDoc(doc(db, "users", user.uid));
    if (!userDoc.exists()) {
      openGoogleOnboarding(user);
      return;
    }
    const userData = userDoc.data();
    routeByAccountType(userData.accountType);
  }

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
        .then(async (result) => {
          if (!active || !result?.user) return;
          setGoogleLoading(true);
          try {
            await completeAuthenticatedUser(result.user);
          } catch (err: any) {
            if (active) {
              setError(err?.message || "Failed to finish Google sign-in.");
            }
          } finally {
            if (active) setGoogleLoading(false);
          }
        })
        .catch(() => {
          // Ignore when no redirect flow is pending
        });
    return () => {
      active = false;
    };
  }, []);

  async function handleGoogleSignIn() {
    setError("");
    setGoogleLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await completeAuthenticatedUser(result.user);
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

  async function handleSignin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError("");
    setLoading(true);

    const formData = new FormData(event.currentTarget);

    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    try {
      const userCredential = await signInWithEmailAndPassword(
          auth,
          email,
          password
      );

      const user = userCredential.user;
      const userDoc = await getDoc(doc(db, "users", user.uid));

      if (!userDoc.exists()) {
        await signOut(auth);
        setError("Your account exists, but your MotorMate profile was not found.");
        return;
      }

      const userData = userDoc.data();
      routeByAccountType(userData.accountType);
    } catch (error: any) {
      if (
          error.code === "auth/invalid-credential" ||
          error.code === "auth/wrong-password" ||
          error.code === "auth/user-not-found"
      ) {
        setError("Invalid email or password.");
      } else if (error.code === "permission-denied") {
        setError("Logged in, but Firestore permission was denied.");
      } else {
        setError(`Login error: ${error.code || error.message}`);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResetError("");
    setResetSuccess("");
    setResetLoading(true);

    try {
      await sendPasswordResetEmail(auth, resetEmail.trim());
      setResetSuccess("If that email is registered, check your inbox for a password reset link.");
    } catch (error) {
      if ((error as { code?: string }).code === "auth/user-not-found") {
        setResetSuccess("If that email is registered, check your inbox for a password reset link.");
      } else {
        setResetError("Could not send the email. Check the address and try again.");
      }
    } finally {
      setResetLoading(false);
    }
  }

  return (
      <main className="min-h-screen bg-white lg:grid lg:grid-cols-[46%_54%]">
        {/* LEFT SIDE */}
        <section className="hidden min-h-screen bg-[#001F3F] text-white lg:flex lg:flex-col lg:justify-between lg:px-12 lg:py-10">
          <div className="flex justify-center pt-10">
            <Image
                src="/MotorMate_Mascot.png"
                alt="MotorMate mascot"
                width={320}
                height={320}
                className="h-auto w-96 max-w-full"
                priority
            />
          </div>

          <div className="mb-12">
            <h2 className="text-4xl font-medium">
              Track your car&apos;s health.
            </h2>

            <p className="mt-5 max-w-md text-lg leading-relaxed text-gray-200">
              Maintenance alerts, local mechanics,
              <br />
              and a neighborhood tool library.
            </p>
          </div>
        </section>

        {/* RIGHT SIDE */}
        <section className="flex min-h-screen items-center justify-center bg-white px-5 sm:px-8 py-12">
          <div className="w-full max-w-[560px]">
            <h2 className="text-3xl font-semibold tracking-tight text-[#001F3F] sm:text-4xl">
              Welcome Back
            </h2>

            <p className="mt-4 text-lg text-gray-700">
              Log in to your MotorMate account.
            </p>

            <div className="mt-4 h-px w-full bg-gray-400" />

            {/* FORM */}
            <form
                onSubmit={handleSignin}
                className="mx-auto mt-10 w-full max-w-[420px]"
            >
              <div>
                <label htmlFor="email" className="mb-2 block text-sm text-black">
                  Email
                </label>

                <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    className="h-[52px] w-full rounded-lg border border-slate-300 bg-slate-50 px-4 text-black outline-none transition focus:ring-2 focus:ring-[#001F3F]"
                />
              </div>

              <div className="mt-5">
                <label htmlFor="password" className="mb-2 block text-sm text-black">
                  Password
                </label>

                <input
                    id="password"
                    name="password"
                    type="password"
                    required
                    className="h-[52px] w-full rounded-lg border border-slate-300 bg-slate-50 px-4 text-black outline-none transition focus:ring-2 focus:ring-[#001F3F]"
                />

                <div className="mt-2 flex justify-end">
                  <button
                      type="button"
                      onClick={() => {
                        setResetError("");
                        setResetSuccess("");
                        setResetOpen(true);
                      }}
                      className="text-xs font-semibold text-[#001F3F] underline underline-offset-2 hover:text-blue-700"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>

              {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

              <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="mt-8 h-[54px] w-full rounded-lg bg-[#002C5A] text-base font-semibold text-white transition hover:bg-[#00386f] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Logging In..." : "Log In"}
              </button>

              <button
                  type="button"
                  disabled={loading || googleLoading}
                  onClick={() => void handleGoogleSignIn()}
                  className="mt-3 flex h-[54px] w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white text-base font-normal text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <GoogleMark size={20} />
                <span>{googleLoading ? "Connecting to Google..." : "Sign in with Google"}</span>
              </button>
            </form>

            {/* OR */}
            <div className="mx-auto mt-10 flex w-full max-w-[420px] items-center gap-4">
              <div className="h-px flex-1 bg-gray-400" />
              <span className="text-sm text-gray-600">or</span>
              <div className="h-px flex-1 bg-gray-400" />
            </div>

            {/* Signup Link */}
            <div className="mt-8 text-center text-sm text-black">
              <span>New here? </span>
              <Link href="/signup" className="underline underline-offset-2">
                Sign Up
              </Link>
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

        {/* DIRECT PASSWORD RESET MODAL */}
        {resetOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
              <div className="viewport-panel w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
                <h3 className="text-xl font-bold text-[#001F3F]">Reset Password</h3>
                <p className="mt-1 text-sm text-gray-600">
                  Enter your account email to receive a password reset link.
                </p>

                <form onSubmit={handleEmailReset} className="mt-4 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-gray-600">
                      Account Email
                    </label>
                    <input
                        type="email"
                        required
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-base text-black outline-none focus:border-[#001F3F]"
                    />
                  </div>

                  {resetError && <p className="text-sm text-red-600">{resetError}</p>}
                  {resetSuccess && <p className="text-sm font-medium text-green-700">{resetSuccess}</p>}

                  <div className="mt-6 flex justify-end gap-3">
                    <button
                        type="button"
                        onClick={() => setResetOpen(false)}
                        className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700"
                    >
                      Close
                    </button>
                    <button
                        type="submit"
                        disabled={resetLoading}
                        className="rounded-lg bg-[#001F3F] px-5 py-2 text-sm font-semibold text-white hover:bg-[#003366] disabled:opacity-60"
                    >
                      {resetLoading ? "Sending..." : "Send Reset Email"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
        )}
      </main>
  );
}
