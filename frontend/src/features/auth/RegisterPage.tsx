import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiClientError } from '../../api/client';
import { BrandLogo, ProcessingLogo } from '../../components/ui/BrandLogo';
import { useAuth } from '../../contexts/AuthContext';

const registerSchema = z.object({
  displayName: z.string().min(1, 'Display name is required').max(120),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export const RegisterPage: React.FC = () => {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      await registerUser(values.email, values.displayName, values.password);
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to register');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F6F3] p-4">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <BrandLogo size="md" />
          <div>
            <h1 className="text-lg font-bold tracking-tight text-stone-900">Create SmartSpend Account</h1>
            <p className="text-xs text-stone-500">Isolated financial statement workspace</p>
          </div>
        </div>

        {serverError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="displayName" className="mb-1.5 block text-xs font-medium text-stone-700">
              Full name
            </label>
            <input
              id="displayName"
              type="text"
              {...register('displayName')}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#0F5E4E] focus:ring-2 focus:ring-[#0F5E4E]/15"
              placeholder="Hemant Kumar"
            />
            {errors.displayName && (
              <p className="mt-1 text-xs text-rose-600">{errors.displayName.message}</p>
            )}
          </div>

          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-stone-700">
              Email address
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              {...register('email')}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#0F5E4E] focus:ring-2 focus:ring-[#0F5E4E]/15"
              placeholder="you@example.com"
            />
            {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-stone-700">
              Password (min 8 characters)
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              {...register('password')}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-[#0F5E4E] focus:ring-2 focus:ring-[#0F5E4E]/15"
              placeholder="••••••••"
            />
            {errors.password && (
              <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F5E4E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0B4A3D] disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <ProcessingLogo size="xs" tone="light" />
                <span>Creating account...</span>
              </>
            ) : (
              'Create account'
            )}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-stone-500">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#0F5E4E] hover:text-[#0B4A3D]">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
};
