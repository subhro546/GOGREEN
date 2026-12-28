"use client";

import { useEffect, useState } from "react";
import { signIn, useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { FaEye, FaEyeSlash, FaTimes } from "react-icons/fa";
import GoogleAuthButton from "./GoogleAuthButton";
import FacebookAuthButton from "./FacebookAuthButton";

const EXCLUDED_PATH_PREFIXES = ["/login", "/register", "/admin", "/order-confirmation"];

// Tracks dismissal across client-side SPA navigation within the current page load,
// while still prompting signed-out visitors whenever they freshly enter or reload the site.
let dismissedInCurrentVisit = false;

export default function LoginPromptModal() {
  const { status } = useSession();
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const isExcludedRoute = Boolean(
    pathname && EXCLUDED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );

  useEffect(() => {
    if (status === "loading") {
      return;
    }

    if (status === "authenticated" || isExcludedRoute || dismissedInCurrentVisit) {
      setOpen(false);
      return;
    }

    const timer = setTimeout(() => {
      if (!dismissedInCurrentVisit) {
        setOpen(true);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [status, isExcludedRoute]);

  const handleDismiss = () => {
    dismissedInCurrentVisit = true;
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open || status !== "unauthenticated" || isExcludedRoute) {
    return null;
  }

  const callbackUrl = pathname || "/";

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await signIn("credentials", {
        redirect: false,
        email,
        password,
      });

      if (res?.error) {
        setError(res.error);
      } else {
        handleDismiss();
        router.refresh();
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-prompt-heading"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div className="relative w-full max-w-md bg-white dark:bg-[#0b130e] rounded-3xl shadow-2xl border border-brand/15 dark:border-emerald-900/60 p-6 sm:p-8 overflow-hidden">
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close sign in prompt"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-emerald-950/60 hover:text-gray-800 dark:hover:text-white transition-colors"
        >
          <FaTimes className="w-4 h-4" />
        </button>

        <div className="text-center mb-5">
          <span className="inline-block px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold uppercase tracking-wider mb-2">
            Welcome to GoGreen Nursery
          </span>
          <h2
            id="login-prompt-heading"
            className="text-2xl sm:text-3xl font-heading font-bold text-brand-secondary dark:text-emerald-300 italic"
          >
            Sign In to Your Account
          </h2>
          <p className="text-xs sm:text-sm text-text-dark/65 dark:text-gray-300 mt-1.5">
            Save your delivery address, track orders &amp; access exclusive prepaid offers.
          </p>
        </div>

        {error && (
          <div className="mb-4 p-2.5 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 rounded-xl text-xs text-center border border-red-200 dark:border-red-900">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <GoogleAuthButton callbackUrl={callbackUrl} label="Continue with Google" />
          <FacebookAuthButton callbackUrl={callbackUrl} label="Continue with Facebook" />
        </div>

        <div className="relative my-5 flex items-center">
          <div className="flex-1 border-t border-gray-200 dark:border-gray-800" />
          <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-text-dark/45 dark:text-gray-400">
            or log in with email
          </span>
          <div className="flex-1 border-t border-gray-200 dark:border-gray-800" />
        </div>

        <form onSubmit={handleEmailLogin} className="space-y-3">
          <div>
            <label
              htmlFor="prompt-login-email"
              className="block text-xs font-semibold text-text-dark dark:text-gray-200 mb-1"
            >
              Email Address
            </label>
            <input
              id="prompt-login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-text-dark/20 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-secondary bg-white dark:bg-[#121c16] text-text-dark dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="prompt-login-password"
              className="block text-xs font-semibold text-text-dark dark:text-gray-200 mb-1"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="prompt-login-password"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-3.5 pr-10 py-2 text-sm border border-text-dark/20 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-secondary bg-white dark:bg-[#121c16] text-text-dark dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-text-dark/50 dark:text-gray-400 hover:text-brand-secondary"
              >
                {showPassword ? <FaEyeSlash className="w-4 h-4" /> : <FaEye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-brand-secondary hover:bg-brand-topbar text-white rounded-xl font-bold text-sm transition-colors shadow-md disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Log In"}
          </button>
        </form>

        <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-800/80 flex flex-col items-center gap-2 text-xs">
          <p className="text-text-dark/65 dark:text-gray-300">
            New to GoGreen?{" "}
            <Link
              href={
                callbackUrl !== "/"
                  ? `/register?callbackUrl=${encodeURIComponent(callbackUrl)}`
                  : "/register"
              }
              onClick={handleDismiss}
              className="font-bold text-brand-secondary dark:text-emerald-400 hover:underline"
            >
              Create an account
            </Link>
          </p>
          <button
            type="button"
            onClick={handleDismiss}
            className="text-text-dark/50 dark:text-gray-400 hover:text-text-dark dark:hover:text-gray-200 font-medium underline-offset-2 hover:underline"
          >
            Continue browsing as guest
          </button>
        </div>
      </div>
    </div>
  );
}
