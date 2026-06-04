export type UserWithStatus = {
  status?: string | null;
  [key: string]: unknown;
};

export function isActiveUser(user: UserWithStatus | null | undefined): boolean {
  return user?.status === "ACTIVE";
}

export function getInactiveUserError(user: UserWithStatus | null | undefined) {
  return isActiveUser(user) ? null : "Account is not active";
}
