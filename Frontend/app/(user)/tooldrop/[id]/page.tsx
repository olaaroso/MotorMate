"use client";

import { authenticatedFetch } from "@/lib/authenticatedFetch";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import ToolReviews from "@/components/ToolReviews";
import { useParams } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  DollarSign,
  Loader2,
  Lock,
  MapPin,
  Package,
  ShieldCheck,
  Tag,
  ToolCase,
  UserRound,
  X,
} from "lucide-react";

import { auth, db } from "@/lib/firebase";
import type { SavedPaymentMethod } from "@/app/(user)/payments/page";

type ToolListing = {
  id: string;
  owner_id: string;
  seller_name: string;
  item_name: string;
  category: string;
  condition: string;
  price: number;
  deposit: number;
  location: string;
  zip_code?: string;
  availability: string;
  description?: string;
  specifications?: string;
  photo_urls?: string[];
};

type ReservedRange = {
  request_id: string;
  start_date: string;
  end_date: string;
};

type RenterProfile = {
  firstName: string;
  lastName: string;
  city: string;
  state: string;
  zipCode: string;
};

function getTodayString() {
  const now = new Date();
  const timezoneOffset = now.getTimezoneOffset() * 60 * 1000;
  return new Date(now.getTime() - timezoneOffset).toISOString().split("T")[0];
}

function toIsoDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(iso: string) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function calculateRentalDays(startDate: string, endDate: string) {
  if (!startDate || !endDate) return 0;
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const start = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  if (end < start) return 0;
  const difference = end.getTime() - start.getTime();
  return Math.floor(difference / (1000 * 60 * 60 * 24)) + 1;
}

function rangesOverlap(startA: string, endA: string, startB: string, endB: string) {
  return startA <= endB && endA >= startB;
}

function getCalendarDays(monthDate: Date) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const start = new Date(year, month, 1 - firstDay.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
}

function detectCardBrand(digits: string) {
  if (digits.startsWith("4")) return "Visa";
  if (/^5[1-5]/.test(digits) || /^2[2-7]/.test(digits)) return "Mastercard";
  if (/^3[47]/.test(digits)) return "Amex";
  if (/^6(?:011|5)/.test(digits)) return "Discover";
  return "Card";
}

function formatCardNumber(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, "$1 ");
}

