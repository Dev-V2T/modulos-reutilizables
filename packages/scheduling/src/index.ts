/**
 * Barrel público del núcleo — deliberadamente agnóstico de Next.js (ver
 * README §"Decisiones y supuestos"). No reexporta nada de `./security`
 * (ese subpath se importa aparte, `@modulos/scheduling/security`) ni de
 * `./reminders`/`./visibility` (subpaths propios, para tree-shaking y para
 * que cada uno declare con precisión qué arrastra).
 */

export * from "./types.js";
export * from "./result.js";

export { overlaps, findConflicts } from "./core/conflict-detection.js";
export { expandRecurrence } from "./core/recurrence.js";
export { computeAvailableSlots } from "./core/availability.js";
export type { ComputeAvailableSlotsInput } from "./core/availability.js";
export {
  createAppointmentService,
} from "./core/appointment-service.js";
export type {
  AppointmentService,
  AppointmentServiceConfig,
  AppointmentStore,
  CreateAppointmentInput,
} from "./core/appointment-service.js";
