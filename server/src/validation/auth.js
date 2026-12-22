import { z } from 'zod';

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(80, 'Name must be 80 characters or fewer'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(128),
});
