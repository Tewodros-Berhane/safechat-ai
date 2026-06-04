import { beforeEach, describe, expect, it } from "vitest";
import { useChatsStore, type Chat, type Message } from "@/stores/useChatsStore";
import { useFriendsStore } from "@/stores/useFriendsStore";
import { useNotificationsStore } from "@/stores/useNotificationsStore";

const baseMessage: Message = {
  id: 1,
  chatId: 99,
  userId: 10,
  messageText: "hello",
  toxicityScore: null,
  toxicityCategory: null,
  emotion: null,
  isFlagged: false,
  createdAt: "2026-06-04T12:00:00.000Z",
  readReceipts: [],
};

const baseChat: Chat = {
  id: 99,
  user1Id: 10,
  user2Id: 20,
  type: "direct",
  title: null,
  createdAt: "2026-06-04T12:00:00.000Z",
  updatedAt: "2026-06-04T12:00:00.000Z",
  user1: {
    id: 10,
    username: "alice",
    profilePic: null,
    isPrivate: false,
  },
  user2: {
    id: 20,
    username: "bob",
    profilePic: null,
    isPrivate: false,
  },
};

describe("realtime store reducers", () => {
  beforeEach(() => {
    useChatsStore.getState().clearAll();
    useNotificationsStore.getState().clearAll();
    useFriendsStore.getState().reset();
  });

  it("adds a new message and updates the chat last message", () => {
    useChatsStore.getState().setChats([baseChat]);

    useChatsStore.getState().addMessage(baseChat.id, baseMessage);

    expect(useChatsStore.getState().messages[baseChat.id]).toEqual([
      { ...baseMessage, status: "sent" },
    ]);
    expect(useChatsStore.getState().getChatById(baseChat.id)?.lastMessage).toEqual(
      { ...baseMessage, status: "sent" }
    );
  });

  it("dedupes repeated chat events by chat id", () => {
    useChatsStore.getState().addChat(baseChat);
    useChatsStore.getState().addChat({
      ...baseChat,
      updatedAt: "2026-06-04T12:01:00.000Z",
    });

    expect(useChatsStore.getState().chats).toHaveLength(1);
    expect(useChatsStore.getState().chats[0].updatedAt).toBe(
      "2026-06-04T12:01:00.000Z"
    );
  });

  it("updates read receipts for existing messages", () => {
    useChatsStore.getState().setMessages(baseChat.id, [baseMessage]);

    useChatsStore.getState().updateMessage(baseChat.id, baseMessage.id, {
      readReceipts: [
        {
          userId: 20,
          readAt: "2026-06-04T12:02:00.000Z",
        },
      ],
    });

    expect(
      useChatsStore.getState().messages[baseChat.id][0].readReceipts
    ).toEqual([
      {
        userId: 20,
        readAt: "2026-06-04T12:02:00.000Z",
      },
    ]);
  });

  it("marks notifications read and updates unread counts", () => {
    const store = useNotificationsStore.getState();
    store.setNotifications([
      {
        id: 1,
        type: "MESSAGE",
        title: "Message",
        content: "hello",
        isRead: false,
        createdAt: "2026-06-04T12:00:00.000Z",
        chatId: 99,
        messageId: 1,
      },
      {
        id: 2,
        type: "SYSTEM",
        title: "System",
        content: null,
        isRead: false,
        createdAt: "2026-06-04T12:01:00.000Z",
        chatId: null,
        messageId: null,
      },
    ]);

    expect(useNotificationsStore.getState().getUnreadCount()).toBe(2);

    useNotificationsStore.getState().markAsRead(1);
    expect(useNotificationsStore.getState().getUnreadCount()).toBe(1);

    useNotificationsStore.getState().markAllAsRead();
    expect(useNotificationsStore.getState().getUnreadCount()).toBe(0);
  });

  it("updates online presence in chats and friend request lists", () => {
    useChatsStore.getState().setChats([baseChat]);
    useFriendsStore.setState({
      friends: [
        {
          id: 20,
          username: "bob",
          profilePic: null,
          isPrivate: false,
          isOnline: false,
          lastSeen: null,
          friendSince: "2026-06-04T12:00:00.000Z",
        },
      ],
      incomingRequests: [
        {
          id: 7,
          createdAt: "2026-06-04T12:00:00.000Z",
          user: {
            id: 20,
            username: "bob",
            profilePic: null,
            isPrivate: false,
            isOnline: false,
            lastSeen: null,
          },
        },
      ],
    });

    useChatsStore.getState().updateUserPresence(20, {
      isOnline: true,
      lastSeen: "2026-06-04T12:05:00.000Z",
    });
    useFriendsStore.getState().updatePresence(20, {
      isOnline: true,
      lastSeen: "2026-06-04T12:05:00.000Z",
    });

    expect(useChatsStore.getState().chats[0].user2?.isOnline).toBe(true);
    expect(useFriendsStore.getState().friends[0].isOnline).toBe(true);
    expect(useFriendsStore.getState().incomingRequests[0].user.isOnline).toBe(true);
  });

  it("clears chat, notification, and friend state", () => {
    useChatsStore.getState().setChats([baseChat]);
    useNotificationsStore.getState().addNotification({
      id: 1,
      type: "SYSTEM",
      title: null,
      content: null,
      isRead: false,
      createdAt: "2026-06-04T12:00:00.000Z",
      chatId: null,
      messageId: null,
    });
    useFriendsStore.setState({
      friends: [
        {
          id: 20,
          username: "bob",
          profilePic: null,
          isPrivate: false,
          friendSince: "2026-06-04T12:00:00.000Z",
        },
      ],
    });

    useChatsStore.getState().clearAll();
    useNotificationsStore.getState().clearAll();
    useFriendsStore.getState().reset();

    expect(useChatsStore.getState().chats).toEqual([]);
    expect(useNotificationsStore.getState().notifications).toEqual([]);
    expect(useFriendsStore.getState().friends).toEqual([]);
  });
});
