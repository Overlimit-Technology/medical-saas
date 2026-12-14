export type ContactRole = "ADMIN" | "DOCTOR" | "SECRETARY";

export type Contact = {
  id: string;
  email: string;
  role: ContactRole;
  image: string | null;
  firstName: string;
  lastName: string;
  specialty: string | null;
  isOnline: boolean;
  lastMessageAt: string | null;
  lastMessageText: string | null;
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  createdAt: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: string;
  attachmentSize?: number;
  /** Solo en grupos: nombre de quien escribe y avisos automáticos (entró, salió…). */
  senderName?: string;
  system?: boolean;
};

/** F-032 · Grupo del chat del equipo. */
export type ChatGroup = {
  id: string;
  name: string;
  memberIds: string[];
  memberNames: string[];
  canManage: boolean;
  lastMessageAt: string | null;
  lastMessageText: string | null;
  unread: number;
};

export type ChatAttachment = {
  url: string;
  fileName: string;
  fileType: string;
  fileSize: number;
};

export type ChatContactsResult = {
  clinicLabel: string;
  contacts: Contact[];
};

export type ChatMessagesResult = {
  currentUserId: string | null;
  messages: ChatMessage[];
};
