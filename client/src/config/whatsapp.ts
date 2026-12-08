// Centralized WhatsApp Bot Number for wa.me deep links.
// Override via VITE_WHATSAPP_BOT_NUMBER in client/.env if needed.
export const WHATSAPP_BOT_NUMBER = (
  import.meta.env.VITE_WHATSAPP_BOT_NUMBER || '8801897448722'
).replace(/[^\d]/g, '');

export const getWhatsAppBotUrl = (message?: string): string => {
  const base = `https://wa.me/${WHATSAPP_BOT_NUMBER}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
};
