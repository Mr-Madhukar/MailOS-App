/**
 * Shared Gmail attachment fetcher (reused by HTTP download route and AI attachment reader).
 */
import { MAX_ATTACHMENT_BYTES } from "@repo/services/inbox/attachment-text";
import { getCorsair, isCorsairConfigured } from "../corsair";

export async function fetchGmailAttachmentBuffer(
  tenantId: string,
  messageId: string,
  attachmentId: string,
  maxBytes = MAX_ATTACHMENT_BYTES,
): Promise<Buffer | null> {
  if (!isCorsairConfigured()) return null;

  const corsair = getCorsair().withTenant(tenantId);
  const attachment = await (
    corsair.gmail.api as unknown as {
      users: {
        messages: {
          attachments: {
            get: (opts: {
              userId: string;
              messageId: string;
              id: string;
            }) => Promise<{ data?: string; size?: number }>;
          };
        };
      };
    }
  ).users.messages.attachments.get({
    userId: "me",
    messageId,
    id: attachmentId,
  });

  if (!attachment.data) return null;
  if (attachment.size && attachment.size > maxBytes) {
    return null;
  }

  const buffer = Buffer.from(attachment.data.replaceAll("-", "+").replaceAll("_", "/"), "base64");
  if (buffer.length > maxBytes) {
    return null;
  }
  return buffer;
}
