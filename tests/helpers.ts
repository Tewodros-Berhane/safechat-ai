import bcrypt from "bcrypt";
import type { Chat, Message, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function createTestUser(input: {
  username: string;
  email: string;
  password: string;
}): Promise<User> {
  const passwordHash = await bcrypt.hash(input.password, 10);
  return prisma.user.create({
    data: {
      username: input.username,
      email: input.email,
      passwordHash,
    },
  });
}

export async function createTestChat(userAId: number, userBId: number): Promise<Chat> {
  return prisma.chat.create({
    data: {
      user1Id: userAId,
      user2Id: userBId,
      type: "direct",
    },
  });
}

export async function sendTestMessage(
  chatId: number,
  userId: number,
  messageText: string
): Promise<Message> {
  return prisma.message.create({
    data: {
      chatId,
      userId,
      messageText,
    },
  });
}
