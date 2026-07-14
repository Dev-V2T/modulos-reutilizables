import { z } from "zod";

export const emailSchema = z.email({ message: "Email inválido." }).max(320);

export const passwordSchema = z
  .string()
  .min(12, "La contraseña debe tener al menos 12 caracteres.")
  .max(128, "La contraseña es demasiado larga.")
  .regex(/[a-z]/, "Debe incluir al menos una minúscula.")
  .regex(/[A-Z]/, "Debe incluir al menos una mayúscula.")
  .regex(/[0-9]/, "Debe incluir al menos un número.");

export const credentialsSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1, "La contraseña es requerida."),
});

/**
 * Usado exclusivamente en signUp(): a diferencia de `credentialsSchema`
 * (pensado para signIn, donde solo importa que la contraseña no esté vacía
 * antes de delegar en Supabase), acá se exige la política real de
 * contraseñas (`passwordSchema`) para que el registro no pueda crear
 * cuentas con contraseñas triviales (ZT-004: password policy server-side).
 */
export const signUpCredentialsSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
});

export const totpCodeSchema = z.string().regex(/^\d{6}$/, "El código debe tener 6 dígitos.");

export type Credentials = z.infer<typeof credentialsSchema>;
export type SignUpCredentials = z.infer<typeof signUpCredentialsSchema>;
