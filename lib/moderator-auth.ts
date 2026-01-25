import { Role, User } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";

export async function getCurrentSessionUser(): Promise<User | null> {
  return getCurrentUser();
}

export async function requireModeratorUser(): Promise<User | null> {
  const user = await getCurrentSessionUser();
  if (!user || user.role !== Role.MODERATOR) {
    return null;
  }
  return user;
}
