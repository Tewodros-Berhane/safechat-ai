import { Role, User } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth/session";

export async function requireUser(): Promise<User | null> {
  return getCurrentUser();
}

export async function requireModerator(): Promise<User | null> {
  const user = await getCurrentUser();
  if (!user || user.role !== Role.MODERATOR) {
    return null;
  }
  return user;
}
