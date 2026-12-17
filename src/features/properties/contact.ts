const INDIAN_MOBILE_E164_PATTERN = /^\+91[6-9]\d{9}$/;

/**
 * Normalizes valid Indian mobile numbers to E.164 format (+91XXXXXXXXXX).
 * Accepts 10-digit (9876543210), 91-prefixed (91 9876543210), or +91-prefixed inputs.
 */
export function normalizeIndianMobile(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  const cleaned = input.trim().replace(/[\s\-().]+/g, "");
  if (!cleaned) return null;

  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  return null;
}

export function isValidIndianMobileE164(value: string | null | undefined): value is string {
  return typeof value === "string" && INDIAN_MOBILE_E164_PATTERN.test(value);
}

/**
 * Formats an E.164 Indian mobile number (+919876543210) as "+91 98765 43210".
 */
export function formatIndianMobileDisplay(e164: string): string {
  if (!isValidIndianMobileE164(e164)) return "";
  const local = e164.slice(3);
  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
}

/**
 * Builds safe Call and WhatsApp links from a validated E.164 Indian mobile number.
 */
export function buildContactLinks(e164: string): { telHref: string; whatsappHref: string } | null {
  if (!isValidIndianMobileE164(e164)) return null;
  const digits = e164.slice(1);
  return {
    telHref: `tel:${encodeURIComponent(e164)}`,
    whatsappHref: `https://wa.me/${encodeURIComponent(digits)}`,
  };
}
