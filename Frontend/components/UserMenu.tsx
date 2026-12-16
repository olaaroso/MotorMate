"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarDays,
  Car,
  ChevronDown,
  CircleHelp,
  CreditCard,
  Hammer,
  LogOut,
  MessageSquare,
  Moon,
  ShieldCheck,
  User,
} from "lucide-react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { doc, onSnapshot } from "firebase/firestore";

const FEEDBACK_MAILTO =
    "mailto:arosoj@farmingdale.edu?cc=legakm@farmingdale.edu,artj16@farmingdale.edu,santbj27@farmingdale.edu,willjt6@farmingdale.edu&subject=MotorMate%20Feedback";

const PRECONFIGURED_ADMIN_EMAILS = new Set(
    (process.env.NEXT_PUBLIC_ADMIN_EMAILS || "")
        .split(",")
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean)
);

export default function UserMenu() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("MotorMate User");
  const [email, setEmail] = useState("");
  const [profileImage, setProfileImage] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    let unsubscribeSnapshot: (() => void) | undefined;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (!user) {
        setName("MotorMate User");
        setEmail("");
        setProfileImage("");
        setIsAdmin(false);
        if (unsubscribeSnapshot) unsubscribeSnapshot();
        return;
      }

      const normalizedEmail = (user.email || "").trim().toLowerCase();
      setName(
          user.displayName?.trim() ||
          user.email?.split("@")[0] ||
          "MotorMate User"
      );
      setEmail(user.email || "");
      setProfileImage(user.photoURL || "");
      setIsAdmin(
          Boolean(normalizedEmail && PRECONFIGURED_ADMIN_EMAILS.has(normalizedEmail))
      );

      const userRef = doc(db, "users", user.uid);

      unsubscribeSnapshot = onSnapshot(
          userRef,
          (userSnapshot) => {
            if (userSnapshot.exists()) {
              const data = userSnapshot.data();

              const fName = data.firstName || "";
              const lName = data.lastName || "";
              const fullName = `${fName} ${lName}`.trim();

              if (fullName) {
                setName(fullName);
              }

              const fetchedImage =
                  data.profileImage ||
                  data.profileImageUrl ||
                  data.photoURL ||
                  data.photoUrl ||
                  data.avatar ||
                  data.imageUrl ||
                  "";

              setProfileImage(fetchedImage);

              const docEmail = String(data.email || normalizedEmail || "")
                  .trim()
                  .toLowerCase();
              const hasAdminRole = String(data.role || "").trim().toLowerCase() === "admin";
              const isConfiguredAdmin = Boolean(
                  docEmail && PRECONFIGURED_ADMIN_EMAILS.has(docEmail)
              );
              setIsAdmin(hasAdminRole || isConfiguredAdmin);
            } else {
              setIsAdmin(
                  Boolean(normalizedEmail && PRECONFIGURED_ADMIN_EMAILS.has(normalizedEmail))
              );
            }
          },
          (error) => {
            console.error("Failed to listen to user data:", error);
          }
      );
    });

    return () => {
      unsubscribeAuth();
      if (unsubscribeSnapshot) unsubscribeSnapshot();
    };
  }, []);

  const initials = useMemo(() => {
    const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
    if (!parts.length) return "MM";
    return parts.map((part) => part[0]?.toUpperCase()).join("");
  }, [name]);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setOpen(false);
      router.push("/signin");
    } catch (error) {
      console.error("Logout failed:", error);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
          menuRef.current &&
          !menuRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
      <div ref={menuRef} className="relative">
        <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-label="Open account menu"
            aria-expanded={open}
            className="flex items-center gap-2 rounded-xl p-1.5 pr-2.5 transition hover:bg-white/10"
        >
          {profileImage ? (
              <img
                  src={profileImage}
                  alt={name}
                  className="h-9 w-9 rounded-xl object-cover shadow-sm"
              />
          ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-xs font-bold text-[#001F3F] shadow-sm">
                {initials}
              </div>
          )}

          <ChevronDown
              size={14}
              className={`text-white/60 transition ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
            <div className="portal-menu absolute right-0 z-50 mt-3 w-77.5 rounded-xl border border-slate-200 bg-white shadow-md">
              <div className="flex gap-3 px-4 py-4">
                {profileImage ? (
                    <img
                        src={profileImage}
                        alt={name}
                        className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm"
                    />
                ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#001F3F] text-sm font-bold text-white">
                      {initials}
                    </div>
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900">{name}</p>
                  <p className="mt-0.5 truncate text-sm text-slate-500">
                    {email || "Signed in to MotorMate"}
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-100 py-2">
                <MenuLink href="/account" icon={User} label="Account" onClick={() => setOpen(false)} />
                <MenuLink href="/garage" icon={Car} label="My Garage" onClick={() => setOpen(false)} />
                <MenuLink href="/tooldrop" icon={Hammer} label="ToolDrop" onClick={() => setOpen(false)} />
                <MenuLink href="/rentals" icon={CalendarDays} label="My Rentals" onClick={() => setOpen(false)} />
                <MenuLink href="/payments" icon={CreditCard} label="Payment & Receipts" onClick={() => setOpen(false)} />
              </div>

              <div className="border-t border-slate-100 py-2">
                <MenuLink href="/notifications" icon={Bell} label="Notifications" onClick={() => setOpen(false)} />
                <MenuLink href="/appearance" icon={Moon} label="Appearance" onClick={() => setOpen(false)} />
              </div>

              <div className="border-t border-slate-100 py-2">
                {isAdmin ? (
                    <MenuLink
                        href="/admin"
                        icon={ShieldCheck}
                        label="Admin console"
                        onClick={() => setOpen(false)}
                    />
                ) : (
                    <>
                      <MenuLink
                          href="/help"
                          icon={CircleHelp}
                          label="Help & FAQ"
                          onClick={() => setOpen(false)}
                      />
                      <a
                          href={FEEDBACK_MAILTO}
                          onClick={() => setOpen(false)}
                          className="mx-2 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
                      >
                        <MessageSquare size={18} className="text-slate-500" />
                        <span>Send Feedback</span>
                      </a>
                    </>
                )}
              </div>

              <div className="border-t border-slate-100 p-2">
                <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-600 transition hover:bg-red-50"
                >
                  <LogOut size={18} />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
        )}
      </div>
  );
}

type MenuLinkProps = {
  href: string;
  icon: React.ElementType;
  label: string;
  onClick?: () => void;
};

function MenuLink({ href, icon: Icon, label, onClick }: MenuLinkProps) {
  return (
      <Link
          href={href}
          onClick={onClick}
          className="mx-2 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-950"
      >
        <Icon size={18} className="text-slate-500" />
        <span>{label}</span>
      </Link>
  );
}
