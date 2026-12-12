/** Platform-wide data access is denied until one owner email is explicitly configured. */
export function platformOwnerEmail(configured = process.env.PLATFORM_OWNER_EMAIL) {
  const email = (configured ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : undefined;
}
export function isPlatformOwner(email: string, configured = process.env.PLATFORM_OWNER_EMAIL) {
  const owner = platformOwnerEmail(configured);
  return !!owner && email.trim().toLowerCase() === owner;
}
