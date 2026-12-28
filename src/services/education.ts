// Diccionario didáctico centralizado: el contenido vive en src/i18n/locales (un archivo por idioma).
import type { KronoError } from '../core/types';
import { dict } from '../i18n';

export interface Lesson {
  title: string;
  text: string;
  tip?: string;
}

type Topic = keyof ReturnType<typeof dict>['edu']['topics'];
type Profile = keyof ReturnType<typeof dict>['edu']['profiles'];

export function explainStatus(status: number): Lesson {
  const edu = dict().edu;
  return (
    (edu.status as Record<number, Lesson>)[status] ??
    (edu.classes as Record<number, Lesson>)[Math.floor(status / 100)] ??
    edu.unknownStatus
  );
}

export const topic = (name: Topic): Lesson => dict().edu.topics[name];
export const profile = (name: Profile): Lesson => dict().edu.profiles[name];
export const PROFILE_IDS: Profile[] = ['smoke', 'load', 'stress', 'spike'];

/** Error tipado de Rust en el idioma activo: frase traducida con el `detail` técnico insertado. */
export function explainError(error: KronoError): Lesson & { message: string } {
  const lesson = (dict().edu.errors as Record<string, { title: string; message: string; text: string; tip: string }>)[error.kind];
  if (!lesson) return { title: dict().common.error, text: '', message: error.message };
  return { ...lesson, message: lesson.message.replace('{detail}', error.detail ?? '') };
}

export function allLessons(): Lesson[] {
  const edu = dict().edu;
  return [...Object.values(edu.topics), ...Object.values(edu.profiles)];
}
