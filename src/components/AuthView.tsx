import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  MailCheck,
  Shield,
  Smartphone,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  apiForgotPassword,
  apiLogin,
  apiRequestEmailVerification,
  apiRequestOtp,
  apiResetPassword,
  apiSignup,
  apiVerifyEmail,
  apiVerifyOtp,
} from "../lib/api";
import type {
  AccountType,
  AuthMode,
  IntendedDestination,
  SessionUser,
} from "../types";

interface AuthViewProps {
  initialMode: AuthMode;
  destination: IntendedDestination;
  activeUser?: SessionUser | null;
  pendingInviteCode?: string | null;
  onSuccess: (user: SessionUser, destination: IntendedDestination) => void;
  onUserUpdated: (user: SessionUser) => void;
  onBack: () => void;
}

const ACCOUNT_TYPES: AccountType[] = [
  "Primary Account Holder",
  "Spouse",
  "Son / Daughter",
  "Parent",
  "Sibling",
  "Other Trusted Family Member",
];

const COUNTRIES = [
  "India",
  "United States",
  "United Kingdom",
  "Canada",
  "Singapore",
  "Australia",
  "United Arab Emirates",
  "Other",
];

const LANGUAGES = [
  "English",
  "Hindi",
  "Gujarati",
  "Marathi",
  "Tamil",
  "Telugu",
  "Kannada",
  "Bengali",
  "Malayalam",
  "Punjabi",
];

function OtpInputs({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.padEnd(6, " ").slice(0, 6).split("");

  const handleDigit = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const next = digits.map((d, i) => (i === idx ? " " : d)).join("").replace(/\s+$/g, "");
      onChange(next.replace(/ /g, ""));
      return;
    }
    const chars = value.padEnd(6, " ").split("");
    clean.split("").forEach((ch, offset) => {
      if (idx + offset < 6) chars[idx + offset] = ch;
    });
    const nextVal = chars.join("").replace(/ /g, "").slice(0, 6);
    onChange(nextVal);
    const focusIdx = Math.min(5, idx + clean.length);
    refs.current[focusIdx]?.focus();
  };

  return (
    <div className="flex items-center gap-2 sm:gap-3" role="group" aria-label="6-digit verification code">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          maxLength={6}
          aria-label={`Digit ${idx + 1}`}
          value={digits[idx]?.trim() || ""}
          onChange={(e) => handleDigit(idx, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digits[idx]?.trim() && idx > 0) {
              refs.current[idx - 1]?.focus();
            }
          }}
          className="h-12 w-11 sm:h-13 sm:w-12 rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] text-center font-mono text-[20px] font-medium text-[#14201C] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
        />
      ))}
    </div>
  );
}

