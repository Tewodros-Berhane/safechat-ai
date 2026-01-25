export function getRoleLabel(role?: string) {
  return role === "MODERATOR" ? "Moderator" : "User";
}

export function isModeratorRole(role?: string) {
  return role === "MODERATOR";
}