function formatExpiry(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export default function ToolDetailsPage() {
  const params = useParams();
  const listingId = params.id as string;

  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

  const [tool, setTool] = useState<ToolListing | null>(null);
  const [reservedRanges, setReservedRanges] = useState<ReservedRange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedPhoto, setSelectedPhoto] = useState(0);

  const [currentUserId, setCurrentUserId] = useState("");
  const [renterProfile, setRenterProfile] = useState<RenterProfile | null>(null);
  const [savedMethods, setSavedMethods] = useState<SavedPaymentMethod[]>([]);
  const [authLoading, setAuthLoading] = useState(true);

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const [requestLoading, setRequestLoading] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [requestSuccess, setRequestSuccess] = useState(false);
  const [authRef, setAuthRef] = useState("");

  // Checkout Modal State (always starts blank)
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedMethodId, setSelectedMethodId] = useState<string>("new");
  const [cardholderName, setCardholderName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const [billingStreet, setBillingStreet] = useState("");
  const [billingCity, setBillingCity] = useState("");
  const [billingState, setBillingState] = useState("");
  const [billingZip, setBillingZip] = useState("");
  const [saveCardForFuture, setSaveCardForFuture] = useState(true);
  const [authorizedTerms, setAuthorizedTerms] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");

  const today = getTodayString();

  const currentMonth = useMemo(() => {
    const [year, month] = today.split("-").map(Number);
    return new Date(year, month - 1, 1);
  }, [today]);

  const [calendarMonth, setCalendarMonth] = useState(currentMonth);

  const loadTool = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await fetch(`${apiUrl}/api/diy/listings/${listingId}`);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || "Unable to load this tool.");
      }

      setTool(data.listing);
      setReservedRanges(data.reserved_ranges || []);
    } catch (loadError) {
      console.error("Failed to load tool:", loadError);
      setError(
          loadError instanceof Error ? loadError.message : "Unable to load this tool."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (listingId) {
      loadTool();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, listingId]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setCurrentUserId("");
        setRenterProfile(null);
        setSavedMethods([]);
        setAuthLoading(false);
        return;
      }

      try {
        setAuthLoading(true);
        setCurrentUserId(user.uid);

        const userRef = doc(db, "users", user.uid);
        const snapshot = await getDoc(userRef);

        if (snapshot.exists()) {
          const data = snapshot.data();
          setRenterProfile({
            firstName: data.firstName || "",
            lastName: data.lastName || "",
            city: data.city || "",
            state: data.state || "",
            zipCode: data.zipCode || "",
          });

          const methods: SavedPaymentMethod[] = Array.isArray(data.paymentMethods)
              ? data.paymentMethods
              : [];
          setSavedMethods(methods);
          const def = methods.find((m) => m.isDefault) || methods[0];
          setSelectedMethodId(def ? def.id : "new");
        } else {
          setRenterProfile({
            firstName: "",
            lastName: "",
            city: "",
            state: "",
            zipCode: "",
          });
          setSavedMethods([]);
          setSelectedMethodId("new");
        }
      } catch (profileError) {
        console.error("Failed to load renter profile:", profileError);
        setRenterProfile({
          firstName: "",
          lastName: "",
          city: "",
          state: "",
          zipCode: "",
        });
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const isDateReserved = (iso: string) =>
      reservedRanges.some((range) => iso >= range.start_date && iso <= range.end_date);

  const rangeHitsReservation = (start: string, end: string) =>
      reservedRanges.some((range) =>
          rangesOverlap(start, end, range.start_date, range.end_date)
      );

  const handleCalendarDateClick = (iso: string) => {
    setRequestError("");
    setRequestSuccess(false);

    if (iso < today || isDateReserved(iso)) return;

    if (!startDate || endDate) {
      setStartDate(iso);
      setEndDate("");
      return;
    }

    if (iso < startDate) {
      setStartDate(iso);
      setEndDate("");
      return;
    }

    if (rangeHitsReservation(startDate, iso)) {
      setRequestError(
          "That date range crosses reserved dates. Choose an end date before the blocked dates, or clear the dates and choose a later start."
      );
      return;
    }

    setEndDate(iso);
  };

  const rentalDays = useMemo(
      () => calculateRentalDays(startDate, endDate),
      [startDate, endDate]
  );

  const rentalPrice = useMemo(() => {
    if (!tool) return 0;
    return rentalDays * Number(tool.price);
  }, [rentalDays, tool]);

  const totalWithDeposit = useMemo(() => {
    if (!tool) return 0;
    return rentalPrice + Number(tool.deposit || 0);
  }, [rentalPrice, tool]);

  const isOwnTool = !!tool && !!currentUserId && tool.owner_id === currentUserId;

  const renterName = renterProfile
      ? `${renterProfile.firstName} ${renterProfile.lastName}`.trim()
      : "";

  const renterProfileComplete =
      !!renterProfile?.firstName.trim() &&
      !!renterProfile?.lastName.trim() &&
      !!renterProfile?.city.trim() &&
      !!renterProfile?.state.trim() &&
      !!renterProfile?.zipCode.trim();

  const monthDays = useMemo(() => getCalendarDays(calendarMonth), [calendarMonth]);

  const previousMonthDisabled =
      calendarMonth.getFullYear() === currentMonth.getFullYear() &&
      calendarMonth.getMonth() === currentMonth.getMonth();

  const openCheckoutModal = async () => {
    setRequestError("");
    if (!tool) return;

    const user = auth.currentUser;
    if (!user) {
      setRequestError("You must be signed in to request a rental.");
      return;
    }
    if (isOwnTool) {
      setRequestError("You cannot request to rent your own tool.");
      return;
    }
    if (!renterProfileComplete) {
      setRequestError(
          "Complete your first name, last name, city, state, and ZIP code in Account Settings before requesting a rental."
      );
      return;
    }
    if (!startDate || !endDate) {
      setRequestError("Choose a start and end date on the availability calendar.");
      return;
    }
    if (rangeHitsReservation(startDate, endDate)) {
      setRequestError(
          "Those dates are no longer available. The calendar has been refreshed."
      );
      await loadTool();
      setStartDate("");
      setEndDate("");
      return;
    }

    setCardholderName("");
    setCardNumber("");
    setExpiry("");
    setCvv("");
    setBillingStreet("");
    setBillingCity("");
    setBillingState("");
    setBillingZip("");
    setAuthorizedTerms(false);
    setCheckoutError("");
    const def = savedMethods.find((m) => m.isDefault) || savedMethods[0];
    setSelectedMethodId(def ? def.id : "new");
    setCheckoutOpen(true);
  };

  const handleConfirmCheckout = async (event: FormEvent) => {
    event.preventDefault();
    setCheckoutError("");

    if (!tool) return;
    const user = auth.currentUser;
    if (!user) {
      setCheckoutError("You must be signed in to complete checkout.");
      return;
    }

    let cardBrand = "Card";
    let cardLast4 = "";
    let holder = "";
    let fullBillingAddress = "";

    const existingCard =
        selectedMethodId !== "new"
            ? savedMethods.find((m) => m.id === selectedMethodId)
            : undefined;

    if (existingCard) {
      cardBrand = existingCard.brand;
      cardLast4 = existingCard.last4;
      holder = existingCard.cardholderName;
      fullBillingAddress = `${existingCard.billingStreet}, ${existingCard.billingCity}, ${existingCard.billingState} ${existingCard.billingZip}`;
    } else {
      const digits = cardNumber.replace(/\D/g, "");
      if (digits.length < 13 || digits.length > 16) {
        setCheckoutError("Enter a valid 13–16 digit card number.");
        return;
      }
      if (!/^\d{2}\/\d{2}$/.test(expiry)) {
        setCheckoutError("Enter a valid expiration date (MM/YY).");
        return;
      }
      if (!/^\d{3,4}$/.test(cvv)) {
        setCheckoutError("Enter a valid 3- or 4-digit security code.");
        return;
      }
      if (
          !cardholderName.trim() ||
          !billingStreet.trim() ||
          !billingCity.trim() ||
          !/^[A-Za-z]{2}$/.test(billingState.trim()) ||
          !/^\d{5}$/.test(billingZip.trim())
      ) {
        setCheckoutError(
            "Please fill in the cardholder name and complete billing address."
        );
        return;
      }

      cardBrand = detectCardBrand(digits);
      cardLast4 = digits.slice(-4);
      holder = cardholderName.trim();
      fullBillingAddress = `${billingStreet.trim()}, ${billingCity.trim()}, ${billingState
          .trim()
          .toUpperCase()} ${billingZip.trim()}`;
    }

    if (!authorizedTerms) {
      setCheckoutError(
          "Please check the authorization box to place the hold."
      );
      return;
    }

    try {
      setRequestLoading(true);

      if (!existingCard && saveCardForFuture) {
        const newSaved: SavedPaymentMethod = {
          id: `pm_${Date.now()}`,
          cardholderName: holder,
          brand: cardBrand,
          last4: cardLast4,
          expiry,
          billingStreet: billingStreet.trim(),
          billingCity: billingCity.trim(),
          billingState: billingState.trim().toUpperCase(),
          billingZip: billingZip.trim(),
          isDefault: savedMethods.length === 0,
        };
        const updatedMethods = [...savedMethods, newSaved];
        await setDoc(
            doc(db, "users", user.uid),
            { paymentMethods: updatedMethods },
            { merge: true }
        ).catch(() => {});
        setSavedMethods(updatedMethods);
      }

      const response = await authenticatedFetch(
          `${apiUrl}/api/diy/rental-requests`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              listing_id: tool.id,
              renter_id: user.uid,
              renter_name: renterName,
              start_date: startDate,
              end_date: endDate,
              card_last4: cardLast4,
              card_brand: cardBrand,
              cardholder_name: holder,
              billing_address: fullBillingAddress,
            }),
          }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        await loadTool();
        throw new Error(data.detail || "Unable to submit rental request.");
      }

      setAuthRef(data.request?.authorization_ref || "");
      setCheckoutOpen(false);
      setRequestSuccess(true);
    } catch (submitError) {
      console.error("Rental checkout failed:", submitError);
      setCheckoutError(
          submitError instanceof Error
              ? submitError.message
              : "Unable to submit rental request."
      );
    } finally {
      setRequestLoading(false);
    }
  };

  if (loading) {
    return (
        <div className="mx-auto flex min-h-[500px] max-w-7xl items-center justify-center p-8">
          <Loader2 size={28} className="animate-spin text-gray-400" />
          <span className="ml-3 text-gray-500">Loading tool...</span>
        </div>
    );
  }

  if (error || !tool) {
    return (
        <div className="mx-auto max-w-4xl p-8">
          <Link
              href="/tooldrop"
              className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-[#001F3F]"
          >
            <ArrowLeft size={17} />
            Back to ToolDrop
          </Link>

          <div className="mt-8 rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
            <h1 className="text-xl font-bold text-red-800">Tool unavailable</h1>
            <p className="mt-2 text-sm text-red-700">
              {error || "This listing could not be found."}
            </p>
          </div>
        </div>
    );
  }

  const photos = tool.photo_urls || [];
  const activePhoto = photos[selectedPhoto];

  return (
      <div className="mx-auto max-w-7xl p-8">
        <Link
            href="/tooldrop"
            className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 transition hover:text-[#001F3F]"
        >
          <ArrowLeft size={17} />
          Back to ToolDrop
        </Link>

        <div className="mt-6 grid gap-8 lg:grid-cols-[1.5fr_0.9fr]">
          <div className="space-y-6">
            <section className="rounded-2xl border bg-white p-5 shadow-sm">
              <div className="flex h-[420px] items-center justify-center overflow-hidden rounded-xl bg-gray-100">
                {activePhoto ? (
                    <img
                        src={activePhoto}
                        alt={tool.item_name}
                        className="h-full w-full object-cover"
                    />
                ) : (
                    <ToolCase size={80} className="text-gray-300" />
                )}
              </div>

              {photos.length > 1 && (
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    {photos.map((photo, index) => (
                        <button
                            key={photo}
                            type="button"
                            onClick={() => setSelectedPhoto(index)}
                            className={`overflow-hidden rounded-xl border-2 ${
                                selectedPhoto === index
                                    ? "border-[#001F3F]"
                                    : "border-transparent"
                            }`}
                        >
                          <img
                              src={photo}
                              alt={`${tool.item_name} photo ${index + 1}`}
                              className="h-24 w-full object-cover"
                          />
                        </button>
                    ))}
                  </div>
              )}
            </section>

            <section className="rounded-2xl border bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-start md:justify-between">
                <div>
                <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#001F3F]">
                  {tool.category}
                </span>

                  <h1 className="mt-3 text-3xl font-bold text-[#001F3F]">
                    {tool.item_name}
                  </h1>

                  <div className="mt-3 flex flex-wrap gap-4 text-sm text-gray-500">
                  <span className="flex items-center gap-2">
                    <Tag size={16} />
                    {tool.condition} condition
                  </span>

                    <span className="flex items-center gap-2">
                    <MapPin size={16} />
                      {tool.location}
                  </span>
                  </div>
                </div>

                <div className="rounded-xl bg-gray-50 px-5 py-4 text-right">
                  <p className="text-3xl font-bold text-[#001F3F]">${tool.price}</p>
                  <p className="text-sm text-gray-500">per day</p>
                </div>
              </div>

              <div className="mt-6">
                <h2 className="text-lg font-bold text-[#001F3F]">Description</h2>
                <p className="mt-3 whitespace-pre-line leading-7 text-gray-600">
                  {tool.description || "No description provided."}
                </p>
              </div>

              <div className="mt-7">
                <h2 className="text-lg font-bold text-[#001F3F]">Specifications</h2>
                <p className="mt-3 whitespace-pre-line leading-7 text-gray-600">
                  {tool.specifications || "No specifications provided."}
                </p>
              </div>
            </section>

            <section className="rounded-2xl border bg-white p-6 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#001F3F] text-white">
                  <UserRound size={22} />
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                    Listed By
                  </p>
                  <p className="mt-1 font-bold text-[#001F3F]">{tool.seller_name}</p>
                </div>
              </div>
            </section>
          </div>

          <aside>
            <section className="sticky top-8 rounded-2xl border bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-[#001F3F]">Rent This Tool</h2>

              <p className="mt-2 text-sm text-gray-500">
                Reserved dates are blocked. Choose only the dates that are still available.
              </p>

              {!authLoading && isOwnTool && (
                  <div className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4">
                    <p className="font-semibold text-[#001F3F]">This is your tool</p>
                    <p className="mt-1 text-sm text-gray-600">
                      You can view the availability calendar, but you cannot request to rent your own tool.
                    </p>
                    <Link
                        href="/myTools"
                        className="mt-3 inline-block text-sm font-semibold text-blue-700 hover:underline"
                    >
                      Manage Tool Inventory
                    </Link>
                  </div>
              )}

              {requestSuccess && (
                  <div className="mt-5 flex gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-green-800">
                    <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        Authorization hold placed &amp; request sent.
                      </p>
                      <p className="mt-1 text-sm">
                        {authRef ? `Ref ${authRef} · ` : ""}The owner can now review your request.
                      </p>
                      <Link
                          href="/rentals"
                          className="mt-2 inline-block text-sm font-semibold underline"
                      >
                        View My Rentals
                      </Link>
                    </div>
                  </div>
              )}

              {requestError && (
                  <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                    {requestError}
                    {!renterProfileComplete && !isOwnTool && (
                        <div className="mt-3">
                          <Link href="/account" className="font-semibold underline">
                            Open Account Settings
                          </Link>
                        </div>
                    )}
                  </div>
              )}

              {!isOwnTool && (
                  <div className="mt-6 rounded-2xl border p-4">
                    <div className="flex items-center justify-between">
                      <button
                          type="button"
                          disabled={previousMonthDisabled}
                          onClick={() =>
                              setCalendarMonth(
                                  new Date(
                                      calendarMonth.getFullYear(),
                                      calendarMonth.getMonth() - 1,
                                      1
                                  )
                              )
                          }
                          className="rounded-lg border p-2 text-gray-600 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <ChevronLeft size={17} />
                      </button>

                      <div className="text-center">
                        <p className="font-bold text-[#001F3F]">
                          {calendarMonth.toLocaleDateString(undefined, {
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-gray-400">
                          Choose start, then end date
                        </p>
                      </div>

                      <button
                          type="button"
                          onClick={() =>
                              setCalendarMonth(
                                  new Date(
                                      calendarMonth.getFullYear(),
                                      calendarMonth.getMonth() + 1,
                                      1
                                  )
                              )
                          }
                          className="rounded-lg border p-2 text-gray-600 transition hover:bg-gray-50"
                      >
                        <ChevronRight size={17} />
                      </button>
                    </div>

                    <div className="mt-4 grid grid-cols-7 text-center text-xs font-semibold text-gray-400">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                          <div key={day} className="py-2">
                            {day}
                          </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                      {monthDays.map((day) => {
                        const iso = toIsoDate(day);
                        const sameMonth = day.getMonth() === calendarMonth.getMonth();
                        const reserved = isDateReserved(iso);
                        const past = iso < today;
                        const selected =
                            !!startDate &&
                            !!endDate &&
                            iso >= startDate &&
                            iso <= endDate;
                        const selectedStart = iso === startDate;
                        const selectedEnd = iso === endDate;
                        const crossesBlockedRange =
                            !!startDate &&
                            !endDate &&
                            iso > startDate &&
                            rangeHitsReservation(startDate, iso);
                        const disabled =
                            !sameMonth ||
                            past ||
                            reserved ||
                            crossesBlockedRange ||
                            requestSuccess;

                        return (
                            <button
                                key={iso}
                                type="button"
                                disabled={disabled}
                                title={
                                  reserved
                                      ? "Reserved"
                                      : crossesBlockedRange
                                          ? "This end date would cross reserved dates"
                                          : undefined
                                }
                                onClick={() => handleCalendarDateClick(iso)}
                                className={[
                                  "aspect-square rounded-lg text-sm transition",
                                  !sameMonth ? "text-transparent" : "",
                                  reserved
                                      ? "cursor-not-allowed bg-red-50 font-semibold text-red-400 line-through"
                                      : "",
                                  past && sameMonth ? "cursor-not-allowed text-gray-300" : "",
                                  crossesBlockedRange && sameMonth && !reserved
                                      ? "cursor-not-allowed bg-gray-50 text-gray-300"
                                      : "",
                                  selected && !selectedStart && !selectedEnd
                                      ? "bg-blue-50 text-[#001F3F]"
                                      : "",
                                  selectedStart || selectedEnd
                                      ? "bg-[#001F3F] font-bold text-white"
                                      : "",
                                  !disabled && !selected && !selectedStart && !selectedEnd
                                      ? "hover:bg-blue-50"
                                      : "",
                                ].join(" ")}
                            >
                              {sameMonth ? day.getDate() : ""}
                            </button>
                        );
                      })}
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3 text-xs">
                  <span className="flex items-center gap-2 text-gray-500">
                    <span className="h-3 w-3 rounded-sm bg-red-100" />
                    Reserved
                  </span>
                      <span className="flex items-center gap-2 text-gray-500">
                    <span className="h-3 w-3 rounded-sm bg-[#001F3F]" />
                    Selected
                  </span>
                    </div>

                    {reservedRanges.length > 0 && (
                        <div className="mt-4 border-t pt-4">
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                            Reserved Dates
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {reservedRanges.map((range) => (
                                <span
                                    key={range.request_id}
                                    className="rounded-full bg-red-50 px-3 py-1 text-xs font-medium text-red-600"
                                >
                          {formatDate(range.start_date)} – {formatDate(range.end_date)}
                        </span>
                            ))}
                          </div>
                        </div>
                    )}

                    {(startDate || endDate) && (
                        <div className="mt-4 rounded-xl bg-gray-50 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                                Selected Dates
                              </p>
                              <p className="mt-1 text-sm font-semibold text-gray-800">
                                {startDate ? formatDate(startDate) : "Select start"} →{" "}
                                {endDate ? formatDate(endDate) : "Select end"}
                              </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                  setStartDate("");
                                  setEndDate("");
                                  setRequestError("");
                                }}
                                className="text-xs font-semibold text-red-600 hover:underline"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                    )}
                  </div>
              )}

              <div className="mt-6 space-y-3">
                <div className="flex items-center justify-between rounded-xl bg-gray-50 p-4">
                  <div className="flex items-center gap-3">
                    <DollarSign size={18} className="text-[#001F3F]" />
                    <span className="text-sm text-gray-600">Daily Rate</span>
                  </div>
                  <span className="font-bold text-gray-900">${tool.price}</span>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-gray-50 p-4">
                  <div className="flex items-center gap-3">
                    <ShieldCheck size={18} className="text-[#001F3F]" />
                    <span className="text-sm text-gray-600">Security Deposit</span>
                  </div>
                  <span className="font-bold text-gray-900">${tool.deposit || 0}</span>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-gray-50 p-4">
                  <div className="flex items-center gap-3">
                    <Package size={18} className="text-[#001F3F]" />
                    <span className="text-sm text-gray-600">Listing Status</span>
                  </div>
                  <span className="font-semibold capitalize text-green-700">
                  {tool.availability}
                </span>
                </div>
              </div>

              {!isOwnTool && rentalDays > 0 && (
                  <div className="mt-6 rounded-xl border border-gray-200 p-4">
                    <h3 className="font-bold text-[#001F3F]">Rental Summary</h3>
                    <div className="mt-4 space-y-3 text-sm">
                      <div className="flex justify-between text-gray-600">
                    <span>
                      ${tool.price} × {rentalDays} {rentalDays === 1 ? "day" : "days"}
                    </span>
                        <span>${rentalPrice.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between text-gray-600">
                        <span>Security Deposit</span>
                        <span>${Number(tool.deposit || 0).toFixed(2)}</span>
                      </div>
                      <div className="border-t pt-3">
                        <div className="flex justify-between">
                          <span className="font-bold text-gray-900">Total Hold</span>
                          <span className="text-lg font-bold text-[#001F3F]">
                        ${totalWithDeposit.toFixed(2)}
                      </span>
                        </div>
                      </div>
                    </div>
                  </div>
              )}

              {!isOwnTool && (
                  <button
                      type="button"
                      onClick={openCheckoutModal}
                      disabled={
                          authLoading ||
                          requestLoading ||
                          requestSuccess ||
                          !startDate ||
                          !endDate
                      }
                      className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#001F3F] py-3.5 font-semibold text-white transition hover:bg-[#003366] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {requestSuccess ? (
                        <>
                          <CheckCircle2 size={18} />
                          Request Sent
                        </>
                    ) : (
                        <>
                          <CalendarDays size={18} />
                          Request Rental
                        </>
                    )}
                  </button>
              )}

              {!isOwnTool && !requestSuccess && (
                  <p className="mt-3 text-center text-xs text-gray-400">
                    Review charges and place an authorization hold in the next step.
                  </p>
              )}
            </section>
          </aside>
        </div>

        <ToolReviews listingId={listingId} />

        {/* RENTAL CHECKOUT MODAL (HORIZONTAL TWO-COLUMN RECTANGLE) */}
        {checkoutOpen && (
            <div
                onClick={() => !requestLoading && setCheckoutOpen(false)}
                style={{ zIndex: 100 }}
                className="fixed inset-0 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
            >
              <div
                  onClick={(e) => e.stopPropagation()}
                  style={{ maxWidth: "1060px", maxHeight: "88vh" }}
                  className="flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
              >
                {/* Compact Header */}
                <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-3.5">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                      Rental Checkout
                    </p>
                    <h2 className="text-lg font-bold text-[#001F3F]">
                      Authorize Rental Hold
                    </h2>
                  </div>
                  <button
                      type="button"
                      disabled={requestLoading}
                      onClick={() => setCheckoutOpen(false)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                      aria-label="Close checkout"
                  >
                    <X size={20} />
                  </button>
                </div>

                <form
                    onSubmit={handleConfirmCheckout}
                    className="flex min-h-0 flex-1 flex-col overflow-y-auto"
                >
                  <div className="grid flex-1 grid-cols-1 gap-6 p-6 md:grid-cols-12">
                    {/* LEFT COLUMN: Tool Summary, Hold Breakdown & Authorization */}
                    <div className="flex flex-col justify-between gap-4 md:col-span-5">
                      <div className="space-y-4">
                        {/* Tool Info */}
                        <div className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                          {activePhoto ? (
                              <img
                                  src={activePhoto}
                                  alt={tool.item_name}
                                  className="h-14 w-14 shrink-0 rounded-lg object-cover"
                              />
                          ) : (
                              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-slate-200/70 text-slate-400">
                                <ToolCase size={22} />
                              </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-bold text-[#001F3F]">
                              {tool.item_name}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              Owner: {tool.seller_name}
                            </p>
                            <p className="mt-1 text-xs font-semibold text-slate-700">
                              {formatDate(startDate)} – {formatDate(endDate)}
                            </p>
                          </div>
                        </div>

                        {/* Hold Breakdown */}
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                          <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                            Hold Breakdown
                          </p>
                          <div className="flex justify-between text-slate-600">
                        <span>
                          Rental (${tool.price} × {rentalDays}{" "}
                          {rentalDays === 1 ? "day" : "days"})
                        </span>
                            <span className="font-medium text-slate-900">
                          ${rentalPrice.toFixed(2)}
                        </span>
                          </div>
                          <div className="mt-2 flex justify-between text-slate-600">
                            <span>Refundable Security Deposit</span>
                            <span className="font-medium text-slate-900">
                          ${Number(tool.deposit || 0).toFixed(2)}
                        </span>
                          </div>
                          <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-[#001F3F]">
                            <span>Total Authorization Hold</span>
                            <span>${totalWithDeposit.toFixed(2)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Authorization Checkbox */}
                      <label className="flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-5 py-3.5 text-xs leading-relaxed text-slate-700">
                        <input
                            type="checkbox"
                            checked={authorizedTerms}
                            onChange={(e) => setAuthorizedTerms(e.target.checked)}
                            className="h-4 w-4 shrink-0 cursor-pointer accent-[#001F3F]"
                        />
                        <span>
                        I authorize a hold of{" "}
                          <strong>${totalWithDeposit.toFixed(2)}</strong>. The rental fee is
                           captured upon owner approval, and the refundable deposit is released
                           once the tool is returned in good condition.
                      </span>
                      </label>
                    </div>

                    {/* RIGHT COLUMN: Payment Method, Billing Address & Action Buttons */}
                    <div className="flex flex-col justify-between gap-4 md:col-span-7">
                      <div>
                        <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                        <CreditCard size={14} className="text-[#001F3F]" />
                        Payment Method
                      </span>
                          <Link
                              href="/payments"
                              className="text-xs font-semibold text-blue-600 hover:underline"
                          >
                            Manage Payment Methods
                          </Link>
                        </div>

                        {savedMethods.length > 0 && (
                            <div className="mt-2.5 grid grid-cols-2 gap-2">
                              {savedMethods.map((method) => (
                                  <label
                                      key={method.id}
                                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-2.5 text-xs transition ${
                                          selectedMethodId === method.id
                                              ? "border-[#001F3F] bg-blue-50/40"
                                              : "border-slate-200 hover:bg-slate-50"
                                      }`}
                                  >
                                    <div className="flex items-center gap-2">
                                      <input
                                          type="radio"
                                          name="paymentMethod"
                                          checked={selectedMethodId === method.id}
                                          onChange={() => setSelectedMethodId(method.id)}
                                          className="accent-[#001F3F]"
                                      />
                                      <div>
                                        <p className="font-semibold text-slate-900">
                                          {method.brand} •••• {method.last4}
                                        </p>
                                        <p className="text-[11px] text-slate-500">
                                          Exp {method.expiry}
                                        </p>
                                      </div>
                                    </div>
                                  </label>
                              ))}

                              <label
                                  className={`flex cursor-pointer items-center gap-2 rounded-xl border p-2.5 text-xs transition ${
                                      selectedMethodId === "new"
                                          ? "border-[#001F3F] bg-blue-50/40"
                                          : "border-slate-200 hover:bg-slate-50"
                                  }`}
                              >
                                <input
                                    type="radio"
                                    name="paymentMethod"
                                    checked={selectedMethodId === "new"}
                                    onChange={() => setSelectedMethodId("new")}
                                    className="accent-[#001F3F]"
                                />
                                <span className="font-semibold text-[#001F3F]">
                            Use a new card
                          </span>
                              </label>
                            </div>
                        )}

                        {selectedMethodId === "new" && (
                            <div className="mt-2.5 space-y-3 rounded-xl border border-slate-200 p-4">
                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Cardholder Name
                                  </label>
                                  <input
                                      type="text"
                                      required
                                      value={cardholderName}
                                      onChange={(e) => setCardholderName(e.target.value)}
                                      placeholder="Name on card"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>

                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Card Number
                                  </label>
                                  <input
                                      type="text"
                                      inputMode="numeric"
                                      required
                                      value={cardNumber}
                                      onChange={(e) =>
                                          setCardNumber(formatCardNumber(e.target.value))
                                      }
                                      placeholder="0000 0000 0000 0000"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    Expiration (MM/YY)
                                  </label>
                                  <input
                                      type="text"
                                      inputMode="numeric"
                                      required
                                      value={expiry}
                                      onChange={(e) =>
                                          setExpiry(formatExpiry(e.target.value))
                                      }
                                      placeholder="MM/YY"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    CVV
                                  </label>
                                  <input
                                      type="password"
                                      inputMode="numeric"
                                      maxLength={4}
                                      required
                                      value={cvv}
                                      onChange={(e) =>
                                          setCvv(
                                              e.target.value.replace(/\D/g, "").slice(0, 4)
                                          )
                                      }
                                      placeholder="•••"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                  Billing Street Address
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={billingStreet}
                                    onChange={(e) => setBillingStreet(e.target.value)}
                                    placeholder="123 Main St"
                                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                />
                              </div>

                              <div className="grid grid-cols-3 gap-3">
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    City
                                  </label>
                                  <input
                                      type="text"
                                      required
                                      value={billingCity}
                                      onChange={(e) => setBillingCity(e.target.value)}
                                      placeholder="City"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    State
                                  </label>
                                  <input
                                      type="text"
                                      maxLength={2}
                                      required
                                      value={billingState}
                                      onChange={(e) =>
                                          setBillingState(
                                              e.target.value
                                                  .replace(/[^A-Za-z]/g, "")
                                                  .slice(0, 2)
                                                  .toUpperCase()
                                          )
                                      }
                                      placeholder="NY"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                                    ZIP
                                  </label>
                                  <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={5}
                                      required
                                      value={billingZip}
                                      onChange={(e) =>
                                          setBillingZip(
                                              e.target.value.replace(/\D/g, "").slice(0, 5)
                                          )
                                      }
                                      placeholder="11735"
                                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#001F3F]"
                                  />
                                </div>
                              </div>

                              <label className="flex items-center gap-2 pt-0.5 text-xs font-medium text-slate-600">
                                <input
                                    type="checkbox"
                                    checked={saveCardForFuture}
                                    onChange={(e) =>
                                        setSaveCardForFuture(e.target.checked)
                                    }
                                    className="h-4 w-4 accent-[#001F3F]"
                                />
                                Save this card to my Payment Methods for future rentals
                              </label>
                            </div>
                        )}
                      </div>

                      {checkoutError && (
                          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
                            {checkoutError}
                          </div>
                      )}

                      {/* Action Buttons aligned bottom-right of the right panel */}
                      <div className="flex items-center justify-end gap-3 pt-1">
                        <button
                            type="button"
                            disabled={requestLoading}
                            onClick={() => setCheckoutOpen(false)}
                            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={requestLoading}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#001F3F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#003366] disabled:opacity-50"
                        >
                          {requestLoading ? (
                              <>
                                <Loader2 size={16} className="animate-spin" />
                                Authorizing...
                              </>
                          ) : (
                              <>
                                <Lock size={15} />
                                Authorize Hold &amp; Send Request
                              </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              </div>
            </div>
        )}
      </div>
  );
}