export const PRIVILEGED_ADMIN_USER_IDS = ['varun', 'aboveall'];

export function isPrivilegedAdmin(user) {
  return Boolean(
    user
    && user.role === 'admin'
    && PRIVILEGED_ADMIN_USER_IDS.includes(String(user.user_id || '').trim().toLowerCase()),
  );
}
