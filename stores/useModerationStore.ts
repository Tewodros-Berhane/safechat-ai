import { create } from "zustand";

export type ModerationCategory =
  | "harassment"
  | "spam"
  | "toxicity"
  | "self-harm"
  | "hate-speech"
  | "other";

export type ModerationStatus = "pending" | "reviewed";

export interface ConversationMessage {
  sender: string;
  text: string;
  timestamp: string;
  isFlagged?: boolean;
}

export interface FlaggedMessage {
  chatId: number;
  messageId: number;
  sender: string;
  senderId?: number;
  text: string;
  score: number;
  category: ModerationCategory;
  timestamp: string;
  status: ModerationStatus;
  origin?: "ai" | "user-report";
  aiSummary?: string;
  notes?: string;
  context?: ConversationMessage[];
}

interface Filters {
  category: ModerationCategory | "all";
  status: ModerationStatus | "all";
  search: string;
}

interface ModerationState {
  flaggedMessages: FlaggedMessage[];
  loading: boolean;
  selectedMessageId: number | null;
  filters: Filters;

  fetchFlaggedMessages: () => Promise<void>;
  addFlaggedMessage: (message: Omit<FlaggedMessage, "status"> & Partial<Pick<FlaggedMessage, "status">>) => void;
  selectMessage: (messageId: number | null) => void;
  markMessageStatus: (messageId: number, status: ModerationStatus) => void;
  updateNotes: (messageId: number, notes: string) => void;
  setContext: (messageId: number, context: ConversationMessage[]) => void;
  setCategoryFilter: (category: Filters["category"]) => void;
  setStatusFilter: (status: Filters["status"]) => void;
  setSearch: (search: string) => void;
  clearQueue: () => void;

  getFilteredMessages: () => FlaggedMessage[];
  getStats: () => { total: number; pending: number; reviewed: number };
}

const normalizeMessage = (message: Omit<FlaggedMessage, "status"> & Partial<Pick<FlaggedMessage, "status">>) => ({
  ...message,
  status: message.status ?? "pending",
  notes: message.notes ?? "",
});

export const useModerationStore = create<ModerationState>((set, get) => ({
  flaggedMessages: [],
  loading: false,
  selectedMessageId: null,
  filters: {
    category: "all",
    status: "pending",
    search: "",
  },

  fetchFlaggedMessages: async () => {
    const { loading, flaggedMessages } = get();
    if (loading || flaggedMessages.length > 0) {
      return;
    }
    set({ loading: true });
    try {
      const response = await fetch("/api/moderation/queue");
      if (!response.ok) {
        throw new Error("Failed to load moderation queue");
      }
      const data = await response.json();
      const incoming = Array.isArray(data.messages) ? data.messages : [];
      const normalized = incoming.map((msg: FlaggedMessage) => normalizeMessage(msg));
      normalized.sort(
        (a: FlaggedMessage, b: FlaggedMessage) =>
          new Date(b.timestamp).valueOf() - new Date(a.timestamp).valueOf()
      );
      set({
        flaggedMessages: normalized,
        selectedMessageId: normalized[0]?.messageId ?? null,
        loading: false,
      });
    } catch (error) {
      console.error("Error loading moderation queue", error);
      set({ loading: false });
    }
  },

  addFlaggedMessage: (message) =>
    set((state) => {
      const normalized = normalizeMessage(message);
      const existingIndex = state.flaggedMessages.findIndex((item) => item.messageId === normalized.messageId);
      let updated = [...state.flaggedMessages];

      if (existingIndex >= 0) {
        updated[existingIndex] = { ...updated[existingIndex], ...normalized };
      } else {
        updated = [normalized, ...updated];
      }

      updated.sort(
        (a: FlaggedMessage, b: FlaggedMessage) =>
          new Date(b.timestamp).valueOf() - new Date(a.timestamp).valueOf()
      );

      return {
        flaggedMessages: updated,
        selectedMessageId: state.selectedMessageId ?? normalized.messageId,
      };
    }),

  selectMessage: (messageId) => set({ selectedMessageId: messageId }),

  markMessageStatus: (messageId, status) =>
    set((state) => ({
      flaggedMessages: state.flaggedMessages.map((message) =>
        message.messageId === messageId ? { ...message, status } : message
      ),
    })),

  updateNotes: (messageId, notes) =>
    set((state) => ({
      flaggedMessages: state.flaggedMessages.map((message) =>
        message.messageId === messageId ? { ...message, notes } : message
      ),
    })),

  setContext: (messageId, context) =>
    set((state) => ({
      flaggedMessages: state.flaggedMessages.map((message) =>
        message.messageId === messageId ? { ...message, context } : message
      ),
    })),

  setCategoryFilter: (category) => set((state) => ({ filters: { ...state.filters, category } })),
  setStatusFilter: (status) => set((state) => ({ filters: { ...state.filters, status } })),
  setSearch: (search) => set((state) => ({ filters: { ...state.filters, search } })),

  clearQueue: () => set({ flaggedMessages: [], selectedMessageId: null }),

  getFilteredMessages: () => {
    const { flaggedMessages, filters } = get();
    const search = filters.search.toLowerCase().trim();

    return flaggedMessages.filter((message) => {
      const matchesCategory = filters.category === "all" || message.category === filters.category;
      const matchesStatus = filters.status === "all" || message.status === filters.status;
      const matchesSearch =
        !search ||
        message.sender.toLowerCase().includes(search) ||
        message.text.toLowerCase().includes(search) ||
        String(message.chatId).includes(search);

      return matchesCategory && matchesStatus && matchesSearch;
    });
  },

  getStats: () => {
    const { flaggedMessages } = get();
    const total = flaggedMessages.length;
    const pending = flaggedMessages.filter((message) => message.status === "pending").length;
    const reviewed = total - pending;
    return { total, pending, reviewed };
  },
}));