export function AuthView({
  initialMode,
  destination,
  activeUser,
  pendingInviteCode,
  onSuccess,
  onUserUpdated,
  onBack,
}: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(activeUser ?? null);

  // Signup fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [country, setCountry] = useState("India");
  const [preferredLanguage, setPreferredLanguage] = useState("English");
  const [accountType, setAccountType] = useState<AccountType>(
    pendingInviteCode ? "Spouse" : "Primary Account Holder"
  );

  // Reset / Verification codes
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [previewInfo, setPreviewInfo] = useState<{
    emailVerifyCode?: string;
    otpCode?: string;
    resetCode?: string;
    note?: string;
  } | null>(null);

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const destinationLabel = pendingInviteCode
    ? "Accepting your family invitation"
    : destination === "vault"
    ? "Family Dashboard & Vault setup"
    : "Deceased-person claim registration";

  const clearFeedback = () => {
    setError("");
    setNotice("");
  };

  const handleSignup = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    if (password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await apiSignup({
        fullName,
        email,
        mobileNumber,
        password,
        confirmPassword,
        country,
        preferredLanguage,
        accountType,
      });
      setCurrentUser(res.user);
      onUserUpdated(res.user);
      setPreviewInfo({
        emailVerifyCode: res.previewDelivery?.emailVerifyCode,
        otpCode: res.previewDelivery?.otpCode,
        note: res.previewDelivery?.note,
      });
      setCode("");
      setNotice("Account created. Verify your email below, or skip and continue to your dashboard.");
      setMode("verify-email");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiLogin({ email, password });
      setCurrentUser(res.user);
      onSuccess(res.user, destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiForgotPassword(email);
      setPreviewInfo({
        resetCode: res.previewCode,
        note: res.previewNote,
      });
      setCode("");
      setNotice(res.message);
      setMode("reset");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not request reset code.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    if (newPassword !== confirmNewPassword) {
      setError("New password and confirm password do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await apiResetPassword({
        email,
        code,
        newPassword,
        confirmPassword: confirmNewPassword,
      });
      setPreviewInfo(null);
      setCode("");
      setPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setNotice(res.message);
      setMode("login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset password.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiVerifyEmail(code);
      setCurrentUser(res.user);
      onUserUpdated(res.user);
      setCode("");
      setNotice("Email verified successfully. Next, complete mobile OTP verification or continue.");
      setMode("verify-otp");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify email.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiVerifyOtp(code);
      setCurrentUser(res.user);
      onUserUpdated(res.user);
      setCode("");
      onSuccess(res.user, destination);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleResendEmailCode = async () => {
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequestEmailVerification();
      setPreviewInfo((prev) => ({
        ...prev,
        emailVerifyCode: res.previewCode,
        note: res.previewNote,
      }));
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend code.");
    } finally {
      setBusy(false);
    }
  };

  const handleResendOtp = async () => {
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequestOtp();
      setPreviewInfo((prev) => ({
        ...prev,
        otpCode: res.previewCode,
        note: res.previewNote,
      }));
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend OTP.");
    } finally {
      setBusy(false);
    }
  };

  const canSkipToDashboard = Boolean(currentUser);

  return (
    <main className="min-h-[calc(100vh-68px)] bg-[#FAF8F4] py-10 lg:py-16 px-6">
      <div className="mx-auto max-w-[1080px]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[14px] font-medium text-[#384540] hover:text-[#163C2E] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Family Claim Helper</span>
        </button>

        <div className="mt-7 grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-[#E0DAD0] bg-white overflow-hidden">
          {/* Left Context Column */}
          <div className="lg:col-span-4 bg-[#163C2E] text-[#FAF8F4] p-8 lg:p-10 flex flex-col justify-between">
            <div>
              {mode === "verify-email" ? (
                <MailCheck className="h-7 w-7 text-[#D8C7A0]" strokeWidth={1.6} />
              ) : mode === "verify-otp" ? (
                <Smartphone className="h-7 w-7 text-[#D8C7A0]" strokeWidth={1.6} />
              ) : mode === "forgot" || mode === "reset" ? (
                <KeyRound className="h-7 w-7 text-[#D8C7A0]" strokeWidth={1.6} />
              ) : (
                <Shield className="h-7 w-7 text-[#D8C7A0]" strokeWidth={1.6} />
              )}

              <h1 className="mt-6 font-serif text-[32px] font-semibold leading-[1.15]">
                {mode === "signup" && "Create your family account."}
                {mode === "login" && "Welcome back."}
                {mode === "forgot" && "Recover your password."}
                {mode === "reset" && "Set a new password."}
                {mode === "verify-email" && "Verify your email."}
                {mode === "verify-otp" && "Confirm mobile OTP."}
              </h1>

              <p className="mt-4 text-[14.5px] leading-[1.68] text-[#DCE4E0]">
                {mode === "signup" || mode === "login" ? (
                  <>
                    After continuing, you will go directly to{" "}
                    <strong className="font-semibold text-[#FAF8F4]">{destinationLabel}</strong>.
                  </>
                ) : mode === "verify-email" ? (
                  "Confirm ownership of your email address to receive family invitations and security alerts."
                ) : mode === "verify-otp" ? (
                  "Verify your mobile number to strengthen emergency access and identity confirmation."
                ) : (
                  "We verify reset requests with a short-lived one-time code and invalidate prior sessions after update."
                )}
              </p>

              {pendingInviteCode && (mode === "signup" || mode === "login") && (
                <div className="mt-6 rounded-lg border border-[#D8C7A0]/40 bg-[#FAF8F4]/10 p-3.5 text-[13px] text-[#EFE6D2]">
                  Invitation link detected. Sign up or log in with the invited email address to review and respond.
                </div>
              )}
            </div>

            <div className="mt-10 border-t border-[#FAF8F4]/15 pt-5 text-[12.5px] leading-[1.6] text-[#B9C9C2]">
              Passwords are salted and hashed on the server. Session tokens are held securely in memory rather than browser storage.
            </div>
          </div>

          {/* Right Form Column */}
          <div className="lg:col-span-8 p-7 sm:p-9 lg:p-10">
            {(mode === "signup" || mode === "login") && (
              <div className="mb-7 inline-flex rounded-lg bg-[#F2EEE6] p-1 border border-[#E0DAD0]">
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setMode("signup");
                  }}
                  className={`rounded-md px-5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                    mode === "signup"
                      ? "bg-white text-[#163C2E]"
                      : "text-[#5B6963] hover:text-[#163C2E]"
                  }`}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setMode("login");
                  }}
                  className={`rounded-md px-5 py-2 text-[13px] font-medium transition-colors cursor-pointer ${
                    mode === "login"
                      ? "bg-white text-[#163C2E]"
                      : "text-[#5B6963] hover:text-[#163C2E]"
                  }`}
                >
                  Login
                </button>
              </div>
            )}

            {notice && (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-[#D4E2DA] bg-[#F3F7F5] px-4 py-3 text-[13.5px] text-[#163C2E]">
                <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="mb-5 rounded-lg border border-[#E6C7C7] bg-[#FDF5F5] px-4 py-2.5 text-[13.5px] text-[#7D2929]"
              >
                {error}
              </p>
            )}

            {/* Preview one-time code helper when no external SMTP/SMS gateway is connected */}
            {previewInfo &&
              ((mode === "verify-email" && previewInfo.emailVerifyCode) ||
                (mode === "verify-otp" && previewInfo.otpCode) ||
                (mode === "reset" && previewInfo.resetCode)) && (
                <div className="mb-5 rounded-lg border border-[#E2D5B8] bg-[#FCF9F2] px-4 py-3 text-[13px] text-[#4A4335]">
                  <p>{previewInfo.note || "Preview delivery (no external email/SMS provider configured)."}</p>
                  <p className="mt-1 font-mono text-[14px] font-medium text-[#163C2E] tabular-nums">
                    One-time code:{" "}
                    {mode === "verify-email"
                      ? previewInfo.emailVerifyCode
                      : mode === "verify-otp"
                      ? previewInfo.otpCode
                      : previewInfo.resetCode}
                  </p>
                </div>
              )}

            {/* SIGN UP FORM */}
            {mode === "signup" && (
              <form onSubmit={handleSignup} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="su-name" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Full Legal Name
                    </label>
                    <input
                      id="su-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Full legal name as on ID documents"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>

                  <div>
                    <label htmlFor="su-email" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Email Address
                    </label>
                    <input
                      id="su-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>

                  <div>
                    <label htmlFor="su-mobile" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Mobile Number
                    </label>
                    <input
                      id="su-mobile"
                      type="tel"
                      required
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>

                  <div>
                    <label htmlFor="su-country" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Country
                    </label>
                    <select
                      id="su-country"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none"
                    >
                      {COUNTRIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="su-lang" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Preferred Language
                    </label>
                    <select
                      id="su-lang"
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value)}
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="su-type" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Account Type
                    </label>
                    <select
                      id="su-type"
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as AccountType)}
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none"
                    >
                      {ACCOUNT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="su-pass" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Password
                    </label>
                    <input
                      id="su-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>

                  <div>
                    <label htmlFor="su-cpass" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Confirm Password
                    </label>
                    <input
                      id="su-cpass"
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-2 w-full min-h-[48px] rounded-lg bg-[#163C2E] px-6 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy ? "Creating account..." : "Create Account & Continue"}
                </button>
              </form>
            )}

            {/* LOGIN FORM */}
            {mode === "login" && (
              <form onSubmit={handleLogin} className="space-y-5">
                <div>
                  <label htmlFor="li-email" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="li-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="li-pass" className="text-[13px] font-medium text-[#1B2421]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        clearFeedback();
                        setMode("forgot");
                      }}
                      className="text-[13px] font-medium text-[#163C2E] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="li-pass"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#163C2E]/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[48px] rounded-lg bg-[#163C2E] px-6 py-3 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy ? "Signing in..." : "Sign In"}
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD */}
            {mode === "forgot" && (
              <form onSubmit={handleForgot} className="space-y-5">
                <p className="text-[14.5px] text-[#384540]">
                  Enter your registered email address to receive a 6-digit password reset code.
                </p>
                <div>
                  <label htmlFor="fp-email" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="fp-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px] focus:border-[#163C2E] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? "Generating code..." : "Send Reset Code"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearFeedback();
                      setMode("login");
                    }}
                    className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] cursor-pointer"
                  >
                    Back to Login
                  </button>
                </div>
              </form>
            )}

            {/* RESET PASSWORD */}
            {mode === "reset" && (
              <form onSubmit={handleReset} className="space-y-5">
                <div>
                  <label htmlFor="rp-email" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="rp-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-medium text-[#1B2421] mb-2">
                    6-Digit Reset Code
                  </label>
                  <OtpInputs value={code} onChange={setCode} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="rp-new" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      New Password
                    </label>
                    <input
                      id="rp-new"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="rp-confirm" className="block text-[13px] font-medium text-[#1B2421] mb-1.5">
                      Confirm New Password
                    </label>
                    <input
                      id="rp-confirm"
                      type="password"
                      required
                      minLength={8}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#D6CFC2] bg-[#FAF8F4] px-3.5 py-2.5 text-[15px]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={busy || code.length < 6}
                    className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? "Updating..." : "Reset Password"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("login")}
                    className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* EMAIL VERIFICATION */}
            {mode === "verify-email" && (
              <form onSubmit={handleVerifyEmail} className="space-y-5">
                <p className="text-[14.5px] text-[#384540]">
                  Enter the 6-digit code generated for{" "}
                  <strong>{currentUser?.email || email}</strong>.
                </p>
                <OtpInputs value={code} onChange={setCode} />
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={busy || code.length < 6}
                    className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? "Verifying..." : "Verify Email"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleResendEmailCode}
                    className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
                  >
                    Resend Code
                  </button>
                  {canSkipToDashboard && currentUser && (
                    <button
                      type="button"
                      onClick={() => {
                        setCode("");
                        setMode("verify-otp");
                      }}
                      className="text-[13.5px] font-medium text-[#163C2E] hover:underline px-2 cursor-pointer"
                    >
                      Verify Later
                    </button>
                  )}
                </div>
              </form>
            )}

            {/* OTP VERIFICATION */}
            {mode === "verify-otp" && (
              <form onSubmit={handleVerifyOtp} className="space-y-5">
                <p className="text-[14.5px] text-[#384540]">
                  Enter the 6-digit one-time password for{" "}
                  <strong>{currentUser?.mobileNumber || mobileNumber}</strong>.
                </p>
                <OtpInputs value={code} onChange={setCode} />
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={busy || code.length < 6}
                    className="rounded-lg bg-[#163C2E] px-6 py-2.5 text-[14px] font-medium text-[#FAF8F4] hover:bg-[#112F24] disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? "Verifying..." : "Verify OTP & Continue"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleResendOtp}
                    className="rounded-lg border border-[#D6CFC2] px-5 py-2.5 text-[14px] font-medium text-[#384540] hover:bg-[#F2EEE6] cursor-pointer"
                  >
                    Resend OTP
                  </button>
                  {canSkipToDashboard && currentUser && (
                    <button
                      type="button"
                      onClick={() => onSuccess(currentUser, destination)}
                      className="text-[13.5px] font-medium text-[#163C2E] hover:underline px-2 cursor-pointer"
                    >
                      Continue to Dashboard
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
