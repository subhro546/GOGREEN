"use client";

import { useState, Suspense } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { FaEye, FaEyeSlash } from "react-icons/fa";
import Navbar from "../../../components/Navbar";
import Footer from "../../../components/Footer";
import GoogleAuthButton from "../../../components/GoogleAuthButton";
import FacebookAuthButton from "../../../components/FacebookAuthButton";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const registered = searchParams.get("registered");
  const oauthError = searchParams.get("error");
  const callbackUrl = searchParams.get("callbackUrl") || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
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
        router.push(callbackUrl);
        router.refresh();
      }
    } catch {
      setError("An unexpected error occurred");
    } finally {
      setLoading(false);
    }
  };

  const displayError =
    error ||
    (oauthError === "OAuthSignin" || oauthError === "OAuthCallback"
      ? "Social sign-in could not be completed. Please try again or use email login."
      : oauthError === "AccessDenied"
      ? "Sign-in was cancelled or your account did not share a confirmed email address."
      : "");

  return (
    <div className="w-full max-w-md p-8 bg-white dark:bg-[#0b130e] rounded-2xl shadow-xl border border-brand/10 dark:border-emerald-900/50">
      <div className="text-center mb-6">
        <h1 className="text-3xl font-heading font-bold text-brand-secondary italic">
          Welcome Back
        </h1>
        <p className="text-text-dark/60 dark:text-gray-300 mt-2">
          Log in to your GOGREEN account
        </p>
      </div>

      {registered && (
        <div className="mb-4 p-3 bg-green-50 dark:bg-emerald-950/50 text-green-700 dark:text-emerald-300 rounded-lg text-sm text-center border border-green-200 dark:border-emerald-800">
          Registration successful! Please log in.
        </div>
      )}

      {displayError && (
        <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 rounded-lg text-sm text-center border border-red-200 dark:border-red-900">
          {displayError}
        </div>
      )}

      {/* Social OAuth CTAs */}
      <div className="space-y-2.5">
        <GoogleAuthButton callbackUrl={callbackUrl} label="Continue with Google" />
        <FacebookAuthButton callbackUrl={callbackUrl} label="Continue with Facebook" />
      </div>

      <div className="relative my-6 flex items-center">
        <div className="flex-1 border-t border-gray-200 dark:border-gray-800" />
        <span className="px-3 text-xs font-semibold uppercase tracking-wider text-text-dark/45 dark:text-gray-400">
          or log in with email
        </span>
        <div className="flex-1 border-t border-gray-200 dark:border-gray-800" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-text-dark dark:text-gray-200 mb-1"
          >
            Email Address
          </label>
          <input
            id="login-email"
            type="email"
            required
            className="w-full px-4 py-2 border border-text-dark/20 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-secondary focus:border-transparent transition-all bg-white dark:bg-[#121c16] text-text-dark dark:text-white"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-text-dark dark:text-gray-200 mb-1"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              required
              className="w-full pl-4 pr-11 py-2 border border-text-dark/20 dark:border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-secondary focus:border-transparent transition-all bg-white dark:bg-[#121c16] text-text-dark dark:text-white"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex items-center justify-center px-3.5 text-text-dark/50 dark:text-gray-400 hover:text-brand-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-secondary rounded-r-lg transition-colors"
            >
              {showPassword ? (
                <FaEyeSlash className="w-4 h-4" aria-hidden="true" />
              ) : (
                <FaEye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 bg-brand-secondary text-white rounded-xl font-semibold hover:bg-brand-topbar transition-colors disabled:opacity-50 disabled:cursor-not-allowed mt-6 shadow-md"
        >
          {loading ? "Logging in..." : "Log In"}
        </button>
      </form>

      <div className="mt-6 text-center text-sm text-text-dark/60 dark:text-gray-300">
        Don&apos;t have an account?{" "}
        <Link
          href={
            callbackUrl && callbackUrl !== "/"
              ? `/register?callbackUrl=${encodeURIComponent(callbackUrl)}`
              : "/register"
          }
          className="text-brand-topbar dark:text-emerald-400 font-semibold hover:underline"
        >
          Sign up
        </Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <>
      <Navbar />
      <main className="flex-1 flex items-center justify-center pt-24 pb-12 bg-brand-hero dark:bg-transparent min-h-screen px-4">
        <Suspense fallback={<div className="text-sm text-brand-secondary">Loading...</div>}>
          <LoginForm />
        </Suspense>
      </main>
      <Footer />
    </>
  );
}
