import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .email("Invalid email address")
  .transform((value) => value.toLowerCase());

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters");

const usernameSchema = z
  .string()
  .trim()
  .min(2, "Username must be at least 2 characters")
  .max(32, "Username must be at most 32 characters");

const signupSchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

const resetSchema = z.object({
  token: z.string().min(1, "Reset token is required"),
  password: passwordSchema,
});

const profileSchema = z
  .object({
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
  })
  .refine((data) => Boolean(data.username || data.email), {
    message: "At least one profile field is required",
  });

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ResetInput = z.infer<typeof resetSchema>;
export type ProfileInput = z.infer<typeof profileSchema>;

export function parseSignupInput(input: unknown): SignupInput {
  return signupSchema.parse(input);
}

export function parseLoginInput(input: unknown): LoginInput {
  return loginSchema.parse(input);
}

export function parseResetInput(input: unknown): ResetInput {
  return resetSchema.parse(input);
}

export function parseProfileInput(input: unknown): ProfileInput {
  return profileSchema.parse(input);
}
