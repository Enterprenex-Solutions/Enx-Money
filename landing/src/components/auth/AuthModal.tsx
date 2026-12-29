import React, { useState } from 'react';
import { X, Lock, Mail, Phone, Building, ArrowRight, ShieldCheck, KeyRound, CheckCircle, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'signin' | 'signup';
  onSuccess?: () => void;
  onLegalClick?: (tab: 'privacy' | 'terms' | 'refund') => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'signin',
  onSuccess,
  onLegalClick,
}) => {
  const { login, register, sendOtp, verifyOtp, forgotPassword, verifyResetOtp, resetPassword } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup' | 'otp' | 'forgot' | 'reset'>(initialMode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Sign In Form
  const [signinMethod, setSigninMethod] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [isLoginOtpFlow, setIsLoginOtpFlow] = useState(false);

  // Sign Up Form
  const [name, setName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  // OTP Form
  const [otpCode, setOtpCode] = useState('');
  const [otpTarget, setOtpTarget] = useState('');
  const [pendingSignupPayload, setPendingSignupPayload] = useState<any>(null);

  // Forgot / Reset password state
  const [resetEmail, setResetEmail] = useState('');
  const [savedResetToken, setSavedResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isResetFlow, setIsResetFlow] = useState(false);

  if (!isOpen) return null;

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      if (signinMethod === 'otp') {
        if (!identifier.trim()) {
          setError('Please enter your registered email address or mobile number.');
          return;
        }
        const otpRes = await sendOtp(identifier.trim(), 'AUTH');
        if (otpRes.success) {
          setOtpTarget(identifier.trim());
          setIsLoginOtpFlow(true);
          setIsResetFlow(false);
          setOtpCode('');
          setSuccessMsg(otpRes.message || 'OTP sent to your registered email.');
          setMode('otp');
        } else {
          setError(otpRes.message || 'Unable to send OTP.');
        }
        return;
      }

      const res = await login(identifier, password);
      if (res.success) {
        setSuccessMsg('Signed in successfully! Opening dashboard...');
        setTimeout(() => {
          onClose();
          onSuccess?.();
        }, 600);
      } else {
        setError(res.message || 'Invalid email or password.');
      }
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your network.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name || !signupEmail || !phone || !signupPassword) {
      setError('Please fill in all required fields.');
      return;
    }

    if (signupPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        name,
        email: signupEmail,
        phone,
        password: signupPassword,
        businessName: businessName || `${name}'s Dukaan`,
      };
      setPendingSignupPayload(payload);
      setOtpTarget(signupEmail);
      setIsLoginOtpFlow(false);

      const otpRes = await sendOtp(signupEmail, 'REGISTRATION');
      if (!otpRes.success) {
        setError(otpRes.message || 'Failed to send verification code.');
        return;
      }
      setSuccessMsg(otpRes.message || 'Verification code sent to ' + signupEmail);
      setMode('otp');
    } catch (err: any) {
      setError(err.message || 'Failed to initiate registration.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode || otpCode.length < 4) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (isResetFlow) {
        // PASSWORD RESET FLOW
        const verifyRes = await verifyResetOtp(otpTarget, otpCode);
        if (verifyRes.success) {
          setSavedResetToken(verifyRes.resetToken || null);
          setSuccessMsg('Verification code confirmed! Now create your new password.');
          setMode('reset');
        } else {
          setError(verifyRes.message || 'Invalid verification code.');
        }
      } else if (isLoginOtpFlow) {
        // LOGIN WITH OTP FLOW
        const verifyRes = await verifyOtp(otpTarget, otpCode, 'AUTH');
        if (verifyRes.success) {
          setSuccessMsg('Signed in with OTP! Opening dashboard...');
          setIsLoginOtpFlow(false);
          setTimeout(() => {
            onClose();
            onSuccess?.();
          }, 600);
        } else {
          setError(verifyRes.message || 'Invalid OTP code.');
        }
      } else {
        // EMAIL-ONLY REGISTRATION FLOW (no mobile OTP gate)
        const verifyRes = await verifyOtp(otpTarget, otpCode, 'REGISTRATION');
        if (verifyRes.success) {
          if (pendingSignupPayload) {
            const regRes = await register({
              ...pendingSignupPayload,
              emailVerificationProof: verifyRes.verificationProof,
              consentGiven: true,
            });
            if (regRes.success) {
              setSuccessMsg('Account verified & created successfully!');
              setTimeout(() => {
                onClose();
                onSuccess?.();
              }, 600);
              return;
            } else {
              setError(regRes.message || 'Registration failed after OTP.');
            }
          } else {
            setSuccessMsg('Verification successful!');
            setTimeout(() => {
              setMode('signin');
            }, 800);
          }
        } else {
          setError(verifyRes.message || 'Invalid OTP code.');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail) {
      setError('Please enter your registered email address or mobile number.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await forgotPassword(resetEmail);
      if (res.success) {
        setOtpTarget(resetEmail);
        setIsResetFlow(true);
        setOtpCode('');
        setSuccessMsg(res.message || 'Password reset code sent to ' + resetEmail);
        setMode('otp');
      } else {
        setError(res.message || 'Failed to send reset code.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to send reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!newPassword || newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match. Please re-enter identical passwords.');
      return;
    }

    setLoading(true);
    try {
      const res = await resetPassword({
        emailOrPhone: otpTarget,
        otp: otpCode,
        resetToken: savedResetToken || undefined,
        newPassword,
      });

      if (res.success) {
        setSuccessMsg('Password updated successfully! Signing you in...');
        setPassword(newPassword);
        setIdentifier(otpTarget);

        // Auto login with updated credentials
        try {
          const loginRes = await login(otpTarget, newPassword);
          if (loginRes.success) {
            setTimeout(() => {
              onClose();
              onSuccess?.();
            }, 700);
            return;
          }
        } catch (_) {}

        // Fallback to signin mode
        setTimeout(() => {
          setMode('signin');
          setIsResetFlow(false);
          setSuccessMsg('Password reset complete. Please sign in with your new password.');
        }, 900);
      } else {
        setError(res.message || 'Failed to update password.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div
        className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header Banner */}
        <div className="relative bg-gradient-to-r from-blue-600 to-indigo-700 px-6 pt-6 pb-5 text-white">
          <button
            onClick={onClose}
            className="absolute top-5 right-5 p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-white p-1 shadow-md flex items-center justify-center">
              <img src="/enx-emblem.png" alt="ENX Money" className="w-8 h-8 object-contain" />
            </div>
            <div>
              <h2 className="text-xl font-bold font-display tracking-tight">ENX Money</h2>
              <p className="text-xs text-blue-100 font-medium">Smart Business Khata & Invoicing</p>
            </div>
          </div>

          <p className="text-xs text-blue-100 max-w-sm mt-1">
            {mode === 'signin' && 'Sign in to access your business khata, GST invoices, and financial reports.'}
            {mode === 'signup' && 'Create your free digital merchant account in less than 30 seconds.'}
            {mode === 'otp' && (isResetFlow ? `Enter the 6-digit password reset OTP sent to ${otpTarget}` : `Enter the 6-digit security OTP sent to ${otpTarget}`)}
            {mode === 'forgot' && 'Reset your password securely via one-time email verification.'}
            {mode === 'reset' && 'Set a new password for your verified merchant account.'}
          </p>
        </div>

        {/* Tab Controls for Sign In / Sign Up */}
        {(mode === 'signin' || mode === 'signup') && (
          <div className="grid grid-cols-2 border-b border-slate-100 bg-slate-50/50">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setIsResetFlow(false);
                setError(null);
              }}
              className={`py-3 text-sm font-semibold text-center transition-all ${
                mode === 'signin'
                  ? 'bg-white text-blue-600 border-b-2 border-blue-600 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setIsResetFlow(false);
                setError(null);
              }}
              className={`py-3 text-sm font-semibold text-center transition-all ${
                mode === 'signup'
                  ? 'bg-white text-blue-600 border-b-2 border-blue-600 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {/* Error / Success Notifications */}
        <div className="px-6 pt-4">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs animate-slideUp">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs animate-slideUp">
              <CheckCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}
        </div>

        {/* Form Body */}
        <div className="p-6">
          {/* 1. SIGN IN MODE */}
          {mode === 'signin' && (
            <form onSubmit={handleSignIn} className="space-y-4">
              {/* Password vs Login with OTP Switch */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setSigninMethod('password');
                    setError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    signinMethod === 'password' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSigninMethod('otp');
                    setError(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-bold transition-all ${
                    signinMethod === 'otp' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Login with OTP
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address or Mobile Number
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. rahul@business.com or 9823456789"
                    className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  />
                </div>
              </div>

              {signinMethod === 'password' ? (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(identifier || '');
                        setIsResetFlow(true);
                        setMode('forgot');
                        setError(null);
                      }}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-blue-50/60 border border-blue-100 px-3.5 py-2.5 text-xs text-slate-600">
                  We will send a 6-digit login OTP to your registered email address (works even when entering your mobile number).
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" defaultChecked className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                  <span>Remember this device</span>
                </label>
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> 256-bit Encrypted
                </span>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-3 px-4 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{signinMethod === 'otp' ? 'Send Login OTP' : 'Sign In to Dashboard'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="pt-2 text-center">
                <p className="text-xs text-slate-500">
                  New to ENX Money?{' '}
                  <button
                    type="button"
                    onClick={() => setMode('signup')}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    Create free merchant account
                  </button>
                </p>
              </div>
            </form>
          )}

          {/* 2. SIGN UP MODE */}
          {mode === 'signup' && (
            <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Your Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Ramesh Kumar"
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Business / Dukaan Name
                  </label>
                  <div className="relative">
                    <Building className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Balaji Traders"
                      className="w-full pl-9 pr-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="business@example.com"
                    className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mobile Number
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9823456789"
                      className="w-full pl-9 pr-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Set Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="password"
                      required
                      value={signupPassword}
                      onChange={(e) => setSignupPassword(e.target.value)}
                      placeholder="Min 8 characters"
                      className="w-full pl-9 pr-3.5 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                    />
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 pt-1 leading-relaxed">
                By continuing, you agree to ENX Money&apos;s{' '}
                <button
                  type="button"
                  onClick={() => onLegalClick?.('terms')}
                  className="text-blue-600 font-semibold hover:underline cursor-pointer transition-colors"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => onLegalClick?.('privacy')}
                  className="text-blue-600 font-semibold hover:underline cursor-pointer transition-colors"
                >
                  Privacy Policy
                </button>.
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-3 px-4 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Verify with OTP</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* 3. OTP VERIFICATION MODE */}
          {mode === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="text-center py-2">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3 shadow-sm border border-blue-100">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  {isResetFlow ? 'Password Reset Verification' : 'Email OTP Verification'}
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  {isResetFlow ? 'We sent a 6-digit password reset PIN to ' : 'We sent a 6-digit confirmation PIN to '}
                  <strong className="text-slate-800">{otpTarget}</strong>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 text-center">
                  Enter 6-Digit OTP Code
                </label>
                <input
                  type="text"
                  maxLength={6}
                  required
                  autoFocus
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="• • • • • •"
                  className="w-full text-center tracking-[0.5em] text-2xl font-bold font-mono py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all bg-slate-50/50"
                />
                <p className="text-[11px] text-center text-slate-400 mt-1.5">
                  Development test PIN: <span className="font-mono text-slate-600 font-bold">123456</span>
                </p>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    if (isResetFlow) {
                      const res = await forgotPassword(otpTarget);
                      setSuccessMsg(res.message);
                    } else {
                      const res = await sendOtp(otpTarget);
                      setSuccessMsg(res.message);
                    }
                  }}
                  className="font-medium text-blue-600 hover:underline cursor-pointer"
                >
                  Resend OTP Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setIsResetFlow(false);
                  }}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Change Email / Cancel
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || otpCode.length < 4}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    <span>{isResetFlow ? 'Verify Code & Set New Password' : 'Confirm & Continue'}</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* 4. FORGOT PASSWORD MODE */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Registered Email Address or Mobile Number
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="e.g. hr@enterprenex.solutions or 9823456789"
                    className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setIsResetFlow(false);
                  }}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || !resetEmail}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Send Password Reset Code</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {/* 5. CREATE NEW PASSWORD MODE */}
          {mode === 'reset' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="text-center py-1">
                <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-2 shadow-sm border border-blue-100">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-800">Create New Password</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set a new, secure password for <span className="font-semibold text-slate-700">{otpTarget}</span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 characters"
                    className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setIsResetFlow(false);
                  }}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Cancel & Back to Sign In
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || newPassword.length < 8}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25 flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    <span>Save New Password & Sign In</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
