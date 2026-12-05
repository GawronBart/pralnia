// UX-only mirror of public.is_allowed_email() in the database (admins log in
// with their PG address; the database decides).
const STUDENT_EMAIL = /^s[0-9]+@student\.pg\.edu\.pl$/;

export const ALLOWED_DOMAIN = "@student.pg.edu.pl";

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isStudentEmail(email: string): boolean {
  return STUDENT_EMAIL.test(normalizeEmail(email));
}

/**
 * Index number from whatever was typed or pasted into the login field:
 * "123456", "s123456" and "s123456@student.pg.edu.pl" all give "123456".
 */
export function extractIndex(raw: string): string {
  return normalizeEmail(raw)
    .replace(/@student\.pg\.edu\.pl$/, "")
    .replace(/^s/, "")
    .replace(/[^0-9]/g, "");
}

/** The student address of an index number (validated afterwards like any address). */
export function indexToEmail(index: string): string {
  return `s${index}${ALLOWED_DOMAIN}`;
}
