/** How the admin panel names an account: a phone by its number, others by email. */
export function accountLabel(p: { device_no: number; email: string | null; invite_id: string | null }): string {
  return p.invite_id !== null || p.email === null ? `urządzenie nr ${p.device_no}` : p.email;
}
